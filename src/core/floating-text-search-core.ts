import PinyinMatch from "pinyin-match";
import { escapeHtml } from "./floating-text-core";

export interface FloatingSearchCandidate {
  id: number;
  line: number;
  rawText: string;
  displayText: string;
  cleanText: string;
}

/**
 * 剥离思源/Markdown 文本中的前缀标记
 * 规则：
 * 1. 递归剥离多层复合嵌套前缀：
 *    - 行首缩进（空格、Tab）
 *    - 引用标记（>、>>）
 *    - Markdown 标题（# ~ ######，要求后接空格）
 *    - 待办列表复选框（- [ ]、- [x]、* [ ]、[ ] 等）
 *    - 无序列表符号（-、*、+，要求后接空格）
 *    - 有序列表编号（1.、2)、3、等）
 * 2. 剥离残留的思源 Kramdown 块/行内属性标记 {: ...}
 * 3. 首尾空白裁剪（trim）
 */
export function stripFloatingPrefixMarkers(raw: string): string {
  if (!raw) {
    return "";
  }

  // 1. 剥离思源 Kramdown 属性标记（如 {: id="..." ...}）
  let str = raw.replace(/\{:[^}]*\}/g, "");

  // 2. 循环递归剥离开头的多层复合前缀
  let prev = "";
  let guard = 0;
  while (str !== prev && guard < 10) {
    prev = str;
    guard++;

    // 清除开头的空格、Tab 等空白字符
    str = str.replace(/^\s+/, "");

    // 匹配并剥离引用符号（支持多层 >）
    const quoteMatch = str.match(/^>+\s*/);
    if (quoteMatch) {
      str = str.slice(quoteMatch[0].length);
      continue;
    }

    // 匹配并剥离 Markdown 标题（# ~ ######，要求后接空白字符以避免误伤 #tag）
    const headingMatch = str.match(/^#{1,6}\s+/);
    if (headingMatch) {
      str = str.slice(headingMatch[0].length);
      continue;
    }

    // 匹配并剥离待办复选框（如 - [ ] 、* [x] 、+ [X] 、[ ] ）
    const todoMatch = str.match(/^(?:[-*+]\s+)?\[([ x])\]\s*/i);
    if (todoMatch) {
      str = str.slice(todoMatch[0].length);
      continue;
    }

    // 匹配并剥离无序列表符号（- 、* 、+，要求后接空白字符以避免误伤负数或国家码）
    const unorderedMatch = str.match(/^[-*+]\s+/);
    if (unorderedMatch) {
      str = str.slice(unorderedMatch[0].length);
      continue;
    }

    // 匹配并剥离有序列表编号（如 1. 、2) 、3、）
    const orderedMatch = str.match(/^\d+[.)､、]\s*/);
    if (orderedMatch) {
      str = str.slice(orderedMatch[0].length);
      continue;
    }
  }

  return str.trim();
}

/**
 * 将长文本按非空行切分为检索候选条目，自动剥离前缀（列表符、待办框、引用、标题等），
 * 若剥离后为空则自动过滤剔除
 */
export function splitFloatingTextCandidates(text: string): FloatingSearchCandidate[] {
  if (!text) {
    return [];
  }

  // 与悬浮窗 client script 的 parseCandidates 保持一致：CRLF、LF 与孤立 CR 均视为换行
  const lines = text.split(/\r\n|\r|\n/);
  const candidates: FloatingSearchCandidate[] = [];
  let idCounter = 1;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const cleaned = stripFloatingPrefixMarkers(rawLine);
    if (!cleaned) {
      continue;
    }
    candidates.push({
      id: idCounter++,
      line: i + 1,
      rawText: rawLine,
      displayText: cleaned,
      cleanText: cleaned
    });
  }

  return candidates;
}

/**
 * 提取搜索关键词词组（支持以空格分隔的多个关键词）
 */
export function parseSearchKeywords(query: string): string[] {
  if (!query) {
    return [];
  }
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((k) => k.length > 0);
}

