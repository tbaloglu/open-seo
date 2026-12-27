import { useState } from "react";
import { reverse } from "remeda";
import { useQuery } from "@tanstack/react-query";
import {
  DataGrid,
  GlassDialog,
  SectionMessage,
  type GridColumn,
} from "@/client/components/optic";
import { SerpFeaturesList } from "@/client/features/keywords/components/SerpFeaturesList";
import { getSerpKeywordHistory } from "@/serverFunctions/serp-history";
import { isOwnSite } from "@/shared/serp-history";
import {
  NOISE_NOTE,
  runDate,
  SerpQuery,
  serpKey,
  type SerpTrackerProps,
} from "./serpParts";

type Check = Awaited<ReturnType<typeof getSerpKeywordHistory>>[number];

const RANKS = Array.from({ length: 10 }, (_, index) => index + 1);

/** One keyword's latest checks: our position, the top 10 and the SERP features. */
export function SerpHistoryDialog({
  target,
  domain,
  onClose,
  ...props
}: SerpTrackerProps & {
  target: { trackingKeywordId: string; keyword: string };
  domain: string;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: serpKey(props, "keyword", target.trackingKeywordId),
    queryFn: () =>
      getSerpKeywordHistory({
        data: { ...props, trackingKeywordId: target.trackingKeywordId },
      }),
  });
  return (
    <GlassDialog
      size="wide"
      closeButton
      className="o-area-rank-tracking"
      title={target.keyword}
      description={`${domain} · ${props.device === "mobile" ? "Mobile" : "Desktop"} · Google's top 10 in the latest checks. ${NOISE_NOTE}`}
      onClose={onClose}
    >
      <div className="rt-serp-history">
        <SerpQuery
          query={query}
          errorTitle="Couldn't load the SERP history"
          columns={["#", "Checks"]}
        >
          {(checks) =>
            checks.length === 0 ? (
              <SectionMessage compact title="No checks yet">
                Run a check to see what Google shows for this keyword.
              </SectionMessage>
            ) : (
              <SerpHistory checks={checks} domain={domain} />
            )
          }
        </SerpQuery>
      </div>
    </GlassDialog>
  );
}

function SerpHistory({ checks, domain }: { checks: Check[]; domain: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  // The picked check while it is still listed and saved, else the newest saved.
  const selectedCheck =
    checks.find((check) => check.saved && check.runId === selected) ??
    checks.find((check) => check.saved);
  const columns: GridColumn<number>[] = [
    { id: "rank", header: "#", width: "56px", cell: (rank) => rank },
    // Oldest on the left, like the history matrix.
    ...reverse(checks).map((check): GridColumn<number> => ({
      id: check.runId,
      header: (
        <CheckHead
          check={check}
          pressed={check.runId === selectedCheck?.runId}
          onSelect={() => setSelected(check.runId)}
        />
      ),
      width: "minmax(170px, 1fr)",
      cell: (rank) => <SiteCell check={check} rank={rank} domain={domain} />,
    })),
  ];

  return (
    <>
      {!checks.some((check) => check.saved) && (
        <p className="rt-serp-note">
          These checks ran before SERP history was saved, so only the position
          is known. The next check saves the full SERP.
        </p>
      )}
      <DataGrid
        label="Top 10 by check"
        columns={columns}
        rows={RANKS}
        getRowId={String}
        scrollX
      />
      {selectedCheck && (
        <>
          <p className="rt-serp-note">
            {runDate(selectedCheck.checkedAt)}
            {selectedCheck.features.length === 0
              ? ": no SERP features in this check."
              : ". Click a date above to see another check."}
          </p>
          <SerpFeaturesList
            features={selectedCheck.features.map((feature) => ({
              type: feature.type,
              details: feature.values.flatMap((entry) =>
                entry.value ? [entry.value] : [],
              ),
            }))}
          />
        </>
      )}
    </>
  );
}

function CheckHead({
  check,
  pressed,
  onSelect,
}: {
  check: Check;
  pressed: boolean;
  onSelect: () => void;
}) {
  return (
    <span className="rt-serp-check">
      {check.saved ? (
        <button
          type="button"
          className="rt-link"
          aria-pressed={pressed}
          title="Show this check's SERP features"
          onClick={onSelect}
        >
          {runDate(check.checkedAt)}
        </button>
      ) : (
        <span title="SERP features were not saved for this check.">
          {runDate(check.checkedAt)}
        </span>
      )}
      <small>You: {check.position ?? "not found"}</small>
    </span>
  );
}

function SiteCell({
  check,
  rank,
  domain,
}: {
  check: Check;
  rank: number;
  domain: string;
}) {
  if (!check.saved)
    return rank === 1 ? <span className="rt-dim">Not saved</span> : null;
  const result = check.top10.find((row) => row.rank === rank);
  if (!result) return null;
  const site = result.domain ?? null;
  return (
    <span
      className="rt-serp-site"
      data-own={isOwnSite(site, domain) ? "" : undefined}
      title={result.title ?? result.url ?? undefined}
    >
      <span>{site ?? "(unknown)"}</span>
    </span>
  );
}
