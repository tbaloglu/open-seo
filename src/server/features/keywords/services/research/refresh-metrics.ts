import { KeywordResearchRepository } from "@/server/features/keywords/repositories/KeywordResearchRepository";
import { normalizeIntent } from "@/server/features/keywords/services/research/helpers";
import {
  createDataforseoClient,
  fetchKeywordMetricsForList,
} from "@/server/lib/dataforseo";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { lowercaseKeyword } from "@/shared/text-match";
import type { RefreshSavedKeywordMetricsInput } from "@/types/schemas/keywords";

export async function refreshSavedKeywordMetrics(
  input: RefreshSavedKeywordMetricsInput,
  billingCustomer: BillingCustomerContext,
): Promise<{ updated: number }> {
  const { rows: allRows } =
    await KeywordResearchRepository.listSavedKeywordsByProject({
      projectId: input.projectId,
    });
  const onlyIds = input.savedKeywordIds && new Set(input.savedKeywordIds);
  const rows = onlyIds ? allRows.filter((r) => onlyIds.has(r.row.id)) : allRows;

  if (rows.length === 0) return { updated: 0 };

  const client = createDataforseoClient(billingCustomer);
  let updated = 0;

  // Group by (locationCode, languageCode) so each provider call is homogeneous.
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = `${row.row.locationCode}:${row.row.languageCode}`;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  for (const groupRows of groups.values()) {
    const { locationCode, languageCode } = groupRows[0].row;
    // Rows saved before language-aware lowercasing can hold "i\u0307stanbul" (i
    // plus a combining dot); ask for and match them as "istanbul".
    const lower = (keyword: string) => lowercaseKeyword(keyword, languageCode);
    const metrics = await fetchKeywordMetricsForList(client, {
      keywords: [...new Set(groupRows.map((r) => lower(r.row.keyword)))],
      locationCode,
      languageCode,
      creditFeature: "keyword_research",
    });
    const byKeyword = new Map(
      metrics.map((metric) => [lower(metric.keyword), metric]),
    );

    await KeywordResearchRepository.upsertKeywordMetrics(
      { projectId: input.projectId, locationCode, languageCode },
      groupRows.flatMap(({ row }) => {
        const metric = byKeyword.get(lower(row.keyword));
        if (!metric) return [];
        updated++;
        return [
          {
            keyword: row.keyword,
            searchVolume: metric.searchVolume,
            cpc: metric.cpc,
            competition: metric.competition,
            keywordDifficulty: metric.keywordDifficulty,
            intent: normalizeIntent(metric.intent),
            monthlySearches: JSON.stringify(metric.monthlySearches),
          },
        ];
      }),
    );
  }

  return { updated };
}
