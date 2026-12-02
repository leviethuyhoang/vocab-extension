// Phát âm theo cài đặt "Giọng đọc" (Settings.speechEngine):
//   default           : file ghi âm người thật từ từ điển → giọng máy của Chrome (chrome.tts)
//   dictionary-google : file ghi âm từ điển → giọng Google Cloud Text-to-Speech → giọng máy Chrome
//   google            : giọng Google → (lỗi thì) file ghi âm từ điển → giọng máy Chrome
// Chữ không phải tiếng Anh (nghĩa tiếng Việt, từ tiếng Nhật…): bỏ qua từ điển, đọc bằng giọng Google
// của ngôn ngữ đó (nếu đang dùng giọng Google), không thì giọng máy của ngôn ngữ đó.
// File âm thanh phát trong "offscreen document" (entrypoints/offscreen), vì service worker không có
// thẻ <audio>, còn phát ngay trên trang web thì có thể bị chính sách bảo mật (CSP) của trang chặn.
import { currentLocale, tr } from "@/lib/i18n/bg";
import { detectLang } from "@/lib/lang";
import { googleVoice, ttsLang } from "@/lib/speech-lang";
import { languageName } from "@/lib/translate-langs";
import type { Accent, Dict } from "../types";
import { looksEnglish, normalize } from "../words";
import { lookupDict, enrichWord } from "./dictionary";
import { googleReady } from "./google-check";
import { googleSpeech } from "./google-tts";
import { getSettings, getWord, getWords } from "./store";

const clampRate = (r: unknown) => Math.min(2, Math.max(0.5, Number(r) || 1));

async function voiceSettings() {
  const s = await getSettings();
  // Chọn giọng Google nhưng chưa bật Text-to-Speech API cho key này: dùng ghi âm từ điển + giọng máy.
  const wantsGoogle = s.speechEngine === "google" || s.speechEngine === "dictionary-google";
  const engine = wantsGoogle && (await googleReady("tts")) ? s.speechEngine! : "default";
  return { rate: clampRate(s.speechRate ?? 1), accent: (s.accent === "uk" ? "uk" : "us") as Accent, engine, apiKey: s.googleApiKey?.trim() || "" };
}

function pickAudio(dict: Dict | undefined | null, accent: Accent) {
  if (!dict) return null;
  const order = accent === "uk" ? (["uk", "us", "au", "other"] as const) : (["us", "uk", "au", "other"] as const);
  for (const a of order) {
    const v = dict[a];
    if (v?.audio) return { ...v, accent: a };
  }
  return null;
}

let creatingOffscreen: Promise<void> | null = null;
export async function ensureOffscreen() {
  if (!chrome.offscreen) throw new Error(tr("bg.chromeTooOld"));
  const existing = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  if (existing.length) return;
  creatingOffscreen ??= chrome.offscreen
    .createDocument({
      url: "offscreen.html",
      reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK, chrome.offscreen.Reason.USER_MEDIA],
      justification: "Pronounce vocabulary words and dictate vocabulary via microphone",
    })
    .catch((e) => {
      if (!/single offscreen|already/i.test(String(e?.message))) throw e;
    })
    .finally(() => (creatingOffscreen = null));
  await creatingOffscreen;
}

async function playAudio(url: string, rate: number) {
  await ensureOffscreen();
  const res = await chrome.runtime.sendMessage({ target: "offscreen", type: "PLAY_AUDIO", url, rate });
  if (!res?.ok) throw new Error(res?.error === "TIMEOUT" ? tr("bg.audioTimeout") : res?.error || tr("bg.audioFailed"));
}

function stopAll() {
  chrome.tts.stop();
  chrome.runtime.sendMessage({ target: "offscreen", type: "STOP" }).catch(() => {});
}

/** Giọng máy. Trả về null nếu bắt đầu đọc được, hoặc chuỗi mô tả lỗi. */
function speakTts(word: string, accent: Accent, rate: number): Promise<string | null> {
  return new Promise((resolve) => {
    const options: chrome.tts.TtsOptions = {
      rate,
      onEvent: (e) => {
        if (e.type === "start") resolve(null);
        if (e.type === "error") resolve(tr("bg.ttsError", { error: e.errorMessage || tr("common.unknownError") }));
      },
    };
    // Từ tiếng Anh: giọng Anh/Mỹ theo cài đặt. Từ khác (vd. tiếng Việt): để Chrome tự chọn giọng.
    if (looksEnglish(word)) options.lang = accent === "uk" ? "en-GB" : "en-US";
    chrome.tts.speak(word, options, () => {
      if (chrome.runtime.lastError) resolve(tr("bg.ttsError", { error: chrome.runtime.lastError.message || "" }));
    });
    setTimeout(() => resolve(null), 1500); // không chờ quá lâu
  });
}

/** Giọng máy cho ngôn ngữ khác tiếng Anh. Máy không có giọng ngôn ngữ đó thì báo lỗi
 *  (để Chrome tự chọn thì sẽ đọc chữ Việt bằng giọng Anh, nghe sai hẳn). */
