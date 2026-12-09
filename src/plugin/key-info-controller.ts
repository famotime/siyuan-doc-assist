import { getActiveEditor, showMessage } from "siyuan";
import { DocMenuRegistrationState } from "@/core/doc-menu-registration-core";
import { DockTabKey } from "@/core/dock-panel-core";
import { createGenerationGuard } from "@/core/generation-guard-core";
import { buildKeyInfoMarkdown, KeyInfoFilter, KeyInfoItem } from "@/core/key-info-core";
import {
  buildKeyInfoControllerDockActionState,
  cloneKeyInfoDockFilter,
  createKeyInfoControllerDockCallbacks
} from "@/plugin/key-info-controller-dock";
import {
  buildKeyInfoRefreshFailureState,
  buildKeyInfoRefreshPendingState,
  buildKeyInfoRefreshSuccessState,
  buildKeyInfoUnavailableState,
  shouldSkipReadonlyStateSync
} from "@/plugin/key-info-controller-refresh";
import { createKeyInfoNavigation } from "@/plugin/key-info-navigation";
import { ActionConfig, ActionKey } from "@/plugin/actions";
import { ProtyleLike } from "@/plugin/doc-context";
import { buildCanvasFromKeyInfoItems, preprocessItemsForCanvas } from "@/services/canvas-generator";
import type { CanvasPluginLike } from "@/services/canvas-plugin-resolver";
import { DOC_ASSIST_ICON_ID } from "@/icons";
import { getDocReadonlyState } from "@/services/kernel";
import { getDocKeyInfo } from "@/services/key-info";
import { createKeyInfoDock, KeyInfoDockHandle } from "@/ui/key-info-dock";

type KeyInfoControllerDeps = {
  isMobile: () => boolean;
  getCurrentDocId: () => string;
  getCurrentProtyle: () => ProtyleLike | undefined;
  getKeyInfoFilter?: () => KeyInfoFilter | undefined;
  setKeyInfoFilter?: (filter: KeyInfoFilter) => Promise<void> | void;
  resolveDocId: (explicitId?: string, protyle?: ProtyleLike) => string;
  runAction: (action: ActionKey, explicitId?: string, protyle?: ProtyleLike) => Promise<void>;
  actions: () => ActionConfig[];
  getDocMenuRegistrationState: () => DocMenuRegistrationState;
  setAllDocMenuRegistration: (enabled: boolean) => Promise<void> | void;
  setSingleDocMenuRegistration: (key: ActionKey, enabled: boolean) => Promise<void> | void;
  setDocActionOrder: (order: ActionKey[]) => Promise<void> | void;
  resetDocActionOrder: () => Promise<void> | void;
  getDocFavoriteActionKeys: () => ActionKey[];
  setDocActionFavorite: (key: ActionKey, favorited: boolean) => Promise<void> | void;
  setDocFavoriteActionOrder: (order: ActionKey[]) => Promise<void> | void;
  resolveCanvasPlugin?: () => CanvasPluginLike | null;
  getStartupDocProcessTabEnabled?: () => boolean;
  getKeyInfoGroupByHeadingEnabled?: () => boolean;
};

export class KeyInfoController {
  private keyInfoDock?: KeyInfoDockHandle;
  // Refresh and readonly-sync each get their own guard: a completed refresh also
  // invalidates in-flight readonly syncs so a stale sync can never describe the
  // previous document after the dock has moved on.
  private readonly refreshGuard = createGenerationGuard();
  private readonly readonlySyncGuard = createGenerationGuard();
  private keyInfoDocId = "";
  private currentDocReadonly = false;
  private readonly runningDocActionCounts = new Map<ActionKey, number>();
  private readonly navigation = createKeyInfoNavigation();

  constructor(private readonly deps: KeyInfoControllerDeps) {}

