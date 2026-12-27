import { useState, type ReactNode } from "react";
import type { getSerpChanges } from "@/serverFunctions/serp-history";
import { HeldBadge } from "./serpParts";

type KeywordChange = Awaited<
  ReturnType<typeof getSerpChanges>
>["keywords"][number];
type SetChange = { value: string; persisted: boolean };

const showPosition = (value: number | null) => value ?? "–";

const none = <span className="rt-dim">–</span>;

function Transition({
  values,
  held,
  tone,
}: {
  values: ReactNode[];
  held: boolean;
  tone: "up" | "down" | "neutral";
}) {
  const last = values.length - 1;
  return (
    <span className="rt-serp-move" data-tone={tone}>
      {values.map((value, index) => (
        <span key={index}>
          {index > 0 && <i aria-hidden>→</i>}
          {index === last ? <b>{value}</b> : value}
        </span>
      ))}
      {held && <HeldBadge />}
    </span>
  );
}

export function PositionChange({
  position,
}: {
  position: KeywordChange["position"];
}) {
  if (position.status === "unchanged") {
    return <span className="rt-dim2">{showPosition(position.to)}</span>;
  }
  const held = position.status === "held";
  const values = held
    ? [position.previous, position.from, position.to]
    : [position.from, position.to];
  // A held change happened between previous and from; to equals from.
  const before = held ? position.previous : position.from;
  const tone =
    position.to === null
      ? "down"
      : before === null || position.to < before
        ? "up"
        : position.to > before
          ? "down"
          : "neutral";
  return (
    <Transition values={values.map(showPosition)} held={held} tone={tone} />
  );
}

const AI_LABELS = {
  cited: "Cited",
  not_cited: "Not cited",
  absent: "None",
} as const;

export function AiOverviewChange({
  aiOverview,
}: {
  aiOverview: KeywordChange["aiOverview"];
}) {
  if (aiOverview.status === "unchanged") {
    return (
      <span className="rt-dim2">
        {aiOverview.to === "absent" ? "–" : AI_LABELS[aiOverview.to]}
      </span>
    );
  }
  const held = aiOverview.status === "held";
  const values =
    held && aiOverview.previous
      ? [aiOverview.previous, aiOverview.from, aiOverview.to]
      : [aiOverview.from, aiOverview.to];
  return (
    <Transition
      values={values.map((value) => AI_LABELS[value])}
      held={held}
      tone={
        aiOverview.to === "cited"
          ? "up"
          : values.includes("cited")
            ? "down"
            : "neutral"
      }
    />
  );
}

export function SetChanges({
  added,
  removed,
  format = (value) => value,
}: {
  added: SetChange[];
  removed: SetChange[];
  format?: (value: string) => string;
}) {
  const items = [
    ...added.map((change) => ({ ...change, added: true })),
    ...removed.map((change) => ({ ...change, added: false })),
  ];
  if (items.length === 0) return none;
  return (
    <ExpandableList
      items={items}
      className="rt-serp-set"
      renderItem={(item) => (
        <li
          key={`${item.added ? "+" : "-"}${item.value}`}
          data-tone={item.added ? "up" : "down"}
        >
          <i aria-label={item.added ? "Added" : "Removed"}>
            {item.added ? "+" : "−"}
          </i>
          <span>{format(item.value)}</span>
          {item.persisted && <HeldBadge />}
        </li>
      )}
    />
  );
}

const LIST_LIMIT = 3;

/** The first three items and a "+N more" toggle for the rest. */
export function ExpandableList<TItem>({
  items,
  renderItem,
  className,
}: {
  items: readonly TItem[];
  /** Returns the `<li>`, with its key. */
  renderItem: (item: TItem) => ReactNode;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? items : items.slice(0, LIST_LIMIT);
  return (
    <>
      <ul className={className}>{visible.map(renderItem)}</ul>
      {items.length > LIST_LIMIT ? (
        <button
          type="button"
          className="rt-link"
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? "Show less" : `+${items.length - LIST_LIMIT} more`}
        </button>
      ) : null}
    </>
  );
}
