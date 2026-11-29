// Tải ảnh minh hoạ của một từ để hiển thị (ảnh nằm trong IndexedDB của background).
// Hỏi background qua tin nhắn nên dùng được cả trong popup, trang sổ, ôn tập và bảng nổi trên trang web.
// Nhớ tạm theo id + phiên bản ảnh (word.image.v) để không tải lại khi danh sách vẽ lại.
import { send } from "./messages";
import type { Word } from "./types";

const cache = new Map<string, Promise<string | null>>();

export function loadImage(w: Pick<Word, "id" | "image">): Promise<string | null> {
  if (w.image?.status !== "ok") return Promise.resolve(null);
  const key = `${w.id}:${w.image.v ?? 0}`;
  let p = cache.get(key);
  if (!p) {
    p = send<{ ok: boolean; dataUrl?: string }>({ type: "GET_IMAGE", id: w.id }).then((r) => (r.ok && r.dataUrl) || null);
    cache.set(key, p);
    if (cache.size > 300) cache.delete(cache.keys().next().value!); // giữ bộ nhớ gọn
  }
  return p;
}
