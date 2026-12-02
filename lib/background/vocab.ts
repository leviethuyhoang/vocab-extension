// Thêm / sửa / xoá / nhập từ vựng, quản lý tag, lưu kết quả ôn tập. Mọi thao tác ghi đều xếp hàng (enqueue).
import { autoImageOn, findImage, queueImages } from "./images";
import { tr } from "@/lib/i18n/bg";
import { isRating, SRS_MAX_BOX, srsNext } from "../srs";
import type { Rating, SaveData, Word } from "../types";
import { guessSourceLang, hasLetter } from "../lang";
import { clip, IMPORT_LIMITS, MAX_WORD_LEN, normalize, safeCount, safeDict, safeHttpUrl, safeReview, safeTime, sanitizeTags } from "../words";
import { enrichWord } from "./dictionary";
import { enqueue, getWords, patchWord, setWords } from "./store";
import { autoTranslateOn, fillMeaning, translateDetailed, withTimeout } from "./translate";

// ---------- Tag ----------

/** Bảng tag đã có trong sổ: chữ thường → cách viết đang dùng. Dựng MỘT lần cho mỗi thao tác
 *  (trước đây dựng lại cho từng từ khi nhập / gắn tag hàng loạt: thời gian tăng theo bình phương số từ). */
function tagIndex(words: Pick<Word, "tags">[]) {
  const known = new Map<string, string>();
  for (const w of words) for (const t of w.tags || []) if (!known.has(t.toLowerCase())) known.set(t.toLowerCase(), t);
  return known;
}

/** Dùng lại cách viết hoa/thường của tag đã có trong sổ ("IELTS" và "ielts" là một tag).
 *  Tag mới được ghi thêm vào bảng, để các từ sau dùng cùng cách viết. */
function canonicalTags(tags: string[], known: Map<string, string>) {
  return tags.map((t) => {
    const key = t.toLowerCase();
    if (!known.has(key)) known.set(key, t);
    return known.get(key)!;
  });
}

const mergeTags = (current: string[] | undefined, extra: unknown, known: Map<string, string>) =>
  canonicalTags(sanitizeTags([...(current || []), ...sanitizeTags(extra)]), known);

/** Gắn thêm và/hoặc gỡ tag cho nhiều từ cùng lúc. */
export function bulkTags({ ids, add, remove }: { ids?: string[]; add?: unknown; remove?: unknown }) {
  return enqueue(async () => {
    const words = await getWords();
    const target = new Set(ids || []);
    const removeKeys = new Set(sanitizeTags(remove).map((t) => t.toLowerCase()));
    const known = tagIndex(words);
    let changed = 0;
    for (const w of words) {
      if (!target.has(w.id)) continue;
      const kept = (w.tags || []).filter((t) => !removeKeys.has(t.toLowerCase()));
      w.tags = mergeTags(kept, add, known);
      w.updatedAt = Date.now();
      changed++;
    }
    await setWords(words);
    return { ok: true, changed };
  });
}

/** Đổi tên tag trên toàn bộ sổ (đổi thành tên đã có thì hai tag được gộp làm một). */
export function renameTag({ from, to }: { from?: string; to?: string }) {
  return enqueue(async () => {
    const [newName] = sanitizeTags([to]);
    const fromKey = String(from || "").toLowerCase();
    if (!newName || !fromKey) return { ok: false, error: tr("bg.badTag") };
    const words = await getWords();
    const others = words.map((w) => ({ tags: (w.tags || []).filter((t) => t.toLowerCase() !== fromKey) }));
    const [canonical] = canonicalTags([newName], tagIndex(others));
    let changed = 0;
    for (const w of words) {
      if (!(w.tags || []).some((t) => t.toLowerCase() === fromKey)) continue;
      w.tags = sanitizeTags(w.tags.map((t) => (t.toLowerCase() === fromKey ? canonical : t)));
      changed++;
    }
    await setWords(words);
    return { ok: true, changed, tag: canonical };
  });
}

