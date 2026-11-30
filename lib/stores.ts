// Dữ liệu dùng chung cho giao diện: tự đồng bộ với chrome.storage.local, nên popup, sổ đầy đủ,
// trang ôn tập và bảng nổi trên trang luôn thấy cùng một dữ liệu (sửa ở đâu, nơi khác tự cập nhật).
// Chỉ ĐỌC ở đây; mọi thao tác GHI từ vựng đều gửi lên background (lib/messages.ts).
import { derived, writable } from "svelte/store";
import { STATS_KEY, WORD_IDS_KEY, WORD_PREFIX, type WordStats } from "./word-keys";
import { apiState, type ApiState, type GoogleApi, type GoogleCheck } from "./google-check";
import type { Accent, Settings, Word } from "./types";

function storageStore<T>(key: string, fallback: T) {
  const store = writable<T>(fallback);
  const loaded = writable(false);
  chrome.storage.local.get(key).then((data) => {
    store.set((data[key] as T) ?? fallback);
    loaded.set(true);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[key]) store.set((changes[key].newValue as T) ?? fallback);
  });
  return { subscribe: store.subscribe, loaded: { subscribe: loaded.subscribe } };
}

/**
 * Toàn bộ sổ từ vựng, ghép từ các mục "w:<id>" theo thứ tự "wordIds" (xem lib/word-keys.ts).
 * Khi một từ đổi, Chrome chỉ báo đúng mục đó: cập nhật từ đó, các từ khác giữ nguyên (cùng object,
 * nên danh sách trên giao diện không phải vẽ lại cả bảng).
 */
function wordsStore() {
  const store = writable<Word[]>([]);
  const loaded = writable(false);
  let order: string[] = [];
  const map = new Map<string, Word>();
  let ready = false;
  let missed = false; // có thay đổi trong lúc đang tải lần đầu → tải lại cho chắc
  const publish = () => store.set(order.map((id) => map.get(id)).filter((w): w is Word => !!w));
  // Nhiều thay đổi đến dồn dập (vd. đang tải hàng nghìn ảnh, mỗi ảnh lưu xong là một thay đổi): gộp lại
  // thành một lần cập nhật mỗi khung hình, để giao diện không phải tính lại cả sổ sau từng thay đổi.
  let pending = false;
  const schedule = () => {
    if (pending) return;
    pending = true;
    const run = () => {
      pending = false;
      publish();
    };
    if (typeof requestAnimationFrame === "function" && typeof document !== "undefined" && !document.hidden) requestAnimationFrame(run);
    else setTimeout(run, 16);
  };

  async function reload() {
    const all = await chrome.storage.local.get(null);
    map.clear();
    if (Array.isArray(all[WORD_IDS_KEY])) {
      order = all[WORD_IDS_KEY] as string[];
      for (const id of order) if (all[WORD_PREFIX + id]) map.set(id, all[WORD_PREFIX + id] as Word);
    } else if (Array.isArray(all.words)) {
      // Sổ cũ chưa được background chuyển sang cách lưu mới (sẽ chuyển ngay; khi đó store tự cập nhật).
      order = (all.words as Word[]).map((w) => w.id);
      for (const w of all.words as Word[]) map.set(w.id, w);
    } else order = [];
    if (missed) {
      missed = false;
      return reload();
    }
    ready = true;
    publish();
    loaded.set(true);
  }
  reload();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    let dirty = false;
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (key === WORD_IDS_KEY) {
        order = Array.isArray(newValue) ? (newValue as string[]) : [];
        dirty = true;
      } else if (key.startsWith(WORD_PREFIX)) {
        const id = key.slice(WORD_PREFIX.length);
        if (newValue) map.set(id, newValue as Word);
        else map.delete(id);
        dirty = true;
      }
    }
    if (dirty && ready) schedule();
    else if (dirty) missed = true;
  });
  return { subscribe: store.subscribe, loaded: { subscribe: loaded.subscribe } };
}

/** Toàn bộ sổ từ vựng. */
export const words = wordsStore();
/** Tóm tắt nhỏ của sổ (tổng số từ) — cho nút nổi trên trang web, khỏi phải đọc cả sổ. */
export const wordStats = storageStore<WordStats>(STATS_KEY, { total: 0 });
/** Cài đặt (tốc độ đọc, giọng, theme, công tắc…). */
export const settings = storageStore<Settings>("settings", {});
/** Giọng đang chọn (Mỹ/Anh), dùng để hiện phiên âm đúng giọng. */
/** Kết quả kiểm tra Google API key gần nhất (background tự kiểm tra khi đổi key). */
export const googleCheck = storageStore<GoogleCheck | null>("googleCheck", null);
/** Trạng thái từng API Google với key đang lưu: nokey · unknown · ok · fail. */
export const googleApis = derived([settings, googleCheck], ([$s, $c]) =>
  Object.fromEntries((["translate", "tts", "stt"] as GoogleApi[]).map((a) => [a, apiState($s, $c, a)])) as Record<GoogleApi, ApiState>
);
export const accent = derived(settings, ($s): Accent => ($s.accent === "uk" ? "uk" : "us"));

// Các lần lưu cài đặt được xếp hàng chạy lần lượt: đổi nhanh nhiều cài đặt liên tiếp
// (vd. kéo tốc độ rồi đổi giọng ngay) thì lần sau không ghi đè mất lần trước.
let settingsQueue: Promise<unknown> = Promise.resolve();
export function updateSettings(changes: Partial<Settings>) {
  const run = settingsQueue.then(async () => {
    const { settings: cur = {} } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({ settings: { ...(cur as Settings), ...changes } });
  });
  settingsQueue = run.catch(() => {});
  return run;
}
