// Vị trí nút nổi (dùng chung cho script nhẹ entrypoints/content/index.ts và bảng nổi đầy đủ FloatingUI.svelte).
// Lưu dạng { right, bottom } (khoảng cách tới mép phải / dưới); khi bật "Tự neo vào mép" thì lưu thêm `side`
// để nút luôn bám đúng mép trái / phải kể cả khi cửa sổ đổi kích thước.
import type { Settings } from "@/lib/types";
import { HEX_COLOR } from "@/lib/theme";
import { dueCount, type WordStats } from "@/lib/word-keys";

export const FAB = 44;
/** Khoảng cách mặc định / tối đa từ mép màn hình khi nút được neo (người dùng chỉnh trong Cài đặt). */
export const FAB_EDGE = 16;
export const FAB_EDGE_MAX = 80;
const edgeOf = (s: Settings) => Math.min(Math.max(Number(s.fabEdge ?? FAB_EDGE) || 0, 0), FAB_EDGE_MAX);
export type FabPos = { right: number; bottom: number; side?: "left" | "right" };

/** Cỡ thú cưng (% so với cỡ gốc; người dùng chỉnh trong Cài đặt). */
export const PET_SIZE_MIN = 70;
export const PET_SIZE_MAX = 200;
/** Cỡ mặc định khi người dùng chưa chỉnh (%). */
export const PET_SIZE_DEFAULT = 140;
export const petScale = (s: Settings) => Math.min(Math.max(Number(s.fabPetSize ?? PET_SIZE_DEFAULT) || PET_SIZE_DEFAULT, PET_SIZE_MIN), PET_SIZE_MAX) / 100;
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
export type PetKind = "cat" | "dog" | "dragon" | "buffalo" | "horse";
export type FabIcon = PetKind | "book";
export const PET_KINDS: PetKind[] = ["cat", "dog", "dragon", "buffalo", "horse"];

/** Hình nút nổi đang chọn (cài đặt cũ "fabPet: false" = nút tròn). */
export const fabIconOf = (s: Settings): FabIcon =>
  s.fabIcon === "book" || PET_KINDS.includes(s.fabIcon as PetKind) ? (s.fabIcon as FabIcon) : s.fabPet === false ? "book" : "cat";

/*
 * Thú cưng vẽ bằng SVG, chung một "khung xương": mỗi bộ phận là một nhóm có class riêng (đuôi, chân, thân, tay,
 * đầu, mắt…), nên mọi con dùng chung các tư thế trong assets/fab.css (đổi theo data-pose). Mỗi con chỉ khác
 * phần đầu, đuôi (và tuỳ chọn: phần sau lưng như cánh, hoa văn trên bụng, mũi đuôi). Thêm con mới: thêm vào
 * PetKind + PARTS, chữ trong i18n (settings.fabIcon…) và lựa chọn trong SettingsPanel; cử chỉ riêng (nếu có) trong
 * assets/fab.css theo [data-pet="…"].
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

/** Miệng há tròn (miệng tối + lưỡi hồng) dưới mũi, ở độ cao y: hiện khi bị kéo (CSS .vs-pet-mouth-open). */
const mouthOpen = (y: number) =>
  `<g class="vs-pet-mouth-open"><ellipse cx="24" cy="${y}" rx="2.6" ry="2.4" fill="#3b1f27" stroke="#24242c" stroke-width=".5"/><ellipse cx="24" cy="${y + 1.2}" rx="1.65" ry="1" fill="#ff7b9c"/></g>`;

