// Hàm thuần (không đụng tới DOM hay chrome.*) dùng chung cho background và giao diện.
import { EXTRA_COLUMNS } from "./csv";
import { LOCALES, makeT, resolveLocale } from "./i18n/core";
import type { Accent, Dict, Review, Word } from "./types";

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

// ---------- Kiểm tra dữ liệu nhập từ file (CSV / JSON) ----------
// File có thể do người dùng sửa tay hoặc tải từ nơi khác: mọi trường đều được ép kiểu, cắt ngắn, kiểm tra
// giới hạn trước khi vào sổ (background gọi các hàm này trong importWords).

export const IMPORT_LIMITS = { rows: 50_000, meaning: 2000, context: 2000, title: 300, url: 2000, count: 9999 } as const;
/** File nhập tối đa 20 MB (trang sổ kiểm tra trước khi đọc). */
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

/** Chuỗi đã gọn, cắt ở `max` ký tự. `cut` = true nếu bị cắt. */
export function clip(v: unknown, max: number): { text: string; cut: boolean } {
  const text = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
  return text.length > max ? { text: text.slice(0, max).trimEnd() + "…", cut: true } : { text, cut: false };
}

/** Chỉ giữ link http(s) hợp lệ (bỏ javascript:, data:, chrome-extension:…). */
export function safeHttpUrl(v: unknown, max: number = IMPORT_LIMITS.url): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s || s.length > max) return "";
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}

const MIN_DATE = Date.UTC(2000, 0, 1);
/** Mốc thời gian hợp lệ (từ năm 2000 tới hiện tại + 1 ngày); sai thì null. */
export function safeTime(v: unknown, now = Date.now()): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= MIN_DATE && n <= now + 86_400_000 ? Math.round(n) : null;
}

const int = (v: unknown, min: number, max: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};

/** Tiến độ ôn tập từ file: đủ trường, đúng kiểu, trong giới hạn; sai thì bỏ (từ coi như chưa ôn). */
export function safeReview(v: unknown, maxBox: number, now = Date.now()): Review | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const box = int(r.box, 0, maxBox);
  const due = typeof r.due === "number" && Number.isFinite(r.due) && r.due >= MIN_DATE && r.due < now + 20 * 365 * 86_400_000 ? Math.round(r.due) : null;
  if (box === null || due === null) return null;
  return { box, due, last: safeTime(r.last, now) ?? 0, reps: int(r.reps, 0, 100_000) ?? 0, lapses: int(r.lapses, 0, 100_000) ?? 0 };
}

/** Phiên âm / audio từ điển từ file: chỉ giữ chữ ngắn và link audio https. */
export function safeDict(v: unknown, now = Date.now()): Dict | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const d = v as Record<string, unknown>;
  const out: Dict = { found: d.found === true, checkedAt: safeTime(d.checkedAt, now) ?? now };
  const phonetic = clip(d.phonetic, 100).text;
  if (phonetic) out.phonetic = phonetic;
  for (const k of ["us", "uk", "au", "other"] as const) {
    const x = d[k] as Record<string, unknown> | undefined;
    if (!x || typeof x !== "object") continue;
    const audio = safeHttpUrl(x.audio, 500);
    const text = clip(x.text, 100).text;
    if (audio.startsWith("https:") || text) out[k] = { audio: audio.startsWith("https:") ? audio : "", text };
  }
  return out;
}

/** Số lần lưu: số nguyên 1…9999. */
export const safeCount = (v: unknown) => int(v, 1, IMPORT_LIMITS.count) ?? 1;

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
/**
 * Một ô CSV: trong ngoặc kép, "" cho dấu nháy. Ô bắt đầu bằng = + - @ (hoặc Tab / xuống dòng) được thêm dấu ' ở
 * đầu để Excel / Google Sheets không chạy nó như công thức (câu ngữ cảnh lấy từ trang web bất kỳ). Nhập lại thì
 * lib/csv.ts bỏ dấu ' này.
 */
export const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;
};

export function exportCsv(words: Word[], name = "export.fileName" as const) {
  const esc = csvCell;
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
  const esc = csvCell;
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