export function deleteTag({ tag }: { tag?: string }) {
  return enqueue(async () => {
    const key = String(tag || "").toLowerCase();
    const words = await getWords();
    let changed = 0;
    for (const w of words) {
      const before = (w.tags || []).length;
      w.tags = (w.tags || []).filter((t) => t.toLowerCase() !== key);
      if (w.tags.length !== before) changed++;
    }
    await setWords(words);
    return { ok: true, changed };
  });
}

// ---------- Lưu / sửa / xoá ----------

/**
 * Lưu từ. Nếu chưa có nghĩa và đang bật "tự dịch", dịch trước (chờ tối đa 2,5 giây) để thông báo
 * "Đã lưu" hiện luôn nghĩa; dịch chậm hơn thì lưu trước, dịch bổ sung sau.
 */
export async function saveWord(input: SaveData) {
  const data: SaveData & { translateLater?: boolean } = { ...input };
  const word = normalize(data.word);
  if (!(data.meaning || "").trim() && hasLetter(word) && (await autoTranslateOn())) {
    const existing = (await getWords()).find((w) => w.word.toLowerCase() === word.toLowerCase());
    if (!existing || !existing.meaning) {
      try {
        const { text: meaning, from } = await withTimeout(translateDetailed(word, { from: data.lang || existing?.lang, context: data.context }), 2500);
        if (meaning) Object.assign(data, { meaning, meaningAuto: true });
        if (from) data.lang = from;
      } catch {
        data.translateLater = true;
      }
    }
  }
  const res = await saveWordNow(data);
  if (res.ok && data.translateLater && res.entry) fillMeaning(res.entry.id).catch(() => {});
  return res;
}

function saveWordNow({ word: rawWord, meaning: rawMeaning = "", meaningAuto = false, lang: rawLang, context = "", url = "", title = "", tags }: SaveData) {
  return enqueue(async (): Promise<{ ok: boolean; error?: string; duplicate?: boolean; entry?: Word }> => {
    const word = normalize(rawWord);
    const meaning = (rawMeaning || "").trim();
    // Ngôn ngữ của từ: do dịch vụ dịch nhận ra, không thì đoán theo chữ viết. Tiếng Anh thì không ghi (mặc định).
    const guessed = rawLang || guessSourceLang(word, context);
    const lang = guessed && guessed !== "en" ? guessed : undefined;
    if (!word) return { ok: false, error: tr("bg.emptyWord") };
    if (word.length > MAX_WORD_LEN) return { ok: false, error: tr("bg.tooLong", { max: MAX_WORD_LEN }) };

    const words = await getWords();
    const now = Date.now();
    const existing = words.find((w) => w.word.toLowerCase() === word.toLowerCase());

    if (existing) {
      existing.count = (existing.count || 1) + 1;
      if (meaning) {
        existing.meaning = meaning;
        existing.meaningAuto = !!meaningAuto;
      }
      if (context && !existing.context) Object.assign(existing, { context, url, title });
      if (lang && !existing.lang) existing.lang = lang;
      if (tags) existing.tags = mergeTags(existing.tags, tags, tagIndex(words));
      existing.updatedAt = now;
      await setWords(words);
      return { ok: true, duplicate: true, entry: existing };
    }

    const entry: Word = {
      id: crypto.randomUUID(),
      word,
      meaning,
      meaningAuto: !!(meaning && meaningAuto),
      ...(lang ? { lang } : {}),
      context,
      url,
      title,
      tags: mergeTags([], tags, tagIndex(words)),
      count: 1,
      createdAt: now,
      updatedAt: now,
    };
    words.unshift(entry);
    await setWords(words);
    enrichWord(entry.id).catch(() => {}); // tra từ điển ngầm để có phiên âm + file đọc
    autoImageOn().then((on) => void (on && findImage(entry.id).catch(() => {}))); // tìm ảnh minh hoạ ngầm khi lưu từ
    return { ok: true, entry };
  });
}

