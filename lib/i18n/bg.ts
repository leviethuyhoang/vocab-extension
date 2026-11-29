// Đa ngôn ngữ cho background (service worker): thông báo lỗi, menu chuột phải, thông báo trên trang.
// Không dùng store Svelte; đọc ngôn ngữ từ cài đặt và tự cập nhật khi người dùng đổi.
import { makeT, resolveLocale, type Locale, type MessageKey, type Params } from "./core";

let current: Locale = resolveLocale();
const listeners: Array<(l: Locale) => void> = [];

function set(pref?: string) {
  const next = resolveLocale(pref);
  if (next === current) return;
  current = next;
  listeners.forEach((f) => f(next));
}

chrome.storage.local.get("settings").then(({ settings }) => set((settings as { language?: string } | undefined)?.language));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) set((changes.settings.newValue as { language?: string } | undefined)?.language);
});

/** Dịch theo ngôn ngữ người dùng đang chọn. */
export const tr = (key: MessageKey, params?: Params) => makeT(current)(key, params);
export const currentLocale = () => current;
/** Gọi lại khi đổi ngôn ngữ (vd. cập nhật chữ của menu chuột phải). */
export const onLocaleChange = (f: (l: Locale) => void) => listeners.push(f);
