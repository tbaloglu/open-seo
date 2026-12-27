import { Ga4ConnectionRepository } from "@/server/features/ga4/repositories/Ga4ConnectionRepository";
import { dateInTimeZone } from "@/server/features/analytics/analyticsDates";
import { operatorUmamiSite } from "@/server/features/umami/operatorUmami";
import { describeError } from "@/server/lib/errors";
import {
  addDays,
  GSC_TIME_ZONE,
} from "@/server/features/search-archive/archivePlan";
import { SearchArchiveReadRepository } from "@/server/features/search-archive/SearchArchiveReadRepository";
import { SearchArchiveJobRepository } from "@/server/features/search-archive/SearchArchiveJobRepository";
import { DailyPulseRepository } from "./DailyPulseRepository";
import { pageAlerts } from "./pageRules";
import {
  buildAlert,
  changePercent,
  expectedFrom,
  fellBy,
  windowsEndingAt,
  type PulseAlert,
  type Windows,
} from "./pulseShared";

// The daily pulse: alerts computed from the project's own search archive (no
// Google calls) and the operator's own Umami, compared over the last 7 complete days against the 28 days
// before them. Page rules live in pageRules.ts; the site-wide rules here.

/** Site clicks (Search Console) fell at least this much against the baseline pace. */
const SITE_CLICKS_DROP_PERCENT = 40;
/** Sites with fewer baseline clicks are too noisy to judge. */
const SITE_CLICKS_DROP_MIN_BASELINE = 50;
/** Clicks from Google's AI features fell at least this much. */
const AI_CLICKS_DROP_PERCENT = 40;
/** Sites with fewer baseline AI clicks are too noisy to judge. */
const AI_CLICKS_DROP_MIN_BASELINE = 50;
/** Organic sessions (Umami's, else GA4's) fell at least this much against the baseline pace. */
const ORGANIC_DROP_PERCENT = 40;
/** Sites with fewer baseline organic sessions are too noisy to judge. */
const ORGANIC_DROP_MIN_BASELINE_SESSIONS = 50;

/**
 * Search Console revises its latest days (the archive reads them with
 * dataState "all"), so the recent window ends this many days before today in
 * Pacific Time.
 */
const GSC_COMPLETE_LAG_DAYS = 3;
/** GA4 can take up to two days to finish processing a day. */
const GA4_COMPLETE_LAG_DAYS = 2;
/** Umami records visits as they happen, so yesterday is complete. */
const UMAMI_COMPLETE_LAG_DAYS = 1;
/**
 * Umami must have counted a visit in this many days up to the baseline's
 * first: a site it started tracking later would read as a rise from zero.
 */
const UMAMI_LEAD_IN_DAYS = 14;

/** Alert codes and the default GA4 time zone are the owner's: Istanbul. */
export const PULSE_TIME_ZONE = "Europe/Istanbul";

type SourceStatus =
  | ({ evaluated: true } & Windows)
  | { evaluated: false; reason: string };

type DailyPulse = {
  gsc: SourceStatus;
  /** Search Console's AI features (AI Overviews, AI Mode). */
  gscAi: SourceStatus;
  ga4: SourceStatus;
  /** The operator's own Umami; preferred over GA4 for organic sessions. */
  umami: SourceStatus;
  alerts: PulseAlert[];
};

type ArchivedMonth = { month: string; fetchedThrough: string };

/** The last day of a YYYY-MM month. */
function monthEnd(month: string): string {
  const [year, monthIndex] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthIndex, 0)).toISOString().slice(0, 10);
}

/**
 * The first day in [start, end] the archive has not read, or null when every
 * day is covered. Checked month by month against the job's bookkeeping, not
 * the rows: a page (or a whole site) with no impressions has no rows, so only
 * the bookkeeping tells a quiet day from a missing one.
 */
function firstMissingDay(
  months: ArchivedMonth[],
  start: string,
  end: string,
): string | null {
  const byMonth = new Map(months.map((row) => [row.month, row.fetchedThrough]));
  for (let day = start; day <= end;) {
    const month = day.slice(0, 7);
    const needed = monthEnd(month) < end ? monthEnd(month) : end;
    const through = byMonth.get(month);
    if (!through) return day;
    // A month read only partly, or not as far as `day`: never report a day
    // before the window, whose own month row may end earlier.
    if (through < needed) return through < day ? day : addDays(through, 1);
    day = addDays(needed, 1);
  }
  return null;
}

