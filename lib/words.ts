// Hàm thuần (không đụng tới DOM hay chrome.*) dùng chung cho background và giao diện.
import { EXTRA_COLUMNS } from "./csv";
import { LOCALES, makeT, resolveLocale } from "./i18n/core";
import type { Accent, Word } from "./types";

export { MAX_WORD_LEN } from "./content/selection";
export const MAX_TAGS = 10;
export const MAX_TAG_LEN = 30;

export const normalize = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

/** Chỉ tra/dịch những gì trông giống tiếng Anh (chữ cái, dấu nháy, gạch nối, khoảng trắng). */
export const looksEnglish = (word: string) => /^[a-z][a-z' -]*$/i.test(word);

/** Số có dấu phân cách hàng nghìn. Trong component nên dùng $fmt.num (lib/i18n) để theo ngôn ngữ. */
export const fmt = (n: number) => n.toLocaleString(globalThis.document?.documentElement.lang || "vi-VN");

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export const isHttpUrl = (url?: string) => /^https?:\/\//i.test(url || "");

// ---------- Tag ----------

/** "ielts, #công việc" → ["ielts", "công việc"]: bỏ dấu #, gộp khoảng trắng, bỏ trùng (không phân biệt hoa thường). */
export function sanitizeTags(input: unknown): string[] {
  const list = Array.isArray(input) ? input : String(input ?? "").split(/[,;\n]/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const t = String(raw ?? "").trim().replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, MAX_TAG_LEN);
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

export const hasTag = (w: Word, tag: string) => (w.tags || []).some((t) => t.toLowerCase() === tag.toLowerCase());

/** Mỗi tag một màu cố định, tính từ tên tag (cùng tên luôn cùng màu). */
export function tagHue(tag: string): number {
  let h = 0;
  for (const ch of tag.toLowerCase()) h = (h * 31 + (ch.codePointAt(0) || 0)) % 360;
  return h;
}

/** Danh sách tag trong sổ kèm số từ, nhiều nhất lên trước. */
export function allTags(words: Word[]): { tag: string; count: number }[] {
  const map = new Map<string, { tag: string; count: number }>();
  for (const w of words) {
    for (const t of w.tags || []) {
      const cur = map.get(t.toLowerCase()) || { tag: t, count: 0 };
      cur.count++;
      map.set(t.toLowerCase(), cur);
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "vi"));
}

/** Tên hiển thị của tag theo khoá viết thường. */
export const tagName = (words: Word[], key: string) =>
  words.flatMap((w) => w.tags || []).find((t) => t.toLowerCase() === key) || key;

// ---------- Tìm kiếm ----------


/** Phiên âm IPA theo giọng đang chọn. */
export function phoneticOf(w: Word, accent: Accent = "us"): string {
  const d = w.dict;
  if (!d || !d.found) return "";
  return d[accent]?.text || d.phonetic || "";
}

/** Tách câu thành các đoạn, đánh dấu chỗ trùng với từ (để tô sáng hoặc che). */
export function splitByWord(text: string, word: string): { text: string; hit: boolean }[] {
  const parts: { text: string; hit: boolean }[] = [];
  const lower = text.toLowerCase();
  const target = word.toLowerCase();
  let i = 0;
  let j: number;
  while (target && (j = lower.indexOf(target, i)) >= 0) {
    if (j > i) parts.push({ text: text.slice(i, j), hit: false });
    parts.push({ text: text.slice(j, j + word.length), hit: true });
    i = j + word.length;
  }
  if (i < text.length) parts.push({ text: text.slice(i), hit: false });
  return parts;
}

// ---------- Xuất file ----------
// Tên cột và tên file theo ngôn ngữ của trang đang mở (<html lang>, do watchLang() gắn).
const pageT = () => makeT(resolveLocale(document.documentElement.lang));
const pageLocale = () => LOCALES[resolveLocale(document.documentElement.lang)].bcp47;

/** Ngày hôm nay theo giờ máy, dạng 2026-11-29 (dùng đặt tên file). */
export const today = () => new Date().toLocaleDateString("sv");

export function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Xuất / sao lưu sổ ra CSV (mở được bằng Excel, Google Sheets; nhập lại được bằng "Nhập CSV").
 * Các cột đầu dễ đọc (tên cột theo ngôn ngữ giao diện), sau đó là các cột sao lưu (lib/csv.ts EXTRA_COLUMNS):
 * tiến độ ôn tập, từ điển (dạng JSON trong ô), nguồn ảnh… để khôi phục sổ y như cũ.
 * Ảnh: lưu link gốc của ảnh (ảnh tự tải lên từ máy không có link nên không sao lưu được).
 */
export function exportCsv(words: Word[], name = "export.fileName" as const) {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const t = pageT();
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = (ms: number) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const rows = [[...t("export.csvHeader").split(","), ...EXTRA_COLUMNS]].concat(
    words.map((w) => {
      const img = w.image?.status === "ok" ? w.image.current : undefined;
      const link = img && /^https?:/i.test(img.src) ? img : undefined;
      return [
        w.word,
        w.meaning,
        (w.tags || []).join(", "),
        w.context,
        w.url,
        String(w.count || 1),
        date(w.createdAt),
        link?.src ?? "",
        w.title,
        w.lang ?? "",
        w.meaningAuto ? "true" : "",
        link?.credit ?? "",
        link?.page ?? "",
        link?.source ?? "",
        w.review ? JSON.stringify(w.review) : "",
        w.dict ? JSON.stringify(w.dict) : "",
      ];
    })
  );
  // BOM để Excel đọc đúng tiếng Việt.
  download(`${t(name)}-${today()}.csv`, "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n"), "text/csv");
}

/** File CSV mẫu để tự điền rồi "Nhập CSV": tiêu đề cột theo ngôn ngữ giao diện + vài dòng ví dụ.
 *  Chỉ cột "Từ" là bắt buộc; Tag cách nhau bằng dấu phẩy; Ảnh là link ảnh (https://…). */
export function csvTemplate() {
  const t = pageT();
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const head = t("export.csvHeader").split(",");
  const rows = [head, ...[t("export.templateRow1"), t("export.templateRow2"), t("export.templateRow3")].map((r) => r.split("|"))];
  download(`${t("export.templateName")}.csv`, "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n"), "text/csv");
}

export function shuffle<T>(list: T[]): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
