// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { findCandidatesInMarkdown } from "@/core/text-to-link-core";
import { fetchPageHtml, fetchXPostData } from "@/services/link-to-doc-service";
import { fetchWebTitlesForCandidates } from "@/services/text-to-link-service";

vi.mock("@/services/link-to-doc-service", () => ({
  fetchPageHtml: vi.fn(),
  fetchXPostData: vi.fn()
}));

const mockFetchPageHtml = vi.mocked(fetchPageHtml);
const mockFetchXPostData = vi.mocked(fetchXPostData);

describe("text-to-link-service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("deduplicates targetUrls, fetches webpage titles, and skips non-webpage urls", async () => {
    mockFetchPageHtml.mockImplementation(async (url) => {
      if (url === "https://example.com/a") {
        return "<html><head><title>文章 A 标题</title></head><body><h1>忽略</h1></body></html>";
      }
      if (url === "https://www.baidu.com") {
        return '<html><head><meta property="og:title" content="百度一下" /></head></html>';
      }
      throw new Error("network error");
    });

    const candidates = [
      ...findCandidatesInMarkdown(
        "重复链接 https://example.com/a 和 https://example.com/a 以及 www.baidu.com",
        "b1"
      ),
      ...findCandidatesInMarkdown(
        "失败链接 https://broken.test/404 邮箱 mailto:a@b.com 图片 https://img.test/a.png",
        "b2"
      )
    ];

    const titleMap = await fetchWebTitlesForCandidates(candidates, { concurrency: 2 });

    expect(mockFetchPageHtml).toHaveBeenCalledTimes(3);
    expect(titleMap.get("https://example.com/a")).toBe("文章 A 标题");
    expect(titleMap.get("https://www.baidu.com")).toBe("百度一下");
    expect(titleMap.has("https://broken.test/404")).toBe(false);
    expect(titleMap.has("mailto:a@b.com")).toBe(false);
    expect(titleMap.has("https://img.test/a.png")).toBe(false);
  });

  test("uses X post structured data when available and falls back to HTML title", async () => {
    mockFetchXPostData
      .mockResolvedValueOnce({ title: "X 推文首段标题", fullMarkdown: "" })
      .mockResolvedValueOnce(null);
    mockFetchPageHtml.mockResolvedValueOnce(
      "<html><head><title>X Fallback Title</title></head></html>"
    );

    const candidates = findCandidatesInMarkdown(
      "推文1 https://x.com/user/status/1 推文2 https://x.com/user/status/2",
      "b_x"
    );

    const titleMap = await fetchWebTitlesForCandidates(candidates, { concurrency: 2 });

    expect(titleMap.get("https://x.com/user/status/1")).toBe("X 推文首段标题");
    expect(titleMap.get("https://x.com/user/status/2")).toBe("X Fallback Title");
  });
});
