// Đa ngôn ngữ — phần lõi, không phụ thuộc giao diện (dùng được cả trong background).
//
// Từ điển chia theo khu vực: lib/i18n/vi/*.ts là bản gốc (tiếng Việt), lib/i18n/en/*.ts là bản dịch.
// Bản dịch phải có ĐỦ mọi khoá của bản gốc (TypeScript báo lỗi nếu thiếu).
//  - Tham số: "Đã lưu {word}" + { word: "hello" }.
//  - Số ít / số nhiều (tiếng Anh): thêm khoá "<khoá>_one", dùng khi tham số n === 1.
//    Muốn hiện số đã định dạng (1.234 / 1,234) thì truyền thêm count: $fmt.num(n) và viết {count}.
// THÊM NGÔN NGỮ: tạo thư mục mới (vd. lib/i18n/ja) giống en/, rồi thêm vào LOCALES và DICTS bên dưới.
import vi from "./vi";
import en from "./en";

export type Locale = "vi" | "en";
export type LanguagePref = "auto" | Locale;
export type MessageKey = keyof typeof vi;
export type Params = Record<string, string | number>;
export type TFunction = (key: MessageKey, params?: Params) => string;

/** Tên ngôn ngữ viết bằng chính ngôn ngữ đó (hiện trong ô chọn Ngôn ngữ). */
export const LOCALES: Record<Locale, { name: string; bcp47: string }> = {
  vi: { name: "Tiếng Việt", bcp47: "vi-VN" },
  en: { name: "English", bcp47: "en-US" },
};

const DICTS: Record<Locale, Record<string, string>> = { vi, en };

/** "auto" → theo ngôn ngữ trình duyệt (tiếng Việt nếu trình duyệt là tiếng Việt, còn lại tiếng Anh). */
export function resolveLocale(pref?: string): Locale {
  if (pref && pref in LOCALES) return pref as Locale;
  const nav = (globalThis.navigator?.languages?.[0] || globalThis.navigator?.language || "vi").toLowerCase();
  const base = nav.split("-")[0] ?? "";
  return base in LOCALES ? (base as Locale) : "en";
}

export function translate(locale: Locale, key: MessageKey, params?: Params): string {
  const dict = DICTS[locale];
  let text = (params?.n === 1 && dict[`${key}_one`]) || dict[key] || DICTS.vi[key] || key;
  if (params) text = text.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m));
  return text;
}

export const makeT =
  (locale: Locale): TFunction =>
  (key, params) =>
    translate(locale, key, params);

/** Số theo ngôn ngữ: 1.234 (vi) / 1,234 (en). */
export const formatNumber = (locale: Locale, n: number) => n.toLocaleString(LOCALES[locale].bcp47);
/** Ngày theo ngôn ngữ: 29/11/2026 (vi) / 11/29/2026 (en). */
export const formatDate = (locale: Locale, t: number | Date, opts?: Intl.DateTimeFormatOptions) =>
  new Date(t).toLocaleDateString(LOCALES[locale].bcp47, opts);
export const formatDateTime = (locale: Locale, t: number | Date) => new Date(t).toLocaleString(LOCALES[locale].bcp47);
