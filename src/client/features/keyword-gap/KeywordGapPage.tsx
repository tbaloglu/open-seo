import { useEffect } from "react";
import { useForm, useStore } from "@tanstack/react-form";
import { useQuery } from "@tanstack/react-query";
import {
  InfoIcon,
  IntersectIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import {
  DataGrid,
  PageFrame,
  PageHead,
  Panel,
  PanelHead,
  SectionMessage,
} from "@/client/components/optic";
import { LabsCountryChip } from "@/client/features/domain/components/LabsCountryChip";
import { FailedMessage } from "@/client/features/domain/components/States";
import { GoogleConnectionCard } from "@/client/features/integrations/GoogleConnectionCard";
import {
  GapDock,
  GapResults,
  useGapView,
  type GapResult,
} from "@/client/features/keyword-gap/GapResults";
import { createFormValidationErrors, getFieldError } from "@/client/lib/forms";
import { getKeywordGap } from "@/serverFunctions/keyword-gap";
import { parseCompetitorDomain } from "@/shared/researchScope";

type Search = { competitor: string; locationCode: number };

export function KeywordGapPage({
  projectId,
  competitor,
  locationCode,
  sentLocationCode,
  onSearch,
}: {
  projectId: string;
  /** The raw `competitor` URL param. */
  competitor: string;
  /** The market the location select shows. */
  locationCode: number;
  /** Only an explicit choice is sent; otherwise the server uses the project's market. */
  sentLocationCode: number | undefined;
  onSearch: (values: Search) => void;
}) {
  // The same check as the form, so a hand-edited URL never reaches the
  // paid call; the normalized domain keeps the cache key stable.
  const parsed = competitor.trim() ? parseCompetitorDomain(competitor) : null;
  const domain = parsed?.ok ? parsed.target.display : "";
  const gapQuery = useQuery({
    enabled: domain !== "",
    queryKey: ["keyword-gap", projectId, domain, sentLocationCode],
    queryFn: () =>
      getKeywordGap({
        data: {
          projectId,
          competitorDomain: domain,
          locationCode: sentLocationCode,
        },
      }),
    staleTime: 5 * 60_000,
    // Each run is billed: only the user's Search or Retry starts one.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
    refetchOnMount: false,
  });
  const result = gapQuery.data;
  const frame = {
    head: (
      <PageHead
        title="Keyword Gap"
        description="Keywords a competitor ranks for where your site has no Search Console impressions or ranks below position 20."
      />
    ),
    band: (
      <GapSearchBar
        competitor={domain || competitor}
        locationCode={locationCode}
        urlError={parsed && !parsed.ok ? parsed.message : null}
        onSearch={onSearch}
      />
    ),
  };

  if (domain !== "" && result?.connected) {
    return (
      <GapResultPage
        // A new comparison starts on page one with nothing selected.
        key={[
          projectId,
          result.competitor,
          result.locationCode,
          result.languageCode,
          result.siteUrl,
        ].join("|")}
        projectId={projectId}
        result={result}
        frame={frame}
      />
    );
  }
  return (
    <div className="o-area-gap">
      <PageFrame {...frame}>
        {domain === "" ? (
          <Panel>
            <SectionMessage
              icon={IntersectIcon}
              size="page"
              title="Compare a competitor with your site"
            >
              Enter a competitor&apos;s domain. Their top-30 organic keywords
              are compared with your Search Console queries from the last 3
              months.
            </SectionMessage>
          </Panel>
        ) : gapQuery.isError ? (
          <Panel>
            <FailedMessage
              error={gapQuery.error}
              title="Couldn't load the keyword gap"
              fallback="Something went wrong. Try again in a moment."
              onRetry={() => void gapQuery.refetch()}
              retrying={gapQuery.isFetching}
              divider={false}
            />
          </Panel>
        ) : result ? (
          <GoogleConnectionCard
            provider="gsc"
            projectId={projectId}
            prominent
          />
        ) : (
          <Panel>
            <PanelHead title="Gap keywords" />
            <DataGrid
              label="Loading gap keywords"
              columns={["Keyword", "Volume", "Their rank", "Our position"].map(
                (header) => ({
                  id: header,
                  header,
                  width: "minmax(0, 1fr)",
                  cell: () => null,
                }),
              )}
              rows={[]}
              getRowId={() => ""}
              loading={8}
            />
          </Panel>
        )}
      </PageFrame>
    </div>
  );
}

function GapResultPage({
  projectId,
  result,
  frame,
}: {
  projectId: string;
  result: GapResult;
  frame: { head: React.ReactNode; band: React.ReactNode };
}) {
  const view = useGapView(result.keywords);
  return (
    <div className="o-area-gap">
      <PageFrame
        {...frame}
        dock={<GapDock projectId={projectId} result={result} view={view} />}
      >
        <GapResults result={result} view={view} />
      </PageFrame>
    </div>
  );
}

/** Competitor domain · country · Search, with what a search costs under it. */
function GapSearchBar({
  competitor,
  locationCode,
  urlError,
  onSearch,
}: Search & {
  /** Why the competitor in the URL was not searched. */
  urlError: string | null;
  onSearch: (values: Search) => void;
}) {
  const form = useForm({
    defaultValues: { competitor, locationCode },
    validators: {
      onSubmit: ({ value }) => {
        const parsed = parseCompetitorDomain(value.competitor);
        return parsed.ok
          ? null
          : createFormValidationErrors({
              fields: { competitor: parsed.message },
            });
      },
    },
    onSubmit: ({ value }) => {
      const parsed = parseCompetitorDomain(value.competitor);
      if (!parsed.ok) return;
      onSearch({
        competitor: parsed.target.display,
        locationCode: value.locationCode,
      });
    },
  });

  // Back/forward changes the competitor; the project's market arriving
  // changes only the location, so a typed competitor survives it.
  useEffect(() => {
    form.setFieldValue("competitor", competitor);
    // A submit error belongs to the value it was raised for.
    form.setFieldMeta("competitor", (meta) => ({ ...meta, errorMap: {} }));
  }, [form, competitor]);
  useEffect(() => {
    form.setFieldValue("locationCode", locationCode);
  }, [form, locationCode]);

  const formError = useStore(form.store, (state) =>
    getFieldError(state.fieldMeta.competitor?.errors ?? []),
  );
  const error = formError ?? urlError;

  return (
    <form
      noValidate
      role="search"
      aria-label="Keyword gap"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <div className="o-search o-lens" data-invalid={error ? "" : undefined}>
        <label className="o-q">
          <MagnifyingGlassIcon aria-hidden />
          <form.Field name="competitor">
            {(field) => (
              <input
                value={field.state.value}
                placeholder="Competitor domain, like example.com"
                aria-label="Competitor domain"
                aria-invalid={error ? true : undefined}
                aria-describedby="keyword-gap-note"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                onChange={(event) => field.handleChange(event.target.value)}
              />
            )}
          </form.Field>
        </label>
        <div className="o-search-tools">
          <span className="o-vsep" aria-hidden />
          <div className="o-market">
            <form.Field name="locationCode">
              {(field) => (
                <LabsCountryChip
                  value={field.state.value}
                  onChange={(code) => field.handleChange(code)}
                />
              )}
            </form.Field>
          </div>
          <button type="submit" className="o-btn o-btn-primary">
            Search
          </button>
        </div>
      </div>
      <p
        id="keyword-gap-note"
        role={error ? "alert" : undefined}
        className={error ? "o-search-note o-bad" : "o-search-note"}
      >
        <InfoIcon aria-hidden />
        {error ??
          "Uses about 15–170 credits, by how many competitor keywords are read (up to 1,000). Results are kept for 12 hours. Needs a connected Search Console property, which is checked first."}
      </p>
    </form>
  );
}
