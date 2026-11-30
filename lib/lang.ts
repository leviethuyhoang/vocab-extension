// Nhận diện ngôn ngữ của chữ (dùng chung cho background và giao diện):
//  - detectLang: đoán theo chữ viết (Việt có dấu, Nhật, Hàn, Hán, Thái, Nga) để chọn giọng đọc,
//  - guessSourceLang / wordLang / sameLang / needsMeaning: ngôn ngữ gốc của từ khi dịch và lưu vào sổ.
// Mã giọng đọc / nhận diện giọng nói cho từng ngôn ngữ nằm ở lib/speech-lang.ts.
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
export const needsMeaning = (w: { word: string; meaning?: string; lang?: string; noMeaningAt?: number }, target: string) =>
  !w.meaning && !w.noMeaningAt && hasLetter(w.word) && !sameLang(w.lang || guessSourceLang(w.word), target);
