import { dateInTimeZone } from "@/server/features/analytics/analyticsDates";
import { SeoTaskRepository } from "@/server/features/seo-tasks/repositories/SeoTaskRepository";
import { SeoTaskService } from "@/server/features/seo-tasks/services/SeoTaskService";
import type { SeoTask } from "@/shared/seo-tasks";
import { compute, PULSE_TIME_ZONE } from "./pulseAlerts";
import {
  canonicalKey,
  legacyMarkerOf,
  markerOf,
  PULSE_ALERT_TYPES,
  TITLE_LABELS,
  type PulseAlertType,
} from "./pulseShared";

// The daily pulse's tasks: after each successful archive run the alerts
// (pulseAlerts.ts) are written to the project's SEO tasks as proposals, one
// open task per alert and page.

const CODE_PREFIX = "N-";

/**
 * A closed (done or dropped) alert task holds back the same alert this long,
 * so a page the owner removed on purpose is not proposed again every day.
 * Only tasks the current rules wrote (evidence marked `[nabız/2: …]`) hold
 * anything back: the first rules' false alerts, once dropped, must not hide
 * real ones.
 */
const CLOSED_ALERT_QUIET_DAYS = 28;

const OPEN_STATUSES: ReadonlySet<string> = new Set([
  "proposed",
  "selected",
  "in_progress",
]);

const DESCRIPTIONS: Record<PulseAlertType, string> = {
  traffic_drop:
    "Sayfanın Search Console tıklamaları son 7 günde, önceki 28 günün temposuna göre belirgin düştü. Sıra kaybı, başlık ya da içerik değişikliği, rakip ya da mevsim etkisi olabilir; sayfanın aramalarına bakın.",
  page_disappeared:
    "Önceki 28 günde gösterim alan sayfa son 7 günde hiç gösterim almadı. Dizinden çıkmış olabilir (noindex, yönlendirme, 404, canonical); URL Denetimi ile kontrol edin.",
  rising_page:
    "Sayfanın gösterimleri son 7 günde, önceki 28 günün temposuna göre hızla arttı. Yükselen aramaları görmek ve sayfayı onlara göre güçlendirmek için bir fırsat.",
  organic_sessions_drop:
    "Sitenin aramadan gelen ziyaretleri (organik oturum) son 7 günde, önceki 28 günün temposuna göre sert düştü. Search Console tıklamalarıyla karşılaştırın; ölçüm (etiket) sorunu da olabilir.",
  site_clicks_drop:
    "Sitenin Search Console tıklamaları son 7 günde, önceki 28 günün temposuna göre sert düştü. Gösterim ve ortalama sıra değişimine, son yayınlara ve Google güncellemelerine bakın.",
  ai_clicks_drop:
    "Google'ın yapay zekâ özelliklerinden (AI Overviews, AI Mode) gelen tıklamalar son 7 günde, önceki 28 günün temposuna göre sert düştü. Yanıtlarda kaynak gösterilen sayfalar değişmiş olabilir; Arama Performansı'nda \"AI search\" seçiliyken sayfalara bakın.",
  host_change:
    "Google sayfaları son 7 günde başka bir adresle (www ya da www'siz) göstermeye başladı. Tercih edilen adres, canonical etiketleri ve 301 yönlendirmeleri tutarlı mı kontrol edin.",
};

/**
 * The alert type a pulse task was written for: from the marker that starts
 * its evidence (either version), else (evidence edited away) from its title's
 * label.
 */
function alertTypeOf(task: SeoTask): PulseAlertType | null {
  return (
    PULSE_ALERT_TYPES.find(
      (type) =>
        task.evidence?.startsWith(markerOf(type)) ||
        task.evidence?.startsWith(legacyMarkerOf(type)),
    ) ??
    PULSE_ALERT_TYPES.find((type) =>
      task.title.startsWith(`${TITLE_LABELS[type]}:`),
    ) ??
    null
  );
}

const SITE_WIDE_TYPES: ReadonlySet<PulseAlertType> = new Set([
  "site_clicks_drop",
  "ai_clicks_drop",
  "organic_sessions_drop",
  "host_change",
]);

