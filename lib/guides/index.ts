// Hướng dẫn lấy API key cho từng dịch vụ (trang guide.html). Mỗi hướng dẫn là danh sách bước;
// chữ của từng bước nằm trong lib/i18n/{vi,en}/guide.ts. Thêm dịch vụ: tạo file mới giống google.ts.
import type { MessageKey } from "../i18n/core";
import type { ProviderId } from "../translate-providers";
import google from "./google";

export interface GuideLink {
  labelKey: MessageKey;
  url: string;
}

export interface GuideStep {
  id: string;
  titleKey: MessageKey;
  /** Các đoạn hướng dẫn (mỗi khoá một đoạn; **chữ đậm** được hiển thị đậm). */
  bodyKeys: MessageKey[];
  links?: GuideLink[];
  tipKey?: MessageKey;
  warnKey?: MessageKey;
  /** Bước cuối: hiện ô dán key + nút kiểm tra ngay trong trang. */
  pasteKey?: boolean;
  /** Bước không bắt buộc (vẫn nên làm). */
  optional?: boolean;
}

export interface Guide {
  provider: ProviderId;
  introKeys: MessageKey[];
  /** Cần chuẩn bị trước. */
  needKeys: MessageKey[];
  steps: GuideStep[];
  /** Lỗi thường gặp: dấu hiệu → cách sửa. */
  faq: { qKey: MessageKey; aKey: MessageKey }[];
  docsUrl: string;
}

export const GUIDES: Partial<Record<ProviderId, Guide>> = { google };
