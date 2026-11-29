// Chuẩn bị ảnh người dùng tải lên / dán / kéo thả: thu nhỏ cạnh dài về 480px, nén WebP,
// trả về data URL để gửi cho background lưu (giống ảnh tự tìm, ~20–40 KB mỗi ảnh).
// Chạy được trong trang của extension lẫn content script (createImageBitmap + OffscreenCanvas).
const MAX_SIDE = 480;
const MAX_INPUT = 20 * 1024 * 1024; // file gốc tối đa 20 MB

export class ImageFileError extends Error {
  constructor(public code: "notImage" | "tooBig" | "unreadable") {
    super(code);
  }
}

/** Lấy file ảnh đầu tiên trong danh sách file (input, kéo thả) hoặc clipboard (dán). */
export function firstImage(items: FileList | DataTransferItemList | null | undefined): File | null {
  if (!items) return null;
  for (const it of Array.from(items as ArrayLike<File | DataTransferItem>)) {
    const file = it instanceof File ? it : it.kind === "file" ? it.getAsFile() : null;
    if (file && file.type.startsWith("image/")) return file;
  }
  return null;
}

export async function prepareImage(file: Blob): Promise<string> {
  if (!file.type.startsWith("image/")) throw new ImageFileError("notImage");
  if (file.size > MAX_INPUT) throw new ImageFileError("tooBig");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ImageFileError("unreadable");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.82 });
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new ImageFileError("unreadable"));
    r.readAsDataURL(blob);
  });
}
