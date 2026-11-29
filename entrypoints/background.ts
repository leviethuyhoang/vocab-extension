// Service worker: nơi duy nhất ghi dữ liệu từ vựng; nhận lệnh từ popup, các trang và bảng nổi.
import { getWords } from "@/lib/background/store";
import { lookupEntry } from "@/lib/background/dictionary";
import { dictate, recognizeSpeech } from "@/lib/background/google-stt";
import { checkGoogle, watchGoogleKey } from "@/lib/background/google-check";
import { getGoogleUsage, GOOGLE_FREE } from "@/lib/background/google-usage";
import { findImage, migrateCandidates, getImageDataUrl, imageMissing, imageUsage, nextImage, removeImage, setImageFromUrl, setUploadedImage } from "@/lib/background/images";
import { onLocaleChange, tr } from "@/lib/i18n/bg";
import type { Result, SaveData } from "@/lib/types";
import { enrichMissing } from "@/lib/background/dictionary";
import { speakWord } from "@/lib/background/speech";
import { fillMeaning, testTranslate, translateDetailed, translateMissing, translateText } from "@/lib/background/translate";
import {
  bulkTags,
  deleteAllWords,
  deleteTag,
  deleteWords,
  importWords,
  renameTag,
  reviewResult,
  saveWord,
  updateWord,
} from "@/lib/background/vocab";

