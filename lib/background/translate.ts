// Dịch nghĩa tự động: từ / câu (tiếng Anh hoặc thứ tiếng khác) → ngôn ngữ trong cài đặt "Dịch sang" (mặc định tiếng Việt).
// Ngôn ngữ gốc: chữ giống tiếng Anh coi là tiếng Anh (sổ học tiếng Anh là chính); chữ viết khác (tiếng Việt có dấu,
// Nhật, Hàn, Trung…) thì để dịch vụ dịch tự nhận diện và trả về ngôn ngữ đã nhận ra (lưu vào Word.lang).
// Nguồn: MyMemory (https://mymemory.translated.net), miễn phí, không cần khoá,
// giới hạn khoảng 5.000 ký tự mỗi ngày (vài trăm từ).
import { lookupDict } from "./dictionary";
import { googleReady } from "./google-check";
import { tr } from "@/lib/i18n/bg";
import { translateTarget } from "../translate-langs";
import { googleError, recordGoogle } from "./google-usage";
import { guessSourceLang, hasLetter, needsMeaning, sameLang } from "../speech-lang";
import { normalize } from "../words";
import { enqueue, getSettings, getWords, setWords } from "./store";

const API = "https://api.mymemory.translated.net/get";
const memo = new Map<string, Translation>();

export const autoTranslateOn = async () => (await getSettings()).autoTranslate !== false;

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(tr("bg.timeout"))), ms)),
  ]);
}

const decodeEntities = (s: string) =>
  s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

// ---------- Các dịch vụ dịch ----------
// Mỗi dịch vụ: (chữ cần dịch, mã ngôn ngữ đích, ngôn ngữ gốc hoặc null = tự nhận diện)
//   → { text: bản dịch thô ("" = không dịch được), from: ngôn ngữ gốc đã nhận ra }; lỗi thì ném Error.
type Raw = { text: string; from: string | null };

/** Google Cloud Translation (API v2, dùng API key của người dùng). Bỏ trống source = Google tự nhận diện. */
async function viaGoogle(text: string, target: string, apiKey: string, source: string | null = "en"): Promise<Raw> {
  if (!apiKey) throw new Error(tr("bg.googleNoKey"));
  // Key gửi qua header (không nằm trên URL, tránh lộ trong log / lịch sử mạng).
  const res = await fetch("https://translation.googleapis.com/language/translate/v2", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey },
    body: JSON.stringify({ q: text, ...(source ? { source } : {}), target, format: "text" }),
  });
  if (!res.ok) {
    await recordGoogle("translate", 0, false);
    throw await googleError(res);
  }
  await recordGoogle("translate", text.length); // bộ đếm mức dùng trong tháng (Cài đặt → Google Cloud)
  const data = await res.json();
  const t = data?.data?.translations?.[0];
  return { text: decodeEntities(String(t?.translatedText || "")).trim(), from: source || t?.detectedSourceLanguage || null };
}

/** MyMemory (miễn phí, không cần khoá, vài trăm từ mỗi ngày). */
async function viaMyMemory(text: string, target: string, source: string | null = "en"): Promise<Raw> {
  const res = await fetch(`${API}?q=${encodeURIComponent(text)}&langpair=${source || "Autodetect"}|${target}`);
  if (res.status === 429) throw new Error(tr("bg.quota"));
  if (!res.ok) throw new Error(tr("bg.translateError", { status: res.status }));
  const data = await res.json();
  const out = decodeEntities(String(data?.responseData?.translatedText || "")).trim();
  if (/MYMEMORY WARNING|USED ALL AVAILABLE/i.test(out) || Number(data.responseStatus) === 429) {
    throw new Error(tr("bg.quota"));
  }
  // Tự nhận diện ra đúng ngôn ngữ đích (vd. dịch chữ Việt sang tiếng Việt): không cần dịch.
  if (/SELECT TWO DISTINCT LANGUAGES/i.test(out)) return { text: "", from: target };
  if (Number(data.responseStatus) !== 200) throw new Error(out || tr("bg.translateErrorGeneric"));
  return { text: out, from: source || data?.responseData?.detectedLanguage || null };
}

