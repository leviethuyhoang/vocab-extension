// Hộp xác nhận xoá dùng chung (vẽ bởi ConfirmHost.svelte).
// Dùng: if (await askConfirm({ title, confirmText, words })) { …xoá… }
import type { Word } from "./types";

export interface ConfirmRequest {
  title: string;
  /** Đoạn mô tả; không có thì liệt kê các từ trong `words`. */
  description?: string;
  confirmText: string;
  /** Các từ sắp bị xoá: hiện danh sách xem lại + nút "Sao lưu JSON trước". */
  words?: Word[];
}

export const confirmState = $state<{ open: boolean; request: ConfirmRequest | null; resolve: ((ok: boolean) => void) | null }>({
  open: false,
  request: null,
  resolve: null,
});

export function askConfirm(request: ConfirmRequest): Promise<boolean> {
  confirmState.resolve?.(false); // hộp cũ còn mở thì coi như huỷ
  return new Promise((resolve) => {
    confirmState.request = request;
    confirmState.resolve = resolve;
    confirmState.open = true;
  });
}

export function closeConfirm(ok: boolean) {
  confirmState.resolve?.(ok);
  confirmState.resolve = null;
  confirmState.open = false;
}
