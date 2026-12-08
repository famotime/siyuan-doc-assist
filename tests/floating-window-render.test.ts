import { describe, expect, vi, test } from "vitest";
import { buildFloatingWindowHtml } from "@/ui/floating-text/floating-window-template";
import { DEFAULT_FLOATING_TEXT_CONFIG, simpleMarkdownToHtml } from "@/core/floating-text-core";
import { MARKED_UMD_SOURCE } from "@/ui/floating-text/marked-source";

describe("floating-window-render", () => {
  describe("marked sandbox initialization and rendering", () => {
    test("successfully initializes marked in isolated sandbox without global leakage", () => {
      const sandboxGlobal: Record<string, any> = {};
      const dummyExports: Record<string, any> = {};
      const dummyModule = { exports: dummyExports };

      const initMarked = new Function(
        "exports",
        "module",
        "globalThis",
        MARKED_UMD_SOURCE
      );
      initMarked(dummyExports, dummyModule, sandboxGlobal);

      const markedInstance =
        dummyModule.exports.marked ||
        dummyModule.exports ||
        dummyExports.marked ||
        dummyExports;

      expect(markedInstance).toBeDefined();
      expect(typeof markedInstance.parse).toBe("function");

      sandboxGlobal.marked = markedInstance;
      expect(typeof sandboxGlobal.marked.parse).toBe("function");
    });

    test("renders complex Markdown containing GFM tables, tasks and code blocks via sandboxed marked", () => {
      const sandboxGlobal: Record<string, any> = {};
      const dummyExports: Record<string, any> = {};
      const dummyModule = { exports: dummyExports };

      const initMarked = new Function(
        "exports",
        "module",
        "globalThis",
        MARKED_UMD_SOURCE
      );
      initMarked(dummyExports, dummyModule, sandboxGlobal);
      const marked = dummyModule.exports.marked || dummyModule.exports;

      const markdownInput = [
        "# 测试标题",
        "这是普通段落，包含 **加粗** 和 `行内代码` 以及 ~~删除线~~。",
        "",
        "| 列1 | 列2 |",
        "| --- | --- |",
        "| 数据A | 数据B |",
        "",
        "- [ ] 待办事项 1",
        "- [x] 已完成事项 2",
        "",
        "---",
        "",
        "```typescript",
        "const num: number = 42;",
        "```"
      ].join("\n");

      const html = marked.parse(markdownInput, { gfm: true, breaks: true });

      // 验证标题
      expect(html).toContain("<h1>测试标题</h1>");
      // 验证 GFM 表格
      expect(html).toContain("<table>");
      expect(html).toContain("列1");
      expect(html).toContain("数据A");
      // 验证水平线
      expect(html).toContain("<hr>");
      // 验证代码块
      expect(html).toContain('<pre><code class="language-typescript">const num: number = 42;\n</code></pre>');
      // 验证待办列表
      expect(html).toContain('type="checkbox"');
    });
  });

  describe("buildFloatingWindowHtml template output", () => {
    test("embeds marked sandbox script in the generated HTML", () => {
      const html = buildFloatingWindowHtml({
        title: "测试悬浮",
        text: "# 初始内容",
        config: DEFAULT_FLOATING_TEXT_CONFIG,
        isDark: false
      });

      // 包含沙箱注入标记
      expect(html).toContain("内置轻量安全沙箱 Marked 解析器");
      expect(html).toContain("initMarked");
      expect(html).toContain("globalObj.marked = m");
      // 包含视图容器
      expect(html).toContain('id="ft-text-view"');
      expect(html).toContain('id="ft-markdown-view"');
      // 包含规范化换行和 lastRenderedText
      expect(html).toContain("lastRenderedText");
      expect(html).toContain("stripKramdown");
    });

    test("runs scripts in HTML without errors and binds buttons", async () => {
      const { JSDOM, VirtualConsole } = await import("jsdom");
      const virtualConsole = new VirtualConsole();
      const errors: any[] = [];
      virtualConsole.on("error", (err) => errors.push(err));
      virtualConsole.on("jsdomError", (err) => errors.push(err));

      const html = buildFloatingWindowHtml({
        title: "测试悬浮",
        text: "# 初始内容",
        config: DEFAULT_FLOATING_TEXT_CONFIG,
        isDark: false
      });

      const scriptMatches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
      for (let idx = 0; idx < scriptMatches.length; idx++) {
        const m = scriptMatches[idx];
        const lines = m[1].split("\n");
        for (let i = 0; i < lines.length; i++) {
          const l = lines[i].trim();
          if (!l) continue;
          try {
            // 单独测试语句
            new Function(l);
          } catch (e: any) {
            if (e.message.includes("Invalid or unexpected token")) {
              throw new Error(`Script ${idx} line ${i + 1} has token error: ${e.message} --> "${lines[i]}"`);
            }
          }
        }
        try {
          new Function(m[1]);
        } catch (err: any) {
          throw new Error(`Script ${idx} overall error: ${err.message}`);
        }
      }

      const dom = new JSDOM(html, {
        runScripts: "dangerously",
        virtualConsole
      });

      expect(errors).toEqual([]);
      const viewBtn = dom.window.document.getElementById("ft-btn-view");
      const settingsBtn = dom.window.document.getElementById("ft-btn-settings");
      const closeBtn = dom.window.document.getElementById("ft-btn-close");

      expect(viewBtn).not.toBeNull();
      expect(settingsBtn).not.toBeNull();
      expect(closeBtn).not.toBeNull();

      // 点击设置按钮应打开 popover
      const popover = dom.window.document.getElementById("ft-popover");
      expect(popover?.classList.contains("ft-popover-open")).toBe(false);
      settingsBtn?.click();
      expect(popover?.classList.contains("ft-popover-open")).toBe(true);

      // 点击视图切换按钮应切换 display
      const textView = dom.window.document.getElementById("ft-text-view");
      const mdView = dom.window.document.getElementById("ft-markdown-view");
      expect(textView?.style.display).toBe("block");
      expect(mdView?.style.display).toBe("none");

      // 模拟用户编辑文本后切换到预览
      if (textView) {
        textView.textContent = "# 新编辑标题\n\n| 表头1 | 表头2 |\n|---|---|\n| 数据1 | 数据2 |\n\n- [x] 完成任务";
      }
      viewBtn?.click();
      expect(textView?.style.display).toBe("none");
      expect(mdView?.style.display).toBe("block");

      const renderedHtml = mdView?.innerHTML || "";
      console.log("WINDOW MARKED:", typeof (dom.window as any).marked);
      console.log("RENDERED HTML:", renderedHtml);
      expect(renderedHtml).toContain("<h1>新编辑标题</h1>");
      expect(renderedHtml).toContain("<table>");
      expect(renderedHtml).toContain("数据1");

      // 打开搜索并输入关键词后切换视图，搜索结果页必须自动关闭，不得与正文叠层
      const searchBtn = dom.window.document.getElementById("ft-btn-search");
      const searchInput = dom.window.document.getElementById("ft-search-input") as HTMLInputElement | null;
      const searchResults = dom.window.document.getElementById("ft-search-results");
      searchBtn?.click();
      if (searchInput) {
        searchInput.value = "新编辑";
        searchInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      }
      expect(searchResults?.style.display).toBe("flex");

      viewBtn?.click();
      expect(searchResults?.style.display).toBe("none");
      expect(textView?.style.display).toBe("block");
      expect(mdView?.style.display).toBe("none");
    });

    test("updates opacity and font size styles, labels, and config in JSDOM without runtime errors", async () => {
      const { JSDOM, VirtualConsole } = await import("jsdom");
      const virtualConsole = new VirtualConsole();
      const errors: any[] = [];
      virtualConsole.on("error", (err) => errors.push(err));
      virtualConsole.on("jsdomError", (err) => errors.push(err));

      const savedPatches: Array<Record<string, any>> = [];
      const html = buildFloatingWindowHtml({
        title: "外观调节测试",
        text: "测试文本",
        config: { ...DEFAULT_FLOATING_TEXT_CONFIG, opacity: 0.85, fontSize: 15 },
        isDark: false
      });

      const dom = new JSDOM(html, {
        url: "https://localhost/",
        runScripts: "dangerously",
        virtualConsole,
        beforeParse(window) {
          Object.defineProperty(window, "opener", {
            value: {
              __saveDocAssistantFloatingConfig: (patch: Record<string, any>) => {
                savedPatches.push(patch);
              }
            },
            configurable: true
          });
        }
      });

      const doc = dom.window.document;
      const appEl = doc.getElementById("ft-app") as HTMLElement;
      const slider = doc.getElementById("ft-opacity-slider") as HTMLInputElement;
      const opacityLabel = doc.getElementById("ft-opacity-label") as HTMLElement;
      const fontLabel = doc.getElementById("ft-font-label") as HTMLElement;
      const fontIncBtn = doc.getElementById("ft-font-inc") as HTMLButtonElement;
      const fontDecBtn = doc.getElementById("ft-font-dec") as HTMLButtonElement;

      // 1. 调节不透明度（input + change）
      slider.value = "55";
      slider.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      expect(appEl.style.getPropertyValue("--ft-opacity")).toBe("0.55");
      expect(opacityLabel.textContent).toBe("55%");

      slider.value = "40";
      slider.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
      expect(appEl.style.getPropertyValue("--ft-opacity")).toBe("0.4");
      expect(opacityLabel.textContent).toBe("40%");
      expect(savedPatches).toContainEqual({ opacity: 0.4 });

      // 2. 调节字号（点击 + / - 按钮及 Ctrl+滚轮）
      fontIncBtn.click();
      expect(appEl.style.getPropertyValue("--ft-font-size")).toBe("16px");
      expect(fontLabel.textContent).toBe("16px");
      expect(savedPatches).toContainEqual({ fontSize: 16 });

      fontDecBtn.click();
      expect(appEl.style.getPropertyValue("--ft-font-size")).toBe("15px");
      expect(fontLabel.textContent).toBe("15px");
      expect(savedPatches).toContainEqual({ fontSize: 15 });

      doc.dispatchEvent(
        new dom.window.WheelEvent("wheel", {
          ctrlKey: true,
          deltaY: -100,
          cancelable: true
        })
      );
      expect(appEl.style.getPropertyValue("--ft-font-size")).toBe("16px");
      expect(fontLabel.textContent).toBe("16px");

      expect(errors).toEqual([]);
    });
  });

  describe("newline normalization and change detection logic", () => {
    test("treats \\r\\n and \\n as identical to prevent unnecessary re-rendering on Windows", () => {
      const originalText = "第一行\r\n第二行\r\n第三行";
      const currentTextFromDom = "第一行\n第二行\n第三行";

      const normCur = currentTextFromDom.replace(/\r\n/g, "\n");
      const normLast = originalText.replace(/\r\n/g, "\n");

      // 规范化后判定未被修改
      expect(normCur === normLast).toBe(true);

      const modifiedText = "第一行\n修改后的第二行\n第三行";
      const normModified = modifiedText.replace(/\r\n/g, "\n");
      expect(normModified === normLast).toBe(false);
    });
  });

  describe("enhanced simpleMarkdownToHtml fallback", () => {
    test("renders hr horizontal rules", () => {
      const md = "第一段\n\n---\n\n第二段";
      const html = simpleMarkdownToHtml(md);
      expect(html).toContain('<hr class="ft-hr" />');
    });

    test("renders mark highlight syntax", () => {
      const md = "这是 ==重要高亮== 内容";
      const html = simpleMarkdownToHtml(md);
      expect(html).toContain("<mark>重要高亮</mark>");
    });
  });

  describe("header drag enhancement styles and script", () => {
    test("includes dragging cursor styles and pointer-event protections", () => {
      const html = buildFloatingWindowHtml({
        title: "拖拽测试",
        text: "测试内容",
        config: DEFAULT_FLOATING_TEXT_CONFIG,
        isDark: false
      });

      expect(html).toContain("cursor: grab;");
      expect(html).toContain("#ft-app.is-dragging");
      expect(html).toContain("cursor: grabbing !important;");
      expect(html).toContain(".ft-drag-handle");
      expect(html).toContain("pointer-events: none;");
    });

    test("keeps pin control by default and hides it when pinControlDisabled (audit low-risk)", () => {
      const withPin = buildFloatingWindowHtml({
        title: "置顶测试",
        text: "测试内容",
        config: DEFAULT_FLOATING_TEXT_CONFIG,
        isDark: false
      });
      expect(withPin).toContain('id="ft-btn-pin"');

      const withoutPin = buildFloatingWindowHtml({
        title: "置顶测试",
        text: "测试内容",
        config: DEFAULT_FLOATING_TEXT_CONFIG,
        isDark: false,
        pinControlDisabled: true
      });
      expect(withoutPin).not.toContain('id="ft-btn-pin"');
      expect(withoutPin).not.toContain('id="ft-pin-tooltip"');
    });

    test("embeds mouse drag event listener script for fallback window movement", () => {
      const html = buildFloatingWindowHtml({
        title: "拖拽测试",
        text: "测试内容",
        config: DEFAULT_FLOATING_TEXT_CONFIG,
        isDark: false
      });

      expect(html).toContain("标题栏鼠标拖动增强与多环境兜底");
      expect(html).toContain("siyuan-doc-assist-move-window");
      expect(html).toContain("electronWin.setPosition");
      expect(html).toContain("electronWin.setBounds");
      expect(html).toContain("window.__docAssistantHost.setPosition");
      expect(html).toContain("headerEl.addEventListener(\"mousedown\"");
      expect(html).toContain("hasNativeAppRegionDrag");
    });
  });

  describe("search bar and auto-paste integration", () => {
    test("renders search bar and search results markup in template", () => {
      const html = buildFloatingWindowHtml({
        title: "搜索测试",
        text: "- 第一条信息\n- 第二条包含重要内容\n- 第三条信息",
        config: { ...DEFAULT_FLOATING_TEXT_CONFIG, autoPasteOnSelect: false },
        isDark: false
      });

      expect(html).toContain('id="ft-btn-search"');
      expect(html).toContain('id="ft-search-bar"');
      expect(html).toContain('id="ft-search-input"');
      expect(html).toContain('placeholder="搜索关键词/拼音 (↑↓选择, Enter复制)..."');
      expect(html).toContain('id="ft-search-results"');
      expect(html).toContain('id="ft-search-count"');
      expect(html).toContain("ft-search-item");
      expect(html).toContain("ft-search-highlight");
    });

    test("supports full pinyin and initials search with highlight in JSDOM", async () => {
      const { JSDOM, VirtualConsole } = await import("jsdom");
      const virtualConsole = new VirtualConsole();
      const errors: any[] = [];
      virtualConsole.on("error", (err) => errors.push(err));
      virtualConsole.on("jsdomError", (err) => errors.push(err));

      const text = "- 苹果手机 iPhone 15\n- 华为 Mate 60\n- 系统架构设计文档";
      const html = buildFloatingWindowHtml({
        title: "拼音搜索测试",
        text,
        config: { ...DEFAULT_FLOATING_TEXT_CONFIG, autoPasteOnSelect: false },
        isDark: false
      });

      const dom = new JSDOM(html, {
        runScripts: "dangerously",
        virtualConsole
      });

      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(errors).toHaveLength(0);

      const doc = dom.window.document;
      const searchBtn = doc.getElementById("ft-btn-search");
      const searchInput = doc.getElementById("ft-search-input") as HTMLInputElement;
      const searchResults = doc.getElementById("ft-search-results") as HTMLElement;
      const searchCount = doc.getElementById("ft-search-count") as HTMLElement;

      searchBtn?.click();

      // 拼音首字母 + 原文数字多关键词组合
      searchInput.value = "pg 15";
      searchInput.dispatchEvent(new dom.window.Event("input"));

      expect(searchCount.textContent).toBe("1 项");
      let items = searchResults.querySelectorAll(".ft-search-item");
      expect(items).toHaveLength(1);
      expect(items[0]?.innerHTML).toContain('<mark class="ft-search-highlight">苹果</mark>');
      expect(items[0]?.innerHTML).toContain('<mark class="ft-search-highlight">15</mark>');

      // 拼音全拼检索
      searchInput.value = "jiagou";
      searchInput.dispatchEvent(new dom.window.Event("input"));

      expect(searchCount.textContent).toBe("1 项");
      items = searchResults.querySelectorAll(".ft-search-item");
      expect(items).toHaveLength(1);
      expect(items[0]?.innerHTML).toContain('<mark class="ft-search-highlight">架构</mark>');
    });

    test("opens search bar, filters candidates, and navigates with keyboard in JSDOM", async () => {
      const { JSDOM, VirtualConsole } = await import("jsdom");
      const virtualConsole = new VirtualConsole();
      const errors: any[] = [];
      virtualConsole.on("error", (err) => errors.push(err));

      const text = "- 第一条信息\n- 第二条包含重要关键字内容\n- 第三条信息";
      const html = buildFloatingWindowHtml({
        title: "交互搜索测试",
        text,
        config: { ...DEFAULT_FLOATING_TEXT_CONFIG, autoPasteOnSelect: false },
        isDark: false
      });

      const dom = new JSDOM(html, {
        runScripts: "dangerously",
        virtualConsole
      });

      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(errors).toHaveLength(0);

      const doc = dom.window.document;
      const searchBtn = doc.getElementById("ft-btn-search");
      const searchBar = doc.getElementById("ft-search-bar");
      const searchInput = doc.getElementById("ft-search-input") as HTMLInputElement;
      const searchResults = doc.getElementById("ft-search-results") as HTMLElement;
      const searchCount = doc.getElementById("ft-search-count") as HTMLElement;

      // 默认折叠
      expect(searchBar?.style.display).toBe("none");

      // 点击展开搜索栏
      searchBtn?.click();
      expect(searchBar?.style.display).toBe("flex");

      // 输入关键字
      if (searchInput) {
        searchInput.value = "关键字";
        searchInput.dispatchEvent(new dom.window.Event("input"));
      }

      expect(searchResults.style.display).toBe("flex");
      expect(searchCount.textContent).toBe("1 项");

      const items = searchResults.querySelectorAll(".ft-search-item");
      expect(items).toHaveLength(1);
      expect(items[0]?.classList.contains("is-selected")).toBe(true);
      expect(items[0]?.innerHTML).toContain("ft-search-highlight");
      expect(items[0]?.innerHTML).toContain("关键字");

      // 按 Esc 键清空搜索词
      searchInput?.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", { key: "Escape" })
      );
      expect(searchInput?.value).toBe("");
      expect(searchResults.style.display).toBe("none");

      // 再次按 Esc 收起搜索栏
      searchInput?.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", { key: "Escape" })
      );
      expect(searchBar?.style.display).toBe("none");
    });

    test("triggers copy and auto paste when autoPasteOnSelect is enabled", async () => {
      const { JSDOM, VirtualConsole } = await import("jsdom");
      const virtualConsole = new VirtualConsole();
      const errors: any[] = [];
      virtualConsole.on("error", (err) => errors.push(err));
      virtualConsole.on("jsdomError", (err) => errors.push(err));

      const text = "- 待粘贴的候选词条";
      const html = buildFloatingWindowHtml({
        title: "自动粘贴测试",
        text,
        config: { ...DEFAULT_FLOATING_TEXT_CONFIG, autoPasteOnSelect: true },
        isDark: false
      });

      const minimizeAndPasteMock = vi.fn();
      let writtenClipboardText = "";

      const dom = new JSDOM(html, {
        runScripts: "dangerously",
        virtualConsole,
        beforeParse(window) {
          (window as any).__docAssistantHost = {
            minimizeAndPaste: minimizeAndPasteMock
          };
          (window as any).navigator.clipboard = {
            writeText: vi.fn().mockImplementation((txt) => {
              writtenClipboardText = txt;
              return Promise.resolve();
            })
          };
          (window as any).require = (mod: string) => {
            if (mod === "electron") {
              return {
                clipboard: {
                  writeText: (txt: string) => {
                    writtenClipboardText = txt;
                  }
                }
              };
            }
            return null;
          };
        }
      });

      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(errors).toHaveLength(0);

      const doc = dom.window.document;
      const searchBtn = doc.getElementById("ft-btn-search");
      const searchInput = doc.getElementById("ft-search-input") as HTMLInputElement;
      const searchResults = doc.getElementById("ft-search-results") as HTMLElement;

      searchBtn?.click();
      if (searchInput) {
        searchInput.value = "词条";
        searchInput.dispatchEvent(new dom.window.Event("input"));
      }

      const item = searchResults.querySelector(".ft-search-item") as HTMLElement;
      expect(item).not.toBeNull();

      // 1. 浮窗处于钉住置顶状态（默认）下选定条目：保持置顶，携带 isPinned: true 与延迟间隔调用
      item.click();
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(writtenClipboardText).toBe("待粘贴的候选词条");
      expect(minimizeAndPasteMock).toHaveBeenCalledTimes(1);
      expect(minimizeAndPasteMock).toHaveBeenLastCalledWith({ isPinned: true, delayMs: 260 });

      const toast = doc.getElementById("ft-toast");
      expect(toast?.textContent).toBe("已复制并自动粘贴");

      // 2. 点击图钉按钮切换为非钉住状态：选定条目时携带 isPinned: false 与最小化自动粘贴调用
      const pinBtn = doc.getElementById("ft-btn-pin");
      pinBtn?.click();
      await new Promise((resolve) => setTimeout(resolve, 50));

      item.click();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(minimizeAndPasteMock).toHaveBeenCalledTimes(2);
      expect(minimizeAndPasteMock).toHaveBeenLastCalledWith({ isPinned: false, delayMs: 180 });
    });

    test("closes via IPC without synchronous window.close race and ignores duplicate clicks", async () => {
      const { JSDOM, VirtualConsole } = await import("jsdom");
      const virtualConsole = new VirtualConsole();
      const errors: any[] = [];
      virtualConsole.on("error", (err) => errors.push(err));
      virtualConsole.on("jsdomError", (err) => errors.push(err));

      const html = buildFloatingWindowHtml({
        title: "关闭竞态测试",
        text: "测试内容",
        config: { ...DEFAULT_FLOATING_TEXT_CONFIG },
        isDark: false
      });

      const ipcSendMock = vi.fn();
      const windowCloseMock = vi.fn();

      const dom = new JSDOM(html, {
        runScripts: "dangerously",
        virtualConsole,
        beforeParse(window) {
          (window as any).close = windowCloseMock;
          (window as any).require = (mod: string) => {
            if (mod === "electron") {
              return { ipcRenderer: { send: ipcSendMock } };
            }
            return null;
          };
        }
      });

      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(errors).toHaveLength(0);

      const closeBtn = dom.window.document.getElementById("ft-btn-close");
      closeBtn?.click();
      closeBtn?.click();

      // 只发送一次关闭 IPC，且不立刻同步调用 window.close() 与宿主竞态销毁窗口
      expect(ipcSendMock).toHaveBeenCalledTimes(1);
      expect(ipcSendMock).toHaveBeenCalledWith("siyuan-doc-assist-close-window");
      expect(windowCloseMock).not.toHaveBeenCalled();

      // 若宿主未响应，120ms 兜底会触发 window.close()
      await new Promise((resolve) => setTimeout(resolve, 160));
      expect(windowCloseMock).toHaveBeenCalledTimes(1);
    });
  });
});
