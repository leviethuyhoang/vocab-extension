// Content script: gắn giao diện nổi (nút "+ Lưu từ", nút nổi, bảng mini, thông báo) vào mọi trang,
// trong Shadow DOM để CSS của trang web không làm vỡ giao diện và ngược lại.
// Tailwind + thiết kế chung. (WXT tự chép các khai báo @property của Tailwind ra <head> của trang,
// vì trình duyệt bỏ qua @property nằm trong Shadow DOM.)
import "@/assets/content.css";
import { mount, unmount } from "svelte";
import { readSelection } from "@/lib/content/selection";
import { setupTopLayer } from "@/lib/content/top-layer";
import FloatingUI from "./FloatingUI.svelte";

export default defineContentScript({
  matches: ["<all_urls>"],
  cssInjectionMode: "ui", // CSS của FloatingUI.svelte được chèn vào trong Shadow DOM
  async main(ctx) {
    let app: ReturnType<typeof mount> | null = null;
    let hostEl: HTMLElement | null = null;
    let showToast: ((text: string, ok: boolean) => void) | null = null;

    const ui = await createShadowRootUi(ctx, {
      name: "vocab-saver-ui",
      // Tự đặt vị trí (lớp phủ toàn màn hình trong top layer) thay cho "overlay" của WXT:
      // "overlay" chỉ là z-index trong <body>, dễ bị phần tử của trang che.
      position: "inline",
      anchor: () => document.documentElement,
      onMount(container, _shadow, shadowHost) {
        hostEl = shadowHost;
        // Không để phím gõ trong bảng mini kích hoạt phím tắt của trang (YouTube, Gmail…).
        for (const type of ["keydown", "keyup", "keypress"]) shadowHost.addEventListener(type, (e) => e.stopPropagation());
        app = mount(FloatingUI, {
          target: container,
          props: { host: shadowHost, registerToast: (fn: (text: string, ok: boolean) => void) => (showToast = fn) },
        });
        return app;
      },
      onRemove() {
        if (app) unmount(app);
      },
    });
    ui.mount();
    if (hostEl) setupTopLayer(hostEl);

    // Lệnh từ background: lấy chữ đang bôi đen (menu chuột phải, phím tắt), hiện thông báo.
    browser.runtime.onMessage.addListener((msg: any, _sender: unknown, sendResponse: (r: unknown) => void) => {
      if (msg?.type === "GET_SELECTION") {
        const data = readSelection(hostEl);
        if (data) {
          const { rect: _rect, ...rest } = data;
          sendResponse(rest);
        } else sendResponse(null);
      } else if (msg?.type === "SHOW_TOAST") {
        showToast?.(msg.text, msg.ok);
      }
      return false;
    });
  },
});