/** Dịch thử một từ bằng cài đặt đang chọn (nút "Kiểm tra" trong Cài đặt), không dùng bộ nhớ tạm. */
export async function testTranslate(provider?: string, apiKey?: string) {
  const s = await getSettings();
  const target = translateTarget(s);
  try {
    const meaning =
      (
        (provider ?? s.translateProvider) === "google" ? await viaGoogle("hello", target, apiKey ?? s.googleApiKey ?? "") : await viaMyMemory("hello", target)
      ).text;
    return { ok: true, meaning };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/**
 * Dọn bản dịch thô của MyMemory:
 *  - dấu tiếng Việt bị tách rời kèm khoảng trắng ("Cha ̀ o mo ̣ i ngươ ̀ i") → ghép lại ("Chào mọi người"):
 *    dấu dính vào chữ trước, và 1–2 chữ cái đứng ngay sau dấu là phần còn lại của cùng âm tiết;
 *  - VIẾT HOA TOÀN BỘ trong khi chữ gốc không viết hoa → viết thường.
 */
function tidy(out: string, source: string) {
  let s = out;
  if (/\s\p{M}/u.test(s)) s = s.replace(/\s+(\p{M})/gu, "$1").replace(/(\p{M})\s+(\p{L}{1,2})(?=[\s\p{P}]|$)/gu, "$1$2");
  s = s.normalize("NFC").trim();
  if (s.length > 3 && /\p{Lu}/u.test(s) && s === s.toUpperCase() && source !== source.toUpperCase()) s = s.toLowerCase();
  return s;
}

export interface Translation {
  /** Bản dịch ("" = không dịch được, hoặc chữ đã cùng ngôn ngữ đích). */
  text: string;
  /** Ngôn ngữ gốc (đoán trước hoặc do dịch vụ dịch nhận ra); null = không biết. */
  from: string | null;
  /** true khi chữ gốc đã là ngôn ngữ đích (không cần dịch). */
  same?: boolean;
}

/**
 * Dịch sang ngôn ngữ đích, kèm ngôn ngữ gốc đã nhận ra. Ném lỗi khi mất mạng / hết lượt / sai key.
 * `sentence`: dịch cả câu (vd. định nghĩa trong thẻ tra từ). `from`: ngôn ngữ gốc đã biết (vd. Word.lang).
 */
export async function translateDetailed(
  input: string,
  { sentence = false, from, context = "", to }: { sentence?: boolean; from?: string | null; context?: string; to?: string } = {}
): Promise<Translation> {
  const text = sentence ? input.replace(/\s+/g, " ").trim().slice(0, 500) : normalize(input);
  const key = text.toLowerCase();
  if (!text || !hasLetter(text)) return { text: "", from: null };
  const s = await getSettings();
  const target = to || translateTarget(s);
  let source = from || guessSourceLang(text, context);
  // Từ / cụm chữ Latin chưa biết ngôn ngữ: có trong từ điển tiếng Anh thì là tiếng Anh (kể cả "résumé");
  // không có (vd. "Schmetterling") thì để dịch vụ dịch tự nhận diện.
  if (!from && !sentence && (source === "en" || source === null) && /^[\p{Script=Latin}' -]+$/u.test(text)) {
    const dict = await lookupDict(text).catch(() => null);
    if (dict) source = dict.found ? "en" : null;
  }
  if (sameLang(source, target)) return { text: "", from: source, same: true };
  // Chọn Google nhưng chưa có key (vd. đã xoá key): tạm dịch bằng MyMemory thay vì báo lỗi.
  // Chưa bật Cloud Translation API cho key này cũng vậy.
  const provider = s.translateProvider === "google" && s.googleApiKey?.trim() && (await googleReady("translate")) ? "google" : "mymemory";
  const memoKey = `${provider}|${source ?? "auto"}|${target}|${key}`;
  const cached = memo.get(memoKey);
  if (cached !== undefined) return cached;

  const raw0 = provider === "google" ? await viaGoogle(text, target, s.googleApiKey?.trim() || "", source) : await viaMyMemory(text, target, source);
  const raw = raw0;
  let out = tidy(raw.text, text);
  // Dịch từ: bỏ dấu câu thừa ở cuối ("Đi dạo?" → "Đi dạo") nếu chữ gốc không có.
  if (!sentence && !/[.。?？!！]$/.test(text)) out = out.replace(/[.。?？!！]+$/, "").trim();
  const same = sameLang(raw.from, target);
  if (!out || same || out.toLowerCase() === key) out = ""; // trả về nguyên văn = không dịch được
  // "Giảm thiểu" → "giảm thiểu" khi từ gốc viết thường.
  if (out && !sentence && text.charAt(0) === text.charAt(0).toLowerCase()) out = out.charAt(0).toLowerCase() + out.slice(1);
  const result: Translation = { text: out, from: raw.from, ...(same ? { same } : {}) };
  memo.set(memoKey, result);
  return result;
}

/** Như translateDetailed nhưng chỉ lấy bản dịch. */
export async function translateText(input: string, opts: { sentence?: boolean; from?: string | null } = {}): Promise<string> {
  return (await translateDetailed(input, opts)).text;
}

/** Dịch và điền nghĩa cho một từ đã lưu (mặc định chỉ điền khi đang trống). */
export async function fillMeaning(id: string, { overwrite = false } = {}) {
  const target = (await getWords()).find((w) => w.id === id);
  if (!target) return { ok: false, error: tr("bg.notFound") };
  if (target.meaning && !overwrite) return { ok: true, meaning: target.meaning, skipped: true };
  if (!hasLetter(target.word)) return { ok: false, error: tr("bg.noMeaning", { word: target.word }) };
  const { text: meaning, from, same } = await translateDetailed(target.word, { from: target.lang, context: target.context });
  // Ghi nhớ ngôn ngữ gốc đã nhận ra (để đọc đúng giọng, không tra từ điển tiếng Anh cho từ tiếng khác).
  const lang = from && from !== target.lang ? from : undefined;
  if (!meaning) {
    if (lang) await setLang(id, target.word, lang);
    return { ok: false, error: same ? tr("bg.sameLang", { word: target.word }) : tr("bg.noMeaning", { word: target.word }) };
  }
  await enqueue(async () => {
    const words = await getWords();
    const w = words.find((x) => x.id === id);
    if (w && (overwrite || !w.meaning) && w.word.toLowerCase() === target.word.toLowerCase()) {
      Object.assign(w, { meaning, meaningAuto: true, updatedAt: Date.now() }, lang ? { lang } : {});
      await setWords(words);
    }
  });
  return { ok: true, meaning };
}

function setLang(id: string, word: string, lang: string) {
  return enqueue(async () => {
    const words = await getWords();
    const w = words.find((x) => x.id === id);
    if (w && w.word.toLowerCase() === word.toLowerCase()) {
      w.lang = lang;
      await setWords(words);
    }
  });
}

/** Dịch lần lượt các từ chưa có nghĩa (tất cả, hoặc trong danh sách ids). */
let translatingAll = false;
export async function translateMissing({ ids, limit = 50 }: { ids?: string[]; limit?: number } = {}) {
  if (translatingAll) return { ok: false, error: tr("bg.translatingBusy") };
  translatingAll = true;
  const only = ids ? new Set(ids) : null;
  let done = 0;
  let failed = 0;
  try {
    const target = translateTarget(await getSettings());
    const todo = (await getWords())
      .filter((w) => needsMeaning(w, target) && (!only || only.has(w.id)))
      .slice(0, limit);
    for (const w of todo) {
      try {
        const res = await fillMeaning(w.id);
        res.ok ? done++ : failed++;
      } catch (e) {
        // mất mạng / hết lượt: dừng
        return { ok: done > 0, done, failed, error: (e as Error)?.message || String(e) };
      }
    }
    return { ok: true, done, failed };
  } finally {
    translatingAll = false;
  }
}
