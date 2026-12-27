import { TagIcon } from "@phosphor-icons/react";
import { Btn } from "@/client/components/optic";
import { topicDraftState } from "@/client/features/keywords/topicWordsDraft";
import type { KeywordResearchControllerState } from "@/client/features/keywords/page/types";
import { TOPIC_WORDS_RULE } from "@/shared/topic-words";

/**
 * Keeps keywords with a word that starts with any topic word. Editing it only
 * changes the current view; the project's saved list changes through its own
 * button.
 */
export function TopicWordsFilter({
  topicWords,
  value,
  onChange,
}: {
  topicWords: KeywordResearchControllerState["topicWords"];
  /** The draft being edited. */
  value: string;
  onChange: (value: string) => void;
}) {
  const { saved, baseline, isSaving, save } = topicWords;
  const draft = topicDraftState(value, saved ?? [], baseline);
  const note = !draft.valid
    ? TOPIC_WORDS_RULE
    : draft.changedElsewhere
      ? "The project's words changed elsewhere. Saving replaces them."
      : draft.differs
        ? "Differs from the project's saved words."
        : "Keeps keywords with a word that starts with any of these.";

  return (
    <div className="o-terms o-topic-words">
      <label>
        <span>Topic words (any)</span>
        <span className="o-field">
          <TagIcon aria-hidden />
          <input
            value={value}
            placeholder="pickle, brine, jar"
            aria-label="Topic words, separated by commas"
            // Typing before the project's list loads would be overwritten by it.
            disabled={saved === undefined}
            onChange={(event) => onChange(event.target.value)}
          />
        </span>
      </label>
      <p className="o-hint" role={draft.valid ? undefined : "alert"}>
        {note}
      </p>
      {saved !== undefined && draft.differs ? (
        <div className="o-topic-actions">
          <Btn
            size="sm"
            disabled={!draft.canSave}
            pending={isSaving}
            onClick={() => save(draft.words)}
          >
            Save for this project
          </Btn>
          <Btn
            size="sm"
            variant="quiet"
            disabled={isSaving}
            onClick={() => onChange(saved.join(", "))}
          >
            Use saved words
          </Btn>
        </div>
      ) : null}
    </div>
  );
}
