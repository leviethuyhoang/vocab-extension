// Ghi âm ngắn từ micro (WebM/Opus) kèm mức âm lượng, tự dừng khi người dùng ngừng nói.
// Dùng cho nhập bằng giọng nói (DictateButton). Chỉ chạy trong trang của extension (sổ, popup sau khi đã cấp quyền).

export type MicFailure = "denied" | "missing";

export class MicError extends Error {
  constructor(public kind: MicFailure) {
    super(kind);
  }
}

export async function openMic(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    throw new MicError(/NotAllowed|Permission|Security/i.test(String((e as Error)?.name || e)) ? "denied" : "missing");
  }
}

export interface Clip {
  /** base64 (không có tiền tố data:) */
  audio: string;
  seconds: number;
  /** Có nghe thấy tiếng nói không (âm lượng vượt ngưỡng ít nhất một lần). */
  heardVoice: boolean;
}

/**
 * Bắt đầu ghi. Tự dừng sau `maxMs`, hoặc khi đã nói rồi im lặng `silenceMs`.
 * Trả về { stop, done }: gọi stop() để dừng sớm; done trả về đoạn ghi âm.
 */
export function recordClip(stream: MediaStream, { maxMs = 6000, silenceMs = 1300, onLevel }: { maxMs?: number; silenceMs?: number; onLevel?: (level: number) => void } = {}) {
  const ctx = new AudioContext();
  ctx.resume().catch(() => {});
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Uint8Array(analyser.fftSize);
  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" });
  const startedAt = Date.now();
  let heardVoice = false;
  let measured = false;
  let quietSince = 0;

  const stop = () => {
    if (recorder.state === "recording") recorder.stop();
  };
  const loop = () => {
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += ((v - 128) / 128) ** 2;
    const level = Math.min(1, Math.sqrt(sum / buf.length) * 4);
    // Micro thật luôn có chút nhiễu; tín hiệu phẳng tuyệt đối = bộ đo chưa chạy (không dựa vào nó được).
    if (sum > 0) measured = true;
    onLevel?.(level);
    const now = Date.now();
    if (level > 0.12) {
      heardVoice = true;
      quietSince = 0;
    } else if (heardVoice && level < 0.05) {
      quietSince ||= now;
      if (now - quietSince > silenceMs) return stop();
    }
    if (now - startedAt > maxMs) return stop();
  };
  // Dùng setInterval thay cho requestAnimationFrame để vẫn đo âm lượng và tự dừng được trong offscreen document (trang ẩn).
  const timer = setInterval(loop, 50);

  const done = new Promise<Clip>((resolve) => {
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => {});
      onLevel?.(0);
      const seconds = (Date.now() - startedAt) / 1000;
      // Không đo được âm lượng (AudioContext bị trình duyệt tạm dừng): không biết có tiếng nói hay không,
      // cứ gửi đi nhận diện thay vì báo "không nghe rõ".
      if (!measured) heardVoice = true;
      const reader = new FileReader();
      reader.onload = () => resolve({ audio: String(reader.result).split(",")[1] || "", seconds, heardVoice });
      reader.readAsDataURL(new Blob(chunks, { type: "audio/webm" }));
    };
  });
  recorder.start();
  loop();
  return { stop, done };
}
