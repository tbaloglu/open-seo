import type { SerpFeature } from "@/types/keywords";

const FEATURE_LABELS: Record<string, string> = {
  ai_overview: "AI Overview",
  people_also_ask: "People Also Ask",
  related_searches: "Related searches",
  people_also_search: "People also search",
  local_pack: "Local pack",
  video: "Videos",
  short_videos: "Short videos",
  compare_sites: "Places sites",
  featured_snippet: "Featured snippet",
  top_stories: "Top stories",
  images: "Images",
};

// Short values read better as chips; questions and sources as a list.
const CHIP_TYPES = new Set([
  "related_searches",
  "people_also_search",
  "compare_sites",
]);

export function featureLabel(type: string) {
  const label = FEATURE_LABELS[type] ?? type.replaceAll("_", " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** The SERP features on the page and what each one shows. */
export function SerpFeaturesList({ features }: { features: SerpFeature[] }) {
  if (features.length === 0) return null;

  return (
    <section aria-label="SERP features" className="o-serp-features">
      <h4 className="o-hint">Also on the page</h4>
      <dl>
        {features.map((feature) => (
          <div key={feature.type}>
            <dt>{featureLabel(feature.type)}</dt>
            {feature.details.length === 0 ? null : CHIP_TYPES.has(
                feature.type,
              ) ? (
              <dd className="o-serp-feature-chips">
                {feature.details.map((detail) => (
                  <span key={detail}>{detail}</span>
                ))}
              </dd>
            ) : (
              <dd>
                <ul>
                  {feature.details.map((detail) => (
                    <li key={detail}>{detail}</li>
                  ))}
                </ul>
              </dd>
            )}
          </div>
        ))}
      </dl>
    </section>
  );
}
