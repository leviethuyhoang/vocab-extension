// Lịch ôn tập ngắt quãng (spaced repetition) kiểu hộp Leitner.
// Dùng chung cho trang ôn tập (hiện khoảng chờ trên nút) và background (lưu kết quả).
//   box    : "hộp" 0–7, càng cao là càng thuộc → càng lâu mới hỏi lại
//   due    : thời điểm (ms) đến hạn ôn lại
//   reps   : số lần đã ôn · lapses: số lần bấm "Quên"
// Từ chưa từng ôn (không có review) được coi là cần ôn ngay.
import type { MessageKey, TFunction } from "./i18n/core";
import type { Rating, Review, Word } from "./types";

export const SRS_STEPS = [0, 1, 3, 7, 14, 30, 60, 120]; // số ngày chờ ứng với từng hộp
export const SRS_MAX_BOX = SRS_STEPS.length - 1;
const step = (box: number) => SRS_STEPS[box] ?? 0;
const AGAIN_MINUTES = 10; // bấm "Quên": hỏi lại sau 10 phút
const DAY_MS = 24 * 60 * 60 * 1000;

/** labelKey: khoá từ điển của nhãn nút (lib/i18n), key: phím tắt. */
export const SRS_RATINGS: Record<Rating, { labelKey: MessageKey; key: string }> = {
  again: { labelKey: "srs.again", key: "1" },
  hard: { labelKey: "srs.hard", key: "2" },
  good: { labelKey: "srs.good", key: "3" },
  easy: { labelKey: "srs.easy", key: "4" },
};

export const isRating = (r: unknown): r is Rating => typeof r === "string" && r in SRS_RATINGS;

/** 0 giờ của ngày chứa thời điểm t (theo giờ máy). */
export function dayStart(t = Date.now()): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** 0 giờ của ngày cách hôm nay n ngày (ôn theo ngày, không cần đúng giờ phút). */
export function inDays(n: number, now = Date.now()): number {
  const d = new Date(dayStart(now));
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}

/** Tính lịch ôn mới sau khi người dùng tự chấm. */
export function srsNext(review: Partial<Review> | undefined, rating: Rating, now = Date.now()): Review {
  const box = Math.min(SRS_MAX_BOX, Math.max(0, Number(review?.box) || 0));
  let nextBox: number;
  let due: number;
  if (rating === "again") {
    nextBox = 0;
    due = now + AGAIN_MINUTES * 60 * 1000;
  } else if (rating === "hard") {
    nextBox = box; // không lên hộp, hỏi lại sớm hơn bình thường
    due = inDays(Math.max(1, Math.round(step(box) / 2)), now);
  } else if (rating === "easy") {
    nextBox = Math.min(SRS_MAX_BOX, box + 2);
    due = inDays(step(nextBox), now);
  } else {
    nextBox = Math.min(SRS_MAX_BOX, box + 1);
    due = inDays(step(nextBox), now);
  }
  return {
    box: nextBox,
    due,
    last: now,
    reps: (Number(review?.reps) || 0) + 1,
    lapses: (Number(review?.lapses) || 0) + (rating === "again" ? 1 : 0),
  };
}

export const srsIsDue = (w: Word, now = Date.now()) => !w.review || !(w.review.due > now);

/** Khoảng chờ hiển thị trên nút chấm: "10 phút", "1 ngày", "2 tuần", "3 tháng"… */
export function srsLabel(review: Review | undefined, rating: Rating, t: TFunction, now = Date.now()): string {
  const next = srsNext(review, rating, now);
  const minutes = Math.round((next.due - now) / 60000);
  if (minutes < 60) return t("srs.minutes", { n: minutes });
  const days = Math.round((next.due - dayStart(now)) / DAY_MS);
  if (days < 14) return t("srs.days", { n: days });
  if (days < 60) return t("srs.weeks", { n: Math.round(days / 7) });
  return t("srs.months", { n: Math.round(days / 30) });
}