type PetParts = {
  head: string;
  /** Đuôi: các nét vẽ bằng stroke (vẽ 2 lần: viền + màu lông). */
  tail: string;
  /** Mũi đuôi (hình đặc, xoay theo đuôi). */
  tailTip?: string;
  /** Sau lưng, sau thân (vd. cánh). */
  back?: string;
  /** Hoa văn trên bụng. */
  belly?: string;
};
const PARTS: Record<PetKind, PetParts> = {
  cat: {
    tail: `<path d="M31 48.5 C39 50 42.5 43 40 36.5"/>`,
    head: `
        <path class="vs-pet-fur" d="M14.5 22 L15.5 12 L22 17.5 Z"/>
        <path class="vs-pet-fur" d="M33.5 22 L32.5 12 L26 17.5 Z"/>
        <path class="vs-pet-pink" d="M16.4 19.4 L16.9 14.9 L19.8 17.4 Z M31.6 19.4 L31.1 14.9 L28.2 17.4 Z"/>
        <ellipse class="vs-pet-fur" cx="24" cy="26" rx="11" ry="9.5"/>
        <ellipse class="vs-pet-white" cx="24" cy="29.6" rx="5.4" ry="3.9"/>${EYES}
        <path d="M23.1 28.1 h1.8 L24 29.2 Z" fill="#ff8fab"/>
        <path class="vs-pet-stroke vs-pet-mouth" d="M24 29.2 q-.8 1.2 -2 .6 M24 29.2 q.8 1.2 2 .6" stroke-width=".9"/>${mouthOpen(31.6)}`,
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
        <path class="vs-pet-stroke vs-pet-mouth" d="M24 29.3 v.9 M24 30.2 q-.9 1.1 -2.1 .5 M24 30.2 q.9 1.1 2.1 .5" stroke-width=".9"/>${mouthOpen(31.9)}
        <path class="vs-pet-tongue" d="M23 31.2 h2 v1.2 a1 1 0 0 1 -2 0 Z"/>`,
  },
  dragon: {
    // Đuôi dày, mũi đuôi hình mũi tên
    tail: `<path d="M31 48.5 C38.5 50.5 42.5 46 41.2 40.5"/>`,
    tailTip: `<path class="vs-pet-horn" d="M41.2 36.2 L44.2 40.6 L41.3 42.6 L38.4 40.6 Z"/>`,
    // Đôi cánh dơi to sau lưng: màng cánh mép lượn sóng + xương cánh (vỗ: xem CSS)
    back: `
      <g class="vs-pet-wing vs-pet-wing-l"><path class="vs-pet-ear" d="M17 37 L9.6 28.4 L2.4 21.8 Q6 28.2 1.4 33.6 Q6.8 34.4 6.2 41 Q11 39.6 15.4 44.2 Z"/><path class="vs-pet-wing-bone" d="M17 37 L9.6 28.4 L2.4 21.8 M9.6 28.4 L1.8 33.4 M9.6 28.4 L6.4 40.6"/></g>
      <g class="vs-pet-wing vs-pet-wing-r"><path class="vs-pet-ear" d="M31 37 L38.4 28.4 L45.6 21.8 Q42 28.2 46.6 33.6 Q41.2 34.4 41.8 41 Q37 39.6 32.6 44.2 Z"/><path class="vs-pet-wing-bone" d="M31 37 L38.4 28.4 L45.6 21.8 M38.4 28.4 L46.2 33.4 M38.4 28.4 L41.6 40.6"/></g>`,
    // Sọc ngang trên bụng
    belly: `<path class="vs-pet-scales" d="M19.6 41.6 h8.8 M18.8 44.4 h10.4 M19.6 47.2 h8.8"/>`,
    head: `
        <path class="vs-pet-horn" d="M16.2 19.6 C13 17.6 11 14.4 12.4 10.6 C13.5 13.2 16.2 15.2 19.6 17.6 Z"/><path class="vs-pet-horn-ridge" d="M14.6 18.2 Q16.1 16.8 17.6 16.2 M13.4 16.6 Q14.7 15.3 16.1 14.8 M12.5 14.8 Q13.5 13.8 14.5 13.4"/>
        <path class="vs-pet-horn" d="M31.8 19.6 C35 17.6 37 14.4 35.6 10.6 C34.5 13.2 31.8 15.2 28.4 17.6 Z"/><path class="vs-pet-horn-ridge" d="M33.4 18.2 Q31.9 16.8 30.4 16.2 M34.6 16.6 Q33.3 15.3 31.9 14.8 M35.5 14.8 Q34.5 13.8 33.5 13.4"/>
        <g class="vs-pet-fin vs-pet-fin-l"><path class="vs-pet-ear" d="M14.6 19.2 Q10 14.6 6.4 15.6 Q8 21.4 13.8 25.4 Z"/><path class="vs-pet-pink" d="M13.6 20.4 Q10.6 17.2 8.4 17.2 Q9.6 21 13.2 23.8 Z"/></g>
        <g class="vs-pet-fin vs-pet-fin-r"><path class="vs-pet-ear" d="M33.4 19.2 Q38 14.6 41.6 15.6 Q40 21.4 34.2 25.4 Z"/><path class="vs-pet-pink" d="M34.4 20.4 Q37.4 17.2 39.6 17.2 Q38.4 21 34.8 23.8 Z"/></g>
        <ellipse class="vs-pet-fur" cx="24" cy="26" rx="10.8" ry="9.4"/>
        <path class="vs-pet-fur" d="M22.2 17.4 L24 13.4 L25.8 17.4 Z"/>${EYES}
        <ellipse class="vs-pet-white" cx="24" cy="30.2" rx="6" ry="4"/>
        <ellipse cx="22.5" cy="29" rx=".55" ry=".45" class="vs-pet-ink"/>
        <ellipse cx="25.5" cy="29" rx=".55" ry=".45" class="vs-pet-ink"/>
        <g class="vs-pet-mouth"><path class="vs-pet-stroke" d="M21.6 31.2 q2.4 1.6 4.8 0" stroke-width=".9"/>
        <path d="M25.1 31.6 l.5 1.1 l.6 -1.3 Z" fill="#fff" stroke="#24242c" stroke-width=".3"/></g>${mouthOpen(32.2)}`,
  },
  buffalo: {
    // Đuôi mảnh có chùm lông giọt nước ở chóp
    tail: `<path d="M31 48.5 C36.5 49.5 40.5 46.5 41 42"/>`,
    tailTip: `<path class="vs-pet-ear" d="M41 42 C43.2 41 44.2 38.4 42.4 36.2 C40 37.8 39 40.4 41 42 Z"/>`,
    // Yếm chữ V kép đặc trưng của trâu nước + 2 đốm khoang bất đối xứng nằm gọn trong vùng bụng trắng
    belly: `
      <path class="vs-pet-scales" d="M19.8 41.2 Q24 43.8 28.2 41.2 M20.6 43.6 Q24 45.8 27.4 43.6"/>
      <ellipse class="vs-pet-patch" cx="21.4" cy="46.8" rx="1.6" ry="1.2" transform="rotate(-15 21.4 46.8)"/>
      <ellipse class="vs-pet-patch" cx="26.4" cy="47.2" rx="1.2" ry=".95" transform="rotate(15 26.4 47.2)"/>`,
    head: `
        <path class="vs-pet-horn" d="M15.8 20.6 C8.2 19.6 4.4 14.4 9.2 8.8 C8.8 13.4 12.6 16.2 19.6 17.4 Z"/><path class="vs-pet-horn-ridge" d="M13.2 18.8 Q14 17 15.2 16.4 M10.6 17.6 Q11.4 15.8 12.6 15.2 M8.4 15.6 Q9.6 14.2 10.8 14"/>
        <path class="vs-pet-horn" d="M32.2 20.6 C39.8 19.6 43.6 14.4 38.8 8.8 C39.2 13.4 35.4 16.2 28.4 17.4 Z"/><path class="vs-pet-horn-ridge" d="M34.8 18.8 Q34 17 32.8 16.4 M37.4 17.6 Q36.6 15.8 35.4 15.2 M39.6 15.6 Q38.4 14.2 37.2 14"/>
        <g class="vs-pet-b-ear vs-pet-b-ear-l"><ellipse class="vs-pet-ear" cx="12.2" cy="23.2" rx="4.2" ry="2.2" transform="rotate(-14 12.2 23.2)"/><ellipse class="vs-pet-pink" cx="12.2" cy="23.4" rx="2.5" ry="1.1" transform="rotate(-14 12.2 23.4)"/></g>
        <g class="vs-pet-b-ear vs-pet-b-ear-r"><ellipse class="vs-pet-ear" cx="35.8" cy="23.2" rx="4.2" ry="2.2" transform="rotate(14 35.8 23.2)"/><ellipse class="vs-pet-pink" cx="35.8" cy="23.4" rx="2.5" ry="1.1" transform="rotate(14 35.8 23.4)"/></g>
        <ellipse class="vs-pet-fur" cx="24" cy="26" rx="11.2" ry="9.4"/>
        <path class="vs-pet-fur" d="M21.4 17.2 Q22.8 13.8 24.3 15.8 Q25.6 14 26.8 17.2"/>${EYES}
        <ellipse class="vs-pet-white" cx="24" cy="30.6" rx="6.8" ry="4.2"/>
        <ellipse cx="21.4" cy="29.4" rx="1.1" ry=".75" transform="rotate(-22 21.4 29.4)" class="vs-pet-ink"/>
        <ellipse cx="26.6" cy="29.4" rx="1.1" ry=".75" transform="rotate(22 26.6 29.4)" class="vs-pet-ink"/>
        <path class="vs-pet-ring-line" d="M22.2 30.2 A1.8 1.8 0 1 0 25.8 30.2"/><path class="vs-pet-ring" d="M22.2 30.2 A1.8 1.8 0 1 0 25.8 30.2"/>
        <path class="vs-pet-stroke vs-pet-mouth" d="M21.8 32.8 q2.2 1.2 4.4 0" stroke-width=".9"/>${mouthOpen(32.8)}`,
  },
  horse: {
    // Đuôi ngựa dày bồng bềnh cùng màu bờm
    tail: `<path d="M31 48 C36.5 48.2 39.5 45.5 40.5 41.5"/>`,
    tailTip: `<path class="vs-pet-ear" d="M36.8 47.4 C41.6 47.2 44.8 43.2 44 37.8 C42.4 39.2 41.4 38.2 41.6 35.8 C38.6 38.2 37.2 42.6 36.8 47.4 Z"/>`,
    // Đốm khoang nhẹ trên bụng trắng (ngựa pinto chibi)
    belly: `
      <ellipse class="vs-pet-patch" cx="26.4" cy="43.6" rx="1.6" ry="1.25" transform="rotate(16 26.4 43.6)"/>
      <ellipse class="vs-pet-patch" cx="21.6" cy="46.6" rx="1.45" ry="1.1" transform="rotate(-14 21.6 46.6)"/>`,
    head: `
        <path class="vs-pet-ear" d="M31.4 18.4 C36 18.8 38 22.8 36.4 26.8 C37.6 29 36.4 32.4 33.2 34 L30.6 29 Z"/>
        <g class="vs-pet-h-ear vs-pet-h-ear-l"><path class="vs-pet-fur" d="M15.6 20.6 L15.4 10.6 L20.6 17.2 Z"/><path class="vs-pet-pink" d="M16.8 18.6 L16.7 13.4 L19.2 17 Z"/></g>
        <g class="vs-pet-h-ear vs-pet-h-ear-r"><path class="vs-pet-fur" d="M32.4 20.6 L32.6 10.6 L27.4 17.2 Z"/><path class="vs-pet-pink" d="M31.2 18.6 L31.3 13.4 L28.8 17 Z"/></g>
        <ellipse class="vs-pet-fur" cx="24" cy="26" rx="10.6" ry="9.6"/>
        <path class="vs-pet-white" d="M22.6 18.8 Q24 17.8 25.4 18.8 L25 27.6 L23 27.6 Z"/>
        <path class="vs-pet-ear" d="M19.8 17.6 C20.4 12.6 24.4 11.4 27 13.4 C29.4 13.2 30.8 15.6 29.6 18.2 C27.8 17 26.2 18.4 24.6 19.8 C23.6 18.2 21.8 17.4 19.8 17.6 Z"/>${EYES}
        <ellipse class="vs-pet-white" cx="24" cy="30.6" rx="6.2" ry="4.3"/>
        <ellipse cx="21.9" cy="29.4" rx=".85" ry=".6" transform="rotate(-20 21.9 29.4)" class="vs-pet-ink"/>
        <ellipse cx="26.1" cy="29.4" rx=".85" ry=".6" transform="rotate(20 26.1 29.4)" class="vs-pet-ink"/>
        <path class="vs-pet-stroke vs-pet-mouth" d="M21.8 32.3 q2.2 1.3 4.4 0" stroke-width=".9"/>${mouthOpen(32.5)}`,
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
/** Biến CSS màu thú cưng + trang sức (petAccessoryVars), gắn lên nút nổi. */
export function petColorVars(s: Settings): Record<string, string> {
  return { ...furVars(s), ...petAccessoryVars(s) };
}
function furVars(s: Settings): Record<string, string> {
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
// ---------- Trang sức: vòng cổ, mũ ----------
// Truyền tới lớp vẽ bằng biến CSS trên nút (cùng chỗ với màu lông, nên bản nhẹ / bảng nổi / Pet Lab không phải
// làm gì thêm): --pet-collar-show (0 / 1), --pet-collar (màu), --pet-hat-<kiểu> (0 / 1, đúng một kiểu = 1),
// --pet-hat (màu). SVG 2D ẩn / hiện bằng opacity theo các biến này; 3D (lib/pet3d/fab-view.ts) đọc lại từ nút.
export type PetHat = "none" | "party" | "beanie" | "crown";
export const PET_HATS: PetHat[] = ["none", "party", "beanie", "crown"];
export const PET_COLLAR_DEFAULT: Record<PetKind, string> = { cat: "#e5484d", dog: "#3b82f6", dragon: "#e8b931", buffalo: "#22c55e", horse: "#d97706" };
export const PET_HAT_DEFAULT: Record<Exclude<PetHat, "none">, string> = { party: "#ec4899", beanie: "#3b82f6", crown: "#f2c94c" };
/** Màu gợi ý cho vòng cổ / mũ trong Cài đặt. */
export const ACCESSORY_COLORS = ["#e5484d", "#f59e0b", "#f2c94c", "#22c55e", "#3b82f6", "#a855f7", "#ec4899", "#f5f5f5"] as const;
export const petHatOf = (s: Settings): PetHat => (PET_HATS.includes(s.petHat as PetHat) ? (s.petHat as PetHat) : "none");
const petKindOf = (s: Settings): PetKind => (fabIconOf(s) === "book" ? "cat" : (fabIconOf(s) as PetKind));
export const petCollarColorOf = (s: Settings) => (HEX_COLOR.test(s.petCollarColor || "") ? s.petCollarColor! : PET_COLLAR_DEFAULT[petKindOf(s)]);
export const petHatColorOf = (s: Settings) => {
  const hat = petHatOf(s);
  return HEX_COLOR.test(s.petHatColor || "") ? s.petHatColor! : hat === "none" ? PET_HAT_DEFAULT.party : PET_HAT_DEFAULT[hat];
};
export function petAccessoryVars(s: Settings): Record<string, string> {
  const hat = petHatOf(s);
  return {
    "--pet-collar-show": s.petCollar === false ? "0" : "1",
    "--pet-collar": petCollarColorOf(s),
    "--pet-hat": petHatColorOf(s),
    ...Object.fromEntries(PET_HATS.filter((h) => h !== "none").map((h) => [`--pet-hat-${h}`, h === hat ? "1" : "0"])),
  };
}

export const petColorStyle = (s: Settings) => Object.entries(petColorVars(s)).map(([k, v]) => `${k}:${v}`).join(";");

/** Mũ 2D (trong nhóm đầu nên nghiêng / gục theo đầu), mỗi kiểu một nhóm, hiện theo --pet-hat-<kiểu>. */
const HATS = `
        <g class="vs-pet-hat vs-pet-hat-party">
          <path class="vs-pet-hat-fill" d="M19.2 18.2 L23.6 6.6 L28.4 18.2 Q24 19.6 19.2 18.2 Z"/>
          <path class="vs-pet-hat-dots" d="M22 12.4 h.01 M25.2 15.6 h.01 M21.4 16.4 h.01 M24.6 10.2 h.01"/>
          <circle class="vs-pet-hat-pom" cx="23.6" cy="6.4" r="1.6"/>
        </g>
        <g class="vs-pet-hat vs-pet-hat-beanie">
          <path class="vs-pet-hat-fill" d="M17 19.2 Q16.8 11.2 24 11 Q31.2 11.2 31 19.2 Z"/>
          <path class="vs-pet-hat-band" d="M16.6 19.4 Q24 17.4 31.4 19.4 L31.2 21.2 Q24 19.4 16.8 21.2 Z"/>
          <circle class="vs-pet-hat-pom" cx="24" cy="10.4" r="2"/>
        </g>
        <g class="vs-pet-hat vs-pet-hat-crown">
          <path class="vs-pet-hat-fill" d="M18.6 18.8 L18 12.2 L21.2 15 L24 10.6 L26.8 15 L30 12.2 L29.4 18.8 Q24 20 18.6 18.8 Z"/>
          <circle class="vs-pet-hat-gem" cx="24" cy="16.6" r="1.1"/>
          <circle class="vs-pet-hat-gem2" cx="20.6" cy="17.2" r=".7"/>
          <circle class="vs-pet-hat-gem2" cx="27.4" cy="17.2" r=".7"/>
        </g>`;
/** Vòng cổ 2D: dải cong dưới cằm + mặt dây theo con (mèo chuông, chó thẻ tên, rồng đá đỏ, trâu mõ vàng, ngựa móng ngựa), hiện theo --pet-collar-show. */
function collarSvg(kind: PetKind) {
  const charm =
    kind === "cat"
      ? `<circle class="vs-pet-charm" cx="24" cy="38.2" r="1.7"/><path class="vs-pet-stroke" d="M23 38.7 h2" stroke-width=".5"/>`
      : kind === "dog"
        ? `<circle class="vs-pet-charm" cx="24" cy="38.6" r="1.9"/>`
        : kind === "dragon"
          ? `<path class="vs-pet-charm-gem" d="M24 36.4 L25.5 37.9 L24 39.6 L22.5 37.9 Z"/>`
          : kind === "buffalo"
            ? `<path class="vs-pet-charm" d="M22.6 36.8 h2.8 l.7 2.8 h-4.2 Z"/><circle cx="24" cy="39.8" r=".65" class="vs-pet-ink"/>`
            : `<path class="vs-pet-ring-line" d="M22.5 37.1 v1.5 a1.5 1.5 0 0 0 3 0 v-1.5"/><path class="vs-pet-ring" d="M22.5 37.1 v1.5 a1.5 1.5 0 0 0 3 0 v-1.5"/>`;
  return `
      <g class="vs-pet-collar">
        <path class="vs-pet-collar-line" d="M16.2 33.4 Q24 39.2 31.8 33.4"/>
        <path class="vs-pet-collar-band" d="M16.2 33.4 Q24 39.2 31.8 33.4"/>${charm}
      </g>`;
}

/** SVG của một con thú cưng (dạng chuỗi để script nhẹ dùng innerHTML, bảng nổi đầy đủ dùng {@html}). */
export function petSvg(kind: PetKind): string {
  const { head, tail, tailTip = "", back = "", belly = "" } = PARTS[kind];
  return `<svg class="vs-pet" data-pet="${kind}" data-pose="sit" xmlns="http://www.w3.org/2000/svg" width="48" height="56" viewBox="0 0 48 56" aria-hidden="true">
  <ellipse class="vs-pet-shadow" cx="24" cy="52.6" rx="11" ry="2.2"/>
  <g class="vs-pet-swing">
  <g class="vs-pet-legs">
    <g class="vs-pet-leg vs-pet-leg-l"><rect class="vs-pet-fur" x="17" y="43" width="5.8" height="9.6" rx="2.9"/><ellipse class="vs-pet-white" cx="19.9" cy="51.3" rx="2.3" ry="1.2"/></g>
    <g class="vs-pet-leg vs-pet-leg-r"><rect class="vs-pet-fur" x="25.2" y="43" width="5.8" height="9.6" rx="2.9"/><ellipse class="vs-pet-white" cx="28.1" cy="51.3" rx="2.3" ry="1.2"/></g>
  </g>
  <g class="vs-pet-upper">
    <g class="vs-pet-breath">
      <g class="vs-pet-tail"><g class="vs-pet-tail-line">${tail}</g><g class="vs-pet-tail-fill">${tail}</g>${tailTip}</g>${back}
      <ellipse class="vs-pet-fur" cx="24" cy="42" rx="10.5" ry="9.5"/>
      <ellipse class="vs-pet-white" cx="24" cy="44" rx="6.2" ry="6.4"/>${belly}
      <g class="vs-pet-feet">
        <ellipse class="vs-pet-fur" cx="18.6" cy="50.3" rx="3.7" ry="2.4"/><ellipse class="vs-pet-white" cx="18.6" cy="51" rx="2.5" ry="1.4"/>
        <ellipse class="vs-pet-fur" cx="29.4" cy="50.3" rx="3.7" ry="2.4"/><ellipse class="vs-pet-white" cx="29.4" cy="51" rx="2.5" ry="1.4"/>
      </g>
      <g class="vs-pet-arm vs-pet-arm-l"><g transform="rotate(6 17.4 40.5)">
        <path class="vs-pet-fur" d="M15.8 41.2 Q15.8 39.8 17.4 39.8 Q19 39.8 19 41.2 L19.9 46.6 Q19.9 49.2 17.4 49.2 Q14.9 49.2 14.9 46.6 Z"/>
        <ellipse class="vs-pet-joint" cx="17.4" cy="41.8" rx="2.4" ry="3"/>
        <ellipse class="vs-pet-white" cx="17.4" cy="47.8" rx="2.35" ry="1.6"/>
      </g></g>
      <g class="vs-pet-head">${head}${HATS}
      </g>${collarSvg(kind)}
      <g class="vs-pet-arm vs-pet-arm-r"><g transform="rotate(-6 30.6 40.5)">
        <path class="vs-pet-fur" d="M32.2 41.2 Q32.2 39.8 30.6 39.8 Q29 39.8 29 41.2 L28.1 46.6 Q28.1 49.2 30.6 49.2 Q33.1 49.2 33.1 46.6 Z"/>
        <ellipse class="vs-pet-joint" cx="30.6" cy="41.8" rx="2.4" ry="3"/>
        <ellipse class="vs-pet-white" cx="30.6" cy="47.8" rx="2.35" ry="1.6"/>
      </g></g>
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
 * Góc gửi cho lớp vẽ đang dùng (PetView.tilt): SVG đặt biến CSS --pet-tilt (.vs-pet-swing trong fab.css), 3D xoay mô hình.
 */
const SWING_MAX = 50; // độ
const SWING_GAIN = 0.045; // độ cho mỗi px/giây
const SWING_STIFF = 110; // độ cứng lò xo (1/s²): chu kỳ ~0,6 s
const SWING_DAMP = 5.5; // giảm chấn (1/s): văng ngược ~35–40% rồi tắt dần
type Swing = { angle: number; vel: number; v: number; x: number; t: number; raf: number; frame: number };
const swings = new WeakMap<Element, Swing>();
/** Nơi nhận góc đung đưa của từng nút: lớp vẽ đang dùng (SVG hoặc 3D), do startPet đăng ký. */
const tiltSinks = new WeakMap<Element, (deg: number) => void>();

export function swingPet(button: HTMLElement, clientX: number) {
  if (!tiltSinks.has(button) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const now = performance.now();
  let st = swings.get(button);
  if (!st) swings.set(button, (st = { angle: 0, vel: 0, v: 0, x: clientX, t: now, raf: 0, frame: now }));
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
      const out = tiltSinks.get(button);
      if (!s.v && Math.abs(s.angle) < 0.15 && Math.abs(s.vel) < 0.5) {
        s.angle = s.vel = 0;
        s.raf = 0;
        out?.(0);
        return;
      }
      out?.(s.angle);
      s.raf = requestAnimationFrame(step);
    });
  }
}
/** Góc đung đưa hiện tại của nút (để lớp vẽ mới nhận đúng góc khi đổi 2D ⇄ 3D giữa lúc đang kéo). */
const tiltOf = (button: Element) => swings.get(button)?.angle ?? 0;

