import { showMessage } from "siyuan";
import {
  appendBlock,
  getBlockKramdowns,
  getChildBlocksByParentId,
  renameDocByID,
  updateBlockMarkdown
} from "@/services/kernel";
import { escapeSqlLiteral, sqlPaged } from "@/services/kernel-shared";
import {
  filterDocRefsByExistingLinks,
  getBacklinkDocs,
  getChildDocs,
  toBacklinkMarkdown,
  toChildDocMarkdown
} from "@/services/link-resolver";
import { getSelectedBlockIds, resolveCurrentBlockId } from "@/plugin/action-runner-context";
import { PartialActionHandlerMap } from "@/plugin/action-runner-dispatcher";
import { ProtyleLike } from "@/plugin/doc-context";
import {
  applyFetchedTitlesToCandidates,
  convertTextToLinkInMarkdown,
  findCandidatesInMarkdown,
  shouldFetchWebTitle,
  TextToLinkCandidate
} from "@/core/text-to-link-core";
import { fetchWebTitlesForCandidates } from "@/services/text-to-link-service";
import { openTextToLinkDialog } from "@/ui/text-to-link-dialog";
import { applyMarkdownTransformToBlocks } from "@/plugin/action-runner-block-transform";

function findCurrentLineInElement(editable: HTMLElement, cursorOffset: number): string | null {
  const nodes: Array<{ text: string; offset: number }> = [];
  let offset = 0;
  const walker = document.createTreeWalker(editable, NodeFilter.SHOW_ALL);
  let current = walker.nextNode();
  while (current) {
    if (current.nodeType === Node.TEXT_NODE) {
      const value = (current as Text).nodeValue || "";
      nodes.push({ text: value, offset });
      offset += value.length;
    } else if (
      current.nodeType === Node.ELEMENT_NODE &&
      (current as Element).tagName === "BR"
    ) {
      nodes.push({ text: "\n", offset });
      offset += 1;
    }
    current = walker.nextNode();
  }
  const fullText = nodes.map((n) => n.text).join("");
  const lines = fullText.split("\n");
  let charCount = 0;
  for (let i = 0; i < lines.length; i++) {
    const lineEnd = charCount + lines[i].length;
    if (cursorOffset >= charCount && cursorOffset <= lineEnd) {
      const line = lines[i].trim();
      return line || null;
    }
    charCount = lineEnd + 1;
  }
  return null;
}

function resolveTextFromProtyle(docId: string, protyle?: ProtyleLike): string | null {
  if (typeof window === "undefined") return null;
  const selection = window.getSelection?.();
  if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
    const selectedText = selection.toString().trim();
    if (selectedText) return selectedText;
  }
  const root = protyle?.wysiwyg?.element as HTMLElement | undefined;
  if (!root) return null;
  const current = resolveCurrentBlockId(docId, protyle);
  const blockId = current.id;
  if (!blockId) return null;
  const blockEl = root.querySelector(`[data-node-id="${blockId}"]`) as HTMLElement | null;
  if (!blockEl) return null;
  const editable =
    (blockEl.querySelector('[contenteditable="true"]') as HTMLElement | null) || blockEl;
  if (selection && selection.rangeCount > 0) {
    const anchorNode = selection.anchorNode;
    if (anchorNode && editable.contains(anchorNode)) {
      let cursorOffset = 0;
      const walker = document.createTreeWalker(editable, NodeFilter.SHOW_ALL);
      let node = walker.nextNode();
      while (node) {
        if (node === anchorNode) {
          if (anchorNode.nodeType === Node.TEXT_NODE) {
            cursorOffset += selection.anchorOffset;
          } else if (
            anchorNode.nodeType === Node.ELEMENT_NODE &&
            (anchorNode as Element).tagName === "BR" &&
            selection.anchorOffset > 0
          ) {
            cursorOffset += 1;
          }
          break;
        }
        if (node.nodeType === Node.TEXT_NODE) {
          cursorOffset += ((node as Text).nodeValue || "").length;
        } else if (
          node.nodeType === Node.ELEMENT_NODE &&
          (node as Element).tagName === "BR"
        ) {
          cursorOffset += 1;
        }
        node = walker.nextNode();
      }
      const line = findCurrentLineInElement(editable, cursorOffset);
      if (line) return line;
    }
  }
  const text = (editable.textContent || "").trim();
  return text || null;
}

