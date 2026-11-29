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
import { hasLetter, wordLang } from "../speech-lang";
import { looksEnglish } from "../words";
import { translateDetailed } from "./translate";
import { enqueue, getSettings, getWord, getWords, patchWord, setWords } from "./store";

const DB_NAME = "vocab-images";
const STORE = "images";
const CANDIDATES = "candidates";
const MAX_SIDE = 480;
const RETRY_NONE_MS = 14 * 24 * 60 * 60 * 1000; // không tìm thấy ảnh: 14 ngày sau mới thử lại

export const autoImageOn = async () => (await getSettings()).autoImage !== false;

// ---------- IndexedDB ----------
let dbPromise: Promise<IDBDatabase> | null = null;
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
      if (!d.objectStoreNames.contains(CANDIDATES)) d.createObjectStore(CANDIDATES); // bản 2: danh sách ảnh dự phòng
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
}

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
async function download(src: string): Promise<Blob> {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (Number(res.headers.get("content-length")) > 20 * 1024 * 1024) throw new Error("too big");
  const bitmap = await createImageBitmap(await res.blob()); // không phải ảnh thì lỗi ở đây
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.convertToBlob({ type: "image/webp", quality: 0.8 });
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

/** Tìm và gắn ảnh cho một từ. `force`: tìm lại cả khi đã có ảnh / đã bị xoá ảnh. */
export async function findImage(id: string, { force = false } = {}) {
  const w = (await getWord(id));
  if (!w) return { ok: false, error: tr("bg.notFound") };
  if (!force && w.image && !retryMultilingual(w) && (w.image.status !== "none" || Date.now() - w.image.checkedAt < RETRY_NONE_MS)) {
    return { ok: true, skipped: true };
  }
  const candidates = await searchImages(w);
  if (!candidates.length && !hasLetter(w.word)) {
    await saveMeta(w.id, w.word, { status: "none", checkedAt: Date.now(), ml: true });
    return { ok: false, error: tr("bg.imageNotFound") };
  }
  const done = await useCandidate(w, candidates, 0);
  if (done) return done;
  await saveMeta(w.id, w.word, { status: "none", checkedAt: Date.now(), ml: true });
  return { ok: false, error: tr("bg.imageNotFound") };
}

/** Từ tiếng khác từng bị bỏ qua (bản cũ chỉ tìm ảnh cho từ tiếng Anh): tìm lại ngay, không chờ hạn thử lại. */
const retryMultilingual = (w: Word) => w.image?.status === "none" && !w.image.ml && !looksEnglish(w.word);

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
  if (list.length < 2) return findImage(id, { force: true });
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
  } catch {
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

/** Bỏ ảnh của một từ; đánh dấu "removed" để không tự thêm lại. */
export async function removeImage(id: string) {
  const w = (await getWord(id));
  if (!w) return { ok: false, error: tr("bg.notFound") };
  await deleteBlob(id);
  await saveMeta(id, w.word, { status: "removed", checkedAt: Date.now() });
  return { ok: true };
}

/** Gắn ảnh cho các từ chưa có (tối đa `limit` từ mỗi lần, lần lượt để không bị giới hạn lượt gọi). */
let running = false;
export async function imageMissing(limit = 8) {
  if (running || !(await autoImageOn())) return { ok: true, skipped: true };
  running = true;
  let done = 0;
  try {
    const words = await getWords();
    await cleanupOrphans(words).catch(() => {});
    const todo = words
      .filter((w) => !w.image || retryMultilingual(w) || (w.image.status === "none" && Date.now() - w.image.checkedAt > RETRY_NONE_MS))
      .slice(0, limit);
    for (const w of todo) {
      try {
        if ((await findImage(w.id)).ok) done++;
      } catch {
        break; // mất mạng / hết lượt: dừng, lần sau thử tiếp
      }
    }
  } finally {
    running = false;
  }
  return { ok: true, done };
}
