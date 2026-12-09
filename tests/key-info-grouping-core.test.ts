import { describe, expect, test } from "vitest";
import type { KeyInfoItem } from "@/core/key-info-core";
import {
  buildGroupedKeyInfoRows,
  isKeyInfoGroupingActive,
  resolveKeyInfoCollapseKey
} from "@/core/key-info-grouping-core";

function makeTitle(
  id: string,
  level: number,
  blockId?: string
): KeyInfoItem {
  return {
    id,
    type: "title",
    headingLevel: level,
    text: id,
    raw: `${"#".repeat(level)} ${id}`,
    offset: 0,
    blockId,
    blockSort: 0,
    order: 0
  };
}

function makeItem(
  id: string,
  type: KeyInfoItem["type"] = "bold",
  blockId?: string
): KeyInfoItem {
  return {
    id,
    type,
    text: id,
    raw: `**${id}**`,
    offset: 0,
    blockId,
    blockSort: 0,
    order: 0
  };
}

describe("key-info-grouping-core", () => {
  test("isKeyInfoGroupingActive requires both setting enabled and title filter active", () => {
    expect(isKeyInfoGroupingActive({ enabled: false, filter: ["title", "bold"] })).toBe(false);
    expect(isKeyInfoGroupingActive({ enabled: true, filter: ["bold", "highlight"] })).toBe(false);
    expect(isKeyInfoGroupingActive({ enabled: true, filter: [] })).toBe(false);
    expect(isKeyInfoGroupingActive({ enabled: true, filter: ["title"] })).toBe(true);
    expect(isKeyInfoGroupingActive({ enabled: true, filter: ["title", "bold"] })).toBe(true);
  });

  test("resolveKeyInfoCollapseKey prefers blockId and falls back to id", () => {
    expect(resolveKeyInfoCollapseKey({ id: "h1-0", blockId: "20260101-abc" })).toBe("20260101-abc");
    expect(resolveKeyInfoCollapseKey({ id: "h1-0", blockId: "" })).toBe("h1-0");
    expect(resolveKeyInfoCollapseKey({ id: "h1-0" })).toBe("h1-0");
  });

  test("builds indented rows with capped heading indent and unindented preface items", () => {
    const items: KeyInfoItem[] = [
      makeItem("preface", "highlight", "b0"),
      makeTitle("h1", 1, "b1"),
      makeItem("c1", "bold", "b2"),
      makeTitle("h2", 2, "b3"),
      makeItem("c2", "remark", "b4"),
      makeTitle("h6", 6, "b5"),
      makeItem("c6", "bold", "b6")
    ];

    const rows = buildGroupedKeyInfoRows(items);
    expect(rows.map((r) => [r.item.id, r.indentPx, r.expandable])).toEqual([
      ["preface", 0, false],
      ["h1", 0, true],
      ["c1", 14, false],
      ["h2", 6, true],
      ["c2", 20, false],
      ["h6", 24, true],
      ["c6", 38, false]
    ]);
  });

  test("marks leaf headings as non-expandable", () => {
    const items: KeyInfoItem[] = [
      makeTitle("h1-empty", 1, "b1"),
      makeTitle("h1-with-child", 1, "b2"),
      makeTitle("h2-leaf", 2, "b3"),
      makeTitle("h1-next", 1, "b4")
    ];

    const rows = buildGroupedKeyInfoRows(items);
    expect(rows.map((r) => [r.item.id, r.expandable])).toEqual([
      ["h1-empty", false],
      ["h1-with-child", true],
      ["h2-leaf", false],
      ["h1-next", false]
    ]);
  });

  test("collapses entire heading subtree down to next same-or-higher heading", () => {
    const items: KeyInfoItem[] = [
      makeTitle("h1-a", 1, "b1"),
      makeItem("a-bold", "bold", "b2"),
      makeTitle("h2-a", 2, "b3"),
      makeItem("a2-bold", "bold", "b4"),
      makeTitle("h3-a", 3, "b5"),
      makeItem("a3-bold", "bold", "b6"),
      makeTitle("h1-b", 1, "b7"),
      makeItem("b-bold", "bold", "b8")
    ];

    // Collapse h1-a (b1) -> hides 5 subtree items until h1-b
    const collapsedH1 = buildGroupedKeyInfoRows(items, new Set(["b1"]));
    expect(collapsedH1.map((r) => [r.item.id, r.collapsed, r.hiddenCount])).toEqual([
      ["h1-a", true, 5],
      ["h1-b", false, 0],
      ["b-bold", false, 0]
    ]);

    // Collapse h2-a (b3) -> hides h2-a's subtree (a2-bold, h3-a, a3-bold) until h1-b
    const collapsedH2 = buildGroupedKeyInfoRows(items, new Set(["b3"]));
    expect(collapsedH2.map((r) => [r.item.id, r.collapsed, r.hiddenCount])).toEqual([
      ["h1-a", false, 0],
      ["a-bold", false, 0],
      ["h2-a", true, 3],
      ["h1-b", false, 0],
      ["b-bold", false, 0]
    ]);
  });

  test("ignores collapsed keys for leaf headings without children", () => {
    const items: KeyInfoItem[] = [
      makeTitle("h1-leaf", 1, "b1"),
      makeTitle("h1-next", 1, "b2")
    ];

    const rows = buildGroupedKeyInfoRows(items, new Set(["b1"]));
    expect(rows.map((r) => [r.item.id, r.collapsed, r.hiddenCount])).toEqual([
      ["h1-leaf", false, 0],
      ["h1-next", false, 0]
    ]);
  });
});
