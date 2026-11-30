// Đọc file CSV để nhập từ vào sổ (trang sổ dùng; kết quả gửi cho background qua lệnh IMPORT).
//
// - Chấp nhận dấu phân cách "," ";" hoặc Tab (Excel tiếng Việt thường lưu CSV bằng ";"), có/không BOM,
//   ô trong ngoặc kép (kể cả xuống dòng và "" bên trong).
// - Dòng đầu là tiêu đề cột; tên cột nhận cả tiếng Việt lẫn tiếng Anh, không phân biệt dấu / hoa thường
//   (đúng với file "Xuất CSV" của chính extension). Không nhận ra tiêu đề nào thì coi cột 1 = từ, cột 2 = nghĩa.
import { fold } from "./search";

/** Các cột sao lưu thêm (tên tiếng Anh cố định, nằm sau các cột dễ đọc): đủ để khôi phục sổ y như cũ. */
export const EXTRA_COLUMNS = ["title", "lang", "meaningAuto", "imageCredit", "imagePage", "imageSource", "review", "dict"] as const;

type Field = "word" | "meaning" | "tags" | "context" | "url" | "count" | "createdAt" | "image" | (typeof EXTRA_COLUMNS)[number];
/** Một dòng CSV đã đọc, theo đúng dạng lệnh IMPORT của background nhận (giống bản ghi Word). */
export type CsvWord = Record<string, unknown> & { word: string };

/** Tên cột → trường (đã bỏ dấu, chữ thường, bỏ khoảng trắng / gạch). */
const ALIASES: Record<string, Field> = {};
const add = (field: Field, names: string[]) => names.forEach((n) => (ALIASES[key(n)] = field));
function key(s: string) {
  return fold(s).replace(/[\s_\-.]/g, "");
}
add("word", ["word", "từ", "từ vựng", "term", "vocabulary", "vocab"]);
add("meaning", ["meaning", "nghĩa", "định nghĩa", "definition", "translation", "bản dịch", "dịch"]);
add("tags", ["tags", "tag", "nhãn", "labels", "label"]);
add("context", ["context", "ngữ cảnh", "câu", "câu ví dụ", "ví dụ", "example", "sentence"]);
add("url", ["url", "link", "nguồn", "source", "trang"]);
add("count", ["count", "số lần lưu", "số lần", "times saved", "times"]);
add("createdAt", ["createdat", "ngày lưu", "ngày", "date", "saved on", "added", "ngày thêm"]);
add("image", ["image", "imageurl", "ảnh", "hình", "hình ảnh", "link ảnh", "picture", "photo"]);
EXTRA_COLUMNS.forEach((c) => add(c, [c]));

/** Tách file CSV thành các dòng / ô. */
export function parseCsv(text: string): string[][] {
  text = text.replace(/^﻿/, "");
  const delim = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') (cell += '"'), i++;
        else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delim) row.push(cell), (cell = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell), rows.push(row), (row = []), (cell = "");
    } else cell += c;
  }
  if (cell !== "" || row.length) row.push(cell), rows.push(row);
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

/** Dấu phân cách xuất hiện nhiều nhất ở dòng đầu (ngoài ngoặc kép). */
function detectDelimiter(text: string) {
  const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === "\n" || c === "\r")) break;
    else if (!quoted && c in counts) counts[c]!++;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]![1] ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0]![0] : ",";
}

/** Ngày dạng "2026-11-30 14:05", ISO, hoặc "30/11/2026" (kiểu Việt Nam: ngày trước tháng). */
function parseDate(s: string): number | undefined {
  s = s.trim();
  if (!s) return undefined;
  const vn = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  const p = vn ? [vn[3], vn[2], vn[1], vn[4], vn[5], vn[6]] : iso ? iso.slice(1) : null;
  if (!p) return undefined;
  const [y, mo, d, h, mi, se] = p.map((x) => +(x ?? 0)) as [number, number, number, number, number, number];
  const date = new Date(y, mo - 1, d, h, mi, se);
  // Ngày không có thật (31/02, 13/13…) thì Date tự "lăn" sang ngày khác: coi như không có ngày.
  const real = date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d && h < 24 && mi < 60 && se < 60;
  return real ? date.getTime() : undefined;
}

/** Bỏ dấu ' mà "Xuất CSV" thêm trước ô bắt đầu bằng = + - @ (chống Excel chạy công thức). */
const unguard = (v: string) => (/^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v);

/** File bị lưu sai mã hoá (Excel "CSV" kiểu cũ, không phải UTF-8) thì chữ có dấu thành ký tự �. */
export const looksMisencoded = (text: string) => text.includes("\uFFFD");

/** CSV → danh sách từ để nhập. Trả về null nếu file không có dòng dữ liệu nào. */
export function csvToWords(text: string): CsvWord[] | null {
  const rows = parseCsv(text);
  if (!rows.length) return null;
  const head = rows[0]!.map((h) => ALIASES[key(h)]);
  const hasHeader = head.includes("word");
  const cols: (Field | undefined)[] = hasHeader ? head : ["word", "meaning", "tags", "context", "url", "count", "createdAt", "image"];
  const out: CsvWord[] = [];
  for (const r of hasHeader ? rows.slice(1) : rows) {
    const cell: Partial<Record<Field, string>> = {};
    cols.forEach((field, i) => {
      const v = unguard((r[i] ?? "").trim());
      if (field && v) cell[field] = v;
    });
    if (!cell.word) continue;
    const w: CsvWord = { word: cell.word };
    if (cell.meaning) w.meaning = cell.meaning;
    if (cell.tags) w.tags = cell.tags.split(/[,;|]/).map((x) => x.trim()).filter(Boolean);
    if (cell.context) w.context = cell.context;
    if (cell.url) w.url = cell.url;
    if (cell.title) w.title = cell.title;
    if (cell.lang) w.lang = cell.lang;
    if (cell.count) w.count = cell.count;
    const at = cell.createdAt && parseDate(cell.createdAt);
    if (at) w.createdAt = at;
    if (cell.meaningAuto) w.meaningAuto = /^(true|1|yes|x)$/i.test(cell.meaningAuto);
    const review = json(cell.review);
    if (review) w.review = review;
    const dict = json(cell.dict);
    if (dict) w.dict = dict;
    if (cell.image) w.image = { current: { src: cell.image, credit: cell.imageCredit, page: cell.imagePage, source: cell.imageSource } };
    out.push(w);
  }
  return out;
}

const json = (s?: string) => {
  try {
    const v = s ? JSON.parse(s) : null;
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
};
