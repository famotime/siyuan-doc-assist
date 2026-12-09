import {
  buildDefaultKeyInfoFilter,
  KeyInfoFilter,
  KeyInfoItem,
  keyInfoItemBadgeText
} from "@/core/key-info-core";
import {
  buildGroupedKeyInfoRows,
  GroupedKeyInfoRow,
  isKeyInfoGroupingActive
} from "@/core/key-info-grouping-core";
import { refreshDockHeadingColors } from "@/services/key-info-heading-color";
import {
  consumeKeyInfoListPostRenderAction,
  createKeyInfoListScrollState,
  setKeyInfoListLastKnownScroll,
  updateKeyInfoListScrollContext
} from "@/core/key-info-scroll-core";
import {
  createKeyInfoListScrollLock,
  getActiveKeyInfoListScrollLock,
  releaseKeyInfoListScrollLockOnUserScroll
} from "@/core/key-info-scroll-lock-core";
import type { KeyInfoListScrollLock } from "@/core/key-info-scroll-lock-core";
import {
  DockDocAction,
  DockTabKey,

  resolveInitialDockActiveTab,
  savePersistedDockActiveTab
} from "@/core/dock-panel-core";
import {
  buildKeyInfoDockRow,
  COLLAPSIBLE_FILTER_TYPES,
  createKeyInfoDockChrome,
  FILTER_TYPES,
  filterKeyInfoDockItems,
  formatKeyInfoDockText,
  preserveVisibleSpaces
} from "@/ui/key-info-dock-controls";
import { renderKeyInfoDockDocActions } from "@/ui/key-info-dock-doc-actions";
import {
  deriveKeyInfoDockRenderFlags,
  isKeyInfoDockFilterKeyActive,
  isKeyInfoDockTabActive

} from "@/ui/key-info-dock-state";
import type { KeyInfoDockStateSnapshot } from "@/ui/key-info-dock-state";

export type KeyInfoDockState = {
  docTitle: string;
  items: KeyInfoItem[];
  filter: KeyInfoFilter;
  filtersExpanded: boolean;
  loading: boolean;
  isRefreshing: boolean;
  emptyText: string;
  activeTab: DockTabKey;
  docMenuRegisterAll: boolean;
  docActions: DockDocAction[];
  favoriteActionKeys: string[];
  runningDocActionKeys: string[];
  scrollContextKey: string;
  groupByHeadingEnabled: boolean;
};

export type KeyInfoDockCallbacks = {
  onExport: () => void;
  onCopy?: () => void;
  onFloatSelectedText?: () => void;
  onGenerateCanvas?: () => void;
  onRefresh?: () => void;
  onDocProcessActivate?: () => void;
  onItemClick?: (item: KeyInfoItem) => void;
  onFilterChange?: (filter: KeyInfoFilter) => void;
  onDocActionClick?: (actionKey: string) => void | Promise<void>;
  onDocMenuToggleAll?: (enabled: boolean) => void;
  onDocActionMenuToggle?: (actionKey: string, enabled: boolean) => void;
  onDocActionReorder?: (order: string[]) => void;
  onDocActionOrderReset?: () => void;
  onDocActionFavoriteToggle?: (actionKey: string, favorited: boolean) => void;
  onDocFavoriteActionReorder?: (order: string[]) => void;
};

export type KeyInfoDockHandle = {
  setState: (next: Partial<KeyInfoDockState>) => void;
  getState: () => KeyInfoDockState;
  getVisibleItems: () => KeyInfoItem[];
  destroy: () => void;
};

const MOUSEDOWN_SELECTION_PRESERVED_ACTION_KEYS = new Set<string>([
  "merge-selected-list-blocks",
  "bold-selected-blocks",
  "highlight-selected-blocks",
  "remove-selected-spacing",
  "clean-emoji",
  "toggle-selected-punctuation",
  "delete-from-current-to-end",
  "delete-from-start-to-current",
  "select-from-start-to-current",
  "select-from-current-to-end"
]);

export type CreateKeyInfoDockOptions = {
  startupDocProcessTabEnabled?: boolean;
  initialActiveTab?: DockTabKey;
  groupByHeadingEnabled?: boolean;
};

