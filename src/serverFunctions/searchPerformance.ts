import { createServerFn } from "@tanstack/react-start";
import { AppError } from "@/server/lib/errors";
import {
  GscNotConnectedError,
  GscService,
  isExpectedGrantFailure,
} from "@/server/features/gsc/services/GscService";
import {
  GSC_API_MAX_ROW_LIMIT,
  resolveDateRange,
  type GscPerformanceFilter,
} from "@/server/features/gsc/searchAnalytics";
import {
  buildClickChanges,
  buildDailyTrend,
  buildStrikingDistanceRows,
  clicksLookup,
  previousPeriod,
  sumSearchTotals,
  toDimensionRows,
} from "@/server/features/gsc/searchPerformanceReport";
import { requireProjectContext } from "@/serverFunctions/middleware";
import type { GscSearchScope } from "@/shared/gsc";
import {
  effectiveSearchScope,
  searchSupportsQueries,
  type SearchPerformanceTableDimension,
  type SearchPerformanceType,
  searchPerformanceDetailInputSchema,
  searchPerformanceDimensionInputSchema,
  searchPerformanceInputSchema,
  searchPerformanceTableInputSchema,
} from "@/types/schemas/search-performance";

// dimensions:["date"] returns one row per day; the longest range is ~92 days.
const DAILY_ROW_LIMIT = 200;
const COUNTRY_ROW_LIMIT = 25;
// Export pulls the whole dimension in one shot, capped at GSC's per-call max
// (GSC_MAX_ROW_LIMIT). Large stores get everything up to this ceiling.
const EXPORT_ROW_LIMIT = 1000;
// Each period's top rows by clicks, compared to find what changed.
const COMPARISON_ROW_LIMIT = 1000;
const RELATED_ROW_LIMIT = 10;

/** The search type and scope Google gets, and whether that view has queries.
 *  A view without queries (Discover, Google News, AI search) is refused when
 *  asked for a query table, rather than sent to Google to fail there. */
function resolveView(data: {
  searchType: SearchPerformanceType;
  searchScope: GscSearchScope;
  dimension?: SearchPerformanceTableDimension;
}) {
  const type = data.searchType;
  const scope = effectiveSearchScope(type, data.searchScope);
  const hasQueries = searchSupportsQueries(type, scope);
  if (data.dimension === "query" && !hasQueries) {
    throw new AppError(
      "VALIDATION_ERROR",
      "This Search Console view does not report individual queries.",
    );
  }
  return { type, scope, hasQueries };
}

/** Build GSC filter groups shared by every call. Device, page, and query apply everywhere;
 *  country applies everywhere except the country breakdown itself (so the
 *  dropdown keeps every option visible while one country is selected).
 *  Google rejects a device filter on Discover, so a leftover device in an old
 *  link is dropped there. */
function buildGscFilters(data: {
  searchType: SearchPerformanceType;
  searchScope: GscSearchScope;
  device?: string;
  country?: string;
  pageFilter?: { operator: "contains" | "equals"; expression: string };
  queryFilter?: { operator: "contains" | "equals"; expression: string };
}): {
  nonCountryFilters: GscPerformanceFilter[];
  filters: GscPerformanceFilter[];
} {
  const nonCountryFilters: GscPerformanceFilter[] =
    data.device && data.searchType !== "discover"
      ? [{ dimension: "device", operator: "equals", expression: data.device }]
      : [];
  if (data.pageFilter)
    nonCountryFilters.push({ dimension: "page", ...data.pageFilter });
  // Discover, Google News and AI search have no query dimension to filter on.
  if (
    data.queryFilter &&
    searchSupportsQueries(
      data.searchType,
      effectiveSearchScope(data.searchType, data.searchScope),
    )
  )
    nonCountryFilters.push({ dimension: "query", ...data.queryFilter });
  const filters: GscPerformanceFilter[] = data.country
    ? [
        ...nonCountryFilters,
        { dimension: "country", operator: "equals", expression: data.country },
      ]
    : nonCountryFilters;
  return { nonCountryFilters, filters };
}

/** Not connected, or a dead/denied grant (token failure or 401/403): the page
 *  renders the connect card. Other statuses (429, 5xx) are real faults. */
function isExpectedConnectionFailure(error: unknown): boolean {
  return error instanceof GscNotConnectedError || isExpectedGrantFailure(error);
}

/**
 * The Search Performance overview: current + previous-period totals, the
 * striking-distance rows, and the country list that powers the filter dropdown.
 * The queries/pages tables paginate separately (getSearchPerformanceTable) so
 * page-flips never re-run the striking-distance scan. All first-party GSC data,
 * free.
 */
