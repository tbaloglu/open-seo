import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Btn } from "@/client/components/optic";
import {
  GhostRows,
  LoadError,
  Row,
  Section,
} from "@/client/features/settings/optic/layout";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  getSearchArchiveStatus,
  startSearchArchive,
} from "@/serverFunctions/search-archive";

const SOURCE_LABELS: Record<string, string> = {
  gsc_site: "Search Console, site by day",
  gsc_page: "Search Console, pages by day",
  gsc_ai_site: "Search Console AI features, site by day",
  gsc_ai_page: "Search Console AI features, pages by day",
  gsc_query_page: "Search Console, queries × pages by month",
  ga4_site: "Analytics, site by day",
  ga4_page: "Analytics, landing pages by day",
};

type ArchiveRun = NonNullable<
  Awaited<ReturnType<typeof getSearchArchiveStatus>>["run"]
>;

const minute = (iso: string) => iso.slice(0, 16).replace("T", " ");

function runSummary(run: ArchiveRun) {
  const finished = run.finishedAt ? `, finished ${minute(run.finishedAt)}` : "";
  const note = run.note ? ` ${run.note}` : "";
  return `${run.status} (${run.mode}), started ${minute(run.startedAt)}${finished}, ${run.rowsWritten.toLocaleString()} rows.${note}`;
}

/**
 * The project's own copy of its Search Console and Analytics history, kept
 * past Google's 16 months: what it holds and when it last ran.
 */
export function SearchArchiveSettings({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const queryKey = ["search-archive-status", projectId];
  const statusQuery = useQuery({
    queryKey,
    queryFn: () => getSearchArchiveStatus({ data: { projectId } }),
    staleTime: 0,
    // Follow a running archive until it finishes.
    refetchInterval: (query) =>
      query.state.data?.run?.status === "running" ? 15_000 : false,
  });
  const startMutation = useMutation({
    mutationFn: () =>
      startSearchArchive({ data: { projectId, mode: "backfill" } }),
    onSuccess: (result) => {
      if (result.started) toast.success("Archiving started.");
      else if (result.run?.status === "running")
        toast.info("An archive run is already going.");
      else toast.error("Couldn't start archiving. Try again.");
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (error) =>
      toast.error(getStandardErrorMessage(error, "Couldn't start archiving.")),
  });

  const status = statusQuery.data;
  const running = status?.run?.status === "running";

  return (
    <Section
      title="Search data archive"
      description="Google keeps Search Console data for 16 months. OpenSEO keeps its own copy so older months stay comparable."
      actions={
        <Btn
          size="sm"
          pending={startMutation.isPending || running}
          disabled={!(status?.connected.gsc || status?.connected.ga4)}
          onClick={() => startMutation.mutate()}
        >
          Archive now
        </Btn>
      }
    >
      {status ? (
        <>
          <Row
            label="Last run"
            description={
              !status.connected.gsc && !status.connected.ga4
                ? "Connect Search Console or Google Analytics to archive."
                : status.run
                  ? runSummary(status.run)
                  : "Not archived yet."
            }
          />
          {status.coverage.map((row) => (
            <Row
              key={row.source}
              label={SOURCE_LABELS[row.source] ?? row.source}
              description={
                row.firstDataDate && row.lastDataDate
                  ? `${row.firstDataDate} → ${row.lastDataDate}`
                  : "No data yet"
              }
            />
          ))}
        </>
      ) : statusQuery.isPending ? (
        <GhostRows rows={2} label="Loading the archive" />
      ) : (
        <LoadError
          error={statusQuery.error}
          fallback="Couldn't load the archive."
          onRetry={() => void statusQuery.refetch()}
          retrying={statusQuery.isFetching}
        />
      )}
    </Section>
  );
}
