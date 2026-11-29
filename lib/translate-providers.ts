// Danh sách dịch vụ dịch tự động (dùng chung cho Cài đặt và trang Hướng dẫn lấy API key).
//
// THÊM DỊCH VỤ MỚI:
//  1. Thêm một mục vào PROVIDERS (status "available" khi đã có code gọi API trong lib/background/translate.ts).
//  2. Nếu cần API key: viết hướng dẫn trong lib/guides/<id>.ts và đăng ký ở lib/guides/index.ts,
//     chữ hiển thị đặt trong lib/i18n/{vi,en}/guide.ts (khoá "guide.<id>.…").
import type { MessageKey } from "./i18n/core";
import type { Settings } from "./types";

export type ProviderId = "mymemory" | "google" | "deepl" | "microsoft";

export interface TranslateProvider {
  id: ProviderId;
  /** Tên thương hiệu (không dịch). */
  name: string;
  /** Mô tả ngắn một dòng. */
  taglineKey: MessageKey;
  /** available: dùng được ngay · soon: đã có chỗ trong giao diện, chưa có code gọi API. */
  status: "available" | "soon";
  needsKey: boolean;
  /** Khoá cài đặt chứa API key của dịch vụ này. */
  keySetting?: keyof Settings;
  /** Hạn mức miễn phí, cần thẻ thanh toán hay không, độ khó, thời gian lấy key (để người dùng so sánh). */
  freeKey: MessageKey;
  cardKey?: MessageKey;
  difficulty: 1 | 2 | 3;
  minutes?: number;
}

export const PROVIDERS: TranslateProvider[] = [
  {
    id: "mymemory",
    name: "MyMemory",
    taglineKey: "guide.provider.mymemory.tagline",
    status: "available",
    needsKey: false,
    freeKey: "guide.provider.mymemory.free",
    difficulty: 1,
  },
  {
    id: "google",
    name: "Google Cloud Translation",
    taglineKey: "guide.provider.google.tagline",
    status: "available",
    needsKey: true,
    keySetting: "googleApiKey",
    freeKey: "guide.provider.google.free",
    cardKey: "guide.provider.google.card",
    difficulty: 2,
    minutes: 10,
  },
  {
    id: "deepl",
    name: "DeepL",
    taglineKey: "guide.provider.deepl.tagline",
    status: "soon",
    needsKey: true,
    freeKey: "guide.provider.deepl.free",
    difficulty: 2,
  },
  {
    id: "microsoft",
    name: "Microsoft Translator",
    taglineKey: "guide.provider.microsoft.tagline",
    status: "soon",
    needsKey: true,
    freeKey: "guide.provider.microsoft.free",
    difficulty: 3,
  },
];

export const providerById = (id: string) => PROVIDERS.find((p) => p.id === id);

/** Mở trang hướng dẫn lấy API key (tab mới), vd. guideUrl("google"). */
export const guidePath = (id: ProviderId = "google") => `guide.html#${id}`;

export const currentProvider = (s: Pick<Settings, "translateProvider">): ProviderId =>
  s.translateProvider === "google" ? "google" : "mymemory";
