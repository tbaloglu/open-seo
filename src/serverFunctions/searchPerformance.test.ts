import { beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import type { GscPerformanceInput } from "@/server/features/gsc/searchAnalytics";
import type { GscSearchAnalyticsRow } from "@/server/lib/gscClient";
import {
  exportSearchPerformanceTable,
  getSearchPerformanceDetail,
  getSearchPerformanceReport,
  getSearchPerformanceTable,
} from "./searchPerformance";

const { getPerformance } = vi.hoisted(() => ({
  getPerformance:
    vi.fn<
      (input: GscPerformanceInput) => Promise<{ rows: GscSearchAnalyticsRow[] }>
    >(),
}));
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: { getPerformance },
  GscNotConnectedError: class extends Error {},
  isExpectedGrantFailure: () => false,
}));
vi.mock("@/serverFunctions/middleware", () => ({ requireProjectContext: [] }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      validator: (schema: z.ZodType) => ({
        handler:
          (
            handler: (input: {
              data: unknown;
              context: { projectId: string };
            }) => unknown,
          ) =>
          ({ data }: { data: unknown }) =>
            handler({
              data: schema.parse(data),
              context: { projectId: "authorized-project" },
            }),
      }),
    }),
  }),
}));

const data = {
  projectId: "authorized-project",
  dateRange: "last_28_days" as const,
  country: "SWE",
  device: "MOBILE" as const,
  pageFilter: { operator: "contains" as const, expression: "/collections/" },
  queryFilter: { operator: "equals" as const, expression: "OpenSEO" },
};
const filters = [
  { dimension: "device", operator: "equals", expression: "MOBILE" },
  { dimension: "page", ...data.pageFilter },
  { dimension: "query", ...data.queryFilter },
  { dimension: "country", operator: "equals", expression: "swe" },
];

const row = (key: string, clicks: number) => ({
  keys: [key],
  clicks,
  impressions: 100,
  ctr: 0.1,
});

