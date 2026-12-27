import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn } from "@/client/components/optic";
import {
  topicWordsQueryOptions,
  useSaveTopicWords,
} from "@/client/features/keywords/hooks/useProjectTopicWords";
import {
  GhostRows,
  LoadError,
  Row,
  Section,
} from "@/client/features/settings/optic/layout";
import { getFieldError } from "@/client/lib/forms";
import {
  splitTopicWords,
  TOPIC_WORDS_RULE,
  topicWordsSchema,
} from "@/shared/topic-words";

export function TopicWordsSection({ projectId }: { projectId: string }) {
  const query = useQuery(topicWordsQueryOptions(projectId));
  if (query.data)
    return <TopicWordsForm projectId={projectId} words={query.data} />;
  return (
    <Section title="Topic words">
      {query.isPending ? (
        <GhostRows rows={1} label="Loading topic words" />
      ) : (
        <LoadError
          error={query.error}
          fallback="Failed to load topic words."
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      )}
    </Section>
  );
}

const topicWordsFormSchema = z.object({
  topics: z
    .string()
    .refine(
      (value) => topicWordsSchema.safeParse(splitTopicWords(value)).success,
      TOPIC_WORDS_RULE,
    ),
});

function TopicWordsForm({
  projectId,
  words,
}: {
  projectId: string;
  words: string[];
}) {
  const mutation = useSaveTopicWords(projectId);
  const topicsId = useId();

  const form = useAppForm({
    defaultValues: { topics: words.join(", ") },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: topicWordsFormSchema },
    onSubmit: async ({ value, formApi }) => {
      const saved = await mutation.mutateAsync(splitTopicWords(value.topics));
      toast.success("Topic words saved");
      if (formApi.state.values === value) {
        formApi.reset({ topics: saved.join(", ") });
      }
    },
  });

  return (
    <form.AppForm>
      <form.Form>
        <Section
          title="Topic words"
          footer={
            <form.Subscribe
              selector={(state) => [state.isDefaultValue, state.isSubmitting]}
            >
              {([isDefaultValue, isSubmitting]) => (
                <Btn
                  type="submit"
                  disabled={isDefaultValue}
                  pending={isSubmitting}
                >
                  Save topic words
                </Btn>
              )}
            </form.Subscribe>
          }
        >
          <form.Field name="topics">
            {(field) => {
              const error = getFieldError(field.state.meta.errors);
              return (
                <Row
                  field
                  label="Keyword research topics"
                  description="Separate words with commas. Keyword research starts by showing only keywords with a word that starts with one of these. Case and Turkish i/ı/İ spellings count as the same word."
                  htmlFor={topicsId}
                  error={error}
                  hintId={`${topicsId}-hint`}
                >
                  <input
                    id={topicsId}
                    className="o-input"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                    placeholder="pickle, brine, jar"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${topicsId}-hint` : undefined}
                  />
                </Row>
              );
            }}
          </form.Field>
        </Section>
      </form.Form>
    </form.AppForm>
  );
}
