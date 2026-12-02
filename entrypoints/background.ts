// Service worker: nơi duy nhất ghi dữ liệu từ vựng; nhận lệnh từ popup, các trang và bảng nổi.
import { getSettings, getWords } from "@/lib/background/store";
import { lookupEntry } from "@/lib/background/dictionary";
import { dictate, recognizeSpeech } from "@/lib/background/google-stt";
import { checkGoogle, watchGoogleKey } from "@/lib/background/google-check";
import { getGoogleUsage, GOOGLE_FREE } from "@/lib/background/google-usage";
import { importImage, pendingImages, clearPendingImages, findImage, migrateCandidates, getImageDataUrl, cleanupImages, imageUsage, nextImage, removeImage, setImageFromUrl, setUploadedImage } from "@/lib/background/images";
import { onLocaleChange, tr } from "@/lib/i18n/bg";
import type { Result, SaveData } from "@/lib/types";
import { enrichMissing } from "@/lib/background/dictionary";
import { ensureOffscreen, speakWord } from "@/lib/background/speech";
import { fillMeaning, testTranslate, translateDetailed, translateText } from "@/lib/background/translate";
import {
  bulkTags,
  deleteAllWords,
  deleteTag,
  deleteWords,
  importWords,
  renameTag,
  restoreWords,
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
  const googleKey = async () => (await getSettings()).googleApiKey?.trim() || "";
  // Phiên nhập bằng giọng nói qua offscreen cho bảng nổi trên trang web (lưu tab đang nghe để chuyển kết quả về).
  let dictateTab: { id: string; tabId: number; lang: string } | null = null;
  chrome.tabs.onRemoved.addListener((tabId) => {
    if (dictateTab?.tabId !== tabId) return;
    const id = dictateTab.id;
    dictateTab = null;
    chrome.runtime.sendMessage({ target: "offscreen", type: "DICTATE_STOP", id }).catch(() => {});
  });

  const handlers: Record<string, (msg: Msg, sender: chrome.runtime.MessageSender) => Promise<unknown>> = {
    // ---------- Sổ từ vựng (lib/background/vocab.ts) ----------
    SAVE_WORD: (m) => saveWord(m.data),
    UPDATE_WORD: (m) => updateWord(m.id, m.changes || {}),
    DELETE_WORD: (m) => deleteWords([m.id]),
    DELETE_MANY: (m) => deleteWords(Array.isArray(m.ids) ? m.ids : []),
    DELETE_ALL: () => deleteAllWords(),
    IMPORT: (m) => importWords(m.words),
    RESTORE_WORDS: (m) => restoreWords(m.words),
    TAGS_BULK: (m) => bulkTags(m),
    TAG_RENAME: (m) => renameTag(m),
    TAG_DELETE: (m) => deleteTag(m),
    REVIEW_RESULT: (m) => reviewResult(m),

    // ---------- Phát âm, từ điển ----------
    SPEAK: (m) => speakWord(m),
    ENRICH_MISSING: () => enrichMissing(),

    // ---------- Dịch (lib/background/translate.ts) ----------
    // Có id: dịch và điền nghĩa cho từ đã lưu. Có text: chỉ dịch thử (gợi ý trong ô nhập).
    TRANSLATE: (m) =>
      m.id ? fillMeaning(m.id, { overwrite: !!m.overwrite }) : translateText(m.text || "").then((meaning) => ({ ok: true, meaning })),
    TRANSLATE_TEST: (m) => testTranslate(m.provider, m.apiKey),

    // ---------- Thẻ tra từ khi bôi đen ----------
    // Định nghĩa tiếng Anh (Free Dictionary API) + từ đã có trong sổ chưa.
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
    // Bản dịch (theo "Dịch sang"): nghĩa của từ + câu định nghĩa. Từ tiếng khác: trả về ngôn ngữ gốc `from`.
    LOOKUP_TRANSLATE: async (m) => {
      const [word, definition] = await Promise.all([
        translateDetailed(String(m.word || ""), { context: String(m.context || "") }),
        m.definition ? translateText(String(m.definition), { sentence: true, from: "en" }) : Promise.resolve(""),
      ]);
      return { ok: true, meaning: word.text, definition, from: word.from, same: !!word.same };
    },

    // ---------- Google Cloud (API key của người dùng) ----------
    // Kiểm tra key với cả 3 API (Dịch, Giọng đọc, Luyện phát âm); kết quả cũng lưu vào storage.
    GOOGLE_CHECK: async (m) => ({ ok: true, check: await checkGoogle(m.apiKey ? String(m.apiKey) : undefined) }),
    GOOGLE_USAGE: async () => ({ ok: true, usage: await getGoogleUsage(), free: GOOGLE_FREE }),
    // Luyện phát âm: nhận diện đoạn ghi âm (base64 WebM/Opus) và trả về các cách Google nghe được.
    STT_RECOGNIZE: async (m) => {
      const s = await getSettings();
      const heard = await recognizeSpeech({
        audio: String(m.audio || ""),
        word: String(m.word || ""),
        accent: s.accent === "uk" ? "uk" : "us",
        seconds: Number(m.seconds) || 1,
        apiKey: s.googleApiKey?.trim() || "",
      });
      return { ok: true, heard };
    },
    // Nhập bằng giọng nói trong form thêm từ: nhận diện theo ngôn ngữ của ô (từ tiếng Anh / nghĩa tiếng Việt…).
    STT_DICTATE: async (m) => {
      const text = await dictate({ audio: String(m.audio || ""), languageCode: String(m.lang || "en-US"), seconds: Number(m.seconds) || 1, apiKey: await googleKey() });
      return { ok: true, text };
    },
    // Nhập bằng giọng nói từ bảng nổi trên trang web: chạy qua offscreen document để dùng chung quyền micro của extension.
    DICTATE_START: async (m, sender) => {
      if (sender.tab?.id == null) return { ok: false, error: "No tab" };
      const id = String(m.id || "");
      const lang = String(m.lang || "en-US");
      dictateTab = { id, tabId: sender.tab.id, lang };
      await ensureOffscreen();
      return chrome.runtime.sendMessage({ target: "offscreen", type: "DICTATE_START", id, mode: m.mode, lang, silenceMs: m.silenceMs });
    },
    DICTATE_STOP: async (m) => {
      chrome.runtime.sendMessage({ target: "offscreen", type: "DICTATE_STOP", id: m.id }).catch(() => {});
      return { ok: true };
    },
    DICTATE_EVENT: async (m) => {
      const session = dictateTab && dictateTab.id === m.id ? dictateTab : null;
      if (!session) return { ok: false };
      const sendToTab = (payload: Record<string, unknown>) =>
        chrome.tabs.sendMessage(session.tabId, { type: "DICTATE_EVENT", id: session.id, ...payload }).catch(() => {
          chrome.runtime.sendMessage({ target: "offscreen", type: "DICTATE_STOP", id: session.id }).catch(() => {});
          if (dictateTab?.id === session.id) dictateTab = null;
        });
      if (m.event === "recorded") {
        await sendToTab({ event: "working" });
        try {
          const text = await dictate({
            audio: String(m.audio || ""),
            languageCode: session.lang,
            seconds: Number(m.seconds) || 1,
            apiKey: await googleKey(),
          });
          await sendToTab({ event: "result", text });
        } catch (e) {
          await sendToTab({ event: "error", message: (e as Error)?.message || String(e) });
        } finally {
          if (dictateTab?.id === session.id) dictateTab = null;
        }
        return { ok: true };
      }
      await sendToTab({ event: m.event, level: m.level, text: m.text, kind: m.kind, message: m.message });
      if (m.event === "result" || m.event === "error") {
        if (dictateTab?.id === session.id) dictateTab = null;
      }
      return { ok: true };
    },

    // ---------- Ảnh minh hoạ (lib/background/images.ts) ----------
    GET_IMAGE: (m) => getImageDataUrl(m.id).then((dataUrl) => ({ ok: !!dataUrl, dataUrl })),
    IMAGE_FIND: (m) => findImage(m.id),
    IMAGE_NEXT: (m) => nextImage(m.id),
    IMAGE_REMOVE: (m) => removeImage(m.id),
    IMAGE_SET: (m) => setUploadedImage(m.id, String(m.dataUrl || "")),
    IMAGE_URL: (m) => setImageFromUrl(m.id, String(m.url || "")),
    // Ảnh từ link trong file JSON vừa nhập (trang sổ gọi lần lượt từng từ)
    IMAGE_IMPORT: (m) => importImage({ id: m.id, url: String(m.url || ""), credit: m.credit, page: m.page, source: m.source }),
    IMAGE_PENDING: () => pendingImages().then((items) => ({ ok: true, items })),
    IMAGE_PENDING_CLEAR: () => clearPendingImages(),
    IMAGE_CLEANUP: () => cleanupImages(),
    IMAGE_USAGE: () => imageUsage().then((u) => ({ ok: true, ...u })),

    // ---------- Mở trang ----------
    // Content script không được gọi chrome.tabs nên nhờ background mở; chỉ cho phép trang sổ / ôn tập / hướng dẫn.
    OPEN_FULL: (m) => {
      const path = typeof m.path === "string" && /^(vocab|review|guide)\.html([?#].*)?$/.test(m.path) ? m.path : "vocab.html";
      return chrome.tabs.create({ url: chrome.runtime.getURL(path) }).then(() => ({ ok: true }));
    },
  };

  chrome.runtime.onMessage.addListener((msg: Msg, sender, sendResponse) => {
    if (msg?.target === "offscreen") return false; // tin dành cho offscreen document
    const handler = handlers[msg?.type];
    if (!handler) return false;
    handler(msg, sender)
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: (e as Error)?.message || String(e) }));
    return true; // giữ kênh mở cho phản hồi bất đồng bộ
  });
});
