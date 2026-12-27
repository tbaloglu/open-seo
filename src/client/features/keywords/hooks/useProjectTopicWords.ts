import { useCallback, useEffect, useRef, useState } from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import type { useLocalKeywordFilters } from "@/client/features/keywords/hooks/useLocalKeywordFilters";
import {
  syncTopicField,
  type TopicBaseline,
} from "@/client/features/keywords/topicWordsDraft";
import { getTopicWords, setTopicWords } from "@/serverFunctions/topic-words";

export const topicWordsQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["topicWords", projectId],
    queryFn: () => getTopicWords({ data: { projectId } }),
    // Nothing writes in the background, so a fresh read can only help: an
    // agent or another tab may have changed the list.
    staleTime: 0,
  });

/**
 * Saves a project's topic words. A refetch already in flight could land after
 * the save with the old list, so it is cancelled first.
 */
export function useSaveTopicWords(projectId: string) {
  const queryClient = useQueryClient();
  const { queryKey } = topicWordsQueryOptions(projectId);
  return useMutation({
    mutationFn: (words: string[]) =>
      setTopicWords({ data: { projectId, words } }),
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    onSuccess: (words) => queryClient.setQueryData(queryKey, words),
  });
}

type FiltersForm = ReturnType<typeof useLocalKeywordFilters>["filtersForm"];

/**
 * The research page's topic filter starts from the project's saved list and
 * then filters only the current view. The list changes only when the user
 * presses save in the filter sheet, which edits a draft (TopicWordsFilter).
 *
 * The keywords route remounts per project (remountDeps), so the baseline here
 * never carries over from another project.
 */
export function useProjectTopicWords(projectId: string, form: FiltersForm) {
  const { data: saved } = useQuery(topicWordsQueryOptions(projectId));
  // State for rendering, mirrored in a ref so the sync below runs only when
  // the server list changes.
  const [baseline, setBaselineState] = useState<TopicBaseline | null>(null);
  const baselineRef = useRef<TopicBaseline | null>(null);
  const setBaseline = useCallback((next: TopicBaseline | null) => {
    baselineRef.current = next;
    setBaselineState(next);
  }, []);

  const { mutate, isPending: isSaving } = useSaveTopicWords(projectId);

  useEffect(() => {
    if (!saved) return;
    const next = syncTopicField({
      current: form.state.values.topics,
      baseline: baselineRef.current,
      saved,
    });
    if (next.fieldText !== null) form.setFieldValue("topics", next.fieldText);
    if (next.baseline !== baselineRef.current) setBaseline(next.baseline);
  }, [form, saved, setBaseline]);

  const save = useCallback(
    (words: string[]) =>
      mutate(words, {
        onSuccess: () => toast.success("Topic words saved for this project"),
      }),
    [mutate],
  );

  return { saved, baseline, isSaving, save };
}
