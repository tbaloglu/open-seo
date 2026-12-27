import type { ReactNode } from "react";
import { WarningIcon } from "@phosphor-icons/react";
import type { UseQueryResult } from "@tanstack/react-query";
import {
  Btn,
  DataGrid,
  Panel,
  SectionMessage,
} from "@/client/components/optic";
import { parseDbTimestamp } from "@/client/lib/db-timestamp";
import { getStandardErrorMessage } from "@/client/lib/error-messages";

export type SerpTrackerProps = {
  projectId: string;
  configId: string;
  device: "desktop" | "mobile";
};

export const serpKey = (
  { projectId, configId, device }: SerpTrackerProps,
  ...rest: unknown[]
) => ["serpHistory", projectId, configId, device, ...rest];

export const runDate = (startedAt: string) =>
  // With the time, so two checks on one day can be told apart.
  parseDbTimestamp(startedAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

export function OwnBadge() {
  return <span className="rt-serp-badge">You</span>;
}

/** Marks a change that two checks in a row showed. */
export function HeldBadge() {
  return (
    <span className="rt-serp-badge" title="Seen in the last two checks">
      held
    </span>
  );
}

export const NOISE_NOTE =
  "Google varies between checks, so a change seen in one check may be noise.";

/** A tab's query: a ghost table, an error with a retry, or the content. */
export function SerpQuery<TData>({
  query,
  errorTitle,
  columns,
  children,
}: {
  query: UseQueryResult<TData>;
  errorTitle: string;
  /** The headings the ghost table shows. */
  columns: string[];
  children: (data: TData) => ReactNode;
}) {
  if (query.data !== undefined) return children(query.data);
  if (query.isError) {
    return (
      <Panel>
        <SectionMessage
          icon={WarningIcon}
          tone="bad"
          title={errorTitle}
          actions={
            <Btn
              size="sm"
              pending={query.isFetching}
              onClick={() => void query.refetch()}
            >
              Try again
            </Btn>
          }
        >
          {getStandardErrorMessage(
            query.error,
            "Something went wrong. Try again in a moment.",
          )}
        </SectionMessage>
      </Panel>
    );
  }
  return (
    <Panel>
      <DataGrid
        label="Loading"
        columns={columns.map((header) => ({
          id: header,
          header,
          width: "minmax(0, 1fr)",
          cell: () => null,
        }))}
        rows={[]}
        getRowId={() => ""}
        loading={6}
      />
    </Panel>
  );
}