// ---------- Lớp vẽ thú cưng: SVG (2D) hoặc Three.js (3D) ----------
/**
 * Lớp vẽ: chỉ hiển thị, không giữ trạng thái. Mọi trạng thái (tư thế, đang nói, bong bóng, hẹn giờ rảnh / ngủ,
 * nhắc ôn tập, vị trí / cỡ / màu của nút) nằm ở PetController và ở nút, nên đổi 2D ⇄ 3D chỉ là thay lớp vẽ:
 * lớp mới nhận lại ngay tư thế, thời gian nói còn lại và góc đung đưa hiện tại, nút không đổi chỗ.
 * Đang kéo ([data-dragging] trên nút), màu (biến --pet-*), cỡ (--pet-scale) lớp vẽ tự đọc từ nút.
 */
export interface PetView {
  readonly kind: "2d" | "3d";
  /** Tư thế đang hiện (đã tính rê chuột: "wave"). */
  pose(p: PetPose): void;
  /** Nói trong `ms` mili-giây (nhắm mắt cười, khua tay); 0 = thôi nói. */
  talk(ms: number): void;
  /** Góc đung đưa (độ, dương = theo chiều kim đồng hồ) quanh điểm nắm ở đỉnh đầu. */
  tilt(deg: number): void;
  /** Tiếp đất sau khi bị thả (nhún xuống, bật lên, đứng yên). */
  land(): void;
  /** Nhảy lên khi được bấm (lấy đà, bật lên, rơi xuống, nhún). */
  jump(): void;
  destroy(): void;
}
export type PetRender = "2d" | "3d";
export const petRenderOf = (s: Settings): PetRender => (s.fabPetRender === "3d" ? "3d" : "2d");

