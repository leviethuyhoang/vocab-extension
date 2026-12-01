// Bảng nổi ĐẦY ĐỦ trên trang web (Svelte + Tailwind: form thêm từ, danh sách, thẻ tra từ, thông báo…).
// Không nạp sẵn: script nhẹ (entrypoints/content/index.ts) chỉ import file này khi người dùng thật sự cần
// (bấm nút nổi, "Tra", "Lưu từ", phím tắt…), rồi trao lại việc đang làm dở qua `initial`.
// Chạy trong cùng "isolated world" với content script nên dùng được chrome.* như content script.
import css from "@/assets/content.css?inline";
import { mount } from "svelte";
import { selectionForMessage } from "@/lib/content/selection";
import { setupTopLayer } from "@/lib/content/top-layer";
import { runPetCommand, type PetCommand } from "@/lib/content/fab";
import FloatingUI, { type InitialAction } from "./content/FloatingUI.svelte";

declare global {
  // eslint-disable-next-line no-var
  var __vocabUiStart: ((initial: InitialAction | null) => void) | undefined;
}

export default defineUnlistedScript(() => {
  globalThis.__vocabUiStart = (initial) => {
    globalThis.__vocabUiStart = undefined; // chỉ gắn một lần

    // Trình duyệt bỏ qua @property nằm trong Shadow DOM (Tailwind dùng cho shadow, ring, transform…):
    // chép riêng chúng ra <head> của trang. Chỉ khai báo thuộc tính tuỳ biến, không ảnh hưởng giao diện trang.
    const props = css.match(/@property[^{]+\{[^}]*\}/g);
    if (props && !document.getElementById("vocab-saver-props")) {
      const s = document.createElement("style");
      s.id = "vocab-saver-props";
      s.textContent = props.join("\n");
      (document.head || document.documentElement).append(s);
    }

    const host = document.createElement("vocab-saver-ui");
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = css;
    const container = document.createElement("div");
    shadow.append(style, container);
    document.documentElement.append(host);
    // Không để phím gõ trong bảng mini kích hoạt phím tắt của trang (YouTube, Gmail…).
    for (const type of ["keydown", "keyup", "keypress"]) host.addEventListener(type, (e) => e.stopPropagation());
    setupTopLayer(host);

    let showToast: ((text: string, ok: boolean) => void) | null = null;
    mount(FloatingUI, {
      target: container,
      props: { host, initial, registerToast: (fn: (text: string, ok: boolean) => void) => (showToast = fn) },
    });

    // Lệnh từ background: lấy chữ đang bôi đen (menu chuột phải, phím tắt), hiện thông báo.
    chrome.runtime.onMessage.addListener((msg: { type?: string; text?: string; ok?: boolean }, _sender, sendResponse) => {
      if (msg?.type === "GET_SELECTION") sendResponse(selectionForMessage(host));
      else if (msg?.type === "PET_CTRL") sendResponse({ ok: runPetCommand(msg as unknown as PetCommand) }); // Pet Lab
      else if (msg?.type === "SHOW_TOAST") {
        showToast?.(String(msg.text || ""), msg.ok !== false);
      }
      return false;
    });
  };
});
