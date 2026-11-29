// Đọc chữ đang bôi đen trên trang web + câu chứa nó (làm ví dụ ngữ cảnh).
import type { SaveData } from "../types";
// Hằng số đặt ở đây (không import lib/words) để script nhẹ trên mọi trang không kéo theo từ điển i18n.
export const MAX_WORD_LEN = 100;

export interface Selected extends SaveData {
  word: string;
  context: string;
  rect: DOMRect;
}

/** Câu chứa từ được bôi đen (cắt theo dấu . ! ?, tối đa khoảng 300 ký tự). */
function getContext(sel: Selection, word: string): string {
  let el: Node | null = sel.anchorNode;
  if (el && el.nodeType !== Node.ELEMENT_NODE) el = el.parentElement;
  let block = el as HTMLElement | null;
  while (block && block !== document.body && getComputedStyle(block).display === "inline") block = block.parentElement;
  const text = (block?.innerText || "").replace(/\s+/g, " ").trim();
  const i = text.toLowerCase().indexOf(word.toLowerCase());
  if (i < 0) return text.slice(0, 200);

  const before = Math.max(text.lastIndexOf(". ", i), text.lastIndexOf("! ", i), text.lastIndexOf("? ", i));
  const start = before < 0 ? 0 : before + 2;
  const ends = [". ", "! ", "? "].map((s) => text.indexOf(s, i + word.length)).filter((x) => x >= 0);
  const end = ends.length ? Math.min(...ends) + 1 : text.length;
  let sentence = text.slice(start, end).trim();
  if (sentence.length > 300) {
    const offset = Math.max(0, i - start - 120);
    sentence = (offset > 0 ? "…" : "") + sentence.slice(offset, offset + 260) + "…";
  }
  return sentence;
}

/** Chữ đang bôi đen (bỏ qua chữ chọn bên trong giao diện của extension). */
export function readSelection(ownHost?: Element | null): Selected | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  if (ownHost && sel.anchorNode && ownHost.contains(sel.anchorNode)) return null;
  const word = sel.toString().replace(/\s+/g, " ").trim();
  if (!word || word.length > MAX_WORD_LEN) return null;
  return {
    word,
    context: getContext(sel, word),
    url: location.href,
    title: document.title,
    rect: sel.getRangeAt(0).getBoundingClientRect(),
  };
}

/** Trả lời background khi cần chữ đang bôi đen (menu chuột phải, phím tắt): bỏ toạ độ, giữ chữ + ngữ cảnh. */
export function selectionForMessage(host: HTMLElement | null) {
  const sel = readSelection(host);
  if (!sel) return null;
  const { rect: _rect, ...rest } = sel;
  return rest;
}

/** Cài đặt "Bôi đen là mở luôn thẻ tra từ" chỉ áp dụng cho từ / cụm ngắn. */
export const fitsAutoLookup = (sel: Selected) => sel.word.split(" ").length <= 4 && sel.word.length <= 40;

/** Chỗ đặt nút "Tra | Lưu từ": ngay dưới chữ bôi đen, sát đáy màn hình thì lên trên. */
export function pillPosition(rect: DOMRect) {
  return {
    left: Math.max(4, Math.min(rect.right, innerWidth - 150)),
    top: Math.max(4, rect.bottom + 34 > innerHeight ? rect.top - 32 : rect.bottom + 6),
  };
}
