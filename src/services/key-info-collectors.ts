import { extractKeyInfoFromMarkdown, KeyInfoItem } from "@/core/key-info-core";
import {
  cleanInlineText,
  normalizeListDecoratedText,
  splitTags,
  SqlKeyInfoRow
} from "@/services/key-info-model";


type ResolveListLine = (blockId?: string) => { listItem: boolean; listPrefix?: string };

const PURE_CONTAINER_BLOCK_TYPES = new Set([
  "b",
  "s",
  "i",
  "tabs",
  "mindmap",
  "mindmap_item"
]);

export function collectParentBlockIdsWithChildren(
  rows: Array<Pick<SqlKeyInfoRow, "parent_id">>
): Set<string> {
  const parentIds = new Set<string>();
  rows.forEach((row) => {
    const parentId = (row.parent_id || "").trim();
    if (parentId) {
      parentIds.add(parentId);
    }
  });
  return parentIds;
}

export function shouldSkipContainerKramdown(
  row: Pick<SqlKeyInfoRow, "id" | "type">,
  options: {
    rootId: string;
    hasChildBlocks: boolean;
    parentIdsWithChildren: Set<string>;
  }
): boolean {
  const rowType = (row.type || "").toLowerCase();
  if (rowType === "l") {
    return true;
  }
  if (row.id === options.rootId && rowType === "d" && options.hasChildBlocks) {
    return true;
  }
  return (
    PURE_CONTAINER_BLOCK_TYPES.has(rowType) &&
    options.parentIdsWithChildren.has(row.id)
  );
}

function extractCalloutTitleMarkdown(markdown: string): string {
  const firstLine = (markdown || "").split(/\r?\n/, 1)[0] || "";
  const match = firstLine.match(/^\s*>\s*\[![^\]]+\][+-]?\s*(.*)$/);
  return match ? (match[1] || "").trim() : "";
}

function hasWholeBlockHighlightStyle(markdown: string): boolean {
  const normalized = (markdown || "").toLowerCase();
  return /(?:^|\n)\{:[^}\n]*style\s*=\s*["'][^"']*(?:background-color|background:|--b3-font-background|color:|--b3-font-color)[^"']*["'][^}\n]*\}\s*$/.test(
    normalized
  );
}

export function collectHeadingItems(
  rows: SqlKeyInfoRow[],
  blockSortMap: Map<string, number>,
  resolveListLine: ResolveListLine,
  startOrder = 0
): {
  items: KeyInfoItem[];
  headingBlockIds: Set<string>;
  nextOrder: number;
} {
  const items: KeyInfoItem[] = [];
  const headingBlockIds = new Set<string>();
  let order = startOrder;

  rows.forEach((row) => {
    if (row.type === "h") {
      headingBlockIds.add(row.id);
      const levelMatch = (row.subtype || "").match(/h([1-6])/i);
      const level = levelMatch ? Number(levelMatch[1]) : 1;
      const text = cleanInlineText(row.content || "");
      if (!text) {
        return;
      }
      const listLine = resolveListLine(row.id);
      items.push({
        id: `${row.id}-heading-${order}`,
        type: "title",
        headingLevel: level,
        text: listLine.listPrefix ? normalizeListDecoratedText(text) : text,
        raw: `${"#".repeat(level)} ${text}`,
        offset: 0,
        blockId: row.id,
        blockSort: blockSortMap.get(row.id) ?? 0,
        order,
        listItem: listLine.listItem,
        listPrefix: listLine.listPrefix
      });
      order += 1;
    }
  });

  return {
    items,
    headingBlockIds,
    nextOrder: order
  };
}

