// Gửi lệnh lên background (nơi duy nhất ghi dữ liệu). Danh sách lệnh: xem entrypoints/background.ts.
import { makeT, resolveLocale } from "./i18n/core";
import type { Result } from "./types";

// Lỗi khi không liên lạc được background: dịch theo ngôn ngữ trình duyệt (lúc này không đọc được cài đặt).
const tr = makeT(resolveLocale());

export type Message = { type: string; [key: string]: unknown };

export async function send<T extends Result = Result>(msg: Message): Promise<T> {
  try {
    const res = (await chrome.runtime.sendMessage(msg)) as T | undefined;
    return res ?? ({ ok: false, error: tr("msg.noResponse") } as T);
  } catch (e) {
    const message = String((e as Error)?.message || e);
    return {
      ok: false,
      error: /port closed|Receiving end|context invalidated/i.test(message)
        ? tr("msg.reloadPage")
        : message,
    } as T;
  }
}

export interface SpeakResult extends Result {
  source?: "dictionary" | "tts" | "google";
  lang?: string;
  accent?: string;
  note?: string;
}

/** Nhờ background đọc một từ: ưu tiên file ghi âm từ điển, không có thì dùng giọng máy.
 *  `lang`: ngôn ngữ của đoạn chữ (vd. "vi" cho nghĩa tiếng Việt) để chọn đúng giọng; bỏ trống thì tự đoán. */
export const speak = (word: string, id?: string, lang?: string) => send<SpeakResult>({ type: "SPEAK", word, id, lang });

/** Mở một trang của extension trong tab mới (sổ đầy đủ, trang ôn tập…).
 *  Content script không có quyền chrome.tabs nên nhờ background mở hộ. */
export function openPage(path: string) {
  if (chrome.tabs?.create) return chrome.tabs.create({ url: chrome.runtime.getURL(path) }).then(() => ({ ok: true }) as Result);
  return send({ type: "OPEN_FULL", path });
}
