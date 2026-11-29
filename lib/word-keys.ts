// Tên các mục lưu sổ từ vựng trong chrome.storage.local (dùng chung cho background và giao diện).
//   "wordIds"   : string[]  — thứ tự các từ (mới nhất trước)
//   "w:<id>"    : Word      — từng từ
//   "wordStats" : WordStats — tóm tắt nhỏ (tổng số từ) cho nút nổi trên trang web, khỏi phải đọc cả sổ
export const WORD_IDS_KEY = "wordIds";
export const WORD_PREFIX = "w:";
export const STATS_KEY = "wordStats";

export interface WordStats {
  total: number;
}
