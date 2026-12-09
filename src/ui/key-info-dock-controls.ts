import {
  filterKeyInfoItems,
  KEY_INFO_TYPES,
  KeyInfoFilter,
  KeyInfoItem,
  KeyInfoType,
  keyInfoItemBadgeText,
  keyInfoTypeLabel
} from "@/core/key-info-core";
import { DockTabKey, DOCK_TABS } from "@/core/dock-panel-core";

export type FilterKey = "all" | KeyInfoType;

export const FILTER_TYPES: KeyInfoType[] = [...KEY_INFO_TYPES];

export const COLLAPSIBLE_FILTER_TYPES: KeyInfoType[] = ["code", "link", "ref", "tag"];

const FILTERS: Array<{ key: FilterKey; label: string; icon: string }> = [
  { key: "all", label: "全部", icon: "全" },
  { key: "title", label: "标题", icon: "题" },
  { key: "bold", label: "加粗", icon: "粗" },
  { key: "highlight", label: "高亮", icon: "亮" },
  { key: "remark", label: "备注", icon: "注" },
  { key: "italic", label: "斜体", icon: "斜" },
  { key: "underline", label: "下划", icon: "下" },
  { key: "code", label: "代码", icon: "码" },
  { key: "tag", label: "标签", icon: "签" },
  { key: "link", label: "链接", icon: "链" },
  { key: "ref", label: "引用", icon: "引" }
];

const FOOTER_LUCIDE_ICONS = {
  refresh:
    '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" />',
  copy:
    '<rect width="14" height="14" x="8" y="8" rx="2" ry="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />',
  float:
    '<path d="M12 17v5" /><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />',
  export:
    '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M12 18v-6" /><path d="m9 15 3 3 3-3" />',
  canvas:
    '<rect width="7" height="9" x="3" y="3" rx="1" /><rect width="7" height="5" x="14" y="3" rx="1" /><rect width="7" height="9" x="14" y="12" rx="1" /><rect width="7" height="5" x="3" y="16" rx="1" />',
  reset:
    '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" />'
};

function createFooterIconNode(innerSvg: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("doc-assistant-keyinfo__footer-icon-svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.innerHTML = innerSvg;
  return svg;
}

function createFooterButton(options: {
  modifierClass: string;
  extraClass?: string;
  ariaLabel: string;
  iconSvg: string;
  labelText: string;
  onClick: () => void;
  preventMouseDown?: boolean;
}): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  const classes = [
    "b3-button",
    "b3-button--outline",
    "b3-button--small",
    "doc-assistant-keyinfo__footer-btn",
    options.modifierClass
  ];
  if (options.extraClass) {
    classes.push(options.extraClass);
  }
  classes.push("ariaLabel");
  button.className = classes.join(" ");
  button.setAttribute("aria-label", options.ariaLabel);
  button.setAttribute("data-position", "parent");
  const icon = document.createElement("span");
  icon.className = "doc-assistant-keyinfo__footer-icon";
  icon.appendChild(createFooterIconNode(options.iconSvg));
  const label = document.createElement("span");
  label.textContent = options.labelText;
  button.appendChild(icon);
  button.appendChild(label);
  if (options.preventMouseDown) {
    button.addEventListener("mousedown", (event) => {
      event.preventDefault();
    });
  }
  button.addEventListener("click", options.onClick);
  return button;
}

export type KeyInfoDockChrome = {
  root: HTMLDivElement;
  entryAnimationTimer: number;
  docTitle: HTMLDivElement;
  loadingTag: HTMLSpanElement;
  meta: HTMLDivElement;
  tabButtons: Map<DockTabKey, HTMLButtonElement>;
  filterButtons: Map<FilterKey, HTMLButtonElement>;
  filterToggleButton: HTMLButtonElement;
  refreshButton: HTMLButtonElement;
  copyButton: HTMLButtonElement;
  floatButton: HTMLButtonElement;
  exportButton: HTMLButtonElement;
  canvasButton: HTMLButtonElement;
  list: HTMLDivElement;
  keyInfoPanel: HTMLDivElement;
  keyInfoLoadingOverlay: HTMLDivElement;
  docProcessPanel: HTMLDivElement;
  docProcessList: HTMLDivElement;
};

