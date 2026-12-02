<script lang="ts" module>
  import type { Selected as Sel } from "@/lib/content/selection";
  /** Việc script nhẹ đang làm dở khi trao cho bảng nổi đầy đủ (xem entrypoints/floating-ui.ts). */
  export type InitialAction =
    | { type: "lookup"; sel: Sel }
    | { type: "save"; sel: Sel }
    | { type: "panel" }
    | { type: "toast"; text: string; ok: boolean };
</script>

<script lang="ts">
  // Giao diện nổi trên mọi trang web (bản đầy đủ, chỉ nạp khi cần — xem entrypoints/floating-ui.ts):
  //  1. Nút "+ Lưu từ" hiện cạnh chữ khi bôi đen.
  //  2. Nút nổi cố định ở góc (kéo thả được, nhớ vị trí); bấm vào mở bảng mini để thêm / tra nhanh.
  //  3. Thông báo (toast).
  // Dùng CHUNG thiết kế với popup: Tailwind + component shadcn (assets/content.css, assets/theme.css),
  // cùng form thêm từ (AddWordForm) và thẻ từ (WordCard) — popup đổi gì, bảng nổi đổi theo.
  import { BitsConfig } from "bits-ui";
  import BookOpen from "@lucide/svelte/icons/book-open";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import EyeOff from "@lucide/svelte/icons/eye-off";
  import Layers from "@lucide/svelte/icons/layers";
  import Maximize2 from "@lucide/svelte/icons/maximize-2";
  import Plus from "@lucide/svelte/icons/plus";
  import Search from "@lucide/svelte/icons/search";
  import X from "@lucide/svelte/icons/x";
  import { onMount, tick, untrack } from "svelte";
  import { flip } from "svelte/animate";
  import { slide } from "svelte/transition";
  import AddWordForm from "@/lib/components/AddWordForm.svelte";
  import LookupCard from "./LookupCard.svelte";
  import GoogleKeyTip from "@/lib/components/GoogleKeyTip.svelte";
  import TooltipHost from "@/lib/components/TooltipHost.svelte";
  import IconButton from "@/lib/components/IconButton.svelte";
  import WordCard from "@/lib/components/WordCard.svelte";
  import { Button } from "@/lib/components/ui/button";
  import { Input } from "@/lib/components/ui/input";
  import * as Tooltip from "@/lib/components/ui/tooltip";
  import { fitsAutoLookup, pillPosition, readSelection, type Selected } from "@/lib/content/selection";
  import { openPage, send } from "@/lib/messages";
  import { get } from "svelte/store";
  import { settings, updateSettings, wordStats, words } from "@/lib/stores";
  import { srsIsDue } from "@/lib/srs";
  import { bringToFront } from "@/lib/content/top-layer";
  import { applyTheme } from "@/lib/theme";
  import type { Word } from "@/lib/types";
  import { searchWords } from "@/lib/search";
  import { fmt, t } from "@/lib/i18n";
  import { cn } from "@/lib/utils";
  import { createFollower, droppedFab, fabIconOf, fabSize, grabByHead, petColorStyle, petPoof, petRenderOf, petScale, startReminder, swingPet, petSvg, placeFab, startPet, type PetController } from "@/lib/content/fab";

  let {
    host,
    registerToast,
    initial = null,
  }: { host: HTMLElement; registerToast: (fn: (text: string, ok: boolean) => void) => void; initial?: InitialAction | null } = $props();

  const PANEL_W = 360; // gần bằng popup (380px)
  const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

  // ---------- Theme ----------
  let wrap = $state<HTMLDivElement | null>(null);
  $effect(() => {
    if (wrap) applyTheme(wrap, $settings);
  });
  onMount(() => {
    const q = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => wrap && applyTheme(wrap, $settings);
    q.addEventListener("change", onChange);
    return () => q.removeEventListener("change", onChange);
  });

  const showButton = $derived($settings.showButton !== false);
  // Chờ đọc xong cài đặt mới vẽ nút: tránh nút hiện tạm ở góc mặc định rồi nhảy về vị trí đã lưu.
  const settingsLoaded = settings.loaded;
  const showFab = $derived($settingsLoaded && $settings.showFab !== false);

  // ---------- Thông báo ----------
  let toast = $state<{ text: string; ok: boolean } | null>(null);
  let toastTimer: ReturnType<typeof setTimeout>;
  function showToast(text: string, ok = true) {
    toast = { text, ok };
    bringToFront(host);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), 2400);
  }
  onMount(() => registerToast(showToast));

  async function save(data: Record<string, unknown>) {
    const res = await send<{ ok: boolean; error?: string; duplicate?: boolean; entry?: Word }>({ type: "SAVE_WORD", data });
    if (!res.ok || !res.entry) {
      showToast(res.error || $t("common.saveFailed"), false);
      return null;
    }
    showToast(
      res.duplicate
        ? $t("content.duplicate", { word: res.entry.word, count: res.entry.count })
        : res.entry.meaning
          ? $t("content.savedWithMeaning", { word: res.entry.word, meaning: res.entry.meaning })
          : $t("content.saved", { word: res.entry.word })
    );
    return res;
  }

  // ---------- 1. Nút "+ Lưu từ" khi bôi đen ----------
  let pending = $state<Selected | null>(null);
  let selPos = $state({ left: 0, top: 0 });
  const isInside = (e: Event) => e.composedPath().includes(host);

  // ---------- Thẻ tra từ (LookupCard) ----------
  // Bôi đen → nút "Tra | Lưu"; hoặc (cài đặt "Tự mở thẻ tra từ") mở thẻ ngay với từ / cụm ngắn ≤ 4 chữ.
  let lookup = $state<Selected | null>(null);
  const lookupAuto = $derived($settings.lookupAuto === true);
  function openLookup(data: Selected | null = pending) {
    if (!data) return;
    pending = null;
    open = false;
    lookup = data;
    bringToFront(host);
  }

  function onMouseUp(e: MouseEvent) {
    if (isInside(e)) return;
    setTimeout(() => {
      if (!showButton) return;
      const data = readSelection(host);
      if (!data || (data.rect.width === 0 && data.rect.height === 0)) return (pending = null);
      if (lookupAuto && fitsAutoLookup(data)) return openLookup(data);
      pending = data;
      bringToFront(host);
      selPos = pillPosition(data.rect);
    }, 10);
  }

  async function saveSelection() {
    if (!pending) return;
    const { rect: _rect, ...data } = pending;
    pending = null;
    await save(data);
  }

  // ---------- 2. Nút nổi + bảng mini ----------
  // Vùng nhìn không tính thanh cuộn (right / bottom của phần tử fixed cũng tính từ mép vùng này).
  // scrollingElement đúng cả trang có lẫn không có <!doctype> (documentElement thì sai chiều cao ở trang cũ).
  const viewportSize = () => {
    const el = document.scrollingElement || document.documentElement;
    return { w: Math.min(window.innerWidth, el.clientWidth || window.innerWidth), h: Math.min(window.innerHeight, el.clientHeight || window.innerHeight) };
  };
  let viewport = $state(viewportSize());
  let fabPos = $state({ right: 20, bottom: 20 });
  $effect(() => {
    // Giữ nút trong cửa sổ khi đổi kích thước; neo vào mép trái / phải nếu đang bật.
    const { right, bottom } = placeFab($settings, viewport.w, viewport.h);
    fabPos = { right, bottom };
  });

  let fabEl = $state<HTMLButtonElement | null>(null);
  // Thú cưng trên nút nổi: tự đổi tư thế khi rảnh; sau này thông báo / nhắc nhở gọi pet.play(...).
  const fabIcon = $derived(fabIconOf($settings));
  const usePet = $derived(fabIcon !== "book");
  const size = $derived(fabSize($settings)); // cạnh vùng bấm (thú cưng to / nhỏ theo Cài đặt)
  let pet: PetController | null = null;
  let petShown = false; // đã hiện pet lần nào chưa: đổi con vật sau đó thì có hiệu ứng "bụp"
  $effect(() => {
    if (!fabEl || !usePet) return;
    void fabIcon; // đổi con vật thì khởi động lại (SVG mới)
    const p = startPet(fabEl);
    pet = p;
    if (petShown) petPoof(fabEl);
    petShown = true;
    void p.setRender(untrack(() => petRender), false);
    // Nhắc ôn tập khi có từ đến hạn (cách nhau ≥ 30 phút giữa mọi tab: không nhắc lại ngay sau script nhẹ).
    const stopRemind = startReminder({
      button: fabEl,
      pet: () => pet,
      enabled: () => get(settings).petRemind !== false,
      stats: () => get(wordStats),
      text: (n) => get(t)("content.petRemind", { n }),
    });
    return () => (stopRemind(), p.stop(), (pet = null));
  });
  // Kiểu hiển thị 2D / 3D: đổi lớp vẽ tại chỗ, giữ nguyên trạng thái pet (lib/content/fab.ts → setRender)
  const petRender = $derived(petRenderOf($settings));
  let prevRender: ReturnType<typeof petRenderOf> | undefined;
  $effect(() => {
    const m = petRender;
    if (prevRender !== undefined && prevRender !== m) untrack(() => void pet?.setRender(m, true));
    prevRender = m;
  });
  let drag: { x: number; y: number; right: number; bottom: number; moved: boolean } | null = null;
  let dragging = $state(false);

  // Thú cưng đi theo con trỏ có độ trễ (và lắc theo chuyển động thật của nó); nút tròn thì dính theo chuột.
  let target = { right: 20, bottom: 20 };
  const follow = createFollower((p) => {
    fabPos = p;
    if (fabEl) swingPet(fabEl, -p.right);
  });
  function pointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, right: fabPos.right, bottom: fabPos.bottom, moved: false };
    follow.start(fabPos);
    fabEl?.setPointerCapture(e.pointerId);
  }
  function pointerMove(e: PointerEvent) {
    if (!drag) return;
    let dx = e.clientX - drag.x;
    let dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return; // di chuột quá 5px mới tính là kéo
    if (!drag.moved) {
      drag.moved = true;
      dragging = true;
      open = false;
      // Thú cưng: nắm ở đầu (đầu nhảy tới dưới con trỏ), kéo tiếp tính từ điểm này.
      const grab = grabByHead($settings, e.clientX, e.clientY, viewport.w, viewport.h);
      if (grab) Object.assign(drag, { x: e.clientX, y: e.clientY, ...grab }), (dx = dy = 0);
    }
    target = {
      right: clamp(drag.right - dx, 4, viewport.w - size - 4),
      bottom: clamp(drag.bottom - dy, 4, viewport.h - size - 4),
    };
    if (usePet) follow.to(target);
    else fabPos = target;
  }
  function pointerUp() {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    follow.stop(); // nút đứng ở chỗ đang vẽ, rồi CSS cho trượt tới chỗ thả / mép
    dragging = false;
    if (moved) {
      const pos = droppedFab($settings, target, viewport.w);
      fabPos = { right: pos.right, bottom: pos.bottom };
      updateSettings({ fabPos: pos });
    }
    else if (fabEl?.dataset.remind) {
      // Đang nhắc ôn tập: bấm vào thú cưng là mở thẳng trang ôn tập.
      delete fabEl.dataset.remind;
      go("review.html");
    } else open ? (open = false) : openPanel();
  }

  let open = $state(false);
  let query = $state("");
  let prefill: Selected | null = null; // chữ đang bôi đen lúc mở bảng, để gắn kèm câu ngữ cảnh
  let form = $state<ReturnType<typeof AddWordForm> | null>(null);
  // Form thêm từ thu gọn mặc định; nút ＋ ở thanh dưới mở ra (trượt lên từ đáy bảng).
  let adding = $state(false);
  let listEl = $state<HTMLElement | null>(null);
  // Đang lưu: id các từ đã có, để tạm ẩn thẻ mới cho tới khi chạy hiệu ứng bay lên (background có thể cập nhật
  // danh sách trước khi form nhận kết quả).
  let known = $state<Set<string> | null>(null);

  async function toggleAdd(on = !adding) {
    adding = on;
    if (on) {
      await tick();
      form?.fill("");
    }
  }
  // Thêm xong: thu form lại, thẻ từ mới bay từ đáy bảng lên đầu danh sách (các thẻ khác trượt xuống: animate:flip).
  async function added(entry: Word, duplicate: boolean) {
    adding = false;
    query = "";
    listEl?.scrollTo({ top: 0 });
    let el: HTMLElement | null = null;
    for (let i = 0; i < 30 && !el; i++) {
      await tick();
      el = listEl?.querySelector<HTMLElement>(`[data-word-id="${CSS.escape(entry.id)}"]`) ?? null;
      if (!el) await new Promise((r) => requestAnimationFrame(r));
    }
    known = null;
    if (!el || duplicate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const from = (listEl?.clientHeight ?? 300) + 40;
    el.animate(
      [
        { transform: `translateY(${from}px) scale(0.92)`, opacity: 0.2 },
        { transform: "translateY(-6px) scale(1.02)", opacity: 1, offset: 0.75 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 650, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
    );
  }

  // Vị trí bảng tính thẳng từ vị trí nút + kích thước cửa sổ, nên luôn bám theo nút
  // (kể cả khi cài đặt đọc xong sau khi bảng đã mở, hay khi đổi kích thước cửa sổ).
  const panelStyle = $derived.by(() => {
    const { w: vw, h: vh } = viewport;
    const top = vh - fabPos.bottom - size;
    const right = vw - fabPos.right;
    const w = Math.min(PANEL_W, vw - 16); // co lại trên cửa sổ hẹp
    // Bảng canh mép phải theo nút; nút sát trái thì bảng canh mép trái theo nút.
    const left = clamp(right - w, 8, vw - w - 8);
    // Nút ở nửa dưới màn hình thì bảng mở lên trên, và ngược lại.
    // Thú cưng: đầu nằm trong vùng bấm, chỉ huy hiệu số từ có thể nhô lên trên (top = 4px × cỡ − 8px, xem fab.css):
    // chừa đúng phần nhô đó để bảng nằm sát trên huy hiệu (cách ~6px), không cách quá xa con vật.
    const above = usePet ? Math.max(0, Math.round(6 - 4 * petScale($settings))) : 0;
    return top > vh / 2
      ? `width:${w}px;left:${left}px;bottom:${vh - top + 8 + above}px;height:${Math.min(520, top - 16 - above)}px`
      : `width:${w}px;left:${left}px;top:${top + size + 8}px;height:${Math.min(520, vh - top - size - 16)}px`;
  });

  async function openPanel() {
    pending = null;
    const sel = readSelection(host);
    bringToFront(host);
    prefill = sel;
    query = "";
    open = true;
    // Bảng vừa nạp: chờ đọc xong cài đặt (bảng và form chỉ vẽ sau đó) rồi mới điền sẵn chữ.
    if (!get(settingsLoaded)) await new Promise<void>((r) => { const off = settingsLoaded.subscribe((v) => v && (queueMicrotask(() => off()), r())); });
    await tick();
    adding = !!sel?.word; // có chữ bôi đen: mở sẵn form thêm từ
    await tick();
    if (adding) form?.fill(sel!.word); // điền sẵn + dịch gợi ý
  }

  // Lưu từ trong bảng: gắn câu ngữ cảnh nếu đúng là chữ đang bôi đen, không thì gắn trang hiện tại.
  function extra(word: string) {
    const same = prefill && prefill.word.toLowerCase() === word.trim().toLowerCase();
    return same ? { context: prefill!.context, url: prefill!.url, title: prefill!.title } : { url: location.href, title: document.title };
  }

  const shown = $derived(open ? searchWords($words, query).slice(0, 30) : []); // xếp hạng, bỏ dấu, chịu gõ sai
  const due = $derived($words.filter((w) => w.meaning && srsIsDue(w)).length);

  async function go(path: string) {
    open = false;
    const res = await openPage(path);
    if (!res.ok) showToast(res.error || $t("content.openFailed"), false);
  }

  async function hideFab() {
    await updateSettings({ showFab: false });
    showToast($t("content.fabHidden"));
  }

  // Làm tiếp việc mà script nhẹ đã nhận (người dùng bấm trước khi bảng đầy đủ kịp nạp).
  onMount(() => {
    const init = initial;
    if (!init) return;
    if (init.type === "lookup") openLookup(init.sel);
    else if (init.type === "save") {
      const { rect: _rect, ...data } = init.sel;
      save(data);
    } else if (init.type === "panel") tick().then(openPanel);
    else if (init.type === "toast") showToast(init.text, init.ok);
  });

  onMount(() => {
    const onDown = (e: MouseEvent) => {
      if (isInside(e)) return;
      pending = null;
      open = false;
      lookup = null;
    };
    const onScroll = () => (pending = null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && ((pending = null), (lookup = null));
    const onResize = () => (viewport = viewportSize());
    document.addEventListener("mouseup", onMouseUp);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("scroll", onScroll, { capture: true });
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  });
</script>

<div class="vs-root font-sans text-sm leading-normal text-foreground antialiased" bind:this={wrap}>
  {#if wrap}
    <!-- Tooltip của shadcn mặc định gắn vào <body> của trang (ngoài Shadow DOM → mất CSS); gắn vào đây. -->
    <BitsConfig defaultPortalTo={wrap}>
      <Tooltip.Provider delayDuration={300} skipDelayDuration={200}>
        {#if pending && showButton}
          <!-- mousedown preventDefault: giữ nguyên vùng bôi đen khi bấm nút -->
          <!-- Nút đôi: Tra nghĩa (mở thẻ tra từ) | + Lưu từ -->
          <div
            class="pointer-events-auto fixed inline-flex items-stretch overflow-hidden rounded-full bg-primary text-xs font-medium text-primary-foreground shadow-md"
            style="left:{selPos.left}px;top:{selPos.top}px"
            role="group"
          >
            <button
              type="button"
              class="inline-flex items-center gap-1 px-2.5 py-1 transition hover:bg-brand-hover"
              onmousedown={(e) => e.preventDefault()}
              onclick={() => openLookup()}
            >
              <Search class="size-3.5" /> {$t("lookup.open")}
            </button>
            <span class="my-1 w-px bg-primary-foreground/30" aria-hidden="true"></span>
            <button
              type="button"
              class="inline-flex items-center gap-1 px-2.5 py-1 transition hover:bg-brand-hover"
              onmousedown={(e) => e.preventDefault()}
              onclick={saveSelection}
            >
              <Plus class="size-3.5" /> {$t("content.saveSelection")}
            </button>
          </div>
        {/if}

        {#if lookup}
          {#key lookup}
            <LookupCard sel={lookup} onclose={() => (lookup = null)} ontoast={(text, ok) => showToast(text, ok)} />
          {/key}
        {/if}

        {#if showFab}
          <button
            bind:this={fabEl}
            type="button"
            class={cn(
              // Màu, bóng 3D và hiệu ứng (kể cả trượt về mép): assets/fab.css
              "vs-fab pointer-events-auto fixed flex size-11 cursor-grab touch-none items-center justify-center rounded-full",
              dragging && "cursor-grabbing"
            )}
            data-dragging={dragging ? "" : undefined}
            data-icon={usePet ? "pet" : "book"}
            style="right:{fabPos.right}px;bottom:{fabPos.bottom}px;width:{size}px;height:{size}px;--pet-scale:{petScale($settings)};{petColorStyle($settings)}"
            title={$t("content.fabTitle")}
            aria-label={$t("app.name")}
            aria-expanded={open}
            onmousedown={(e) => e.preventDefault()}
            onpointerdown={pointerDown}
            onpointermove={pointerMove}
            onpointerup={pointerUp}
            onpointercancel={() => (follow.stop(), (drag = null), (dragging = false))}
          >
            {#if fabIcon !== "book"}{@html petSvg(fabIcon)}{:else}<BookOpen class="size-5" />{/if}
            {#if $words.length}
              <span class="vs-fab-badge absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-background bg-destructive px-1 text-[10px] font-bold text-white tabular-nums">
                {$words.length > 99 ? "99+" : $words.length}
              </span>
            {/if}
          </button>
        {/if}

        {#if open && showFab}
          <!-- Bảng mini: cùng bố cục với tab "Từ vựng" của popup -->
          <div
            class="pointer-events-auto fixed flex flex-col overflow-hidden rounded-xl border bg-background shadow-2xl animate-in fade-in-0 zoom-in-95"
            style={panelStyle}
            role="dialog"
            tabindex="-1"
            aria-label={$t("app.name")}
            onkeydown={(e) => {
              if (e.key !== "Escape" || e.defaultPrevented) return;
              if (adding) adding = false; // Esc lần 1: thu gọn form thêm từ
              else {
                open = false;
                fabEl?.focus();
              }
            }}
          >
            <header class="flex items-center gap-1.5 px-3 pt-3">
              <BookOpen class="size-5 shrink-0 text-brand-text" />
              <h1 class="min-w-0 truncate text-sm font-bold whitespace-nowrap">{$t("app.name")}</h1>
              <!-- Không hiện số từ ở đây: nút nổi đã có huy hiệu số từ, bảng hẹp cần chỗ cho tên -->
              <span class="flex-1"></span>
              <Button size="xs" class="shrink-0 rounded-full px-2.5" onclick={() => go("review.html")}>
                <Layers /> {$t("common.review")}{#if due}<span class="ml-0.5 rounded-full bg-white/25 px-1.5 text-[10px] leading-4 tabular-nums">{$fmt.num(due)}</span>{/if}
              </Button>
              <IconButton label={$t("common.openFull")} size="icon-xs" side="bottom" class="text-muted-foreground" onclick={() => go("vocab.html")}><Maximize2 /></IconButton>
              <IconButton label={$t("common.closeEsc")} size="icon-xs" side="bottom" class="text-muted-foreground" onclick={() => (open = false)}><X /></IconButton>
            </header>

            <div class="flex min-h-0 flex-1 flex-col gap-2 px-3 pt-3">
              <GoogleKeyTip />
              <div class="relative">
                <Search class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input type="search" bind:value={query} placeholder={$t("common.searchPlaceholder")} aria-label={$t("common.search")} class="h-8 pl-8 text-sm" />
              </div>
              <ul bind:this={listEl} class="scroll-area -mx-1 flex min-h-0 flex-1 flex-col gap-1.5 px-1 pb-2">
                {#each shown as w (w.id)}
                  <!-- Bọc thẻ để trượt (animate:flip) khi có từ mới chen lên đầu -->
                  <div class="flex flex-col" data-word-id={w.id} animate:flip={{ duration: 350 }} style:opacity={known && !known.has(w.id) ? 0 : null}>
                    <WordCard {w} {query} ontag={(t) => go(`vocab.html?tag=${encodeURIComponent(t)}`)} onerror={(m) => showToast(m, false)} />
                  </div>
                {:else}
                  <li class="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-8 text-center text-sm text-muted-foreground">
                    <BookOpen class="size-8 opacity-40" />
                    {#if $words.length}
                      {$t("common.notFound")}
                    {:else}
                      <span><b class="text-foreground">{$t("common.emptyTitle")}</b><br />{$t("content.emptyHint")}</span>
                    {/if}
                  </li>
                {/each}
              </ul>
            </div>

            {#if adding}
              <!-- Form thêm từ: trượt lên từ đáy bảng (nút ＋ ở thanh dưới) -->
              <div class="border-t bg-background px-3 pt-3 pb-2" transition:slide={{ duration: 200 }}>
                <AddWordForm
                  bind:this={form}
                  layout="compact"
                  {extra}
                  onsubmitting={() => (known = new Set($words.map((w) => w.id)))}
                  onadded={added}
                  onresult={(text, ok) => (ok || (known = null), showToast(text, ok))}
                />
              </div>
            {/if}

            <footer class="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-t px-3 py-1.5 text-[11px] text-muted-foreground">
              <Button variant="ghost" size="xs" class="-ml-2 justify-self-start text-muted-foreground" onclick={hideFab}><EyeOff /> {$t("content.hideFab")}</Button>
              <button
                type="button"
                class="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md transition hover:bg-brand-hover active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                aria-label={adding ? $t("content.addClose") : $t("content.addOpen")}
                data-tip={adding ? $t("content.addClose") : $t("content.addOpen")}
                aria-expanded={adding}
                onclick={() => toggleAdd()}
              ><Plus class={cn("size-4 transition-transform duration-200", adding && "rotate-45")} /></button>
              <Button variant="link" size="xs" class="h-auto justify-self-end px-0 text-brand-text" onclick={() => go("vocab.html")}>
                {$t("common.openFull")} <ExternalLink />
              </Button>
            </footer>
          </div>
        {/if}

        {#if toast}
          <!-- Cùng kiểu thông báo (Sonner) của trang sổ -->
          <div
            class="pointer-events-auto fixed bottom-6 left-1/2 flex max-w-[min(420px,calc(100vw-32px))] -translate-x-1/2 items-center gap-2 rounded-lg border bg-popover px-4 py-3 text-sm text-popover-foreground shadow-lg animate-in fade-in-0 slide-in-from-bottom-2"
            role="status"
          >
            {#if toast.ok}<CircleCheck class="size-4 shrink-0 text-success" />{:else}<CircleAlert class="size-4 shrink-0 text-destructive" />{/if}
            <span>{toast.text}</span>
          </div>
        {/if}
      </Tooltip.Provider>
      <!-- Tooltip dùng chung cho các nút có data-tip (IconButton), lắng nghe trong Shadow DOM -->
      <TooltipHost scope={wrap} />
    </BitsConfig>
  {/if}
</div>
