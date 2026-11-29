// Tìm kiếm trong sổ từ vựng (trang sổ, popup, bảng nổi): lọc + xếp hạng ngay trong bộ nhớ.
//
//  1. Bỏ dấu: so trên chữ đã chuẩn hoá (chữ thường, bỏ dấu, "đ" → "d"), nên "dao" ra "đi dạo", "cau" ra "cây cầu".
//     Khớp đúng cả dấu được cộng điểm, để "đạo" xếp trên "dao".
//  2. Xếp hạng: khớp đúng cả từ > khớp đầu từ > khớp đầu một chữ trong từ > chứa bên trong;
//     khớp ở TỪ quan trọng hơn ở NGHĨA, rồi tới TAG. Gõ "art": "art" > "artist" > "smart".
//  3. Gõ sai: khoảng cách chỉnh sửa (đổi / thêm / bớt / đảo 2 ký tự cạnh nhau). Số lỗi cho phép tăng theo
//     độ dài chữ gõ (≤3 ký tự: không cho sai; 4–5: 1 lỗi; ≥6: 2 lỗi). "recieve" → "receive", "lighthose" → "lighthouse".
//     So cả với phần đầu của từ, để gõ dở mà sai ("recie") vẫn ra.
//  4. Câu ngữ cảnh: chỉ khớp đúng (đã bỏ dấu), không đoán gõ sai (câu dài, đoán sai dễ nhiễu và tốn thời gian);
//     xếp sau từ / nghĩa / tag. Gõ "storm" ra "resilient" nếu câu ngữ cảnh có chữ "storm".
//  "#tag": chỉ tìm theo tag (cũng bỏ dấu).
//
// Chữ đã chuẩn hoá của mỗi từ được nhớ theo object (WeakMap): từ không đổi thì không tính lại.
import type { Word } from "./types";

/** Chữ thường, bỏ dấu (kể cả tiếng Việt), "đ" → "d", gộp khoảng trắng. */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

const tokens = (s: string) => s.split(/[^\p{L}\p{N}']+/u).filter(Boolean);

interface Prepared {
  word: string; // đã bỏ dấu
  wordRaw: string; // chữ thường, còn dấu
  wordTokens: string[];
  meaning: string;
  meaningRaw: string;
  meaningTokens: string[];
  tags: string[];
  context: string;
  contextRaw: string;
}
const cache = new WeakMap<Word, Prepared>();
function prepare(w: Word): Prepared {
  let p = cache.get(w);
  if (!p) {
    const wordRaw = (w.word || "").toLowerCase();
    const meaningRaw = (w.meaning || "").toLowerCase();
    const word = fold(wordRaw);
    const meaning = fold(meaningRaw);
    p = {
      word,
      wordRaw,
      wordTokens: tokens(word),
      meaning,
      meaningRaw,
      meaningTokens: tokens(meaning),
      tags: (w.tags || []).map(fold),
      contextRaw: (w.context || "").toLowerCase(),
      context: fold(w.context || ""),
    };
    cache.set(w, p);
  }
  return p;
}

/** Số lỗi gõ cho phép theo độ dài chữ gõ. */
const maxTypos = (len: number) => (len <= 3 ? 0 : len <= 5 ? 1 : 2);

/**
 * Khoảng cách chỉnh sửa giữa a và b (Damerau–Levenshtein, bản "optimal string alignment"):
 * đổi / thêm / bớt một ký tự, hoặc đảo hai ký tự cạnh nhau = 1 lỗi. Dừng sớm khi chắc chắn vượt `max`.
 */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = b.length;
  let prev2: number[] = [];
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2]! + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[n]!;
}

