import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MagnifyingGlassIcon, QuestionIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  Pager,
  Panel,
  PanelHead,
  SectionMessage,
  type GridColumn,
} from "@/client/components/optic";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/client/components/ui/popover";
import { getSerpQuestionsAndSources } from "@/serverFunctions/serp-history";
import {
  OwnBadge,
  runDate,
  SerpQuery,
  serpKey,
  type SerpTrackerProps,
} from "./serpParts";

type Row = { value: string; keywords: string[]; own?: boolean };

const PAGE = 25;

export function SerpQuestionsTab(props: SerpTrackerProps) {
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: serpKey(props, "questions"),
    queryFn: () => getSerpQuestionsAndSources({ data: props }),
  });
  const needle = search.trim().toLocaleLowerCase();
  const matches = (row: Row) =>
    !needle ||
    row.value.toLocaleLowerCase().includes(needle) ||
    row.keywords.some((keyword) =>
      keyword.toLocaleLowerCase().includes(needle),
    );

  return (
    <SerpQuery
      query={query}
      errorTitle="Couldn't load the questions and sources"
      columns={["Question", "Keywords"]}
    >
      {(data) =>
        !data.run?.saved ? (
          <Panel>
            <SectionMessage
              icon={QuestionIcon}
              title={
                data.run
                  ? "No saved SERP for the latest check"
                  : "No checks yet"
              }
            >
              {data.run
                ? "It ran before SERP history was saved. The next check fills this tab."
                : "Run a check to collect the questions and AI Overview sources Google shows for your keywords."}
            </SectionMessage>
          </Panel>
        ) : (
          <>
            <div className="rt-serp-pick">
              <label className="o-field">
                <MagnifyingGlassIcon aria-hidden />
                <input
                  aria-label="Search questions and sources"
                  placeholder="Search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
              <span>
                Check of {runDate(data.run.startedAt)} · {data.keywords} keyword
                {data.keywords === 1 ? "" : "s"}
              </span>
            </div>
            <div className="rt-serp-pair">
              <CountPanel
                key={`questions-${needle}`}
                title="People Also Ask"
                column="Question"
                rows={data.questions.filter(matches)}
                total={data.questions.length}
                empty="No People Also Ask questions in this check."
              />
              <CountPanel
                key={`sources-${needle}`}
                title="AI Overview sources"
                column="Domain"
                rows={data.sources.filter(matches)}
                total={data.sources.length}
                empty="No AI Overview in this check."
              />
            </div>
          </>
        )
      }
    </SerpQuery>
  );
}

function CountPanel({
  title,
  column,
  rows,
  total,
  empty,
}: {
  title: string;
  column: string;
  rows: Row[];
  total: number;
  empty: string;
}) {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE));
  const columns: GridColumn<Row>[] = [
    {
      id: "value",
      header: column,
      width: "minmax(0, 1fr)",
      cell: (row) => (
        <span className="rt-serp-site" data-own={row.own ? "" : undefined}>
          <span title={row.value}>{row.value}</span>
          {row.own && <OwnBadge />}
        </span>
      ),
    },
    {
      id: "keywords",
      header: "Keywords",
      help: "Tracked keywords whose SERP showed it",
      width: "96px",
      align: "end",
      cell: (row) => <KeywordsPopover keywords={row.keywords} />,
    },
  ];
  return (
    <Panel>
      <PanelHead
        title={title}
        count={rows.length === total ? total : `${rows.length} of ${total}`}
      />
      {rows.length === 0 ? (
        <SectionMessage
          compact
          divider
          title={total === 0 ? empty : "No matches"}
        />
      ) : (
        <DataGrid
          label={title}
          columns={columns}
          rows={rows.slice((page - 1) * PAGE, page * PAGE)}
          getRowId={(row) => row.value}
        />
      )}
      {pageCount > 1 ? (
        <footer className="o-res-foot">
          <span />
          <div className="o-right">
            <Pager page={page} pageCount={pageCount} onPage={setPage} />
          </div>
        </footer>
      ) : null}
    </Panel>
  );
}

/** The count, opening the keywords' list on click, tap or Enter. */
function KeywordsPopover({ keywords }: { keywords: string[] }) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm"
            aria-label={`${keywords.length} keyword${keywords.length === 1 ? "" : "s"}: show them`}
          />
        }
      >
        {keywords.length}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <ul className="space-y-1 text-sm">
          {keywords.map((keyword) => (
            <li key={keyword}>{keyword}</li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
