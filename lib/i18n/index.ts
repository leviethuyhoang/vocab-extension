// Đa ngôn ngữ cho giao diện Svelte: các store tự đổi theo cài đặt "Ngôn ngữ".
// Dùng trong component:  import { t } from "@/lib/i18n";  →  {$t("popup.review")}
// Ngoài component (file .ts):  get(t)("…")  hoặc nhận TFunction làm tham số.
import { derived } from "svelte/store";
import { settings } from "@/lib/stores";
import { languageName, translateTarget } from "@/lib/translate-langs";
import { formatDate, formatDateTime, formatNumber, LOCALES, makeT, resolveLocale, type Locale } from "./core";

export * from "./core";

/** Ngôn ngữ đang dùng (đã quy đổi "auto"). */
export const locale = derived(settings, ($s): Locale => resolveLocale($s.language));
/** Hàm dịch: $t("khoá", { tham số }). */
export const t = derived(locale, makeT);
/** Định dạng số / ngày theo ngôn ngữ đang dùng: $fmt.num(1234), $fmt.date(ms), $fmt.dateTime(ms). */
export const fmt = derived(locale, (l) => ({
  num: (n: number) => formatNumber(l, n),
  date: (v: number | Date, opts?: Intl.DateTimeFormatOptions) => formatDate(l, v, opts),
  dateTime: (v: number | Date) => formatDateTime(l, v),
}));

/** Tên ngôn ngữ đích của "Dịch sang", viết theo ngôn ngữ giao diện (vd. "Tiếng Việt" / "Vietnamese"). */
export const targetLangName = derived([settings, locale], ([$s, $l]) => languageName(translateTarget($s), LOCALES[$l].bcp47));

/** Gắn lang="vi|en" lên <html> (trình đọc màn hình, gạch nối, font…). */
export function watchLang(target: HTMLElement) {
  return locale.subscribe((l) => (target.lang = l));
}
