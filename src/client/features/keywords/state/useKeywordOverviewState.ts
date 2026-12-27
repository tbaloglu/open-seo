import { useMemo } from "react";
import type { KeywordMode } from "@/client/features/keywords/keywordResearchTypes";
import type { KeywordResearchRow } from "@/types/keywords";
import { hasKeywordWildcard } from "@/shared/keyword-wildcard";
import { normalizeKeyword } from "@/shared/keyword-text";

export function useKeywordOverviewState({
  rows,
  searchedKeyword,
  languageCode,
  selectedKeyword,
  hasSearched,
  isLoading,
  lastSearchError,
  keywordMode,
}: {
  rows: KeywordResearchRow[];
  searchedKeyword: string;
  languageCode: string;
  selectedKeyword: KeywordResearchRow | null;
  hasSearched: boolean;
  isLoading: boolean;
  lastSearchError: boolean;
  keywordMode: KeywordMode;
}) {
  const hasExactMatchInResults = useMemo(() => {
    const normalizedSeed = normalizeKeyword(searchedKeyword, languageCode);
    if (!normalizedSeed || rows.length === 0) return false;
    return rows.some(
      (row) => normalizeKeyword(row.keyword, languageCode) === normalizedSeed,
    );
  }, [rows, searchedKeyword, languageCode]);

  const showApproximateMatchNotice =
    hasSearched &&
    !isLoading &&
    !lastSearchError &&
    rows.length > 0 &&
    searchedKeyword.trim() !== "" &&
    !hasExactMatchInResults &&
    !hasKeywordWildcard(searchedKeyword) &&
    keywordMode !== "auto";

  const overviewKeyword: KeywordResearchRow | null = useMemo(() => {
    if (selectedKeyword) return selectedKeyword;
    if (searchedKeyword && rows.length > 0) {
      const typed = normalizeKeyword(searchedKeyword, languageCode);
      const seed = rows.find(
        (row) => normalizeKeyword(row.keyword, languageCode) === typed,
      );
      if (seed) return seed;
    }
    return rows.length > 0 ? rows[0] : null;
  }, [selectedKeyword, searchedKeyword, rows, languageCode]);

  return { showApproximateMatchNotice, overviewKeyword };
}
