// Vị trí nút nổi (dùng chung cho script nhẹ entrypoints/content/index.ts và bảng nổi đầy đủ FloatingUI.svelte).
// Lưu dạng { right, bottom } (khoảng cách tới mép phải / dưới); khi bật "Tự neo vào mép" thì lưu thêm `side`
// để nút luôn bám đúng mép trái / phải kể cả khi cửa sổ đổi kích thước.
import type { Settings } from "@/lib/types";
import { HEX_COLOR } from "@/lib/theme";

export const FAB = 44;
/** Khoảng cách mặc định / tối đa từ mép màn hình khi nút được neo (người dùng chỉnh trong Cài đặt). */
export const FAB_EDGE = 16;
export const FAB_EDGE_MAX = 80;
const edgeOf = (s: Settings) => Math.min(Math.max(Number(s.fabEdge ?? FAB_EDGE) || 0, 0), FAB_EDGE_MAX);
export type FabPos = { right: number; bottom: number; side?: "left" | "right" };

/** Cỡ thú cưng (% so với cỡ gốc; người dùng chỉnh trong Cài đặt). */
export const PET_SIZE_MIN = 70;
export const PET_SIZE_MAX = 200;
export const petScale = (s: Settings) => Math.min(Math.max(Number(s.fabPetSize ?? 100) || 100, PET_SIZE_MIN), PET_SIZE_MAX) / 100;
/** Cạnh vùng bấm của nút nổi (px): nút tròn cố định 44px, thú cưng to / nhỏ theo cỡ đã chọn. */
export const fabSize = (s: Settings) => (fabIconOf(s) === "book" ? FAB : Math.round(FAB * petScale(s)));

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

/** Mép gần nhất với tâm nút. */
export const nearestSide = (right: number, vw: number, size = FAB): "left" | "right" => (right + size / 2 > vw / 2 ? "left" : "right");

/** Vị trí thật để vẽ nút trong cửa sổ vw × vh (giữ nút trong màn hình, neo vào mép nếu đang bật). */
export function placeFab(settings: Settings, vw: number, vh: number): FabPos {
  const p: FabPos = settings.fabPos || { right: 20, bottom: 20 };
  const size = fabSize(settings);
  const bottom = clamp(p.bottom, 4, vh - size - 4);
  if (settings.fabSnap === false) return { right: clamp(p.right, 4, vw - size - 4), bottom };
  const side = p.side ?? nearestSide(p.right, vw, size);
  const edge = edgeOf(settings);
  return { right: side === "left" ? Math.max(0, vw - size - edge) : edge, bottom, side };
}

/** Vị trí cần lưu khi thả nút sau khi kéo. */
export function droppedFab(settings: Settings, pos: { right: number; bottom: number }, vw: number): FabPos {
  if (settings.fabSnap === false) return { right: pos.right, bottom: pos.bottom };
  const size = fabSize(settings);
  const side = nearestSide(pos.right, vw, size);
  const edge = edgeOf(settings);
  return { right: side === "left" ? vw - size - edge : edge, bottom: pos.bottom, side };
}

/** Hình nút nổi: một con thú cưng, hoặc nút tròn icon sổ. */
export type PetKind = "cat" | "dog";
export type FabIcon = PetKind | "book";
export const PET_KINDS: PetKind[] = ["cat", "dog"];

/** Hình nút nổi đang chọn (cài đặt cũ "fabPet: false" = nút tròn). */
export const fabIconOf = (s: Settings): FabIcon =>
  s.fabIcon === "book" || PET_KINDS.includes(s.fabIcon as PetKind) ? (s.fabIcon as FabIcon) : s.fabPet === false ? "book" : "cat";

/*
 * Thú cưng vẽ bằng SVG, chung một "khung xương": mỗi bộ phận là một nhóm có class riêng (đuôi, chân, thân, tay,
 * đầu, mắt…), nên mọi con dùng chung các tư thế trong assets/fab.css (đổi theo data-pose). Mỗi con chỉ khác
 * phần đầu, đuôi và màu lông (biến CSS theo data-pet). Thêm con mới: thêm vào PetKind + PARTS + màu trong CSS.
 */