/**
 * One alert per type and page (www and bare-host addresses are one page); a
 * site-wide alert is one per type, whatever URLs its task lists.
 */
const alertKey = (type: PulseAlertType, url: string | null) =>
  SITE_WIDE_TYPES.has(type) ? type : `${type} ${url ? canonicalKey(url) : ""}`;

/**
 * Computes today's alerts and writes them to the project's SEO tasks. An
 * alert whose open task (proposed, selected or in progress) exists only
 * refreshes that task's evidence; one closed within CLOSED_ALERT_QUIET_DAYS is
 * skipped; otherwise a proposed task is created with code N-YYYYMMDD-<n>.
 * Running it again the same day changes nothing but the evidence.
 */
async function recordAlerts(projectId: string, now: Date = new Date()) {
  const pulse = await compute(projectId, { now });
  if (pulse.alerts.length === 0) {
    return { alerts: 0, created: 0, updated: 0, skipped: 0, errors: 0 };
  }
  const existing = await SeoTaskRepository.listByCodePrefix(
    projectId,
    CODE_PREFIX,
  );
  const quietSince = new Date(
    now.getTime() - CLOSED_ALERT_QUIET_DAYS * 24 * 60 * 60_000,
  ).toISOString();
  const open = new Map<string, SeoTask>();
  const quiet = new Set<string>();
  for (const task of existing) {
    const type = alertTypeOf(task);
    if (!type) continue;
    const key = alertKey(type, task.affectedUrls[0] ?? null);
    if (OPEN_STATUSES.has(task.status)) open.set(key, task);
    else if (
      task.statusChangedAt >= quietSince &&
      task.evidence?.startsWith(markerOf(type))
    ) {
      quiet.add(key);
    }
  }

  const day = dateInTimeZone(now, PULSE_TIME_ZONE).replaceAll("-", "");
  const dayPrefix = `${CODE_PREFIX}${day}-`;
  let next =
    Math.max(
      0,
      ...existing
        .map((task) => task.code ?? "")
        .filter((code) => code.startsWith(dayPrefix))
        .map((code) => Number(code.slice(dayPrefix.length)) || 0),
    ) + 1;

  let skipped = 0;
  const writes: Parameters<typeof SeoTaskService.save>[0]["tasks"] = [];
  for (const alert of pulse.alerts) {
    const key = alertKey(alert.type, alert.url);
    const task = open.get(key);
    if (task) {
      // The page may now be reported under its other address; URLs the
      // owner added after it stay.
      const url = SITE_WIDE_TYPES.has(alert.type) ? null : alert.url;
      writes.push({
        id: task.id,
        evidence: alert.evidence,
        ...(url && task.affectedUrls[0] !== url
          ? {
              affectedUrls: [
                url,
                ...task.affectedUrls.slice(1).filter((other) => other !== url),
              ],
            }
          : {}),
      });
    } else if (quiet.has(key)) {
      skipped++;
    } else {
      writes.push({
        code: `${dayPrefix}${next++}`,
        title: alert.title,
        description: DESCRIPTIONS[alert.type],
        evidence: alert.evidence,
        affectedUrls: alert.url ? [alert.url] : [],
        priority: alert.priority,
        size: "S",
        status: "proposed",
      });
    }
  }
  const outcomes =
    writes.length > 0
      ? await SeoTaskService.save({ projectId, tasks: writes })
      : [];
  for (const outcome of outcomes) {
    if (outcome.action === "error") {
      console.error(
        `[daily-pulse] project ${projectId}: could not save alert: ${outcome.message}`,
      );
    }
  }
  return {
    alerts: pulse.alerts.length,
    created: outcomes.filter((outcome) => outcome.action === "created").length,
    updated: outcomes.filter((outcome) => outcome.action === "updated").length,
    skipped,
    errors: outcomes.filter((outcome) => outcome.action === "error").length,
  };
}

export const DailyPulseService = { compute, recordAlerts };
