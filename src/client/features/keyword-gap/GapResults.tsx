import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { sortBy } from "remeda";
import { toast } from "sonner";
import { BookmarkSimpleIcon, IntersectIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  fmtInt,
  Pager,
  Panel,
  PanelHead,
  SectionMessage,
  SelectionDock,
  Spinner,
  type GridColumn,
  type GridSort,
} from "@/client/components/optic";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { captureClientEvent } from "@/client/lib/posthog";
import type { getKeywordGap } from "@/serverFunctions/keyword-gap";
import { saveKeywords } from "@/serverFunctions/keywords";

export type GapResult = Extract<
  Awaited<ReturnType<typeof getKeywordGap>>,
  { connected: true }
>;
type GapRow = GapResult["keywords"][number];

const PAGE_SIZE = 50;

const number = (value: number | null, digits = 0) =>
  value == null ? (
    <span className="o-nil">–</span>
  ) : digits > 0 ? (
    value.toFixed(digits)
  ) : (
    fmtInt(value)
  );

const COLUMNS: GridColumn<GapRow>[] = [
  {
    id: "keyword",
    header: "Keyword",
    width: "minmax(200px, 2fr)",
    cell: (row) => <span title={row.keyword}>{row.keyword}</span>,
  },
  {
    id: "searchVolume",
    header: "Volume",
    width: "100px",
    align: "end",
    sortable: true,
    cell: (row) => number(row.searchVolume),
  },
  {
    id: "competitorRank",
    header: "Their rank",
    width: "110px",
    align: "end",
    sortable: true,
    cell: (row) => number(row.competitorRank),
  },
  {
    id: "ourPosition",
    header: "Our position",
    width: "120px",
    align: "end",
    sortable: true,
    cell: (row) => number(row.ourPosition, 1),
  },
  {
    id: "ourImpressions",
    header: "Our impressions",
    width: "130px",
    align: "end",
    cell: (row) => number(row.ourImpressions),
  },
  {
    id: "competitorUrl",
    header: "Their page",
    width: "minmax(220px, 2fr)",
    cell: (row) =>
      row.competitorUrl ? (
        <SafeExternalLink
          url={row.competitorUrl}
          label={row.competitorUrl}
          className="kg-page"
        />
      ) : (
        number(null)
      ),
  },
];

type SortField = "searchVolume" | "competitorRank" | "ourPosition";

/** Unknown values sort last in both directions. */
function sortRows(
  rows: GapRow[],
  sort: { field: SortField; dir: GridSort["dir"] },
) {
  return sortBy(
    rows,
    [(row) => (row[sort.field] == null ? 1 : 0), "asc"],
    [(row) => row[sort.field] ?? 0, sort.dir],
  );
}

/** Which gap rows are on screen and selected, shared by the panel and dock. */
export function useGapView(rows: GapRow[]) {
  const [sort, setSort] = useState<{ field: SortField; dir: GridSort["dir"] }>({
    field: "searchVolume",
    dir: "desc",
  });
  const [page, setPage] = useState(1);
  // The service folds keywords, so each one appears once.
  const [selected, setSelected] = useState(new Set<string>());
  const sorted = useMemo(() => sortRows(rows, sort), [rows, sort]);
  return {
    sort,
    onSort: (id: string) => {
      const field = COLUMNS.find((column) => column.id === id)?.id;
      if (
        field !== "searchVolume" &&
        field !== "competitorRank" &&
        field !== "ourPosition"
      )
        return;
      setPage(1);
      setSort((now) =>
        now.field === field
          ? { field, dir: now.dir === "desc" ? "asc" : "desc" }
          : // Volume starts high; positions start at the best.
            { field, dir: field === "searchVolume" ? "desc" : "asc" },
      );
    },
    page,
    setPage,
    selected,
    setSelected,
    sorted,
  };
}

type GapView = ReturnType<typeof useGapView>;

