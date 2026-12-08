// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  disposeFloatingWindowHostGlobals,
  openFloatingTextWindow
} from "@/services/floating-text/floating-window-adapter";

describe("floating-window-adapter close lifecycle safety", () => {
  const originalWindowRequire = (window as any).require;

  afterEach(() => {
    disposeFloatingWindowHostGlobals();
    (window as any).require = originalWindowRequire;
    vi.restoreAllMocks();
  });

  test("does not throw when closing an already destroyed BrowserWindow via IPC or host close", async () => {
    const winListeners = new Map<string, Array<(...args: any[]) => void>>();
    const webContentsListeners = new Map<string, Array<(...args: any[]) => void>>();
    const ipcListeners = new Map<string, Array<(...args: any[]) => void>>();

    let destroyed = false;
    const mockWin: any = {
      webContents: {
        id: 2,
        on: (event: string, cb: (...args: any[]) => void) => {
          const list = webContentsListeners.get(event) || [];
          list.push(cb);
          webContentsListeners.set(event, list);
        }
      },
      isDestroyed: vi.fn(() => destroyed),
      close: vi.fn(() => {
        throw new Error("Could not call remote method 'close'. Underlying error: TypeError: Object has been destroyed");
      }),
      getSize: vi.fn(() => {
        throw new Error("Object has been destroyed");
      }),
      show: vi.fn(),
      focus: vi.fn(),
      loadURL: vi.fn(),
      on: (event: string, cb: (...args: any[]) => void) => {
        const list = winListeners.get(event) || [];
        list.push(cb);
        winListeners.set(event, list);
      },
      once: (event: string, cb: (...args: any[]) => void) => {
        const list = winListeners.get(event) || [];
        list.push(cb);
        winListeners.set(event, list);
      }
    };

    const MockBrowserWindow = vi.fn(() => mockWin);

    (window as any).require = (mod: string) => {
      if (mod === "electron") {
        return {
          ipcRenderer: {
            removeAllListeners: (channel: string) => {
              ipcListeners.delete(channel);
            },
            on: (channel: string, cb: (...args: any[]) => void) => {
              const list = ipcListeners.get(channel) || [];
              list.push(cb);
              ipcListeners.set(channel, list);
            }
          }
        };
      }
      if (mod === "@electron/remote") {
        return {
          BrowserWindow: MockBrowserWindow,
          getCurrentWebContents: () => ({ id: 1 })
        };
      }
      return null;
    };

    await openFloatingTextWindow({
      title: "关闭异常防护测试",
      text: "测试内容"
    });

    // 1. 触发 webContents ipc-message 关闭（即使 close() 抛 Object has been destroyed 也不外溢）
    const ipcMsgHandlers = webContentsListeners.get("ipc-message") || [];
    expect(ipcMsgHandlers.length).toBeGreaterThan(0);
    expect(() => {
      for (const handler of ipcMsgHandlers) {
        handler({}, "siyuan-doc-assist-close-window");
      }
    }).not.toThrow();

    // 2. 触发宿主 __docAssistantHost.close()（即使 close() 抛错也不外溢）
    expect(() => {
      mockWin.__docAssistantHost.close();
    }).not.toThrow();

    // 3. 触发 ipcRenderer 关闭通道
    const ipcCloseHandlers = ipcListeners.get("siyuan-doc-assist-close-window") || [];
    expect(() => {
      for (const handler of ipcCloseHandlers) {
        handler({});
      }
    }).not.toThrow();

    // 4. 触发 win.on("close")（即使 getSize() 抛 Object has been destroyed 也不外溢）
    const closeHandlers = winListeners.get("close") || [];
    expect(() => {
      for (const handler of closeHandlers) {
        handler();
      }
    }).not.toThrow();

    // 5. 标记已销毁后再次触发，不应再调用 close()
    destroyed = true;
    const prevCallCount = mockWin.close.mock.calls.length;
    mockWin.__docAssistantHost.close();
    expect(mockWin.close).toHaveBeenCalledTimes(prevCallCount);
  });
});
