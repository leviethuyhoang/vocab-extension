// Đếm mức dùng Google Cloud trong tháng (số ký tự đã gửi đi dịch / đọc), lưu trong chrome.storage.local.
// Cloud Monitoring API không dùng được với API key (cần OAuth / service account), nên extension tự đếm
// để người dùng biết còn bao nhiêu trong hạn mức miễn phí. Chỉ đếm lần gọi API thật (kết quả nhớ tạm không tính).
import { tr } from "@/lib/i18n/bg";

export type GoogleService = "translate" | "tts" | "stt";

/**
 * Hạn mức miễn phí mỗi tháng của Google:
 *   translate: 500.000 ký tự · tts (Neural2/WaveNet): 1.000.000 ký tự · stt (Speech-to-Text): 60 phút = 3.600 giây.
 */
export const GOOGLE_FREE: Record<GoogleService, number> = { translate: 500_000, tts: 1_000_000, stt: 3_600 };

export interface GoogleUsage {
  month: string; // "2026-11"
  translate: number;
  tts: number;
  /** Speech-to-Text: số GIÂY âm thanh đã gửi (Google tính theo thời lượng, làm tròn lên từng giây). */
  stt: number;
  calls: number;
  errors: number;
}

const KEY = "googleUsage";
const thisMonth = () => new Date().toISOString().slice(0, 7);
const empty = (): GoogleUsage => ({ month: thisMonth(), translate: 0, tts: 0, stt: 0, calls: 0, errors: 0 });

export async function getGoogleUsage(): Promise<GoogleUsage> {
  const { [KEY]: u } = await chrome.storage.local.get(KEY);
  const usage = u as GoogleUsage | undefined;
  return usage && usage.month === thisMonth() ? { ...empty(), ...usage } : empty(); // sang tháng mới thì đếm lại từ 0
}

let queue: Promise<unknown> = Promise.resolve();
export function recordGoogle(service: GoogleService, chars: number, ok = true) {
  queue = queue
    .then(async () => {
      const u = await getGoogleUsage();
      if (ok) u[service] += chars;
      u.calls += 1;
      if (!ok) u.errors += 1;
      await chrome.storage.local.set({ [KEY]: u });
    })
    .catch(() => {});
  return queue;
}

/** Đọc lỗi trả về từ API Google thành câu dễ hiểu (dùng chung cho dịch và đọc). */
export async function googleError(res: Response): Promise<Error> {
  const err = (await res.json().catch(() => null))?.error;
  const reason = String(err?.details?.[0]?.reason || err?.errors?.[0]?.reason || err?.status || "");
  if (res.status === 400 && /API_KEY_INVALID|keyInvalid/i.test(reason + err?.message)) return new Error(tr("bg.googleBadKey"));
  if (res.status === 403) return new Error(tr("bg.googleForbidden", { message: String(err?.message || reason) }));
  if (res.status === 429) return new Error(tr("bg.googleQuota"));
  return new Error(tr("bg.translateError", { status: res.status }));
}