/**
 * The window ends on the requested day, or by default on the latest day the
 * source has complete data for. The comparison needs the whole baseline: the
 * archive must have read every day of it (a missing day would read as a
 * drop), and the source must have had data from its first day on. A site
 * whose data starts inside the baseline would have its short baseline read as
 * a month of zeros, so the source is skipped, not scaled.
 */
function resolveWindows(params: {
  requested: string | undefined;
  latestComplete: string;
  /** Days before today the source's data is final; for the skip reason. */
  lagDays: number;
  /** The archive's bookkeeping, per source the rules read. */
  months: ArchivedMonth[][];
  /** The first day the source has any row. */
  firstDataDate: string | null;
  label: string;
}): SourceStatus {
  const { label, firstDataDate } = params;
  if (!firstDataDate || params.months.some((rows) => rows.length === 0)) {
    return { evaluated: false, reason: `The archive has no ${label} data.` };
  }
  if (params.requested && params.requested > params.latestComplete) {
    return {
      evaluated: false,
      reason: `${label}: the last ${params.lagDays} days are not final yet; the latest day to judge is ${params.latestComplete}.`,
    };
  }
  const end = params.requested ?? params.latestComplete;
  const windows = windowsEndingAt(end);
  for (const months of params.months) {
    const missing = firstMissingDay(months, windows.baseline.start, end);
    if (missing) {
      return {
        evaluated: false,
        reason: `The ${label} archive is missing ${missing}; the comparison needs ${windows.baseline.start} – ${end}. Run the archive first.`,
      };
    }
  }
  if (firstDataDate > windows.baseline.start) {
    return {
      evaluated: false,
      reason: `${label} data starts on ${firstDataDate}; the comparison needs a full baseline from ${windows.baseline.start}.`,
    };
  }
  return { evaluated: true, ...windows };
}

const windowParams = (windows: Windows) => ({
  baselineStart: windows.baseline.start,
  baselineEnd: windows.baseline.end,
  recentStart: windows.recent.start,
  recentEnd: windows.recent.end,
});

type Totals = { baseline: number; recent: number };
type Measured = Totals & { windows: Windows };
/** Organic sessions as one analytics source counts them. */
type Sessions = Measured & { label: string; source: string };

/** "+12%", "−34%", "0%". */
function signedPercent(percent: number): string {
  if (percent > 0) return `+${percent}%`;
  if (percent < 0) return `−${-percent}%`;
  return "0%";
}

/**
 * The other site-wide source's change, so a drop in one reads beside the
 * other. Search Console and Analytics lag differently (and Search Console
 * counts days in Pacific Time), so their windows often differ by a day: the
 * note says "the same period" only when they match, else names the other's.
 */
function otherSourceNote(
  label: string,
  other: Measured | null,
  own: Windows,
): string {
  if (!other) return `${label}: bu dönem için değerlendirilemedi.`;
  const { recent, baseline } = other.windows;
  const period =
    recent.start === own.recent.start && recent.end === own.recent.end
      ? `Aynı dönemde ${label}`
      : `${label} (${recent.start} – ${recent.end}, öncesi ${baseline.start} – ${baseline.end})`;
  const change = changePercent(other.recent, other.baseline);
  return `${period}: son 7 günde ${other.recent}, beklenen ${expectedFrom(other.baseline)}${
    change === null ? "" : ` (${signedPercent(change)})`
  }.`;
}

/** What each analytics source that could be judged counted. */
function sessionNotes(sessions: Sessions[], own: Windows): string[] {
  return sessions.length === 0
    ? [otherSourceNote("Organik oturumlar", null, own)]
    : sessions.map((other) => otherSourceNote(other.label, other, own));
}

