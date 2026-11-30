// Ảnh minh hoạ tự động cho từ vựng (chỉ background dùng file này).
//
// Nguồn miễn phí, không cần khoá:
//   1. Wikipedia — ảnh đại diện của bài viết trùng tên (rất đúng với danh từ cụ thể: apple, bridge…).
//   2. Openverse (openverse.org) — kho ảnh giấy phép mở (Creative Commons), dùng khi Wikipedia không có.
// Ảnh được thu nhỏ (cạnh dài 480px) + nén WebP rồi lưu dạng Blob trong IndexedDB của extension,
// tách khỏi danh sách từ (chrome.storage) để sổ vẫn mở nhanh dù có hàng nghìn ảnh.
// Thông tin ảnh đang dùng (nguồn, tác giả, giấy phép) nằm ở word.image.current; danh sách ảnh dự phòng
// ("Ảnh khác") nằm trong IndexedDB (store "candidates") để mỗi từ trong sổ gọn nhẹ.
import { tr } from "@/lib/i18n/bg";
import type { ImageCandidate, Word, WordImage } from "../types";
import { hasLetter, wordLang } from "../lang";
import { looksEnglish } from "../words";
import { translateDetailed } from "./translate";
import { enqueue, getSettings, getWord, getWords, patchWord, setWords } from "./store";

const DB_NAME = "vocab-images";
const STORE = "images";
const CANDIDATES = "candidates";
const PENDING = "pending"; // link ảnh từ file JSON chưa tải xong (tải tiếp khi mở lại trang sổ)
const MAX_SIDE = 480;

/** Cài đặt "Tự thêm ảnh minh hoạ khi lưu từ" (mặc định bật). */
export const autoImageOn = async () => (await getSettings()).autoImage !== false;


// ---------- IndexedDB ----------
let dbPromise: Promise<IDBDatabase> | null = null;
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 3);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
      if (!d.objectStoreNames.contains(CANDIDATES)) d.createObjectStore(CANDIDATES); // bản 2: danh sách ảnh dự phòng
      if (!d.objectStoreNames.contains(PENDING)) d.createObjectStore(PENDING); // bản 3: hàng đợi ảnh từ file
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>, store = STORE): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction(store, mode).objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const putBlob = (id: string, blob: Blob) => idb("readwrite", (s) => s.put(blob, id));
const getBlob = (id: string) => idb<Blob | undefined>("readonly", (s) => s.get(id));
const deleteBlob = (id: string) => idb("readwrite", (s) => s.delete(id));
const putCandidates = (id: string, list: ImageCandidate[]) => idb("readwrite", (s) => s.put(list, id), CANDIDATES);
const deleteCandidates = (id: string) => idb("readwrite", (s) => s.delete(id), CANDIDATES);
/** Danh sách ảnh dự phòng của một từ (IndexedDB; từ chưa chuyển thì còn nằm trong word.image.candidates). */
async function candidatesOf(w: Word): Promise<ImageCandidate[]> {
  return w.image?.candidates ?? (await idb<ImageCandidate[] | undefined>("readonly", (s) => s.get(w.id), CANDIDATES).catch(() => undefined)) ?? [];
}

/** Ảnh của một từ dạng data URL (để gửi sang popup / bảng nổi trên trang web). */
export async function getImageDataUrl(id: string): Promise<string | null> {
  const blob = await getBlob(id);
  if (!blob) return null;
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return `data:${blob.type || "image/webp"};base64,${btoa(bin)}`;
}

/** Dung lượng ảnh đang lưu (byte) và số ảnh. */
export async function imageUsage() {
  const blobs = await idb<Blob[]>("readonly", (s) => s.getAll());
  return { count: blobs.length, bytes: blobs.reduce((n, b) => n + b.size, 0) };
}

