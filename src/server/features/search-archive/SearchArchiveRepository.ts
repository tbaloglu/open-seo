import { and, eq, gte, lte, sql } from "drizzle-orm";
import { pick } from "remeda";
import { getDatabaseProvider } from "@/db/provider";
import {
  ga4DailyPage,
  ga4DailySite,
  gscAiDailyPage,
  gscAiDailySite,
  gscDailyPage,
  gscDailySite,
  gscMonthlyQueryPage,
} from "@/db/schema";
import { DB_BATCH_SIZE, runBatch, type BatchStatement } from "@/db/runBatch";

// Writes of the search archive, keyed by project_id. The archive job runs in a Workflow started for an already-authorized project.

type GscMetricsRow = {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

/** Days (or, for monthly rows, months) a fetch covers, inclusive. */
type Window = { from: string; to: string };

type BatchExecutor = Parameters<Parameters<typeof runBatch>[0]>[0];

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Upserts rows in batches. D1 binds at most 100 parameters per statement;
 * Postgres takes far more, so it gets 1,000 rows per statement. With `clear`,
 * the window's old rows are deleted in the same atomic batch as the first
 * rows, so rows Google no longer reports disappear. Every batch is safe to
 * repeat: a retried fetch clears the window again and rewrites it.
 */
async function writeRows<T>(
  rows: T[],
  columnsPerRow: number,
  build: (tx: BatchExecutor, rows: T[]) => BatchStatement,
  clear?: (tx: BatchExecutor) => BatchStatement,
) {
  const perStatement =
    getDatabaseProvider() === "postgres"
      ? 1_000
      : // A few parameters short of D1's 100, as a margin.
        Math.floor(96 / columnsPerRow);
  const groups = chunk(chunk(rows, perStatement), DB_BATCH_SIZE - 1);
  if (groups.length === 0 && clear) {
    await runBatch((tx) => [clear(tx)]);
    return;
  }
  for (const [index, group] of groups.entries()) {
    await runBatch((tx) => [
      ...(index === 0 && clear ? [clear(tx)] : []),
      ...group.map((part) => build(tx, part)),
    ]);
  }
}

const excludedMetrics = {
  clicks: sql`excluded.clicks`,
  impressions: sql`excluded.impressions`,
  ctr: sql`excluded.ctr`,
  position: sql`excluded.position`,
};

async function upsertGscDailySite(
  projectId: string,
  rows: Array<GscMetricsRow & { date: string; device: string }>,
  clear?: Window,
) {
  await writeRows(
    rows,
    7,
    (tx, part) =>
      tx
        .insert(gscDailySite)
        .values(part.map((row) => ({ projectId, ...row })))
        .onConflictDoUpdate({
          target: [
            gscDailySite.projectId,
            gscDailySite.date,
            gscDailySite.device,
          ],
          set: excludedMetrics,
        }),
    clear &&
      ((tx) =>
        tx
          .delete(gscDailySite)
          .where(
            and(
              eq(gscDailySite.projectId, projectId),
              gte(gscDailySite.date, clear.from),
              lte(gscDailySite.date, clear.to),
            ),
          )),
  );
}

async function upsertGscDailyPage(
  projectId: string,
  rows: Array<GscMetricsRow & { date: string; page: string }>,
  clear?: Window,
) {
  await writeRows(
    rows,
    7,
    (tx, part) =>
      tx
        .insert(gscDailyPage)
        .values(part.map((row) => ({ projectId, ...row })))
        .onConflictDoUpdate({
          target: [
            gscDailyPage.projectId,
            gscDailyPage.date,
            gscDailyPage.page,
          ],
          set: excludedMetrics,
        }),
    clear &&
      ((tx) =>
        tx
          .delete(gscDailyPage)
          .where(
            and(
              eq(gscDailyPage.projectId, projectId),
              gte(gscDailyPage.date, clear.from),
              lte(gscDailyPage.date, clear.to),
            ),
          )),
  );
}

async function upsertGscAiDailySite(
  projectId: string,
  rows: Array<{
    date: string;
    clicks: number;
    impressions: number;
  }>,
  clear?: Window,
) {
  await writeRows(
    rows,
    4,
    (tx, part) =>
      tx
        .insert(gscAiDailySite)
        .values(part.map((row) => ({ projectId, ...row })))
        .onConflictDoUpdate({
          target: [gscAiDailySite.projectId, gscAiDailySite.date],
          set: pick(excludedMetrics, ["clicks", "impressions"]),
        }),
    clear &&
      ((tx) =>
        tx
          .delete(gscAiDailySite)
          .where(
            and(
              eq(gscAiDailySite.projectId, projectId),
              gte(gscAiDailySite.date, clear.from),
              lte(gscAiDailySite.date, clear.to),
            ),
          )),
  );
}

async function upsertGscAiDailyPage(
  projectId: string,
  rows: Array<{
    date: string;
    page: string;
    clicks: number;
    impressions: number;
  }>,
  clear?: Window,
) {
  await writeRows(
    rows,
    5,
    (tx, part) =>
      tx
        .insert(gscAiDailyPage)
        .values(part.map((row) => ({ projectId, ...row })))
        .onConflictDoUpdate({
          target: [
            gscAiDailyPage.projectId,
            gscAiDailyPage.date,
            gscAiDailyPage.page,
          ],
          set: pick(excludedMetrics, ["clicks", "impressions"]),
        }),
    clear &&
      ((tx) =>
        tx
          .delete(gscAiDailyPage)
          .where(
            and(
              eq(gscAiDailyPage.projectId, projectId),
              gte(gscAiDailyPage.date, clear.from),
              lte(gscAiDailyPage.date, clear.to),
            ),
          )),
  );
}

async function upsertGscMonthlyQueryPage(
  projectId: string,
  rows: Array<GscMetricsRow & { month: string; query: string; page: string }>,
  clear?: Window,
) {
  await writeRows(
    rows,
    8,
    (tx, part) =>
      tx
        .insert(gscMonthlyQueryPage)
        .values(part.map((row) => ({ projectId, ...row })))
        .onConflictDoUpdate({
          target: [
            gscMonthlyQueryPage.projectId,
            gscMonthlyQueryPage.month,
            gscMonthlyQueryPage.query,
            gscMonthlyQueryPage.page,
          ],
          set: excludedMetrics,
        }),
    clear &&
      ((tx) =>
        tx
          .delete(gscMonthlyQueryPage)
          .where(
            and(
              eq(gscMonthlyQueryPage.projectId, projectId),
              gte(gscMonthlyQueryPage.month, clear.from),
              lte(gscMonthlyQueryPage.month, clear.to),
            ),
          )),
  );
}

async function upsertGa4DailySite(
  projectId: string,
  rows: Array<{
    date: string;
    sessions: number;
    organicSessions: number;
    keyEvents: number;
    organicKeyEvents: number;
  }>,
  clear?: Window,
) {
  await writeRows(
    rows,
    6,
    (tx, part) =>
      tx
        .insert(ga4DailySite)
        .values(part.map((row) => ({ projectId, ...row })))
        .onConflictDoUpdate({
          target: [ga4DailySite.projectId, ga4DailySite.date],
          set: {
            sessions: sql`excluded.sessions`,
            organicSessions: sql`excluded.organic_sessions`,
            keyEvents: sql`excluded.key_events`,
            organicKeyEvents: sql`excluded.organic_key_events`,
          },
        }),
    clear &&
      ((tx) =>
        tx
          .delete(ga4DailySite)
          .where(
            and(
              eq(ga4DailySite.projectId, projectId),
              gte(ga4DailySite.date, clear.from),
              lte(ga4DailySite.date, clear.to),
            ),
          )),
  );
}

async function upsertGa4DailyPage(
  projectId: string,
  rows: Array<{ date: string; pagePath: string; organicSessions: number }>,
  clear?: Window,
) {
  await writeRows(
    rows,
    4,
    (tx, part) =>
      tx
        .insert(ga4DailyPage)
        .values(part.map((row) => ({ projectId, ...row })))
        .onConflictDoUpdate({
          target: [
            ga4DailyPage.projectId,
            ga4DailyPage.date,
            ga4DailyPage.pagePath,
          ],
          set: { organicSessions: sql`excluded.organic_sessions` },
        }),
    clear &&
      ((tx) =>
        tx
          .delete(ga4DailyPage)
          .where(
            and(
              eq(ga4DailyPage.projectId, projectId),
              gte(ga4DailyPage.date, clear.from),
              lte(ga4DailyPage.date, clear.to),
            ),
          )),
  );
}

export const SearchArchiveRepository = {
  upsertGscDailySite,
  upsertGscDailyPage,
  upsertGscAiDailySite,
  upsertGscAiDailyPage,
  upsertGscMonthlyQueryPage,
  upsertGa4DailySite,
  upsertGa4DailyPage,
};
