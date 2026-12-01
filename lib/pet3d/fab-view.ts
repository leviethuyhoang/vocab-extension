// Lớp vẽ 3D cho thú cưng trên nút nổi (PetView, xem lib/content/fab.ts). Cùng khung 48×56 và cùng điểm nắm với
// SVG 2D (lib/pet3d/frame.ts), nên đổi 2D ⇄ 3D không làm con vật nhảy chỗ. Không giữ trạng thái: PetController
// đưa tư thế / nói / góc đung đưa vào; đang kéo, màu lông, cỡ thì đọc từ chính nút:
// - [data-dragging] trên nút → clip "Drag" (treo ở GrabPoint), thả ra → tư thế đang có,
// - biến --pet-fur / --pet-ear / --pet-line (petColorVars) → vật liệu "Fur" / "FurAccent" / viền,
// - --pet-scale → độ phân giải canvas (canvas phóng bằng CSS scale như SVG).
// Có file public/pets/<con>.glb thì dùng mô hình thật, chưa có thì dùng mô hình dựng bằng code.
import type { PetKind, PetPose, PetView } from "@/lib/content/fab";
import { createPet3D, type Pet3D, type Pet3DAccessories, type Pet3DColors } from "./pet3d";
import { createPet3DGlb } from "./pet3d-glb";

/** Màu CSS bất kỳ (var(), color-mix()…) → #rrggbb, nhờ trình duyệt tính giúp. */
function cssHex(probe: HTMLElement, value: string) {
  probe.style.color = value;
  const m = getComputedStyle(probe).color.match(/[\d.]+/g);
  if (!m || m.length < 3) return "#2f2f37";
  // "rgb(r, g, b)" (0–255) hoặc "color(srgb r g b)" (0–1)
  const unit = getComputedStyle(probe).color.startsWith("color(") ? 255 : 1;
  return "#" + m.slice(0, 3).map((v) => Math.round(Math.min(255, Number(v) * unit)).toString(16).padStart(2, "0")).join("");
}

export async function createFabView(button: HTMLElement, kind: PetKind): Promise<PetView> {
  const canvas = document.createElement("canvas");
  canvas.className = "vs-pet vs-pet-3d";
  canvas.setAttribute("aria-hidden", "true");
  const probe = document.createElement("span");
  probe.hidden = true;
  // Hiệu ứng 2D vẽ chồng lên canvas (cùng khung 48×56): "zzz" bay lên khi ngủ, dấu "!" nảy khi nhắc ôn tập (CSS .vs-pet-fx trong assets/fab.css)
  const fx = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  fx.setAttribute("class", "vs-pet-fx");
  fx.setAttribute("viewBox", "0 0 48 56");
  fx.setAttribute("aria-hidden", "true");
  fx.innerHTML = `<text class="vs-pet-z" x="32" y="17">z</text><text class="vs-pet-z" x="36" y="12">z</text><text class="vs-pet-z" x="40" y="7">z</text><g class="vs-pet-alert"><circle cx="9" cy="11" r="5.2"/><text x="9" y="14.2">!</text></g>`;
  fx.dataset.pose = "sit";
  button.prepend(canvas, fx, probe);

  const readColors = (): Pet3DColors => ({
    fur: cssHex(probe, "var(--pet-fur, #2f2f37)"),
    ear: cssHex(probe, "var(--pet-ear, #575760)"),
    line: cssHex(probe, "var(--pet-line, #111114)"),
  });
  let colors = readColors();
  let pet: Pet3D;
  try {
    pet = await createPet3DGlb(canvas, kind, colors, { mode: "fab" }).catch((e) => {
      // Chưa có / hỏng file GLB: dùng mô hình dựng bằng code (lỗi WebGL thì ném tiếp để quay về 2D)
      if (String(e?.message ?? e).includes("WebGL")) throw e;
      return createPet3D(canvas, kind, colors, { mode: "fab" });
    });
  } catch (e) {
    canvas.remove();
    fx.remove();
    probe.remove();
    throw e;
  }

  // Trang sức: đọc biến CSS trên nút (petAccessoryVars trong lib/content/fab.ts)
  const readAccessories = (): Pet3DAccessories => {
    const cs = getComputedStyle(button);
    const v = (name: string) => cs.getPropertyValue(name).trim();
    const hat = (["party", "beanie", "crown"] as const).find((h) => v(`--pet-hat-${h}`) === "1") ?? "none";
    return {
      collar: v("--pet-collar-show") !== "0",
      collarColor: cssHex(probe, "var(--pet-collar, #e5484d)"),
      hat,
      hatColor: cssHex(probe, "var(--pet-hat, #ec4899)"),
    };
  };
  let acc = readAccessories();
  pet.setAccessories?.(acc);
  const scale = () => Number.parseFloat(getComputedStyle(button).getPropertyValue("--pet-scale")) || 1;
  const ro = new ResizeObserver(() => pet.resize(scale()));
  ro.observe(canvas);
  ro.observe(button); // cỡ thú cưng đổi → nút đổi cỡ

  let pose: PetPose = "sit";
  let dragging = button.hasAttribute("data-dragging");
  const apply = () => pet.play(dragging ? "drag" : pose);
  const mo = new MutationObserver(() => {
    const d = button.hasAttribute("data-dragging");
    if (d !== dragging) (dragging = d), apply();
    const c = readColors();
    if (c.fur !== colors.fur || c.ear !== colors.ear || c.line !== colors.line) pet.setColors((colors = c));
    const a = readAccessories();
    if (JSON.stringify(a) !== JSON.stringify(acc)) pet.setAccessories?.((acc = a));
  });
  mo.observe(button, { attributes: true, attributeFilter: ["data-dragging", "style"] });

  return {
    kind: "3d",
    pose(p) {
      pose = p;
      fx.dataset.pose = p;
      if (!dragging) apply();
    },
    talk(ms) {
      pet.talk(ms);
    },
    tilt(deg) {
      pet.setTilt(deg);
    },
    land() {
      pet.land?.();
    },
    jump() {
      pet.jump?.();
    },
    destroy() {
      ro.disconnect();
      mo.disconnect();
      pet.dispose();
      canvas.remove();
      fx.remove();
      probe.remove();
    },
  };
}
