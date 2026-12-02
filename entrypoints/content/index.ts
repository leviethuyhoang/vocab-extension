// Content script NHẸ chạy trên mọi trang web (không Svelte, không thư viện giao diện, không đọc cả sổ):
//  - nút "Tra | Lưu từ" cạnh chữ bôi đen,
//  - nút nổi ở góc (kéo thả được, nhớ vị trí, hiện tổng số từ đọc từ mục tóm tắt "wordStats"),
//  - trả lời background khi cần chữ đang bôi đen (menu chuột phải, phím tắt).
// Bảng nổi đầy đủ (form thêm từ, danh sách, thẻ tra từ, thông báo — entrypoints/floating-ui.ts) chỉ được
// nạp khi người dùng thật sự cần; khi đó script nhẹ gỡ giao diện của mình và trao lại việc đang làm dở.
// Nhờ vậy mỗi trang chỉ tốn vài KB thay vì ~400 KB JS và không phải đọc cả sổ từ vựng.
import "@/assets/content-lite.css";
import { fitsAutoLookup, pillPosition, readSelection, selectionForMessage, type Selected } from "@/lib/content/selection";
import { bringToFront, setupTopLayer } from "@/lib/content/top-layer";
import { createFollower, droppedFab, fabIconOf, fabSize, grabByHead, petColorVars, petScale, runPetCommand, startReminder, swingPet, type PetCommand, petPoof, petRenderOf, petSvg, placeFab as fabPlacement, startPet, type PetController } from "@/lib/content/fab";
import { applyTheme, THEMES } from "@/lib/theme";
import type { ResolvedTheme, Settings } from "@/lib/types";
import { STATS_KEY, type WordStats } from "@/lib/word-keys";
import type { InitialAction } from "./FloatingUI.svelte";

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

// Chữ trên giao diện nhẹ (chỉ vài câu, không nạp cả từ điển i18n).
const TEXT = {
  vi: { lookup: "Tra", save: "Lưu từ", fab: "Sổ từ vựng (kéo để di chuyển)", name: "Sổ từ vựng", remind: "Có {n} từ cần ôn — bấm vào mình để ôn nhé!" },
  en: { lookup: "Look up", save: "Save", fab: "Vocab Notebook (drag to move)", name: "Vocab Notebook", remind: "{n} words to review — tap me to start!" },
};
const localeOf = (s: Settings) => {
  if (s.language === "vi" || s.language === "en") return s.language;
  return (navigator.language || "en").toLowerCase().startsWith("vi") ? "vi" : "en";
};

// Icon (lucide: book-open, search, plus)
const svg = (d: string, size = 14) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON_BOOK = '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>';
const ICON_SEARCH = '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>';
const ICON_PLUS = '<path d="M5 12h14"/><path d="M12 5v14"/>';