const EYES = `
        <g class="vs-pet-eyes">
          <ellipse cx="19.6" cy="25" rx="2.3" ry="2.7" fill="#fff"/>
          <ellipse cx="28.4" cy="25" rx="2.3" ry="2.7" fill="#fff"/>
          <ellipse cx="19.6" cy="25" rx="1.5" ry="1.9" class="vs-pet-ink"/>
          <ellipse cx="28.4" cy="25" rx="1.5" ry="1.9" class="vs-pet-ink"/>
          <circle cx="20.1" cy="24.3" r=".55" fill="#fff"/>
          <circle cx="28.9" cy="24.3" r=".55" fill="#fff"/>
        </g>
        <path class="vs-pet-happy vs-pet-stroke" d="M17.9 25.6 Q19.6 23.4 21.3 25.6 M26.7 25.6 Q28.4 23.4 30.1 25.6"/>
        <path class="vs-pet-closed vs-pet-stroke" d="M18 25 Q19.6 26.6 21.2 25 M26.8 25 Q28.4 26.6 30 25"/>
        <ellipse class="vs-pet-pink" cx="16.8" cy="29" rx="1.7" ry="1" opacity=".75"/>
        <ellipse class="vs-pet-pink" cx="31.2" cy="29" rx="1.7" ry="1" opacity=".75"/>`;

const PARTS: Record<PetKind, { head: string; tail: string }> = {
  cat: {
    tail: `<path d="M31 48.5 C39 50 42.5 43 40 36.5"/>`,
    head: `
        <path class="vs-pet-fur" d="M14.5 22 L15.5 12 L22 17.5 Z"/>
        <path class="vs-pet-fur" d="M33.5 22 L32.5 12 L26 17.5 Z"/>
        <path class="vs-pet-pink" d="M16.4 19.4 L16.9 14.9 L19.8 17.4 Z M31.6 19.4 L31.1 14.9 L28.2 17.4 Z"/>
        <ellipse class="vs-pet-fur" cx="24" cy="26" rx="11" ry="9.5"/>
        <ellipse class="vs-pet-white" cx="24" cy="29.6" rx="5.4" ry="3.9"/>${EYES}
        <path d="M23.1 28.1 h1.8 L24 29.2 Z" fill="#ff8fab"/>
        <path class="vs-pet-stroke" d="M24 29.2 q-.8 1.2 -2 .6 M24 29.2 q.8 1.2 2 .6" stroke-width=".9"/>`,
  },
  dog: {
    // Đuôi ngắn vểnh lên (vẫy nhanh khi vui: xem CSS)
    tail: `<path d="M31.5 47 C36.5 46.5 39.5 43 38.5 38.5"/>`,
    head: `
        <ellipse class="vs-pet-fur" cx="24" cy="26" rx="10.5" ry="9.6"/>
        <ellipse class="vs-pet-patch" cx="28.6" cy="24.2" rx="3.4" ry="3.6"/>
        <g class="vs-pet-ear-l"><ellipse class="vs-pet-ear" cx="14.2" cy="24.5" rx="3.6" ry="7.2" transform="rotate(16 14.2 24.5)"/></g>
        <g class="vs-pet-ear-r"><ellipse class="vs-pet-ear" cx="33.8" cy="24.5" rx="3.6" ry="7.2" transform="rotate(-16 33.8 24.5)"/></g>
        <ellipse class="vs-pet-white" cx="24" cy="30" rx="5.8" ry="4.3"/>${EYES}
        <ellipse cx="24" cy="28" rx="1.9" ry="1.35" class="vs-pet-ink"/>
        <path class="vs-pet-stroke" d="M24 29.3 v.9 M24 30.2 q-.9 1.1 -2.1 .5 M24 30.2 q.9 1.1 2.1 .5" stroke-width=".9"/>
        <path class="vs-pet-tongue" d="M23 31.2 h2 v1.2 a1 1 0 0 1 -2 0 Z"/>`,
  },
};

/** Màu lông có sẵn (mặc định đen trắng); "accent" = theo màu nhấn; "custom" = màu tự chọn (fabPetCustom). */
export const PET_COLORS = { black: "#2f2f37", orange: "#f0994b", tan: "#dfa063", gray: "#a3a9b5" } as const;
export type PetColor = keyof typeof PET_COLORS | "accent" | "custom";

export const petColorOf = (s: Settings): PetColor =>
  s.fabPetColor === "custom" ? (HEX_COLOR.test(s.fabPetCustom || "") ? "custom" : "black")
  : s.fabPetColor === "accent" || (s.fabPetColor && s.fabPetColor in PET_COLORS) ? (s.fabPetColor as PetColor) : "black";

const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const mix = (h: string, to: [number, number, number], t: number) =>
  "#" + hexRgb(h).map((c, i) => Math.round(c + (to[i]! - c) * t).toString(16).padStart(2, "0")).join("");