type KeyInfoDockChromeCallbacks = {
  onTabSelect: (tab: DockTabKey) => void;
  onFilterSelect: (key: FilterKey) => void;
  onFilterToggleExpanded: () => void;
  onRefresh: () => void;
  onCopy: () => void;
  onFloatSelectedText: () => void;
  onExport: () => void;
  onGenerateCanvas: () => void;
  onDocActionOrderReset: () => void;
};

export function filterKeyInfoDockItems(items: KeyInfoItem[], filter: KeyInfoFilter): KeyInfoItem[] {
  return filterKeyInfoItems(items, filter);
}

function buildTypeBadge(itemOrType: KeyInfoItem | KeyInfoType): HTMLSpanElement {
  const type = typeof itemOrType === "string" ? itemOrType : itemOrType.type;
  const badge = document.createElement("span");
  badge.className = `doc-assistant-keyinfo__badge doc-assistant-keyinfo__badge--${type}`;
  badge.textContent = typeof itemOrType === "string" ? keyInfoTypeLabel(itemOrType) : keyInfoItemBadgeText(itemOrType);
  return badge;
}

export function formatKeyInfoDockText(item: KeyInfoItem): string {
  const content = item.text || "";
  const hasAnyListPrefix = (value: string) => /^\s*(?:[-+]\s*|\*\s+|\d+\.\s*)/.test(value);
  if (!item.listPrefix && !item.listItem) {
    return content;
  }
  if (item.listPrefix) {
    if (content.startsWith(item.listPrefix) || hasAnyListPrefix(content)) {
      return content;
    }
    return `${item.listPrefix}${content}`;
  }
  return hasAnyListPrefix(content) ? content : `- ${content}`;
}

export function preserveVisibleSpaces(text: string): string {
  return (text || "").replace(/ {2,}/g, (spaces) => "\u00A0".repeat(spaces.length));
}

export function buildKeyInfoDockRow(item: KeyInfoItem): HTMLDivElement {
  const row = document.createElement("div");
  row.className = "doc-assistant-keyinfo__row";
  row.dataset.keyinfoId = item.id;
  row.dataset.type = item.type;
  if (item.type === "title") {
    row.dataset.headingLevel = String(item.headingLevel || 1);
  }

  const badge = buildTypeBadge(item);
  const text = document.createElement("div");
  text.className = "doc-assistant-keyinfo__text";
  text.textContent = preserveVisibleSpaces(formatKeyInfoDockText(item));

  row.appendChild(badge);
  row.appendChild(text);
  return row;
}