export default defineBackground(() => {
  // ---------- Menu chuột phải ----------
  chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({ id: "save-word", title: tr("bg.menuSave"), contexts: ["selection"] });
    });
  });
  // Đổi ngôn ngữ trong Cài đặt thì đổi luôn chữ trên menu chuột phải.
  watchGoogleKey();
  // Sổ cũ: chuyển sang cách lưu mới (mỗi từ một mục) và cất danh sách ảnh dự phòng vào IndexedDB.
  migrateCandidates().catch((e) => console.warn("[Sổ từ vựng] Chuyển ảnh dự phòng lỗi:", e));
  onLocaleChange(() => chrome.contextMenus.update("save-word", { title: tr("bg.menuSave") }, () => void chrome.runtime.lastError));

  // Hỏi bảng nổi trên trang lấy từ + câu ngữ cảnh. Trang không có content script
  // (chrome://, Web Store, tab mở trước khi cài) thì trả về null.
  async function askTabForSelection(tabId: number): Promise<SaveData | null> {
    try {
      return await chrome.tabs.sendMessage(tabId, { type: "GET_SELECTION" });
    } catch {
      return null;
    }
  }

  async function notifyTab(tabId: number, result: Result & { duplicate?: boolean; entry?: { word: string; count: number; meaning: string } }) {
    const text = result.ok
      ? result.duplicate
        ? tr("content.duplicate", { word: result.entry!.word, count: result.entry!.count })
        : result.entry!.meaning
          ? tr("content.savedWithMeaning", { word: result.entry!.word, meaning: result.entry!.meaning })
          : tr("content.saved", { word: result.entry!.word })
      : result.error;
    try {
      await chrome.tabs.sendMessage(tabId, { type: "SHOW_TOAST", text, ok: result.ok });
    } catch {
      // Không có content script thì báo bằng huy hiệu trên icon.
      chrome.action.setBadgeBackgroundColor({ color: result.ok ? "#16a34a" : "#dc2626" });
      chrome.action.setBadgeText({ text: result.ok ? "✓" : "!" });
      setTimeout(() => chrome.action.setBadgeText({ text: "" }), 2000);
    }
  }

  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== "save-word" || !tab?.id) return;
    const sel = await askTabForSelection(tab.id);
    const result = await saveWord(
      sel?.word ? sel : { word: info.selectionText || "", url: info.pageUrl || tab.url, title: tab.title }
    );
    notifyTab(tab.id, result);
  });

  // ---------- Phím tắt Alt+Shift+S ----------
  chrome.commands.onCommand.addListener(async (command, tab) => {
    if (command !== "save-selection" || !tab?.id) return;
    const sel = await askTabForSelection(tab.id);
    if (!sel?.word) return notifyTab(tab.id, { ok: false, error: tr("bg.selectFirst") });
    notifyTab(tab.id, await saveWord(sel));
  });

  // ---------- Lệnh từ popup, các trang và bảng nổi ----------
  type Msg = Record<string, any>;
  const handlers: Record<string, (msg: Msg) => Promise<unknown>> = {
    SAVE_WORD: (m) => saveWord(m.data),
    UPDATE_WORD: (m) => updateWord(m.id, m.changes || {}),
    DELETE_WORD: (m) => deleteWords([m.id]),
    DELETE_MANY: (m) => deleteWords(Array.isArray(m.ids) ? m.ids : []),
    DELETE_ALL: () => deleteAllWords(),
    IMPORT: (m) => importWords(m.words),
    TAGS_BULK: (m) => bulkTags(m),
    TAG_RENAME: (m) => renameTag(m),
    TAG_DELETE: (m) => deleteTag(m),
    REVIEW_RESULT: (m) => reviewResult(m),
    SPEAK: (m) => speakWord(m),
    ENRICH_MISSING: () => enrichMissing(),
    // Có id: dịch và điền nghĩa cho từ đã lưu. Có text: chỉ dịch thử (gợi ý trong ô nhập).
    TRANSLATE: (m) =>
      m.id ? fillMeaning(m.id, { overwrite: !!m.overwrite }) : translateText(m.text || "").then((meaning) => ({ ok: true, meaning })),
    TRANSLATE_MISSING: (m) => translateMissing(m),
    // Thẻ tra từ khi bôi đen: định nghĩa tiếng Anh (Free Dictionary API) + từ đã có trong sổ chưa
    LOOKUP: async (m) => {
      const word = String(m.word || "").trim();
      const [{ dict, senses }, words] = await Promise.all([lookupEntry(word).catch(() => ({ dict: null, senses: [] })), getWords()]);
      const saved = words.find((w) => w.word.toLowerCase() === word.toLowerCase());
      return {
        ok: true,
        found: !!dict?.found && senses.length > 0,
        phonetic: dict?.phonetic || "",
        senses,
        saved: saved ? { id: saved.id, meaning: saved.meaning, meaningAuto: !!saved.meaningAuto } : null,
      };
    },
    // Bản dịch cho thẻ tra từ (theo "Dịch sang" + dịch vụ dịch đang chọn): nghĩa của từ + câu định nghĩa
    LOOKUP_TRANSLATE: async (m) => {
      // Từ tiếng khác (vd. tiếng Nhật): dịch vụ dịch tự nhận diện, trả về ngôn ngữ gốc `from`.
      const [word, definition] = await Promise.all([
        translateDetailed(String(m.word || ""), { context: String(m.context || "") }),
        m.definition ? translateText(String(m.definition), { sentence: true, from: "en" }) : Promise.resolve(""),
      ]);
      return { ok: true, meaning: word.text, definition, from: word.from, same: !!word.same };
    },
    TRANSLATE_TEST: (m) => testTranslate(m.provider, m.apiKey),
    // Google Cloud: kiểm tra key cho từng dịch vụ + bộ đếm mức dùng trong tháng
    // Kiểm tra Google API key với cả 3 API (Dịch, Giọng đọc, Luyện phát âm); kết quả cũng lưu vào storage.
    GOOGLE_CHECK: async (m) => ({ ok: true, check: await checkGoogle(m.apiKey ? String(m.apiKey) : undefined) }),
    GOOGLE_USAGE: async () => ({ ok: true, usage: await getGoogleUsage(), free: GOOGLE_FREE }),
    // Luyện phát âm: nhận diện đoạn ghi âm (base64 WebM/Opus) bằng Google Speech-to-Text
    STT_RECOGNIZE: async (m) => {
      const s = await chrome.storage.local.get("settings");
      const settings = (s.settings || {}) as { googleApiKey?: string; accent?: string };
      const heard = await recognizeSpeech({
        audio: String(m.audio || ""),
        word: String(m.word || ""),
        accent: settings.accent === "uk" ? "uk" : "us",
        seconds: Number(m.seconds) || 1,
        apiKey: settings.googleApiKey?.trim() || "",
      });
      return { ok: true, heard };
    },
    // Nhập bằng giọng nói trong form thêm từ: nhận diện theo ngôn ngữ của ô (từ tiếng Anh / nghĩa tiếng Việt…)
    STT_DICTATE: async (m) => {
      const s = await chrome.storage.local.get("settings");
      const apiKey = ((s.settings || {}) as { googleApiKey?: string }).googleApiKey?.trim() || "";
      const text = await dictate({ audio: String(m.audio || ""), languageCode: String(m.lang || "en-US"), seconds: Number(m.seconds) || 1, apiKey });
      return { ok: true, text };
    },
    // Content script không được gọi chrome.tabs, nên nhờ background mở trang sổ đầy đủ.
    // Content script nhờ mở trang của extension; chỉ cho phép trang sổ / ôn tập.
    // Ảnh minh hoạ (lib/background/images.ts)
    GET_IMAGE: (m) => getImageDataUrl(m.id).then((dataUrl) => ({ ok: !!dataUrl, dataUrl })),
    IMAGE_FIND: (m) => findImage(m.id, { force: true }),
    IMAGE_NEXT: (m) => nextImage(m.id),
    IMAGE_REMOVE: (m) => removeImage(m.id),
    IMAGE_SET: (m) => setUploadedImage(m.id, String(m.dataUrl || "")),
    IMAGE_URL: (m) => setImageFromUrl(m.id, String(m.url || "")),
    IMAGE_MISSING: () => imageMissing(),
    IMAGE_USAGE: () => imageUsage().then((u) => ({ ok: true, ...u })),
    OPEN_FULL: (m) => {
      const path = typeof m.path === "string" && /^(vocab|review)\.html([?#].*)?$/.test(m.path) ? m.path : "vocab.html";
      return chrome.tabs.create({ url: chrome.runtime.getURL(path) }).then(() => ({ ok: true }));
    },
  };

  chrome.runtime.onMessage.addListener((msg: Msg, _sender, sendResponse) => {
    if (msg?.target === "offscreen") return false; // tin dành cho offscreen document
    const handler = handlers[msg?.type];
    if (!handler) return false;
    handler(msg)
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: (e as Error)?.message || String(e) }));
    return true; // giữ kênh mở cho phản hồi bất đồng bộ
  });
});
