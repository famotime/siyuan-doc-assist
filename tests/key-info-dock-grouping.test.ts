/** @vitest-environment jsdom */

import { describe, expect, test, vi } from "vitest";
import type { KeyInfoItem } from "@/core/key-info-core";
import { createKeyInfoDock } from "@/ui/key-info-dock";

function buildSampleItems(): KeyInfoItem[] {
  return [
    {
      id: "pre-1",
      type: "highlight",
      text: "导语高亮",
      raw: "==导语高亮==",
      offset: 0,
      blockId: "b-pre",
      blockSort: 0,
      order: 0
    },
    {
      id: "h1-0",
      type: "title",
      headingLevel: 1,
      text: "第一章",
      raw: "# 第一章",
      offset: 0,
      blockId: "b-h1",
      blockSort: 1,
      order: 1
    },
    {
      id: "bold-1",
      type: "bold",
      text: "一章要点",
      raw: "**一章要点**",
      offset: 0,
      blockId: "b-bold-1",
      blockSort: 2,
      order: 2
    },
    {
      id: "h2-0",
      type: "title",
      headingLevel: 2,
      text: "1.1 小节",
      raw: "## 1.1 小节",
      offset: 0,
      blockId: "b-h2",
      blockSort: 3,
      order: 3
    },
    {
      id: "remark-1",
      type: "remark",
      text: "小节备注",
      raw: "%%小节备注%%",
      offset: 0,
      blockId: "b-remark-1",
      blockSort: 4,
      order: 4
    },
    {
      id: "h1-leaf",
      type: "title",
      headingLevel: 1,
      text: "空章节",
      raw: "# 空章节",
      offset: 0,
      blockId: "b-h1-leaf",
      blockSort: 5,
      order: 5
    }
  ];
}