/** Gõ sai nhẹ so với chữ `target` (cả chữ, hoặc phần đầu cùng độ dài — đang gõ dở). Trả về số lỗi, hoặc -1. */
export function typo(q: string, target: string, max: number): number {
  if (!max || target.length < 3) return -1;
  const whole = editDistance(q, target, max);
  if (whole <= max) return whole;
  // Gõ dở: so với phần đầu của target dài bằng chữ gõ (± 1 ký tự)
  if (target.length > q.length) {
    let best = max + 1;
    for (const len of [q.length - 1, q.length, q.length + 1]) {
      if (len >= 3 && len <= target.length) best = Math.min(best, editDistance(q, target.slice(0, len), max));
    }
    if (best <= max) return best + 0.5; // khớp phần đầu kém hơn khớp cả chữ một chút
  }
  return -1;
}

/** Điểm khớp chữ (đã bỏ dấu) `q` với một trường: đúng cả > đầu > đầu một chữ > chứa. 0 = không khớp. */
function textScore(q: string, text: string, textTokens: string[]): number {
  if (!text) return 0;
  if (text === q) return 100;
  if (text.startsWith(q)) return 80;
  if (textTokens.some((t) => t.startsWith(q))) return 65;
  if (text.includes(q)) return 50;
  return 0;
}

/**
 * Điểm của một từ với chữ tìm `query` (càng cao càng liên quan, 0 = không khớp).
 * Thang điểm: từ (×1) > nghĩa (×0.6) > tag (×0.4); gõ sai thấp hơn mọi kiểu khớp đúng.
 */
export function scoreWord(w: Word, query: string): number {
  const raw = query.trim().toLowerCase();
  if (!raw) return 1;
  const p = prepare(w);

  if (raw.startsWith("#")) {
    const t = fold(raw.slice(1));
    if (!t) return p.tags.length ? 1 : 0;
    let best = 0;
    for (const tag of p.tags) best = Math.max(best, tag === t ? 100 : tag.startsWith(t) ? 80 : tag.includes(t) ? 50 : 0);
    return best;
  }

  const q = fold(raw);
  if (!q) return 1;
  let score = Math.max(textScore(q, p.word, p.wordTokens), textScore(q, p.meaning, p.meaningTokens) * 0.6);
  for (const tag of p.tags) score = Math.max(score, textScore(q, tag, [tag]) * 0.4);
  // Câu ngữ cảnh: chỉ khi từ / nghĩa / tag không khớp; điểm cố định, trên mọi kiểu gõ sai.
  if (!score && p.context.includes(q)) score = CONTEXT;

  const accented = raw !== q; // người dùng gõ có dấu
  if (score > 0) {
    // Gõ có dấu (vd. "cầu"): khớp đúng cả dấu ("cây cầu") xếp trên khớp nhờ bỏ dấu ("cause").
    if (accented) score = p.wordRaw.includes(raw) || p.meaningRaw.includes(raw) || p.contextRaw.includes(raw) ? score + 5 : score * 0.5;
    return score;
  }

  // Gõ sai: so với cả từ, từng chữ của từ, rồi từng chữ của nghĩa (chữ gõ từ 4 ký tự).
  const max = maxTypos(q.length);
  if (!max) return 0;
  let errs = typo(q, p.word, max);
  for (const t of p.wordTokens) {
    const e = typo(q, t, max);
    if (e >= 0 && (errs < 0 || e < errs)) errs = e;
  }
  if (errs >= 0) return 30 - errs * 8; // 1 lỗi: 22, 2 lỗi: 14
  if (accented) return 0; // gõ có dấu là gõ chữ tiếng Việt chính xác: không đoán gõ sai trong nghĩa
  for (const t of p.meaningTokens) {
    const e = typo(q, t, max);
    if (e >= 0) return MEANING_TYPO - e * 4;
  }
  return 0;
}

/** Điểm khi chỉ câu ngữ cảnh khớp (trên mọi kiểu gõ sai, dưới mọi kiểu khớp ở từ / nghĩa / tag). */
const CONTEXT = 24;
/** Điểm cao nhất của kiểu "gõ sai trong nghĩa" (yếu nhất). */
const MEANING_TYPO = 12;

/** Có khớp không (giữ tên cũ cho chỗ chỉ cần lọc). */
export const matchesQuery = (w: Word, query: string) => scoreWord(w, query) > 0;