export function updateWord(id: string, changes: { word?: string; meaning?: string; meaningAuto?: boolean; tags?: unknown }) {
  return enqueue(async () => {
    const words = await getWords();
    const w = words.find((x) => x.id === id);
    if (!w) return { ok: false, error: tr("bg.notFound") };
    let renamed = false;
    if (typeof changes.word === "string") {
      const word = normalize(changes.word);
      if (!word) return { ok: false, error: tr("bg.emptyWord") };
      if (word.length > MAX_WORD_LEN) return { ok: false, error: tr("bg.maxLen", { max: MAX_WORD_LEN }) };
      const clash = words.find((x) => x.id !== id && x.word.toLowerCase() === word.toLowerCase());
      if (clash) return { ok: false, error: tr("bg.exists", { word: clash.word }) };
      if (word.toLowerCase() !== w.word.toLowerCase()) {
        delete w.dict; // đổi từ thì phiên âm cũ không còn đúng
        delete w.noMeaningAt; // chữ mới: cho dịch tự động thử lại
        const g = guessSourceLang(word); // đổi từ thì ngôn ngữ cũng có thể đổi
        if (g && g !== "en") w.lang = g;
        else delete w.lang;
        if (w.image?.status !== "removed") delete w.image; // ảnh cũ cũng vậy (tìm lại bên dưới)
        renamed = true;
      }
      w.word = word;
    }
    if (typeof changes.meaning === "string") {
      w.meaning = changes.meaning.trim();
      w.meaningAuto = !!(w.meaning && changes.meaningAuto); // người dùng tự sửa thì bỏ nhãn "tự dịch"
    }
    if (changes.tags !== undefined) {
      w.tags = canonicalTags(sanitizeTags(changes.tags), tagIndex(words.filter((x) => x.id !== id)));
    }
    w.updatedAt = Date.now();
    await setWords(words);
    if (renamed) {
      enrichWord(id).catch(() => {});
      autoImageOn().then((on) => void (on && findImage(id).catch(() => {}))); // đổi chữ: tìm ảnh cho chữ mới
    }
    return { ok: true };
  });
}

export function deleteWords(ids: string[]) {
  return enqueue(async () => {
    const remove = new Set(ids);
    const words = await getWords();
    await setWords(words.filter((w) => !remove.has(w.id)));
    return { ok: true };
  });
}

/** Xoá toàn bộ sổ (cài đặt vẫn giữ nguyên). Trang gọi lệnh này đã hỏi xác nhận trước. */
export function deleteAllWords() {
  return enqueue(async () => {
    const removed = (await getWords()).length;
    await setWords([]);
    return { ok: true, removed };
  });
}

/** Khôi phục từ vừa xoá (nút "Hoàn tác"): giữ nguyên id và thông tin ảnh để nối lại Blob trong IndexedDB. */
export function restoreWords(items: unknown) {
  return enqueue(async () => {
    if (!Array.isArray(items)) return { ok: false, error: tr("bg.badFile") };
    const words = await getWords();
    const byId = new Set(words.map((w) => w.id));
    const byKey = new Set(words.map((w) => w.word.toLowerCase()));
    let added = 0;
    for (const raw of items as Word[]) {
      if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !raw.id) continue;
      const word = normalize(raw.word);
      if (!word || word.length > MAX_WORD_LEN) continue;
      const key = word.toLowerCase();
      if (byId.has(raw.id) || byKey.has(key)) continue;
      words.push({ ...raw, word });
      byId.add(raw.id);
      byKey.add(key);
      added++;
    }
    if (added) {
      words.sort((a, b) => b.createdAt - a.createdAt);
      await setWords(words);
    }
    return { ok: true, added };
  });
}

/** Lưu kết quả một thẻ ôn tập và tính lịch ôn kế tiếp. */
export function reviewResult({ id, rating }: { id?: string; rating?: unknown }) {
  return enqueue(async () => {
    if (!isRating(rating)) return { ok: false, error: tr("bg.badRating") };
    const w = await patchWord(id, (x) => void (x.review = srsNext(x.review, rating as Rating)));
    if (!w) return { ok: false, error: tr("bg.notFound") };
    return { ok: true, review: w.review };
  });
}

/** Link ảnh trong file nhập (cột "Ảnh" của CSV, hoặc JSON cũ): "image": "https://…", "imageUrl": "https://…", hoặc dạng file sao lưu
 *  ("image": { current: { src, credit, page, source } }). Ảnh tự tải lên (không có link) thì không có. */
