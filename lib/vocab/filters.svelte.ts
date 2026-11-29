// Trạng thái lọc / sắp xếp / chọn của trang sổ đầy đủ, và hàm lọc danh sách từ.
import { SvelteSet } from "svelte/reactivity";
import { dayStart } from "../srs";
import type { Word } from "../types";
import { searchWords } from "../search";
import type { MessageKey, TFunction } from "../i18n/core";

export type DatePreset = "all" | "today" | "yesterday" | "7d" | "30d" | "month" | "custom";
export type MeaningFilter = "all" | "noMeaning" | "hasMeaning";
export type SortKey = "newest" | "oldest" | "az" | "za" | "count";

export const DATE_OPTIONS: { value: DatePreset; labelKey: MessageKey }[] = [
  { value: "all", labelKey: "vocab.date.all" },
  { value: "today", labelKey: "vocab.date.today" },
  { value: "yesterday", labelKey: "vocab.date.yesterday" },
  { value: "7d", labelKey: "vocab.date.7d" },
  { value: "30d", labelKey: "vocab.date.30d" },
  { value: "month", labelKey: "vocab.date.month" },
  { value: "custom", labelKey: "vocab.date.custom" },
];

export const SORT_OPTIONS: { value: SortKey; labelKey: MessageKey }[] = [
  { value: "newest", labelKey: "vocab.sort.newest" },
  { value: "oldest", labelKey: "vocab.sort.oldest" },
  { value: "az", labelKey: "vocab.sort.az" },
  { value: "za", labelKey: "vocab.sort.za" },
  { value: "count", labelKey: "vocab.sort.count" },
];

export const MEANING_OPTIONS: { value: MeaningFilter; labelKey: MessageKey }[] = [
  { value: "all", labelKey: "vocab.meaning.all" },
  { value: "noMeaning", labelKey: "vocab.meaning.noMeaning" },
  { value: "hasMeaning", labelKey: "vocab.meaning.hasMeaning" },
];

export const PAGE_SIZE = 50; // vẽ 50 dòng mỗi lần (cuộn tới đâu tải thêm tới đó): gõ tìm vẽ lại bảng nhanh hơn

/** Mốc 0 giờ của ngày cách hôm nay `daysAgo` ngày. */
const dayAgo = (n: number) => {
  const d = new Date(dayStart());
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n).getTime();
};

/** Khoảng [từ, đến) theo createdAt; null = không lọc ngày. */
export function dateRange(preset: DatePreset, from = "", to = ""): [number, number] | null {
  const now = new Date();
  switch (preset) {
    case "today":
      return [dayAgo(0), Infinity];
    case "yesterday":
      return [dayAgo(1), dayAgo(0)];
    case "7d":
      return [dayAgo(6), Infinity]; // hôm nay + 6 ngày trước
    case "30d":
      return [dayAgo(29), Infinity];
    case "month":
      return [new Date(now.getFullYear(), now.getMonth(), 1).getTime(), Infinity];
    case "custom": {
      const start = from ? new Date(`${from}T00:00`).getTime() : -Infinity;
      let end = Infinity;
      if (to) {
        const d = new Date(`${to}T00:00`);
        end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(); // tính cả ngày "đến"
      }
      return from || to ? [start, end] : null;
    }
    default:
      return null;
  }
}

/** Mô tả mốc ngày, ghép sau "Lưu …" ("hôm nay", "từ 01/11/2026"…). `formatDate` định dạng ngày theo ngôn ngữ. */
export function dateLabel(t: TFunction, formatDate: (ms: number) => string, preset: DatePreset, from = "", to = ""): string {
  if (preset === "custom") {
    const f = (v: string) => formatDate(new Date(`${v}T00:00`).getTime());
    if (from && to) return t("vocab.when.fromTo", { from: f(from), to: f(to) });
    if (from) return t("vocab.when.from", { from: f(from) });
    if (to) return t("vocab.when.to", { to: f(to) });
    return "";
  }
  const keys: Partial<Record<DatePreset, MessageKey>> = {
    today: "vocab.when.today",
    yesterday: "vocab.when.yesterday",
    "7d": "vocab.when.7d",
    "30d": "vocab.when.30d",
    month: "vocab.when.month",
  };
  const key = keys[preset];
  return key ? t(key) : "";
}

const collator = new Intl.Collator("vi", { sensitivity: "base" });
const sorters: Record<SortKey, (a: Word, b: Word) => number> = {
  newest: (a, b) => b.createdAt - a.createdAt,
  oldest: (a, b) => a.createdAt - b.createdAt,
  az: (a, b) => collator.compare(a.word, b.word),
  za: (a, b) => collator.compare(b.word, a.word),
  count: (a, b) => (b.count || 1) - (a.count || 1) || b.createdAt - a.createdAt,
};

/** Toàn bộ trạng thái lọc của trang sổ. Đổi bất kỳ giá trị nào thì danh sách tự lọc lại. */
export class VocabFilters {
  q = $state("");
  meaning = $state<MeaningFilter>("all");
  sort = $state<SortKey>("newest");
  /** Tag đang chọn (khoá viết thường). */
  tags = new SvelteSet<string>();
  tagMode = $state<"any" | "all">("any"); // "any": có 1 trong các tag · "all": có đủ các tag
  noTag = $state(false); // chỉ hiện từ chưa gắn tag
  date = $state<DatePreset>("all");
  from = $state("");
  to = $state("");

  get range() {
    return dateRange(this.date, this.from, this.to);
  }

  get active() {
    return !!(this.q.trim() || this.meaning !== "all" || this.tags.size || this.noTag || this.range);
  }

  apply(words: Word[]): Word[] {
    const range = this.range;
    const picked = [...this.tags];
    const filtered = words
      .filter((w) => (this.meaning === "noMeaning" ? !w.meaning : this.meaning === "hasMeaning" ? !!w.meaning : true))
      .filter((w) => {
        const own = (w.tags || []).map((t) => t.toLowerCase());
        if (this.noTag) return own.length === 0;
        if (!picked.length) return true;
        return this.tagMode === "all" ? picked.every((t) => own.includes(t)) : picked.some((t) => own.includes(t));
      })
      .filter((w) => !range || (w.createdAt >= range[0] && w.createdAt < range[1]));
    // Có chữ tìm: từ liên quan nhất lên trước (bỏ dấu, chịu gõ sai — lib/search.ts); điểm bằng nhau thì theo
    // cách sắp xếp đang chọn. Ô tìm trống: chỉ sắp xếp.
    return searchWords(filtered, this.q, sorters[this.sort]);
  }

  /** Số từ của từng mốc ngày (hiện trong ô chọn: "Hôm nay (3)"). */
  static countFor(words: Word[], preset: DatePreset) {
    const r = dateRange(preset);
    return r ? words.filter((w) => w.createdAt >= r[0] && w.createdAt < r[1]).length : words.length;
  }

  toggleTag(tag: string) {
    const k = tag.toLowerCase();
    this.noTag = false;
    if (this.tags.has(k)) this.tags.delete(k);
    else this.tags.add(k);
  }

  clearAll() {
    this.q = "";
    this.meaning = "all";
    this.tags.clear();
    this.noTag = false;
    this.date = "all";
    this.from = "";
    this.to = "";
  }
}