export const getSearchPerformanceReport = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(searchPerformanceInputSchema)
  .handler(async ({ data, context }) => {
    const { startDate, endDate } = resolveDateRange({
      dateRange: data.dateRange,
    });
    const prev = previousPeriod(startDate, endDate);
    const projectId = context.projectId;
    const { nonCountryFilters, filters } = buildGscFilters(data);
    const { type, scope, hasQueries } = resolveView(data);
    const isAi = scope === "generativeAi";
    const daily = {
      projectId,
      type,
      dimensions: ["date" as const],
      filters,
      rowLimit: DAILY_ROW_LIMIT,
    };
    const none = { rows: [] };

    try {
      const [
        current,
        previous,
        queryPages,
        countries,
        overall,
        previousOverall,
      ] = await Promise.all([
        GscService.getPerformance({ ...daily, scope, startDate, endDate }),
        GscService.getPerformance({ ...daily, scope, ...prev }),
        // Striking distance needs queries and positions, which only overall
        // web search has.
        hasQueries
          ? GscService.getPerformance({
              projectId,
              startDate,
              endDate,
              type,
              dimensions: ["query", "page"],
              filters,
              // Rows come sorted by clicks; most of the 5..20 band has none,
              // so read Google's largest page to reach it.
              rowLimit: GSC_API_MAX_ROW_LIMIT,
            })
          : none,
        GscService.getPerformance({
          projectId,
          startDate,
          endDate,
          type,
          scope,
          dimensions: ["country"],
          filters: nonCountryFilters,
          rowLimit: COUNTRY_ROW_LIMIT,
        }),
        // All clicks, which the AI search clicks are a share of.
        isAi
          ? GscService.getPerformance({ ...daily, startDate, endDate })
          : none,
        isAi ? GscService.getPerformance({ ...daily, ...prev }) : none,
      ]);

      return {
        connected: true as const,
        range: {
          startDate,
          endDate,
          prevStartDate: prev.startDate,
          prevEndDate: prev.endDate,
        },
        totals: sumSearchTotals(current.rows),
        prevTotals: sumSearchTotals(previous.rows),
        /** Clicks from every result, AI features included. Null outside the
         *  AI search view. */
        overallClicks: isAi
          ? {
              current: sumSearchTotals(overall.rows).clicks,
              previous: sumSearchTotals(previousOverall.rows).clicks,
            }
          : null,
        trend: buildDailyTrend(current.rows, startDate, endDate),
        prevTrend: buildDailyTrend(previous.rows, prev.startDate, prev.endDate),
        strikingDistance: buildStrikingDistanceRows(queryPages.rows),
        countries: toDimensionRows(countries.rows),
      };
    } catch (error) {
      if (isExpectedConnectionFailure(error)) {
        return { connected: false as const };
      }
      throw error;
    }
  });

/**
 * One page of the queries or pages table, paginated server-side against GSC via
 * `startRow` so it scales to large properties. GSC returns no total count, so we
 * fetch one extra row to detect a next page. Each row also carries its clicks
 * in the previous period and, in the AI search view, the page's clicks from
 * every result. All first-party GSC data, free.
 */
export const getSearchPerformanceTable = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(searchPerformanceTableInputSchema)
  .handler(async ({ data, context }) => {
    const { startDate, endDate } = resolveDateRange({
      dateRange: data.dateRange,
    });
    const prev = previousPeriod(startDate, endDate);
    const { filters } = buildGscFilters(data);
    const offset = (data.page - 1) * data.pageSize;
    const { type, scope } = resolveView(data);
    const isAi = scope === "generativeAi";
    const dimension = {
      projectId: context.projectId,
      type,
      dimensions: [data.dimension],
      filters,
    };

    try {
      const [result, previous, overall] = await Promise.all([
        GscService.getPerformance({
          ...dimension,
          scope,
          startDate,
          endDate,
          // One extra row tells us whether a further page exists.
          rowLimit: data.pageSize + 1,
          startRow: offset,
        }),
        GscService.getPerformance({
          ...dimension,
          scope,
          startDate: prev.startDate,
          endDate: prev.endDate,
          rowLimit: COMPARISON_ROW_LIMIT,
        }),
        isAi
          ? GscService.getPerformance({
              ...dimension,
              startDate,
              endDate,
              rowLimit: GSC_API_MAX_ROW_LIMIT,
            })
          : null,
      ]);

      const previousClicks = clicksLookup(previous.rows, COMPARISON_ROW_LIMIT);
      const overallClicks = overall
        ? clicksLookup(overall.rows, GSC_API_MAX_ROW_LIMIT)
        : null;
      const fetched = toDimensionRows(result.rows).map((row) => ({
        ...row,
        prevClicks: previousClicks(row.key),
        overallClicks: overallClicks?.(row.key) ?? null,
      }));
      const hasNextPage = fetched.length > data.pageSize;
      const rows = hasNextPage ? fetched.slice(0, data.pageSize) : fetched;

      return {
        connected: true as const,
        dimension: data.dimension,
        page: data.page,
        pageSize: data.pageSize,
        hasNextPage,
        totalCount:
          !hasNextPage && (offset === 0 || rows.length > 0)
            ? offset + rows.length
            : null,
        rows,
      };
    } catch (error) {
      if (isExpectedConnectionFailure(error)) {
        return { connected: false as const };
      }
      throw error;
    }
  });

