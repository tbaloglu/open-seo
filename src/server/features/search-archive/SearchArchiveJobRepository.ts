import { and, eq, inArray, max, min, ne, or } from "drizzle-orm";
import { omit } from "remeda";
import { db } from "@/db";
import { searchArchivePeriods, searchArchiveRuns } from "@/db/schema";
import type { ArchiveMode, ArchiveSource } from "./archivePlan";

// The archive job's bookkeeping, keyed by project_id: its latest run, and per
// source and month how far it has read.

async function listPeriods(projectId: string, source: ArchiveSource) {
  return db
    .select({
      month: searchArchivePeriods.month,
      fetchedThrough: searchArchivePeriods.fetchedThrough,
      complete: searchArchivePeriods.complete,
      fetchedAt: searchArchivePeriods.fetchedAt,
    })
    .from(searchArchivePeriods)
    .where(
      and(
        eq(searchArchivePeriods.projectId, projectId),
        eq(searchArchivePeriods.source, source),
      ),
    );
}

async function recordPeriod(row: typeof searchArchivePeriods.$inferInsert) {
  await db
    .insert(searchArchivePeriods)
    .values(row)
    .onConflictDoUpdate({
      target: [
        searchArchivePeriods.projectId,
        searchArchivePeriods.source,
        searchArchivePeriods.month,
      ],
      set: {
        fetchedThrough: row.fetchedThrough,
        complete: row.complete,
        rowCount: row.rowCount,
        fetchedAt: row.fetchedAt,
      },
    });
}

/** Per source: the archived months' range and the last fetch. */
async function coverage(projectId: string) {
  return db
    .select({
      source: searchArchivePeriods.source,
      firstMonth: min(searchArchivePeriods.month),
      lastDate: max(searchArchivePeriods.fetchedThrough),
      lastFetchedAt: max(searchArchivePeriods.fetchedAt),
    })
    .from(searchArchivePeriods)
    .where(eq(searchArchivePeriods.projectId, projectId))
    .groupBy(searchArchivePeriods.source);
}

async function getRun(projectId: string) {
  const [row] = await db
    .select()
    .from(searchArchiveRuns)
    .where(eq(searchArchiveRuns.projectId, projectId))
    .limit(1);
  return row ?? null;
}

/** Run ids of the archive workflows running in any of these projects. */
async function getRunningRunIds(projectIds: string[]) {
  const rows = await db
    .select({ runId: searchArchiveRuns.runId })
    .from(searchArchiveRuns)
    .where(
      and(
        inArray(searchArchiveRuns.projectId, projectIds),
        eq(searchArchiveRuns.status, "running"),
      ),
    );
  return rows.map((row) => row.runId);
}

/**
 * Makes this run the project's running run, unless another one is running.
 * The condition is in the write itself, so of two starts racing only one
 * claims the slot. `replacing` is the stopped run the caller saw still marked
 * running; only that run, not a newer one, may be taken over.
 */
async function claimRun(
  row: {
    projectId: string;
    runId: string;
    mode: ArchiveMode;
    startedAt: string;
  },
  replacing: string | null,
): Promise<boolean> {
  const values = {
    ...row,
    status: "running" as const,
    finishedAt: null,
    rowsWritten: 0,
    note: null,
  };
  const claimed = await db
    .insert(searchArchiveRuns)
    .values(values)
    .onConflictDoUpdate({
      target: searchArchiveRuns.projectId,
      set: omit(values, ["projectId"]),
      setWhere: replacing
        ? or(
            ne(searchArchiveRuns.status, "running"),
            eq(searchArchiveRuns.runId, replacing),
          )
        : ne(searchArchiveRuns.status, "running"),
    })
    .returning({ runId: searchArchiveRuns.runId });
  return claimed.length > 0;
}

/** Updates the run only while it is still the project's latest run. */
async function updateRun(
  projectId: string,
  runId: string,
  fields: Partial<
    Pick<
      typeof searchArchiveRuns.$inferInsert,
      "status" | "finishedAt" | "rowsWritten" | "note"
    >
  >,
) {
  await db
    .update(searchArchiveRuns)
    .set(fields)
    .where(
      and(
        eq(searchArchiveRuns.projectId, projectId),
        eq(searchArchiveRuns.runId, runId),
      ),
    );
}

export const SearchArchiveJobRepository = {
  listPeriods,
  recordPeriod,
  coverage,
  getRun,
  getRunningRunIds,
  claimRun,
  updateRun,
};
