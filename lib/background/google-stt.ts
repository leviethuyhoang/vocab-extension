// Google Cloud Speech-to-Text: nhận diện người dùng vừa đọc gì (luyện phát âm).
// Trang ghi âm bằng MediaRecorder (WebM/Opus), gửi base64 sang đây; background gọi API bằng API key
// của người dùng và trả về các cách Google nghe được (kèm độ tin cậy) để trang chấm đúng / sai.
import { tr } from "@/lib/i18n/bg";
import type { Accent } from "../types";
import { googleError, recordGoogle } from "./google-usage";

const MAX_BASE64 = 1_500_000; // ~1 MB âm thanh, dư cho vài giây ghi âm

export interface Heard {
  transcript: string;
  confidence?: number;
}

export async function recognizeSpeech({
  audio,
  word,
  accent,
  seconds,
  apiKey,
}: {
  audio: string;
  word: string;
  accent: Accent;
  seconds: number;
  apiKey: string;
}): Promise<Heard[]> {
  if (!apiKey) throw new Error(tr("bg.googleNoKey"));
  if (!audio || audio.length > MAX_BASE64) throw new Error(tr("bg.sttBadAudio"));
  const res = await fetch("https://speech.googleapis.com/v1/speech:recognize", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey },
    body: JSON.stringify({
      config: {
        encoding: "WEBM_OPUS",
        languageCode: accent === "uk" ? "en-GB" : "en-US",
        maxAlternatives: 5,
        // Gợi ý từ đang luyện để Google ưu tiên nghe ra đúng từ đó khi phát âm gần đúng.
        speechContexts: [{ phrases: [word] }],
        profanityFilter: false,
      },
      audio: { content: audio },
    }),
  });
  if (!res.ok) {
    await recordGoogle("stt", 0, false);
    throw await googleError(res);
  }
  await recordGoogle("stt", Math.max(1, Math.ceil(seconds)));
  const data = await res.json();
  const alts = (data?.results ?? []).flatMap((r: { alternatives?: Heard[] }) => r.alternatives ?? []) as Heard[];
  return alts.filter((a) => a.transcript?.trim()).map((a) => ({ transcript: a.transcript.trim(), confidence: a.confidence }));
}

/**
 * Nhập bằng giọng nói (ô "Từ mới" / "Nghĩa" trong form thêm từ): nhận diện đoạn ghi âm theo `languageCode`
 * (vd. "en-US" cho từ tiếng Anh, "vi-VN" cho nghĩa tiếng Việt), trả về câu Google nghe được rõ nhất.
 */
export async function dictate({ audio, languageCode, seconds, apiKey }: { audio: string; languageCode: string; seconds: number; apiKey: string }) {
  if (!apiKey) throw new Error(tr("bg.googleNoKey"));
  if (!audio || audio.length > MAX_BASE64) throw new Error(tr("bg.sttBadAudio"));
  const res = await fetch("https://speech.googleapis.com/v1/speech:recognize", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey },
    body: JSON.stringify({
      config: { encoding: "WEBM_OPUS", languageCode, maxAlternatives: 1, enableAutomaticPunctuation: false },
      audio: { content: audio },
    }),
  });
  if (!res.ok) {
    await recordGoogle("stt", 0, false);
    throw await googleError(res);
  }
  await recordGoogle("stt", Math.max(1, Math.ceil(seconds)));
  const data = await res.json();
  return ((data?.results ?? []) as { alternatives?: Heard[] }[])
    .map((r) => r.alternatives?.[0]?.transcript?.trim() || "")
    .filter(Boolean)
    .join(" ");
}