/**
 * Lọc + xếp hạng: từ liên quan nhất lên trước; điểm bằng nhau thì giữ thứ tự sẵn có (hoặc theo `tie`).
 * Ô tìm trống thì trả về nguyên danh sách.
 */
export function searchWords(words: Word[], query: string, tie?: (a: Word, b: Word) => number): Word[] {
  if (!query.trim()) return tie ? [...words].sort(tie) : words;
  const scored: { w: Word; s: number; i: number }[] = [];
  words.forEach((w, i) => {
    const s = scoreWord(w, query);
    if (s > 0) scored.push({ w, s, i });
  });
  // Đã có kết quả khớp thật thì bỏ các kết quả chỉ "gõ sai trong nghĩa" (thường là nhiễu).
  const strong = scored.some((x) => x.s > MEANING_TYPO);
  const kept = strong ? scored.filter((x) => x.s > MEANING_TYPO) : scored;
  kept.sort((a, b) => b.s - a.s || (tie ? tie(a.w, b.w) : 0) || a.i - b.i);
  return kept.map((x) => x.w);
}

// ---------- Tô sáng chữ khớp trong kết quả ----------

/** Một đoạn [bắt đầu, kết thúc) trong chuỗi gốc. */
export type Range = [number, number];

/** Bỏ dấu từng ký tự, nhớ vị trí trong chuỗi gốc (để tô đúng "cầu" khi gõ "cau"). */
function foldWithMap(text: string) {
  let folded = "";
  const map: Range[] = []; // vị trí ký tự thứ k của chuỗi đã bỏ dấu → đoạn trong chuỗi gốc
  let i = 0;
  for (const ch of text) {
    const f = /\s/.test(ch) ? " " : ch.toLowerCase().normalize("NFD").replace(/\p{M}+/gu, "").replace(/đ/g, "d");
    for (const c of f) {
      folded += c;
      map.push([i, i + ch.length]);
    }
    i += ch.length;
  }
  return { folded, map };
}

/**
 * Các đoạn trong `text` khớp với chữ tìm `query` (cùng quy tắc với scoreWord): khớp chuỗi đã bỏ dấu;
 * không có thì chữ trong `text` "gõ sai nhẹ" so với chữ tìm (từ 4 ký tự). "#tag" không tô gì ở đây.
 */
export function matchRanges(text: string, query: string): Range[] {
  const raw = query.trim().toLowerCase();
  if (!text || !raw || raw.startsWith("#")) return [];
  const q = fold(raw);
  if (!q) return [];
  const { folded, map } = foldWithMap(text);
  const out: Range[] = [];
  for (let at = folded.indexOf(q); at >= 0; at = folded.indexOf(q, at + q.length)) {
    out.push([map[at]![0], map[at + q.length - 1]![1]]);
  }
  if (out.length) return out;
  // Gõ sai: tô cả chữ được coi là khớp.
  const max = maxTypos(q.length);
  if (!max) return [];
  for (const m of text.matchAll(/[\p{L}\p{N}']+/gu)) {
    if (typo(q, fold(m[0]), max) >= 0) out.push([m.index!, m.index! + m[0].length]);
  }
  return out;
}

/** Cắt `text` thành các đoạn có / không thuộc mỗi nhóm đoạn tô (vd. [chữ tìm, từ trong câu ngữ cảnh]). */
export function splitByRanges(text: string, groups: Range[][]): { text: string; hits: boolean[] }[] {
  const cuts = new Set([0, text.length]);
  for (const g of groups) for (const [a, b] of g) cuts.add(a).add(b);
  const points = [...cuts].filter((x) => x >= 0 && x <= text.length).sort((a, b) => a - b);
  const parts: { text: string; hits: boolean[] }[] = [];
  for (let k = 0; k + 1 < points.length; k++) {
    const [a, b] = [points[k]!, points[k + 1]!];
    if (a === b) continue;
    parts.push({ text: text.slice(a, b), hits: groups.map((g) => g.some(([x, y]) => x <= a && b <= y)) });
  }
  return parts;
}
