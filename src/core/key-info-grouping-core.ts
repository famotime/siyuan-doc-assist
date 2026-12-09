import type { KeyInfoFilter, KeyInfoItem } from "./key-info-core";

export const KEY_INFO_HEADING_INDENT_STEP_PX = 6;
export const KEY_INFO_HEADING_INDENT_MAX_PX = 24;
export const KEY_INFO_CHILD_INDENT_OFFSET_PX = 14;

export type GroupedKeyInfoRow = {
  item: KeyInfoItem;
  indentPx: number;
  isTitle: boolean;
  collapseKey: string;
  expandable: boolean;
  collapsed: boolean;
  hiddenCount: number;
};

export function resolveKeyInfoCollapseKey(item: Pick<KeyInfoItem, "id" | "blockId">): string {
  const blockId = (item.blockId || "").trim();
  return blockId || item.id;
}

export function resolveKeyInfoHeadingLevel(
  item: Pick<KeyInfoItem, "type" | "headingLevel" | "raw">
): number {
  if (item.type !== "title") {
    return 0;
  }
  if (typeof item.headingLevel === "number" && item.headingLevel >= 1 && item.headingLevel <= 6) {
    return Math.round(item.headingLevel);
  }
  const match = (item.raw || "").match(/^#{1,6}\s+/);
  if (match) {
    const level = match[0].trim().length;
    if (level >= 1 && level <= 6) {
      return level;
    }
  }
  return 1;
}

export function isKeyInfoGroupingActive(options: {
  enabled: boolean;
  filter: KeyInfoFilter;
}): boolean {
  return Boolean(options.enabled) && options.filter.includes("title");
}

function computeHeadingIndentPx(level: number): number {
  const depth = Math.max(level - 1, 0);
  return Math.min(depth * KEY_INFO_HEADING_INDENT_STEP_PX, KEY_INFO_HEADING_INDENT_MAX_PX);
}

function findHeadingSubtreeEnd(items: KeyInfoItem[], startIndex: number, level: number): number {
  for (let i = startIndex + 1; i < items.length; i += 1) {
    const candidate = items[i];
    if (candidate?.type === "title" && resolveKeyInfoHeadingLevel(candidate) <= level) {
      return i;
    }
  }
  return items.length;
}

export function buildGroupedKeyInfoRows(
  items: KeyInfoItem[],
  collapsedKeys: ReadonlySet<string> = new Set<string>()
): GroupedKeyInfoRow[] {
  if (!items || items.length === 0) {
    return [];
  }

  const rows: GroupedKeyInfoRow[] = [];
  let currentHeadingIndentPx: number | null = null;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item) {
      continue;
    }

    if (item.type === "title") {
      const level = resolveKeyInfoHeadingLevel(item);
      const subtreeEnd = findHeadingSubtreeEnd(items, i, level);
      const subtreeCount = subtreeEnd - i - 1;
      const expandable = subtreeCount > 0;
      const collapseKey = resolveKeyInfoCollapseKey(item);
      const collapsed = expandable && collapsedKeys.has(collapseKey);
      const indentPx = computeHeadingIndentPx(level);

      rows.push({
        item,
        indentPx,
        isTitle: true,
        collapseKey,
        expandable,
        collapsed,
        hiddenCount: collapsed ? subtreeCount : 0
      });

      currentHeadingIndentPx = indentPx;
      if (collapsed) {
        i = subtreeEnd - 1;
      }
      continue;
    }

    rows.push({
      item,
      indentPx:
        currentHeadingIndentPx === null ?
          0 :
          currentHeadingIndentPx + KEY_INFO_CHILD_INDENT_OFFSET_PX,
      isTitle: false,
      collapseKey: "",
      expandable: false,
      collapsed: false,
      hiddenCount: 0
    });
  }

  return rows;
}