/**
 * 判断单条候选文本是否命中单个已归一化关键词（支持大小写不敏感原文子串与拼音全拼/首字母）
 */
export function matchesFloatingSearchKeyword(target: string, keyword: string): boolean {
  if (!target || !keyword) {
    return false;
  }
  const normalizedKeyword = keyword.toLowerCase();
  if (target.toLowerCase().includes(normalizedKeyword)) {
    return true;
  }
  const match = PinyinMatch.match(target, normalizedKeyword);
  return Array.isArray(match) && match.length >= 2;
}

/**
 * 过滤匹配候选条目（大小写不敏感，基于剥离前缀后的正文匹配，支持原文与拼音，所有关键词均须命中）
 */
export function filterFloatingSearchCandidates(
  candidates: FloatingSearchCandidate[],
  query: string
): FloatingSearchCandidate[] {
  const keywords = parseSearchKeywords(query);
  if (keywords.length === 0) {
    return [];
  }

  return candidates.filter((item) => {
    const target = item.cleanText || item.displayText || item.rawText;
    return keywords.every((kw) => matchesFloatingSearchKeyword(target, kw));
  });
}

function collectKeywordMatchRanges(text: string, keywords: string[]): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const lowerText = text.toLowerCase();
  const sameCaseLength = lowerText.length === text.length;

  for (const rawKw of keywords) {
    const kw = rawKw ? rawKw.toLowerCase() : "";
    if (!kw) {
      continue;
    }

    // 1. 收集所有原文子串命中区间
    if (sameCaseLength) {
      let pos = 0;
      while (pos <= text.length - kw.length) {
        const idx = lowerText.indexOf(kw, pos);
        if (idx === -1) {
          break;
        }
        ranges.push([idx, idx + kw.length]);
        pos = idx + kw.length;
      }
    } else {
      const escapedKw = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escapedKw, "gi");
      let m: RegExpExecArray | null = regex.exec(text);
      while (m !== null) {
        if (m[0].length === 0) {
          break;
        }
        ranges.push([m.index, m.index + m[0].length]);
        m = regex.exec(text);
      }
    }

    // 2. 收集所有拼音全拼/首字母命中区间
    let offset = 0;
    while (offset < text.length) {
      const sub = offset === 0 ? text : text.slice(offset);
      const matched = PinyinMatch.match(sub, kw);
      if (!Array.isArray(matched) || matched.length < 2) {
        break;
      }
      const start = offset + matched[0];
      const end = offset + matched[1] + 1;
      if (start < 0 || end <= start || end > text.length) {
        break;
      }
      ranges.push([start, end]);
      offset = end;
    }
  }

  if (ranges.length === 0) {
    return [];
  }

  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [ranges[0]];
  for (let i = 1; i < ranges.length; i++) {
    const next = ranges[i];
    const last = merged[merged.length - 1];
    if (next[0] <= last[1]) {
      last[1] = Math.max(last[1], next[1]);
    } else {
      merged.push([next[0], next[1]]);
    }
  }
  return merged;
}

/**
 * 为文本中的关键词（含拼音命中汉字）添加高亮 <mark> 标签，并自动进行 HTML 实体转义
 */
export function highlightKeywordsInHtml(text: string, query: string): string {
  if (!text) {
    return "";
  }
  const keywords = parseSearchKeywords(query);
  if (keywords.length === 0) {
    return escapeHtml(text);
  }

  const mergedRanges = collectKeywordMatchRanges(text, keywords);
  if (mergedRanges.length === 0) {
    return escapeHtml(text);
  }

  const parts: string[] = [];
  let cursor = 0;
  for (const [start, end] of mergedRanges) {
    if (start > cursor) {
      parts.push(escapeHtml(text.slice(cursor, start)));
    }
    parts.push(`<mark class="ft-search-highlight">${escapeHtml(text.slice(start, end))}</mark>`);
    cursor = end;
  }
  if (cursor < text.length) {
    parts.push(escapeHtml(text.slice(cursor)));
  }
  return parts.join("");
}