/** Lớp vẽ SVG: đặt data-pose / data-talking / --pet-tilt lên <svg> (CSS trong assets/fab.css làm phần còn lại). */
/** Thời gian diễn tiếp đất (ms), khớp animation vs-pet-land trong assets/fab.css. */
export const LAND_MS = 650;
/** Thời gian một cú nhảy khi bấm (ms), khớp animation vs-pet-jump trong assets/fab.css. */
export const JUMP_MS = 720;

/** Gắn lại một data-* trên <svg> trong `ms` (gỡ rồi gắn để animation CSS chạy lại từ đầu). */
function replay(el: SVGElement, attr: "landing" | "jumping", ms: number, timers: Map<string, ReturnType<typeof setTimeout>>) {
  clearTimeout(timers.get(attr));
  delete el.dataset[attr];
  void el.getBoundingClientRect();
  el.dataset[attr] = "";
  timers.set(attr, setTimeout(() => delete el.dataset[attr], ms));
}
export function svgPetView(button: HTMLElement): PetView {
  const svg = () => button.querySelector<SVGElement>("svg.vs-pet");
  let talkTimer: ReturnType<typeof setTimeout> | undefined;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  return {
    kind: "2d",
    pose(p) {
      const el = svg();
      if (el) el.dataset.pose = p;
    },
    talk(ms) {
      clearTimeout(talkTimer);
      const el = svg();
      if (!el) return;
      if (ms <= 0) return void delete el.dataset.talking;
      el.dataset.talking = "";
      talkTimer = setTimeout(() => delete el.dataset.talking, ms);
    },
    tilt(deg) {
      svg()?.style.setProperty("--pet-tilt", `${deg.toFixed(2)}deg`);
    },
    land() {
      // CSS [data-landing] trong assets/fab.css
      const el = svg();
      if (el) replay(el, "landing", LAND_MS, timers);
    },
    jump() {
      // CSS [data-jumping] trong assets/fab.css
      const el = svg();
      if (el) replay(el, "jumping", JUMP_MS, timers);
    },
    destroy() {
      clearTimeout(talkTimer);
      timers.forEach((t) => clearTimeout(t));
      const el = svg();
      if (el) delete el.dataset.talking, el.style.setProperty("--pet-tilt", "0deg");
    },
  };
}

