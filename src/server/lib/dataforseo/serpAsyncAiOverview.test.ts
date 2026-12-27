import { expect, it, vi } from "vitest";
import { postRankCheckTasks } from "@/server/lib/dataforseo/serp";

vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async () => undefined,
  getRequiredEnvValue: async () => "test-api-key",
}));

it.each([
  [40, true],
  [30, false],
])(
  "asks a rank check for asynchronous AI Overviews at depth %i: %s",
  async (depth, expected) => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ status_code: 20000, tasks: [] }));
    vi.stubGlobal("fetch", fetchMock);

    await postRankCheckTasks({
      tasks: [{ keyword: "alpha", keywordId: "kw-1", device: "mobile" }],
      locationCode: 2792,
      languageCode: "tr",
      depth,
    });

    const body = JSON.stringify(fetchMock.mock.calls[0]?.[1]?.body);
    expect(body.includes("load_async_ai_overview")).toBe(expected);
  },
);