/** Xoá ảnh của các từ không còn trong sổ (không xoá ngay lúc xoá từ để còn "Hoàn tác"). */
async function cleanupOrphans(words: Word[]) {
  const keep = new Set(words.map((w) => w.id));
  const keys = (await idb<IDBValidKey[]>("readonly", (s) => s.getAllKeys())) as string[];
  for (const k of keys) if (!keep.has(k)) await deleteBlob(k);
  const lists = (await idb<IDBValidKey[]>("readonly", (s) => s.getAllKeys(), CANDIDATES)) as string[];
  for (const k of lists) if (!keep.has(k)) await deleteCandidates(k);
  const pending = (await idb<IDBValidKey[]>("readonly", (s) => s.getAllKeys(), PENDING)) as string[];
  for (const k of pending) if (!keep.has(k)) await idb("readwrite", (s) => s.delete(k), PENDING);
}

// ---------- Hàng đợi ảnh từ file JSON ----------
// Nhập file xong thì link ảnh được ghi vào IndexedDB (store "pending", khoá = id của từ). Trang sổ tải
// lần lượt; tải xong / lỗi ảnh nào thì xoá ảnh đó khỏi hàng đợi. Đóng trang giữa chừng thì lần mở sau
// trang sổ đọc lại hàng đợi và tải tiếp. Bấm "Dừng" thì xoá hết hàng đợi.
export type PendingImage = { id: string; url: string; credit?: string; page?: string; source?: string };
type PendingRow = Omit<PendingImage, "id"> & { seq: number };

/** Thêm link ảnh vào hàng đợi (một giao dịch cho cả nghìn link). */
export async function queueImages(items: PendingImage[]) {
  if (!items.length) return;
  const d = await db();
  const base = Date.now() * 1000;
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(PENDING, "readwrite");
    const s = tx.objectStore(PENDING);
    items.forEach(({ id, ...rest }, i) => s.put({ ...rest, seq: base + i } satisfies PendingRow, id));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Các ảnh còn chờ tải, theo đúng thứ tự trong file. */
export async function pendingImages(): Promise<PendingImage[]> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const out: (PendingImage & { seq: number })[] = [];
    const req = d.transaction(PENDING, "readonly").objectStore(PENDING).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return resolve(out.sort((a, b) => a.seq - b.seq).map(({ seq: _seq, ...x }) => x));
      out.push({ ...(c.value as PendingRow), id: c.key as string });
      c.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

/** Bỏ hết hàng đợi (người dùng bấm "Dừng"). */
export const clearPendingImages = () => idb("readwrite", (s) => s.clear(), PENDING).then(() => ({ ok: true }));
const dropPending = (id: string) => idb("readwrite", (s) => s.delete(id), PENDING).catch(() => {});

/**
 * Chuyển danh sách ảnh dự phòng của các từ cũ (word.image.candidates) sang IndexedDB, chỉ giữ ảnh đang dùng
 * trong từ. Giảm khoảng 70% dung lượng sổ. Chạy một lần khi khởi động (từ đã chuyển thì bỏ qua).
 */
export async function migrateCandidates() {
  return enqueue(async () => {
    const words = await getWords();
    let moved = 0;
    for (const w of words) {
      const list = w.image?.candidates;
      if (!w.image || !list) continue;
      await putCandidates(w.id, list);
      w.image = slim(w.image, list);
      moved++;
    }
    if (moved) await setWords(words);
    return moved;
  });
}

/** Thông tin ảnh gọn để lưu trong từ: ảnh đang dùng + số ảnh dự phòng (không kèm danh sách). */
function slim(image: WordImage, list: ImageCandidate[] = []): WordImage {
  const { candidates: _drop, ...rest } = image;
  if (image.status !== "ok") return { ...rest, current: undefined, total: undefined };
  return { ...rest, current: list[image.index ?? 0] ?? image.current, total: list.length || image.total };
}

// ---------- Tìm ảnh ----------
const UA = { "Api-User-Agent": "VocabNotebookExtension/1.0" };

/** Ảnh đại diện bài Wikipedia trùng tên từ; `wiki`: Wikipedia ngôn ngữ nào (vd. "ja" cho từ tiếng Nhật). */
async function fromWikipedia(word: string, wiki = "en"): Promise<ImageCandidate[]> {
  const url =
    `https://${wiki}.wikipedia.org/w/api.php?action=query&format=json&prop=pageimages|pageprops&piprop=thumbnail` +
    `&pithumbsize=${MAX_SIDE}&ppprop=disambiguation&redirects=1&origin=*&titles=${encodeURIComponent(word)}`;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) return [];
  const pages = Object.values((await res.json())?.query?.pages ?? {}) as Array<{
    title?: string;
    thumbnail?: { source: string };
    pageprops?: { disambiguation?: string };
  }>;
  const page = pages[0];
  // Trang định hướng ("Bridge (disambiguation)") thường không có ảnh đúng nghĩa: bỏ qua.
  if (!page?.thumbnail?.source || page.pageprops?.disambiguation !== undefined) return [];
  return [
    {
      src: page.thumbnail.source,
      source: "wikipedia",
      credit: `Wikipedia: ${page.title}`,
      page: `https://${wiki}.wikipedia.org/wiki/${encodeURIComponent((page.title || word).replace(/ /g, "_"))}`,
    },
  ];
}