  registerDock(plugin: { addDock: (config: unknown) => void }) {
    plugin.addDock({
      type: "doc-assistant-keyinfo",
      data: {},
      config: {
        title: "文档助手",
        icon: DOC_ASSIST_ICON_ID,
        position: "RightTop",
        size: {
          width: 320,
          height: null
        }
      },
      init: (dock: { element: HTMLElement }) => {
        // 自卫：官方流程保证 destroy 先于再 init，但若宿主未来出现
        // 「不销毁直接重建」路径，先清理旧实例防监听泄漏（审计 4.1）。
        if (this.keyInfoDock) {
          this.destroy();
        }
        const startupDocProcessTabEnabled = Boolean(
          this.deps.getStartupDocProcessTabEnabled?.()
        );
        const groupByHeadingEnabled = Boolean(
          this.deps.getKeyInfoGroupByHeadingEnabled?.()
        );
        this.keyInfoDock = createKeyInfoDock(
          dock.element,
          {
            ...createKeyInfoControllerDockCallbacks({
              deps: this.deps,
              onExport: () => this.exportKeyInfoMarkdown(),
              onCopy: () => {
                void this.copyKeyInfoMarkdown();
              },
              onGenerateCanvas: () => this.generateCanvas(),
              onRefresh: () => this.refresh(),
              onDocProcessActivate: () => this.syncCurrentDocReadonlyState(),
              onItemClick: (item) => {
                this.handleKeyInfoItemClick(item);
              }
            }),
            onFilterChange: (filter) => {
              void this.deps.setKeyInfoFilter?.(cloneKeyInfoDockFilter(filter) || []);
            }
          },
          { startupDocProcessTabEnabled, groupByHeadingEnabled }
        );
        const initialFilter = cloneKeyInfoDockFilter(this.deps.getKeyInfoFilter?.());
        if (initialFilter) {
          this.keyInfoDock.setState({ filter: initialFilter });
        }
        this.syncDocActions();
        const active = getActiveEditor()?.protyle as ProtyleLike | undefined;
        void this.refresh(undefined, active);
      },
      update: () => {
        void this.refresh();
      },
      destroy: () => {
        this.destroy();
      }
    });
  }

  setActiveTab(tab: DockTabKey) {
    if (!this.keyInfoDock) {
      return;
    }
    this.keyInfoDock.setState({ activeTab: tab });
    if (tab === "doc-process") {
      void this.syncCurrentDocReadonlyState();
    }
  }

  getActiveTab(): DockTabKey | undefined {
    return this.keyInfoDock?.getState().activeTab;
  }

  syncGroupByHeadingEnabled(enabled: boolean) {
    this.keyInfoDock?.setState({ groupByHeadingEnabled: Boolean(enabled) });
  }

  destroy() {
    this.refreshGuard.invalidateAll();
    this.readonlySyncGuard.invalidateAll();
    this.runningDocActionCounts.clear();
    this.navigation.destroy();
    this.keyInfoDock?.destroy();
    this.keyInfoDock = undefined;
  }

  setDocActionRunning(action: ActionKey, running: boolean) {
    const prevCount = this.runningDocActionCounts.get(action) || 0;
    if (running) {
      this.runningDocActionCounts.set(action, prevCount + 1);
    } else if (prevCount <= 1) {
      this.runningDocActionCounts.delete(action);
    } else {
      this.runningDocActionCounts.set(action, prevCount - 1);
    }
    this.keyInfoDock?.setState({
      runningDocActionKeys: Array.from(this.runningDocActionCounts.keys())
    });
  }

  syncDocActions() {
    if (!this.keyInfoDock) {
      return;
    }
    const registration = this.deps.getDocMenuRegistrationState();
    this.keyInfoDock.setState({
      ...buildKeyInfoControllerDockActionState({
        actions: this.deps.actions(),
        isMobile: this.deps.isMobile(),
        registration,
        favoriteActionKeys: this.deps.getDocFavoriteActionKeys(),
        docReadonly: this.currentDocReadonly
      }),
      runningDocActionKeys: Array.from(this.runningDocActionCounts.keys())
    });
  }

  getCurrentFilter(): KeyInfoFilter | undefined {
    return cloneKeyInfoDockFilter(this.keyInfoDock?.getState().filter) ||
      cloneKeyInfoDockFilter(this.deps.getKeyInfoFilter?.());
  }

  async refresh(explicitId?: string, protyle?: ProtyleLike) {
    if (!this.keyInfoDock) {
      return;
    }
    const docId = this.deps.resolveDocId(explicitId, protyle);
    if (!docId) {
      // No document context: clear document-scoped state so the dock does not
      // keep showing the previous document's readonly-derived action states.
      this.keyInfoDocId = "";
      this.currentDocReadonly = false;
      this.keyInfoDock.setState(buildKeyInfoUnavailableState());
      this.syncDocActions();
      return;
    }

    // Any readonly sync still in flight for the previous document is now stale.
    this.readonlySyncGuard.invalidateAll();
    const requestId = this.refreshGuard.begin();
    const currentState = this.keyInfoDock.getState();
    const currentDocId = this.keyInfoDocId;
    this.keyInfoDock.setState(
      buildKeyInfoRefreshPendingState({
        currentState,
        currentDocId,
        nextDocId: docId
      })
    );

    try {
      const activeProtyle = protyle || this.deps.getCurrentProtyle() || (getActiveEditor()?.protyle as ProtyleLike | undefined);
      const readonlyPromise = getDocReadonlyState(docId).catch(() => false);
      const data = await getDocKeyInfo(docId, activeProtyle);
      const isReadonly = await readonlyPromise;
      if (!this.refreshGuard.isCurrent(requestId) || !this.keyInfoDock) {
        return;
      }
      this.currentDocReadonly = isReadonly;
      this.syncDocActions();
      this.keyInfoDocId = docId;
      this.keyInfoDock.setState(
        buildKeyInfoRefreshSuccessState({
          currentState: this.keyInfoDock.getState(),
          currentDocId,
          nextDocId: docId,
          docTitle: data.docTitle,
          latestItems: data.items
        })
      );
    } catch (error: unknown) {
      if (!this.refreshGuard.isCurrent(requestId) || !this.keyInfoDock) {
        return;
      }
      this.currentDocReadonly = await getDocReadonlyState(docId).catch(() => false);
      if (!this.refreshGuard.isCurrent(requestId) || !this.keyInfoDock) {
        return;
      }
      this.syncDocActions();
      const message = error instanceof Error ? error.message : String(error);
      showMessage(`加载关键内容失败：${message}`, 7000, "error");
      this.keyInfoDock.setState(
        buildKeyInfoRefreshFailureState({
          currentState: this.keyInfoDock.getState(),
          currentDocId,
          nextDocId: docId
        })
      );
    }
  }

