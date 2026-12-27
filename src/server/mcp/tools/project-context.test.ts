import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getProjectContextTool,
  updateProjectContextTool,
} from "./project-context";
import { makeToolContext, textContent } from "./tool-test-support";
import { updateProjectContextSchema } from "@/types/schemas/projectContext";

// The repository is the seam, not the service: the tool's contract is that an
// MCP write reaches storage attributed to MCP and reads back as the same digest
// the read tool returns, and only the real service proves both.
const mocks = vi.hoisted(() => ({
  getAccessibleProject: vi.fn(),
  getBrandName: vi.fn(),
  listSections: vi.fn(),
  upsertSection: vi.fn(),
  listCompetitors: vi.fn(),
  listKeyPages: vi.fn(),
  listResearchLog: vi.fn(),
  listTemplates: vi.fn(),
  deleteSection: vi.fn(),
  deleteResearchLogEntries: vi.fn(),
  listWords: vi.fn(),
  replaceWords: vi.fn(),
  appendResearchLogEntry: vi.fn(),
  pruneResearchLogBefore: vi.fn(),
  getGscConnection: vi.fn(),
  getGa4Connection: vi.fn(),
  listReports: vi.fn(),
  countReports: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/features/gsc/repositories/GscConnectionRepository", () => ({
  GscConnectionRepository: { getByProjectId: mocks.getGscConnection },
}));
vi.mock("@/server/features/ga4/repositories/Ga4ConnectionRepository", () => ({
  Ga4ConnectionRepository: { getByProjectId: mocks.getGa4Connection },
}));
vi.mock("@/server/features/reports/repositories/ReportRepository", () => ({
  ReportRepository: {
    listReports: mocks.listReports,
    countReports: mocks.countReports,
  },
}));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: {
    getAccessibleProject: mocks.getAccessibleProject,
  },
}));
vi.mock("@/db/runBatch", () => ({
  runBatch: async (build: (tx: unknown) => readonly Promise<unknown>[]) => {
    for (const statement of build({})) await statement;
  },
}));

vi.mock(
  "@/server/features/project-context/repositories/ProjectContextRepository",
  () => ({ ProjectContextRepository: mocks }),
);
// The digest lists the project's report templates, which live in the reports
// feature's own store.
vi.mock(
  "@/server/features/reports/repositories/ReportTemplateRepository",
  () => ({ ReportTemplateRepository: mocks }),
);
vi.mock(
  "@/server/features/topic-words/repositories/TopicWordsRepository",
  () => ({ TopicWordsRepository: mocks }),
);

beforeEach(() => {
  mocks.getAccessibleProject.mockResolvedValue({ id: "project_1" });
  mocks.getBrandName.mockResolvedValue(null);
  mocks.listSections.mockResolvedValue([]);
  mocks.listCompetitors.mockResolvedValue([]);
  mocks.listKeyPages.mockResolvedValue([]);
  mocks.listResearchLog.mockResolvedValue([]);
  mocks.listTemplates.mockResolvedValue([]);
  mocks.listWords.mockResolvedValue([]);
  mocks.replaceWords.mockReturnValue([]);
  mocks.getGscConnection.mockResolvedValue(null);
  mocks.getGa4Connection.mockResolvedValue(null);
  mocks.listReports.mockResolvedValue([]);
  mocks.countReports.mockResolvedValue(0);
});