function siteClickAlerts(
  windows: Windows,
  clicks: Totals,
  sessions: Sessions[],
): PulseAlert[] {
  if (
    clicks.baseline < SITE_CLICKS_DROP_MIN_BASELINE ||
    !fellBy(clicks.recent, clicks.baseline, SITE_CLICKS_DROP_PERCENT)
  ) {
    return [];
  }
  return [
    buildAlert({
      type: "site_clicks_drop",
      url: null,
      source:
        "Search Console, site geneli, bütün cihazlar (OpenSEO arşivi, gsc_daily_site)",
      metric: "clicks",
      recent: clicks.recent,
      baseline: clicks.baseline,
      windows,
      notes: sessionNotes(sessions, windows),
    }),
  ];
}

function aiClickAlerts(
  windows: Windows,
  aiClicks: Totals,
  clicks: Measured | null,
): PulseAlert[] {
  if (
    aiClicks.baseline < AI_CLICKS_DROP_MIN_BASELINE ||
    !fellBy(aiClicks.recent, aiClicks.baseline, AI_CLICKS_DROP_PERCENT)
  ) {
    return [];
  }
  return [
    buildAlert({
      type: "ai_clicks_drop",
      url: null,
      source:
        "Search Console, Google'ın yapay zekâ özellikleri, site geneli (OpenSEO arşivi, gsc_ai_daily_site)",
      metric: "clicks",
      recent: aiClicks.recent,
      baseline: aiClicks.baseline,
      windows,
      notes: [otherSourceNote("sitenin bütün tıklamaları", clicks, windows)],
    }),
  ];
}

/** One alert for the site, from the first source; the others are notes. */
function organicAlerts(
  [sessions, ...others]: Sessions[],
  clicks: Measured | null,
): PulseAlert[] {
  if (
    !sessions ||
    sessions.baseline < ORGANIC_DROP_MIN_BASELINE_SESSIONS ||
    !fellBy(sessions.recent, sessions.baseline, ORGANIC_DROP_PERCENT)
  ) {
    return [];
  }
  return [
    buildAlert({
      type: "organic_sessions_drop",
      url: null,
      source: sessions.source,
      metric: "organic_sessions",
      recent: sessions.recent,
      baseline: sessions.baseline,
      windows: sessions.windows,
      notes: [
        otherSourceNote("Search Console tıklamaları", clicks, sessions.windows),
        ...others.map((other) =>
          otherSourceNote(other.label, other, sessions.windows),
        ),
      ],
    }),
  ];
}

const skipped = (reason: string) => ({
  status: { evaluated: false as const, reason },
  sessions: [],
});

/**
 * Organic visits from the operator's Umami, read live: it keeps its whole
 * history, so nothing is archived. A failed read skips the source, never the
 * pulse.
 */
async function readUmami(
  projectId: string,
  requested: string | undefined,
  now: Date,
): Promise<{ status: SourceStatus; sessions: Sessions[] }> {
  const latestComplete = addDays(
    dateInTimeZone(now, PULSE_TIME_ZONE),
    -UMAMI_COMPLETE_LAG_DAYS,
  );
  if (requested && requested > latestComplete) {
    return skipped(`Umami: the latest day to judge is ${latestComplete}.`);
  }
  const windows = windowsEndingAt(requested ?? latestComplete);
  try {
    const domain = await DailyPulseRepository.projectDomain(projectId);
    const read = domain && (await operatorUmamiSite(domain, PULSE_TIME_ZONE));
    if (!read) return skipped("No Umami website tracks this project's domain.");
    const { start } = windows.baseline;
    const [leadIn, baseline, recent] = await Promise.all([
      read({ start: addDays(start, 1 - UMAMI_LEAD_IN_DAYS), end: start }),
      read(windows.baseline),
      read(windows.recent),
    ]);
    if (leadIn.all === 0) {
      return skipped(
        `Umami has no visits up to ${start}; the comparison needs a full baseline from that day.`,
      );
    }
    return {
      status: { evaluated: true, ...windows },
      sessions: [
        {
          label: "Umami organik ziyaretleri",
          source: "Umami, site geneli, arama motorlarından gelen ziyaretler",
          baseline: baseline.organic,
          recent: recent.organic,
          windows,
        },
      ],
    };
  } catch (error) {
    console.error(
      `[daily-pulse] project ${projectId}: could not read Umami: ${describeError(error)}`,
    );
    return skipped(`Umami could not be read: ${describeError(error)}`);
  }
}

