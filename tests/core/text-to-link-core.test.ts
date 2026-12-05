import { describe, expect, test } from "vitest";
import {
  applyFetchedTitlesToCandidates,
  convertTextToLinkInMarkdown,
  extractDomainFromUrl,
  extractLinkTextFromUrl,
  findCandidatesInMarkdown,
  sanitizeMarkdownLinkText,
  sanitizeUrlMatch,
  shouldFetchWebTitle
} from "@/core/text-to-link-core";

describe("text-to-link-core", () => {
  describe("extractDomainFromUrl", () => {
    test("从标准 http/https URL 提取域名", () => {
      expect(extractDomainFromUrl("https://github.com/owner/repo")).toBe("github.com");
      expect(extractDomainFromUrl("http://www.google.com/search?q=test")).toBe("www.google.com");
      expect(extractDomainFromUrl("https://sub.domain.co.uk:8080/path")).toBe("sub.domain.co.uk");
    });

    test("从无协议头的域名中提取域名", () => {
      expect(extractDomainFromUrl("www.example.com/page")).toBe("www.example.com");
    });
  });

  describe("extractLinkTextFromUrl", () => {
    test("从 GitHub 仓库 URL 提取仓库名（例如形如 https://github.com/browser-use/jev-ultrafast）", () => {
      expect(extractLinkTextFromUrl("https://github.com/browser-use/jev-ultrafast")).toBe("jev-ultrafast");
      expect(extractLinkTextFromUrl("https://github.com/browser-use/jev-ultrafast/")).toBe("jev-ultrafast");
      expect(extractLinkTextFromUrl("https://github.com/browser-use/jev-ultrafast.git")).toBe("jev-ultrafast");
      expect(extractLinkTextFromUrl("https://github.com/browser-use/jev-ultrafast#readme")).toBe("jev-ultrafast");
      expect(extractLinkTextFromUrl("https://github.com/browser-use/jev-ultrafast?tab=readme")).toBe("jev-ultrafast");
      expect(extractLinkTextFromUrl("https://github.com/browser-use/jev-ultrafast/tree/main/src")).toBe("jev-ultrafast");
      expect(extractLinkTextFromUrl("http://github.com/browser-use/jev-ultrafast")).toBe("jev-ultrafast");
      expect(extractLinkTextFromUrl("github.com/browser-use/jev-ultrafast")).toBe("jev-ultrafast");
      expect(extractLinkTextFromUrl("https://www.github.com/browser-use/jev-ultrafast")).toBe("jev-ultrafast");
    });

    test("从其他常见代码托管平台与模型社区提取仓库名", () => {
      expect(extractLinkTextFromUrl("https://gitee.com/dromara/sa-token")).toBe("sa-token");
      expect(extractLinkTextFromUrl("https://gitlab.com/gitlab-org/gitlab-runner")).toBe("gitlab-runner");
      expect(extractLinkTextFromUrl("https://huggingface.co/THUDM/chatglm3-6b")).toBe("chatglm3-6b");
      expect(extractLinkTextFromUrl("https://codeberg.org/forgejo/forgejo")).toBe("forgejo");
      expect(extractLinkTextFromUrl("https://git.kernel.org/pub/scm/linux/kernel/git/torvalds/linux.git")).toBe("linux");
    });

    test("普通网页回退为域名", () => {
      expect(extractLinkTextFromUrl("https://www.baidu.com")).toBe("www.baidu.com");
      expect(extractLinkTextFromUrl("http://www.google.com/search?q=test")).toBe("www.google.com");
      expect(extractLinkTextFromUrl("https://github.com/foo")).toBe("github.com");
      expect(extractLinkTextFromUrl("https://github.com")).toBe("github.com");
      expect(extractLinkTextFromUrl("192.168.1.1")).toBe("192.168.1.1");
      expect(extractLinkTextFromUrl("mailto:user@example.com")).toBe("example.com");
    });
  });

  describe("sanitizeUrlMatch", () => {
    test("去除末尾标点符号及不匹配的括号", () => {
      expect(sanitizeUrlMatch("https://example.com/path。").url).toBe("https://example.com/path");
      expect(sanitizeUrlMatch("https://example.com/path,").url).toBe("https://example.com/path");
      expect(sanitizeUrlMatch("https://example.com/path)").url).toBe("https://example.com/path");
    });
  });

  describe("findCandidatesInMarkdown", () => {
    test("扫描普通文本中的纯文本 URL", () => {
      const text = "请访问 https://github.com/foo 查看源码，或者访问 www.baidu.com 搜索。";
      const candidates = findCandidatesInMarkdown(text, "b1");
      expect(candidates).toHaveLength(2);

      expect(candidates[0].originalUrl).toBe("https://github.com/foo");
      expect(candidates[0].domain).toBe("github.com");
      expect(candidates[0].linkMarkdown).toBe("[github.com](https://github.com/foo)");

      expect(candidates[1].originalUrl).toBe("www.baidu.com");
      expect(candidates[1].targetUrl).toBe("https://www.baidu.com");
      expect(candidates[1].domain).toBe("www.baidu.com");
      expect(candidates[1].linkMarkdown).toBe("[www.baidu.com](https://www.baidu.com)");
    });

    test("忽略代码块、行内代码、既有链接和图片中的 URL", () => {
      const markdown = `
请访问 https://valid.com。

代码块：
\`\`\`js
const url = "https://code-block.com";
\`\`\`

行内代码：\`https://inline-code.com\`

既有 Markdown 链接：[示例链接](https://existing-link.com)

Markdown 图片：![图片](https://image.com/a.jpg)

HTML 链接：<a href="https://html-link.com">点击</a>
      `;

      const candidates = findCandidatesInMarkdown(markdown, "b2");
      expect(candidates).toHaveLength(1);
      expect(candidates[0].originalUrl).toBe("https://valid.com");
    });

    test("支持扫描并解析 mailto:、IPv4 以及中文/Unicode 域名与路径 URL", () => {
      const text = `
联系邮箱：mailto:user@example.com。
本地服务器：192.168.1.1。
中文测试地址：https://例子.测试/路径?参数=值。
      `;
      const candidates = findCandidatesInMarkdown(text, "b_custom");
      expect(candidates).toHaveLength(3);

      expect(candidates[0].originalUrl).toBe("mailto:user@example.com");
      expect(candidates[0].targetUrl).toBe("mailto:user@example.com");
      expect(candidates[0].domain).toBe("example.com");
      expect(candidates[0].linkMarkdown).toBe("[example.com](mailto:user@example.com)");

      expect(candidates[1].originalUrl).toBe("192.168.1.1");
      expect(candidates[1].targetUrl).toBe("http://192.168.1.1");
      expect(candidates[1].domain).toBe("192.168.1.1");
      expect(candidates[1].linkMarkdown).toBe("[192.168.1.1](http://192.168.1.1)");

      expect(candidates[2].originalUrl).toBe("https://例子.测试/路径?参数=值");
      expect(candidates[2].targetUrl).toBe("https://例子.测试/路径?参数=值");
      expect(candidates[2].domain).toBe("例子.测试");
      expect(candidates[2].linkMarkdown).toBe("[例子.测试](https://例子.测试/路径?参数=值)");
    });

    test("在生成上下文片段时剥离 IAL 属性标记 {: id=...}", () => {
      const markdown = '段落内容 {: id="20260906094133-abc1234" updated="20260906094133"} 请访问 https://github.com/foo 查看源码';
      const candidates = findCandidatesInMarkdown(markdown, "b3");
      expect(candidates).toHaveLength(1);
      expect(candidates[0].contextSnippet).not.toContain("20260906094133");
      expect(candidates[0].contextSnippet).not.toContain("{:");
      expect(candidates[0].contextSnippet).toContain("段落内容 请访问 https://github.com/foo");
    });
    test("识别 GitHub 仓库 URL 并生成 [repo](url) 形式的候选链接", () => {
      const text = "项目地址：https://github.com/browser-use/jev-ultrafast ，欢迎 star！";
      const candidates = findCandidatesInMarkdown(text, "b_repo");
      expect(candidates).toHaveLength(1);
      expect(candidates[0].originalUrl).toBe("https://github.com/browser-use/jev-ultrafast");
      expect(candidates[0].linkText).toBe("jev-ultrafast");
      expect(candidates[0].domain).toBe("github.com");
      expect(candidates[0].linkMarkdown).toBe("[jev-ultrafast](https://github.com/browser-use/jev-ultrafast)");
    });

    test("支持识别不含 http/https 前缀的 GitHub 仓库等网址（如 github.com/geeklee/srt-whiteboard-animation）", () => {
      const text = "推荐项目：github.com/geeklee/srt-whiteboard-animation （不含http前缀），欢迎使用！";
      const candidates = findCandidatesInMarkdown(text, "b_bare");
      expect(candidates).toHaveLength(1);
      expect(candidates[0].originalUrl).toBe("github.com/geeklee/srt-whiteboard-animation");
      expect(candidates[0].targetUrl).toBe("https://github.com/geeklee/srt-whiteboard-animation");
      expect(candidates[0].linkText).toBe("srt-whiteboard-animation");
      expect(candidates[0].domain).toBe("github.com");
      expect(candidates[0].linkMarkdown).toBe("[srt-whiteboard-animation](https://github.com/geeklee/srt-whiteboard-animation)");
    });

    test("支持常见无协议头裸域名网址，且不误伤文件名和代码标识符", () => {
      const text = `
请访问 github.com/owner/repo 查阅代码。
还有 gitee.com/team/proj 和 v2ex.com/t/123456 以及纯域名 baidu.com。
以下内容不应被误识别为网址：
在 app.py 中编写逻辑，main.js 处理前端，run.sh 启动，
配置文件 config.json、样式 style.css，版本 v1.0.0，代词 e.g.，邮箱 user@github.com。
      `;
      const candidates = findCandidatesInMarkdown(text, "b_filter");
      expect(candidates.map((c) => c.originalUrl)).toEqual([
        "github.com/owner/repo",
        "gitee.com/team/proj",
        "v2ex.com/t/123456",
        "baidu.com"
      ]);
      expect(candidates[0].linkText).toBe("repo");
      expect(candidates[1].linkText).toBe("proj");
      expect(candidates[2].linkText).toBe("v2ex.com");
      expect(candidates[3].linkText).toBe("baidu.com");
    });
  });

  describe("convertTextToLinkInMarkdown", () => {
    test("只替换被勾选选中的 URL", () => {
      const markdown = "访问 https://site1.com 和 https://site2.com 了解更多。";
      const selectedUrls = new Set(["https://site1.com"]);

      const { markdown: result, replacedCount } = convertTextToLinkInMarkdown(markdown, selectedUrls);
      expect(replacedCount).toBe(1);
      expect(result).toBe("访问 [site1.com](https://site1.com) 和 https://site2.com 了解更多。");
    });

    test("将形如 https://github.com/browser-use/jev-ultrafast 的网址转为 [jev-ultrafast](https://github.com/browser-use/jev-ultrafast)", () => {
      const markdown = "项目推荐：https://github.com/browser-use/jev-ultrafast 非常强大！";
      const selectedUrls = new Set(["https://github.com/browser-use/jev-ultrafast"]);

      const { markdown: result, replacedCount } = convertTextToLinkInMarkdown(markdown, selectedUrls);
      expect(replacedCount).toBe(1);
      expect(result).toBe("项目推荐：[jev-ultrafast](https://github.com/browser-use/jev-ultrafast) 非常强大！");
    });

    test("正确处理末尾带标点符号的 GitHub 仓库网址转换", () => {
      const markdown = "参考文档见 https://github.com/browser-use/jev-ultrafast。";
      const selectedUrls = new Set(["https://github.com/browser-use/jev-ultrafast"]);

      const { markdown: result, replacedCount } = convertTextToLinkInMarkdown(markdown, selectedUrls);
      expect(replacedCount).toBe(1);
      expect(result).toBe("参考文档见 [jev-ultrafast](https://github.com/browser-use/jev-ultrafast)。");
    });

    test("支持传入 Array 等 Iterable 类型的 targetOriginalUrls", () => {
      const markdown = "访问 https://github.com 查看";
      const { markdown: result, replacedCount } = convertTextToLinkInMarkdown(markdown, ["https://github.com"]);
      expect(replacedCount).toBe(1);
      expect(result).toBe("访问 [github.com](https://github.com) 查看");
    });

    test("正确转换不带 http/https 前缀的 GitHub 仓库网址（如 github.com/geeklee/srt-whiteboard-animation）", () => {
      const markdown = "相关仓库：github.com/geeklee/srt-whiteboard-animation，欢迎 Star！";
      const selectedUrls = new Set(["github.com/geeklee/srt-whiteboard-animation"]);

      const { markdown: result, replacedCount } = convertTextToLinkInMarkdown(markdown, selectedUrls);
      expect(replacedCount).toBe(1);
      expect(result).toBe("相关仓库：[srt-whiteboard-animation](https://github.com/geeklee/srt-whiteboard-animation)，欢迎 Star！");
    });

    test("传入抓取到的网页标题映射时生成 [Title](url)，未命中 URL 平滑回退默认文案", () => {
      const markdown = "参考 https://example.com/article 以及 github.com/owner/repo 和 mailto:a@b.com。";
      const selectedUrls = new Set([
        "https://example.com/article",
        "github.com/owner/repo",
        "mailto:a@b.com"
      ]);
      const titleMap = new Map<string, string>([
        ["https://example.com/article", "[精选] Deep Dive: Web Links\nGuide"]
      ]);

      const { markdown: result, replacedCount } = convertTextToLinkInMarkdown(
        markdown,
        selectedUrls,
        titleMap
      );
      expect(replacedCount).toBe(3);
      expect(result).toBe(
        "参考 [\\[精选\\] Deep Dive: Web Links Guide](https://example.com/article) 以及 [repo](https://github.com/owner/repo) 和 [b.com](mailto:a@b.com)。"
      );
    });
  });

  describe("sanitizeMarkdownLinkText & shouldFetchWebTitle & applyFetchedTitlesToCandidates", () => {
    test("清洗 Markdown 链接标题中的换行、方括号与超长文本", () => {
      expect(sanitizeMarkdownLinkText("  Hello \n\t [World]  ", "fallback")).toBe("Hello \\[World\\]");
      expect(sanitizeMarkdownLinkText("   ", "fallback")).toBe("fallback");
      const longTitle = "A".repeat(130);
      expect(sanitizeMarkdownLinkText(longTitle, "fallback")).toBe(`${"A".repeat(120)}...`);
    });

    test("仅对外部非静态资源的 http/https URL 启用网页标题抓取", () => {
      expect(shouldFetchWebTitle("https://example.com/post")).toBe(true);
      expect(shouldFetchWebTitle("www.example.com/docs")).toBe(true);
      expect(shouldFetchWebTitle("http://192.168.1.20:8080/wiki")).toBe(true);
      expect(shouldFetchWebTitle("mailto:user@example.com")).toBe(false);
      expect(shouldFetchWebTitle("http://localhost:3000/test")).toBe(false);
      expect(shouldFetchWebTitle("http://127.0.0.1:6806")).toBe(false);
      expect(shouldFetchWebTitle("https://example.com/image.png")).toBe(false);
      expect(shouldFetchWebTitle("https://example.com/archive.zip")).toBe(false);
    });

    test("将抓取标题应用到候选项，并保留未抓取项的默认文案", () => {
      const candidates = findCandidatesInMarkdown(
        "查看 www.example.com 和 https://fallback.test/page",
        "b_apply"
      );
      const updated = applyFetchedTitlesToCandidates(candidates, {
        "https://www.example.com": "示例官网标题"
      });

      expect(updated[0].linkText).toBe("示例官网标题");
      expect(updated[0].linkMarkdown).toBe("[示例官网标题](https://www.example.com)");
      expect(updated[0].hasFetchedTitle).toBe(true);

      expect(updated[1].linkText).toBe("fallback.test");
      expect(updated[1].linkMarkdown).toBe("[fallback.test](https://fallback.test/page)");
      expect(updated[1].hasFetchedTitle).toBe(false);
    });
  });
});