function imageFromJson(raw: Record<string, unknown>): ImportImage | null {
  const img = raw.image as Record<string, unknown> | string | undefined;
  const cur = (img && typeof img === "object" ? img.current : undefined) as Record<string, unknown> | undefined;
  const src = typeof img === "string" ? img : typeof raw.imageUrl === "string" ? raw.imageUrl : typeof cur?.src === "string" ? cur.src : "";
  const url = safeHttpUrl(src);
  if (!url) return null;
  return {
    url,
    credit: typeof cur?.credit === "string" ? clip(cur.credit, IMPORT_LIMITS.title).text || undefined : undefined,
    page: safeHttpUrl(cur?.page) || undefined,
    source: cur?.source === "wikipedia" || cur?.source === "openverse" ? cur.source : undefined,
  };
}
export type ImportImage = { url: string; credit?: string; page?: string; source?: "wikipedia" | "openverse" };

/** Nhập từ file CSV (trang sổ đã đọc thành danh sách) hoặc file JSON sao lưu của bản cũ. Bỏ qua từ đã có.
 *  Link ảnh của các từ mới được đưa vào hàng đợi (images.ts) để trang sổ tải lần lượt (IMAGE_IMPORT);
 *  trả về `images`: số ảnh chờ tải. */
export function importWords(items: unknown) {
  return enqueue(async () => {
    if (!Array.isArray(items)) return { ok: false, error: tr("bg.badFile") };
    const words = await getWords();
    const byKey = new Map(words.map((w) => [w.word.toLowerCase(), w]));
    const known = tagIndex(words);
    let added = 0;
    const images: ({ id: string } & ImportImage)[] = [];
    // Đếm để báo lại cho người dùng: dòng trùng / không hợp lệ / ô bị cắt ngắn / dòng vượt giới hạn.
    const skipped = { duplicate: 0, invalid: 0, clipped: 0, overLimit: Math.max(0, items.length - IMPORT_LIMITS.rows) };
    const now = Date.now();
    for (const raw of items.slice(0, IMPORT_LIMITS.rows) as Record<string, unknown>[]) {
      if (!raw || typeof raw !== "object") {
        skipped.invalid++;
        continue;
      }
      const word = normalize(raw.word);
      if (!word || word.length > MAX_WORD_LEN) {
        skipped.invalid++;
        continue;
      }
      if (byKey.has(word.toLowerCase())) {
        skipped.duplicate++;
        continue;
      }
      const meaning = clip(raw.meaning, IMPORT_LIMITS.meaning);
      const context = clip(raw.context, IMPORT_LIMITS.context);
      const title = clip(raw.title, IMPORT_LIMITS.title);
      if (meaning.cut || context.cut || title.cut) skipped.clipped++;
      const entry: Word = {
        id: crypto.randomUUID(),
        word,
        meaning: meaning.text,
        meaningAuto: raw.meaningAuto === true,
        context: context.text,
        url: safeHttpUrl(raw.url),
        title: title.text,
        tags: canonicalTags(sanitizeTags(raw.tags), known),
        count: safeCount(raw.count),
        createdAt: safeTime(raw.createdAt, now) ?? now,
        updatedAt: now,
      };
      if (typeof raw.lang === "string" && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(raw.lang)) entry.lang = raw.lang;
      const dict = safeDict(raw.dict, now);
      if (dict) entry.dict = dict;
      const review = safeReview(raw.review, SRS_MAX_BOX, now); // giữ tiến độ ôn tập (sai dạng thì coi như chưa ôn)
      if (review) entry.review = review;
      words.push(entry);
      byKey.set(word.toLowerCase(), entry);
      added++;
      const image = imageFromJson(raw);
      if (image) images.push({ id: entry.id, ...image });
    }
    words.sort((a, b) => b.createdAt - a.createdAt);
    await setWords(words);
    await queueImages(images).catch(() => {});
    return { ok: true, added, images: images.length, skipped };
  });
}
