/** @vitest-environment jsdom */

import { afterEach, describe, expect, test, vi } from "vitest";
import { createKeyInfoDock } from "@/ui/key-info-dock";
import { filterKeyInfoDockItems, preserveVisibleSpaces } from "@/ui/key-info-dock-controls";
import type { KeyInfoItem, KeyInfoType } from "@/core/key-info-core";

const DOCK_ACTIVE_TAB_STORAGE_KEY = "doc-assistant.key-info-dock.active-tab";

function buildItem(id: string, type: KeyInfoType = "bold"): KeyInfoItem {
  return {
    id,
    type,
    text: `text-${id}`,
    raw: `text-${id}`,
    offset: 0,
    blockId: `block-${id}`,
    blockSort: 0,
    order: 0
  };
}

describe("key-info-dock controls", () => {
  afterEach(() => {
    localStorage.removeItem(DOCK_ACTIVE_TAB_STORAGE_KEY);
  });

  test("invokes footer refresh and export callbacks", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const onRefresh = vi.fn();
    const onExport = vi.fn();

    const dock = createKeyInfoDock(host, { onRefresh, onExport });

    const refreshBtn = host.querySelector(
      ".doc-assistant-keyinfo__footer-btn--refresh"
    ) as HTMLButtonElement | null;
    const exportBtn = host.querySelector(
      ".doc-assistant-keyinfo__footer-btn--export"
    ) as HTMLButtonElement | null;

    expect(refreshBtn).not.toBeNull();
    expect(exportBtn).not.toBeNull();

    refreshBtn?.click();
    exportBtn?.click();

    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onExport).toHaveBeenCalledTimes(1);

    dock.destroy();
    host.remove();
  });

  test("uses a consistent footer button variant for refresh and export", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const dock = createKeyInfoDock(host, { onExport: () => {} });

    const refreshBtn = host.querySelector(
      ".doc-assistant-keyinfo__footer-btn--refresh"
    ) as HTMLButtonElement | null;
    const exportBtn = host.querySelector(
      ".doc-assistant-keyinfo__footer-btn--export"
    ) as HTMLButtonElement | null;

    expect(refreshBtn).not.toBeNull();
    expect(exportBtn).not.toBeNull();
    expect(refreshBtn?.classList.contains("b3-button--outline")).toBe(true);
    expect(exportBtn?.classList.contains("b3-button--outline")).toBe(true);
    expect(exportBtn?.classList.contains("b3-button--primary")).toBe(false);

    dock.destroy();
    host.remove();
  });

  test("renders footer buttons with concise labels, lucide svg icons, and tooltips", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const onCopy = vi.fn();
    const onFloatSelectedText = vi.fn();
    const onGenerateCanvas = vi.fn();
    const onDocActionOrderReset = vi.fn();
    const dock = createKeyInfoDock(host, {
      onExport: () => {},
      onCopy,
      onFloatSelectedText,
      onGenerateCanvas,
      onDocActionOrderReset
    });

    const footerButtons = Array.from(
      host.querySelectorAll(".doc-assistant-keyinfo__footer > .doc-assistant-keyinfo__footer-btn")
    ) as HTMLButtonElement[];
    const docProcessFooterButtons = Array.from(
      host.querySelectorAll(
        ".doc-assistant-keyinfo__doc-process-footer > .doc-assistant-keyinfo__footer-btn"
      )
    ) as HTMLButtonElement[];
    const refreshBtn = host.querySelector(
      ".doc-assistant-keyinfo__footer-btn--refresh"
    ) as HTMLButtonElement | null;
    const copyBtn = host.querySelector(
      ".doc-assistant-keyinfo__footer-btn--copy"
    ) as HTMLButtonElement | null;
    const floatBtn = host.querySelector(
      ".doc-assistant-keyinfo__footer-btn--float"
    ) as HTMLButtonElement | null;
    const exportBtn = host.querySelector(
      ".doc-assistant-keyinfo__footer-btn--export"
    ) as HTMLButtonElement | null;
    const canvasBtn = host.querySelector(
      ".doc-assistant-keyinfo__footer-btn--canvas"
    ) as HTMLButtonElement | null;
    const resetBtn = host.querySelector(
      ".doc-assistant-keyinfo__action-reset-btn"
    ) as HTMLButtonElement | null;

    expect(refreshBtn).not.toBeNull();
    expect(copyBtn).not.toBeNull();
    expect(floatBtn).not.toBeNull();
    expect(exportBtn).not.toBeNull();
    expect(canvasBtn).not.toBeNull();
    expect(resetBtn).not.toBeNull();
    expect(footerButtons).toEqual([refreshBtn, copyBtn, exportBtn, canvasBtn]);
    expect(docProcessFooterButtons).toEqual([floatBtn, resetBtn]);

    expect(refreshBtn?.textContent).toContain("刷新");
    expect(copyBtn?.textContent).toContain("复制");
    expect(floatBtn?.textContent).toContain("悬浮");
    expect(exportBtn?.textContent).toContain("导出");
    expect(canvasBtn?.textContent).toContain("无界");
    expect(resetBtn?.textContent).toContain("重置排序");

    [refreshBtn, copyBtn, exportBtn, canvasBtn, floatBtn, resetBtn].forEach((btn) => {
      expect(btn?.classList.contains("b3-button")).toBe(true);
      expect(btn?.classList.contains("b3-button--outline")).toBe(true);
      expect(btn?.classList.contains("b3-button--small")).toBe(true);
      expect(btn?.classList.contains("doc-assistant-keyinfo__footer-btn")).toBe(true);
      expect(btn?.classList.contains("ariaLabel")).toBe(true);
      expect(btn?.title).toBe("");
      const svg = btn?.querySelector(".doc-assistant-keyinfo__footer-icon-svg");
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute("viewBox")).toBe("0 0 24 24");
    });

    expect(refreshBtn?.getAttribute("aria-label")).toBe("重新提取当前文档关键信息");
    expect(copyBtn?.getAttribute("aria-label")).toBe("复制当前显示的关键内容");
    expect(floatBtn?.getAttribute("aria-label")).toBe("悬浮选中文本，未选中文本时自动悬浮整篇文档");
    expect(exportBtn?.getAttribute("aria-label")).toBe("将关键信息导出为 Markdown 文档");
    expect(canvasBtn?.getAttribute("aria-label")).toBe("将关键信息发送至「无界」插件生成画板");
    expect(resetBtn?.getAttribute("aria-label")).toBe("恢复文档命令默认排序");

    const mousedownEvent = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    floatBtn?.dispatchEvent(mousedownEvent);
    expect(mousedownEvent.defaultPrevented).toBe(true);

    copyBtn?.click();
    expect(onCopy).toHaveBeenCalledTimes(1);

    floatBtn?.click();
    expect(onFloatSelectedText).toHaveBeenCalledTimes(1);

    resetBtn?.click();
    expect(onDocActionOrderReset).toHaveBeenCalledTimes(1);

    canvasBtn?.click();
    expect(onGenerateCanvas).toHaveBeenCalledTimes(1);

    dock.destroy();
    host.remove();
  });

  test("updates tab and filter active state from dock state and user clicks", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const dock = createKeyInfoDock(host, { onExport: () => {} });
    dock.setState({
      items: [buildItem("1", "bold"), buildItem("2", "title")],
      filter: ["bold"]
    });

    const keyInfoTab = host.querySelector(
      '.doc-assistant-keyinfo__tab[data-tab="key-info"]'
    ) as HTMLButtonElement | null;
    const docProcessTab = host.querySelector(
      '.doc-assistant-keyinfo__tab[data-tab="doc-process"]'
    ) as HTMLButtonElement | null;
    const boldFilter = host.querySelector(
      '.doc-assistant-keyinfo__filter[data-type="bold"]'
    ) as HTMLButtonElement | null;
    const titleFilter = host.querySelector(
      '.doc-assistant-keyinfo__filter[data-type="title"]'
    ) as HTMLButtonElement | null;
    const allFilter = host.querySelector(
      '.doc-assistant-keyinfo__filter[data-type="all"]'
    ) as HTMLButtonElement | null;

    expect(keyInfoTab?.classList.contains("is-active")).toBe(true);
    expect(docProcessTab?.classList.contains("is-active")).toBe(false);
    expect(boldFilter?.classList.contains("is-active")).toBe(true);
    expect(titleFilter?.classList.contains("is-active")).toBe(false);
    expect(allFilter?.classList.contains("is-active")).toBe(false);

    docProcessTab?.click();
    expect(docProcessTab?.classList.contains("is-active")).toBe(true);
    expect(keyInfoTab?.classList.contains("is-active")).toBe(false);

    titleFilter?.click();
    expect(titleFilter?.classList.contains("is-active")).toBe(true);
    expect(allFilter?.classList.contains("is-active")).toBe(false);

    allFilter?.click();
    expect(allFilter?.classList.contains("is-active")).toBe(true);
    expect(boldFilter?.classList.contains("is-active")).toBe(true);
    expect(titleFilter?.classList.contains("is-active")).toBe(true);

    dock.destroy();
    host.remove();
  });

  test("restores last selected dock tab when dock is recreated", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const firstDock = createKeyInfoDock(host, { onExport: () => {} });
    const firstDocProcessTab = host.querySelector(
      '.doc-assistant-keyinfo__tab[data-tab="doc-process"]'
    ) as HTMLButtonElement | null;

    firstDocProcessTab?.click();
    expect(firstDock.getState().activeTab).toBe("doc-process");

    firstDock.destroy();

    const secondDock = createKeyInfoDock(host, { onExport: () => {} });
    const keyInfoTab = host.querySelector(
      '.doc-assistant-keyinfo__tab[data-tab="key-info"]'
    ) as HTMLButtonElement | null;
    const docProcessTab = host.querySelector(
      '.doc-assistant-keyinfo__tab[data-tab="doc-process"]'
    ) as HTMLButtonElement | null;
    const keyInfoPanel = host.querySelector(
      ".doc-assistant-keyinfo__panel--key-info"
    ) as HTMLDivElement | null;
    const docProcessPanel = host.querySelector(
      ".doc-assistant-keyinfo__panel--doc-process"
    ) as HTMLDivElement | null;

    expect(secondDock.getState().activeTab).toBe("doc-process");
    expect(docProcessTab?.classList.contains("is-active")).toBe(true);
    expect(keyInfoTab?.classList.contains("is-active")).toBe(false);
    expect(docProcessPanel?.classList.contains("is-hidden")).toBe(false);
    expect(keyInfoPanel?.classList.contains("is-hidden")).toBe(true);

    secondDock.destroy();
    host.remove();
  });

  test("defaults to doc-process tab when startupDocProcessTabEnabled is true even if storage has key-info", () => {
    localStorage.setItem(DOCK_ACTIVE_TAB_STORAGE_KEY, "key-info");

    const host = document.createElement("div");
    document.body.appendChild(host);

    const dock = createKeyInfoDock(host, { onExport: () => {} }, { startupDocProcessTabEnabled: true });
    const keyInfoTab = host.querySelector(
      '.doc-assistant-keyinfo__tab[data-tab="key-info"]'
    ) as HTMLButtonElement | null;
    const docProcessTab = host.querySelector(
      '.doc-assistant-keyinfo__tab[data-tab="doc-process"]'
    ) as HTMLButtonElement | null;
    const keyInfoPanel = host.querySelector(
      ".doc-assistant-keyinfo__panel--key-info"
    ) as HTMLDivElement | null;
    const docProcessPanel = host.querySelector(
      ".doc-assistant-keyinfo__panel--doc-process"
    ) as HTMLDivElement | null;

    expect(dock.getState().activeTab).toBe("doc-process");
    expect(docProcessTab?.classList.contains("is-active")).toBe(true);
    expect(keyInfoTab?.classList.contains("is-active")).toBe(false);
    expect(docProcessPanel?.classList.contains("is-hidden")).toBe(false);
    expect(keyInfoPanel?.classList.contains("is-hidden")).toBe(true);

    dock.destroy();
    host.remove();
  });

  test("falls back to key-info tab when persisted dock tab is invalid", () => {
    localStorage.setItem(DOCK_ACTIVE_TAB_STORAGE_KEY, "invalid");
    const host = document.createElement("div");
    document.body.appendChild(host);

    const dock = createKeyInfoDock(host, { onExport: () => {} });

    expect(dock.getState().activeTab).toBe("key-info");
    expect(
      host
        .querySelector('.doc-assistant-keyinfo__tab[data-tab="key-info"]')
        ?.classList
        .contains("is-active")
    ).toBe(true);

    dock.destroy();
    host.remove();
  });

  test("preserves visible double spaces in rendered key info text", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const dock = createKeyInfoDock(host, { onExport: () => {} });
    dock.setState({
      items: [
        {
          id: "1",
          type: "bold",
          text: "并不复杂  那它就是一个「真」问题",
          raw: "**并不复杂**  **那它就是一个「真」问题**",
          offset: 0,
          blockId: "b-1",
          blockSort: 0,
          order: 0
        }
      ]
    });

    const text = host.querySelector(".doc-assistant-keyinfo__text")?.textContent || "";
    expect(text).toBe("并不复杂\u00A0\u00A0那它就是一个「真」问题");
    expect(preserveVisibleSpaces("A  B")).toBe("A\u00A0\u00A0B");

    dock.destroy();
    host.remove();
  });

  test("keeps heading inline key info visible when title filter is off", () => {
    const items: KeyInfoItem[] = [
      {
        id: "h1-heading-0",
        type: "title",
        text: "标题",
        raw: "# 标题",
        offset: 0,
        blockId: "h1",
        blockSort: 0,
        order: 0
      },
      {
        id: "h1-inline-1",
        type: "highlight",
        text: "标题",
        raw: "==标题==",
        offset: 0,
        blockId: "h1",
        blockSort: 0,
        order: 1
      }
    ];

    expect(filterKeyInfoDockItems(items, ["title", "highlight"]).map((item) => item.type)).toEqual([
      "title"
    ]);
    expect(filterKeyInfoDockItems(items, ["highlight"]).map((item) => item.type)).toEqual([
      "highlight"
    ]);
  });

  test("toggles collapsed filters via more button and preserves hidden active filters", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const dock = createKeyInfoDock(host, { onExport: () => {} });
    dock.setState({
      items: [
        buildItem("1", "bold"),
        buildItem("2", "tag"),
        buildItem("3", "link"),
        buildItem("4", "ref")
      ],
      filter: ["tag", "link"]
    });

    const moreFilter = host.querySelector(
      ".doc-assistant-keyinfo__filter-toggle"
    ) as HTMLButtonElement | null;
    const tagFilter = host.querySelector(
      '.doc-assistant-keyinfo__filter[data-type="tag"]'
    ) as HTMLButtonElement | null;
    const linkFilter = host.querySelector(
      '.doc-assistant-keyinfo__filter[data-type="link"]'
    ) as HTMLButtonElement | null;
    const refFilter = host.querySelector(
      '.doc-assistant-keyinfo__filter[data-type="ref"]'
    ) as HTMLButtonElement | null;

    const rowTypes = () =>
      Array.from(host.querySelectorAll(".doc-assistant-keyinfo__row")).map(
        (row) => (row as HTMLDivElement).dataset.type
      );
    const filterOrder = () =>
      Array.from(host.querySelectorAll(".doc-assistant-keyinfo__filters > button")).map(
        (button) => {
          const element = button as HTMLButtonElement;
          return element.dataset.type || element.dataset.role || "";
        }
      );

    expect(moreFilter).not.toBeNull();
    expect(moreFilter?.getAttribute("aria-expanded")).toBe("false");
    expect(moreFilter?.classList.contains("is-active")).toBe(false);
    expect(moreFilter?.textContent?.replace(/\s+/g, "")).toBe("多更多");
    expect(filterOrder()).toEqual([
      "all",
      "title",
      "bold",
      "highlight",
      "remark",
      "italic",
      "underline",
      "more",
      "code",
      "link",
      "ref",
      "tag"
    ]);
    expect(tagFilter?.classList.contains("is-collapsed-filter")).toBe(true);
    expect(linkFilter?.classList.contains("is-collapsed-filter")).toBe(true);
    expect(refFilter?.classList.contains("is-collapsed-filter")).toBe(true);
    expect(tagFilter?.hidden).toBe(true);
    expect(linkFilter?.hidden).toBe(true);
    expect(refFilter?.hidden).toBe(true);
    expect(rowTypes()).toEqual(["tag", "link"]);

    moreFilter?.click();

    expect(moreFilter?.getAttribute("aria-expanded")).toBe("true");
    expect(moreFilter?.classList.contains("is-active")).toBe(true);
    expect(tagFilter?.classList.contains("is-collapsed-filter")).toBe(false);
    expect(linkFilter?.classList.contains("is-collapsed-filter")).toBe(false);
    expect(refFilter?.classList.contains("is-collapsed-filter")).toBe(false);
    expect(tagFilter?.hidden).toBe(false);
    expect(linkFilter?.hidden).toBe(false);
    expect(refFilter?.hidden).toBe(false);
    expect(tagFilter?.classList.contains("is-active")).toBe(true);
    expect(linkFilter?.classList.contains("is-active")).toBe(true);
    expect(refFilter?.classList.contains("is-active")).toBe(false);

    moreFilter?.click();

    expect(moreFilter?.getAttribute("aria-expanded")).toBe("false");
    expect(moreFilter?.classList.contains("is-active")).toBe(false);
    expect(tagFilter?.hidden).toBe(true);
    expect(linkFilter?.hidden).toBe(true);
    expect(refFilter?.hidden).toBe(true);
    expect(rowTypes()).toEqual(["tag", "link"]);

    moreFilter?.click();
    const allFilter = host.querySelector(
      '.doc-assistant-keyinfo__filter[data-type="all"]'
    ) as HTMLButtonElement | null;

    allFilter?.click();

    expect(tagFilter?.classList.contains("is-active")).toBe(true);
    expect(linkFilter?.classList.contains("is-active")).toBe(true);
    expect(refFilter?.classList.contains("is-active")).toBe(true);

    dock.destroy();
    host.remove();
  });

  test("shows loading spinner and blocks key info actions while loading a new document", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const onRefresh = vi.fn();
    const onCopy = vi.fn();
    const onExport = vi.fn();
    const onItemClick = vi.fn();
    const dock = createKeyInfoDock(host, { onRefresh, onCopy, onExport, onItemClick });

    dock.setState({
      items: [buildItem("1", "bold"), buildItem("2", "title")],
      loading: false,
      isRefreshing: false,
      scrollContextKey: "doc-a"
    });

    const row = host.querySelector(".doc-assistant-keyinfo__row") as HTMLDivElement | null;
    const refreshBtn = host.querySelector(
      ".doc-assistant-keyinfo__footer-btn--refresh"
    ) as HTMLButtonElement | null;
    const copyBtn = host.querySelector(
      ".doc-assistant-keyinfo__footer-btn--copy"
    ) as HTMLButtonElement | null;
    const exportBtn = host.querySelector(
      ".doc-assistant-keyinfo__footer-btn--export"
    ) as HTMLButtonElement | null;
    const boldFilter = host.querySelector(
      '.doc-assistant-keyinfo__filter[data-type="bold"]'
    ) as HTMLButtonElement | null;

    expect(row).toBeTruthy();
    expect(refreshBtn?.disabled).toBe(false);
    expect(copyBtn?.disabled).toBe(false);
    expect(exportBtn?.disabled).toBe(false);
    expect(boldFilter?.disabled).toBe(false);

    row!.click();
    refreshBtn!.click();
    copyBtn!.click();
    exportBtn!.click();

    expect(onItemClick).toHaveBeenCalledTimes(1);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onExport).toHaveBeenCalledTimes(1);

    dock.setState({
      loading: true,
      isRefreshing: true,
      scrollContextKey: "doc-b"
    });

    const loadingOverlay = host.querySelector(
      ".doc-assistant-keyinfo__loading-overlay"
    ) as HTMLDivElement | null;
    const loadingSpinner = host.querySelector(
      ".doc-assistant-keyinfo__loading-spinner"
    ) as HTMLSpanElement | null;
    const loadingRow = host.querySelector(".doc-assistant-keyinfo__row") as HTMLDivElement | null;

    expect(loadingOverlay?.classList.contains("is-visible")).toBe(true);
    expect(loadingSpinner).toBeTruthy();
    expect(refreshBtn?.disabled).toBe(true);
    expect(copyBtn?.disabled).toBe(true);
    expect(exportBtn?.disabled).toBe(true);
    expect(boldFilter?.disabled).toBe(true);
    expect(loadingRow?.classList.contains("is-clickable")).toBe(false);
    expect(loadingRow?.tabIndex).toBe(-1);

    loadingRow?.click();
    refreshBtn?.click();
    copyBtn?.click();
    exportBtn?.click();

    expect(onItemClick).toHaveBeenCalledTimes(1);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onExport).toHaveBeenCalledTimes(1);

    dock.setState({
      loading: false,
      isRefreshing: false,
      scrollContextKey: "doc-b"
    });

    expect(loadingOverlay?.classList.contains("is-visible")).toBe(false);
    expect(refreshBtn?.disabled).toBe(false);
    expect(copyBtn?.disabled).toBe(false);
    expect(exportBtn?.disabled).toBe(false);
    expect(boldFilter?.disabled).toBe(false);

    dock.destroy();
    host.remove();
  });

  test("does not render doc menu registration switches in dock doc-process tab", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const dock = createKeyInfoDock(host, { onExport: () => {} });
    dock.setState({
      activeTab: "doc-process",
      docActions: [
        {
          key: "insert-backlinks",
          label: "插入反链文档列表（去重）",
          icon: "iconList",
          group: "insert",
          groupLabel: "插入",
          disabled: false,
          menuRegistered: false,
          menuToggleDisabled: false
        }
      ]
    });

    expect(host.querySelector(".doc-assistant-keyinfo__action-switch")).toBeNull();
    expect(host.querySelector(".doc-assistant-keyinfo__menu-toggle-input")).toBeNull();
    expect(host.querySelector(".doc-assistant-keyinfo__menu-toggle-row")).toBeNull();

    dock.destroy();
    host.remove();
  });

  test("preserves collapsed group state across re-render and supports favorite and group drag reordering", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const onDocFavoriteActionReorder = vi.fn();
    const onDocActionReorder = vi.fn();
    const dock = createKeyInfoDock(host, {
      onExport: () => {},
      onDocFavoriteActionReorder,
      onDocActionReorder
    });

    const docActions = [
      {
        key: "insert-backlinks",
        label: "插入反链文档列表",
        icon: "iconList",
        group: "insert" as const,
        groupLabel: "插入",
        disabled: false,
        menuRegistered: false,
        menuToggleDisabled: false
      },
      {
        key: "insert-child-docs",
        label: "插入子文档列表",
        icon: "iconList",
        group: "insert" as const,
        groupLabel: "插入",
        disabled: false,
        menuRegistered: false,
        menuToggleDisabled: false
      }
    ];

    dock.setState({
      activeTab: "doc-process",
      docActions,
      favoriteActionKeys: ["insert-backlinks", "insert-child-docs"]
    });

    const favRows = host.querySelectorAll(
      '.doc-assistant-keyinfo__action-row[data-favorite-copy="true"]'
    ) as NodeListOf<HTMLDivElement>;
    expect(favRows).toHaveLength(2);
    const dragHandle = favRows[0].querySelector(".doc-assistant-keyinfo__action-drag-handle");
    const dragHandleSvg = dragHandle?.querySelector(".doc-assistant-keyinfo__action-drag-handle-icon");
    expect(dragHandle).not.toBeNull();
    expect(dragHandle?.textContent).toBe("");
    expect(dragHandleSvg?.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(dragHandleSvg?.querySelectorAll("circle")).toHaveLength(6);
    favRows[0].getBoundingClientRect = () =>
      ({ top: 0, height: 40, bottom: 40, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => {} } as DOMRect);

    const dataTransfer = {
      effectAllowed: "",
      setData: vi.fn(),
      getData: () => ""
    };
    favRows[1].dispatchEvent(Object.assign(new Event("dragstart", { bubbles: true }), { dataTransfer }));
    favRows[0].dispatchEvent(
      Object.assign(new Event("drop", { bubbles: true, cancelable: true }), {
        clientY: 5,
        dataTransfer
      })
    );
    favRows[1].dispatchEvent(new Event("dragend", { bubbles: true }));
    expect(onDocFavoriteActionReorder).toHaveBeenCalledWith([
      "insert-child-docs",
      "insert-backlinks"
    ]);

    const groupRows = host.querySelectorAll(
      '.doc-assistant-keyinfo__action-row[data-favorite-copy="false"]'
    ) as NodeListOf<HTMLDivElement>;
    expect(groupRows).toHaveLength(2);
    groupRows[0].getBoundingClientRect = () =>
      ({ top: 0, height: 40, bottom: 40, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => {} } as DOMRect);
    groupRows[1].dispatchEvent(Object.assign(new Event("dragstart", { bubbles: true }), { dataTransfer }));
    groupRows[0].dispatchEvent(
      Object.assign(new Event("drop", { bubbles: true, cancelable: true }), {
        clientY: 5,
        dataTransfer
      })
    );
    groupRows[1].dispatchEvent(new Event("dragend", { bubbles: true }));
    expect(onDocActionReorder).toHaveBeenCalledWith([
      "insert-child-docs",
      "insert-backlinks"
    ]);

    const insertToggle = host.querySelector(
      '.doc-assistant-keyinfo__action-separator[data-group-key="insert"] button'
    ) as HTMLButtonElement;
    insertToggle.click();
    expect(
      host.querySelectorAll('.doc-assistant-keyinfo__action-row[data-favorite-copy="false"]')
    ).toHaveLength(0);

    dock.setState({ docActions });
    expect(
      host.querySelectorAll('.doc-assistant-keyinfo__action-row[data-favorite-copy="false"]')
    ).toHaveLength(0);

    dock.destroy();
    host.remove();
  });
});
