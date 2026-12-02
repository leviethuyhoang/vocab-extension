// Offscreen document: phát file âm thanh phát âm và ghi âm / nhận diện giọng nói cho bảng nổi trên trang web
// (chạy dưới origin chrome-extension:// nên dùng chung quyền micro đã cấp 1 lần ở vocab.html#mic).
import { MicError, openMic, recordClip } from "@/lib/mic";

const audio = new Audio();

type SR = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
const SpeechRec =
  (globalThis as unknown as { webkitSpeechRecognition?: new () => SR; SpeechRecognition?: new () => SR }).webkitSpeechRecognition ??
  (globalThis as unknown as { SpeechRecognition?: new () => SR }).SpeechRecognition;

let activeId: string | null = null;
let stopDictate: (() => void) | null = null;

function emit(id: string, payload: Record<string, unknown>) {
  chrome.runtime.sendMessage({ type: "DICTATE_EVENT", id, ...payload }).catch(() => {});
}

async function runDictate(id: string, mode: "google" | "chrome", lang: string, silenceMs: number) {
  stopDictate?.();
  stopDictate = null;
  activeId = id;
  let canceled = false;

  if (mode === "google") {
    try {
      const stream = await openMic();
      if (canceled || activeId !== id) return stream.getTracks().forEach((t) => t.stop());
      emit(id, { event: "listening" });
      let lastLevelAt = 0;
      const { stop, done } = recordClip(stream, {
        silenceMs,
        onLevel: (level) => {
          const now = performance.now();
          if (level === 0 || now - lastLevelAt >= 80) {
            lastLevelAt = now;
            emit(id, { event: "level", level });
          }
        },
      });
      stopDictate = () => {
        canceled = true;
        stop();
      };
      const clip = await done;
      if (activeId === id) {
        stopDictate = null;
        activeId = null;
      }
      if (!clip.heardVoice) return emit(id, { event: "error", kind: "no-speech" });
      emit(id, { event: "recorded", audio: clip.audio, seconds: clip.seconds });
    } catch (e) {
      if (activeId === id) {
        stopDictate = null;
        activeId = null;
      }
      const kind = e instanceof MicError ? e.kind : "";
      emit(id, { event: "error", kind, message: e instanceof Error ? e.message : String(e) });
    }
    return;
  }

  if (!SpeechRec) return emit(id, { event: "error", kind: "missing" });
  try {
    const rec = new SpeechRec();
    rec.lang = lang;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let text = "";
    let failed = false;
    rec.onresult = (e) => {
      if (activeId !== id) return;
      text = Array.from(e.results, (r) => r[0]?.transcript ?? "").join("").trim();
      emit(id, { event: "interim", text });
    };
    rec.onerror = (e) => {
      failed = true;
      if (activeId === id) {
        stopDictate = null;
        activeId = null;
      }
      emit(id, { event: "error", kind: e.error });
    };
    rec.onend = () => {
      if (activeId === id) {
        stopDictate = null;
        activeId = null;
      }
      if (failed) return;
      if (text) emit(id, { event: "result", text });
      else emit(id, { event: "error", kind: "no-speech" });
    };
    stopDictate = () => rec.stop();
    emit(id, { event: "listening" });
    rec.start();
  } catch (e) {
    if (activeId === id) {
      stopDictate = null;
      activeId = null;
    }
    emit(id, { event: "error", message: e instanceof Error ? e.message : String(e) });
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== "offscreen") return false;

  if (msg.type === "STOP") {
    audio.pause();
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "PLAY_AUDIO") {
    audio.pause();
    audio.src = msg.url;
    audio.playbackRate = msg.rate || 1;
    audio.preservesPitch = true; // đọc chậm nhưng không bị trầm giọng
    // Mạng chậm quá 8 giây thì dừng tải và báo mã TIMEOUT để background chuyển sang giọng máy.
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
        reject(new Error("TIMEOUT")); /* background dịch mã này */
      }, 8000);
    });
    Promise.race([audio.play(), timeout])
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }))
      .finally(() => clearTimeout(timer));
    return true; // trả lời bất đồng bộ
  }

  if (msg.type === "DICTATE_START") {
    void runDictate(String(msg.id || ""), msg.mode === "google" ? "google" : "chrome", String(msg.lang || "en-US"), Number(msg.silenceMs) || 1300);
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "DICTATE_STOP") {
    if (!msg.id || activeId === msg.id) stopDictate?.();
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