export function createKeyInfoDockChrome(
  element: HTMLElement,
  callbacks: KeyInfoDockChromeCallbacks
): KeyInfoDockChrome {
  const root = document.createElement("div");
  root.className = "doc-assistant-keyinfo is-entering";
  const entryAnimationTimer = window.setTimeout(() => {
    root.classList.remove("is-entering");
    root.classList.add("is-entered");
  }, 180);

  const header = document.createElement("div");
  header.className = "doc-assistant-keyinfo__header";
  const titleRow = document.createElement("div");
  titleRow.className = "doc-assistant-keyinfo__title-row doc-assistant-keyinfo__title-row--centered";
  const title = document.createElement("div");
  title.className = "doc-assistant-keyinfo__title";
  title.textContent = "文档助手";
  const loadingTag = document.createElement("span");
  loadingTag.className = "doc-assistant-keyinfo__loading ft__secondary";
  loadingTag.textContent = "";
  const docTitle = document.createElement("div");
  docTitle.className = "doc-assistant-keyinfo__doc-title doc-assistant-keyinfo__doc-title--prominent";
  docTitle.textContent = "未选择文档";
  const meta = document.createElement("div");
  meta.className = "doc-assistant-keyinfo__meta ft__secondary";
  meta.textContent = "关键内容 0 · 当前筛选 0";
  titleRow.appendChild(title);
  titleRow.appendChild(loadingTag);
  header.appendChild(titleRow);
  header.appendChild(docTitle);
  header.appendChild(meta);

  const tabs = document.createElement("div");
  tabs.className = "doc-assistant-keyinfo__tabs";
  const tabButtons = new Map<DockTabKey, HTMLButtonElement>();
  DOCK_TABS.forEach((tab) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "doc-assistant-keyinfo__tab";
    button.textContent = tab.label;
    button.dataset.tab = tab.key;
    button.addEventListener("click", () => {
      callbacks.onTabSelect(tab.key);
    });
    tabs.appendChild(button);
    tabButtons.set(tab.key, button);
  });

  const filters = document.createElement("div");
  filters.className = "doc-assistant-keyinfo__filters";
  const filterButtons = new Map<FilterKey, HTMLButtonElement>();
  const appendFilterButton = (filter: { key: FilterKey; label: string; icon: string }) => {
    const button = document.createElement("button");
    button.className = "b3-button b3-button--small doc-assistant-keyinfo__filter";
    button.dataset.type = filter.key;
    const icon = document.createElement("span");
    icon.className = `doc-assistant-keyinfo__filter-icon doc-assistant-keyinfo__filter-icon--${filter.key}`;
    icon.textContent = filter.icon;
    const label = document.createElement("span");
    label.className = "doc-assistant-keyinfo__filter-label";
    label.textContent = filter.label;
    button.appendChild(icon);
    button.appendChild(label);
    button.addEventListener("click", () => {
      callbacks.onFilterSelect(filter.key);
    });
    filters.appendChild(button);
    filterButtons.set(filter.key, button);
  };
  FILTERS.filter((filter) => !COLLAPSIBLE_FILTER_TYPES.includes(filter.key as KeyInfoType)).forEach(
    appendFilterButton
  );
  const filterToggleButton = document.createElement("button");
  filterToggleButton.type = "button";
  filterToggleButton.className =
    "b3-button b3-button--small doc-assistant-keyinfo__filter doc-assistant-keyinfo__filter-toggle";
  filterToggleButton.dataset.role = "more";
  filterToggleButton.setAttribute("aria-expanded", "false");
  const filterToggleIcon = document.createElement("span");
  filterToggleIcon.className = "doc-assistant-keyinfo__filter-icon";
  filterToggleIcon.textContent = "多";
  const filterToggleLabel = document.createElement("span");
  filterToggleLabel.className = "doc-assistant-keyinfo__filter-label";
  filterToggleLabel.textContent = "更多";
  filterToggleButton.appendChild(filterToggleIcon);
  filterToggleButton.appendChild(filterToggleLabel);
  filterToggleButton.addEventListener("click", callbacks.onFilterToggleExpanded);
  filters.appendChild(filterToggleButton);
  COLLAPSIBLE_FILTER_TYPES.forEach((key) => {
    const filter = FILTERS.find((item) => item.key === key);
    if (filter) {
      appendFilterButton(filter);
    }
  });

  const list = document.createElement("div");
  list.className = "doc-assistant-keyinfo__list";

  const footer = document.createElement("div");
  footer.className = "doc-assistant-keyinfo__footer";
  const refreshBtn = createFooterButton({
    modifierClass: "doc-assistant-keyinfo__footer-btn--refresh",
    ariaLabel: "重新提取当前文档关键信息",
    iconSvg: FOOTER_LUCIDE_ICONS.refresh,
    labelText: "刷新",
    onClick: callbacks.onRefresh
  });
  const copyBtn = createFooterButton({
    modifierClass: "doc-assistant-keyinfo__footer-btn--copy",
    ariaLabel: "复制当前显示的关键内容",
    iconSvg: FOOTER_LUCIDE_ICONS.copy,
    labelText: "复制",
    onClick: callbacks.onCopy
  });
  const exportBtn = createFooterButton({
    modifierClass: "doc-assistant-keyinfo__footer-btn--export",
    ariaLabel: "将关键信息导出为 Markdown 文档",
    iconSvg: FOOTER_LUCIDE_ICONS.export,
    labelText: "导出",
    onClick: callbacks.onExport
  });
  const canvasBtn = createFooterButton({
    modifierClass: "doc-assistant-keyinfo__footer-btn--canvas",
    ariaLabel: "将关键信息发送至「无界」插件生成画板",
    iconSvg: FOOTER_LUCIDE_ICONS.canvas,
    labelText: "无界",
    onClick: callbacks.onGenerateCanvas
  });
  footer.appendChild(refreshBtn);
  footer.appendChild(copyBtn);
  footer.appendChild(exportBtn);
  footer.appendChild(canvasBtn);

  const keyInfoPanel = document.createElement("div");
  keyInfoPanel.className = "doc-assistant-keyinfo__panel doc-assistant-keyinfo__panel--key-info";
  keyInfoPanel.appendChild(filters);
  keyInfoPanel.appendChild(list);
  keyInfoPanel.appendChild(footer);

  const keyInfoLoadingOverlay = document.createElement("div");
  keyInfoLoadingOverlay.className = "doc-assistant-keyinfo__loading-overlay";
  keyInfoLoadingOverlay.setAttribute("aria-hidden", "true");
  const keyInfoLoadingCard = document.createElement("div");
  keyInfoLoadingCard.className = "doc-assistant-keyinfo__loading-card";
  const keyInfoLoadingSpinner = document.createElement("span");
  keyInfoLoadingSpinner.className = "doc-assistant-keyinfo__loading-spinner";
  keyInfoLoadingSpinner.setAttribute("aria-hidden", "true");
  const keyInfoLoadingText = document.createElement("span");
  keyInfoLoadingText.className = "doc-assistant-keyinfo__loading-text";
  keyInfoLoadingText.textContent = "加载中...";
  keyInfoLoadingCard.appendChild(keyInfoLoadingSpinner);
  keyInfoLoadingCard.appendChild(keyInfoLoadingText);
  keyInfoLoadingOverlay.appendChild(keyInfoLoadingCard);
  keyInfoPanel.appendChild(keyInfoLoadingOverlay);

  const docProcessPanel = document.createElement("div");
  docProcessPanel.className = "doc-assistant-keyinfo__panel doc-assistant-keyinfo__panel--doc-process";
  const docProcessFooter = document.createElement("div");
  docProcessFooter.className = "doc-assistant-keyinfo__doc-process-footer";
  const floatBtn = createFooterButton({
    modifierClass: "doc-assistant-keyinfo__footer-btn--float",
    ariaLabel: "悬浮选中文本，未选中文本时自动悬浮整篇文档",
    iconSvg: FOOTER_LUCIDE_ICONS.float,
    labelText: "悬浮",
    preventMouseDown: true,
    onClick: callbacks.onFloatSelectedText
  });
  const docActionResetBtn = createFooterButton({
    modifierClass: "doc-assistant-keyinfo__footer-btn--reset",
    extraClass: "doc-assistant-keyinfo__action-reset-btn",
    ariaLabel: "恢复文档命令默认排序",
    iconSvg: FOOTER_LUCIDE_ICONS.reset,
    labelText: "重置排序",
    onClick: callbacks.onDocActionOrderReset
  });
  docProcessFooter.appendChild(floatBtn);
  docProcessFooter.appendChild(docActionResetBtn);
  const docProcessList = document.createElement("div");
  docProcessList.className = "doc-assistant-keyinfo__actions";
  docProcessPanel.appendChild(docProcessList);
  docProcessPanel.appendChild(docProcessFooter);

  root.appendChild(header);
  root.appendChild(tabs);
  root.appendChild(keyInfoPanel);
  root.appendChild(docProcessPanel);

  element.replaceChildren(root);

  return {
    root,
    entryAnimationTimer,
    docTitle,
    loadingTag,
    meta,
    tabButtons,
    filterButtons,
    filterToggleButton,
    refreshButton: refreshBtn,
    copyButton: copyBtn,
    floatButton: floatBtn,
    exportButton: exportBtn,
    canvasButton: canvasBtn,
    list,
    keyInfoPanel,
    keyInfoLoadingOverlay,
    docProcessPanel,
    docProcessList
  };
}
