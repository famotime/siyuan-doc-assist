import { isXPostUrl } from "@/core/link-to-doc-core";
import {
  sanitizeMarkdownLinkText,
  shouldFetchWebTitle,
  TextToLinkCandidate
} from "@/core/text-to-link-core";
import { extractWebPageTitleFromHtml } from "@/core/web-article-html-core";
import { fetchPageHtml, fetchXPostData } from "@/services/link-to-doc-service";

export type FetchWebTitlesOptions = {
  concurrency?: number;
  timeoutMs?: number;
};

async function resolveWebTitleForUrl(url: string, timeoutMs: number): Promise<string> {
  if (isXPostUrl(url)) {
    const xData = await fetchXPostData(url, timeoutMs);
    const xTitle = sanitizeMarkdownLinkText(xData?.title || "", "");
    if (xTitle) {
      return xTitle;
    }
  }

  const html = await fetchPageHtml(url, timeoutMs);
  return sanitizeMarkdownLinkText(extractWebPageTitleFromHtml(html, url), "");
}

/**
 * 并发抓取候选 URL 的网页真实标题，返回 Map<targetUrl, title>
 * 单个 URL 抓取失败或无有效标题时静默跳过，由上层自动回退默认文案
 */
export async function fetchWebTitlesForCandidates(
  candidates: TextToLinkCandidate[],
  options?: FetchWebTitlesOptions
): Promise<Map<string, string>> {
  const concurrency = Math.max(1, options?.concurrency ?? 4);
  const timeoutMs = Math.max(1000, options?.timeoutMs ?? 8000);

  const uniqueUrls: string[] = [];
  const seen = new Set<string>();
  for (const cand of candidates) {
    const targetUrl = cand.targetUrl;
    if (!targetUrl || seen.has(targetUrl) || !shouldFetchWebTitle(targetUrl)) {
      continue;
    }
    seen.add(targetUrl);
    uniqueUrls.push(targetUrl);
  }

  const titleByUrl = new Map<string, string>();
  if (uniqueUrls.length === 0) {
    return titleByUrl;
  }

  for (let i = 0; i < uniqueUrls.length; i += concurrency) {
    const batch = uniqueUrls.slice(i, i + concurrency);
    const batchResults = await Promise.all(
      batch.map(async (url) => {
        try {
          const title = await resolveWebTitleForUrl(url, timeoutMs);
          return { url, title };
        } catch {
          return { url, title: "" };
        }
      })
    );
    for (const item of batchResults) {
      if (item.title) {
        titleByUrl.set(item.url, item.title);
      }
    }
  }

  return titleByUrl;
}