export function GapResults({
  result,
  view,
}: {
  result: GapResult;
  view: GapView;
}) {
  const { counts } = result;
  const { page } = view;
  const pageCount = Math.max(1, Math.ceil(view.sorted.length / PAGE_SIZE));
  return (
    <>
      <GapSummary result={result} />
      <Panel labelledBy="kg-title">
        <PanelHead
          id="kg-title"
          title="Gap keywords"
          count={
            counts.returned < counts.gap
              ? `top ${fmtInt(counts.returned)} of ${fmtInt(counts.gap)} by volume`
              : fmtInt(counts.gap)
          }
        />
        {view.sorted.length === 0 ? (
          <SectionMessage
            icon={IntersectIcon}
            divider
            title={
              counts.competitorTotal === 0
                ? "No competitor keywords found"
                : "No gap keywords"
            }
          >
            {counts.competitorTotal === 0
              ? `DataForSEO Labs has no top-${result.maxRank} organic keywords for ${result.competitor} in this country.`
              : `Your site already ranks in the top ${result.positionThreshold} for every compared keyword.`}
          </SectionMessage>
        ) : (
          <>
            <DataGrid
              label="Gap keywords"
              columns={COLUMNS}
              rows={view.sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)}
              getRowId={(row) => row.keyword}
              sort={view.sort}
              onSort={view.onSort}
              selection={{
                selected: view.selected,
                onChange: view.setSelected,
              }}
            />
            <footer className="o-res-foot">
              <span className="o-tnum">
                {fmtInt(view.sorted.length)}{" "}
                {view.sorted.length === 1 ? "keyword" : "keywords"}
              </span>
              <div className="o-right">
                <Pager
                  page={page}
                  pageCount={pageCount}
                  onPage={view.setPage}
                />
              </div>
            </footer>
          </>
        )}
      </Panel>
    </>
  );
}

function GapSummary({ result }: { result: GapResult }) {
  const { counts } = result;
  const metrics = [
    { label: "Compared keywords", value: counts.competitorTotal },
    { label: "Gap", value: counts.gap },
    { label: "No impressions", value: counts.noImpressions },
    {
      label: `Below position ${result.positionThreshold}`,
      value: counts.belowThreshold,
    },
    {
      label: `Already in the top ${result.positionThreshold}`,
      value: counts.ranking,
    },
  ];
  return (
    <Panel className="kg-summary" labelledBy="kg-summary-title">
      <PanelHead
        id="kg-summary-title"
        title={`${result.competitor} vs ${result.siteUrl}`}
      />
      <dl className="o-metrics">
        {metrics.map((metric) => (
          <div key={metric.label} className="o-metric">
            <dt>{metric.label}</dt>
            <dd>
              <span className="o-v">{fmtInt(metric.value)}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="kg-note">
        Search Console data from {result.startDate} to {result.endDate}.
        {result.searchConsoleTruncated
          ? ' Search Console reached its 100,000-row limit, so some "no impressions" rows may be keywords you do rank for.'
          : null}
      </p>
    </Panel>
  );
}

export function GapDock({
  projectId,
  result,
  view,
}: {
  projectId: string;
  result: GapResult;
  view: GapView;
}) {
  const clear = () => view.setSelected(new Set());
  const save = useSaveGapKeywords(projectId, result, clear);
  return (
    <SelectionDock
      count={view.selected.size}
      total={view.sorted.length}
      noun={{ one: "keyword selected", many: "keywords selected" }}
      onSelectAll={() =>
        view.setSelected(new Set(view.sorted.map((row) => row.keyword)))
      }
      onClear={clear}
    >
      <button
        type="button"
        className="o-btn o-btn-quiet"
        disabled={save.isPending}
        onClick={() => save.mutate([...view.selected])}
      >
        {save.isPending ? (
          <Spinner size="xs" />
        ) : (
          <BookmarkSimpleIcon aria-hidden />
        )}
        <span className="o-t">Save</span>
      </button>
    </SelectionDock>
  );
}

/** Saves gap keywords in the market they were read for. */
function useSaveGapKeywords(
  projectId: string,
  result: GapResult,
  onSaved: () => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    // No metrics: saving bare keywords leaves the richer stats of keywords
    // already saved (CPC, difficulty, intent) untouched.
    mutationFn: (keywords: string[]) =>
      saveKeywords({
        data: {
          projectId,
          keywords,
          locationCode: result.locationCode,
          languageCode: result.languageCode,
        },
      }),
    onSuccess: (_result, keywords) => {
      captureClientEvent("keyword:save", {
        source_feature: "keyword_gap",
        keyword_count: keywords.length,
      });
      void queryClient.invalidateQueries({
        queryKey: ["savedKeywords", projectId],
      });
      toast.success(
        `Saved ${keywords.length} ${keywords.length === 1 ? "keyword" : "keywords"}`,
        {
          description:
            "Use Update stats on Saved Keywords to fetch their volume, difficulty and CPC.",
        },
      );
      onSaved();
    },
    onError: (error) => {
      toast.error(getStandardErrorMessage(error, "Couldn't save the keywords"));
    },
  });
}