async function speakTtsLang(text: string, lang: string, rate: number): Promise<string | null> {
  const code = ttsLang(lang);
  const base = code.split("-")[0]!.toLowerCase();
  const voices = await chrome.tts.getVoices();
  const voice =
    voices.find((v) => v.lang?.toLowerCase() === code.toLowerCase()) ?? voices.find((v) => v.lang?.toLowerCase().split(/[-_]/)[0] === base);
  if (!voice) return tr("bg.noVoice", { lang: languageName(lang, currentLocale()) });
  return new Promise((resolve) => {
    chrome.tts.speak(
      text,
      {
        rate,
        lang: voice.lang,
        voiceName: voice.voiceName,
        onEvent: (e) => {
          if (e.type === "start") resolve(null);
          if (e.type === "error") resolve(tr("bg.ttsError", { error: e.errorMessage || tr("common.unknownError") }));
        },
      },
      () => {
        if (chrome.runtime.lastError) resolve(tr("bg.ttsError", { error: chrome.runtime.lastError.message || "" }));
      }
    );
    setTimeout(() => resolve(null), 1500);
  });
}

async function speakOther(text: string, lang: string, v: Awaited<ReturnType<typeof voiceSettings>>) {
  let googleNote = "";
  if (v.engine !== "default" && v.apiKey) {
    try {
      await playAudio(await googleSpeech(text, googleVoice(lang), v.apiKey), v.rate);
      return { ok: true, source: "google" as const, lang };
    } catch (e) {
      googleNote = String((e as Error)?.message || e);
      console.warn("[Sổ từ vựng] Giọng Google lỗi:", e);
    }
  }
  const err = await speakTtsLang(text, lang, v.rate);
  if (err) return { ok: false, error: googleNote ? `${googleNote}; ${err}` : err };
  return { ok: true, source: "tts" as const, lang, note: googleNote };
}

export async function speakWord({ word: input, id, lang: hint }: { word?: string; id?: string; lang?: string }) {
  const word = normalize(input);
  if (!word) return { ok: false, error: tr("bg.emptyWord") };
  const settings = await voiceSettings();
  const { rate, accent, engine, apiKey } = settings;
  stopAll();

  // Từ đã lưu có ghi ngôn ngữ (vd. "ja" do dịch vụ dịch nhận ra) thì đọc theo ngôn ngữ đó.
  if (!hint && id) hint = (await getWord(id))?.lang;
  // Không phải tiếng Anh: đọc bằng giọng của ngôn ngữ đó.
  const lang = hint && hint !== "en" ? detectLang(word, hint) : hint === "en" ? "en" : detectLang(word);
  if (lang && lang !== "en") return speakOther(word.slice(0, 500), lang, settings);

  // Giọng Google (Text-to-Speech). Lỗi (sai key, chưa bật API…) thì ghi chú lại và đọc bằng cách khác.
  let googleNote = "";
  const tryGoogle = async () => {
    try {
      await playAudio(await googleSpeech(word, accent, apiKey), rate);
      return true;
    } catch (e) {
      googleNote = String((e as Error)?.message || e);
      console.warn("[Sổ từ vựng] Giọng Google lỗi:", e);
      return false;
    }
  };
  if (engine === "google" && (await tryGoogle())) return { ok: true, source: "google", accent };

  let dict: Dict | undefined | null = null;
  let note = "";
  try {
    const saved = (await getWords()).find((w) => (id ? w.id === id : w.word.toLowerCase() === word.toLowerCase()));
    dict = saved ? await enrichWord(saved.id) : await lookupDict(word);
    if (dict && !dict.found) note = tr("bg.noDictWord");
  } catch (e) {
    note = tr("bg.dictOffline");
    console.warn("[Sổ từ vựng] Tra từ điển lỗi:", e);
  }

  const audio = pickAudio(dict, accent);
  if (audio) {
    try {
      await playAudio(audio.audio, rate);
      return { ok: true, source: "dictionary", accent: audio.accent, phonetic: audio.text || dict?.phonetic || "" };
    } catch (e) {
      note = tr("bg.recordingFailed", { error: String((e as Error)?.message || e) });
      console.warn("[Sổ từ vựng] Phát file ghi âm lỗi:", e);
    }
  } else if (dict?.found && !note) {
    note = tr("bg.noRecording");
  }

  if (engine === "dictionary-google" && (await tryGoogle())) return { ok: true, source: "google", accent, note, phonetic: dict?.phonetic || "" };
  if (googleNote) note = note ? `${googleNote}; ${note}` : googleNote;

  const ttsError = await speakTts(word, accent, rate);
  if (ttsError) {
    console.warn("[Sổ từ vựng]", ttsError);
    return { ok: false, error: note ? `${note}; ${ttsError}` : ttsError };
  }
  return { ok: true, source: "tts", note, phonetic: dict?.phonetic || "" };
}
