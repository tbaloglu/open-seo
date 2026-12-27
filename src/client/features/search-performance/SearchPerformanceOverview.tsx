import { Card, CardContent } from "@/client/components/ui/card";
import { Spinner } from "@/client/components/ui/spinner";
import { BiggestChangesCard } from "@/client/features/search-performance/SearchPerformanceChanges";
import { SearchPerformanceChart } from "@/client/features/search-performance/SearchPerformanceChart";
import {
  formatCtr,
  type Report,
} from "@/client/features/search-performance/SearchPerformanceColumns";
import { SearchPerformanceSelects } from "@/client/features/search-performance/SearchPerformanceSelects";
import type {
  DetailSelection,
  FilterInput,
} from "@/client/features/search-performance/searchPerformanceQueries";
import type { SearchPerformanceSearch } from "@/types/schemas/search-performance";

/** What the AI search view covers, and its share of all clicks. */
function AiSearchNote({
  clicks,
  prevClicks,
  overallClicks,
}: {
  clicks: number;
  prevClicks: number;
  overallClicks: NonNullable<Report["overallClicks"]>;
}) {
  const { current, previous } = overallClicks;
  return (
    <p className="text-sm text-muted-foreground">
      {current > 0 ? (
        <>
          <span className="font-medium text-foreground">
            {formatCtr(clicks / current)} of your clicks
          </span>{" "}
          came from Google&apos;s AI features, such as AI Overviews and AI Mode
          {previous > 0
            ? ` (${formatCtr(prevClicks / previous)} in the previous period)`
            : ""}
          .{" "}
        </>
      ) : null}
      Google reports pages only here, without queries or positions, from May 18,
      2026.
    </p>
  );
}

/**
 * The part of the page above the tables: the filters that scope everything,
 * the metric chart, and the biggest changes against the previous period.
 */
export function SearchPerformanceOverview({
  projectId,
  report,
  search,
  onSearchChange,
  filterInput,
  hasQueries,
  isFetching,
  isPlaceholderData,
  onSelect,
}: {
  projectId: string;
  report: Report;
  search: SearchPerformanceSearch;
  onSearchChange: (update: Partial<SearchPerformanceSearch>) => void;
  filterInput: FilterInput;
  /** Discover, Google News and AI search report pages only, with no position. */
  hasQueries: boolean;
  isFetching: boolean;
  /** The previous filters' report is still on screen while the next loads. */
  isPlaceholderData: boolean;
  onSelect: (selection: DetailSelection) => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <SearchPerformanceSelects
          search={search}
          countries={report.countries}
          onSearchChange={onSearchChange}
        />
        {isFetching ? (
          <Spinner className="size-4 text-muted-foreground" />
        ) : null}
      </div>
      {report.overallClicks ? (
        <AiSearchNote
          clicks={report.totals.clicks}
          prevClicks={report.prevTotals.clicks}
          overallClicks={report.overallClicks}
        />
      ) : null}
      <Card
        size="lg"
        className={`transition-opacity ${isPlaceholderData ? "opacity-50" : ""}`}
      >
        <CardContent>
          <SearchPerformanceChart
            // A view without position drops that metric.
            key={hasQueries ? "queries" : "pages"}
            totals={report.totals}
            prevTotals={report.prevTotals}
            trend={report.trend}
            prevTrend={report.prevTrend}
            showPosition={hasQueries}
          />
        </CardContent>
      </Card>
      <BiggestChangesCard
        projectId={projectId}
        filterInput={filterInput}
        hasQueries={hasQueries}
        comparedWith={`Compared with ${report.range.prevStartDate} to ${report.range.prevEndDate}`}
        onSelect={onSelect}
      />
    </>
  );
}