/**
 * The full queries/pages dataset for CSV/Sheets export (capped at
 * EXPORT_ROW_LIMIT), rather than only the visible page.
 */
export const exportSearchPerformanceTable = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(searchPerformanceDimensionInputSchema)
  .handler(async ({ data, context }) => {
    const { startDate, endDate } = resolveDateRange({
      dateRange: data.dateRange,
    });
    const { filters } = buildGscFilters(data);
    const { type, scope } = resolveView(data);

    const result = await GscService.getPerformance({
      projectId: context.projectId,
      startDate,
      endDate,
      type,
      scope,
      dimensions: [data.dimension],
      filters,
      rowLimit: EXPORT_ROW_LIMIT,
    });

    return {
      dimension: data.dimension,
      rows: toDimensionRows(result.rows),
    };
  });

/**
 * The queries or pages that gained and lost the most clicks against the
 * previous period, under the page's filters.
 */
export const getSearchPerformanceChanges = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(searchPerformanceDimensionInputSchema)
  .handler(async ({ data, context }) => {
    const { startDate, endDate } = resolveDateRange({
      dateRange: data.dateRange,
    });
    const prev = previousPeriod(startDate, endDate);
    const { filters } = buildGscFilters(data);
    const { type, scope } = resolveView(data);
    const dimension = {
      projectId: context.projectId,
      type,
      scope,
      dimensions: [data.dimension],
      filters,
      rowLimit: COMPARISON_ROW_LIMIT,
    };

    try {
      const [current, previous] = await Promise.all([
        GscService.getPerformance({ ...dimension, startDate, endDate }),
        GscService.getPerformance({
          ...dimension,
          startDate: prev.startDate,
          endDate: prev.endDate,
        }),
      ]);
      return {
        connected: true as const,
        ...buildClickChanges(current.rows, previous.rows, COMPARISON_ROW_LIMIT),
      };
    } catch (error) {
      if (isExpectedConnectionFailure(error)) {
        return { connected: false as const };
      }
      throw error;
    }
  });

/**
 * One query or page under the page's filters: its totals and daily trend for
 * both periods, and the pages that rank for the query (or the queries the page
 * ranks for). Views without queries skip the related list.
 */
export const getSearchPerformanceDetail = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(searchPerformanceDetailInputSchema)
  .handler(async ({ data, context }) => {
    const { startDate, endDate } = resolveDateRange({
      dateRange: data.dateRange,
    });
    const prev = previousPeriod(startDate, endDate);
    // The row's own key replaces any text filter on its dimension.
    const key = { operator: "equals" as const, expression: data.key };
    const { filters } = buildGscFilters({
      ...data,
      ...(data.dimension === "page"
        ? { pageFilter: key }
        : { queryFilter: key }),
    });
    const { type, scope, hasQueries } = resolveView(data);
    const target = { projectId: context.projectId, type, scope };
    const daily = {
      ...target,
      dimensions: ["date" as const],
      filters,
      rowLimit: DAILY_ROW_LIMIT,
    };

    try {
      const [current, previous, related] = await Promise.all([
        GscService.getPerformance({ ...daily, startDate, endDate }),
        GscService.getPerformance({
          ...daily,
          startDate: prev.startDate,
          endDate: prev.endDate,
        }),
        hasQueries
          ? GscService.getPerformance({
              ...target,
              startDate,
              endDate,
              dimensions: [data.dimension === "page" ? "query" : "page"],
              filters,
              rowLimit: RELATED_ROW_LIMIT,
            })
          : { rows: [] },
      ]);
      return {
        connected: true as const,
        totals: sumSearchTotals(current.rows),
        prevTotals: sumSearchTotals(previous.rows),
        trend: buildDailyTrend(current.rows, startDate, endDate),
        prevTrend: buildDailyTrend(previous.rows, prev.startDate, prev.endDate),
        related: toDimensionRows(related.rows),
      };
    } catch (error) {
      if (isExpectedConnectionFailure(error)) {
        return { connected: false as const };
      }
      throw error;
    }
  });
