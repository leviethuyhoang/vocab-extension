// Dữ liệu dùng chung cho giao diện: tự đồng bộ với chrome.storage.local, nên popup, sổ đầy đủ,
// trang ôn tập và bảng nổi trên trang luôn thấy cùng một dữ liệu (sửa ở đâu, nơi khác tự cập nhật).
// Chỉ ĐỌC ở đây; mọi thao tác GHI từ vựng đều gửi lên background (lib/messages.ts).
import { derived, writable } from "svelte/store";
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

/** Toàn bộ sổ từ vựng. */
export const words = storageStore<Word[]>("words", []);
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