/**
 * Hiệu ứng chuyển khi đổi lớp vẽ (2D ⇄ 3D) hoặc đổi con vật: đám khói trắng bung ra quanh thân, con vật mới nảy lên
 * (CSS .vs-pet-poof và [data-morph] trong assets/fab.css). Tự dọn sau POOF_MS; bỏ qua khi người dùng giảm chuyển động.
 */
const POOF_MS = 650;
const poofTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
export function petPoof(button: HTMLElement) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  button.querySelector(".vs-pet-poof")?.remove();
  const poof = document.createElement("span");
  poof.className = "vs-pet-poof";
  poof.setAttribute("aria-hidden", "true");
  // 7 cụm khói toả đều quanh tâm, to nhỏ xen kẽ
  poof.innerHTML = Array.from({ length: 7 }, (_, i) => {
    const a = (i / 7) * Math.PI * 2 - Math.PI / 2;
    return `<i style="--x:${(Math.cos(a) * 17).toFixed(1)}px;--y:${(Math.sin(a) * 15).toFixed(1)}px;--s:${i % 2 ? 0.8 : 1.1}"></i>`;
  }).join("");
  button.append(poof);
  // Khởi động lại hoạt ảnh nảy dù đang chạy dở (đổi liên tiếp)
  delete button.dataset.morph;
  void button.offsetWidth;
  button.dataset.morph = "";
  clearTimeout(poofTimers.get(button));
  poofTimers.set(
    button,
    setTimeout(() => {
      poof.remove();
      delete button.dataset.morph;
    }, POOF_MS)
  );
}

