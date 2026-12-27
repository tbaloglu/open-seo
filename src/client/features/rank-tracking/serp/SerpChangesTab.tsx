import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  Panel,
  PanelHead,
  Seg,
  SectionMessage,
  type GridColumn,
} from "@/client/components/optic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import { featureLabel } from "@/client/features/keywords/components/SerpFeaturesList";
import { getSerpChanges, getSerpRuns } from "@/serverFunctions/serp-history";
import {
  AiOverviewChange,
  ExpandableList,
  PositionChange,
  SetChanges,
} from "./SerpChangeCells";
import { resolveRunPair } from "./serpRunPickers";
import {
  HeldBadge,
  NOISE_NOTE,
  runDate,
  SerpQuery,
  serpKey,
  type SerpTrackerProps,
} from "./serpParts";

type Changes = Awaited<ReturnType<typeof getSerpChanges>>;
type KeywordChange = Changes["keywords"][number];
type Run = { id: string; startedAt: string; saved: boolean };

const COLUMNS: GridColumn<KeywordChange>[] = [
  {
    id: "keyword",
    header: "Keyword",
    width: "minmax(180px, 1.2fr)",
    cell: (row) => row.keyword,
  },
  {
    id: "position",
    header: "Position",
    width: "minmax(130px, 0.7fr)",
    cell: (row) => <PositionChange position={row.position} />,
  },
  {
    id: "top10",
    header: "Top 10",
    width: "minmax(190px, 1fr)",
    cell: (row) => (
      <SetChanges added={row.top10.entered} removed={row.top10.left} />
    ),
  },
  {
    id: "questions",
    header: "People Also Ask",
    width: "minmax(230px, 1.5fr)",
    cell: (row) => (
      <SetChanges added={row.questions.added} removed={row.questions.removed} />
    ),
  },
  {
    id: "ai",
    header: "AI Overview",
    width: "minmax(170px, 0.8fr)",
    cell: (row) => <AiOverviewChange aiOverview={row.aiOverview} />,
  },
  {
    id: "features",
    header: "Features",
    width: "minmax(170px, 0.8fr)",
    cell: (row) => (
      <SetChanges
        added={row.featureTypes.added}
        removed={row.featureTypes.removed}
        format={featureLabel}
      />
    ),
  },
];
const HEADINGS = [
  "Keyword",
  "Position",
  "Top 10",
  "People Also Ask",
  "AI Overview",
  "Features",
];

export function SerpChangesTab(props: SerpTrackerProps) {
  const runsQuery = useQuery({
    queryKey: serpKey(props, "runs"),
    queryFn: () => getSerpRuns({ data: props }),
  });
  return (
    <SerpQuery
      query={runsQuery}
      errorTitle="Couldn't load the checks"
      columns={HEADINGS}
    >
      {({ runs }) => <ChangesView {...props} runs={runs} />}
    </SerpQuery>
  );
}

function ChangesView({ runs, ...props }: SerpTrackerProps & { runs: Run[] }) {
  // The picks the user made; resolveRunPair keeps them valid as runs refresh.
  const [requested, setRequested] = useState<{
    toId?: string;
    fromId?: string;
  }>({});
  const pair = resolveRunPair(runs, requested);
  const query = useQuery({
    queryKey: serpKey(props, "changes", pair?.fromId, pair?.toId),
    queryFn: () =>
      getSerpChanges({
        data: { ...props, fromRunId: pair?.fromId, toRunId: pair?.toId },
      }),
    enabled: pair !== null,
  });

  if (!pair) {
    const saved = runs.filter((run) => run.saved).length;
    return (
      <Panel>
        <SectionMessage
          icon={ClockCounterClockwiseIcon}
          title={
            runs.length < 2
              ? "Needs two checks"
              : saved === 0
                ? "No saved SERPs yet"
                : "Only one check has a saved SERP"
          }
        >
          {runs.length < 2
            ? "This tab compares the latest check with the one before. Run another check to see what changed."
            : "Checks from before SERP history was saved can't be compared. The next check makes the comparison available."}
        </SectionMessage>
      </Panel>
    );
  }

  return (
    <>
      <div className="rt-serp-pick">
        <span>Compare</span>
        <RunSelect
          label="Earlier check"
          runs={pair.earlierOptions}
          value={pair.fromId}
          onChange={(fromId) => setRequested({ toId: pair.toId, fromId })}
        />
        <span>with</span>
        <RunSelect
          label="Later check"
          runs={pair.laterOptions}
          value={pair.toId}
          onChange={(toId) => setRequested({ toId, fromId: pair.fromId })}
        />
      </div>
      <SerpQuery
        query={query}
        errorTitle="Couldn't load the changes"
        columns={HEADINGS}
      >
        {(data) => <ChangesPanel data={data} />}
      </SerpQuery>
    </>
  );
}

function RunSelect({
  label,
  runs,
  value,
  onChange,
}: {
  label: string;
  runs: Run[];
  value: string;
  onChange: (id: string) => void;
}) {
  const items = runs.map((run) => ({
    value: run.id,
    disabled: !run.saved,
    label: run.saved
      ? runDate(run.startedAt)
      : `${runDate(run.startedAt)} (not saved)`,
  }));
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next);
      }}
    >
      <SelectTrigger size="sm" aria-label={label} title={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="min-w-max">
        {items.map((item) => (
          <SelectItem
            key={item.value}
            value={item.value}
            disabled={item.disabled}
          >
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ChangesPanel({ data }: { data: Changes }) {
  const [show, setShow] = useState<"changed" | "all">("changed");
  const changed = data.keywords.filter((row) => row.changed);
  const rows = show === "changed" ? changed : data.keywords;
  return (
    <Panel className="rt-serp-changes" labelledBy="rt-serp-changes">
      <PanelHead
        id="rt-serp-changes"
        title="Changed keywords"
        count={`${changed.length} of ${data.keywords.length}`}
        actions={
          <Seg
            size="sm"
            label="Show"
            value={show}
            onChange={setShow}
            options={[
              { value: "changed", label: "Changed" },
              { value: "all", label: "All keywords" },
            ]}
          />
        }
      />
      <p className="rt-serp-note">
        {NOISE_NOTE}
        {data.runs.previous ? (
          <>
            {" "}
            <HeldBadge /> means the change was already there on{" "}
            {runDate(data.runs.from.startedAt)}.
          </>
        ) : null}
      </p>
      {rows.length === 0 ? (
        <SectionMessage
          divider
          title={
            data.keywords.length === 0
              ? "No keywords to compare"
              : "Nothing changed"
          }
        >
          {data.keywords.length === 0
            ? "These checks have no saved SERP for the same keywords."
            : "Use All keywords to see every keyword."}
        </SectionMessage>
      ) : (
        <DataGrid
          label="SERP changes by keyword"
          columns={COLUMNS}
          rows={rows}
          getRowId={(row) => row.trackingKeywordId}
          scrollX
        />
      )}
      {data.notCompared.length > 0 && (
        <div className="rt-serp-note rt-serp-rest">
          <span>Not compared (no saved SERP in both checks):</span>
          <ExpandableList
            items={data.notCompared}
            renderItem={(keyword) => <li key={keyword}>{keyword}</li>}
          />
        </div>
      )}
    </Panel>
  );
}
