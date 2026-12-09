// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { filterKeyInfoItems } from "@/core/key-info-core";

import { getDocKeyInfo } from "@/services/key-info";
import {
  getBlockKramdowns,
  getDocMetaByID,
  getDocTreeOrderFromSy,
  getRootDocRawMarkdown,
  sql
} from "@/services/kernel";

vi.mock("@/services/kernel", () => ({
  getBlockKramdowns: vi.fn(),
  getDocMetaByID: vi.fn(),
  getDocTreeOrderFromSy: vi.fn(),
  getRootDocRawMarkdown: vi.fn(),
  sql: vi.fn()
}));

const sqlMock = vi.mocked(sql);
const getDocMetaByIDMock = vi.mocked(getDocMetaByID);
const getDocTreeOrderFromSyMock = vi.mocked(getDocTreeOrderFromSy);
const getBlockKramdownsMock = vi.mocked(getBlockKramdowns);
const getRootDocRawMarkdownMock = vi.mocked(getRootDocRawMarkdown);

type SqlRow = {
  id: string;
  parent_id?: string;
  sort: number;
  type: string;
  subtype: string;
  content: string;
  markdown: string;
  memo: string;
  tag: string;
};

type SpanRow = {
  id: string;
  block_id: string;
  root_id: string;
  content: string;
  markdown: string;
  type: string;
  ial?: string;
  block_sort?: number;
};

function mockKernelSql(rows: SqlRow[], spans: SpanRow[] = []) {
  sqlMock.mockImplementation(async (stmt: string) => {
    const normalized = stmt.replace(/\s+/g, " ").trim().toLowerCase();
    if (normalized.includes("select root_id from blocks where id='doc-1'")) {
      return [{ root_id: "doc-1" }];
    }
    if (
      normalized.includes("from blocks") &&
      normalized.includes("where root_id='doc-1'")
    ) {
      return rows;
    }
    if (normalized.includes("pragma table_info(spans)")) {
      return [];
    }
    if (normalized.includes("from spans")) {
      return spans;
    }
    return [];
  });
}

