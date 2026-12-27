import { z } from "zod";

// MCP Apps draw the structured results of these tools inside the conversation.
export enum WidgetTool {
  SearchConsole = "get_search_console_performance",
  Serp = "get_serp_results",
}

/** The widgets an MCP client can show, each through its show_ tool. */
export const MCP_WIDGET_TOOLS = [
  WidgetTool.SearchConsole,
  WidgetTool.Serp,
] as const;

export type McpWidgetTool = (typeof MCP_WIDGET_TOOLS)[number];

export const MCP_WIDGET_URI = "ui://openseo/research-v1.html";

export const mcpMetaOutputSchema = z.looseObject({
  url: z.string().optional(),
  projectId: z.string().optional(),
  runId: z.string().optional(),
  creditsCharged: z.number().optional(),
  creditsRemaining: z.number().optional(),
});

export const widgetContextSchema = z.object({
  tool: z.enum(WidgetTool),
  arguments: z.record(z.string(), z.unknown()),
});

export type WidgetContext = z.infer<typeof widgetContextSchema>;

export const widgetSnapshotSchema = z.object({
  context: widgetContextSchema,
  data: z.record(z.string(), z.unknown()),
  text: z.string(),
});

export type WidgetSnapshot = z.infer<typeof widgetSnapshotSchema>;

export const searchConsoleSchema = z.looseObject({
  resultId: z
    .string()
    .optional()
    .describe(
      "Saved result reference for optional show_search_console_performance, including the Google connection prompt. Valid for one hour; displaying it uses no credits.",
    ),
  ok: z.boolean(),
  reason: z.string().optional(),
  connectionRequired: z.boolean().optional(),
  connectUrl: z.string().optional(),
  setupDocsUrl: z.string().optional(),
  siteUrl: z.string().optional(),
  scope: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  dimensions: z.array(z.string()).optional(),
  rowCount: z.number().optional(),
  rows: z
    .array(
      z.looseObject({
        keys: z.array(z.string()).optional(),
        clicks: z.number(),
        impressions: z.number(),
        ctr: z.number(),
        // Google omits position for discover, googleNews, and scope "generativeAi".
        position: z.number().optional(),
      }),
    )
    .optional(),
  hasMore: z.boolean().optional(),
  nextStartRow: z.number().optional(),
  meta: mcpMetaOutputSchema.optional(),
});

export type SearchConsoleData = z.infer<typeof searchConsoleSchema>;

export const serpItemSchema = z.looseObject({
  type: z.string().nullish(),
  // Google's organic position; null on SERP features.
  position: z.number().nullable(),
  title: z.string().nullable(),
  url: z.string().nullable(),
  domain: z.string().nullable(),
  description: z.string().nullable(),
  // A SERP feature's content: People Also Ask questions, AI Overview and video
  // sources ("site: title"), related searches, or compare-site domains.
  details: z.array(z.string()).nullish(),
});

export const serpSchema = z.looseObject({
  resultId: z
    .string()
    .optional()
    .describe(
      "Saved result reference for optional show_serp_results. Valid for one hour; displaying it uses no credits and makes no research request.",
    ),
  results: z.array(
    z.discriminatedUnion("ok", [
      z.looseObject({
        keyword: z.string(),
        ok: z.literal(true),
        locationCode: z.number().optional(),
        languageCode: z.string().optional(),
        locationName: z.string().optional(),
        device: z.string().optional(),
        items: z.array(serpItemSchema),
      }),
      z.looseObject({
        keyword: z.string(),
        ok: z.literal(false),
        error: z.string(),
      }),
    ]),
  ),
  meta: mcpMetaOutputSchema.optional(),
});

export type SerpData = z.infer<typeof serpSchema>;

export const keywordGapSchema = z.looseObject({
  // Normalized competitor domain; always read with its subdomains.
  competitor: z.string(),
  scope: z.string(),
  siteUrl: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  locationCode: z.number(),
  languageCode: z.string(),
  maxRank: z.number(),
  positionThreshold: z.number(),
  counts: z.looseObject({
    // Distinct competitor keywords at maxRank or better that were read and
    // compared; noImpressions + belowThreshold + ranking add up to it.
    competitorTotal: z.number(),
    // How many keywords Labs has for the competitor at maxRank or better
    // (Labs' total_count for the filtered request), of which at most
    // competitorLimit are read. Not the competitor's unfiltered total.
    competitorKeywordsWithinMaxRank: z.number().nullable(),
    // Compared keywords the site has no Search Console impressions for.
    noImpressions: z.number(),
    // Compared keywords the site has impressions for, at a position worse
    // than positionThreshold.
    belowThreshold: z.number(),
    // Compared keywords the site ranks for at positionThreshold or better.
    ranking: z.number(),
    // noImpressions + belowThreshold.
    gap: z.number(),
    returned: z.number(),
  }),
  searchConsoleQueries: z.number(),
  searchConsoleTruncated: z.boolean(),
  keywords: z.array(
    z.looseObject({
      keyword: z.string(),
      searchVolume: z.number().nullable(),
      competitorRank: z.number().nullable(),
      competitorUrl: z.string().nullable(),
      intent: z.string().nullable(),
      ourImpressions: z.number().nullable(),
      ourClicks: z.number().nullable(),
      ourPosition: z.number().nullable(),
    }),
  ),
  meta: mcpMetaOutputSchema.optional(),
});

export type KeywordGapData = z.infer<typeof keywordGapSchema>;
