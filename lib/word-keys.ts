// Tên các mục lưu sổ từ vựng trong chrome.storage.local (dùng chung cho background và giao diện).
//   "wordIds"   : string[]  — thứ tự các từ (mới nhất trước)
//   "w:<id>"    : Word      — từng từ
//   "wordStats" : WordStats — tóm tắt nhỏ (tổng số từ, từ đến hạn ôn) cho nút nổi trên trang web, khỏi phải đọc cả sổ
export const WORD_IDS_KEY = "wordIds";
export const WORD_PREFIX = "w:";
export const STATS_KEY = "wordStats";

export interface WordStats {
  total: number;
  /** Số từ (có nghĩa) đã đến hạn ôn lúc ghi. */
  due?: number;
  /** Thời điểm đến hạn (ms) của các từ chưa tới hạn, sớm nhất trước (tối đa STATS_NEXT mốc): để biết từ nào tới
   *  hạn theo thời gian mà không phải đọc cả sổ. */
  next?: number[];
}
export const STATS_NEXT = 50;

/** Số từ cần ôn lúc `now` (đọc từ wordStats). */
export const dueCount = (s: WordStats | undefined, now = Date.now()) =>
  (s?.due ?? 0) + (s?.next ?? []).filter((t) => t <= now).length;
