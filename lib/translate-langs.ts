// Ngôn ngữ đích khi tự dịch nghĩa (cài đặt "Dịch sang"). Từ gốc luôn là tiếng Anh.
// Mã theo chuẩn MyMemory (langpair=en|<mã>). Tên hiển thị lấy từ trình duyệt (Intl.DisplayNames)
// theo ngôn ngữ giao diện, nên không cần thêm vào từ điển i18n.
import type { Settings } from "./types";

export const TRANSLATE_TARGETS = ["vi", "zh-CN", "zh-TW", "ja", "ko", "th", "id", "fr", "de", "es", "pt", "it", "ru"] as const;
export type TranslateTarget = (typeof TRANSLATE_TARGETS)[number];

/** Ngôn ngữ đích đang chọn; mặc định tiếng Việt (giống trước khi có cài đặt này). */
export const translateTarget = (s: Pick<Settings, "translateTo">): TranslateTarget =>
  TRANSLATE_TARGETS.includes(s.translateTo as TranslateTarget) ? (s.translateTo as TranslateTarget) : "vi";

/** Tên ngôn ngữ viết theo ngôn ngữ giao diện, vd. ("ja", "vi") → "Tiếng Nhật", ("ja", "en") → "Japanese". */
export function languageName(code: string, uiLocale: string): string {
  try {
    const name = new Intl.DisplayNames([uiLocale], { type: "language" }).of(code) || code;
    return name.charAt(0).toLocaleUpperCase(uiLocale) + name.slice(1);
  } catch {
    return code;
  }
}
