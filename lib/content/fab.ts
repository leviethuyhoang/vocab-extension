// Vị trí nút nổi (dùng chung cho script nhẹ entrypoints/content/index.ts và bảng nổi đầy đủ FloatingUI.svelte).
// Lưu dạng { right, bottom } (khoảng cách tới mép phải / dưới); khi bật "Tự neo vào mép" thì lưu thêm `side`
// để nút luôn bám đúng mép trái / phải kể cả khi cửa sổ đổi kích thước.
import type { Settings } from "@/lib/types";

export const FAB = 44;
/** Khoảng cách mặc định / tối đa từ mép màn hình khi nút được neo (người dùng chỉnh trong Cài đặt). */
export const FAB_EDGE = 16;
export const FAB_EDGE_MAX = 80;
const edgeOf = (s: Settings) => Math.min(Math.max(Number(s.fabEdge ?? FAB_EDGE) || 0, 0), FAB_EDGE_MAX);
export type FabPos = { right: number; bottom: number; side?: "left" | "right" };

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

/** Mép gần nhất với tâm nút. */
export const nearestSide = (right: number, vw: number): "left" | "right" => (right + FAB / 2 > vw / 2 ? "left" : "right");

/** Vị trí thật để vẽ nút trong cửa sổ vw × vh (giữ nút trong màn hình, neo vào mép nếu đang bật). */
export function placeFab(settings: Settings, vw: number, vh: number): FabPos {
  const p: FabPos = settings.fabPos || { right: 20, bottom: 20 };
  const bottom = clamp(p.bottom, 4, vh - FAB - 4);
  if (settings.fabSnap === false) return { right: clamp(p.right, 4, vw - FAB - 4), bottom };
  const side = p.side ?? nearestSide(p.right, vw);
  const edge = edgeOf(settings);
  return { right: side === "left" ? Math.max(0, vw - FAB - edge) : edge, bottom, side };
}

/** Vị trí cần lưu khi thả nút sau khi kéo. */
export function droppedFab(settings: Settings, pos: { right: number; bottom: number }, vw: number): FabPos {
  if (settings.fabSnap === false) return { right: pos.right, bottom: pos.bottom };
  const side = nearestSide(pos.right, vw);
  const edge = edgeOf(settings);
  return { right: side === "left" ? vw - FAB - edge : edge, bottom: pos.bottom, side };
}
