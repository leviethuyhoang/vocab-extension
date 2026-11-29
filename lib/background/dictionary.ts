// Từ điển: phiên âm IPA + file ghi âm người đọc thật + định nghĩa / từ loại / ví dụ (thẻ tra từ).
// Nguồn: Free Dictionary API (https://dictionaryapi.dev), miễn phí, không cần khoá.
// Kết quả lưu vào từng từ (trường `dict`) để lần sau không phải tra lại.
import { tr } from "@/lib/i18n/bg";
import type { Dict, DictVoice, Sense } from "../types";
import { looksEnglish } from "../words";
import { enqueue, getWords, setWords } from "./store";

const DICT_API = "https://api.dictionaryapi.dev/api/v2/entries/en/";
const RECHECK_AFTER = 7 * 24 * 3600 * 1000; // từ không tìm thấy thì 7 ngày sau mới tra lại
const memo = new Map<string, Dict>(); // nhớ tạm trong lúc service worker còn chạy
const senseMemo = new Map<string, Sense[]>(); // định nghĩa (không lưu vào sổ, chỉ để hiện thẻ tra từ)

interface ApiEntry {
  phonetic?: string;
  phonetics?: { text?: string; audio?: string }[];
  meanings?: {
    partOfSpeech?: string;
    synonyms?: string[];
    definitions?: { definition?: string; example?: string; synonyms?: string[] }[];
  }[];
}

/** Gộp các nghĩa theo từ loại (mỗi từ loại tối đa 4 định nghĩa, 8 từ đồng nghĩa). */
function parseSenses(entries: ApiEntry[]): Sense[] {
  const byPos = new Map<string, Sense>();
  for (const entry of entries) {
    for (const m of entry.meanings || []) {
      const pos = (m.partOfSpeech || "").trim() || "—";
      const sense = byPos.get(pos) ?? { pos, definitions: [], synonyms: [] };
      for (const d of m.definitions || []) {
        if (d.definition && sense.definitions.length < 4) sense.definitions.push({ definition: d.definition, example: d.example || undefined });
        for (const syn of d.synonyms || []) if (!sense.synonyms.includes(syn)) sense.synonyms.push(syn);
      }
      for (const syn of m.synonyms || []) if (!sense.synonyms.includes(syn)) sense.synonyms.push(syn);
      sense.synonyms = sense.synonyms.slice(0, 8);
      byPos.set(pos, sense);
    }
  }
  // Từ loại nhiều nghĩa hơn thường là cách dùng chính; bằng nhau thì theo thứ tự hay gặp
  // (vd. "concise": tính từ trước động từ "to make concise").
  const rank = (pos: string) => {
    const i = ["noun", "adjective", "verb", "adverb"].indexOf(pos);
    return i < 0 ? 9 : i;
  };
  return [...byPos.values()]
    .filter((s) => s.definitions.length)
    .sort((a, b) => b.definitions.length - a.definitions.length || rank(a.pos) - rank(b.pos));
}

/** Tra đầy đủ cho thẻ tra từ: phiên âm + có file đọc không + các nghĩa theo từ loại. */
export async function lookupEntry(word: string): Promise<{ dict: Dict; senses: Sense[] }> {
  const key = word.toLowerCase();
  if (!senseMemo.has(key)) memo.delete(key); // nghĩa chưa có trong bộ nhớ tạm → tra lại API
  const dict = await lookupDict(word);
  return { dict, senses: senseMemo.get(key) ?? [] };
}

export async function lookupDict(word: string): Promise<Dict> {
  const key = word.toLowerCase();
  const cached = memo.get(key);
  if (cached) return cached;
  // Chữ Latin (kể cả có dấu như "résumé", "café" — từ mượn có trong từ điển tiếng Anh); chữ viết khác thì không tra.
  if (!looksEnglish(key) && !/^[\p{Script=Latin}][\p{Script=Latin}' -]*$/u.test(key)) return { found: false, checkedAt: Date.now() };

  const res = await fetch(DICT_API + encodeURIComponent(key));
  let dict: Dict;
  if (res.status === 404) {
    dict = { found: false, checkedAt: Date.now() };
    senseMemo.set(key, []);
  } else if (!res.ok) {
    throw new Error(tr("bg.dictError", { status: res.status })); // lỗi tạm thời: không ghi nhớ
  } else {
    dict = { found: true, phonetic: "", checkedAt: Date.now() };
    const entries = (await res.json()) as ApiEntry[];
    senseMemo.set(key, parseSenses(entries));
    if (senseMemo.size > 300) senseMemo.delete(senseMemo.keys().next().value!);
    for (const entry of entries) {
      if (!dict.phonetic && entry.phonetic) dict.phonetic = entry.phonetic;
      for (const p of entry.phonetics || []) {
        if (!dict.phonetic && p.text) dict.phonetic = p.text;
        if (!p.audio) continue;
        const audio = p.audio.startsWith("//") ? "https:" + p.audio : p.audio;
        // Tên file có dạng resilient-us.mp3, read-1-uk.mp3, read-1-us.ogg…
        const m = audio.match(/-(us|uk|au)\.(mp3|ogg|wav)$/i);
        const accent = (m?.[1] ? m[1].toLowerCase() : "other") as "us" | "uk" | "au" | "other";
        if (!dict[accent]) dict[accent] = { audio, text: p.text || "" } satisfies DictVoice;
      }
    }
  }
  memo.set(key, dict);
  return dict;
}

const isFresh = (dict?: Dict) => !!dict && (dict.found || Date.now() - dict.checkedAt < RECHECK_AFTER);

/** Tra từ điển cho một từ đã lưu rồi ghi kết quả vào sổ. */
export async function enrichWord(id: string): Promise<Dict | undefined> {
  const target = (await getWords()).find((w) => w.id === id);
  if (!target || isFresh(target.dict)) return target?.dict;
  // Từ tiếng khác (vd. tiếng Nhật): từ điển chỉ có tiếng Anh, không tra.
  const dict = target.lang && target.lang !== "en" ? { found: false, checkedAt: Date.now() } : await lookupDict(target.word);
  await enqueue(async () => {
    const words = await getWords();
    const w = words.find((x) => x.id === id);
    if (w && w.word.toLowerCase() === target.word.toLowerCase()) {
      w.dict = dict;
      await setWords(words);
    }
  });
  return dict;
}

/** Bổ sung phiên âm cho các từ cũ chưa có (lần lượt từng từ, tối đa `limit` từ mỗi lần). */
let enriching = false;
export async function enrichMissing(limit = 30) {
  if (enriching) return { ok: true, running: true };
  enriching = true;
  let done = 0;
  try {
    const missing = (await getWords()).filter((w) => !isFresh(w.dict)).slice(0, limit);
    for (const w of missing) {
      try {
        await enrichWord(w.id);
        done++;
      } catch {
        break; // mất mạng hoặc API lỗi: dừng, lần sau thử tiếp
      }
    }
  } finally {
    enriching = false;
  }
  return { ok: true, done };
}
