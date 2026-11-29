<script lang="ts">
  // MỘT tooltip dùng chung cho cả trang (thay cho mỗi nút một tooltip riêng — bảng sổ 100 dòng từng tạo
  // hàng trăm tooltip dù không ai rê chuột vào). Nút chỉ cần thuộc tính data-tip="chữ" (xem IconButton);
  // tooltip hiện sau 300 ms rê chuột (rê sang nút khác trong 200 ms thì hiện ngay), hiện ngay khi focus
  // bằng bàn phím, ẩn khi bấm / cuộn / rời nút. Giao diện giống tooltip shadcn cũ.
  // `scope`: phần tử lắng nghe sự kiện (mặc định cả trang; bảng nổi trên trang web truyền vào Shadow DOM).
  import { onMount } from "svelte";

  let { scope }: { scope?: HTMLElement | null } = $props();

  const DELAY = 300;
  const SKIP = 200;
  let tip = $state<{ text: string; target: HTMLElement; side: string } | null>(null);
  let box = $state<HTMLDivElement | null>(null);
  let pos = $state({ x: -9999, y: -9999, arrow: 0, below: false });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hiddenAt = 0;

  const tipTarget = (e: Event) =>
    (e.composedPath().find((n) => n instanceof HTMLElement && n.dataset.tip) as HTMLElement | undefined) ?? null;

  function show(target: HTMLElement, immediate = false) {
    clearTimeout(timer);
    const open = () => {
      if (!target.isConnected || !target.dataset.tip) return;
      tip = { text: target.dataset.tip, target, side: target.dataset.tipSide || "top" };
    };
    if (immediate || tip || Date.now() - hiddenAt < SKIP) open();
    else timer = setTimeout(open, DELAY);
  }
  function hide() {
    clearTimeout(timer);
    if (tip) hiddenAt = Date.now();
    tip = null;
  }

  // Đặt vị trí sau khi tooltip vẽ xong (cần kích thước thật): trên nút, không đủ chỗ thì dưới.
  $effect(() => {
    if (!tip || !box) return;
    const r = tip.target.getBoundingClientRect();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const below = tip.side === "bottom" ? r.bottom + h + 8 < innerHeight : r.top - h - 8 < 4;
    const x = Math.min(Math.max(4, r.left + r.width / 2 - w / 2), innerWidth - w - 4);
    pos = { x, y: below ? r.bottom + 8 : r.top - h - 8, arrow: r.left + r.width / 2 - x, below };
  });

  onMount(() => {
    const root: HTMLElement | Document = scope ?? document;
    const over = (e: Event) => {
      const t = tipTarget(e);
      if (t && t !== tip?.target) show(t);
    };
    const out = (e: Event) => {
      const t = tipTarget(e);
      const to = (e as PointerEvent).relatedTarget as Node | null;
      if (t && !(to && t.contains(to))) hide();
    };
    const focusIn = (e: Event) => {
      const t = tipTarget(e);
      if (t && t.matches(":focus-visible")) show(t, true);
    };
    const hideNow = () => hide();
    root.addEventListener("pointerover", over);
    root.addEventListener("pointerout", out);
    root.addEventListener("focusin", focusIn);
    root.addEventListener("focusout", hideNow);
    root.addEventListener("pointerdown", hideNow);
    window.addEventListener("scroll", hideNow, { capture: true, passive: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      root.removeEventListener("pointerover", over);
      root.removeEventListener("pointerout", out);
      root.removeEventListener("focusin", focusIn);
      root.removeEventListener("focusout", hideNow);
      root.removeEventListener("pointerdown", hideNow);
      window.removeEventListener("scroll", hideNow, { capture: true });
      window.removeEventListener("keydown", onKey);
    };
  });
</script>

{#if tip}
  <div
    bind:this={box}
    role="tooltip"
    class="pointer-events-none fixed z-[2147483647] w-fit max-w-xs rounded-md bg-foreground px-3 py-1.5 text-xs text-background animate-in fade-in-0 zoom-in-95"
    style="left:{pos.x}px;top:{pos.y}px"
  >
    {tip.text}
    <span
      class="absolute size-2.5 rotate-45 rounded-[2px] bg-foreground"
      style="left:{pos.arrow - 5}px;{pos.below ? 'top:-4px' : 'bottom:-4px'}"
      aria-hidden="true"
    ></span>
  </div>
{/if}