let webglSupported: boolean | undefined;
/** Có WebGL không (không có thì 3D tự quay về 2D). Nhớ kết quả và giải phóng context ngay để không tốn slot WebGL. */
export function hasWebGL() {
  if (webglSupported !== undefined) return webglSupported;
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    webglSupported = !!gl;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webglSupported = false;
  }
  return webglSupported;
}
/** Module 3D (entrypoints/pet3d.ts → pet3d.js): nạp lười một lần, dùng chung cho mọi nút trên trang. */
export type Pet3DModuleApi = {
  createFabView(button: HTMLElement, kind: PetKind): Promise<PetView>;
} & Record<string, unknown>;
declare global {
  // eslint-disable-next-line no-var
  var __vocabPet3D: Pet3DModuleApi | undefined;
}
let pet3dLoading: Promise<Pet3DModuleApi> | null = null;
export function loadPet3D(): Promise<Pet3DModuleApi> {
  pet3dLoading ??= (async () => {
    if (!globalThis.__vocabPet3D) await import(/* @vite-ignore */ chrome.runtime.getURL("/pet3d.js"));
    if (!globalThis.__vocabPet3D) throw new Error("pet3d.js không đăng ký module 3D");
    return globalThis.__vocabPet3D;
  })().catch((e) => {
    pet3dLoading = null;
    throw e;
  });
  return pet3dLoading;
}

/** Các tư thế: mỗi tư thế là một giá trị data-pose có CSS riêng trong assets/fab.css. */
export type PetPose = "sit" | "stand" | "wave" | "sleep" | "alert";

/** Pet chỉ tự ngủ sau chừng này thời gian không bị tác động (rê chuột, bấm, kéo, nhắc, nói…). */
export const SLEEP_AFTER = 2 * 60 * 1000;

/** Tư thế tự chọn khi rảnh: [tư thế, thời gian ngắn nhất, dài nhất (ms), trọng số]. */
const IDLE: [PetPose, number, number, number][] = [
  ["sit", 5000, 10000, 5],
  ["wave", 2400, 2400, 1.5],
  ["sleep", 8000, 14000, 1.5],
];

export interface PetController {
  /**
   * Diễn một tư thế trong `ms` mili-giây (mặc định giữ đến khi gọi lại), xong thì quay về chế độ rảnh.
   * Dùng cho thông báo / nhắc nhở sau này, vd. pet.play("alert", 4000) khi có từ cần ôn.
   */
  play(pose: PetPose, ms?: number): void;
  /** Bong bóng thoại cạnh con vật trong `ms` mili-giây (vd. nhắc ôn tập, sau này: hỏi nhanh một từ). */
  say(text: string, ms: number): void;
  /** Thôi diễn: quay về chế độ rảnh (tự đổi tư thế). */
  free(): void;
  /**
   * Đổi kiểu hiển thị 2D ⇄ 3D giữ nguyên trạng thái (tư thế, đang nói, bong bóng, đung đưa, vị trí / cỡ / màu).
   * 3D chỉ nạp khi chọn; không có WebGL hoặc lỗi thì ở lại 2D. Trả về kiểu đang hiện thật sự.
   * `animate`: false khi khởi tạo lần đầu / đổi con vật (tránh hiệu ứng khói nổ lúc mới tải trang hoặc nổ kép).
   */
  setRender(mode: PetRender, animate?: boolean): Promise<PetRender>;
  /** Kiểu hiển thị đang dùng. */
  readonly render: PetRender;
  /** Dừng mọi hẹn giờ, gỡ sự kiện (khi tắt thú cưng hoặc gỡ nút). */
  stop(): void;
}