  private async syncCurrentDocReadonlyState(explicitId?: string, protyle?: ProtyleLike) {
    if (!this.keyInfoDock) {
      return;
    }
    const docId = this.deps.resolveDocId(explicitId, protyle);
    if (!docId) {
      return;
    }
    const requestId = this.readonlySyncGuard.begin();
    const readonly = await getDocReadonlyState(docId).catch(() => false);
    if (!this.readonlySyncGuard.isCurrent(requestId) || !this.keyInfoDock) {
      return;
    }
    if (shouldSkipReadonlyStateSync({
      currentDocId: this.keyInfoDocId,
      nextDocId: docId,
      currentReadonly: this.currentDocReadonly,
      nextReadonly: readonly
    })) {
      return;
    }
    this.currentDocReadonly = readonly;
    this.syncDocActions();
  }

  private handleKeyInfoItemClick(item: KeyInfoItem) {
    this.navigation.handleItemClick(item, () => {
      return this.deps.getCurrentProtyle() || (getActiveEditor()?.protyle as ProtyleLike | undefined);
    });
  }

  private async copyKeyInfoMarkdown() {
    if (!this.keyInfoDock) {
      return;
    }
    const items = this.keyInfoDock.getVisibleItems();
    if (!items.length) {
      showMessage("没有可复制的关键内容", 4000, "info");
      return;
    }

    const content = buildKeyInfoMarkdown(items);
    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        await navigator.clipboard.writeText(content);
        showMessage(`已复制 ${items.length} 条关键内容到剪贴板`, 5000, "info");
        return;
      }
      showMessage("复制关键内容失败：当前环境不支持剪贴板写入", 5000, "error");
    } catch (error) {
      console.warn("[doc-assist] Copy markdown to clipboard failed:", error);
      showMessage("复制关键内容失败", 5000, "error");
    }
  }

  private exportKeyInfoMarkdown() {
    if (!this.keyInfoDock) {
      return;
    }
    const items = this.keyInfoDock.getVisibleItems();
    if (!items.length) {
      showMessage("没有可导出的关键内容", 4000, "info");
      return;
    }

    const state = this.keyInfoDock.getState();
    const docTitle = state.docTitle || this.deps.getCurrentDocId() || "key-info";
    const content = buildKeyInfoMarkdown(items);
    const fileName = this.buildKeyInfoFileName(docTitle);
    this.triggerMarkdownDownload(fileName, content);
    showMessage(`已导出 ${items.length} 条关键内容`, 5000, "info");
  }

  private buildKeyInfoFileName(docTitle: string): string {
    const safeTitle = (docTitle || "key-info").replace(/[\\/:*?"<>|]/g, "_").trim();
    const base = safeTitle || "key-info";
    return `${base}-key-info.md`;
  }

  private triggerMarkdownDownload(fileName: string, content: string) {
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  private async generateCanvas() {
    if (!this.keyInfoDock) {
      return;
    }
    const items = this.keyInfoDock.getVisibleItems();
    if (!items.length) {
      showMessage("没有可生成Canvas的关键内容", 4000, "info");
      return;
    }

    const canvasPlugin = this.deps.resolveCanvasPlugin?.();
    if (!canvasPlugin?.openCanvasTab) {
      showMessage("请先安装 siyuan-canvas（无界）插件", 5000, "error");
      return;
    }

    const state = this.keyInfoDock.getState();
    const docTitle = state.docTitle || this.deps.getCurrentDocId() || "canvas";
    const processedItems = preprocessItemsForCanvas(items, docTitle);
    const canvasDoc = buildCanvasFromKeyInfoItems(processedItems, docTitle);
    await canvasPlugin.openCanvasTab({
      raw: JSON.stringify(canvasDoc),
      title: docTitle
    });
    showMessage("已生成Canvas", 3000, "info");
  }
}
