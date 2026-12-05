// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { showMessage } from "siyuan";
import { createInsertActionHandlers } from "@/plugin/action-runner-insert-handlers";
import { getBlockKramdowns, updateBlockMarkdown } from "@/services/kernel";
import { sqlPaged } from "@/services/kernel-shared";
import { fetchWebTitlesForCandidates } from "@/services/text-to-link-service";
import { openTextToLinkDialog } from "@/ui/text-to-link-dialog";

vi.mock("siyuan", () => ({
  showMessage: vi.fn(),
  getActiveEditor: vi.fn(() => null)
}));

vi.mock("@/services/kernel", () => ({
  appendBlock: vi.fn(),
  getBlockKramdowns: vi.fn(),
  getChildBlocksByParentId: vi.fn(),
  renameDocByID: vi.fn(),
  updateBlockMarkdown: vi.fn()
}));

vi.mock("@/services/kernel-shared", () => ({
  escapeSqlLiteral: (s: string) => s,
  sqlPaged: vi.fn()
}));

vi.mock("@/services/link-resolver", () => ({
  filterDocRefsByExistingLinks: vi.fn(),
  getBacklinkDocs: vi.fn(),
  getChildDocs: vi.fn(),
  toBacklinkMarkdown: vi.fn(),
  toChildDocMarkdown: vi.fn()
}));

vi.mock("@/services/text-to-link-service", () => ({
  fetchWebTitlesForCandidates: vi.fn()
}));

vi.mock("@/ui/text-to-link-dialog", () => ({
  openTextToLinkDialog: vi.fn()
}));

const mockShowMessage = vi.mocked(showMessage);
const mockGetBlockKramdowns = vi.mocked(getBlockKramdowns);
const mockUpdateBlockMarkdown = vi.mocked(updateBlockMarkdown);
const mockSqlPaged = vi.mocked(sqlPaged);
const mockFetchWebTitlesForCandidates = vi.mocked(fetchWebTitlesForCandidates);
const mockOpenTextToLinkDialog = vi.mocked(openTextToLinkDialog);

describe("action-runner-insert convert-text-to-link", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("fetches webpage titles before opening dialog and converts confirmed URLs to [Title](url)", async () => {
    mockSqlPaged.mockResolvedValueOnce([
      {
        id: "block-1",
        markdown: "推荐阅读 https://example.com/post 与 https://fallback.test/404。"
      }
    ]);
    mockFetchWebTitlesForCandidates.mockResolvedValueOnce(
      new Map([["https://example.com/post", "深入理解 TypeScript"]])
    );
    mockOpenTextToLinkDialog.mockImplementation((args) => {
      void args.onConfirm(new Set(["https://example.com/post", "https://fallback.test/404"]));
      return { destroy: vi.fn() } as any;
    });

    const setBusy = vi.fn();
    const handlers = createInsertActionHandlers({ setBusy });
    await handlers["convert-text-to-link"]("doc-1");

    expect(setBusy).toHaveBeenNthCalledWith(1, true);
    expect(setBusy).toHaveBeenNthCalledWith(2, false);
    expect(mockFetchWebTitlesForCandidates).toHaveBeenCalledTimes(1);

    const dialogArgs = mockOpenTextToLinkDialog.mock.calls[0][0];
    expect(dialogArgs.candidates[0].linkText).toBe("深入理解 TypeScript");
    expect(dialogArgs.candidates[0].linkMarkdown).toBe(
      "[深入理解 TypeScript](https://example.com/post)"
    );
    expect(dialogArgs.candidates[0].hasFetchedTitle).toBe(true);
    expect(dialogArgs.candidates[1].linkMarkdown).toBe(
      "[fallback.test](https://fallback.test/404)"
    );
    expect(dialogArgs.candidates[1].hasFetchedTitle).toBe(false);

    expect(mockUpdateBlockMarkdown).toHaveBeenCalledWith(
      "block-1",
      "推荐阅读 [深入理解 TypeScript](https://example.com/post) 与 [fallback.test](https://fallback.test/404)。"
    );
  });

  test("auto-confirm mode fetches webpage titles and directly writes [Title](url)", async () => {
    mockSqlPaged.mockResolvedValueOnce([
      {
        id: "block-2",
        markdown: "项目地址：github.com/owner/demo"
      }
    ]);
    mockFetchWebTitlesForCandidates.mockResolvedValueOnce(
      new Map([["https://github.com/owner/demo", "GitHub - owner/demo: 示例项目"]])
    );

    const handlers = createInsertActionHandlers({
      shouldAutoConfirm: () => true
    });
    const result = await handlers["convert-text-to-link"]("doc-1");

    expect(mockOpenTextToLinkDialog).not.toHaveBeenCalled();
    expect(mockUpdateBlockMarkdown).toHaveBeenCalledWith(
      "block-2",
      "项目地址：[GitHub - owner/demo: 示例项目](https://github.com/owner/demo)"
    );
    expect(result).toEqual({
      ok: true,
      message: "已成功将 1 个 URL 转换为超链接"
    });
  });

  test("falls back gracefully when title fetching throws", async () => {
    mockSqlPaged.mockResolvedValueOnce([
      {
        id: "block-3",
        markdown: "访问 https://github.com/browser-use/jev-ultrafast"
      }
    ]);
    mockFetchWebTitlesForCandidates.mockRejectedValueOnce(new Error("proxy down"));

    const setBusy = vi.fn();
    const handlers = createInsertActionHandlers({
      shouldAutoConfirm: () => true,
      setBusy
    });
    await handlers["convert-text-to-link"]("doc-1");

    expect(setBusy).toHaveBeenNthCalledWith(1, true);
    expect(setBusy).toHaveBeenNthCalledWith(2, false);
    expect(mockUpdateBlockMarkdown).toHaveBeenCalledWith(
      "block-3",
      "访问 [jev-ultrafast](https://github.com/browser-use/jev-ultrafast)"
    );
  });

  test("skips fetching when no plain URL candidates are found", async () => {
    mockSqlPaged.mockResolvedValueOnce([
      {
        id: "block-4",
        markdown: "已有链接 [示例](https://example.com)"
      }
    ]);
    mockGetBlockKramdowns.mockResolvedValue([]);

    const handlers = createInsertActionHandlers();
    const result = await handlers["convert-text-to-link"]("doc-1");

    expect(mockFetchWebTitlesForCandidates).not.toHaveBeenCalled();
    expect(mockShowMessage).toHaveBeenCalledWith(
      "当前文档未检测到需要转换的纯文本 URL",
      4000,
      "info"
    );
    expect(result).toEqual({
      ok: false,
      errorCode: "execution-failed",
      message: "当前文档未检测到需要转换的纯文本 URL"
    });
  });
});
