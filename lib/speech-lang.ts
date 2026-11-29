// Đọc nhiều ngôn ngữ: đoán ngôn ngữ của đoạn chữ cần đọc và đổi sang mã giọng đọc.
// Dùng chung cho background (chọn giọng Google / giọng máy) và giao diện (nút nghe nghĩa).
import { looksEnglish } from "./words";

// Chỉ những chữ riêng của tiếng Việt (không tính â, ê, é, à… vì từ mượn tiếng Anh như "château", "café" cũng có).
const VI = /[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;

/** Đoán ngôn ngữ theo chữ viết. `hint` (vd. ngôn ngữ "Dịch sang") dùng khi chữ viết không đủ để phân biệt
 *  (chữ Hán: Trung giản thể / phồn thể / Nhật; chữ Latin không dấu: Anh / Indonesia / tiếng Việt không dấu…).
 *  Trả về null nếu không đoán được và không có gợi ý. */
export function detectLang(text: string, hint?: string): string | null {
  const s = text.trim();
  if (!s) return hint || null;
  if (/[぀-ヿ]/.test(s)) return "ja"; // hiragana / katakana
  if (/[가-힯ᄀ-ᇿ]/.test(s)) return "ko";
  if (/[一-鿿]/.test(s)) return hint === "ja" || hint === "zh-TW" ? hint : "zh-CN";
  if (/[฀-๿]/.test(s)) return "th";
  if (/[Ѐ-ӿ]/.test(s)) return "ru";
  if (VI.test(s)) return "vi";
  // Chữ Latin còn lại (Anh, Pháp, Indonesia, tiếng Việt không dấu…): theo gợi ý, không có thì coi là tiếng Anh.
  if (hint) return hint;
  return looksEnglish(s) ? "en" : null;
}

/** Mã ngôn ngữ BCP-47 cho giọng máy (chrome.tts). */
const TTS_LANG: Record<string, string> = {
  vi: "vi-VN", "zh-CN": "zh-CN", "zh-TW": "zh-TW", ja: "ja-JP", ko: "ko-KR", th: "th-TH", id: "id-ID",
  fr: "fr-FR", de: "de-DE", es: "es-ES", pt: "pt-BR", it: "it-IT", ru: "ru-RU",
};
export const ttsLang = (lang: string) => TTS_LANG[lang] || lang;

/** Giọng Google Cloud Text-to-Speech cho từng ngôn ngữ (giọng tự nhiên nếu có).
 *  Tên giọng không còn thì google-tts.ts tự gọi lại chỉ với languageCode để Google tự chọn. */
const GOOGLE_VOICE: Record<string, { languageCode: string; name?: string }> = {
  vi: { languageCode: "vi-VN", name: "vi-VN-Neural2-A" },
  "zh-CN": { languageCode: "cmn-CN", name: "cmn-CN-Wavenet-A" },
  "zh-TW": { languageCode: "cmn-TW", name: "cmn-TW-Wavenet-A" },
  ja: { languageCode: "ja-JP", name: "ja-JP-Neural2-B" },
  ko: { languageCode: "ko-KR", name: "ko-KR-Neural2-A" },
  th: { languageCode: "th-TH", name: "th-TH-Neural2-C" },
  id: { languageCode: "id-ID", name: "id-ID-Wavenet-A" },
  fr: { languageCode: "fr-FR", name: "fr-FR-Neural2-A" },
  de: { languageCode: "de-DE", name: "de-DE-Neural2-A" },
  es: { languageCode: "es-ES", name: "es-ES-Neural2-A" },
  pt: { languageCode: "pt-BR", name: "pt-BR-Neural2-A" },
  it: { languageCode: "it-IT", name: "it-IT-Neural2-A" },
  ru: { languageCode: "ru-RU", name: "ru-RU-Wavenet-A" },
};
export const googleVoice = (lang: string) => GOOGLE_VOICE[lang] ?? { languageCode: ttsLang(lang) };

// ---------- Ngôn ngữ của từ đã lưu (dịch từ nhiều thứ tiếng) ----------

/** Có ít nhất một chữ cái (của bất kỳ ngôn ngữ nào): đáng để dịch / lưu. */
export const hasLetter = (s: string) => /\p{L}/u.test(s);

/** Hai mã ngôn ngữ có phải cùng một thứ tiếng không ("zh-CN" ≠ "zh-TW" vì khác chữ viết; "pt" = "pt-BR"). */
export function sameLang(a?: string | null, b?: string | null) {
  if (!a || !b) return false;
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x === y) return true;
  const bx = x.split("-")[0];
  return bx !== "zh" && bx === y.split("-")[0];
}

/** Đoán ngôn ngữ gốc trước khi dịch: chữ giống tiếng Anh → "en" (sổ học tiếng Anh là chính);
 *  chữ viết rõ ràng (Việt có dấu, Nhật, Hàn, Hán, Thái, Nga) → mã đó; còn lại → null (để dịch vụ dịch tự nhận diện). */
export function guessSourceLang(text: string, context = ""): string | null {
  if (looksEnglish(text.trim())) return "en";
  // Chỉ có chữ Hán: có thể là tiếng Trung hoặc tiếng Nhật (kanji) — xem câu xung quanh có kana không,
  // không có thì để dịch vụ dịch tự nhận diện.
  if (/^[\p{Script=Han}\s]+$/u.test(text.trim())) return /[\u3040-\u30ff]/.test(context) ? "ja" : null;
  const d = detectLang(text);
  return d && d !== "en" ? d : null;
}

/** Ngôn ngữ của một từ đã lưu (từ cũ không có `lang` là tiếng Anh). */
export const wordLang = (w: { word: string; lang?: string }) => w.lang || guessSourceLang(w.word) || "en";

/** Từ chưa có nghĩa và cần dịch (có chữ cái, không phải đã cùng ngôn ngữ với "Dịch sang"). */
export const needsMeaning = (w: { word: string; meaning?: string; lang?: string }, target: string) =>
  !w.meaning && hasLetter(w.word) && !sameLang(w.lang || guessSourceLang(w.word), target);

/** Mã ngôn ngữ cho nhận diện giọng nói (Google Speech-to-Text / Web Speech API). */
const STT_LANG: Record<string, string> = { "zh-CN": "cmn-Hans-CN", "zh-TW": "cmn-Hant-TW" };
export const sttLang = (lang: string) => STT_LANG[lang] || ttsLang(lang);