const luminance = (h: string) => {
  const [r, g, b] = hexRgb(h).map((c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

/**
 * Biến CSS màu thú cưng (gắn lên nút nổi): lông, viền, tai (chó), nét mắt cười / nhắm.
 * Lông tối thì viền đen, tai sáng hơn lông, nét mắt màu trắng (mắt đen có lòng trắng nên vẫn rõ).
 */
export function petColorVars(s: Settings): Record<string, string> {
  const key = petColorOf(s);
  if (key === "accent")
    return {
      "--pet-fur": "var(--brand, #2563eb)",
      "--pet-line": "color-mix(in srgb, var(--brand, #2563eb) 60%, #000)",
      "--pet-ear": "color-mix(in srgb, var(--brand, #2563eb) 70%, #000)",
      "--pet-eye-line": "#24242c",
    };
  const fur = key === "custom" ? s.fabPetCustom! : PET_COLORS[key];
  const dark = luminance(fur) < 0.12;
  return {
    "--pet-fur": fur,
    "--pet-line": dark ? "#111114" : mix(fur, [0, 0, 0], 0.45),
    "--pet-ear": dark ? mix(fur, [255, 255, 255], 0.22) : mix(fur, [0, 0, 0], 0.3),
    "--pet-eye-line": dark ? "#ffffff" : "#24242c",
  };
}
export const petColorStyle = (s: Settings) => Object.entries(petColorVars(s)).map(([k, v]) => `${k}:${v}`).join(";");

/** SVG của một con thú cưng (dạng chuỗi để script nhẹ dùng innerHTML, bảng nổi đầy đủ dùng {@html}). */
export function petSvg(kind: PetKind): string {
  const { head, tail } = PARTS[kind];
  return `<svg class="vs-pet" data-pet="${kind}" data-pose="sit" xmlns="http://www.w3.org/2000/svg" width="48" height="56" viewBox="0 0 48 56" aria-hidden="true">
  <ellipse class="vs-pet-shadow" cx="24" cy="52.6" rx="11" ry="2.2"/>
  <g class="vs-pet-swing">
  <g class="vs-pet-legs">
    <rect class="vs-pet-fur" x="17" y="43" width="5.6" height="9.5" rx="2.8"/>
    <rect class="vs-pet-fur" x="25.4" y="43" width="5.6" height="9.5" rx="2.8"/>
  </g>
  <g class="vs-pet-upper">
    <g class="vs-pet-breath">
      <g class="vs-pet-tail"><g class="vs-pet-tail-line">${tail}</g><g class="vs-pet-tail-fill">${tail}</g></g>
      <ellipse class="vs-pet-fur" cx="24" cy="42" rx="10.5" ry="9.5"/>
      <ellipse class="vs-pet-white" cx="24" cy="44" rx="6.2" ry="6.4"/>
      <g class="vs-pet-arm vs-pet-arm-l">
        <rect class="vs-pet-fur" x="16.5" y="38" width="4.6" height="12" rx="2.3"/>
        <ellipse class="vs-pet-white" cx="18.8" cy="48.6" rx="2.2" ry="1.7"/>
      </g>
      <g class="vs-pet-head">${head}
      </g>
      <g class="vs-pet-arm vs-pet-arm-r">
        <rect class="vs-pet-fur" x="26.9" y="38" width="4.6" height="12" rx="2.3"/>
        <ellipse class="vs-pet-white" cx="29.2" cy="48.6" rx="2.2" ry="1.7"/>
      </g>
    </g>
  </g>
  <text class="vs-pet-z" x="35" y="13">z</text>
  <g class="vs-pet-alert"><circle cx="9" cy="11" r="5.2"/><text x="9" y="14.2">!</text></g>
  </g>
</svg>`;
}

/**
 * Chế độ thú cưng: khi bắt đầu kéo, "nắm" con vật ở đầu: trả về vị trí nút sao cho đầu nằm ngay dưới con trỏ
 * (null với nút tròn: giữ đúng chỗ đã bấm). Điểm nắm trong SVG 48×56 là (24, 10): đỉnh đầu ở tư thế đang kéo (nửa trên nhấc lên 7 so với lúc ngồi, xem
 * PET_LIFT); SVG đặt giữa nút
 * theo chiều ngang và đáy SVG thấp hơn đáy nút 4px (tính theo cỡ), nên trong nút: x = cạnh/2, y = cạnh + (PET_GRAB_Y - 52) × tỉ lệ cỡ.
 */
/** Đỉnh đầu lúc ngồi là y = 17; khi đứng / bị kéo nửa trên nhấc lên PET_LIFT (CSS .vs-pet-upper). */
const PET_LIFT = 7;
const PET_GRAB_Y = 17 - PET_LIFT;
export function grabByHead(settings: Settings, clientX: number, clientY: number, vw: number, vh: number) {
  if (fabIconOf(settings) === "book") return null;
  const size = fabSize(settings);
  const s = size / FAB;
  const left = clientX - size / 2;
  const top = clientY - (size + (PET_GRAB_Y - 52) * s);
  // Không giới hạn trong màn hình ở đây: đây là điểm gốc để tính khi kéo (lúc vẽ mới giới hạn), nên pet đang
  // sát mép dưới mà bị "kéo đầu" xuống quá mép thì đầu vẫn khớp con trỏ ngay khi kéo ra xa mép.
  return { right: vw - left - size, bottom: vh - top - size };
}

/**
 * Thú cưng đi theo con trỏ có độ trễ (như bị kéo bằng dây chun) thay vì dính chặt: mỗi khung hình tiến một phần
 * quãng còn lại tới vị trí con trỏ (tốc độ FOLLOW_RATE: lớn hơn = bám sát hơn). Gọi onFrame với vị trí mới.
 */
const FOLLOW_RATE = 9; // 1/giây: hằng số thời gian ~110 ms
type Pos = { right: number; bottom: number };
export function createFollower(onFrame: (pos: Pos) => void) {
  let cur: Pos | null = null;
  let target: Pos | null = null;
  let raf = 0;
  let last = 0;
  const step = (ts: number) => {
    const k = 1 - Math.exp(-FOLLOW_RATE * Math.min(0.05, (ts - last) / 1000));
    last = ts;
    cur = { right: cur!.right + (target!.right - cur!.right) * k, bottom: cur!.bottom + (target!.bottom - cur!.bottom) * k };
    const done = Math.abs(target!.right - cur.right) < 0.3 && Math.abs(target!.bottom - cur.bottom) < 0.3;
    if (done) cur = { ...target! };
    onFrame(cur);
    raf = done ? 0 : requestAnimationFrame(step);
  };
  return {
    /** Vị trí hiện tại (lúc bắt đầu kéo). */
    start(pos: Pos) {
      cancelAnimationFrame(raf);
      raf = 0;
      cur = { ...pos };
      target = { ...pos };
    },
    /** Vị trí con trỏ muốn tới. */
    to(pos: Pos) {
      target = { ...pos };
      cur ??= { ...pos };
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(step);
      }
    },
    /** Dừng đuổi theo; trả về vị trí đang vẽ. */
    stop(): Pos | null {
      cancelAnimationFrame(raf);
      raf = 0;
      return cur;
    },
  };
}

/**
 * Đung đưa như con lắc treo ở đỉnh đầu khi bị kéo, mô phỏng lò xo theo từng khung hình (requestAnimationFrame):
 * - tốc độ kéo ngang (px/giây) cho ra góc mục tiêu: kéo sang phải thì thân văng sang trái (xoay theo chiều kim
 *   đồng hồ), kéo càng nhanh càng nghiêng (tối đa SWING_MAX độ);
 * - góc thật đuổi theo mục tiêu bằng lò xo hơi lỏng (SWING_STIFF, SWING_DAMP) nên trễ hơn chuột một chút;
 * - chuột dừng (dù vẫn giữ) thì mục tiêu về 0: lò xo văng ngược rõ rồi đung đưa nhỏ dần và đứng yên.
 * Góc đặt bằng biến CSS --pet-tilt lên <svg> (xem .vs-pet-swing trong fab.css).
 */
const SWING_MAX = 50; // độ
const SWING_GAIN = 0.045; // độ cho mỗi px/giây
const SWING_STIFF = 110; // độ cứng lò xo (1/s²): chu kỳ ~0,6 s
const SWING_DAMP = 5.5; // giảm chấn (1/s): văng ngược ~35–40% rồi tắt dần
type Swing = { angle: number; vel: number; v: number; x: number; t: number; raf: number; frame: number };
const swings = new WeakMap<Element, Swing>();

export function swingPet(button: HTMLElement, clientX: number) {
  // Đặt biến lên chính <svg> (bảng nổi đầy đủ vẽ lại thuộc tính style của nút mỗi lần nút di chuyển).
  const svg = button.querySelector<SVGElement>(".vs-pet");
  if (!svg || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const now = performance.now();
  let st = swings.get(svg);
  if (!st) swings.set(svg, (st = { angle: 0, vel: 0, v: 0, x: clientX, t: now, raf: 0, frame: now }));
  // Tốc độ kéo ngang, làm mượt (bỏ qua lần đầu / khoảng nghỉ dài).
  const dt = (now - st.t) / 1000;
  if (dt > 0 && dt < 0.2) st.v = st.v * 0.5 + ((clientX - st.x) / dt) * 0.5;
  st.x = clientX;
  st.t = now;
  if (!st.raf) {
    st.frame = now;
    st.raf = requestAnimationFrame(function step(ts) {
      const s = st!;
      const h = Math.min(0.032, (ts - s.frame) / 1000); // bước thời gian (giới hạn khi tab bị treo)
      s.frame = ts;
      if (ts - s.t > 50) s.v = 0; // chuột đứng yên: không còn lực kéo
      const target = Math.max(-SWING_MAX, Math.min(SWING_MAX, s.v * SWING_GAIN));
      s.vel += (SWING_STIFF * (target - s.angle) - SWING_DAMP * s.vel) * h;
      s.angle += s.vel * h;
      svg.style.setProperty("--pet-tilt", `${s.angle.toFixed(2)}deg`);
      if (!s.v && Math.abs(s.angle) < 0.15 && Math.abs(s.vel) < 0.5) {
        svg.style.setProperty("--pet-tilt", "0deg");
        s.angle = s.vel = 0;
        s.raf = 0;
        return;
      }
      s.raf = requestAnimationFrame(step);
    });
  }
}

/** Các tư thế: mỗi tư thế là một giá trị data-pose có CSS riêng trong assets/fab.css. */
export type PetPose = "sit" | "stand" | "wave" | "sleep" | "alert";

/** Tư thế tự chọn khi rảnh: [tư thế, thời gian ngắn nhất, dài nhất (ms), trọng số]. */
const IDLE: [PetPose, number, number, number][] = [
  ["sit", 5000, 10000, 5],
  ["stand", 2500, 4500, 2],
  ["wave", 2400, 2400, 1.5],
  ["sleep", 8000, 14000, 1.5],
];

export interface PetController {
  /**
   * Diễn một tư thế trong `ms` mili-giây (mặc định giữ đến khi gọi lại), xong thì quay về chế độ rảnh.
   * Dùng cho thông báo / nhắc nhở sau này, vd. pet.play("alert", 4000) khi có từ cần ôn.
   */
  play(pose: PetPose, ms?: number): void;
  /** Dừng mọi hẹn giờ, gỡ sự kiện (khi tắt thú cưng hoặc gỡ nút). */
  stop(): void;
}

/**
 * Điều khiển thú cưng trên nút nổi `button` (chứa PET_SVG; tìm lại SVG mỗi lần nên vẽ lại nút cũng không sao):
 * rảnh thì tự đổi tư thế ngẫu nhiên; rê chuột vào thì tỉnh dậy vẫy chào; play() để diễn theo yêu cầu.
 */
export function startPet(button: HTMLElement): PetController {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pose: PetPose = "sit";
  let hovering = false;
  let acting = false; // đang diễn theo play(): không tự đổi tư thế

  const show = (p: PetPose) => {
    const svg = button.querySelector<SVGElement>(".vs-pet");
    if (svg) svg.dataset.pose = hovering && !acting ? "wave" : p;
  };
  const idle = () => {
    clearTimeout(timer);
    acting = false;
    if (reduced) return show((pose = "sit"));
    const pool = IDLE.filter(([p]) => p !== pose || p === "sit");
    let r = Math.random() * pool.reduce((n, [, , , w]) => n + w, 0);
    const [next, min, max] = pool.find(([, , , w]) => (r -= w) < 0) ?? pool[0]!;
    show((pose = next));
    timer = setTimeout(idle, min + Math.random() * (max - min));
  };
  const enter = () => {
    hovering = true;
    show(pose);
  };
  const leave = () => {
    hovering = false;
    show(pose);
  };
  button.addEventListener("pointerenter", enter);
  button.addEventListener("pointerleave", leave);
  show(pose);
  timer = setTimeout(idle, 4000);

  return {
    play(p, ms) {
      clearTimeout(timer);
      acting = true;
      show((pose = p));
      if (ms) timer = setTimeout(idle, ms);
    },
    stop() {
      clearTimeout(timer);
      button.removeEventListener("pointerenter", enter);
      button.removeEventListener("pointerleave", leave);
    },
  };
}
