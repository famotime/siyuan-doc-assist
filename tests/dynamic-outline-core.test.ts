import { describe, expect, test } from "vitest";
import { KeyInfoItem } from "@/core/key-info-core";
import {
  buildDynamicOutlineItems,
  calculateViewportIndicator,
  computeOutlineExpandableIds,
  computeVirtualOutlineWindow,
  deduplicateRecentDocs,
  estimateGlobalDocumentProgress,
  filterCollapsedOutlineItems,
  filterDynamicOutlineItems,
  filterOpenDocItems,
  filterRecentDocItems,
  findActiveOutlineItemIndex,
  formatDocIconHtml,
  highlightMatchRanges,
  OpenDocTabItem,
  operationsMayChangeOutline,
  parseHeadingLevel,
  RecentDocItem,
  sampleMinimapTicks,
  saveDocMayChangeOutline
} from "@/core/dynamic-outline-core";

describe("dynamic-outline-core", () => {
  const mockItems: KeyInfoItem[] = [
    {
      id: "item-1",
      blockId: "b-1",
      type: "title",
      text: "一级标题",
      raw: "# 一级标题",
      offset: 0,
      blockSort: 0,
      order: 10
    },
    {
      id: "item-2",
      blockId: "b-2",
      type: "bold",
      text: "加粗重点",
      raw: "**加粗重点**",
      offset: 0,
      blockSort: 0,
      order: 20
    },
    {
      id: "item-3",
      blockId: "b-3",
      type: "title",
      text: "二级标题",
      raw: "## 二级标题",
      offset: 0,
      blockSort: 0,
      order: 30
    },
    {
      id: "item-4",
      blockId: "b-4",
      type: "title",
      text: "三级标题",
      headingLevel: 3,
      raw: "",
      offset: 0,
      blockSort: 0,
      order: 40
    }
  ];

  describe("parseHeadingLevel", () => {
    test("parses heading levels from raw markdown", () => {
      expect(parseHeadingLevel({ id: "1", blockId: "1", type: "title", text: "t", raw: "# H1", offset: 0, blockSort: 0, order: 1 })).toBe(1);
      expect(parseHeadingLevel({ id: "2", blockId: "2", type: "title", text: "t", raw: "### H3", offset: 0, blockSort: 0, order: 2 })).toBe(3);
      expect(parseHeadingLevel({ id: "3", blockId: "3", type: "title", text: "t", raw: "###### H6", offset: 0, blockSort: 0, order: 3 })).toBe(6);
    });

    test("parses heading levels from headingLevel property if raw lacks hashes", () => {
      expect(parseHeadingLevel({ id: "1", blockId: "1", type: "title", text: "t", headingLevel: 2, raw: "", offset: 0, blockSort: 0, order: 1 })).toBe(2);
      expect(parseHeadingLevel({ id: "2", blockId: "2", type: "title", text: "t", headingLevel: 5, raw: "", offset: 0, blockSort: 0, order: 2 })).toBe(5);
    });

    test("returns 0 for non-title items", () => {
      expect(parseHeadingLevel({ id: "1", blockId: "1", type: "bold", text: "b", order: 1 })).toBe(0);
      expect(parseHeadingLevel({ id: "2", blockId: "2", type: "highlight", text: "h", order: 2 })).toBe(0);
    });
  });

  describe("buildDynamicOutlineItems", () => {
    test("filters only titles when followKeyInfo is false", () => {
      const result = buildDynamicOutlineItems(mockItems, { followKeyInfo: false });
      expect(result).toHaveLength(3);
      expect(result.map((r) => r.text)).toEqual(["一级标题", "二级标题", "三级标题"]);
      expect(result[0].level).toBe(1);
      expect(result[1].level).toBe(2);
      expect(result[2].level).toBe(3);
      expect(result[0].posRatio).toBe(0);
      expect(result[2].posRatio).toBe(1);
    });

    test("includes all types when followKeyInfo is true and filter is empty/all", () => {
      const result = buildDynamicOutlineItems(mockItems, {
        followKeyInfo: true,
        activeFilter: []
      });
      expect(result).toHaveLength(4);
      expect(result[1].type).toBe("bold");
      expect(result[1].level).toBe(0);
    });

    test("filters by specific type when followKeyInfo is true with active filter", () => {
      const result = buildDynamicOutlineItems(mockItems, {
        followKeyInfo: true,
        activeFilter: ["bold"]
      });
      expect(result).toHaveLength(1);
      expect(result[0].text).toBe("加粗重点");
      expect(result[0].type).toBe("bold");
    });
  });

  describe("calculateViewportIndicator", () => {
    test("returns full height if content fits viewport", () => {
      const indicator = calculateViewportIndicator(0, 500, 600, 300);
      expect(indicator).toEqual({ top: 0, height: 300 });
    });

    test("calculates proportional height and top offset", () => {
      const indicator = calculateViewportIndicator(200, 1000, 500, 400);
      // scrollHeight = 1000, clientHeight = 500 -> viewRatio = 0.5 -> height = 200
      // maxScroll = 500, scrollTop = 200 -> scrollRatio = 0.4
      // availableTrack = 400 - 200 = 200 -> top = 0.4 * 200 = 80
      expect(indicator).toEqual({ top: 80, height: 200 });
    });

    test("enforces minimum indicator height", () => {
      const indicator = calculateViewportIndicator(0, 100000, 500, 200);
      expect(indicator.height).toBeGreaterThanOrEqual(16);
    });
  });

  describe("findActiveOutlineItemIndex", () => {
    const items = [
      { id: "1", blockId: "1", text: "1", type: "title" as const, level: 1 as const, posRatio: 0, order: 0 },
      { id: "2", blockId: "2", text: "2", type: "title" as const, level: 2 as const, posRatio: 0.4, order: 10 },
      { id: "3", blockId: "3", text: "3", type: "title" as const, level: 3 as const, posRatio: 0.8, order: 20 }
    ];

    test("finds corresponding index based on scroll ratio", () => {
      expect(findActiveOutlineItemIndex(items, 0)).toBe(0);
      expect(findActiveOutlineItemIndex(items, 0.42)).toBe(1);
      expect(findActiveOutlineItemIndex(items, 0.9)).toBe(2);
    });

    test("returns -1 for empty items", () => {
      expect(findActiveOutlineItemIndex([], 0.5)).toBe(-1);
    });

    test("handles large item lists via binary search accurately", () => {
      const large = Array.from({ length: 1000 }, (_, i) => ({
        id: `id-${i}`,
        blockId: `b-${i}`,
        text: `H ${i}`,
        type: "title" as const,
        level: 1 as const,
        posRatio: i / 999,
        order: i
      }));
      expect(findActiveOutlineItemIndex(large, 0)).toBe(49); // 49/999 = 0.049 <= 0.05
      expect(findActiveOutlineItemIndex(large, 0.5)).toBe(549); // 549/999 ~= 0.5495 <= 0.55
      expect(findActiveOutlineItemIndex(large, 1)).toBe(999);
    });
  });

  describe("estimateGlobalDocumentProgress", () => {
    test("falls back to scroll ratio when anchors are empty", () => {
      const progress = estimateGlobalDocumentProgress({
        scrollTop: 200,
        scrollHeight: 1000,
        clientHeight: 500,
        anchors: []
      });
      // maxScroll = 500, scrollTop = 200 -> 0.4
      expect(progress).toBeCloseTo(0.4, 2);
    });

    test("interpolates between two visible anchors accurately", () => {
      const anchors = [
        { posRatio: 0.2, domTop: 1000 },
        { posRatio: 0.6, domTop: 3000 }
      ];
      // viewCenter = scrollTop + clientHeight / 2 = 1500 + 500 = 2000
      // 2000 在 1000 和 3000 正中间 -> t = 0.5 -> posRatio = 0.2 + 0.5 * 0.4 = 0.4
      const progress = estimateGlobalDocumentProgress({
        scrollTop: 1500,
        scrollHeight: 5000,
        clientHeight: 1000,
        anchors
      });
      expect(progress).toBeCloseTo(0.4, 3);
    });

    test("smoothly caps progress at bottom of partial DOM during lazy load instead of jumping to 1.0", () => {
      // 模拟长文档只有前部分加载：最后一个锚点只有 0.35 进度
      const anchors = [
        { posRatio: 0.1, domTop: 400 },
        { posRatio: 0.35, domTop: 2000 }
      ];
      // 滚到当前已渲染 DOM 的底部
      const progressAtBottom = estimateGlobalDocumentProgress({
        scrollTop: 2600,
        scrollHeight: 3200,
        clientHeight: 600,
        anchors
      });
      // 绝不能跳到 1.0，应保持在最后一个锚点附近（<= 0.47）
      expect(progressAtBottom).toBeLessThan(0.48);
      expect(progressAtBottom).toBeGreaterThanOrEqual(0.35);
    });
  });

  describe("filterDynamicOutlineItems", () => {
    const outlineItems = [
      { id: "1", blockId: "b-1", text: "项目背景与目标", type: "title" as const, level: 1 as const, posRatio: 0, order: 10 },
      { id: "2", blockId: "b-2", text: "系统架构总体设计", type: "title" as const, level: 1 as const, posRatio: 0.2, order: 20 },
      { id: "3", blockId: "b-3", text: "前端架构模块", type: "title" as const, level: 2 as const, posRatio: 0.4, order: 30 },
      { id: "4", blockId: "b-4", text: "后端微服务体系", type: "title" as const, level: 2 as const, posRatio: 0.6, order: 40 },
      { id: "5", blockId: "b-5", text: "Docker 部署指南", type: "title" as const, level: 3 as const, posRatio: 0.8, order: 50 }
    ];

    test("returns all items when query is empty or whitespace", () => {
      const emptyResult = filterDynamicOutlineItems(outlineItems, "");
      expect(emptyResult).toHaveLength(5);
      expect(emptyResult.every((r) => !r.isAncestor)).toBe(true);

      const whitespaceResult = filterDynamicOutlineItems(outlineItems, "   ");
      expect(whitespaceResult).toHaveLength(5);
    });

    test("matches by direct Chinese keyword substring and returns matchRange", () => {
      const results = filterDynamicOutlineItems(outlineItems, "架构");
      expect(results).toHaveLength(2);
      expect(results[0].item.text).toBe("系统架构总体设计");
      expect(results[0].matchRange).toBeDefined();
      expect(results[1].item.text).toBe("前端架构模块");
    });

    test("matches by pinyin initials (首字母) like xtjg", () => {
      const results = filterDynamicOutlineItems(outlineItems, "xtjg");
      expect(results).toHaveLength(1);
      expect(results[0].item.text).toBe("系统架构总体设计");
      expect(results[0].matchRange).toEqual([0, 3]);
    });

    test("matches by pinyin full spell (全拼) and case-insensitively", () => {
      const results = filterDynamicOutlineItems(outlineItems, "houduan");
      expect(results).toHaveLength(1);
      expect(results[0].item.text).toBe("后端微服务体系");

      const upperResult = filterDynamicOutlineItems(outlineItems, "DOCKER");
      expect(upperResult).toHaveLength(1);
      expect(upperResult[0].item.text).toBe("Docker 部署指南");
    });

    test("compact mode only returns directly matched items", () => {
      // "部署" only matches Docker 部署指南 (H3)
      const results = filterDynamicOutlineItems(outlineItems, "部署", { showTreeContext: false });
      expect(results).toHaveLength(1);
      expect(results[0].item.text).toBe("Docker 部署指南");
      expect(results[0].isAncestor).toBe(false);
    });

    test("tree context mode retains ancestor parent headers", () => {
      // Docker 部署指南 (level 3) matches "部署"
      // Its ancestors are: 后端微服务体系 (level 2) and 系统架构总体设计 (level 1)
      const results = filterDynamicOutlineItems(outlineItems, "部署", { showTreeContext: true });
      expect(results).toHaveLength(3);
      expect(results[0].item.text).toBe("系统架构总体设计");
      expect(results[0].isAncestor).toBe(true);
      expect(results[0].matchRange).toBeUndefined();

      expect(results[1].item.text).toBe("后端微服务体系");
      expect(results[1].isAncestor).toBe(true);
      expect(results[1].matchRange).toBeUndefined();

      expect(results[2].item.text).toBe("Docker 部署指南");
      expect(results[2].isAncestor).toBe(false);
      expect(results[2].matchRange).toBeDefined();
    });

    test("returns empty array when no item matches", () => {
      const results = filterDynamicOutlineItems(outlineItems, "xyz不存在的内容123");
      expect(results).toHaveLength(0);
    });
  });

  describe("highlightMatchRanges", () => {
    test("returns single unhighlighted part when range is missing or text empty", () => {
      expect(highlightMatchRanges("")).toEqual([]);
      expect(highlightMatchRanges("hello")).toEqual([{ text: "hello", highlight: false }]);
      expect(highlightMatchRanges("hello", undefined)).toEqual([{ text: "hello", highlight: false }]);
    });

    test("splits text with highlighted segment in middle", () => {
      const parts = highlightMatchRanges("系统架构总体设计", [2, 3]);
      expect(parts).toEqual([
        { text: "系统", highlight: false },
        { text: "架构", highlight: true },
        { text: "总体设计", highlight: false }
      ]);
    });

    test("handles match at start of text", () => {
      const parts = highlightMatchRanges("Docker 部署指南", [0, 5]);
      expect(parts).toEqual([
        { text: "Docker", highlight: true },
        { text: " 部署指南", highlight: false }
      ]);
    });

    test("handles match at end of text", () => {
      const parts = highlightMatchRanges("前端架构模块", [4, 5]);
      expect(parts).toEqual([
        { text: "前端架构", highlight: false },
        { text: "模块", highlight: true }
      ]);
    });
  });

  describe("filterOpenDocItems", () => {
    const mockDocs: OpenDocTabItem[] = [
      { tabId: "t1", docId: "d1", title: "项目架构设计", isPinned: true, isActive: false },
      { tabId: "t2", docId: "d2", title: "每周工作周报", isPinned: false, isActive: true },
      { tabId: "t3", docId: "d3", title: "API Reference", isPinned: false, isActive: false }
    ];

    test("returns all open docs when query is empty", () => {
      expect(filterOpenDocItems(mockDocs, "")).toHaveLength(3);
      expect(filterOpenDocItems(mockDocs, "   ")).toHaveLength(3);
    });

    test("filters open docs by chinese keyword and pinyin initials", () => {
      const byKeyword = filterOpenDocItems(mockDocs, "周报");
      expect(byKeyword).toHaveLength(1);
      expect(byKeyword[0].item.docId).toBe("d2");
      expect(byKeyword[0].matchRange).toEqual([4, 5]);

      const byPinyin = filterOpenDocItems(mockDocs, "xmjgsj");
      expect(byPinyin).toHaveLength(1);
      expect(byPinyin[0].item.docId).toBe("d1");
    });
  });

  describe("deduplicateRecentDocs & filterRecentDocItems & formatDocIconHtml", () => {
    const openDocs: OpenDocTabItem[] = [
      { tabId: "t1", docId: "d1", title: "已打开文档一", isPinned: false, isActive: true }
    ];
    const recentDocs: RecentDocItem[] = [
      { docId: "d1", title: "已打开文档一" },
      { docId: "d2", title: "最近文档二" },
      { docId: "d2", title: "最近文档二重复" },
      { docId: "d3", title: "开发周报" }
    ];

    test("deduplicates against open docs and self duplicates while preserving order", () => {
      const result = deduplicateRecentDocs(recentDocs, openDocs);
      expect(result.map((d) => d.docId)).toEqual(["d2", "d3"]);
    });

    test("filters recent docs by keyword and pinyin", () => {
      expect(filterRecentDocItems(recentDocs.slice(1, 2), "")).toHaveLength(1);
      const matched = filterRecentDocItems([recentDocs[1], recentDocs[3]], "kfzb");
      expect(matched).toHaveLength(1);
      expect(matched[0].item.docId).toBe("d3");
    });

    test("formats unicode, custom image, network and default doc icons", () => {
      expect(formatDocIconHtml("")).toContain("#iconFile");
      expect(formatDocIconHtml("1f4cc")).toBe("📌");
      expect(formatDocIconHtml("custom.png")).toBe('<img src="/emojis/custom.png"/>');
      expect(formatDocIconHtml("https://example.com/a.png")).toContain('src="https://example.com/a.png"');
    });
  });

  describe("computeOutlineExpandableIds & filterCollapsedOutlineItems", () => {
    const items = [
      { id: "h1-a", blockId: "b1", text: "章节A", type: "title" as const, level: 1 as const, posRatio: 0, order: 1 },
      { id: "k-a", blockId: "b2", text: "关键点A", type: "bold" as const, level: 0 as const, posRatio: 0.1, order: 2 },
      { id: "h2-a", blockId: "b3", text: "子节A1", type: "title" as const, level: 2 as const, posRatio: 0.2, order: 3 },
      { id: "h3-a", blockId: "b4", text: "子节A1-1", type: "title" as const, level: 3 as const, posRatio: 0.3, order: 4 },
      { id: "h1-b", blockId: "b5", text: "章节B", type: "title" as const, level: 1 as const, posRatio: 0.5, order: 5 },
      { id: "h1-c", blockId: "b6", text: "章节C", type: "title" as const, level: 1 as const, posRatio: 0.7, order: 6 },
      { id: "k-c", blockId: "b7", text: "关键点C", type: "highlight" as const, level: 0 as const, posRatio: 0.9, order: 7 }
    ];

    test("identifies headings with subheadings or key info below them", () => {
      const expandable = computeOutlineExpandableIds(items);
      expect(Array.from(expandable)).toEqual(["h1-a", "h2-a", "h1-c"]);
      expect(expandable.has("h3-a")).toBe(false);
      expect(expandable.has("h1-b")).toBe(false);
      expect(expandable.has("k-a")).toBe(false);
    });

    test("hides nested subheadings and key info under collapsed headings", () => {
      const collapsedH2 = filterCollapsedOutlineItems(items, new Set(["h2-a"]));
      expect(collapsedH2.map((i) => i.id)).toEqual([
        "h1-a",
        "k-a",
        "h2-a",
        "h1-b",
        "h1-c",
        "k-c"
      ]);

      const collapsedH1 = filterCollapsedOutlineItems(items, new Set(["h1-a", "h1-c"]));
      expect(collapsedH1.map((i) => i.id)).toEqual(["h1-a", "h1-b", "h1-c"]);
    });
  });

  describe("sampleMinimapTicks & computeVirtualOutlineWindow", () => {
    test("samples dense minimap ticks by pixel bucket and prioritizes higher heading levels", () => {
      const denseItems = Array.from({ length: 300 }, (_, i) => ({
        id: `tick-${i}`,
        blockId: `b-${i}`,
        text: `Title ${i}`,
        type: "title" as const,
        level: (i === 1 ? 1 : 4) as 1 | 4,
        posRatio: i / 299,
        order: i
      }));

      const sampled = sampleMinimapTicks(denseItems, 260, 3);
      expect(sampled.length).toBeLessThan(120);
      const totalRepresented = sampled.reduce((sum, entry) => sum + entry.representedIds.length, 0);
      expect(totalRepresented).toBe(300);
      // tick-1 (H1) 所在桶应优先保留 H1
      const firstBucket = sampled[0];
      expect(firstBucket.representedIds).toContain("tick-1");
      expect(firstBucket.item.level).toBe(1);
    });

    test("computes bounded virtual outline window and spacer heights", () => {
      const win = computeVirtualOutlineWindow({
        totalCount: 500,
        scrollTop: 3100, // row 100
        viewportHeight: 310, // 10 rows
        rowHeight: 31,
        overscan: 5
      });

      expect(win).toEqual({
        startIndex: 95,
        endIndex: 115,
        topSpacerHeight: 95 * 31,
        bottomSpacerHeight: (500 - 115) * 31
      });
    });
  });

  describe("operationsMayChangeOutline & saveDocMayChangeOutline", () => {
    test("detects structural operations like delete, move, append", () => {
      expect(operationsMayChangeOutline([{ action: "delete", id: "b1" }])).toBe(true);
      expect(operationsMayChangeOutline([{ action: "move", id: "b2" }])).toBe(true);
      expect(operationsMayChangeOutline([{ action: "moveOutlineHeading", id: "b3" }])).toBe(true);
      expect(operationsMayChangeOutline([{ action: "append", id: "b4" }])).toBe(true);
      expect(operationsMayChangeOutline([{ action: "convertList", id: "b5" }])).toBe(true);
    });

    test("detects heading update when id matches existing heading ids", () => {
      const headingIDs = new Set(["heading-1", "heading-2"]);
      expect(operationsMayChangeOutline([{ action: "update", id: "heading-1" }], headingIDs)).toBe(true);
      expect(operationsMayChangeOutline([{ action: "update", id: "paragraph-1" }], headingIDs)).toBe(false);
    });

    test("detects newly inserted or converted heading blocks in operation data", () => {
      const headingHtml = '<div data-node-id="new-h" data-type="NodeHeading" data-subtype="h2">Title</div>';
      expect(operationsMayChangeOutline([{ action: "insert", data: headingHtml }])).toBe(true);
      expect(operationsMayChangeOutline([{ action: "update", data: headingHtml }])).toBe(true);
      expect(operationsMayChangeOutline([{ action: "appendInsert", data: headingHtml }])).toBe(true);

      const paragraphHtml = '<div data-node-id="new-p" data-type="NodeParagraph">Normal text</div>';
      expect(operationsMayChangeOutline([{ action: "insert", data: paragraphHtml }])).toBe(false);
      expect(operationsMayChangeOutline([{ action: "update", data: paragraphHtml }])).toBe(false);
    });

    test("handles empty or invalid inputs gracefully", () => {
      expect(operationsMayChangeOutline(null)).toBe(false);
      expect(operationsMayChangeOutline([])).toBe(false);
      expect(operationsMayChangeOutline(undefined)).toBe(false);
    });

    test("saveDocMayChangeOutline checks rootID and sources", () => {
      const headingIDs = new Set(["h-1"]);
      const currentDocId = "doc-123";

      // 不同文档不触发
      expect(
        saveDocMayChangeOutline(
          { rootID: "doc-other", sources: [{ doOperations: [{ action: "delete" }] }] },
          currentDocId,
          headingIDs
        )
      ).toBe(false);

      // 当前文档但仅普通文本更新不触发
      expect(
        saveDocMayChangeOutline(
          {
            rootID: currentDocId,
            sources: [{ doOperations: [{ action: "update", id: "para-99", data: "<div>text</div>" }] }]
          },
          currentDocId,
          headingIDs
        )
      ).toBe(false);

      // 当前文档且 doOperations 包含标题变更
      expect(
        saveDocMayChangeOutline(
          {
            rootID: currentDocId,
            sources: [{ doOperations: [{ action: "update", id: "h-1" }] }]
          },
          currentDocId,
          headingIDs
        )
      ).toBe(true);

      // 当前文档且 undoOperations 包含标题变更（如撤销）
      expect(
        saveDocMayChangeOutline(
          {
            rootID: currentDocId,
            sources: [{ undoOperations: [{ action: "delete" }] }]
          },
          currentDocId,
          headingIDs
        )
      ).toBe(true);
    });
  });
});