async function fromOpenverse(word: string): Promise<ImageCandidate[]> {
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(word)}&page_size=6&mature=false&filter_dead=true`;
  const res = await fetch(url);
  if (res.status === 429) throw new Error(tr("bg.imageQuota"));
  if (!res.ok) return [];
  const results = ((await res.json())?.results ?? []) as Array<{
    title?: string;
    creator?: string;
    license?: string;
    license_version?: string;
    thumbnail?: string;
    foreign_landing_url?: string;
  }>;
  return results
    .filter((r) => r.thumbnail)
    .map((r) => ({
      src: r.thumbnail!,
      source: "openverse" as const,
      credit: [r.creator, r.license && `CC ${r.license.toUpperCase()} ${r.license_version || ""}`.trim()].filter(Boolean).join(" · ") || "Openverse",
      page: r.foreign_landing_url || "https://openverse.org",
    }));
}

/** Tải ảnh, thu nhỏ cạnh dài về 480px và nén WebP (OffscreenCanvas chạy được trong service worker). */
// Giới hạn khi tải ảnh (ảnh tự tìm và ảnh từ link người dùng dán):
const MAX_DOWNLOAD = 20 * 1024 * 1024; // 20 MB dữ liệu tải về
const MAX_PIXELS = 50_000_000; // 50 megapixel (vd. 8000×6000); lớn hơn thì giải nén tốn hàng GB RAM
const DOWNLOAD_TIMEOUT = 20_000; // 20 giây

/** Lỗi ảnh có lý do rõ ràng (quá lớn, quá lâu) — khác lỗi mạng / quyền truy cập. */
export class ImageError extends Error {
  constructor(public code: "tooBig" | "tooManyPixels" | "timeout") {
    super(code);
  }
}

/** Đọc kích thước (rộng × cao) từ phần đầu file ảnh, KHÔNG giải nén cả ảnh. Không nhận ra định dạng thì trả null. */
function imageSize(b: Uint8Array): { w: number; h: number } | null {
  const u16 = (i: number) => (b[i]! << 8) | b[i + 1]!;
  const u32 = (i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
  const le16 = (i: number) => b[i]! | (b[i + 1]! << 8);
  const le24 = (i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
  if (b.length < 30) return null;
  if (b[0] === 0x89 && b[1] === 0x50) return { w: u32(16), h: u32(20) }; // PNG (IHDR)
  if (b[0] === 0x47 && b[1] === 0x49) return { w: le16(6), h: le16(8) }; // GIF
  if (b[0] === 0x52 && b[8] === 0x57 && b[9] === 0x45) {
    // WebP: VP8 / VP8L / VP8X
    const kind = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
    if (kind === "VP8 ") return { w: le16(26) & 0x3fff, h: le16(28) & 0x3fff };
    if (kind === "VP8L") return { w: 1 + (le16(21) & 0x3fff), h: 1 + (((b[22]! >> 6) | (b[23]! << 2) | ((b[24]! & 0x0f) << 10)) & 0x3fff) };
    if (kind === "VP8X") return { w: 1 + le24(24), h: 1 + le24(27) };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    // JPEG: tìm khối SOF (chứa kích thước)
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { w: u16(i + 7), h: u16(i + 5) };
      i += 2 + u16(i + 2);
    }
  }
  return null;
}

/** Tải ảnh (tối đa 20 MB, 20 giây, 50 megapixel), thu nhỏ cạnh dài còn 480px và nén WebP. */
async function download(src: string): Promise<Blob> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), DOWNLOAD_TIMEOUT);
  try {
    const res = await fetch(src, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (Number(res.headers.get("content-length")) > MAX_DOWNLOAD) throw new ImageError("tooBig");
    // Đọc dần từng phần và dừng ngay khi vượt 20 MB (máy chủ có thể không báo trước kích thước).
    const reader = res.body!.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_DOWNLOAD) {
        ctrl.abort();
        throw new ImageError("tooBig");
      }
      chunks.push(value as Uint8Array<ArrayBuffer>);
    }
    const head = chunks[0] ?? new Uint8Array();
    const size = imageSize(head.length >= 64 * 1024 ? head : new Uint8Array(await new Blob(chunks.slice(0, 8)).arrayBuffer()));
    if (size && size.w * size.h > MAX_PIXELS) throw new ImageError("tooManyPixels");

    const bitmap = await createImageBitmap(new Blob(chunks, { type: res.headers.get("content-type") || "" })); // không phải ảnh thì lỗi ở đây
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    return canvas.convertToBlob({ type: "image/webp", quality: 0.8 });
  } catch (e) {
    if (ctrl.signal.aborted && !(e instanceof ImageError)) throw new ImageError("timeout");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** Ghi thông tin ảnh vào từ (nếu từ còn đó và chưa bị đổi chữ). */
/** Lưu thông tin ảnh vào từ; `candidates` (nếu có) cất vào IndexedDB, từ chỉ giữ ảnh đang dùng. */
async function saveMeta(id: string, word: string, image: WordImage) {
  const list = image.candidates;
  if (list) await putCandidates(id, list);
  else if (image.status !== "ok") await deleteCandidates(id).catch(() => {});
  return enqueue(async () => {
    const w = await patchWord(id, (x) => {
      if (x.word.toLowerCase() !== word.toLowerCase()) return false;
      x.image = slim(image, list);
    });
    return !!w;
  });
}

/** Thử lần lượt các ảnh từ vị trí `start`; lưu ảnh đầu tiên tải được. */
async function useCandidate(w: Word, candidates: ImageCandidate[], start: number) {
  for (let i = start; i < candidates.length; i++) {
    try {
      const blob = await download(candidates[i]!.src);
      await putBlob(w.id, blob);
      await saveMeta(w.id, w.word, { status: "ok", checkedAt: Date.now(), index: i, candidates, v: Date.now() });
      return { ok: true as const };
    } catch {
      // ảnh hỏng / bị chặn: thử ảnh kế tiếp
    }
  }
  return null;
}

/** Tìm và gắn ảnh cho một từ: khi lưu từ mới (nếu bật "Tự thêm ảnh minh hoạ"), hoặc khi người dùng yêu cầu
 *  (nút "Tìm ảnh" của từng từ, "Tìm ảnh" cho các dòng đang chọn). Không tự tìm khi mở trang sổ / nhập file JSON.
 *  Lỗi `code: "notFound"` là của riêng từ này; lỗi khác (Openverse giới hạn lượt, mất mạng) ném ra ngoài. */
export async function findImage(id: string) {
  const w = await getWord(id);
  if (!w) return { ok: false, code: "notFound", error: tr("bg.notFound") };
  const candidates = await searchImages(w);
  const done = candidates.length ? await useCandidate(w, candidates, 0) : null;
  if (done) return done;
  await saveMeta(w.id, w.word, { status: "none", checkedAt: Date.now() });
  return { ok: false, code: "notFound", error: tr("bg.imageNotFound") };
}

/**
 * Ảnh ứng viên cho một từ:
 *  - tiếng Anh: Wikipedia tiếng Anh + Openverse (như trước);
 *  - tiếng khác (vd. 散歩, gato): Wikipedia của đúng ngôn ngữ đó (ja.wikipedia.org…), rồi dịch từ sang tiếng Anh
 *    để tìm trên Wikipedia tiếng Anh + Openverse (kho ảnh gắn nhãn tiếng Anh); dịch không được thì tìm bằng chữ gốc.
 */
async function searchImages(w: Word): Promise<ImageCandidate[]> {
  const lang = wordLang(w);
  if (lang === "en") return [...(await fromWikipedia(w.word).catch(() => [])), ...(await fromOpenverse(w.word))];
  const wiki = lang.split("-")[0]!.toLowerCase();
  const own = /^[a-z]{2,3}$/.test(wiki) ? await fromWikipedia(w.word, wiki).catch(() => []) : [];
  const english = await translateDetailed(w.word, { from: lang, to: "en", context: w.context })
    .then((t) => t.text)
    .catch(() => "");
  const term = english || w.word;
  return [...own, ...(english ? await fromWikipedia(english).catch(() => []) : []), ...(await fromOpenverse(term))];
}

/** "Ảnh khác": chuyển sang ảnh dự phòng kế tiếp; hết thì quay lại ảnh đầu. */
export async function nextImage(id: string) {
  const w = (await getWord(id));
  if (!w) return { ok: false, error: tr("bg.notFound") };
  const list = await candidatesOf(w);
  if (list.length < 2) return findImage(id);
  const from = ((w.image?.index ?? 0) + 1) % list.length;
  return (await useCandidate(w, list, from)) ?? (await useCandidate(w, list, 0)) ?? { ok: false, error: tr("bg.imageNotFound") };
}

/** Ảnh người dùng tự tải lên / dán / kéo thả (đã thu nhỏ ở phía trang, xem lib/image-file.ts).
 *  Ảnh tự tìm trước đó được giữ lại làm "ảnh khác". */
export async function setUploadedImage(id: string, dataUrl: string) {
  const w = (await getWord(id));
  if (!w) return { ok: false, error: tr("bg.notFound") };
  if (!/^data:image\/(webp|png|jpeg);base64,/.test(dataUrl) || dataUrl.length > 2_000_000) {
    return { ok: false, error: tr("bg.badImage") };
  }
  const blob = await (await fetch(dataUrl)).blob();
  await putBlob(id, blob);
  const others = (await candidatesOf(w)).filter((c) => c.source !== "upload");
  const mine: ImageCandidate = { src: "", source: "upload", credit: "", page: "" };
  await saveMeta(id, w.word, { status: "ok", checkedAt: Date.now(), index: 0, candidates: [mine, ...others], v: Date.now() });
  return { ok: true };
}

/**
 * Ảnh từ link người dùng dán vào. Trang có cho phép (CORS) hoặc extension đã có quyền thì tải được ngay;
 * không thì trả về code "needPermission" + origin để trang sổ xin quyền truy cập riêng trang đó
 * (optional_host_permissions) rồi gọi lại.
 */
export async function setImageFromUrl(id: string, raw: string) {
  const w = (await getWord(id));
  if (!w) return { ok: false, error: tr("bg.notFound") };
  let url: URL;
  try {
    url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error();
  } catch {
    return { ok: false, error: tr("bg.badLink") };
  }
  const origin = `${url.protocol}//${url.host}/*`;
  let blob: Blob;
  try {
    blob = await download(url.href);
  } catch (e) {
    // Ảnh quá lớn / tải quá lâu: báo đúng lý do (không phải chuyện quyền truy cập).
    if (e instanceof ImageError) {
      const key = e.code === "timeout" ? "bg.imageTimeout" : e.code === "tooBig" ? "bg.imageTooBig" : "bg.imageTooManyPixels";
      return { ok: false, error: tr(key) };
    }
    const allowed = await chrome.permissions.contains({ origins: [origin] }).catch(() => false);
    return allowed ? { ok: false, error: tr("bg.linkFailed") } : { ok: false, code: "needPermission", origin, error: tr("bg.linkNeedPermission", { host: url.host }) };
  }
  await putBlob(id, blob);
  // Ảnh từ link tải lại được (khác ảnh tải lên) nên vẫn nằm trong danh sách "Ảnh khác".
  const mine: ImageCandidate = { src: url.href, source: "link", credit: url.host, page: url.href };
  const others = (await candidatesOf(w)).filter((c) => c.source !== "upload" && c.src !== url.href);
  await saveMeta(id, w.word, { status: "ok", checkedAt: Date.now(), index: 0, candidates: [mine, ...others], v: Date.now() });
  return { ok: true };
}