/**
 * The alerts for a project. `date` is the last day of the 7-day window; by
 * default it is the latest complete day per source (Search Console: 3 days
 * ago in Pacific Time; Analytics: 2 days ago in the property time zone;
 * Umami: yesterday in Istanbul).
 * Read-only.
 */
export async function compute(
  projectId: string,
  options: { date?: string; now?: Date } = {},
): Promise<DailyPulse> {
  const now = options.now ?? new Date();
  const [
    gscPageMonths,
    gscSiteMonths,
    gscAiMonths,
    ga4Months,
    gscData,
    gscAiData,
    ga4Data,
    ga4,
    umami,
  ] = await Promise.all([
    SearchArchiveJobRepository.listPeriods(projectId, "gsc_page"),
    SearchArchiveJobRepository.listPeriods(projectId, "gsc_site"),
    SearchArchiveJobRepository.listPeriods(projectId, "gsc_ai_site"),
    SearchArchiveJobRepository.listPeriods(projectId, "ga4_site"),
    SearchArchiveReadRepository.dataRange(projectId, "gsc_site"),
    SearchArchiveReadRepository.dataRange(projectId, "gsc_ai_site"),
    SearchArchiveReadRepository.dataRange(projectId, "ga4_site"),
    Ga4ConnectionRepository.getByProjectId(projectId),
    readUmami(projectId, options.date, now),
  ]);
  const gscDays = {
    requested: options.date,
    latestComplete: addDays(
      dateInTimeZone(now, GSC_TIME_ZONE),
      -GSC_COMPLETE_LAG_DAYS,
    ),
    lagDays: GSC_COMPLETE_LAG_DAYS,
  };
  const gsc = resolveWindows({
    ...gscDays,
    months: [gscPageMonths, gscSiteMonths],
    firstDataDate: gscData.first,
    label: "Search Console",
  });
  const gscAi = resolveWindows({
    ...gscDays,
    months: [gscAiMonths],
    firstDataDate: gscAiData.first,
    label: "Search Console AI features",
  });
  const ga4Status = resolveWindows({
    requested: options.date,
    latestComplete: addDays(
      dateInTimeZone(now, ga4?.propertyTimeZone ?? PULSE_TIME_ZONE),
      -GA4_COMPLETE_LAG_DAYS,
    ),
    lagDays: GA4_COMPLETE_LAG_DAYS,
    months: [ga4Months],
    firstDataDate: ga4Data.first,
    label: "Google Analytics",
  });
  const [clicks, ga4Sessions] = await Promise.all([
    gsc.evaluated
      ? DailyPulseRepository.siteClickTotals(projectId, windowParams(gsc)).then(
          (totals): Measured => ({ ...totals, windows: gsc }),
        )
      : null,
    ga4Status.evaluated
      ? DailyPulseRepository.organicSessionTotals(
          projectId,
          windowParams(ga4Status),
        ).then((totals): Sessions => ({
          ...totals,
          label: "GA4 organik oturumları",
          source:
            "Google Analytics, site geneli (OpenSEO arşivi, ga4_daily_site)",
          windows: ga4Status,
        }))
      : null,
  ]);
  // Umami first: it counts visitors who refuse Google Analytics' cookies.
  const sessions = [...umami.sessions, ...(ga4Sessions ? [ga4Sessions] : [])];
  const alerts = [
    ...(gsc.evaluated && clicks ? siteClickAlerts(gsc, clicks, sessions) : []),
    ...(gscAi.evaluated
      ? aiClickAlerts(
          gscAi,
          await DailyPulseRepository.aiClickTotals(
            projectId,
            windowParams(gscAi),
          ),
          clicks,
        )
      : []),
    ...(gsc.evaluated ? await pageAlerts(projectId, gsc) : []),
    ...organicAlerts(sessions, clicks),
  ];
  return { gsc, gscAi, ga4: ga4Status, umami: umami.status, alerts };
}
