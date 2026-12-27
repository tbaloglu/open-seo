import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { reverse, sortBy } from "remeda";
import { UsersThreeIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  Favicon,
  Pager,
  Panel,
  PanelHead,
  SectionMessage,
  type GridColumn,
  type GridSort,
} from "@/client/components/optic";
import { getSerpCompetitors } from "@/serverFunctions/serp-history";
import {
  OwnBadge,
  runDate,
  SerpQuery,
  serpKey,
  type SerpTrackerProps,
} from "./serpParts";

const RUNS = 6;
const PAGE = 50;

type Competitors = Awaited<ReturnType<typeof getSerpCompetitors>>;
type DomainRow = Competitors["domains"][number];

export function SerpCompetitorsTab(props: SerpTrackerProps) {
  const query = useQuery({
    queryKey: serpKey(props, "competitors", RUNS),
    queryFn: () => getSerpCompetitors({ data: { ...props, runs: RUNS } }),
  });
  return (
    <SerpQuery
      query={query}
      errorTitle="Couldn't load the competitors"
      columns={["Domain", "Latest", "Change"]}
    >
      {(data) =>
        data.runs.length === 0 ? (
          <Panel>
            <SectionMessage icon={UsersThreeIcon} title="No saved SERPs yet">
              {data.unsavedRuns > 0
                ? "Earlier checks ran before SERP history was saved. The next check fills this tab."
                : "Run a check to see which sites rank for your keywords."}
            </SectionMessage>
          </Panel>
        ) : (
          <CompetitorsPanel data={data} />
        )
      }
    </SerpQuery>
  );
}

function buildColumns(data: Competitors): GridColumn<DomainRow>[] {
  const last = data.runs.length - 1;
  return [
    {
      id: "domain",
      header: "Domain",
      width: "minmax(220px, 2fr)",
      sortable: true,
      cell: (row) => (
        <span className="rt-serp-site" data-own={row.own ? "" : undefined}>
          <Favicon domain={row.domain} />
          <span title={row.domain}>{row.domain}</span>
          {row.own && <OwnBadge />}
          {row.status === "entered" && (
            <span
              className="rt-serp-badge"
              data-tone="up"
              title="Not in the top 10 for any keyword in the check before"
            >
              New
            </span>
          )}
          {row.status === "left" && (
            <span
              className="rt-serp-badge"
              data-tone="down"
              title="No longer in the top 10 for any keyword"
            >
              Left
            </span>
          )}
        </span>
      ),
    },
    ...data.runs.map((run, index): GridColumn<DomainRow> => ({
      id: index === last ? "latest" : run.id,
      header: runDate(run.startedAt),
      help: `${run.keywords} keyword${run.keywords === 1 ? "" : "s"} in this check`,
      width: "minmax(170px, 1fr)",
      align: "end",
      sortable: index === last,
      cell: (row) =>
        row.counts[index] === 0 ? (
          <span className="rt-dim">0</span>
        ) : (
          row.counts[index]
        ),
    })),
    ...(last > 0
      ? [
          {
            id: "change",
            header: "Change",
            width: "110px",
            align: "end",
            sortable: true,
            cell: (row) =>
              row.change ? (
                <span
                  className="rt-serp-badge"
                  data-tone={row.change > 0 ? "up" : "down"}
                >
                  {row.change > 0 ? `+${row.change}` : row.change}
                </span>
              ) : (
                <span className="rt-dim">–</span>
              ),
          } satisfies GridColumn<DomainRow>,
        ]
      : []),
  ];
}

function sortRows(domains: DomainRow[], sort: GridSort) {
  // The service already orders by latest count, then by all checks.
  if (sort.field === "latest")
    return sort.dir === "desc" ? domains : reverse(domains);
  // Stable, so ties keep the service's order.
  return sort.field === "domain"
    ? sortBy(domains, [(row) => row.domain, sort.dir])
    : sortBy(domains, [
        (row) => row.change ?? Number.NEGATIVE_INFINITY,
        sort.dir,
      ]);
}

function CompetitorsPanel({ data }: { data: Competitors }) {
  const [sort, setSort] = useState<GridSort>({ field: "latest", dir: "desc" });
  const [page, setPage] = useState(1);
  const hasChange = data.runs.length > 1;
  const [previousRun, lastRun] = data.runs.slice(-2);
  // The last two checks saved different keywords, so the change compares
  // only the ones in both.
  const partial =
    data.comparedKeywords !== null &&
    (data.comparedKeywords !== lastRun.keywords ||
      data.comparedKeywords !== previousRun.keywords);
  const columns = useMemo(() => buildColumns(data), [data]);
  const rows = useMemo(() => sortRows(data.domains, sort), [data, sort]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE));
  const current = Math.min(page, pageCount);

  return (
    <Panel labelledBy="rt-serp-competitors">
      <PanelHead
        id="rt-serp-competitors"
        title="Sites in the top 10"
        count={rows.length}
      />
      <p className="rt-serp-note">
        Tracked keywords where each site ranks in the top 10, per check.
        {!hasChange && " Run another check to see changes."}
        {data.unsavedRuns > 0 &&
          ` ${data.unsavedRuns} older check${data.unsavedRuns === 1 ? "" : "s"} ran before SERP history was saved.`}
        {partial &&
          ` Change and New/Left compare only the ${data.comparedKeywords} keyword${data.comparedKeywords === 1 ? "" : "s"} saved in both of the last two checks.`}
      </p>
      <DataGrid
        label="Sites in the top 10 by check"
        columns={columns}
        rows={rows.slice((current - 1) * PAGE, current * PAGE)}
        getRowId={(row) => row.domain}
        sort={sort}
        onSort={(field) => {
          setPage(1);
          setSort((now) =>
            now.field === field
              ? { field, dir: now.dir === "desc" ? "asc" : "desc" }
              : { field, dir: field === "domain" ? "asc" : "desc" },
          );
        }}
        scrollX
      />
      {pageCount > 1 ? (
        <footer className="o-res-foot">
          <span className="o-tnum">{rows.length} sites</span>
          <div className="o-right">
            <Pager page={current} pageCount={pageCount} onPage={setPage} />
          </div>
        </footer>
      ) : null}
    </Panel>
  );
}
