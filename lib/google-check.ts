// Kết quả kiểm tra Google API key: thử thật cả 3 API (Dịch, Đọc, Nghe) để biết API nào đã bật / chưa bật,
// từ đó khoá tính năng thiếu API và chỉ người dùng chỗ bật. Dùng chung cho background và giao diện.
import type { MessageKey } from "./i18n/core";
import type { Settings } from "./types";

export type GoogleApi = "translate" | "tts" | "stt";
export const GOOGLE_APIS: GoogleApi[] = ["translate", "tts", "stt"];

/** ok · invalidKey: key sai · disabled: project chưa bật API · blocked: key bị giới hạn, không gồm API này ·
 *  restricted: key giới hạn theo website/ứng dụng · billing: chưa bật thanh toán · quota: hết hạn mức · error: lỗi khác/mạng */
export type CheckCode = "ok" | "invalidKey" | "disabled" | "blocked" | "restricted" | "billing" | "quota" | "error";

export interface ApiCheck {
  code: CheckCode;
  /** Thông báo gốc của Google (để hiện khi code = error). */
  message?: string;
  /** Link bật API cho đúng project (Google trả về khi code = disabled). */
  activationUrl?: string;
}

export interface GoogleCheck {
  /** Dấu nhận biết key đã kiểm tra (độ dài + 4 ký tự cuối), để biết kết quả còn đúng với key hiện tại không. */
  sig: string;
  at: number;
  results: Record<GoogleApi, ApiCheck>;
}

export const keySig = (key?: string) => {
  const k = key?.trim() || "";
  return k ? `${k.length}:${k.slice(-4)}` : "";
};

/** Trạng thái một API với key đang lưu: nokey · unknown (chưa kiểm tra xong) · ok · fail. */
export type ApiState = "nokey" | "unknown" | "ok" | "fail";
export function apiState(s: Pick<Settings, "googleApiKey">, check: GoogleCheck | null | undefined, api: GoogleApi): ApiState {
  const sig = keySig(s.googleApiKey);
  if (!sig) return "nokey";
  if (!check || check.sig !== sig) return "unknown";
  const code = check.results[api]?.code;
  // Lỗi mạng / hết hạn mức tạm thời: không khoá tính năng.
  return code === "ok" || code === "error" || code === "quota" ? "ok" : "fail";
}

/** Tên API trong Google Cloud Console và trang bật API. */
export const API_INFO: Record<GoogleApi, { name: string; library: string }> = {
  translate: { name: "Cloud Translation API", library: "https://console.cloud.google.com/apis/library/translate.googleapis.com" },
  tts: { name: "Cloud Text-to-Speech API", library: "https://console.cloud.google.com/apis/library/texttospeech.googleapis.com" },
  stt: { name: "Cloud Speech-to-Text API", library: "https://console.cloud.google.com/apis/library/speech.googleapis.com" },
};
export const CREDENTIALS_URL = "https://console.cloud.google.com/apis/credentials";
export const BILLING_URL = "https://console.cloud.google.com/billing";

/** Link sửa lỗi cho từng trường hợp (null: không có link phù hợp). */
export function fixUrl(api: GoogleApi, r: ApiCheck): string | null {
  if (r.code === "disabled") return r.activationUrl || API_INFO[api].library;
  if (r.code === "blocked" || r.code === "restricted" || r.code === "invalidKey") return CREDENTIALS_URL;
  if (r.code === "billing") return BILLING_URL;
  return null;
}

/** Chữ trên nút sửa lỗi tương ứng với link của fixUrl. */
export const FIX_LABEL: Partial<Record<CheckCode, MessageKey>> = {
  disabled: "google.fix.disabled",
  blocked: "google.fix.blocked",
  restricted: "google.fix.blocked",
  billing: "google.fix.billing",
  invalidKey: "google.fix.invalidKey",
};

/** Tên tính năng (khoá i18n) của từng API, vd. "tts" → "Giọng đọc Google". */
export const API_FEATURE: Record<GoogleApi, MessageKey> = {
  translate: "google.feature.translate",
  tts: "google.feature.tts",
  stt: "google.feature.stt",
};