/**
 * Điều khiển thú cưng trên nút nổi `button` (chứa PET_SVG; tìm lại SVG mỗi lần nên vẽ lại nút cũng không sao):
 * rảnh thì tự đổi tư thế ngẫu nhiên; rê chuột vào thì tỉnh dậy vẫy chào; play() để diễn theo yêu cầu.
 */
export function startPet(button: HTMLElement, register = true): PetController {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pose: PetPose = "sit";
  let hovering = false;
  let acting = false; // đang diễn theo play(): không tự đổi tư thế
  let bubble: HTMLElement | null = null;
  let bubbleTimer: ReturnType<typeof setTimeout> | undefined;
  let talkUntil = 0; // đang nói tới lúc này (performance.now)
  let view: PetView = svgPetView(button);
  let wantRender: PetRender = "2d";
  let wantAnimate = false;
  let loading3d: Promise<PetRender> | null = null;
  let stopped = false;
  const shown = () => (hovering && !acting ? "wave" : pose);
  /** Thay lớp vẽ: lớp mới nhận ngay trạng thái hiện tại. */
  const setView = (v: PetView, animate = false) => {
    const old = view;
    if (old !== v && animate) petPoof(button);
    view = v;
    button.dataset.render = v.kind;
    tiltSinks.set(button, (deg) => view.tilt(deg));
    v.pose(shown());
    v.talk(Math.max(0, talkUntil - performance.now()));
    v.tilt(tiltOf(button));
    if (old !== v) old.destroy();
  };
  // Ngủ: chỉ khi đã yên SLEEP_AFTER ms (không rê chuột, bấm, kéo, nhắc, nói…). Bị tác động lúc đang ngủ thì thức
  // dậy ngay và phải yên thêm SLEEP_AFTER mới ngủ lại. Vừa tải trang cũng tính là mới tác động.
  let lastPoke = Date.now();
  const poke = () => {
    lastPoke = Date.now();
    if (pose === "sleep") {
      acting = false; // kể cả đang ngủ theo lệnh (Pet Lab): bị tác động là thức
      show((pose = "sit"));
      clearTimeout(timer);
      timer = setTimeout(idle, 3000);
    }
  };

  const show = (p: PetPose) => {
    pose = p;
    view.pose(shown());
  };
  const idle = () => {
    clearTimeout(timer);
    acting = false;
    if (reduced) return show((pose = "sit"));
    const sleepy = Date.now() - lastPoke >= SLEEP_AFTER;
    const pool = IDLE.filter(([p]) => (p !== pose || p === "sit") && (p !== "sleep" || sleepy));
    let r = Math.random() * pool.reduce((n, [, , , w]) => n + w, 0);
    const [next, min, max] = pool.find(([, , , w]) => (r -= w) < 0) ?? pool[0]!;
    show((pose = next));
    timer = setTimeout(idle, min + Math.random() * (max - min));
  };
  const enter = () => {
    hovering = true;
    poke();
    show(pose);
  };
  const leave = () => {
    hovering = false;
    show(pose);
  };
  button.addEventListener("pointerenter", enter);
  button.addEventListener("pointerleave", leave);
  button.addEventListener("pointerdown", poke); // bấm / kéo thả
  // Thả ra sau khi kéo ([data-dragging] mất đi, cả bản nhẹ lẫn bảng nổi đầy đủ): diễn tiếp đất
  let wasDragging = button.hasAttribute("data-dragging");
  let pressDragged = false; // lần nhấn hiện tại đã thành kéo thả
  const dragObserver = new MutationObserver(() => {
    const d = button.hasAttribute("data-dragging");
    if (d) pressDragged = true;
    if (wasDragging && !d && !reduced) view.land();
    wasDragging = d;
  });
  dragObserver.observe(button, { attributes: true, attributeFilter: ["data-dragging"] });
  // Bấm (nhấn rồi thả, không kéo): nhảy lên. Bản nhẹ bấm xong thì chuyển sang bảng nổi đầy đủ (gỡ nút cũ, vẽ nút
  // mới): ghi lại lúc bấm để nút mới nhảy tiếp (xem cuối hàm), nhìn như một cú nhảy liền mạch.
  const press = (e: PointerEvent) => {
    if (e.button === 0) pressDragged = false;
  };
  const release = (e: PointerEvent) => {
    if (e.button !== 0 || pressDragged || reduced) return;
    (globalThis as { __vsPetJumpAt?: number }).__vsPetJumpAt = performance.now();
    view.jump();
  };
  button.addEventListener("pointerdown", press);
  button.addEventListener("pointerup", release);
  setView(view);
  const jumpedAt = (globalThis as { __vsPetJumpAt?: number }).__vsPetJumpAt;
  if (jumpedAt && performance.now() - jumpedAt < 400 && !reduced) view.jump();
  timer = setTimeout(idle, 4000);

  const controller: PetController = {
    play(p, ms) {
      if (p !== "sleep") lastPoke = Date.now(); // diễn (nhắc ôn tập, Pet Lab…) cũng là tác động
      clearTimeout(timer);
      acting = true;
      show((pose = p));
      if (ms) timer = setTimeout(idle, ms);
    },
    free: () => idle(),
    say(text, ms) {
      bubble?.remove();
      clearTimeout(bubbleTimer);
      // Nói: đứng dậy vẫy tay, nhắm mắt cười, gật gù (CSS theo data-talking), dài theo độ dài câu; đang ngủ thì thức dậy.
      poke();
      const talkMs = Math.min(ms, Math.max(600, text.length * 55));
      talkUntil = performance.now() + talkMs;
      view.talk(talkMs);
      const b = document.createElement("span");
      b.className = "vs-pet-bubble";
      b.textContent = text;
      // Hiện về phía có chỗ trống (nút ở nửa phải màn hình thì bong bóng bên trái và ngược lại).
      const r = button.getBoundingClientRect();
      b.dataset.side = r.left + r.width / 2 > innerWidth / 2 ? "left" : "right";
      button.append(b);
      bubble = b;
      bubbleTimer = setTimeout(() => {
        b.classList.add("vs-pet-bubble-out");
        setTimeout(() => b.remove(), 250);
        if (bubble === b) bubble = null;
      }, ms);
    },
    get render() {
      return view.kind;
    },
    async setRender(mode, animate = true) {
      wantRender = mode;
      if (mode === view.kind) return mode;
      if (mode === "2d") return setView(svgPetView(button), animate), "2d";
      wantAnimate = loading3d ? wantAnimate || animate : animate;
      const kind = button.querySelector<SVGElement>("svg.vs-pet")?.dataset.pet as PetKind | undefined;
      if (!kind || !hasWebGL()) return "2d";
      loading3d ??= (async (): Promise<PetRender> => {
        try {
          const v = await (await loadPet3D()).createFabView(button, kind);
          // Trong lúc nạp đã đổi ý / gỡ nút: bỏ lớp vừa tạo
          if (stopped || wantRender !== "3d") return v.destroy(), view.kind;
          setView(v, wantAnimate);
          return "3d";
        } catch (e) {
          console.warn("[Sổ từ vựng] Không bật được pet 3D, dùng 2D:", e);
          return view.kind;
        } finally {
          loading3d = null;
          wantAnimate = false;
        }
      })();
      return loading3d;
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(bubbleTimer);
      bubble?.remove();
      view.destroy();
      if (view.kind === "3d") view = svgPetView(button);
      delete button.dataset.render;
      tiltSinks.delete(button);
      dragObserver.disconnect();
      button.removeEventListener("pointerdown", press);
      button.removeEventListener("pointerup", release);
      button.removeEventListener("pointerenter", enter);
      button.removeEventListener("pointerleave", leave);
      button.removeEventListener("pointerdown", poke);
      if (live.pet === controller) live.pet = undefined;
    },
  };
  if (register) live.pet = controller;
  return controller;
}

