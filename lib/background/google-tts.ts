// Google Cloud Text-to-Speech: giọng đọc tự nhiên (Neural2) bằng API key của người dùng.
// Trả về data URL MP3 để offscreen document phát (giống file ghi âm từ điển).
// Tốc độ đọc áp dụng lúc phát (playbackRate), nên cùng một từ chỉ cần gọi API một lần.
import { tr } from "@/lib/i18n/bg";
import type { Accent } from "../types";
import { googleError, recordGoogle } from "./google-usage";

/** Giọng mặc định cho từng giọng Anh/Mỹ. Không có giọng này thì Google tự chọn theo ngôn ngữ. */
const VOICE: Record<Accent, { languageCode: string; name: string }> = {
  us: { languageCode: "en-US", name: "en-US-Neural2-F" },
  uk: { languageCode: "en-GB", name: "en-GB-Neural2-A" },
};

const cache = new Map<string, string>();
const MAX_CACHE = 300;

async function call(text: string, voice: { languageCode: string; name?: string }, apiKey: string) {
  return fetch("https://texttospeech.googleapis.com/v1/text:synthesize", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey },
    body: JSON.stringify({ input: { text }, voice, audioConfig: { audioEncoding: "MP3" } }),
  });
}

/** Đọc `text`. `voice` là giọng Anh/Mỹ ("us" | "uk") cho tiếng Anh, hoặc giọng của ngôn ngữ khác
 *  (xem googleVoice trong lib/speech-lang.ts), vd. tiếng Việt { languageCode: "vi-VN", name: "vi-VN-Neural2-A" }. */
export async function googleSpeech(text: string, voice: Accent | { languageCode: string; name?: string }, apiKey: string): Promise<string> {
  if (!apiKey) throw new Error(tr("bg.googleNoKey"));
  const v = typeof voice === "string" ? VOICE[voice] : voice;
  const key = `${v.name || v.languageCode}|${text.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit) return hit;

  let res = await call(text, v, apiKey);
  // Tên giọng không còn / không có ở vùng này: để Google tự chọn giọng theo ngôn ngữ.
  if (res.status === 400 && v.name && !(await res.clone().text()).includes("API_KEY")) {
    res = await call(text, { languageCode: v.languageCode }, apiKey);
  }
  if (!res.ok) {
    await recordGoogle("tts", 0, false);
    throw await googleError(res);
  }
  const audio = String((await res.json())?.audioContent || "");
  if (!audio) throw new Error(tr("bg.audioFailed"));
  await recordGoogle("tts", text.length);
  const url = `data:audio/mp3;base64,${audio}`;
  cache.set(key, url);
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
  return url;
}