/**
 * Ảnh từ link có sẵn trong file JSON vừa nhập (trang sổ gọi lần lượt từng từ sau khi nhập).
 * Giữ nguồn / ghi công nếu file có (file sao lưu). Không xin quyền truy cập trang: trang chặn tải thì bỏ qua.
 * Mọi lỗi đều là lỗi của riêng ảnh đó (`code`), để việc tải các ảnh khác vẫn tiếp tục.
 */
export async function importImage(item: PendingImage) {
  const res = await importOne(item);
  await dropPending(item.id); // xong (kể cả lỗi riêng ảnh này) thì không tải lại lần sau
  return res;
}
async function importOne({ id, url, credit, page, source }: PendingImage) {
  const w = await getWord(id);
  if (!w) return { ok: false, code: "notFound", error: tr("bg.notFound") };
  let link: URL;
  try {
    link = new URL(String(url).trim());
    if (link.protocol !== "https:" && link.protocol !== "http:") throw new Error();
  } catch {
    return { ok: false, code: "badLink", error: tr("bg.badLink") };
  }
  let blob: Blob;
  try {
    blob = await download(link.href);
  } catch (e) {
    const reason = e instanceof ImageError ? e.code : "failed";
    return { ok: false, code: reason, error: tr("bg.linkFailed") };
  }
  await putBlob(id, blob);
  const mine: ImageCandidate = {
    src: link.href,
    source: source === "wikipedia" || source === "openverse" ? source : "link",
    credit: credit || link.host,
    page: page || link.href,
  };
  await saveMeta(id, w.word, { status: "ok", checkedAt: Date.now(), index: 0, candidates: [mine], v: Date.now() });
  return { ok: true };
}

/** Bỏ ảnh của một từ; đánh dấu "removed" để không tự thêm lại. */
export async function removeImage(id: string) {
  const w = (await getWord(id));
  if (!w) return { ok: false, error: tr("bg.notFound") };
  await deleteBlob(id);
  await saveMeta(id, w.word, { status: "removed", checkedAt: Date.now() });
  return { ok: true };
}

/** Xoá ảnh / danh sách ảnh dự phòng của các từ không còn trong sổ (chạy khi mở trang sổ). */
export async function cleanupImages() {
  await cleanupOrphans(await getWords()).catch(() => {});
  return { ok: true };
}
