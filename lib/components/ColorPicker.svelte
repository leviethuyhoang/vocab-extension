<script lang="ts">
  // Chấm cầu vồng "Tự chọn màu…" + bảng chọn màu vẽ ngay trong trang (popover), thay cho <input type="color">:
  // bảng màu của hệ điều hành là cửa sổ riêng, mở ra thì popup của extension mất focus và bị Chrome đóng.
  // Bảng gồm ô độ đậm × độ sáng, thanh sắc độ, ô mã hex. Kéo thì xem trước (onpreview), thả tay / Enter thì lưu
  // (onchange); bấm Esc khi đang mở thì quay lại màu cũ (oncancel).
  import { untrack } from "svelte";
  import * as Popover from "@/lib/components/ui/popover";
  import { t } from "@/lib/i18n";
  import { cn } from "@/lib/utils";

  let {
    value,
    selected = false,
    label,
    onchange,
    onpreview,
    oncancel,
  }: {
    /** Màu đang dùng (#rrggbb), làm điểm bắt đầu khi mở bảng. */
    value: string;
    /** Chấm cầu vồng đang được chọn (đang dùng màu tự chọn): vẽ vòng + màu ở giữa. */
    selected?: boolean;
    label: string;
    onchange: (hex: string) => void;
    onpreview?: (hex: string) => void;
    oncancel?: () => void;
  } = $props();

  const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;
  let open = $state(false);
  let h = $state(0);
  let sv = $state({ s: 1, v: 1 });
  let hexText = $state("");
  let committed = false;

  const hex = $derived(hsvToHex(h, sv.s, sv.v));

  function hsvToHex(h: number, s: number, v: number) {
    const f = (n: number) => {
      const k = (n + h / 60) % 6;
      return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    };
    return "#" + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
  }
  function hexToHsv(hex: string) {
    let m = hex.replace("#", "");
    if (m.length === 3) m = [...m].map((c) => c + c).join("");
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16) / 255) as [number, number, number];
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    const hue = d === 0 ? h : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: d === 0 ? h : hue * 60, s: max ? d / max : 0, v: max };
  }
  function setHex(value: string) {
    const c = hexToHsv(value);
    h = c.h;
    sv = { s: c.s, v: c.v };
    hexText = hsvToHex(h, sv.s, sv.v);
  }

  // Mở bảng: bắt đầu từ màu đang dùng.
  // (untrack: chỉ chạy lúc mở, không chạy lại khi kéo — setHex đọc sắc độ hiện tại, value đổi khi lưu.)
  $effect(() => {
    if (!open) return;
    untrack(() => {
      committed = false;
      setHex(HEX.test(value) ? value : "#2563eb");
    });
  });

  const preview = () => {
    hexText = hex;
    onpreview?.(hex);
  };
  const commit = () => {
    hexText = hex;
    committed = true;
    onchange(hex);
  };

  // Kéo trong ô / thanh: pointer capture để kéo ra ngoài vẫn theo.
  function drag(e: PointerEvent, apply: (x: number, y: number) => void) {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    const at = (ev: PointerEvent) => apply(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)));
    el.setPointerCapture(e.pointerId);
    at(e);
    preview();
    const move = (ev: PointerEvent) => (at(ev), preview());
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      commit();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  }
  const svDrag = (e: PointerEvent) => drag(e, (x, y) => (sv = { s: x, v: 1 - y }));
  const hueDrag = (e: PointerEvent) => drag(e, (x) => (h = x * 359.9));

  // Bàn phím: mũi tên chỉnh từng chút (Shift = nhiều hơn).
  function svKey(e: KeyboardEvent) {
    const step = e.shiftKey ? 0.1 : 0.02;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!d) return;
    e.preventDefault();
    sv = { s: Math.min(1, Math.max(0, sv.s + d[0]!)), v: Math.min(1, Math.max(0, sv.v + d[1]!)) };
    commit();
  }
  function hueKey(e: KeyboardEvent) {
    const step = e.shiftKey ? 15 : 3;
    const d = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step }[e.key];
    if (!d) return;
    e.preventDefault();
    h = (h + d + 360) % 360;
    commit();
  }
  function hexInput() {
    if (!HEX.test(hexText.trim())) return;
    setHex(hexText.trim().startsWith("#") ? hexText.trim() : "#" + hexText.trim());
    commit();
  }
</script>

<Popover.Root
  bind:open
  onOpenChange={(o) => {
    if (!o && !committed) oncancel?.();
  }}
>
  <Popover.Trigger
    class={cn(
      "relative size-5 cursor-pointer rounded-full transition-transform hover:scale-115 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ring",
      selected && "ring-2 ring-foreground ring-offset-2 ring-offset-background"
    )}
    style="background: radial-gradient(circle, {selected ? value : 'transparent'} 0 52%, transparent 54%), conic-gradient(#ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #3b82f6, #8b5cf6, #ec4899, #ef4444)"
    aria-label={label}
    title={label}
  />
  <Popover.Content class="w-60 gap-3 p-3" align="start">
    <!-- Độ đậm (ngang) × độ sáng (dọc) của sắc độ đang chọn -->
    <div
      class="relative h-36 cursor-crosshair touch-none rounded-md outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
      style="background: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), hsl({h} 100% 50%)"
      role="slider"
      tabindex="0"
      aria-label={$t("color.sv")}
      aria-valuetext={hex}
      aria-valuenow={Math.round(sv.s * 100)}
      onpointerdown={svDrag}
      onkeydown={svKey}
    >
      <span
        class="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
        style="left:{sv.s * 100}%;top:{(1 - sv.v) * 100}%;background:{hex}"
      ></span>
    </div>
    <!-- Sắc độ -->
    <div
      class="relative h-3 cursor-pointer touch-none rounded-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
      style="background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)"
      role="slider"
      tabindex="0"
      aria-label={$t("color.hue")}
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={Math.round(h)}
      onpointerdown={hueDrag}
      onkeydown={hueKey}
    >
      <span
        class="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
        style="left:{(h / 360) * 100}%;background:hsl({h} 100% 50%)"
      ></span>
    </div>
    <!-- Xem trước + mã hex -->
    <div class="flex items-center gap-2">
      <span class="size-7 shrink-0 rounded-md shadow-[inset_0_0_0_1px_rgb(0_0_0/0.15)]" style="background:{hex}"></span>
      <input
        class="h-7 min-w-0 flex-1 rounded-md border bg-transparent px-2 font-mono text-xs uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={$t("color.hex")}
        spellcheck="false"
        maxlength="7"
        bind:value={hexText}
        onchange={hexInput}
        onkeydown={(e) => e.key === "Enter" && hexInput()}
      />
    </div>
  </Popover.Content>
</Popover.Root>