/**
 * Nhắc ôn tập bằng thú cưng: khi có từ đến hạn (đọc từ wordStats, không cần đọc cả sổ), con vật chuyển sang tư thế
 * "alert" kèm bong bóng "Có N từ cần ôn" trong REMIND_SHOW ms; lúc đó bấm vào nút là mở trang ôn tập
 * (nút mang data-remind). Kiểm tra mỗi phút và khi tab hiện lại; chỉ tab đang hiển thị mới nhắc, và cách nhau
 * ít nhất REMIND_GAP giữa mọi tab (mốc "petRemindAt" trong storage).
 */
export const REMIND_GAP = 30 * 60 * 1000;
export const REMIND_SHOW = 8000;
export function startReminder(opts: {
  button: HTMLElement;
  pet: () => PetController | null;
  enabled: () => boolean;
  stats: () => WordStats | undefined;
  text: (n: number) => string;
}) {
  let hide: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  // force (Pet Lab): nhắc ngay, bỏ qua giới hạn 30 phút / tab ẩn / công tắc / chưa có từ đến hạn.
  const check = async (force = false) => {
    if (busy || !opts.pet() || (!force && (document.visibilityState !== "visible" || !opts.enabled()))) return;
    const n = dueCount(opts.stats());
    if (!n && !force) return;
    busy = true;
    try {
      const { petRemindAt = 0 } = await chrome.storage.local.get("petRemindAt");
      if (!force && Date.now() - Number(petRemindAt) < REMIND_GAP) return;
      await chrome.storage.local.set({ petRemindAt: Date.now() });
      const pet = opts.pet();
      if (!pet) return;
      opts.button.dataset.remind = String(n);
      pet.play("alert", REMIND_SHOW);
      pet.say(opts.text(n), REMIND_SHOW);
      clearTimeout(hide);
      hide = setTimeout(() => delete opts.button.dataset.remind, REMIND_SHOW);
    } finally {
      busy = false;
    }
  };
  const auto = () => check();
  const first = setTimeout(auto, 3000);
  const every = setInterval(auto, 60 * 1000);
  document.addEventListener("visibilitychange", auto);
  const remindNow = () => check(true);
  live.remindNow = remindNow;
  return () => {
    if (live.remindNow === remindNow) live.remindNow = undefined;
    clearTimeout(first);
    clearTimeout(hide);
    clearInterval(every);
    document.removeEventListener("visibilitychange", auto);
    delete opts.button.dataset.remind;
  };
}

// ---------- Điều khiển thủ công (trang Pet Lab gửi lệnh "PET_CTRL" tới các tab) ----------
// Mỗi bundle (script nhẹ, bảng nổi đầy đủ) có bản module riêng: pet / bộ nhắc đang chạy tự ghi vào đây.
const live: { pet?: PetController; remindNow?: () => void } = {};

export type PetCommand =
  | { type: "PET_CTRL"; action: "play"; pose: PetPose; ms?: number }
  | { type: "PET_CTRL"; action: "say"; text: string; ms?: number }
  | { type: "PET_CTRL"; action: "free" }
  | { type: "PET_CTRL"; action: "remind" };

/** Chạy lệnh từ Pet Lab trên pet của trang này. Trả về false nếu trang không có pet đang chạy. */
export function runPetCommand(cmd: PetCommand): boolean {
  const pet = live.pet;
  if (!pet) return false;
  if (cmd.action === "play") pet.play(cmd.pose, cmd.ms);
  else if (cmd.action === "say") pet.say(cmd.text, cmd.ms ?? 4000);
  else if (cmd.action === "free") pet.free();
  else if (cmd.action === "remind") live.remindNow ? live.remindNow() : pet.play("alert", REMIND_SHOW);
  return true;
}
