// Đọc/ghi sổ từ vựng trong chrome.storage.local (chỉ background dùng file này).
import type { Settings, Word } from "../types";

const KEY = "words";

// Xếp hàng các thao tác ghi để không bị mất dữ liệu khi lưu nhiều từ cùng lúc.
let queue: Promise<unknown> = Promise.resolve();
export function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn);
  queue = p.catch(() => {});
  return p;
}

export async function getWords(): Promise<Word[]> {
  const { [KEY]: words = [] } = await chrome.storage.local.get(KEY);
  return words as Word[];
}

export const setWords = (words: Word[]) => chrome.storage.local.set({ [KEY]: words });

export async function getSettings(): Promise<Settings> {
  const { settings = {} } = await chrome.storage.local.get("settings");
  return settings as Settings;
}