describe("Search Performance combined filters", () => {
  beforeEach(() => {
    getPerformance.mockResolvedValue({ rows: [] });
  });

  it("applies the same filters to both totals periods and striking distance, keeping country options available", async () => {
    await getSearchPerformanceReport({ data });
    expect(getPerformance).toHaveBeenCalledTimes(4);
    for (const index of [0, 1, 2]) {
      expect(getPerformance.mock.calls[index][0]).toMatchObject({
        projectId: "authorized-project",
        filters,
      });
    }
    expect(getPerformance.mock.calls[3][0]).toMatchObject({
      dimensions: ["country"],
      filters: filters.slice(0, 3),
    });
  });

  it("reads Discover without queries: no striking-distance scan, query filter, or device filter", async () => {
    await getSearchPerformanceReport({
      data: { ...data, searchType: "discover" },
    });

    expect(getPerformance).toHaveBeenCalledTimes(3);
    // Totals for both periods, then the country list; Google rejects a device
    // filter on Discover and it has no queries, so both are dropped everywhere.
    const discoverFilters = [filters[1], filters[3]];
    for (const index of [0, 1]) {
      expect(getPerformance.mock.calls[index][0]).toMatchObject({
        type: "discover",
        dimensions: ["date"],
        filters: discoverFilters,
      });
    }
    expect(getPerformance.mock.calls[2][0]).toMatchObject({
      type: "discover",
      dimensions: ["country"],
      filters: discoverFilters.slice(0, 1),
    });
  });

  it("scans Google's largest page for striking distance, where the zero-click queries are", async () => {
    await getSearchPerformanceReport({ data });
    expect(getPerformance.mock.calls[2][0]).toMatchObject({
      dimensions: ["query", "page"],
      rowLimit: 25000,
    });
  });

  it("reads AI search without queries and compares its clicks with all clicks", async () => {
    getPerformance.mockImplementation(({ scope, dimensions }) =>
      Promise.resolve(
        dimensions?.[0] === "date"
          ? { rows: [row("2026-12-01", scope === "generativeAi" ? 5 : 20)] }
          : { rows: [] },
      ),
    );
    const report = await getSearchPerformanceReport({
      data: { ...data, searchScope: "generativeAi" },
    });

    expect(report).toMatchObject({
      totals: { clicks: 5 },
      overallClicks: { current: 20, previous: 20 },
      strikingDistance: [],
    });
    // Google rejects a query filter or dimension in this scope.
    for (const [request] of getPerformance.mock.calls) {
      expect(request.dimensions).not.toContain("query");
      expect(request.filters).not.toContainEqual(filters[2]);
    }
    await expect(
      getSearchPerformanceTable({
        data: { ...data, searchScope: "generativeAi", dimension: "query" },
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("gives each AI search page its clicks from every result", async () => {
    getPerformance.mockImplementation(({ scope }) =>
      Promise.resolve({
        rows:
          scope === "generativeAi"
            ? [row("/a", 3), row("/b", 1)]
            : [row("/a", 12)],
      }),
    );
    const table = await getSearchPerformanceTable({
      data: { ...data, searchScope: "generativeAi", dimension: "page" },
    });
    expect(table).toMatchObject({
      rows: [
        { key: "/a", clicks: 3, overallClicks: 12 },
        { key: "/b", clicks: 1, overallClicks: 0 },
      ],
    });
  });

  it("ignores a leftover AI search scope on Google News, which has none", async () => {
    await getSearchPerformanceReport({
      data: { ...data, searchType: "googleNews", searchScope: "generativeAi" },
    });
    expect(getPerformance.mock.calls[0][0]).toMatchObject({
      type: "googleNews",
      scope: "overall",
    });
  });

  it.each(["query", "page"] as const)(
    "keeps %s pagination and exports on the same filtered dataset",
    async (dimension) => {
      await getSearchPerformanceTable({
        data: { ...data, dimension, page: 2, pageSize: 25 },
      });
      await exportSearchPerformanceTable({ data: { ...data, dimension } });
      expect(getPerformance.mock.calls[0][0]).toMatchObject({
        dimensions: [dimension],
        filters,
        startRow: 25,
        rowLimit: 26,
      });
      // The previous period, which each row's change in clicks is read from.
      expect(getPerformance.mock.calls[1][0]).toMatchObject({
        dimensions: [dimension],
        filters,
      });
      expect(getPerformance.mock.calls[2][0]).toMatchObject({
        dimensions: [dimension],
        filters,
        rowLimit: 1000,
      });
    },
  );

  it("opens one page under the other filters, with its URL in place of the page text filter", async () => {
    const key = "https://example.com/collections/mugs";
    await getSearchPerformanceDetail({
      data: { ...data, dimension: "page", key },
    });
    // Both periods' daily rows, then the queries the page ranks for.
    expect(getPerformance).toHaveBeenCalledTimes(3);
    for (const index of [0, 1, 2]) {
      expect(getPerformance.mock.calls[index][0]).toMatchObject({
        filters: [
          filters[0],
          { dimension: "page", operator: "equals", expression: key },
          filters[2],
          filters[3],
        ],
      });
    }
    expect(getPerformance.mock.calls[2][0]).toMatchObject({
      dimensions: ["query"],
    });
  });

  it("reports the last-page row count instead of a full page for narrow filters", async () => {
    getPerformance.mockResolvedValue({
      rows: [
        {
          keys: ["soundsplitter"],
          clicks: 1,
          impressions: 1,
          ctr: 1,
          position: 6,
        },
      ],
    });
    const result = await getSearchPerformanceTable({
      data: { ...data, dimension: "query", page: 1, pageSize: 25 },
    });
    expect(result).toMatchObject({
      connected: true,
      hasNextPage: false,
      totalCount: 1,
    });
    getPerformance.mockResolvedValue({ rows: [] });
    const empty = await getSearchPerformanceTable({
      data: { ...data, dimension: "query", page: 1, pageSize: 25 },
    });
    expect(empty).toMatchObject({
      connected: true,
      hasNextPage: false,
      totalCount: 0,
    });
  });
});
