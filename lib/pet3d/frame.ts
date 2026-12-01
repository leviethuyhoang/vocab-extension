// Đặt máy quay cho pet 3D, dùng chung cho mô hình GLB và mô hình dựng bằng code.
// - "lab": khung rộng trong Pet Lab (thấy trọn con vật cả khi giơ tay / nhảy / bị nắm kéo lên).
// - "fab": canvas trên nút nổi, cùng khung 48×56 với SVG 2D (lib/content/fab.ts) để đổi 2D ⇄ 3D không lệch:
//   mặt đất ở y = 52,6 (bóng dưới chân của SVG), điểm nắm khi kéo ở y = 10 (đỉnh đầu, xem grabByHead).
import type { PerspectiveCamera } from "three";

export type Pet3DMode = "lab" | "fab";
export const FAB_BOX = { w: 48, h: 56, ground: 52.6, grab: 10, top: 12 } as const;
/**
 * Lề vẽ thêm quanh khung 48×56 (px, mỗi phía) trên nút nổi: canvas to hơn khung để lúc bị kéo đung đưa (tới ±50°
 * quanh đỉnh đầu) thân / chân / đuôi không bị cắt ở mép canvas. CSS .vs-pet-3d dùng cùng số này (--pet3d-pad).
 */
export const FAB_PAD = 24;

/** Đặt máy quay theo chiều cao mô hình `height` (chân ở y = 0). Trả về độ cao thế giới của điểm nắm khi bị kéo. */
export function frameCamera(camera: PerspectiveCamera, height: number, mode: Pet3DMode) {
  if (mode === "fab") {
    camera.fov = 20;
    // Chiều cao khung nhìn ở mặt phẳng z = 0: mô hình (cả tai) chiếm từ y = top tới y = ground của khung 56
    const view = (height * FAB_BOX.h) / (FAB_BOX.ground - FAB_BOX.top);
    const centerY = view * (FAB_BOX.ground / FAB_BOX.h - 0.5);
    camera.position.set(0, centerY, view / 2 / Math.tan((camera.fov / 2) * (Math.PI / 180)));
    camera.lookAt(0, centerY, 0);
    camera.near = height / 50;
    camera.far = height * 50;
    // Khung 48×56 vẫn là khung chuẩn; vẽ rộng thêm FAB_PAD mỗi phía (canvas to hơn tương ứng, xem fabAspect)
    camera.aspect = FAB_BOX.w / FAB_BOX.h;
    camera.setViewOffset(FAB_BOX.w, FAB_BOX.h, -FAB_PAD, -FAB_PAD, FAB_BOX.w + 2 * FAB_PAD, FAB_BOX.h + 2 * FAB_PAD);
    camera.updateProjectionMatrix();
    return centerY + (0.5 - FAB_BOX.grab / FAB_BOX.h) * view;
  }
  camera.fov = 30;
  const view = height * 1.7;
  camera.position.set(0, height * 0.75, view / 2 / Math.tan((15 * Math.PI) / 180));
  camera.lookAt(0, height * 0.6, 0);
  camera.near = height / 50;
  camera.far = height * 50;
  camera.updateProjectionMatrix();
  return height * 1.15;
}