export default defineContentScript({
  matches: ["<all_urls>"],
  cssInjectionMode: "ui", // content-lite.css chèn vào trong Shadow DOM
  async main(ctx) {
    let settings: Settings = {};
    let total = 0;
    let stats: WordStats | undefined;
    let host: HTMLElement | null = null;
    let wrap!: HTMLDivElement;
    let pill!: HTMLDivElement;
    let fab!: HTMLButtonElement;
    let badge!: HTMLSpanElement;
    let pending: Selected | null = null;
    let fabPos = { right: 20, bottom: 20 };
    let handedOff = false;
    let pet: PetController | null = null; // thú cưng trên nút nổi (lib/content/fab.ts)
    const cleanups: Array<() => void> = [];
    const on = <K extends keyof DocumentEventMap>(t: Document | Window, type: K, fn: (e: DocumentEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, fn as EventListener, opts);
      cleanups.push(() => t.removeEventListener(type, fn as EventListener, opts));
    };

    const ui = await createShadowRootUi(ctx, {
      name: "vocab-saver-lite",
      position: "inline",
      anchor: () => document.documentElement,
      onMount(container, _shadow, shadowHost) {
        host = shadowHost;
        wrap = document.createElement("div");
        wrap.className = "vs-root vl";
        pill = document.createElement("div");
        pill.className = "vl-pill";
        pill.setAttribute("role", "group");
        pill.hidden = true;
        fab = document.createElement("button");
        fab.type = "button";
        fab.className = "vl-fab vs-fab";
        fab.hidden = true; // chờ đọc xong cài đặt rồi mới hiện (tránh nháy vòng tròn nền xanh của .vs-fab)
        badge = document.createElement("span");
        badge.className = "vl-badge vs-fab-badge";
        fab.append(badge);
        wrap.append(pill, fab);
        container.append(wrap);
      },
    });
    ui.mount();
    if (!host) return;
    setupTopLayer(host);
    const isInside = (e: Event) => !!host && e.composedPath().includes(host);

    // ---------- Vẽ theo cài đặt ----------
    function render() {
      const tx = TEXT[localeOf(settings)];
      applyTheme(wrap, settings);
      wrap.style.setProperty("--vl-bg", THEMES[(wrap.dataset.theme || "light") as ResolvedTheme]?.bg ?? "#fff");
      pill.innerHTML = `<button type="button" data-act="lookup">${svg(ICON_SEARCH)} ${tx.lookup}</button><span class="vl-sep"></span><button type="button" data-act="save">${svg(ICON_PLUS)} ${tx.save}</button>`;
      fab.title = tx.fab;
      fab.setAttribute("aria-label", tx.name);
      const icon = fabIconOf(settings);
      fab.style.width = fab.style.height = `${fabSize(settings)}px`;
      fab.style.setProperty("--pet-scale", String(petScale(settings)));
      for (const [k, v] of Object.entries(petColorVars(settings))) fab.style.setProperty(k, v);
      const renderMode = petRenderOf(settings);
      let firstPop = false;
      if (fab.dataset.kind !== icon) {
        fab.dataset.kind = icon;
        fab.dataset.icon = icon === "book" ? "book" : "pet";
        fab.innerHTML = icon === "book" ? svg(ICON_BOOK, 20) : petSvg(icon);
        fab.append(badge);
        const swapped = !!pet; // đổi con vật (không phải lần vẽ đầu)
        pet?.stop();
        pet = icon === "book" ? null : startPet(fab);
        if (pet) {
          if (swapped) {
            petPoof(fab);
            void pet.setRender(renderMode, false);
          } else if (renderMode === "3d") {
            // Lần hiện đầu ở chế độ 3D: hiệu ứng "bụp" nổ đúng lúc mô hình 3D hiện ra
            void pet.setRender("3d", true);
          } else {
            firstPop = true;
          }
        }
      } else {
        // Kiểu hiển thị 2D ⇄ 3D trên cùng con vật: đổi lớp vẽ kèm hiệu ứng "bụp"
        void pet?.setRender(renderMode, true);
      }
      badge.textContent = total > 99 ? "99+" : String(total);
      badge.hidden = !total;
      const { right, bottom } = fabPlacement(settings, viewW(), viewH());
      fabPos = { right, bottom };
      placeFab();
      // Đặt hidden sau cùng để lần hiện đầu đã có sẵn data-icon="pet" và vị trí (không bị transition từ nền xanh)
      fab.hidden = settings.showFab === false;
      if (firstPop && !fab.hidden) petPoof(fab);
    }
    // Vùng nhìn không tính thanh cuộn (right / bottom của phần tử fixed tính từ mép vùng này).
    const view = () => document.scrollingElement || document.documentElement;
    const viewW = () => Math.min(innerWidth, view().clientWidth || innerWidth);
    const viewH = () => Math.min(innerHeight, view().clientHeight || innerHeight);
    const placeFab = () => {
      fab.style.right = `${fabPos.right}px`;
      fab.style.bottom = `${fabPos.bottom}px`;
    };
    const data = await chrome.storage.local.get(["settings", STATS_KEY]);
    settings = (data.settings as Settings) || {};
    stats = data[STATS_KEY] as WordStats | undefined;
    total = stats?.total ?? 0;
    render();
    const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "local" || handedOff) return;
      if (changes.settings) settings = (changes.settings.newValue as Settings) || {};
      if (changes[STATS_KEY]) {
        stats = changes[STATS_KEY].newValue as WordStats | undefined;
        total = stats?.total ?? 0;
      }
      if (changes.settings || changes[STATS_KEY]) render();
    };
    chrome.storage.onChanged.addListener(onStorage);
    cleanups.push(() => chrome.storage.onChanged.removeListener(onStorage));
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => render();
    mq.addEventListener("change", onScheme);
    cleanups.push(() => mq.removeEventListener("change", onScheme));

    // ---------- Trao cho bảng nổi đầy đủ ----------
    let loading: Promise<void> | null = null;
    function handoff(action: InitialAction | null) {
      if (handedOff) return Promise.resolve();
      loading ??= (async () => {
        // Nạp bảng nổi đầy đủ (chạy trong cùng isolated world, nên dùng chung globalThis với script này).
        await import(/* @vite-ignore */ chrome.runtime.getURL("/floating-ui.js"));
        handedOff = true;
        cleanups.forEach((f) => f());
        pet?.stop();
        chrome.runtime.onMessage.removeListener(onMessage);
        ui.remove();
        globalThis.__vocabUiStart?.(action);
      })().catch((e) => {
        loading = null;
        console.warn("[Sổ từ vựng] Không nạp được bảng nổi:", e);
      });
      return loading;
    }

    // ---------- Nút "Tra | Lưu từ" khi bôi đen ----------
    const hidePill = () => {
      pending = null;
      pill.hidden = true;
    };
    pill.addEventListener("mousedown", (e) => e.preventDefault()); // giữ nguyên vùng bôi đen
    pill.addEventListener("click", (e) => {
      const act = (e.target as HTMLElement).closest("button")?.dataset.act;
      const sel = pending;
      if (!act || !sel) return;
      hidePill();
      handoff({ type: act === "lookup" ? "lookup" : "save", sel });
    });
    on(document, "mouseup", (e) => {
      if (isInside(e)) return;
      setTimeout(() => {
        if (settings.showButton === false) return;
        const sel = readSelection(host);
        if (!sel || (sel.rect.width === 0 && sel.rect.height === 0)) return hidePill();
        if (settings.lookupAuto === true && fitsAutoLookup(sel)) {
          hidePill();
          return void handoff({ type: "lookup", sel });
        }
        pending = sel;
        pill.hidden = false;
        const pos = pillPosition(sel.rect);
        pill.style.left = `${pos.left}px`;
        pill.style.top = `${pos.top}px`;
        bringToFront(host!);
      }, 10);
    });
    on(document, "mousedown", (e) => !isInside(e) && hidePill());
    on(document, "scroll", hidePill, { passive: true, capture: true });
    on(document, "keydown", (e) => e.key === "Escape" && hidePill());
    on(window, "resize", () => render());

    // ---------- Nút nổi: kéo thả để di chuyển, bấm để mở bảng ----------
    let drag: { x: number; y: number; right: number; bottom: number; moved: boolean } | null = null;
    fab.addEventListener("mousedown", (e) => e.preventDefault());
    // Thú cưng đi theo con trỏ có độ trễ (và lắc theo chuyển động thật của nó); nút tròn thì dính theo chuột.
    let target = fabPos;
    const follow = createFollower((p) => {
      fabPos = p;
      placeFab();
      swingPet(fab, -p.right);
    });
    fab.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, right: fabPos.right, bottom: fabPos.bottom, moved: false };
      follow.start(fabPos);
      fab.setPointerCapture(e.pointerId);
    });
    fab.addEventListener("pointermove", (e) => {
      if (!drag) return;
      let dx = e.clientX - drag.x;
      let dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      if (!drag.moved) {
        drag.moved = true;
        fab.dataset.dragging = "";
        // Thú cưng: nắm ở đầu (đầu nhảy tới dưới con trỏ), kéo tiếp tính từ điểm này.
        const grab = grabByHead(settings, e.clientX, e.clientY, viewW(), viewH());
        if (grab) Object.assign(drag, { x: e.clientX, y: e.clientY, ...grab }), (dx = dy = 0);
      }
      const size = fabSize(settings);
      target = { right: clamp(drag.right - dx, 4, viewW() - size - 4), bottom: clamp(drag.bottom - dy, 4, viewH() - size - 4) };
      if (fab.dataset.icon === "pet") follow.to(target);
      else (fabPos = target), placeFab();
    });
    const endDrag = (commit: boolean) => {
      if (!drag) return;
      const moved = drag.moved;
      drag = null;
      follow.stop(); // nút đứng ở chỗ đang vẽ, rồi CSS cho trượt tới chỗ thả / mép
      delete fab.dataset.dragging;
      if (!commit) return;
      if (moved) {
        // Neo vào mép (nếu bật) rồi lưu vị trí (đọc cài đặt mới nhất rồi ghi, giống updateSettings của giao diện).
        const pos = droppedFab(settings, target, viewW());
        fabPos = { right: pos.right, bottom: pos.bottom };
        placeFab();
        chrome.storage.local.get("settings").then(({ settings: cur = {} }) => chrome.storage.local.set({ settings: { ...(cur as Settings), fabPos: pos } }));
      } else if (fab.dataset.remind) {
        // Đang nhắc ôn tập: bấm vào thú cưng là mở thẳng trang ôn tập.
        delete fab.dataset.remind;
        chrome.runtime.sendMessage({ type: "OPEN_FULL", path: "review.html" });
      } else handoff({ type: "panel" });
    };
    // Thú cưng nhắc ôn tập khi có từ đến hạn (lib/content/fab.ts → startReminder).
    cleanups.push(
      startReminder({
        button: fab,
        pet: () => pet,
        enabled: () => settings.petRemind !== false && settings.showFab !== false,
        stats: () => stats,
        text: (n) => TEXT[localeOf(settings)].remind.replace("{n}", String(n)),
      })
    );
    fab.addEventListener("pointerup", () => endDrag(true));
    fab.addEventListener("pointercancel", () => endDrag(false));

    // ---------- Lệnh từ background ----------
    function onMessage(msg: { type?: string; text?: string; ok?: boolean }, _sender: unknown, sendResponse: (r: unknown) => void) {
      if (msg?.type === "GET_SELECTION") sendResponse(selectionForMessage(host));
      else if (msg?.type === "PET_CTRL") sendResponse({ ok: runPetCommand(msg as unknown as PetCommand) });
      else if (msg?.type === "SHOW_TOAST") {
        handoff({ type: "toast", text: String(msg.text || ""), ok: msg.ok !== false });
      }
      return false;
    }
    chrome.runtime.onMessage.addListener(onMessage);
  },
});
