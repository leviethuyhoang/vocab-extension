// Mã ngôn ngữ cho giọng đọc (chrome.tts, Google Text-to-Speech) và nhận diện giọng nói (Speech-to-Text,
// Web Speech API). Đoán ngôn ngữ của chữ: xem lib/lang.ts.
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

/** Mã ngôn ngữ cho nhận diện giọng nói (Google Speech-to-Text / Web Speech API). */
const STT_LANG: Record<string, string> = { "zh-CN": "cmn-Hans-CN", "zh-TW": "cmn-Hant-TW" };
export const sttLang = (lang: string) => STT_LANG[lang] || ttsLang(lang);
