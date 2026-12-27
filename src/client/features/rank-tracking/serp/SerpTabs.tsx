import { Seg } from "@/client/components/optic";
import type { RankTrackingDetailSearch } from "@/types/schemas/rank-tracking-search";
import { SerpChangesTab } from "./SerpChangesTab";
import { SerpCompetitorsTab } from "./SerpCompetitorsTab";
import { SerpQuestionsTab } from "./SerpQuestionsTab";
import type { SerpTrackerProps } from "./serpParts";

type SerpTabValue = NonNullable<RankTrackingDetailSearch["tab"]>;

/** The tracker's views, kept in the URL: keywords, then the saved SERPs. */
export function TrackerTabs({
  tab,
  onTabChange,
}: {
  tab: SerpTabValue | undefined;
  onTabChange: (tab: SerpTabValue | undefined) => void;
}) {
  return (
    <div className="rt-serp-tabs">
      <Seg
        label="Tracker view"
        value={tab ?? "keywords"}
        onChange={(next) => onTabChange(next === "keywords" ? undefined : next)}
        options={[
          { value: "keywords", label: "Keywords" },
          { value: "competitors", label: "Competitors" },
          { value: "changes", label: "What changed" },
          { value: "questions", label: "Questions & sources" },
        ]}
      />
    </div>
  );
}

export function SerpTab({
  tab,
  ...props
}: SerpTrackerProps & { tab: SerpTabValue }) {
  if (tab === "competitors") return <SerpCompetitorsTab {...props} />;
  if (tab === "changes") return <SerpChangesTab {...props} />;
  return <SerpQuestionsTab {...props} />;
}