export function createInsertActionHandlers(deps?: {
  shouldAutoConfirm?: () => boolean;
  isFullDocScope?: () => boolean;
  setBusy?: (busy: boolean) => void;
}): PartialActionHandlerMap {
  return {
    "set-selection-as-title": async (docId, protyle) => {
      const text = resolveTextFromProtyle(docId, protyle);
      if (!text) {
        showMessage("未找到可用内容，请先选中文字或将光标置于段落中", 5000, "info");
        return;
      }
      await renameDocByID(docId, text);
      showMessage(`已将文档标题设为：${text}`, 5000, "info");
    },
    "insert-backlinks": async (docId) => {
      const backlinks = await getBacklinkDocs(docId);
      if (!backlinks.length) {
        showMessage("当前文档没有可插入的反向链接文档", 5000, "info");
        return;
      }
      const filtered = await filterDocRefsByExistingLinks(docId, backlinks);
      if (!filtered.items.length) {
        showMessage("当前文档已包含所有反向链接文档", 5000, "info");
        return;
      }
      const markdown = toBacklinkMarkdown(filtered.items);
      await appendBlock(markdown, docId);
      const skipSuffix = filtered.skipped.length ? `，跳过已存在 ${filtered.skipped.length} 个` : "";
      showMessage(`已插入 ${filtered.items.length} 个反链文档链接${skipSuffix}`, 5000, "info");
    },
    "insert-child-docs": async (docId) => {
      const childDocs = await getChildDocs(docId);
      if (!childDocs.length) {
        showMessage("当前文档没有可插入的子文档", 5000, "info");
        return;
      }
      const filtered = await filterDocRefsByExistingLinks(docId, childDocs);
      if (!filtered.items.length) {
        showMessage("当前文档已包含所有子文档链接", 5000, "info");
        return;
      }
      const markdown = toChildDocMarkdown(filtered.items);
      await appendBlock(markdown, docId);
      const skipSuffix = filtered.skipped.length ? `，跳过已存在 ${filtered.skipped.length} 个` : "";
      showMessage(`已插入 ${filtered.items.length} 个子文档链接${skipSuffix}`, 5000, "info");
    },
    "convert-text-to-link": async (docId, protyle) => {
      const isFullDoc = deps?.isFullDocScope?.();
      const selectedBlockIds = isFullDoc ? [] : getSelectedBlockIds(protyle);
      let targetBlocks: Array<{ id: string; markdown: string }> = [];

      if (selectedBlockIds.length > 0) {
        const kramdowns = await getBlockKramdowns(selectedBlockIds);
        targetBlocks = kramdowns.map((k) => ({ id: k.id, markdown: k.kramdown }));
      } else {
        // 全文档范围：优先通过 SQL 查询整篇文档的所有段落和标题（全面覆盖普通段落、各级标题、列表内段落、引述内段落与超级块内段落）
        let queriedBlocks: Array<{ id: string; markdown: string }> = [];
        try {
          const rows = await sqlPaged<{ id: string; markdown: string }>(
            `select id, markdown
             from blocks
             where root_id='${escapeSqlLiteral(docId)}'
               and type in ('p', 'h')
             order by sort asc`
          );
          if (rows && rows.length > 0) {
            queriedBlocks = rows
              .filter((row) => row?.id && typeof row.markdown === "string")
              .map((row) => ({ id: row.id, markdown: row.markdown }));
          }
        } catch {
          // SQL 查询失败时降级走 getChildBlocksByParentId
        }

        if (queriedBlocks.length > 0) {
          targetBlocks = queriedBlocks;
        } else {
          const childBlocks = await getChildBlocksByParentId(docId);
          if (!childBlocks.length) {
            const emptyDocMsg = "当前文档没有可处理的段落";
            showMessage(emptyDocMsg, 4000, "info");
            return { ok: false, errorCode: "execution-failed", message: emptyDocMsg };
          }
          const ids = childBlocks.map((b) => b.id);
          const kramdowns = await getBlockKramdowns(ids);
          targetBlocks = kramdowns.map((k) => ({ id: k.id, markdown: k.kramdown }));
        }
      }

      const allCandidates: TextToLinkCandidate[] = [];
      for (const block of targetBlocks) {
        const cands = findCandidatesInMarkdown(block.markdown, block.id);
        allCandidates.push(...cands);
      }

      if (allCandidates.length === 0) {
        const noUrlMsg = "当前文档未检测到需要转换的纯文本 URL";
        showMessage(noUrlMsg, 4000, "info");
        return { ok: false, errorCode: "execution-failed", message: noUrlMsg };
      }

      const fetchableUrlCount = new Set(
        allCandidates
          .map((cand) => cand.targetUrl)
          .filter((url) => shouldFetchWebTitle(url))
      ).size;

      let titleByUrl = new Map<string, string>();
      if (fetchableUrlCount > 0) {
        deps?.setBusy?.(true);
        showMessage(`检测到 ${fetchableUrlCount} 个网页链接，正在抓取网页标题...`, 3000, "info");
        try {
          titleByUrl = await fetchWebTitlesForCandidates(allCandidates);
        } catch {
          titleByUrl = new Map<string, string>();
        } finally {
          deps?.setBusy?.(false);
        }
      }

      const resolvedCandidates = applyFetchedTitlesToCandidates(allCandidates, titleByUrl);

      if (deps?.shouldAutoConfirm?.()) {
        const allOriginalUrls = new Set(resolvedCandidates.map((c) => c.originalUrl));
        const report = await applyMarkdownTransformToBlocks({
          blocks: targetBlocks,
          isHighRisk: () => false,
          transform: (source) => {
            const res = convertTextToLinkInMarkdown(source, allOriginalUrls, titleByUrl);
            return { markdown: res.markdown, changedCount: res.replacedCount };
          },
          updateBlockMarkdown,
          protyle
        });

        if (report.changedCount > 0) {
          const succMsg = `已成功将 ${report.changedCount} 个 URL 转换为超链接`;
          showMessage(succMsg, 5000, "info");
          return { ok: true, message: succMsg };
        } else {
          showMessage("未进行任何转换", 4000, "info");
          return { ok: false, errorCode: "execution-failed", message: "未进行任何转换" };
        }
      }

      openTextToLinkDialog({
        candidates: resolvedCandidates,
        onConfirm: async (selectedOriginalUrls) => {
          const report = await applyMarkdownTransformToBlocks({
            blocks: targetBlocks,
            isHighRisk: () => false,
            transform: (source) => {
              const res = convertTextToLinkInMarkdown(source, selectedOriginalUrls, titleByUrl);
              return { markdown: res.markdown, changedCount: res.replacedCount };
            },
            updateBlockMarkdown,
            protyle
          });

          if (report.changedCount > 0) {
            showMessage(`已成功将 ${report.changedCount} 个 URL 转换为超链接`, 5000, "info");
          } else {
            showMessage("未进行任何转换", 4000, "info");
          }
        }
      });
    }
  };
}

