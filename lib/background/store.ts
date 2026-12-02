// Đọc/ghi sổ từ vựng trong chrome.storage.local (chỉ background ghi; giao diện chỉ đọc qua lib/stores.ts).
//
// CÁCH LƯU (từ bản này): mỗi từ một mục riêng "w:<id>", thứ tự nằm ở "wordIds", tổng số từ ở "wordStats".
// Trước đây cả sổ nằm trong một mảng "words": lưu 1 từ / chấm 1 thẻ phải ghi lại cả sổ (5.000 từ ≈ 12 MB,
// hơn 1 giây) và Chrome gửi cả sổ tới mọi tab đang mở. Giờ chỉ từ nào đổi mới được ghi và gửi đi.
//
// Các hàm getWords / setWords giữ nguyên cách dùng cũ (lấy cả sổ → sửa → ghi lại): setWords tự so với bản
// đã lưu (giữ trong bộ nhớ của service worker) để chỉ ghi những từ thay đổi, xoá những từ bị bỏ.
// Sổ cũ dạng "words" được tự chuyển sang cách lưu mới ở lần đọc đầu tiên.
import { STATS_KEY, STATS_NEXT, WORD_IDS_KEY, WORD_PREFIX, type WordStats } from "../word-keys";
import { srsIsDue } from "../srs";
import type { Settings, Word } from "../types";

const LEGACY_KEY = "words";

// Xếp hàng các thao tác ghi để không bị mất dữ liệu khi lưu nhiều từ cùng lúc.
let queue: Promise<unknown> = Promise.resolve();
export function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn);
  queue = p.catch(() => {});
  return p;
}

/**
 * JSON với các trường xếp theo bảng chữ cái. chrome.storage tự sắp xếp trường của object khi lưu
 * (ghi {word, meaning, id} → đọc / onChanged ra {id, meaning, word}), nên phải so bằng dạng này;
 * so bằng JSON.stringify thường thì lần ghi của chính mình bị coi là "ghi từ nơi khác" → đọc lại cả sổ.
 */
function canon(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]])) : v
  );
}

/** Tóm tắt nhỏ cho nút nổi: tổng số từ + từ đến hạn ôn (cách tính giống huy hiệu "Ôn tập": từ có nghĩa). */
function statsOf(words: Word[], now = Date.now()): WordStats {
  let due = 0;
  const next: number[] = [];
  for (const w of words) {
    if (!w.meaning) continue;
    if (srsIsDue(w, now)) due++;
    else next.push(w.review!.due);
  }
  next.sort((a, b) => a - b);
  return { total: words.length, due, next: next.slice(0, STATS_NEXT) };
}
let statsJson = "";

// ---------- Bản đã lưu, giữ trong bộ nhớ ----------
let ids: string[] | null = null; // thứ tự các từ
let saved = new Map<string, string>(); // id → JSON của từ đã lưu (để biết từ nào đổi)
let loading: Promise<void> | null = null;

async function load() {
  if (ids) return;
  loading ??= (async () => {
    const all = await chrome.storage.local.get(null);
    const legacy = all[LEGACY_KEY];
    if (Array.isArray(legacy) && !Array.isArray(all[WORD_IDS_KEY])) {
      // Chuyển sổ cũ: ghi từng từ + thứ tự trong MỘT lần ghi, xong mới xoá mảng cũ (lỗi giữa chừng thì
      // lần sau chuyển lại, không mất từ nào).
      await write(legacy as Word[], true); // ids vẫn null tới khi ghi xong: nơi khác gọi load() sẽ chờ
      await chrome.storage.local.remove(LEGACY_KEY);
      return;
    }
    if (legacy !== undefined) await chrome.storage.local.remove(LEGACY_KEY); // đã chuyển xong, còn sót mảng cũ
    const order = (Array.isArray(all[WORD_IDS_KEY]) ? all[WORD_IDS_KEY] : []) as string[];
    ids = order.filter((id) => all[WORD_PREFIX + id]);
    saved = new Map(ids.map((id) => [id, canon(all[WORD_PREFIX + id])]));
    // Dọn mục "w:<id>" không còn trong thứ tự (vd. ghi bị ngắt giữa chừng).
    const keep = new Set(ids);
    const orphans = Object.keys(all).filter((k) => k.startsWith(WORD_PREFIX) && !keep.has(k.slice(WORD_PREFIX.length)));
    if (orphans.length) await chrome.storage.local.remove(orphans);
    const stats = statsOf(ids.map((id) => all[WORD_PREFIX + id] as Word));
    statsJson = JSON.stringify(stats);
    if (JSON.stringify(all[STATS_KEY]) !== statsJson) await chrome.storage.local.set({ [STATS_KEY]: stats });
  })().finally(() => (loading = null));
  await loading;
}