describe("key-info service heading inline merge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getDocMetaByIDMock.mockResolvedValue({ id: "doc-1", title: "文档标题" } as any);
    getDocTreeOrderFromSyMock.mockResolvedValue(new Map());
    getBlockKramdownsMock.mockResolvedValue([]);
    getRootDocRawMarkdownMock.mockResolvedValue("");
  });

  test("passes loaded doc meta into sy-order query to avoid duplicate SQL lookup", async () => {
    mockKernelSql([
      {
        id: "doc-1",
        sort: 1,
        type: "p",
        subtype: "",
        content: "正文",
        markdown: "正文",
        memo: "",
        tag: ""
      }
    ]);

    await getDocKeyInfo("doc-1");

    expect(getDocMetaByIDMock).toHaveBeenCalledWith("doc-1");
    expect(getDocTreeOrderFromSyMock).toHaveBeenCalledWith(
      "doc-1",
      expect.objectContaining({ id: "doc-1", title: "文档标题" })
    );
  });

  test("keeps heading as title and ignores heading markdown inline key info", async () => {
    mockKernelSql([
      {
        id: "h1",
        sort: 1,
        type: "h",
        subtype: "h1",
        content: "标题一",
        markdown: "# **标题一**",
        memo: "",
        tag: ""
      },
      {
        id: "p1",
        sort: 2,
        type: "p",
        subtype: "",
        content: "正文",
        markdown: "正文 **正文加粗** 与 #正文标签",
        memo: "",
        tag: ""
      }
    ]);

    const result = await getDocKeyInfo("doc-1");
    const headingInlineItems = result.items.filter(
      (item) => item.blockId === "h1" && item.type !== "title"
    );
    const bodyBold = result.items.find(
      (item) => item.blockId === "p1" && item.type === "bold" && item.text === "正文加粗"
    );
    const bodyTag = result.items.find(
      (item) => item.blockId === "p1" && item.type === "tag" && item.text === "正文标签"
    );

    expect(result.items.some((item) => item.blockId === "h1" && item.type === "title")).toBe(true);
    expect(headingInlineItems).toHaveLength(0);
    expect(bodyBold).toBeTruthy();
    expect(bodyTag).toBeTruthy();
  });

  test("keeps spans extracted from heading blocks available for non-title filters", async () => {
    mockKernelSql(
      [
        {
          id: "h1",
          sort: 1,
          type: "h",
          subtype: "h1",
          content: "标题一",
          markdown: "# 标题一",
          memo: "",
          tag: ""
        },
        {
          id: "p1",
          sort: 2,
          type: "p",
          subtype: "",
          content: "正文",
          markdown: "正文",
          memo: "",
          tag: ""
        }
      ],
      [
        {
          id: "s-h",
          block_id: "h1",
          root_id: "doc-1",
          content: "标题加粗",
          markdown: "**标题加粗**",
          type: "strong",
          block_sort: 1
        },
        {
          id: "s-p",
          block_id: "p1",
          root_id: "doc-1",
          content: "正文加粗",
          markdown: "**正文加粗**",
          type: "strong",
          block_sort: 2
        }
      ]
    );

    const result = await getDocKeyInfo("doc-1");

    expect(
      result.items.some(
        (item) => item.blockId === "h1" && item.type === "bold" && item.text === "标题加粗"
      )
    ).toBe(true);
    expect(
      result.items.some(
        (item) => item.blockId === "p1" && item.type === "bold" && item.text === "正文加粗"
      )
    ).toBe(true);
  });

  test("keeps DB block order when protyle DOM only has partial blocks", async () => {
    mockKernelSql([
      {
        id: "h-1",
        sort: 10,
        type: "h",
        subtype: "h1",
        content: "1 第一节",
        markdown: "# 1 第一节",
        memo: "",
        tag: ""
      },
      {
        id: "h-10",
        sort: 20,
        type: "h",
        subtype: "h1",
        content: "10 第十节",
        markdown: "# 10 第十节",
        memo: "",
        tag: ""
      }
    ]);

    const fakeProtyle = {
      wysiwyg: {
        element: {
          querySelectorAll: (selector: string) => {
            if (selector === "[data-node-id]") {
              return [
                {
                  dataset: { nodeId: "h-10" },
                  getAttribute: (name: string) =>
                    name === "data-node-id" ? "h-10" : null
                }
              ];
            }
            return [];
          }
        }
      }
    };

    const result = await getDocKeyInfo("doc-1", fakeProtyle as any);
    const titleTexts = result.items
      .filter((item) => item.type === "title")
      .map((item) => item.text);

    expect(titleTexts).toEqual(["文档标题", "1 第一节", "10 第十节"]);
  });

  test("interleaves heading and content by structural block order", async () => {
    mockKernelSql([
      {
        id: "h-1",
        parent_id: "doc-1",
        sort: 1,
        type: "h",
        subtype: "h1",
        content: "第一节",
        markdown: "# 第一节",
        memo: "",
        tag: ""
      },
      {
        id: "h-2",
        parent_id: "doc-1",
        sort: 2,
        type: "h",
        subtype: "h1",
        content: "第二节",
        markdown: "# 第二节",
        memo: "",
        tag: ""
      },
      {
        id: "p-1",
        parent_id: "h-1",
        sort: 100,
        type: "p",
        subtype: "",
        content: "A",
        markdown: "**A**",
        memo: "",
        tag: ""
      },
      {
        id: "p-2",
        parent_id: "h-2",
        sort: 100,
        type: "p",
        subtype: "",
        content: "B",
        markdown: "**B**",
        memo: "",
        tag: ""
      }
    ]);

    const result = await getDocKeyInfo("doc-1");
    const sequence = result.items
      .filter((item) => item.blockId !== "doc-1")
      .map((item) => `${item.type}:${item.text}`);

    expect(sequence).toEqual([
      "title:第一节",
      "bold:A",
      "title:第二节",
      "bold:B"
    ]);
  });

  test("prefers .sy structural order over DB sort when they conflict", async () => {
    mockKernelSql([
      {
        id: "h-1",
        parent_id: "doc-1",
        sort: 200,
        type: "h",
        subtype: "h1",
        content: "第一节",
        markdown: "# 第一节",
        memo: "",
        tag: ""
      },
      {
        id: "p-1",
        parent_id: "h-1",
        sort: 210,
        type: "p",
        subtype: "",
        content: "A",
        markdown: "**A**",
        memo: "",
        tag: ""
      },
      {
        id: "h-2",
        parent_id: "doc-1",
        sort: 10,
        type: "h",
        subtype: "h1",
        content: "第二节",
        markdown: "# 第二节",
        memo: "",
        tag: ""
      },
      {
        id: "p-2",
        parent_id: "h-2",
        sort: 20,
        type: "p",
        subtype: "",
        content: "B",
        markdown: "**B**",
        memo: "",
        tag: ""
      }
    ]);
    getDocTreeOrderFromSyMock.mockResolvedValue(
      new Map([
        ["h-1", 0],
        ["p-1", 1],
        ["h-2", 2],
        ["p-2", 3]
      ])
    );

    const result = await getDocKeyInfo("doc-1");
    const sequence = result.items
      .filter((item) => item.blockId !== "doc-1")
      .map((item) => `${item.type}:${item.text}`);

    expect(sequence).toEqual([
      "title:第一节",
      "bold:A",
      "title:第二节",
      "bold:B"
    ]);
  });

  test("keeps early block tags before later section headings by .sy order", async () => {
    mockKernelSql([
      {
        id: "p-1",
        parent_id: "doc-1",
        sort: 900,
        type: "p",
        subtype: "",
        content: "前文段落",
        markdown: "前文内容",
        memo: "",
        tag: "前文标签"
      },
      {
        id: "h-2",
        parent_id: "doc-1",
        sort: 1,
        type: "h",
        subtype: "h2",
        content: "后文标题",
        markdown: "## 后文标题",
        memo: "",
        tag: ""
      }
    ]);
    getDocTreeOrderFromSyMock.mockResolvedValue(
      new Map([
        ["p-1", 0],
        ["h-2", 1]
      ])
    );

    const result = await getDocKeyInfo("doc-1");
    const sequence = result.items
      .filter((item) => item.blockId !== "doc-1")
      .map((item) => `${item.type}:${item.text}`);

    expect(sequence).toEqual([
      "tag:前文标签",
      "title:后文标题"
    ]);
  });

  test("falls back to structural order when .sy coverage is too low", async () => {
    mockKernelSql([
      {
        id: "h-1",
        parent_id: "doc-1",
        sort: 200,
        type: "h",
        subtype: "h1",
        content: "第一节",
        markdown: "# 第一节",
        memo: "",
        tag: ""
      },
      {
        id: "h-2",
        parent_id: "doc-1",
        sort: 10,
        type: "h",
        subtype: "h1",
        content: "第二节",
        markdown: "# 第二节",
        memo: "",
        tag: ""
      },
      {
        id: "h-3",
        parent_id: "doc-1",
        sort: 20,
        type: "h",
        subtype: "h1",
        content: "第三节",
        markdown: "# 第三节",
        memo: "",
        tag: ""
      }
    ]);
    // only 1/3 blocks hit, below 0.85 threshold
    getDocTreeOrderFromSyMock.mockResolvedValue(
      new Map([["h-1", 0]])
    );

    const result = await getDocKeyInfo("doc-1");
    const titles = result.items
      .filter((item) => item.type === "title" && item.blockId !== "doc-1")
      .map((item) => item.text);

    expect(titles).toEqual([
      "第二节",
      "第三节",
      "第一节"
    ]);
  });

  test("ignores root document markdown extraction when child blocks exist", async () => {
    mockKernelSql([
      {
        id: "doc-1",
        parent_id: "",
        sort: 0,
        type: "d",
        subtype: "",
        content: "文档标题",
        markdown: "## 译者后记\n==末尾高亮==\n#末尾标签",
        memo: "",
        tag: ""
      },
      {
        id: "h-1",
        parent_id: "doc-1",
        sort: 1,
        type: "h",
        subtype: "h2",
        content: "推荐序",
        markdown: "## 推荐序",
        memo: "",
        tag: ""
      },
      {
        id: "h-2",
        parent_id: "doc-1",
        sort: 2,
        type: "h",
        subtype: "h2",
        content: "译者后记",
        markdown: "## 译者后记",
        memo: "",
        tag: ""
      }
    ]);
    getDocTreeOrderFromSyMock.mockResolvedValue(
      new Map([
        ["doc-1", 0],
        ["h-1", 1],
        ["h-2", 2]
      ])
    );

    const result = await getDocKeyInfo("doc-1");

    expect(
      result.items.some(
        (item) => item.blockId === "doc-1" && item.text === "译者后记"
      )
    ).toBe(false);
    expect(
      result.items.some(
        (item) => item.blockId === "doc-1" && item.type === "highlight" && item.text === "末尾高亮"
      )
    ).toBe(false);
    expect(
      result.items.some(
        (item) => item.blockId === "doc-1" && item.type === "tag" && item.text === "末尾标签"
      )
    ).toBe(false);
  });

  test("keeps visible link text in highlight and splits inline code into code type", async () => {
    mockKernelSql([
      {
        id: "p-1",
        parent_id: "doc-1",
        sort: 1,
        type: "p",
        subtype: "",
        content: "正文",
        markdown: "==[官网](https://example.com)==\n==示例 `pnpm test` [文档](https://example.com/doc)==",
        memo: "",
        tag: ""
      }
    ]);

    const result = await getDocKeyInfo("doc-1");
    const paragraphItems = result.items.filter((item) => item.blockId === "p-1");
    const highlightItems = paragraphItems.filter((item) => item.type === "highlight");

    expect(highlightItems).toHaveLength(1);
    expect(highlightItems[0]?.text).toBe("官网  示例 文档");
    expect(
      paragraphItems.some((item) => item.type === "code" && item.text === "pnpm test")
    ).toBe(true);
  });

  test("does not surface zotero link annotation fragments as key info", async () => {
    mockKernelSql(
      [
        {
          id: "p-1",
          parent_id: "doc-1",
          sort: 1,
          type: "p",
          subtype: "",
          content: "引用",
          markdown:
            "截至2025年9月底（[国务院. 《碳达峰碳中和的中国行动》白皮书. 2025年11月.](zotero://open-pdf/library/items/DPPC88A3?sel=p%3Anth-child(132)&annotation=5WANS33B)）",
          memo: "",
          tag: ""
        }
      ],
      [
        {
          id: "s-link",
          block_id: "p-1",
          root_id: "doc-1",
          content: "&annotation=5WANS33B)",
          markdown:
            "[国务院. 《碳达峰碳中和的中国行动》白皮书. 2025年11月.](zotero://open-pdf/library/items/DPPC88A3?sel=p%3Anth-child(132)&amp;annotation=5WANS33B)",
          type: "a textmark"
        }
      ]
    );

    const result = await getDocKeyInfo("doc-1");
    const paragraphItems = result.items.filter((item) => item.blockId === "p-1");

    expect(paragraphItems.some((item) => item.text.includes("annotation=5WANS33B"))).toBe(false);
    expect(paragraphItems.some((item) => item.text.includes("zotero://open-pdf"))).toBe(false);
  });

  test("uses visible link text for other formatted key info instead of link target", async () => {
    mockKernelSql(
      [
        {
          id: "p-1",
          parent_id: "doc-1",
          sort: 1,
          type: "p",
          subtype: "",
          content: "引用",
          markdown: "正文",
          memo: "",
          tag: ""
        }
      ],
      [
        {
          id: "s-link-bold",
          block_id: "p-1",
          root_id: "doc-1",
          content: "&annotation=ME7EFWUJ)",
          markdown:
            "**[文档处理插件](zotero://open-pdf/library/items/6T2NM4W3?page=22&amp;annotation=ME7EFWUJ)**",
          type: "a strong"
        }
      ]
    );

    const result = await getDocKeyInfo("doc-1");
    const paragraphItems = result.items.filter((item) => item.blockId === "p-1");

    expect(
      paragraphItems.some((item) => item.type === "bold" && item.text === "文档处理插件")
    ).toBe(true);
    expect(paragraphItems.some((item) => item.text.includes("annotation=ME7EFWUJ"))).toBe(false);
  });

  test("dedupes repeated same-block tag items from different extraction sources", async () => {
    mockKernelSql(
      [
        {
          id: "p-1",
          parent_id: "doc-1",
          sort: 1,
          type: "p",
          subtype: "",
          content: "正文",
          markdown: "#🔍待查#",
          memo: "",
          tag: "🔍待查"
        }
      ],
      [
        {
          id: "s-tag-1",
          block_id: "p-1",
          root_id: "doc-1",
          content: "🔍待查#",
          markdown: "#🔍待查#",
          type: "tag",
          block_sort: 1
        }
      ]
    );

    const result = await getDocKeyInfo("doc-1");
    const tags = result.items.filter((item) => item.blockId === "p-1" && item.type === "tag");

    expect(tags).toHaveLength(1);
    expect(tags[0]).toEqual(
      expect.objectContaining({
        text: "🔍待查",
        raw: "#🔍待查"
      })
    );
  });

  test("uses block-ref alias as highlight text instead of showing block id", async () => {
    mockKernelSql([
      {
        id: "p-1",
        parent_id: "doc-1",
        sort: 1,
        type: "p",
        subtype: "",
        content: "引用",
        markdown: '==((20260228222318-0xudh3j "料袋凯"))==',
        memo: "",
        tag: ""
      }
    ]);

    const result = await getDocKeyInfo("doc-1");
    const paragraphItems = result.items.filter((item) => item.blockId === "p-1");

    expect(
      paragraphItems.some(
        (item) => item.type === "highlight" && item.text === "((20260228222318-0xudh3j \"料袋凯\"))"
      )
    ).toBe(false);
    expect(
      paragraphItems.some((item) => item.type === "highlight" && item.text === "料袋凯")
    ).toBe(true);
  });

  test("formats inline-memo remark as 原文（备注）", async () => {
    mockKernelSql(
      [
        {
          id: "p-1",
          parent_id: "doc-1",
          sort: 1,
          type: "p",
          subtype: "",
          content: "原文标注内容",
          markdown: "原文标注内容",
          memo: "",
          tag: ""
        }
      ],
      [
        {
          id: "s-memo-1",
          block_id: "p-1",
          root_id: "doc-1",
          content: "原文标注内容",
          markdown: "原文标注内容",
          type: "inline-memo",
          ial: `inline-memo="备注内容"`,
          block_sort: 1
        }
      ]
    );

    const result = await getDocKeyInfo("doc-1");
    const remarks = result.items.filter((item) => item.blockId === "p-1" && item.type === "remark");

    expect(remarks).toHaveLength(1);
    expect(remarks[0]?.text).toBe("原文标注内容（备注内容）");
  });

  test("keeps bold complete when block has both bold and highlight", async () => {
    mockKernelSql(
      [
        {
          id: "p-1",
          parent_id: "doc-1",
          sort: 1,
          type: "p",
          subtype: "",
          content: "123456789",
          markdown: "**123****==456==****789**",
          memo: "",
          tag: ""
        }
      ],
      [
        {
          id: "s-b-1",
          block_id: "p-1",
          root_id: "doc-1",
          content: "123",
          markdown: "**123**",
          type: "strong",
          block_sort: 1
        },
        {
          id: "s-h-1",
          block_id: "p-1",
          root_id: "doc-1",
          content: "456",
          markdown: "==456==",
          type: "mark",
          block_sort: 1
        },
        {
          id: "s-b-2",
          block_id: "p-1",
          root_id: "doc-1",
          content: "456",
          markdown: "**==456==**",
          type: "strong",
          block_sort: 1
        },
        {
          id: "s-b-3",
          block_id: "p-1",
          root_id: "doc-1",
          content: "789",
          markdown: "**789**",
          type: "strong",
          block_sort: 1
        }
      ]
    );

    const result = await getDocKeyInfo("doc-1");
    const blockItems = result.items.filter((item) => item.blockId === "p-1");
    expect(blockItems).toHaveLength(1);
    expect(blockItems[0]?.text).toBe("123456789");
    expect(blockItems[0]?.type).toBe("highlight");
    expect(blockItems[0]?.types).toEqual(expect.arrayContaining(["bold", "highlight"]));
    expect(filterKeyInfoItems(result.items, ["bold"]).some((item) => item.blockId === "p-1")).toBe(true);
    expect(filterKeyInfoItems(result.items, ["highlight"]).some((item) => item.blockId === "p-1")).toBe(true);





  });

  test("merges multiple separated highlights in the same block into one item with double spaces", async () => {
    mockKernelSql(
      [
        {
          id: "p-1",
          parent_id: "doc-1",
          sort: 1,
          type: "p",
          subtype: "",
          content: "第一处 中间 第二处",
          markdown: "==第一处== 中间 ==第二处==",
          memo: "",
          tag: ""
        }
      ],
      [
        {
          id: "s-h-1",
          block_id: "p-1",
          root_id: "doc-1",
          content: "第一处",
          markdown: "==第一处==",
          type: "mark",
          block_sort: 1,
          start_offset: 0
        },
        {
          id: "s-h-2",
          block_id: "p-1",
          root_id: "doc-1",
          content: "第二处",
          markdown: "==第二处==",
          type: "mark",
          block_sort: 1,
          start_offset: 8
        }
      ]
    );

    const result = await getDocKeyInfo("doc-1");
    const highlightItems = result.items.filter((item) => item.blockId === "p-1" && item.type === "highlight");

    expect(highlightItems).toHaveLength(1);
    expect(highlightItems[0]?.text).toBe("第一处  第二处");
  });

  test("merges font-color text highlights in original dom order when spans are unavailable", async () => {
    mockKernelSql([
      {
        id: "p-1",
        parent_id: "doc-1",
        sort: 1,
        type: "p",
        subtype: "",
        content: "默认字体颜色 1 字体颜色 2 字体颜色 3 字体颜色 4 字体颜色 5",
        markdown:
          '默认字体颜色 1，<span data-type="text" style="color: var(--b3-font-color1);">字体颜色 2</span>，<span data-type="text" style="color: var(--b3-font-color2);">字体颜色 3</span>，<span data-type="text" style="color: var(--b3-font-color3);">字体颜色 4</span>，<span data-type="text" style="color: var(--b3-font-color4);">字体颜色 5</span>',
        memo: "",
        tag: ""
      }
    ]);

    const root = document.createElement("div");
    root.innerHTML = `
      <div data-node-id="p-1">
        <div contenteditable="true">
          默认字体颜色 1，
          <span data-type="text" style="color: var(--b3-font-color1);">字体颜色 2</span>，
          <span data-type="text" style="color: var(--b3-font-color2);">字体颜色 3</span>，
          <span data-type="text" style="color: var(--b3-font-color3);">字体颜色 4</span>，
          <span data-type="text" style="color: var(--b3-font-color4);">字体颜色 5</span>
        </div>
      </div>
    `;

    const result = await getDocKeyInfo("doc-1", { wysiwyg: { element: root } } as any);
    const highlightItems = result.items.filter((item) => item.blockId === "p-1" && item.type === "highlight");

    expect(highlightItems).toHaveLength(1);
    expect(highlightItems[0]?.text).toBe("字体颜色 2  字体颜色 3  字体颜色 4  字体颜色 5");
  });

  test("includes whole paragraph when block root has font or background color styling", async () => {
    mockKernelSql([
      {
        id: "p-1",
        parent_id: "doc-1",
        sort: 1,
        type: "p",
        subtype: "",
        content:
          "一系列的「对话录」就是柏拉图一生思考的结晶。这种方法不限于对人思维敏锐性的训练，而是一种需要想象力的技术性工作。",
        markdown:
          '一系列的「对话录」就是柏拉图一生思考的结晶。这种方法不限于对人思维敏锐性的训练，而是一种需要想象力的技术性工作。\n{: style="color: var(--b3-font-color8);" id="p-1"}',
        memo: "",
        tag: ""
      },
      {
        id: "p-2",
        parent_id: "doc-1",
        sort: 2,
        type: "p",
        subtype: "",
        content: "另一整段背景高亮文本。",
        markdown:
          '另一整段背景高亮文本。\n{: style="background-color: var(--b3-font-background8);" id="p-2"}',
        memo: "",
        tag: ""
      }
    ]);

    const root = document.createElement("div");
    root.innerHTML = `
      <div data-node-id="p-1" data-type="NodeParagraph" class="p" style="color: var(--b3-font-color8);">
        <div contenteditable="true">一系列的「对话录」就是柏拉图一生思考的结晶。这种方法不限于对人思维敏锐性的训练，而是一种需要想象力的技术性工作。</div>
      </div>
      <div data-node-id="p-2" data-type="NodeParagraph" class="p" style="background-color: var(--b3-font-background8);">
        <div contenteditable="true">另一整段背景高亮文本。</div>
      </div>
    `;

    const result = await getDocKeyInfo("doc-1", { wysiwyg: { element: root } } as any);

    expect(
      result.items.some(
        (item) =>
          item.blockId === "p-1" &&
          item.type === "highlight" &&
          item.text ===
          "一系列的「对话录」就是柏拉图一生思考的结晶。这种方法不限于对人思维敏锐性的训练，而是一种需要想象力的技术性工作。"
      )
    ).toBe(true);
    expect(
      result.items.some(
        (item) => item.blockId === "p-2" && item.type === "highlight" && item.text === "另一整段背景高亮文本。"
      )
    ).toBe(true);
  });

  test("merges separated same-type key info in one block with double spaces across markers", async () => {
    mockKernelSql([
      {
        id: "b-1",
        parent_id: "doc-1",
        sort: 1,
        type: "p",
        subtype: "",
        content: "bold",
        markdown: "**加粗一** 中间 **加粗二**",
        memo: "",
        tag: ""
      },
      {
        id: "i-1",
        parent_id: "doc-1",
        sort: 2,
        type: "p",
        subtype: "",
        content: "italic",
        markdown: "*斜体一* 中间 *斜体二*",
        memo: "",
        tag: ""
      },
      {
        id: "u-1",
        parent_id: "doc-1",
        sort: 3,
        type: "p",
        subtype: "",
        content: "underline",
        markdown: "<u>下划一</u> 中间 <u>下划二</u>",
        memo: "",
        tag: ""
      },
      {
        id: "h-1",
        parent_id: "doc-1",
        sort: 4,
        type: "p",
        subtype: "",
        content: "highlight",
        markdown: "==高亮一== 中间 ==高亮二==",
        memo: "",
        tag: ""
      },
      {
        id: "r-1",
        parent_id: "doc-1",
        sort: 5,
        type: "p",
        subtype: "",
        content: "remark",
        markdown: "%%备注一%% 中间 %%备注二%%",
        memo: "",
        tag: ""
      },
      {
        id: "t-1",
        parent_id: "doc-1",
        sort: 6,
        type: "p",
        subtype: "",
        content: "tag",
        markdown: "#标签一 #标签二",
        memo: "",
        tag: ""
      },
      {
        id: "l-1",
        parent_id: "doc-1",
        sort: 7,
        type: "p",
        subtype: "",
        content: "link",
        markdown: "[链接一](https://example.com/1) 中间 [链接二](https://example.com/2)",
        memo: "",
        tag: ""
      },
      {
        id: "f-1",
        parent_id: "doc-1",
        sort: 8,
        type: "p",
        subtype: "",
        content: "ref",
        markdown: '((20260202121212-bcdefg2 "引用一")) 中间 ((20260303131313-cdefgh3 "引用二"))',
        memo: "",
        tag: ""
      }
    ]);

    const result = await getDocKeyInfo("doc-1");
    const expectMergedText = (blockId: string, type: string, text: string) => {
      const items = result.items.filter((item) => item.blockId === blockId && item.type === type);
      expect(items).toHaveLength(1);
      expect(items[0]?.text).toBe(text);
    };

    expectMergedText("b-1", "bold", "加粗一  加粗二");
    expectMergedText("i-1", "italic", "斜体一  斜体二");
    expectMergedText("u-1", "underline", "下划一  下划二");
    expectMergedText("h-1", "highlight", "高亮一  高亮二");
    expectMergedText("r-1", "remark", "备注一  备注二");
    expectMergedText("t-1", "tag", "标签一  标签二");
    expectMergedText("l-1", "link", "[链接一](https://example.com/1)  [链接二](https://example.com/2)");
    expectMergedText("f-1", "ref", '((20260202121212-bcdefg2 "引用一"))  ((20260303131313-cdefgh3 "引用二"))');
  });

  test("merges separated bold fragments in block 20250805233956-e6tnxzw with double spaces", async () => {
    mockKernelSql([
      {
        id: "20250805233956-e6tnxzw",
        parent_id: "doc-1",
        sort: 1,
        type: "p",
        subtype: "",
        content: "正文",
        markdown:
          '「实用测试」听上去**并不复杂**，对许多人也具有相当的吸引力。不过，「实用测试」也受到了很多哲学层面的非议。我们对此不详加讨论。简单地说，威廉・詹姆斯认为思想产生的结果的实际效用，决定了思想的==意义和正确与否。==一个问题即使无法被现实地加以解决，但它若可以影响人类的行为，**那它就是一个「真」问题**。由此可见，威廉强调的是结果而不是原因。在《宗教经验之种种》中，他确定无疑地**说，宗教**信仰与其他大脑状态无异，同样是受神经系统节制的。而且「它的重要性不应用它的==原因来评==价，而应用它的结果来评价」。所以，宗教即使不是绝对的「真理」，对每一个个体和人类整体来说，它仍然是有**价值的**。「真理」并非绝对领域，而是一个功能性的概念。思想作为工具才能体现价值，人们也只能用「工具主义」<span data-type="text" style="color: var(--b3-font-color8);">来评论它</span>{: style="color: var(--b3-font-color8);"}们。总而言之，「对人类有用的思想才称得上『真理』」。威廉・詹姆斯笔下的道德理想纯粹而至高无上；「有用」绝不是指经济利益；将作者的「实用主义」庸俗化地理解为「有用即有价值」显然是以偏概全的。',
        memo: "",
        tag: ""
      }
    ]);

    const result = await getDocKeyInfo("doc-1");
    const boldItems = result.items.filter(
      (item) => item.blockId === "20250805233956-e6tnxzw" && item.type === "bold"
    );

    expect(boldItems).toHaveLength(1);
    expect(boldItems[0]?.text).toBe("并不复杂  那它就是一个「真」问题  说，宗教  价值的");
  });

  test("keeps richer inline-memo remark and suppresses nearby weak inline duplicate in same block", async () => {
    mockKernelSql(
      [
        {
          id: "p-1",
          parent_id: "doc-1",
          sort: 1,
          type: "p",
          subtype: "",
          content: "正文内容正文内容",
          markdown: "正文内容正文内容",
          memo: "",
          tag: ""
        }
      ],
      [
        {
          id: "s-memo-weak",
          block_id: "p-1",
          root_id: "doc-1",
          content: "正文内容正文内容",
          markdown: "正文内容正文内容",
          type: "inline-memo",
          block_sort: 1
        },
        {
          id: "s-memo-strong",
          block_id: "p-1",
          root_id: "doc-1",
          content: "内容正文",
          markdown: "内容正文",
          type: "inline-memo",
          ial: `inline-memo="XXXXX"`,
          block_sort: 1
        }
      ]
    );

    const result = await getDocKeyInfo("doc-1");
    const remarks = result.items.filter((item) => item.blockId === "p-1" && item.type === "remark");

    expect(remarks).toHaveLength(1);
    expect(remarks[0]?.text).toBe("内容正文（XXXXX）");
  });

  test("suppresses block memo duplicate when same block already has rich inline-memo remark", async () => {
    mockKernelSql(
      [
        {
          id: "p-1",
          parent_id: "doc-1",
          sort: 1,
          type: "p",
          subtype: "",
          content: "文档内容",
          markdown: "-文档<sup>（是是是）</sup>更新版本号",
          memo: "文档是是是",
          tag: ""
        }
      ],
      [
        {
          id: "s-memo-strong",
          block_id: "p-1",
          root_id: "doc-1",
          content: "文档",
          markdown: "文档",
          type: "inline-memo",
          ial: `inline-memo="是是是"`,
          block_sort: 1
        }
      ]
    );

    const result = await getDocKeyInfo("doc-1");
    const remarks = result.items.filter((item) => item.blockId === "p-1" && item.type === "remark");

    expect(remarks).toHaveLength(1);
    expect(remarks[0]?.text).toBe("文档（是是是）");
  });

  test("extracts underline key info from span rows", async () => {
    mockKernelSql(
      [
        {
          id: "p-1",
          parent_id: "doc-1",
          sort: 1,
          type: "p",
          subtype: "",
          content: "正文",
          markdown: "正文",
          memo: "",
          tag: ""
        }
      ],
      [
        {
          id: "s-underline",
          block_id: "p-1",
          root_id: "doc-1",
          content: "下划重点",
          markdown: "<u>下划重点</u>",
          type: "u",
          block_sort: 1
        }
      ]
    );

    const result = await getDocKeyInfo("doc-1");

    expect(
      result.items.some(
        (item) => item.blockId === "p-1" && item.type === "underline" && item.text === "下划重点"
      )
    ).toBe(true);
  });

  test("deduplicates bold, highlight, and tag inside blockquote containers in getDocKeyInfo", async () => {
    mockKernelSql(
      [
        {
          id: "doc-1",
          parent_id: "",
          sort: 0,
          type: "d",
          subtype: "",
          content: "文档标题",
          markdown: "",
          memo: "",
          tag: "引用标签"
        },
        {
          id: "b-1",
          parent_id: "doc-1",
          sort: 1,
          type: "b",
          subtype: "",
          content: "引用加粗 引用高亮 #引用标签#",
          markdown: "> **引用加粗** ==引用高亮== #引用标签#",
          memo: "",
          tag: "引用标签"
        },
        {
          id: "p-1",
          parent_id: "b-1",
          sort: 2,
          type: "p",
          subtype: "",
          content: "引用加粗 引用高亮 #引用标签#",
          markdown: "**引用加粗** ==引用高亮== #引用标签#",
          memo: "",
          tag: ""
        }
      ],
      [
        {
          id: "s-bold",
          block_id: "p-1",
          root_id: "doc-1",
          content: "引用加粗",
          markdown: "**引用加粗**",
          type: "textmark strong",
          block_sort: 2
        }
      ]
    );

    const domRoot = document.createElement("div");
    const blockquoteEl = document.createElement("div");
    blockquoteEl.dataset.nodeId = "b-1";
    const paraEl = document.createElement("div");
    paraEl.dataset.nodeId = "p-1";
    const strongEl = document.createElement("span");
    strongEl.setAttribute("data-type", "strong");
    strongEl.textContent = "引用加粗";
    paraEl.appendChild(strongEl);
    blockquoteEl.appendChild(paraEl);
    domRoot.appendChild(blockquoteEl);

    const result = await getDocKeyInfo("doc-1", {
      wysiwyg: { element: domRoot }
    });

    const boldItems = result.items.filter((item) => item.type === "bold");
    const highlightItems = result.items.filter((item) => item.type === "highlight");
    const tagItems = result.items.filter((item) => item.type === "tag");

    expect(boldItems).toHaveLength(1);
    expect(boldItems[0]).toEqual(
      expect.objectContaining({
        blockId: "p-1",
        text: "引用加粗"
      })
    );
    expect(highlightItems).toHaveLength(1);
    expect(highlightItems[0]?.blockId).toBe("p-1");
    expect(tagItems).toHaveLength(1);
    expect(tagItems[0]?.blockId).toBe("p-1");
    expect(getBlockKramdownsMock).toHaveBeenCalledWith(["p-1"]);
  });

  test("does not duplicate bold across nested blockquotes, list-item blockquotes, and callout bodies", async () => {
    mockKernelSql([
      {
        id: "b-outer",
        parent_id: "doc-1",
        sort: 1,
        type: "b",
        subtype: "",
        content: "嵌套引用加粗",
        markdown: "> > **嵌套引用加粗**",
        memo: "",
        tag: ""
      },
      {
        id: "b-inner",
        parent_id: "b-outer",
        sort: 2,
        type: "b",
        subtype: "",
        content: "嵌套引用加粗",
        markdown: "> **嵌套引用加粗**",
        memo: "",
        tag: ""
      },
      {
        id: "p-nested",
        parent_id: "b-inner",
        sort: 3,
        type: "p",
        subtype: "",
        content: "嵌套引用加粗",
        markdown: "**嵌套引用加粗**",
        memo: "",
        tag: ""
      },
      {
        id: "i-1",
        parent_id: "doc-1",
        sort: 4,
        type: "i",
        subtype: "",
        content: "列表引用加粗",
        markdown: "- > **列表引用加粗**",
        memo: "",
        tag: ""
      },
      {
        id: "b-in-list",
        parent_id: "i-1",
        sort: 5,
        type: "b",
        subtype: "",
        content: "列表引用加粗",
        markdown: "> **列表引用加粗**",
        memo: "",
        tag: ""
      },
      {
        id: "p-in-list",
        parent_id: "b-in-list",
        sort: 6,
        type: "p",
        subtype: "",
        content: "列表引用加粗",
        markdown: "**列表引用加粗**",
        memo: "",
        tag: ""
      },
      {
        id: "c-1",
        parent_id: "doc-1",
        sort: 7,
        type: "callout",
        subtype: "NOTE",
        content: "提示标题 提示正文加粗",
        markdown: "> [!NOTE] **提示标题**\n> **提示正文加粗**",
        memo: "",
        tag: ""
      },
      {
        id: "p-callout",
        parent_id: "c-1",
        sort: 8,
        type: "p",
        subtype: "",
        content: "提示正文加粗",
        markdown: "**提示正文加粗**",
        memo: "",
        tag: ""
      }
    ]);

    const result = await getDocKeyInfo("doc-1");
    const boldItems = result.items.filter((item) => item.type === "bold");

    expect(boldItems.map((item) => ({ blockId: item.blockId, text: item.text }))).toEqual([
      { blockId: "p-nested", text: "嵌套引用加粗" },
      { blockId: "p-in-list", text: "列表引用加粗" },
      { blockId: "c-1", text: "提示标题" },
      { blockId: "p-callout", text: "提示正文加粗" }
    ]);
  });
});