const COLLAPSE_CHEVRON_DOWN_SVG =
  '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none"></path></svg>';

export function createKeyInfoDock(
  element: HTMLElement,
  callbacks: KeyInfoDockCallbacks,
  options?: CreateKeyInfoDockOptions
): KeyInfoDockHandle {
  const tabStorage = typeof localStorage !== "undefined" ? localStorage : null;
  const state: KeyInfoDockState = {
    docTitle: "",
    items: [],
    filter: buildDefaultKeyInfoFilter(),
    filtersExpanded: false,
    loading: false,
    isRefreshing: false,
    emptyText: "暂无关键内容",
    activeTab:
      options?.initialActiveTab ??
      resolveInitialDockActiveTab(tabStorage, options?.startupDocProcessTabEnabled),
    docMenuRegisterAll: false,
    docActions: [],
    favoriteActionKeys: [],
    runningDocActionKeys: [],
    scrollContextKey: "",
    groupByHeadingEnabled: Boolean(options?.groupByHeadingEnabled)
  };

  const {
    root,
    entryAnimationTimer,
    docTitle,
    loadingTag,
    meta,
    tabButtons,
    filterButtons,
    filterToggleButton,
    refreshButton,
    copyButton,
    exportButton,
    canvasButton,
    list,
    keyInfoPanel,
    keyInfoLoadingOverlay,
    docProcessPanel,
    docProcessList
  } = createKeyInfoDockChrome(element, {
    onTabSelect: (tab) => {
      setState({ activeTab: tab });
      savePersistedDockActiveTab(tabStorage, tab);
      if (tab === "doc-process") {
        callbacks.onDocProcessActivate?.();
      }
    },
    onFilterSelect: (filterKey) => {
      let nextFilter: KeyInfoFilter;
      if (filterKey === "all") {
        const isAllActive = state.filter.length >= FILTER_TYPES.length;
        nextFilter = isAllActive ? [] : [...FILTER_TYPES];
        setState({ filter: nextFilter });
        callbacks.onFilterChange?.([...nextFilter]);
        return;
      }
      const current = new Set(state.filter);
      if (current.has(filterKey)) {
        current.delete(filterKey);
      } else {
        current.add(filterKey);
      }
      nextFilter = Array.from(current);
      setState({ filter: nextFilter });
      callbacks.onFilterChange?.([...nextFilter]);
    },
    onFilterToggleExpanded: () => {
      setState({ filtersExpanded: !state.filtersExpanded });
    },
    onRefresh: () => callbacks.onRefresh?.(),
    onCopy: () => callbacks.onCopy?.(),
    onFloatSelectedText: () => callbacks.onFloatSelectedText?.(),
    onExport: () => callbacks.onExport(),
    onGenerateCanvas: () => callbacks.onGenerateCanvas?.(),
    onDocActionOrderReset: () => callbacks.onDocActionOrderReset?.()
  });

  let scrollLock: KeyInfoListScrollLock | null = null;
  let restoringScroll = false;
  let restoringScrollClearFrame: number | null = null;
  let scrollState = createKeyInfoListScrollState(state.scrollContextKey);
  const pendingRestoreFrames = new Set<number>();
  const pendingRestoreTimeouts = new Set<number>();

  const lockListScroll = (durationMs = 120) => {
    scrollLock = createKeyInfoListScrollLock(
      list.scrollTop,
      list.scrollLeft,
      performance.now(),
      durationMs
    );
  };

  const getLockedScroll = () => {
    const active = getActiveKeyInfoListScrollLock(scrollLock, performance.now());
    if (!active) {
      scrollLock = null;
      return null;
    }
    return active;
  };

  const releaseScrollLock = () => {
    scrollLock = null;
  };

  const scrollListTo = (top: number, left: number) => {
    let changed = false;
    if (list.scrollTop !== top) {
      list.scrollTop = top;
      changed = true;
    }
    if (list.scrollLeft !== left) {
      list.scrollLeft = left;
      changed = true;
    }
    if (!changed) {
      return;
    }
    // Mark the upcoming (async) scroll events as self-induced. Scroll events fire
    // before rAF callbacks in a rendering update, so cancelling any prior fallback
    // frame prevents an earlier scrollListTo from clearing the guard prematurely.
    restoringScroll = true;
    if (restoringScrollClearFrame !== null) {
      cancelAnimationFrame(restoringScrollClearFrame);
      pendingRestoreFrames.delete(restoringScrollClearFrame);
      restoringScrollClearFrame = null;
    }
    const frame = requestAnimationFrame(() => {
      pendingRestoreFrames.delete(frame);
      if (restoringScrollClearFrame === frame) {
        restoringScrollClearFrame = null;
      }
      restoringScroll = false;
    });
    restoringScrollClearFrame = frame;
    pendingRestoreFrames.add(frame);
  };

  const restoreListScroll = () => {
    const lock = getLockedScroll();
    scrollListTo(
      lock ? lock.top : scrollState.lastKnownTop,
      lock ? lock.left : scrollState.lastKnownLeft
    );
  };

  const scheduleRestoreScrollTimeout = (delayMs: number) => {
    const timer = window.setTimeout(() => {
      pendingRestoreTimeouts.delete(timer);
      restoreListScroll();
    }, delayMs);
    pendingRestoreTimeouts.add(timer);
  };

  const scheduleRestoreScrollFrame = () => {
    const frame = requestAnimationFrame(() => {
      pendingRestoreFrames.delete(frame);
      restoreListScroll();
    });
    pendingRestoreFrames.add(frame);
  };

  list.addEventListener("scroll", () => {
    // Consume one scroll event caused by a programmatic restore above.
    if (restoringScroll) {
      restoringScroll = false;
      return;
    }

    const activeLock = getLockedScroll();
    if (!activeLock) {
      scrollState = setKeyInfoListLastKnownScroll(
        scrollState,
        list.scrollTop,
        list.scrollLeft
      );
      return;
    }

    const nextLock = releaseKeyInfoListScrollLockOnUserScroll(
      activeLock,
      list.scrollTop,
      list.scrollLeft
    );
    if (!nextLock) {
      scrollLock = null;
      scrollState = setKeyInfoListLastKnownScroll(
        scrollState,
        list.scrollTop,
        list.scrollLeft
      );
      return;
    }

    restoreListScroll();
  });

  const releaseLockOnUserIntent = () => {
    const activeLock = getLockedScroll();
    if (!activeLock) {
      return;
    }
    releaseScrollLock();
  };

  list.addEventListener("wheel", releaseLockOnUserIntent, { passive: true });
  list.addEventListener("touchstart", releaseLockOnUserIntent, { passive: true });
  list.addEventListener("pointerdown", releaseLockOnUserIntent);
  list.addEventListener("keydown", (event) => {
    const key = event.key;
    if (
      key === "ArrowUp" ||
      key === "ArrowDown" ||
      key === "ArrowLeft" ||
      key === "ArrowRight" ||
      key === "PageUp" ||
      key === "PageDown" ||
      key === "Home" ||
      key === "End" ||
      key === " "
    ) {
      releaseLockOnUserIntent();
    }
  });

  const handleItemClick = callbacks.onItemClick ?
      (item: KeyInfoItem) => {
        lockListScroll();
        callbacks.onItemClick?.(item);
        scheduleRestoreScrollFrame();
        scheduleRestoreScrollTimeout(200);
      } :
    undefined;

  const updateFilterButtons = () => {
    filterButtons.forEach((button, key) => {
      const isActive = isKeyInfoDockFilterKeyActive(state.filter, key, FILTER_TYPES.length);
      const shouldCollapse = key !== "all" && COLLAPSIBLE_FILTER_TYPES.includes(key as KeyInfoItem["type"]);
      const isCollapsed = shouldCollapse && !state.filtersExpanded;
      button.hidden = isCollapsed;
      button.classList.toggle("is-collapsed-filter", isCollapsed);
      button.setAttribute("aria-hidden", isCollapsed ? "true" : "false");
      button.disabled = state.loading;
      if (isActive) {
        button.classList.add("is-active");
      } else {
        button.classList.remove("is-active");
      }
    });
    filterToggleButton.disabled = state.loading;
    filterToggleButton.setAttribute("aria-expanded", state.filtersExpanded ? "true" : "false");
    filterToggleButton.setAttribute("aria-pressed", state.filtersExpanded ? "true" : "false");
    filterToggleButton.classList.toggle("is-active", state.filtersExpanded);
  };

  const updateTabButtons = () => {
    tabButtons.forEach((button, key) => {
      if (isKeyInfoDockTabActive(state.activeTab, key)) {
        button.classList.add("is-active");
      } else {
        button.classList.remove("is-active");
      }
    });
  };

  const renderTabPanels = () => {
    const showKeyInfo = state.activeTab === "key-info";
    keyInfoPanel.classList.toggle("is-hidden", !showKeyInfo);
    docProcessPanel.classList.toggle("is-hidden", showKeyInfo);
  };

  const renderLoadingState = () => {
    list.setAttribute("aria-busy", state.loading ? "true" : "false");
    keyInfoPanel.classList.toggle("is-loading", state.loading);
    keyInfoLoadingOverlay.classList.toggle("is-visible", state.loading);
    keyInfoLoadingOverlay.setAttribute("aria-hidden", state.loading ? "false" : "true");
    refreshButton.disabled = state.loading;
    copyButton.disabled = state.loading;
    exportButton.disabled = state.loading;
    canvasButton.disabled = state.loading;
  };

  const renderDocActions = () => {
    renderKeyInfoDockDocActions({
      container: docProcessList,
      actions: state.docActions,
      onDocActionClick: callbacks.onDocActionClick,
      onDocActionsReorder: (next) => {
        setState({ docActions: next });
        callbacks.onDocActionReorder?.(next.map((action) => action.key));
      },
      favoriteActionKeys: state.favoriteActionKeys,
      runningActionKeys: state.runningDocActionKeys,
      onDocActionFavoriteToggle: callbacks.onDocActionFavoriteToggle,
      onFavoriteActionsReorder: (next) => {
        setState({ favoriteActionKeys: next });
        callbacks.onDocFavoriteActionReorder?.(next);
      },
      selectionPreservedActionKeys: MOUSEDOWN_SELECTION_PRESERVED_ACTION_KEYS
    });
  };

  docProcessPanel.addEventListener("pointerenter", () => {
    callbacks.onDocProcessActivate?.();
  });
  docProcessPanel.addEventListener("focusin", () => {
    callbacks.onDocProcessActivate?.();
  });

  const rowCache = new Map<string, HTMLDivElement>();
  const collapsedHeadingKeys = new Set<string>();
  let lastRenderIds: string[] = [];
  let lastRenderFilterSignature = "";
  let lastRenderLoading = state.loading;
  let lastRenderGroupingActive = false;

  const toggleHeadingCollapse = (collapseKey: string) => {
    if (!collapseKey) {
      return;
    }
    if (collapsedHeadingKeys.has(collapseKey)) {
      collapsedHeadingKeys.delete(collapseKey);
    } else {
      collapsedHeadingKeys.add(collapseKey);
    }
    renderList();
  };

  const updateRow = (
    row: HTMLDivElement,
    item: KeyInfoItem,
    onItemClick?: (item: KeyInfoItem) => void,
    groupedRow?: GroupedKeyInfoRow
  ) => {
    row.className = "doc-assistant-keyinfo__row";
    row.dataset.keyinfoId = item.id;
    row.dataset.type = item.type;
    if (item.type === "title") {
      row.dataset.headingLevel = String(item.headingLevel || 1);
    } else {
      row.removeAttribute("data-heading-level");
    }
    if (item.blockId) {
      row.dataset.blockId = item.blockId;
    } else {
      row.removeAttribute("data-block-id");
    }

    let badge = row.querySelector(".doc-assistant-keyinfo__badge") as HTMLSpanElement | null;
    let text = row.querySelector(".doc-assistant-keyinfo__text") as HTMLDivElement | null;
    if (!badge || !text) {
      row.replaceChildren();
      badge = document.createElement("span");
      badge.className = "doc-assistant-keyinfo__badge";
      text = document.createElement("div");
      text.className = "doc-assistant-keyinfo__text";
      row.appendChild(badge);
      row.appendChild(text);
    }

    let collapseBtn = row.querySelector(".doc-assistant-keyinfo__collapse-btn") as HTMLButtonElement | null;
    let collapseSpacer = row.querySelector(".doc-assistant-keyinfo__collapse-spacer") as HTMLSpanElement | null;
    let collapseCount = row.querySelector(".doc-assistant-keyinfo__collapse-count") as HTMLSpanElement | null;

    if (groupedRow) {
      row.classList.add("is-grouped");
      row.dataset.grouped = "true";
      row.style.setProperty("--keyinfo-indent", `${groupedRow.indentPx}px`);
      row.classList.toggle("is-collapsed", groupedRow.collapsed);

      if (groupedRow.isTitle && groupedRow.expandable) {
        if (collapseSpacer) {
          collapseSpacer.remove();
          collapseSpacer = null;
        }
        if (!collapseBtn) {
          collapseBtn = document.createElement("button");
          collapseBtn.type = "button";
          collapseBtn.className = "doc-assistant-keyinfo__collapse-btn";
          collapseBtn.innerHTML = COLLAPSE_CHEVRON_DOWN_SVG;
          row.insertBefore(collapseBtn, badge);
        }
        collapseBtn.classList.toggle("is-collapsed", groupedRow.collapsed);
        collapseBtn.setAttribute("aria-expanded", String(!groupedRow.collapsed));
        const toggleLabel = groupedRow.collapsed ? "展开下属关键内容" : "折叠下属关键内容";
        collapseBtn.setAttribute("aria-label", toggleLabel);
        collapseBtn.title = toggleLabel;
        collapseBtn.onmousedown = (event) => {
          event.preventDefault();
          event.stopPropagation();
        };
        collapseBtn.onclick = (event) => {
          event.stopPropagation();
          toggleHeadingCollapse(groupedRow.collapseKey);
        };
        collapseBtn.onkeydown = (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            toggleHeadingCollapse(groupedRow.collapseKey);
          }
        };
      } else if (groupedRow.isTitle) {
        if (collapseBtn) {
          collapseBtn.remove();
          collapseBtn = null;
        }
        if (!collapseSpacer) {
          collapseSpacer = document.createElement("span");
          collapseSpacer.className = "doc-assistant-keyinfo__collapse-spacer";
          collapseSpacer.setAttribute("aria-hidden", "true");
          row.insertBefore(collapseSpacer, badge);
        }
      } else {
        collapseBtn?.remove();
        collapseSpacer?.remove();
      }

      if (groupedRow.collapsed && groupedRow.hiddenCount > 0) {
        if (!collapseCount) {
          collapseCount = document.createElement("span");
          collapseCount.className = "doc-assistant-keyinfo__collapse-count";
          row.appendChild(collapseCount);
        }
        collapseCount.textContent = `+${groupedRow.hiddenCount}`;
        collapseCount.title = `已折叠 ${groupedRow.hiddenCount} 条内容`;
      } else {
        collapseCount?.remove();
      }
    } else {
      row.classList.remove("is-grouped", "is-collapsed");
      row.removeAttribute("data-grouped");
      row.style.removeProperty("--keyinfo-indent");
      collapseBtn?.remove();
      collapseSpacer?.remove();
      collapseCount?.remove();
    }

    badge.className = `doc-assistant-keyinfo__badge doc-assistant-keyinfo__badge--${item.type}`;
    badge.textContent = keyInfoItemBadgeText(item);
    const renderedText = formatKeyInfoDockText(item);
    text.textContent = preserveVisibleSpaces(renderedText);

    if (item.blockId && onItemClick) {
      row.classList.remove("is-disabled");
      row.classList.add("is-clickable");
      row.setAttribute("role", "button");
      row.setAttribute("aria-disabled", "false");
      row.tabIndex = 0;
      row.onmousedown = (event) => {
        event.preventDefault();
      };
      row.onclick = (event) => {
        if (
          event.target instanceof Element &&
          event.target.closest(".doc-assistant-keyinfo__collapse-btn")
        ) {
          return;
        }
        onItemClick(item);
      };
      row.onkeydown = (event) => {
        if (
          event.target instanceof Element &&
          event.target.closest(".doc-assistant-keyinfo__collapse-btn")
        ) {
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onItemClick(item);
        }
      };
    } else {
      row.classList.remove("is-clickable");
      row.classList.add("is-disabled");
      row.removeAttribute("role");
      row.setAttribute("aria-disabled", "true");
      row.tabIndex = -1;
      row.onclick = null;
      row.onkeydown = null;
      row.onmousedown = null;
    }
  };

  const getFilterSignature = () => state.filter.slice().sort().join("|");

  const applyPostRenderScroll = () => {
    const postRender = consumeKeyInfoListPostRenderAction(scrollState);
    scrollState = postRender.nextState;
    if (postRender.action.type === "reset") {
      scrollListTo(0, 0);
      return;
    }
    scheduleRestoreScrollFrame();
    scheduleRestoreScrollTimeout(80);
  };

  const renderList = () => {
    refreshDockHeadingColors(root, root.ownerDocument || document);
    const visible = filterKeyInfoDockItems(state.items, state.filter);
    const groupingActive = isKeyInfoGroupingActive({
      enabled: state.groupByHeadingEnabled,
      filter: state.filter
    });
    if (state.loading && !visible.length) {
      list.replaceChildren();
      const empty = document.createElement("div");
      empty.className = "doc-assistant-keyinfo__empty ft__secondary";
      empty.textContent = "加载中...";
      list.appendChild(empty);
      rowCache.clear();
      lastRenderIds = [];
      lastRenderFilterSignature = getFilterSignature();
      lastRenderLoading = state.loading;
      lastRenderGroupingActive = groupingActive;
      applyPostRenderScroll();
      return;
    }

    if (!visible.length) {
      list.replaceChildren();
      const empty = document.createElement("div");
      empty.className = "doc-assistant-keyinfo__empty ft__secondary";
      empty.textContent = state.emptyText || "暂无关键内容";
      list.appendChild(empty);
      rowCache.clear();
      lastRenderIds = [];
      lastRenderFilterSignature = getFilterSignature();
      lastRenderLoading = state.loading;
      lastRenderGroupingActive = groupingActive;
      applyPostRenderScroll();
      return;
    }

    const filterSignature = getFilterSignature();
    const canAppend =
      !groupingActive &&
      !lastRenderGroupingActive &&
      lastRenderIds.length > 0 &&
      filterSignature === lastRenderFilterSignature &&
      state.loading === lastRenderLoading &&
      visible.length >= lastRenderIds.length &&
      lastRenderIds.every((id, index) => visible[index]?.id === id);

    if (canAppend) {
      for (let i = lastRenderIds.length; i < visible.length; i += 1) {
        const item = visible[i];
        if (!item) {
          continue;
        }
        let row = rowCache.get(item.id);
        if (!row) {
          row = buildKeyInfoDockRow(item);
          updateRow(row, item, handleItemClick);
          rowCache.set(item.id, row);
        }
        list.appendChild(row);
      }
      lastRenderIds = visible.map((item) => item.id);
      lastRenderFilterSignature = filterSignature;
      lastRenderLoading = state.loading;
      lastRenderGroupingActive = groupingActive;
      applyPostRenderScroll();
      return;
    }

    const renderEntries: Array<{ item: KeyInfoItem; groupedRow?: GroupedKeyInfoRow }> = [];
    if (groupingActive) {
      buildGroupedKeyInfoRows(visible, collapsedHeadingKeys).forEach((groupedRow) => {
        renderEntries.push({
          item: groupedRow.item,
          groupedRow
        });
      });
    } else {
      visible.forEach((item) => {
        renderEntries.push({ item });
      });
    }

    const fragment = document.createDocumentFragment();
    const activeIds = new Set<string>();
    renderEntries.forEach(({ item, groupedRow }) => {
      activeIds.add(item.id);
      let row = rowCache.get(item.id);
      if (!row) {
        row = buildKeyInfoDockRow(item);
        rowCache.set(item.id, row);
      }
      updateRow(row, item, state.loading ? undefined : handleItemClick, groupedRow);
      fragment.appendChild(row);
    });

    rowCache.forEach((row, id) => {
      if (!activeIds.has(id)) {
        rowCache.delete(id);
        if (row.parentElement === list) {
          row.remove();
        }
      }
    });

    list.replaceChildren(fragment);
    lastRenderIds = renderEntries.map((entry) => entry.item.id);
    lastRenderFilterSignature = filterSignature;
    lastRenderLoading = state.loading;
    lastRenderGroupingActive = groupingActive;
    applyPostRenderScroll();
  };

  const renderHeader = () => {
    docTitle.textContent = state.docTitle || "未选择文档";
    loadingTag.textContent = state.isRefreshing ? "加载中..." : "";
    if (state.isRefreshing) {
      loadingTag.classList.add("is-visible");
    } else {
      loadingTag.classList.remove("is-visible");
    }
    if (state.activeTab === "key-info") {
      const visibleCount = filterKeyInfoDockItems(state.items, state.filter).length;
      meta.textContent = `关键内容 ${state.items.length} · 当前筛选 ${visibleCount}`;
      return;
    }
    const registeredCount = state.docActions.filter((action) => action.menuRegistered).length;
    const favoriteCount = state.favoriteActionKeys.filter((key) =>
      state.docActions.some((action) => action.key === key)
    ).length;
    meta.textContent = `文档命令 ${state.docActions.length} · 收藏 ${favoriteCount} · 已注册 ${registeredCount}`;
  };

  const setState = (next: Partial<KeyInfoDockState>) => {
    const prevState: KeyInfoDockStateSnapshot = {
      items: state.items,
      filter: state.filter,
      loading: state.loading,
      emptyText: state.emptyText,
      activeTab: state.activeTab,
      docMenuRegisterAll: state.docMenuRegisterAll,
      docActions: state.docActions,
      favoriteActionKeys: state.favoriteActionKeys,
      runningDocActionKeys: state.runningDocActionKeys,
      scrollContextKey: state.scrollContextKey,
      groupByHeadingEnabled: state.groupByHeadingEnabled
    };
    Object.assign(state, next);
    const renderFlags = deriveKeyInfoDockRenderFlags(prevState, state);
    scrollState = updateKeyInfoListScrollContext(scrollState, state.scrollContextKey);
    if (renderFlags.scrollContextChanged) {
      scrollLock = null;
      collapsedHeadingKeys.clear();
    }
    if (!state.groupByHeadingEnabled) {
      collapsedHeadingKeys.clear();
    }
    renderHeader();
    renderLoadingState();
    updateFilterButtons();
    updateTabButtons();
    renderTabPanels();
    if (renderFlags.renderDocActions) {
      renderDocActions();
    }
    if (renderFlags.renderList) {
      renderList();
    }
  };

  const doc = root.ownerDocument || document;
  refreshDockHeadingColors(root, doc);
  let themeObserver: MutationObserver | null = null;
  if (typeof MutationObserver !== "undefined" && doc.documentElement) {
    themeObserver = new MutationObserver(() => {
      refreshDockHeadingColors(root, doc);
    });
    themeObserver.observe(doc.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme-mode", "class"]
    });
    if (doc.body) {
      themeObserver.observe(doc.body, {
        attributes: true,
        attributeFilter: ["data-theme-mode", "class"]
      });
    }
  }

  updateFilterButtons();
  updateTabButtons();
  renderTabPanels();
  renderHeader();
  renderLoadingState();
  renderList();
  renderDocActions();

  if (state.activeTab === "doc-process") {
    callbacks.onDocProcessActivate?.();
  }

  return {
    setState,
    getState: () => ({ ...state }),
    getVisibleItems: () => filterKeyInfoDockItems(state.items, state.filter),
    destroy: () => {
      themeObserver?.disconnect();
      clearTimeout(entryAnimationTimer);
      pendingRestoreFrames.forEach((frame) => cancelAnimationFrame(frame));
      pendingRestoreFrames.clear();
      pendingRestoreTimeouts.forEach((timer) => clearTimeout(timer));
      pendingRestoreTimeouts.clear();
      element.replaceChildren();
    }
  };
}