/** Ghi phần khác biệt so với bản đã lưu. `all`: ghi lại mọi từ (khi chuyển dữ liệu cũ). */
async function write(words: Word[], all = false) {
  const prevIds = ids ?? [];
  const next = new Map<string, string>();
  const changes: Record<string, unknown> = {};
  const kept: Word[] = [];
  for (const w of words) {
    if (next.has(w.id)) continue; // trùng id (dữ liệu hỏng): giữ bản đầu
    kept.push(w);
    // Đường tắt: từ đọc ra bằng getWords (đã xếp trường) mà không bị sửa thì JSON.stringify trùng y bản đã lưu,
    // khỏi phải sắp xếp trường lại. Chỉ từ mới / đã sửa mới tính canon().
    const plain = JSON.stringify(w);
    const json = plain === saved.get(w.id) ? plain : canon(w);
    next.set(w.id, json);
    if (all || saved.get(w.id) !== json) changes[WORD_PREFIX + w.id] = w;
  }
  const nextIds = [...next.keys()];
  const orderChanged = all || nextIds.length !== prevIds.length || nextIds.some((id, i) => id !== prevIds[i]);
  if (orderChanged) changes[WORD_IDS_KEY] = nextIds;
  // Tóm tắt: ghi khi đổi (thêm / xoá từ, chấm thẻ ôn, sửa nghĩa…).
  const stats = statsOf(kept);
  const sj = JSON.stringify(stats);
  if (all || sj !== statsJson) changes[STATS_KEY] = stats;
  const removed = prevIds.filter((id) => !next.has(id)).map((id) => WORD_PREFIX + id);

  // Cập nhật bản nhớ tạm TRƯỚC khi ghi, để sự kiện onChanged của chính lần ghi này không bị coi là "ghi từ nơi khác".
  const before = { ids, saved };
  ids = nextIds;
  saved = next;
  const beforeStats = statsJson;
  statsJson = sj;
  try {
    if (Object.keys(changes).length) await chrome.storage.local.set(changes);
    if (removed.length) await chrome.storage.local.remove(removed);
  } catch (e) {
    ({ ids, saved } = before); // ghi lỗi: giữ bản cũ
    statsJson = beforeStats;
    throw e;
  }
}

// Sổ bị ghi từ nơi khác (không qua các hàm ở đây, vd. khôi phục dữ liệu, công cụ dev): bỏ bản nhớ tạm
// để lần đọc sau tải lại từ storage (và chuyển sổ cũ nếu có).
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !ids) return;
  for (const [key, { newValue }] of Object.entries(changes)) {
    const foreign =
      key === LEGACY_KEY
        ? newValue !== undefined
        : key === WORD_IDS_KEY
          ? JSON.stringify(newValue ?? []) !== JSON.stringify(ids)
          : key.startsWith(WORD_PREFIX) && (newValue === undefined ? saved.has(key.slice(WORD_PREFIX.length)) : saved.get(key.slice(WORD_PREFIX.length)) !== canon(newValue));
    if (foreign) {
      ids = null;
      saved = new Map();
      return;
    }
  }
});

/** Cả sổ (bản sao: sửa thoải mái, chỉ lưu khi gọi setWords). */
export async function getWords(): Promise<Word[]> {
  await load();
  return ids!.map((id) => JSON.parse(saved.get(id)!) as Word);
}

/** Một từ theo id (nhanh hơn getWords khi chỉ cần đọc một từ). */
export async function getWord(id: string | undefined): Promise<Word | undefined> {
  await load();
  const json = id ? saved.get(id) : undefined;
  return json ? (JSON.parse(json) as Word) : undefined;
}

/** Lưu cả sổ: chỉ những từ thay đổi / thêm / xoá thật sự được ghi. */
export async function setWords(words: Word[]) {
  await load();
  await write(words);
}

/**
 * Sửa một từ: chỉ đọc / ghi đúng mục của từ đó (nhanh, không phụ thuộc số từ trong sổ).
 * `fn` sửa trực tiếp lên từ; trả về false để huỷ (không ghi). Trả về từ sau khi sửa, hoặc undefined nếu không có / huỷ.
 * Gọi bên trong enqueue() nếu cần tránh ghi chồng với thao tác khác.
 */
export async function patchWord(id: string | undefined, fn: (w: Word) => boolean | void): Promise<Word | undefined> {
  await load();
  const json = id ? saved.get(id) : undefined;
  if (!id || !json) return undefined;
  const w = JSON.parse(json) as Word;
  const hadMeaning = !!w.meaning;
  const prevDue = w.review?.due;
  if (fn(w) === false) return undefined;
  const next = canon(w);
  if (next !== json) {
    saved.set(id, next); // trước khi ghi (xem write())
    const changes: Record<string, unknown> = { [WORD_PREFIX + id]: w };
    const beforeStats = statsJson;
    // Chỉ tính lại wordStats khi sửa nghĩa hoặc lịch ôn (không tốn công khi chỉ cập nhật ảnh / từ điển).
    if (!!w.meaning !== hadMeaning || w.review?.due !== prevDue) {
      const stats = statsOf(ids!.map((k) => JSON.parse(saved.get(k)!) as Word));
      const sj = JSON.stringify(stats);
      if (sj !== statsJson) {
        statsJson = sj;
        changes[STATS_KEY] = stats;
      }
    }
    try {
      await chrome.storage.local.set(changes);
    } catch (e) {
      saved.set(id, json);
      statsJson = beforeStats;
      throw e;
    }
  }
  return w;
}

export async function getSettings(): Promise<Settings> {
  const { settings = {} } = await chrome.storage.local.get("settings");
  return settings as Settings;
}
