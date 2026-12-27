import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { DailyPulseService } from "./DailyPulseService";

// Organic sessions from the operator's own Umami, with GA4 beside it.

const { testDb } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb() };
});

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({
  runBatch: testDb.runBatch,
  DB_BATCH_SIZE: 100,
}));

// Umami's window: Nov 13–19 against Oct 16–Nov 12, Istanbul days.
const NOW = new Date("2026-11-20T12:00:00Z");
const istanbul = (date: string) => Date.parse(`${date}T00:00:00+03:00`);
const RECENT_START = istanbul("2026-11-13");
const BASELINE_START = istanbul("2026-10-16");

const fetchMock =
  vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

/** Umami's visits per window; `leadIn` is the days before the baseline. */
function umamiCounts(visits: {
  leadIn: number;
  baseline: number;
  recent: number;
}) {
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(input);
    if (url.pathname === "/api/websites") {
      return Response.json({
        data: [
          { id: "other", name: "Other", domain: "other.example" },
          { id: "site", name: "Site", domain: "site.example" },
        ],
        count: 2,
      });
    }
    expect(url.pathname).toBe("/api/websites/site/metrics/expanded");
    const startAt = Number(url.searchParams.get("startAt"));
    const organic =
      startAt === RECENT_START
        ? visits.recent
        : startAt === BASELINE_START
          ? visits.baseline
          : visits.leadIn;
    const row = { pageviews: 0, visitors: 0, bounces: 0, totaltime: 0 };
    return Response.json([
      { ...row, name: "organicSearch", visits: organic },
      { ...row, name: "direct", visits: organic > 0 ? 500 : 0 },
    ]);
  });
}

const pulse = () => DailyPulseService.compute("project", { now: NOW });

beforeAll(async () => {
  await testDb.seedProject();
  // GA4 fell too: 200 organic sessions, then 20.
  await testDb.client.executeMultiple(`
    UPDATE projects SET domain = 'www.site.example' WHERE id = 'project';
    INSERT INTO search_archive_periods (project_id, source, month, fetched_through, complete, row_count, fetched_at)
      VALUES ('project', 'ga4_site', '2026-10', '2026-10-31', 1, 1, '2026-11-05T00:00:00.000Z'),
             ('project', 'ga4_site', '2026-11', '2026-11-19', 0, 1, '2026-11-20T00:00:00.000Z');
    INSERT INTO ga4_daily_site (project_id, date, sessions, organic_sessions, key_events, organic_key_events)
      VALUES ('project', '2026-10-15', 200, 200, 0, 0), ('project', '2026-11-18', 20, 20, 0, 0);
  `);
});

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("UMAMI_HOST", "https://umami.example/");
  vi.stubEnv("UMAMI_API_KEY", "umami_key");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("daily pulse with the operator's Umami", () => {
  it("judges organic sessions on Umami's visits, once, with GA4 in the evidence", async () => {
    umamiCounts({ leadIn: 10, baseline: 400, recent: 40 });

    const { umami, alerts } = await pulse();

    expect(umami).toMatchObject({
      evaluated: true,
      recent: { start: "2026-11-13", end: "2026-11-19" },
    });
    expect(alerts).toEqual([
      expect.objectContaining({
        type: "organic_sessions_drop",
        baseline: 400,
        recent: 40,
      }),
    ]);
    expect(alerts[0].evidence).toContain("Umami, site geneli");
    expect(alerts[0].evidence).toContain(
      "GA4 organik oturumları (2026-11-12 – 2026-11-18, öncesi 2026-10-15 – 2026-11-11): son 7 günde 20, beklenen 50 (−60%).",
    );
    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(headers.get("Authorization")).toBe("Bearer umami_key");
  });

  it("uses GA4 while Umami started counting inside the baseline", async () => {
    umamiCounts({ leadIn: 0, baseline: 400, recent: 40 });

    const { umami, alerts } = await pulse();

    expect(!umami.evaluated && umami.reason).toContain("2026-10-16");
    expect(alerts).toEqual([
      expect.objectContaining({ baseline: 200, recent: 20 }),
    ]);
  });

  it("uses GA4 when Umami cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockImplementation(async () => new Response("", { status: 500 }));

    const { umami, alerts } = await pulse();

    expect(!umami.evaluated && umami.reason).toContain("answered 500");
    expect(alerts).toEqual([expect.objectContaining({ baseline: 200 })]);
  });

  it("never reads the operator's Umami on the hosted edition", async () => {
    vi.stubEnv("AUTH_MODE", "hosted");
    umamiCounts({ leadIn: 10, baseline: 400, recent: 40 });

    expect((await pulse()).umami.evaluated).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