describe("key-info dock heading grouping", () => {
  test("stays flat when groupByHeadingEnabled is false", () => {
    const host = document.createElement("div");
    const dock = createKeyInfoDock(host, {});

    dock.setState({
      loading: false,
      filter: ["title", "bold", "highlight", "remark"],
      items: buildSampleItems(),
      scrollContextKey: "doc-1"
    });

    const rows = Array.from(host.querySelectorAll<HTMLDivElement>(".doc-assistant-keyinfo__row"));
    expect(rows).toHaveLength(6);
    expect(rows.some((row) => row.classList.contains("is-grouped"))).toBe(false);
    expect(host.querySelectorAll(".doc-assistant-keyinfo__collapse-btn")).toHaveLength(0);

    dock.destroy();
  });

  test("indents grouped rows, collapses subtree on arrow click without navigating, and preserves count/visible items", () => {
    const host = document.createElement("div");
    const onItemClick = vi.fn();
    const dock = createKeyInfoDock(
      host,
      { onItemClick },
      { groupByHeadingEnabled: true }
    );

    dock.setState({
      loading: false,
      filter: ["title", "bold", "highlight", "remark"],
      items: buildSampleItems(),
      scrollContextKey: "doc-1"
    });

    let rows = Array.from(host.querySelectorAll<HTMLDivElement>(".doc-assistant-keyinfo__row"));
    expect(rows.map((r) => [r.dataset.keyinfoId, r.style.getPropertyValue("--keyinfo-indent")])).toEqual([
      ["pre-1", "0px"],
      ["h1-0", "0px"],
      ["bold-1", "14px"],
      ["h2-0", "6px"],
      ["remark-1", "20px"],
      ["h1-leaf", "0px"]
    ]);

    // Leaf heading renders spacer instead of collapse button for badge alignment
    expect(rows[5]?.querySelector(".doc-assistant-keyinfo__collapse-btn")).toBeNull();
    expect(rows[5]?.querySelector(".doc-assistant-keyinfo__collapse-spacer")).not.toBeNull();

    // Clicking title text still triggers navigation without collapsing
    const h1Text = rows[1]?.querySelector(".doc-assistant-keyinfo__text") as HTMLElement;
    h1Text.click();
    expect(onItemClick).toHaveBeenCalledTimes(1);
    expect(onItemClick.mock.calls[0]?.[0]?.id).toBe("h1-0");
    expect(host.querySelectorAll(".doc-assistant-keyinfo__row")).toHaveLength(6);

    // Clicking collapse button collapses H1 subtree (3 items: bold-1, h2-0, remark-1) without navigating
    const h1Toggle = rows[1]?.querySelector(".doc-assistant-keyinfo__collapse-btn") as HTMLButtonElement;
    expect(h1Toggle).not.toBeNull();
    expect(h1Toggle.getAttribute("aria-expanded")).toBe("true");
    h1Toggle.click();

    expect(onItemClick).toHaveBeenCalledTimes(1);
    rows = Array.from(host.querySelectorAll<HTMLDivElement>(".doc-assistant-keyinfo__row"));
    expect(rows.map((r) => r.dataset.keyinfoId)).toEqual(["pre-1", "h1-0", "h1-leaf"]);
    expect(rows[1]?.classList.contains("is-collapsed")).toBe(true);
    expect(h1Toggle.getAttribute("aria-expanded")).toBe("false");
    expect(rows[1]?.querySelector(".doc-assistant-keyinfo__collapse-count")?.textContent).toBe("+3");

    // Export / Canvas getVisibleItems and header meta still report full filtered items
    expect(dock.getVisibleItems()).toHaveLength(6);
    expect(host.querySelector(".doc-assistant-keyinfo__meta")?.textContent).toBe(
      "关键内容 6 · 当前筛选 6"
    );

    // Refreshing the same document with changed order suffixes preserves collapse via blockId
    dock.setState({
      items: buildSampleItems().map((item, idx) => ({
        ...item,
        id: item.type === "title" ? `${item.blockId}-heading-${idx + 10}` : item.id
      })),
      scrollContextKey: "doc-1"
    });
    rows = Array.from(host.querySelectorAll<HTMLDivElement>(".doc-assistant-keyinfo__row"));
    expect(rows.map((r) => r.dataset.blockId)).toEqual(["b-pre", "b-h1", "b-h1-leaf"]);

    // Expanding back restores all items
    const refreshedToggle = rows[1]?.querySelector(".doc-assistant-keyinfo__collapse-btn") as HTMLButtonElement;
    refreshedToggle.click();
    expect(host.querySelectorAll(".doc-assistant-keyinfo__row")).toHaveLength(6);

    dock.destroy();
  });

  test("falls back to flat display when title filter is unchecked and resets collapse on document switch", () => {
    const host = document.createElement("div");
    const dock = createKeyInfoDock(
      host,
      {},
      { groupByHeadingEnabled: true }
    );

    dock.setState({
      loading: false,
      filter: ["title", "bold", "highlight", "remark"],
      items: buildSampleItems(),
      scrollContextKey: "doc-1"
    });

    const h1Toggle = host.querySelector(
      '.doc-assistant-keyinfo__row[data-keyinfo-id="h1-0"] .doc-assistant-keyinfo__collapse-btn'
    ) as HTMLButtonElement;
    h1Toggle.click();
    expect(host.querySelectorAll(".doc-assistant-keyinfo__row")).toHaveLength(3);

    // Uncheck "title" filter -> flat list without titles or grouping
    const titleFilterBtn = host.querySelector(
      '.doc-assistant-keyinfo__filter[data-type="title"]'
    ) as HTMLButtonElement;
    titleFilterBtn.click();

    const flatRows = Array.from(host.querySelectorAll<HTMLDivElement>(".doc-assistant-keyinfo__row"));
    expect(flatRows.map((r) => r.dataset.keyinfoId)).toEqual(["pre-1", "bold-1", "remark-1"]);
    expect(flatRows.some((r) => r.classList.contains("is-grouped"))).toBe(false);
    expect(flatRows[1]?.style.getPropertyValue("--keyinfo-indent")).toBe("");

    // Re-check "title" filter -> grouped again
    titleFilterBtn.click();
    expect(host.querySelectorAll(".doc-assistant-keyinfo__row")).toHaveLength(3);

    // Switching document resets collapse state
    dock.setState({
      items: buildSampleItems(),
      scrollContextKey: "doc-2"
    });
    expect(host.querySelectorAll(".doc-assistant-keyinfo__row")).toHaveLength(6);

    dock.destroy();
  });

  test("toggling groupByHeadingEnabled dynamically switches between grouped and flat rendering", () => {
    const host = document.createElement("div");
    const dock = createKeyInfoDock(host, {});

    dock.setState({
      loading: false,
      filter: ["title", "bold", "highlight", "remark"],
      items: buildSampleItems(),
      scrollContextKey: "doc-1"
    });
    expect(host.querySelectorAll(".doc-assistant-keyinfo__row.is-grouped")).toHaveLength(0);

    dock.setState({ groupByHeadingEnabled: true });
    expect(host.querySelectorAll(".doc-assistant-keyinfo__row.is-grouped")).toHaveLength(6);

    dock.setState({ groupByHeadingEnabled: false });
    expect(host.querySelectorAll(".doc-assistant-keyinfo__row.is-grouped")).toHaveLength(0);
    expect(host.querySelectorAll(".doc-assistant-keyinfo__collapse-btn")).toHaveLength(0);

    dock.destroy();
  });
});