describe("update_project_context", () => {
  // Custom sections share the sections table with typed ones under a prefixed
  // key; a delete that misses the prefix silently leaves the section behind.
  it("deletes custom sections by their prefixed key and research log entries by id", async () => {
    await updateProjectContextTool.handler(
      {
        projectId: "project_1",
        updates: [
          { deleteCustomSection: "old-findings" },
          { removeResearchLog: ["research_1"] },
        ],
      },
      makeToolContext(),
    );
    expect(mocks.deleteSection).toHaveBeenCalledWith(
      expect.anything(),
      "project_1",
      "custom:old-findings",
    );
    expect(mocks.deleteResearchLogEntries).toHaveBeenCalledWith(
      expect.anything(),
      "project_1",
      ["research_1"],
    );
  });

  // Provenance is the contract: a write arriving over MCP must be attributable
  // to MCP in the UI, and silently recording it as a user edit would be
  // invisible everywhere else.
  it("records writes as MCP-authored and answers with the context digest", async () => {
    // Empty before the write, stored after it, so the digest in the reply is
    // the post-write state and not an echo of the request.
    mocks.listSections.mockResolvedValueOnce([]);
    mocks.listSections.mockResolvedValue([
      {
        key: "current_goal",
        title: null,
        content: "Grow signups",
        updatedAt: "2026-08-15T10:00:00.000Z",
        updatedBy: "mcp",
      },
    ]);

    const result = await updateProjectContextTool.handler(
      {
        projectId: "project_1",
        updates: [{ section: "current_goal", content: "Grow signups" }],
      },
      makeToolContext(),
    );

    expect(mocks.upsertSection).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        projectId: "project_1",
        key: "current_goal",
        content: "Grow signups",
        updatedBy: "mcp",
      }),
    );
    expect(textContent(result)).toContain("Grow signups");
  });

  // Lets an agent set the keyword-research topic filter for the project.
  it("replaces the project's topic words, deduped", async () => {
    await updateProjectContextTool.handler(
      {
        projectId: "project_1",
        updates: [{ topicWords: ["Turşu", "turşu", "kavanoz"] }],
      },
      makeToolContext(),
    );

    expect(mocks.replaceWords).toHaveBeenCalledWith(
      expect.anything(),
      "project_1",
      ["Turşu", "kavanoz"],
    );
  });

  // The topic filter splits on commas and plus signs, so a stored "c++"
  // would come back from the field as "c" and be written over.
  it("rejects topic words the filter would split, and says how to set them", () => {
    for (const word of ["c++", "a,b", "a\nb"]) {
      expect(
        updateProjectContextSchema.safeParse({
          projectId: "project_1",
          updates: [{ topicWords: [word] }],
        }).success,
      ).toBe(false);
    }
    expect(updateProjectContextTool.config.description).toContain("topicWords");
  });
});

describe("update_project_context research log", () => {
  // Over-long summaries were the most rejected context write; they are saved
  // shortened, and the caller is told.
  it("saves a long summary shortened and says so", async () => {
    const result = await updateProjectContextTool.handler(
      {
        projectId: "project_1",
        updates: [{ appendResearchLog: { summary: "a".repeat(1200) } }],
      },
      makeToolContext(),
    );

    expect(mocks.appendResearchLogEntry).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ summary: `${"a".repeat(999)}…` }),
    );
    expect(textContent(result)).toContain(
      "Research-log summary shortened from 1,200 characters to fit the 1,000-character limit",
    );
  });
});

describe("get_project_context", () => {
  it("returns the saved topic words", async () => {
    mocks.listWords.mockResolvedValue(["turşu", "kavanoz"]);

    const result = await getProjectContextTool.handler(
      { projectId: "project_1" },
      makeToolContext(),
    );

    expect(result.structuredContent).toMatchObject({
      topicWords: ["turşu", "kavanoz"],
    });
    expect(textContent(result)).toContain("## Topic words\n\nturşu, kavanoz");
  });

  // Skills skip list_reports and list_search_console_sites because
  // this answer carries what they would have said.
  it("says what is connected and which reports exist", async () => {
    mocks.getGscConnection.mockResolvedValue({ siteUrl: "sc-domain:acme.com" });
    mocks.listReports.mockResolvedValue([
      {
        id: "report_1",
        title: "SEO audit",
        skill: "seo-audit",
        updatedAt: "2026-11-20T10:00:00.000Z",
      },
    ]);
    mocks.countReports.mockResolvedValue(1);

    const result = await getProjectContextTool.handler(
      { projectId: "project_1" },
      makeToolContext(),
    );

    const text = textContent(result);
    expect(text).toContain(
      "Google Search Console: connected (sc-domain:acme.com).",
    );
    expect(text).toContain(
      "Google Analytics: not connected, so skip its tools.",
    );
    expect(text).toContain("- report_1  SEO audit · seo-audit · 2026-11-20");
    expect(text).toContain("call get_report_format");
    expect(result.structuredContent).toMatchObject({
      connections: {
        searchConsole: { connected: true },
        googleAnalytics: { connected: false },
      },
      reports: { totalCount: 1 },
    });
  });

  // An agent reads this before it sets the brand name, or reports what AI
  // visibility looks for.
  it("shows a saved brand name", async () => {
    mocks.getBrandName.mockResolvedValue("Acme");

    const result = await getProjectContextTool.handler(
      { projectId: "project_1" },
      makeToolContext(),
    );

    expect(textContent(result)).toContain("## Brand name\n\nAcme");
  });

  // Templates are discovered through the digest and nowhere else, so an agent
  // that cannot read the menu here will never follow a template.
  it("lists the project's report templates", async () => {
    mocks.listTemplates.mockResolvedValue([
      {
        name: "Monthly client check-in",
        description: "The monthly update we send retainer clients.",
      },
    ]);

    const result = await getProjectContextTool.handler(
      { projectId: "project_1" },
      makeToolContext(),
    );

    expect(textContent(result)).toContain("## Report templates");
    expect(textContent(result)).toContain(
      "- Monthly client check-in: The monthly update we send retainer clients.",
    );
  });
});
