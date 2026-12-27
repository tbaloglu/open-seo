import type { rankTrackingKeywords } from "@/db/schema";
import {
  legacyTurkicLowercase,
  withoutStrayDot,
  writtenBeforeLegacyCutoff,
} from "@/server/lib/legacy-keyword-text";
import { cleanKeywordText, normalizeKeyword } from "@/shared/keyword-text";

/** Rows for the requested keywords the tracker doesn't already hold. */
export function newKeywordRows({
  config,
  existing,
  keywords,
  matchCase,
}: {
  config: { id: string; languageCode: string };
  existing: (typeof rankTrackingKeywords.$inferSelect)[];
  keywords: string[];
  matchCase: boolean;
}) {
  const existingKeywords = new Set(existing.map((kw) => kw.keyword));
  // Rows from the older plain toLowerCase(): "i\u0307stanbul" (from
  // "İstanbul") is "istanbul", and in Turkish a row written before the
  // cutoff as "isparta" is what "Isparta" (now "ısparta") stored.
  for (const kw of existing) {
    if (!kw.matchCase) existingKeywords.add(withoutStrayDot(kw.keyword));
  }
  const rowByText = new Map(existing.map((kw) => [kw.keyword, kw]));
  const normalize = (raw: string) =>
    matchCase
      ? cleanKeywordText(raw)
      : normalizeKeyword(raw, config.languageCode);
  // "kir" asked for next to "KIR" is its own keyword, never the old twin.
  const requested = new Set(keywords.map(normalize));
  const seen = new Set<string>();
  const newRows: (typeof rankTrackingKeywords.$inferInsert)[] = [];

  for (const raw of keywords) {
    const normalized = normalize(raw);
    const legacy = matchCase
      ? null
      : legacyTurkicLowercase(raw, config.languageCode);
    const legacyRow =
      legacy && !requested.has(legacy) ? rowByText.get(legacy) : undefined;
    if (
      normalized &&
      !seen.has(normalized) &&
      !existingKeywords.has(normalized) &&
      !(
        legacyRow &&
        !legacyRow.matchCase &&
        writtenBeforeLegacyCutoff(legacyRow.createdAt)
      )
    ) {
      seen.add(normalized);
      newRows.push({
        id: crypto.randomUUID(),
        configId: config.id,
        keyword: normalized,
        matchCase,
      });
    }
  }

  return newRows;
}