export function collectMarkdownAndMetaItems(
  rows: SqlKeyInfoRow[],
  options: {
    rootId: string;
    hasChildBlocks: boolean;
    kramdownMap: Map<string, string>;
    blockSortMap: Map<string, number>;
    isListItemWithMappedChild: (blockId?: string) => boolean;
    getMappedListLineChildId: (blockId?: string) => string | undefined;
    resolveListLine: ResolveListLine;
    startOrder?: number;
  }
): {
  items: KeyInfoItem[];
  markdownInlineItems: KeyInfoItem[];
  nextOrder: number;
} {
  const items: KeyInfoItem[] = [];
  const markdownInlineItems: KeyInfoItem[] = [];
  const {
    rootId,
    hasChildBlocks,
    kramdownMap,
    blockSortMap,
    isListItemWithMappedChild,
    getMappedListLineChildId,
    resolveListLine
  } = options;
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const parentIdsWithChildren = collectParentBlockIdsWithChildren(rows);
  const inlineTagTextsByRowId = new Map<string, Set<string>>();

  const getInlineTagTexts = (rowId: string, markdown: string): Set<string> => {
    const cached = inlineTagTextsByRowId.get(rowId);
    if (cached) {
      return cached;
    }
    const texts = new Set(
      extractKeyInfoFromMarkdown(markdown)
        .filter((item) => item.type === "tag")
        .map((item) => item.text)
    );
    inlineTagTextsByRowId.set(rowId, texts);
    return texts;
  };

  const getScopedMetaTags = (row: SqlKeyInfoRow): string[] => {
    const metaTags = splitTags(row.tag || "");
    if (!metaTags.length) {
      return [];
    }
    const rowType = (row.type || "").toLowerCase();
    if (rowType === "l") {
      return [];
    }
    if (row.id === rootId && hasChildBlocks) {
      return [];
    }
    const mappedChildId = getMappedListLineChildId(row.id);
    if (mappedChildId) {
      const mappedChildRow = rowById.get(mappedChildId);
      const mappedChildMarkdown =
        kramdownMap.get(mappedChildId) || mappedChildRow?.markdown || "";
      const inlineTagTexts = getInlineTagTexts(mappedChildId, mappedChildMarkdown);
      if (!inlineTagTexts.size) {
        return [];
      }
      return metaTags.filter((tag) => inlineTagTexts.has(tag));
    }
    const hasChildren = parentIdsWithChildren.has(row.id);
    if (PURE_CONTAINER_BLOCK_TYPES.has(rowType) && hasChildren) {
      return [];
    }
    if (rowType === "callout" && hasChildren) {
      const titleMarkdown = extractCalloutTitleMarkdown(
        kramdownMap.get(row.id) || row.markdown || ""
      );
      if (!titleMarkdown) {
        return [];
      }
      const inlineTagTexts = getInlineTagTexts(row.id, titleMarkdown);
      if (!inlineTagTexts.size) {
        return [];
      }
      return metaTags.filter((tag) => inlineTagTexts.has(tag));
    }
    return metaTags;
  };
  let order = options.startOrder ?? 0;

  rows.forEach((row, index) => {
    const rowType = (row.type || "").toLowerCase();
    const blockSort = blockSortMap.get(row.id) ?? index;
    const hasOwnChildren = parentIdsWithChildren.has(row.id);
    const isRootDocRow = row.id === rootId && rowType === "d";
    const isListContainerRow = rowType === "l";
    const isPureContainerWithChildren =
      PURE_CONTAINER_BLOCK_TYPES.has(rowType) && hasOwnChildren;
    const isCalloutWithChildren = rowType === "callout" && hasOwnChildren;
    const shouldSkipFullMarkdown =
      (isRootDocRow && hasChildBlocks) ||
      isListContainerRow ||
      isListItemWithMappedChild(row.id) ||
      isPureContainerWithChildren;
    const rawBlockMarkdown = shouldSkipFullMarkdown
      ? ""
      : (kramdownMap.get(row.id) || row.markdown || "");
    const markdown = isCalloutWithChildren
      ? extractCalloutTitleMarkdown(rawBlockMarkdown)
      : rawBlockMarkdown;
    const extracted = markdown
      ? extractKeyInfoFromMarkdown(markdown)
      : [];
    if (
      !shouldSkipFullMarkdown &&
      !isCalloutWithChildren &&
      hasWholeBlockHighlightStyle(rawBlockMarkdown)
    ) {
      const listLine = resolveListLine(row.id);
      const blockText = cleanInlineText(row.content || "");
      if (blockText) {
        markdownInlineItems.push({
          id: `${row.id}-block-highlight-${order}`,
          type: "highlight",
          text: listLine.listPrefix ? normalizeListDecoratedText(blockText) : blockText,
          raw: `==${blockText}==`,
          offset: -1,
          blockId: row.id,
          blockSort,
          order,
          listItem: listLine.listItem,
          listPrefix: listLine.listPrefix
        });
        order += 1;
      }
    }
    for (const item of extracted) {
      const listLine = resolveListLine(row.id);
      const normalizedText = listLine.listPrefix && item.type !== "tag" ?
          normalizeListDecoratedText(item.text) :
        item.text;
      if (item.type === "title") {
        if (row.type === "h") {
          continue;
        }
        items.push({
          id: `${row.id}-${order}`,
          type: item.type,
          text: normalizedText,
          raw: item.raw,
          offset: item.offset,
          blockId: row.id,
          blockSort,
          order,
          listItem: listLine.listItem,
          listPrefix: listLine.listPrefix
        });
        order += 1;
        continue;
      }
      markdownInlineItems.push({
        id: `${row.id}-inline-${order}`,
        type: item.type,
        text: normalizedText,
        raw: item.raw,
        offset: item.offset,
        blockId: row.id,
        blockSort,
        order,
        listItem: listLine.listItem,
        listPrefix: listLine.listPrefix
      });
      order += 1;
    }

    const memoText = (row.memo || "").trim();
    if (memoText) {
      const listLine = resolveListLine(row.id);
      items.push({
        id: `${row.id}-memo-${order}`,
        type: "remark",
        text: listLine.listPrefix ? normalizeListDecoratedText(memoText) : memoText,
        raw: `%%${memoText}%%`,
        offset: 1_000_000,
        blockId: row.id,
        blockSort,
        order,
        listItem: listLine.listItem,
        listPrefix: listLine.listPrefix
      });
      order += 1;
    }

    const tags = getScopedMetaTags(row);
    tags.forEach((tag) => {
      const anchorBlockId = getMappedListLineChildId(row.id) || row.id;
      const listLine = resolveListLine(anchorBlockId);
      items.push({
        id: `${anchorBlockId}-tag-${order}`,
        type: "tag",
        text: tag,
        raw: `#${tag}`,
        offset: order,
        blockId: anchorBlockId,
        blockSort: blockSortMap.get(anchorBlockId) ?? blockSort,
        order,
        listItem: listLine.listItem,
        listPrefix: listLine.listPrefix
      });
      order += 1;
    });
  });

  return {
    items,
    markdownInlineItems,
    nextOrder: order
  };
}
