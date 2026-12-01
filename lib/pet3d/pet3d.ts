// BẢN THỬ pet 3D bằng Three.js (chỉ dùng trong Pet Lab, nạp lười bằng import() khi bấm bật).
// Mô hình dựng bằng code từ khối cơ bản (cầu, nón, trụ, ống) với tô kiểu hoạt hình (toon) + viền đen (inverted hull),
// không cần file mô hình ngoài. Hoạt hình tính theo từng khung hình: mỗi tư thế (ngồi, đứng, vẫy tay, ngủ, báo, nói)
// là một bộ "đích" cho các khớp, các khớp tiến dần tới đích (mượt như lò xo); thêm thở, chớp mắt, vẫy đuôi và
// đầu xoay nhìn theo con trỏ chuột. Vòng vẽ giới hạn 30 khung hình / giây và dừng khi tab ẩn.
// Mục đích: đo dung lượng, FPS, thời gian mỗi khung hình trước khi quyết định làm pet 3D thật (mô hình GLB).
import { frameCamera, type Pet3DMode } from "./frame";
import {
  BackSide,
  Box3,
  CapsuleGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  NearestFilter,
  PerspectiveCamera,
  RedFormat,
  Scene,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";

export type Pet3DKind = "cat" | "dog" | "dragon" | "buffalo" | "horse";
/** drag / hop chỉ có ở bản GLB (bản dựng bằng code coi như đứng / báo). */
export type Pet3DPose = "sit" | "stand" | "wave" | "sleep" | "alert" | "drag" | "hop";
export interface Pet3DColors {
  fur: string;
  line: string;
  ear: string;
}
export interface Pet3DAccessories {
  collar: boolean;
  collarColor: string;
  hat: "none" | "party" | "beanie" | "crown";
  hatColor: string;
}
export interface Pet3DStats {
  fps: number;
  frameMs: number;
  triangles: number;
  calls: number;
}
export interface Pet3D {
  play(pose: Pet3DPose, ms?: number): void;
  talk(ms: number): void;
  setLook(on: boolean): void;
  /** Đổi màu lông ngay, không dựng lại cảnh. */
  setColors(colors: Pet3DColors): void;
  /** Góc đung đưa (độ, dương = chiều kim đồng hồ) quanh điểm nắm ở đỉnh đầu (nút nổi gọi khi bị kéo). */
  setTilt(deg: number): void;
  /** Tiếp đất sau khi bị thả: nhún xuống, bật lên, đứng yên (mô hình GLB chưa có thì bỏ qua). */
  land?(): void;
  /** Trang sức: vòng cổ (bật / tắt, màu), mũ (kiểu, màu). */
  setAccessories?(a: Pet3DAccessories): void;
  /** Nhảy lên khi được bấm: lấy đà, bật lên, rơi xuống, nhún (mô hình GLB chưa có thì bỏ qua). */
  jump?(): void;
  /** Đọc lại cỡ canvas; `scale` = cỡ thú cưng (CSS scale phóng canvas, nên tăng độ phân giải theo). */
  resize(scale?: number): void;
  stats(): Pet3DStats;
  dispose(): void;
}

const FPS = 30;
/** Địa chỉ file của module này sau khi build (Pet Lab đọc lại để biết dung lượng tải). Lấy từ stack trace lúc module
 *  chạy: trình đóng gói đổi import.meta.url thành địa chỉ trang. */
export const MODULE_URL = new Error().stack?.match(/(chrome-extension|https?):\/\/[^\s)]+?\.js/)?.[0] ?? "";

export function createPet3D(canvas: HTMLCanvasElement, kind: Pet3DKind, colors: Pet3DColors, opts: { mode?: Pet3DMode } = {}): Pet3D {
  const mode = opts.mode ?? "lab";
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, canvas.clientWidth / canvas.clientHeight || 48 / 56, 0.1, 50);
  scene.add(new HemisphereLight(0xffffff, 0x8a8aa0, 1.6));
  const sun = new DirectionalLight(0xffffff, 1.6);
  sun.position.set(3, 6, 5);
  scene.add(sun);

  // ---------- Vật liệu ----------
  const ramp = new DataTexture(new Uint8Array([90, 170, 255]), 3, 1, RedFormat); // 3 nấc sáng: kiểu hoạt hình
  ramp.minFilter = ramp.magFilter = NearestFilter;
  ramp.needsUpdate = true;
  const disposables: (BufferGeometry | Material | DataTexture)[] = [ramp];
  const toon = (color: string | number | Color) => {
    const m = new MeshToonMaterial({ color: new Color(color), gradientMap: ramp });
    disposables.push(m);
    return m;
  };
  const flat = (color: string | number, opacity = 1) => {
    const m = new MeshBasicMaterial({ color: new Color(color), transparent: opacity < 1, opacity });
    disposables.push(m);
    return m;
  };
  const outlineMat = new MeshBasicMaterial({ color: new Color(colors.line), side: BackSide });
  disposables.push(outlineMat);
  const furMat = toon(colors.fur);
  const earMat = toon(colors.ear);
  const whiteMat = toon(0xffffff);
  const pinkMat = toon(0xffb3c7);
  const inkMat = flat(0x24242c);
  const hornMat = toon(0xf5e4b3);

  /** Khối + viền đen (bản sao phóng to, chỉ vẽ mặt sau). */
  const part = (geo: BufferGeometry, mat: Material, outline = true) => {
    disposables.push(geo);
    const mesh = new Mesh(geo, mat);
    if (outline) {
      const o = new Mesh(geo, outlineMat);
      o.scale.setScalar(1.07);
      mesh.add(o);
    }
    return mesh;
  };
  const at = <T extends Object3D>(o: T, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
    o.position.set(x, y, z);
    o.scale.set(sx, sy, sz);
    return o;
  };
  const sphere = (r: number, seg = 24) => new SphereGeometry(r, seg, Math.round(seg * 0.75));
  /**
   * Ống thon dần theo đường cong (sừng, xương cánh): bán kính r0 ở gốc → r1 ở ngọn. Viền vẽ bằng một ống thứ hai dày
   * hơn `line` (thay cho cách phóng to cả khối của part(), vốn lệch xa với vật dài không nằm giữa gốc toạ độ).
   */
  const taper = (pts: Vector3[], r0: number, r1: number, mat: Material, line = 0.035) => {
    const curve = new CatmullRomCurve3(pts);
    const seg = 20;
    const radial = 12;
    const make = (a: number, b: number) => {
      const geo = new TubeGeometry(curve, seg, 1, radial, false);
      const pos = geo.attributes.position!;
      const c = new Vector3();
      const v = new Vector3();
      for (let i = 0; i <= seg; i++) {
        curve.getPointAt(i / seg, c);
        const r = a + (b - a) * (i / seg);
        for (let j = 0; j <= radial; j++) {
          const k = i * (radial + 1) + j;
          v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
          pos.setXYZ(k, v.x, v.y, v.z);
        }
      }
      geo.computeVertexNormals();
      disposables.push(geo);
      return geo;
    };
    const g = new Group();
    g.add(new Mesh(make(r0, r1), mat));
    g.add(new Mesh(make(r0 + line, r1 + line * 0.6), outlineMat));
    // Bịt gốc (tròn) để không lộ lỗ ống
    g.add(at(new Mesh(sphere(r0, 12), mat), pts[0]!.x, pts[0]!.y, pts[0]!.z));
    return g;
  };

  // ---------- Mô hình ----------
  const pivot = new Group(); // điểm nắm (đỉnh đầu): xoay khi đung đưa, nhấc lên khi bị kéo
  const root = new Group();
  const upper = new Group(); // nhấc lên khi đứng
  const breath = new Group();
  root.add(upper);
  upper.add(breath);
  pivot.add(root);
  scene.add(pivot);

  // Bóng dưới chân: nằm yên trên mặt đất (ngoài pivot, không đung đưa theo con vật); mỗi khung hình dời tới ngay
  // dưới chân, dãn ra khi thân nghiêng, nhỏ lại / mờ đi khi bị nhấc khỏi mặt đất (xem placeShadow).
  const SHADOW_OPACITY = 0.18;
  const shadowMat = flat(0x000000, SHADOW_OPACITY);
  const shadow = new Mesh(new CircleGeometry(1.15, 32), shadowMat);
  disposables.push(shadow.geometry);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.01;
  scene.add(shadow);

  // Thân + bụng
  breath.add(at(part(sphere(0.7), furMat), 0, 0.74, 0, 1, 1.06, 0.92)); // thân nhỏ hơn đầu
  breath.add(at(part(sphere(0.46), whiteMat, false), 0, 0.67, 0.46, 1, 1.08, 0.5));
  // ---------- Vòng cổ: vòng tròn ôm cổ (chỗ thân nối đầu), hơi chúc ra trước; mèo: chuông, chó: thẻ tên, rồng: vòng vàng ----------
  // Trang sức (vòng cổ, mũ) bật / tắt và đổi màu qua setAccessories; mặc định chỉ có vòng cổ.
  const collarMat = toon(kind === "cat" ? 0xe5484d : kind === "dog" ? 0x3b82f6 : kind === "dragon" ? 0xe8b931 : kind === "buffalo" ? 0x22c55e : 0xd97706);
  const collarAll = new Group();
  breath.add(collarAll);
  const collar = new Group();
  collar.position.set(0, 1.22, 0.02);
  collar.rotation.x = Math.PI / 2 + 0.22;
  const ring = part(new TorusGeometry(0.54, 0.065, 10, 40), collarMat);
  ring.scale.set(1, 0.94, 1);
  collar.add(ring);
  collarAll.add(collar);
  const goldMat = toon(0xf2c94c);
  const charmAt = onCollar();
  if (kind === "cat") {
    // Chuông nhỏ: quả cầu vàng + khe đen
    const bell = at(part(sphere(0.12, 16), goldMat), charmAt.x, charmAt.y - 0.1, charmAt.z + 0.1);
    bell.add(at(part(sphere(0.035, 8), inkMat, false), 0, -0.05, 0.1, 1.6, 0.5, 0.5));
    collarAll.add(bell);
  } else if (kind === "dog") {
    // Thẻ tên tròn
    const tag = part(new CylinderGeometry(0.12, 0.12, 0.035, 20), goldMat);
    tag.rotation.x = Math.PI / 2 - 0.25;
    tag.position.set(charmAt.x, charmAt.y - 0.13, charmAt.z + 0.1);
    collarAll.add(tag);
  } else if (kind === "dragon") {
    // Viên đá tròn đỏ trên vòng vàng
    collarAll.add(at(part(sphere(0.09, 12), toon(0xd64545)), charmAt.x, charmAt.y - 0.02, charmAt.z + 0.06, 1, 1, 0.6));
  } else if (kind === "buffalo") {
    // Mõ trâu vàng hình thang + quả lắc nhỏ dưới đáy
    const bell = at(part(new CylinderGeometry(0.08, 0.13, 0.18, 12), goldMat), charmAt.x, charmAt.y - 0.12, charmAt.z + 0.1, 1.1, 1, 0.65);
    bell.add(at(part(sphere(0.035, 8), inkMat, false), 0, -0.1, 0));
    collarAll.add(bell);
  } else {
    // Móng ngựa vàng hình chữ U
    const shoe = part(new TorusGeometry(0.1, 0.028, 8, 20, Math.PI * 1.3), goldMat);
    shoe.position.set(charmAt.x, charmAt.y - 0.11, charmAt.z + 0.1);
    shoe.rotation.set(0.2, 0, Math.PI * 0.85);
    collarAll.add(shoe);
  }
  /** Điểm chính giữa phía trước của vòng cổ (toạ độ trong breath). */
  function onCollar() {
    collar.updateMatrix();
    return new Vector3(0, 0.54, 0).applyMatrix4(collar.matrix); // trục y của vòng xoay thành hướng ra trước
  }

  // ---------- Chi tiết bụng (bám theo mặt cong của mảng trắng: elip tâm (0; 0,67; 0,46), bán trục 0,46 × 0,5 × 0,23) ----------
  const BELLY = { x: 0.46, y: 0.5, z: 0.23, cy: 0.67, cz: 0.46 };
  /** Điểm trên mặt trước mảng bụng: a, b ∈ [-1, 1] theo chiều ngang / dọc; `lift` = nhô ra ngoài thêm. */
  const onBelly = (a: number, b: number, lift = 0.012) => {
    const k = Math.sqrt(Math.max(0, 1 - a * a - b * b));
    return new Vector3(BELLY.x * a, BELLY.cy + BELLY.y * b, BELLY.cz + (BELLY.z + lift) * k + lift);
  };
  // Màu vân bụng: pha màu lông với trắng (như sọc bụng bản 2D), đổi theo setColors
  const stripeMat = toon(new Color(colors.fur).lerp(new Color(0xffffff), 0.62));
  if (kind === "dragon") {
    // Rồng: các tấm vảy ngang trên bụng, cong theo thân, hẹp dần xuống dưới
    for (const [b, w] of [[0.52, 0.62], [0.2, 0.78], [-0.14, 0.78], [-0.46, 0.62]] as const) {
      const pts = Array.from({ length: 9 }, (_, i) => onBelly(-w + (2 * w * i) / 8, b - 0.06 * Math.cos(((i - 4) / 4) * (Math.PI / 2))));
      const geo = new TubeGeometry(new CatmullRomCurve3(pts), 24, 0.028, 6);
      disposables.push(geo);
      breath.add(new Mesh(geo, stripeMat));
    }
  } else if (kind === "buffalo") {
    // Trâu: 2 dải yếm chữ V đặc trưng ở ngực (trâu nước) + 2 đốm khoang bất đối xứng + rốn nhỏ
    for (const [topB, dip, w] of [[0.58, 0.24, 0.64], [0.3, 0.2, 0.54]] as const) {
      const pts = Array.from({ length: 9 }, (_, i) => {
        const u = (i - 4) / 4; // -1 .. 1
        return onBelly(w * u, topB - dip * (1 - Math.abs(u) * 0.85));
      });
      const geo = new TubeGeometry(new CatmullRomCurve3(pts), 24, 0.026, 6);
      disposables.push(geo);
      breath.add(new Mesh(geo, stripeMat));
    }
    for (const [a, b, r, sx, sy, ry] of [
      [-0.46, -0.18, 0.11, 1.35, 1, -0.52],
      [0.44, -0.38, 0.085, 1.1, 0.85, 0.48],
    ] as const) {
      const spot = at(part(sphere(r, 16), earMat, false), 0, 0, 0, sx, sy, 0.35);
      spot.position.copy(onBelly(a, b, 0));
      spot.rotation.y = ry;
      breath.add(spot);
    }
    const navel = at(part(sphere(0.035, 10), stripeMat, false), 0, 0, 0, 1, 0.7, 0.5);
    navel.position.copy(onBelly(0, -0.32, 0.004));
    breath.add(navel);
  } else if (kind === "horse") {
    // Ngựa: 2 đốm khoang nhẹ trên bụng trắng + rốn nhỏ
    for (const [a, b, r, sx, sy, ry] of [
      [0.42, 0.2, 0.105, 1.25, 0.95, 0.5],
      [-0.4, -0.22, 0.095, 1.2, 0.9, -0.46],
    ] as const) {
      const spot = at(part(sphere(r, 16), earMat, false), 0, 0, 0, sx, sy, 0.35);
      spot.position.copy(onBelly(a, b, 0));
      spot.rotation.y = ry;
      breath.add(spot);
    }
    const navel = at(part(sphere(0.035, 10), stripeMat, false), 0, 0, 0, 1, 0.7, 0.5);
    navel.position.copy(onBelly(0, -0.35, 0.004));
    breath.add(navel);
  } else {
    // Mèo / chó: chỏm lông xù ở ngực (ba búp trắng nhô lên mép trên mảng bụng)
    // (chó đeo thẻ tên giữa ngực nên chỉ có hai búp hai bên)
    for (const [a, r] of (kind === "dog" ? [[-0.34, 0.12], [0.34, 0.12]] : [[-0.3, 0.12], [0, 0.14], [0.3, 0.12]]) as [number, number][]) {
      const tuft = at(part(new ConeGeometry(r, 0.22, 12), whiteMat, false), 0, 0, 0);
      tuft.position.copy(onBelly(a, 0.74, 0)).add(new Vector3(0, 0.04, 0));
      tuft.rotation.set(0.35, 0, -a * 0.6);
      breath.add(tuft);
    }
    // Rốn nhỏ
    const navel = at(part(sphere(0.035, 10), stripeMat, false), 0, 0, 0, 1, 0.7, 0.5);
    navel.position.copy(onBelly(0, -0.35, 0.004));
    breath.add(navel);
    if (kind === "dog") {
      // Chó: đốm màu tai trên bụng
      const spot = at(part(sphere(0.1, 16), earMat, false), 0, 0, 0, 1.25, 0.95, 0.35);
      spot.position.copy(onBelly(0.42, 0.18, 0));
      spot.rotation.y = 0.5;
      breath.add(spot);
    }
  }

  // Chân (chỉ hiện khi đứng)
  const legs = new Group();
  for (const x of [-0.35, 0.35]) legs.add(at(part(new CapsuleGeometry(0.2, 0.35, 6, 12), furMat), x, 0.32, 0.05));
  root.add(legs);

  // Bàn chân khi ngồi: hai khối tròn dẹt chìa ra trước bụng, đầu ngón trắng; đứng lên (hiện chân) thì thu lại
  const sitFeet = new Group();
  for (const s of [-1, 1]) {
    const f = at(part(sphere(0.23), furMat), s * 0.33, 0.14, 0.51, 1, 0.7, 1.35);
    f.rotation.y = s * 0.25;
    f.add(at(part(sphere(0.15, 16), whiteMat, false), 0, -0.02, 0.13, 1.1, 0.9, 0.8));
    sitFeet.add(f);
  }
  root.add(sitFeet);

  // Tay: khớp ở vai (nhô ra trước ngực), khối thả xuống chếch ra trước để không lút vào thân tròn
  const arm = (x: number) => {
    const pivot = new Group();
    pivot.position.set(x, 1.15, 0.44);
    const fwd = new Group();
    fwd.rotation.x = -0.38;
    fwd.rotation.z = Math.sign(x) * 0.3; // bàn tay dang ra hai bên
    const a = at(part(new CapsuleGeometry(0.17, 0.34, 6, 12), furMat), 0, -0.34, 0);
    a.add(at(part(sphere(0.16), whiteMat, false), 0, -0.28, 0.02));
    fwd.add(a);
    pivot.add(fwd);
    breath.add(pivot);
    return pivot;
  };
  const armL = arm(-0.52);
  const armR = arm(0.52);

  // Đuôi: ống cong, khớp ở lưng
  const tail = new Group();
  tail.position.set(0.2, 0.37, -0.55);
  const tailCurve =
    kind === "dog"
      ? new CatmullRomCurve3([new Vector3(0, 0, 0), new Vector3(0.25, 0.25, -0.35), new Vector3(0.3, 0.75, -0.45)])
      : new CatmullRomCurve3([new Vector3(0, 0, 0), new Vector3(0.6, 0.05, -0.4), new Vector3(0.95, 0.55, -0.35), new Vector3(0.8, 1.05, -0.2)]);
  tail.add(part(new TubeGeometry(tailCurve, 24, kind === "dragon" ? 0.14 : kind === "buffalo" ? 0.055 : kind === "horse" ? 0.13 : 0.11, 10), kind === "horse" ? earMat : furMat));
  if (kind === "dragon") {
    const tip = part(new ConeGeometry(0.2, 0.35, 4), hornMat);
    tip.position.copy(tailCurve.getPoint(1));
    tip.rotation.z = -0.3;
    tail.add(tip);
  } else if (kind === "buffalo") {
    // Chùm lông giọt nước ở chóp đuôi trâu
    const tuft = part(sphere(0.14, 12), earMat);
    tuft.scale.set(0.85, 1.35, 0.85);
    tuft.position.copy(tailCurve.getPoint(1)).add(new Vector3(0.02, 0.07, 0));
    tuft.rotation.z = 0.25;
    tail.add(tuft);
  } else if (kind === "horse") {
    // Chùm đuôi ngựa dày bồng bềnh cùng màu bờm
    const end = tailCurve.getPoint(1);
    const mid = tailCurve.getPoint(0.68);
    const plume1 = part(sphere(0.2, 14), earMat);
    plume1.scale.set(0.95, 1.55, 0.95);
    plume1.position.copy(end).add(new Vector3(0.04, 0.06, -0.02));
    plume1.rotation.z = 0.28;
    const plume2 = part(sphere(0.17, 14), earMat);
    plume2.scale.set(0.9, 1.4, 0.9);
    plume2.position.copy(mid).add(new Vector3(0.12, 0.08, -0.06));
    plume2.rotation.z = -0.25;
    tail.add(plume1, plume2);
  }
  breath.add(tail);

  // Cánh rồng kiểu cánh dơi: xương cánh (vai → khuỷu → cổ tay, móng nhỏ ở cổ tay) và 3 ngón xoè ra, màng cánh căng
  // giữa các ngón với mép sau lượn sóng. Toạ độ trong mặt phẳng cánh: x hướng ra ngoài, y hướng lên, gốc ở vai.
  const wings: Group[] = [];
  if (kind === "dragon") {
    const membraneMat = earMat; // dùng chung vật liệu "tai" để đổi màu (setColors) ăn theo
    membraneMat.side = DoubleSide;
    const SHOULDER = [0, 0.05] as const;
    const ELBOW = [0.42, 0.52] as const;
    const WRIST = [0.8, 0.62] as const;
    // Ngọn ngón cụp xuống (rủ như cánh dơi đang nghỉ)
    const TIPS = [
      [1.36, 0.72],
      [1.36, 0.02],
      [0.92, -0.44],
    ] as const;
    for (const s of [-1, 1]) {
      const w = new Group(); // khớp vai: xoay quanh trục dọc khi vỗ cánh
      w.position.set(s * 0.39, 1.24, -0.46);
      const g = new Group();
      g.rotation.set(0.12, s * 0.38, s * -0.08); // hơi ngả ra sau lưng, rủ xuống
      g.scale.setScalar(1.25);
      w.add(g);
      const P = (x: number, y: number, z = 0) => new Vector3(s * x, y, z);
      // Màng cánh: hình dạng phẳng, ép dày mỏng có bo mép
      const shape = new Shape();
      shape.moveTo(s * SHOULDER[0], SHOULDER[1]);
      shape.lineTo(s * ELBOW[0], ELBOW[1]);
      shape.lineTo(s * WRIST[0], WRIST[1]);
      shape.lineTo(s * TIPS[0][0], TIPS[0][1]);
      shape.quadraticCurveTo(s * 1.02, 0.4, s * TIPS[1][0], TIPS[1][1]); // mép sau lõm vào giữa các ngón
      shape.quadraticCurveTo(s * 0.92, -0.06, s * TIPS[2][0], TIPS[2][1]);
      shape.quadraticCurveTo(s * 0.5, -0.06, s * 0.05, -0.36);
      shape.lineTo(s * SHOULDER[0], SHOULDER[1]);
      const geo = new ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2, curveSegments: 12 });
      geo.translate(0, 0, -0.015);
      disposables.push(geo);
      g.add(new Mesh(geo, membraneMat));
      // Xương: cánh tay dày, ngón mảnh, nằm nổi trên màng
      g.add(taper([P(...SHOULDER, 0.02), P(...ELBOW, 0.04), P(...WRIST, 0.03)], 0.085, 0.06, furMat, 0.03));
      for (const [x, y] of TIPS) g.add(taper([P(...WRIST, 0.03), P((WRIST[0] + x) / 2, (WRIST[1] + y) / 2 + 0.04, 0.03), P(x, y, 0.02)], 0.05, 0.018, furMat, 0.025));
      // Móng ở cổ tay
      const claw = part(new ConeGeometry(0.06, 0.2, 8), hornMat);
      claw.position.copy(P(WRIST[0] + 0.02, WRIST[1] + 0.12, 0.04));
      claw.rotation.z = s * -0.35;
      g.add(claw);
      breath.add(w);
      wings.push(w);
    }
  }

  // Đầu
  const head = new Group();
  head.position.set(0, 1.96, 0.05);
  breath.add(head);
  head.add(at(part(sphere(0.85, 32), furMat), 0, 0, 0, 1.1, 0.95, 0.95));
  // ---------- Mũ (trên đỉnh đầu, giữa hai tai / sừng; mỗi kiểu một nhóm, setAccessories chọn nhóm hiện) ----------
  const hatMat = toon(0xec4899);
  const hatBandMat = toon(0xb83280);
  const pomMat = toon(0xffffff);
  const hats: Record<string, Group> = {};
  {
    // Mũ sinh nhật: nón nhọn hơi nghiêng, chấm trắng, quả bông trên chóp
    const g = new Group();
    g.position.set(0.05, 0.86, 0.05);
    g.rotation.z = -0.14;
    g.add(at(part(new ConeGeometry(0.3, 0.78, 24), hatMat), 0, 0.36, 0));
    for (const [y, a] of [[0.14, 0.4], [0.32, 2.2], [0.5, 4.1], [0.24, 5.4]] as const) {
      const r = 0.3 * (1 - y / 0.78) + 0.012;
      g.add(at(new Mesh(sphere(0.04, 8), pomMat), Math.sin(a) * r, y - 0.03, Math.cos(a) * r));
    }
    g.add(at(part(sphere(0.1, 12), pomMat), 0, 0.78, 0));
    hats.party = g;
  }
  {
    // Mũ len: nửa quả cầu ôm đầu, viền gấp dày, quả bông to
    const g = new Group();
    g.position.set(0, 0.52, 0);
    const dome = part(new SphereGeometry(0.66, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), hatMat);
    dome.scale.set(1.08, 0.78, 1);
    g.add(dome);
    const brim = at(part(new TorusGeometry(0.66, 0.08, 10, 40), hatBandMat), 0, 0.02, 0, 1.08, 1, 1);
    brim.rotation.x = Math.PI / 2;
    g.add(brim);
    g.add(at(part(sphere(0.15, 14), pomMat), 0, 0.55, 0));
    hats.beanie = g;
  }
  {
    // Vương miện: vòng trụ hở + 5 mũi nhọn, đá đỏ phía trước
    const g = new Group();
    g.position.set(0, 0.8, 0.02);
    g.rotation.x = -0.12;
    const band = part(new CylinderGeometry(0.36, 0.38, 0.2, 28, 1, true), hatMat);
    hatMat.side = DoubleSide;
    g.add(band);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      g.add(at(part(new ConeGeometry(0.08, 0.24, 8), hatMat), Math.sin(a) * 0.36, 0.2, Math.cos(a) * 0.36));
    }
    g.add(at(part(sphere(0.06, 10), toon(0xd64545)), 0, 0.01, 0.38, 1, 1, 0.6));
    hats.crown = g;
  }
  // (gắn vào đầu sau khi đo chiều cao mô hình modelH, để mũ không làm khung hình co lại)
  head.add(at(part(sphere(0.38), whiteMat, false), 0, -0.24, 0.66, kind === "buffalo" ? 1.45 : kind === "horse" ? 1.28 : 1.25, kind === "horse" ? 0.88 : 0.85, kind === "horse" ? 0.74 : 0.6));
  if (kind === "buffalo") {
    // Trâu: 2 lỗ mũi bầu dục nghiêng + khoen mũi vàng treo dưới giữa mũi
    for (const s of [-1, 1]) {
      const nostril = at(part(sphere(0.065, 12), inkMat, false), s * 0.19, -0.14, 0.88, 1.2, 0.8, 0.6);
      nostril.rotation.z = s * -0.35;
      head.add(nostril);
    }
    const noseRing = part(new TorusGeometry(0.1, 0.024, 8, 24), goldMat);
    noseRing.position.set(0, -0.25, 0.91);
    noseRing.rotation.x = 0.25;
    head.add(noseRing);
  } else if (kind === "horse") {
    // Ngựa: 2 lỗ mũi nhỏ nghiêng + vệt trắng dọc sống mũi (blaze)
    for (const s of [-1, 1]) {
      const nostril = at(part(sphere(0.055, 12), inkMat, false), s * 0.15, -0.14, 0.93, 1.15, 0.78, 0.55);
      nostril.rotation.z = s * -0.3;
      head.add(nostril);
    }
    const blaze = at(part(sphere(0.16, 14), whiteMat, false), 0, 0.24, 0.77, 0.65, 1.9, 0.3);
    blaze.rotation.x = -0.26;
    head.add(blaze);
  } else {
    head.add(at(part(sphere(0.08, 12), kind === "dog" || kind === "dragon" ? inkMat : pinkMat, false), 0, -0.1, 0.9, 1.2, 0.85, 1));
  }
  for (const s of [-1, 1]) head.add(at(part(sphere(0.13, 12), pinkMat, false), s * 0.55, -0.22, 0.6, 1.2, 0.7, 0.4));
  // Miệng: nét mực trên mõm, bám theo mặt cong của mõm (elip tâm (0, -0.24, 0.66), bán trục 0.475 / 0.32 / 0.228).
  // Mèo / chó: chữ "w" dưới mũi (như bản 2D); rồng / trâu / ngựa: một đường cười. Khi nói thì há miệng (lưỡi hồng) mấp máy.
  const onMuzzle = (x: number, y: number) => {
    const u = x / (kind === "buffalo" ? 0.55 : 0.475);
    const v = (y + 0.24) / 0.32;
    const rz = kind === "horse" ? 0.28 : 0.228;
    return new Vector3(x, y, 0.66 + rz * Math.sqrt(Math.max(0, 1 - u * u - v * v)) + 0.012);
  };
  const mouthLine = (pts: Vector3[]) => {
    const geo = new TubeGeometry(new CatmullRomCurve3(pts), 20, 0.02, 6);
    disposables.push(geo);
    head.add(new Mesh(geo, inkMat));
  };
  if (kind === "dragon" || kind === "buffalo" || kind === "horse") {
    const baseY = kind === "buffalo" ? -0.3 : -0.24;
    mouthLine(Array.from({ length: 9 }, (_, i) => {
      const x = -0.2 + (0.4 * i) / 8;
      return onMuzzle(x, baseY - 0.06 * Math.cos((x / 0.2) * (Math.PI / 2)));
    }));
  } else {
    mouthLine([onMuzzle(0, -0.15), onMuzzle(0, -0.2)]); // nhân trung (từ mũi xuống)
    for (const side of [-1, 1])
      mouthLine(Array.from({ length: 7 }, (_, i) => {
        const x = (side * 0.15 * i) / 6;
        return onMuzzle(x, -0.2 - 0.05 * Math.sin((Math.abs(x) / 0.15) * Math.PI));
      }));
  }
  const mouthOpen = new Group();
  mouthOpen.position.copy(onMuzzle(0, -0.3)).setZ(onMuzzle(0, -0.3).z - 0.03);
  mouthOpen.add(at(part(sphere(0.13, 16), inkMat, false), 0, 0, 0, 1.15, 1, 0.45));
  mouthOpen.add(at(part(sphere(0.085, 12), pinkMat, false), 0, -0.05, 0.04, 1.1, 0.7, 0.4));
  mouthOpen.scale.y = 0.01;
  mouthOpen.visible = false;
  head.add(mouthOpen);
  // Mắt (co dọc khi chớp / nhắm)
  // Mắt: lòng trắng + con ngươi (lông tối vẫn thấy rõ), co dọc khi chớp / nhắm
  const eyes: Mesh[] = [];
  for (const s of [-1, 1]) {
    const e = at(part(sphere(0.19, 16), whiteMat, false), s * 0.32, 0.1, 0.72, 1, 1.15, 0.55);
    const pupil = at(part(sphere(0.13, 16), inkMat, false), 0, -0.02, 0.12, 1, 1, 0.8);
    pupil.add(at(part(sphere(0.045, 8), flat(0xffffff), false), 0.04, 0.05, 0.12));
    e.add(pupil);
    head.add(e);
    eyes.push(e);
  }
  // Tai / sừng
  const ears: Group[] = [];
  for (const s of [-1, 1]) {
    const g = new Group();
    if (kind === "cat") {
      g.position.set(s * 0.52, 0.78, 0);
      g.rotation.z = s * -0.38;
      g.add(part(new ConeGeometry(0.36, 0.75, 16), furMat));
      g.add(at(part(new ConeGeometry(0.22, 0.45, 12), pinkMat, false), 0, -0.06, 0.16, 1, 1, 0.4));
    } else if (kind === "dog") {
      g.position.set(s * 0.88, 0.05, 0);
      g.rotation.z = s * 0.3;
      g.add(at(part(sphere(0.3), earMat), 0, -0.25, 0, 0.75, 1.5, 0.45));
    } else if (kind === "dragon") {
      // Sừng rồng: nhỏ gọn, cong nhẹ ra sau và hơi chĩa ra ngoài
      g.position.set(s * 0.38, 0.68, -0.06);
      g.rotation.z = s * -0.12;
      g.add(taper([new Vector3(0, 0, 0), new Vector3(s * 0.05, 0.24, -0.04), new Vector3(s * 0.17, 0.44, -0.11), new Vector3(s * 0.3, 0.54, -0.2)], 0.15, 0.025, hornMat));
    } else if (kind === "buffalo") {
      // Sừng trâu: mọc rộng sang hai bên rồi uốn cong lên và hơi chụm vào (hình trăng khuyết)
      g.position.set(s * 0.48, 0.56, -0.02);
      g.add(taper([new Vector3(0, 0, 0), new Vector3(s * 0.46, 0.06, 0.04), new Vector3(s * 0.76, 0.34, 0.1), new Vector3(s * 0.58, 0.72, 0.16)], 0.2, 0.035, hornMat));
    } else {
      // Tai ngựa: thon, nhọn dựng đứng hơn tai mèo, lòng tai hồng
      g.position.set(s * 0.44, 0.82, 0.02);
      g.rotation.z = s * -0.2;
      g.add(at(part(new ConeGeometry(0.24, 0.74, 16), furMat), 0, 0, 0, 0.9, 1, 0.65));
      g.add(at(part(new ConeGeometry(0.13, 0.45, 12), pinkMat, false), 0, -0.05, 0.1, 0.9, 1, 0.4));
    }
    head.add(g);
    ears.push(g);
  }
  const buffaloEars: Group[] = [];
  if (kind === "dragon") {
    head.add(at(part(new ConeGeometry(0.12, 0.3, 8), furMat), 0, 0.78, 0.05));
    // Tai vây hai bên đầu (dưới sừng): nón dẹt chĩa ra ngoài, hơi vểnh lên, lòng tai hồng
    for (const s of [-1, 1]) {
      const fin = new Group();
      fin.position.set(s * 0.78, 0.3, -0.04);
      fin.rotation.set(0, s * -0.25, s * -0.95);
      fin.add(at(part(new ConeGeometry(0.24, 0.62, 16), earMat), 0, 0.28, 0, 1, 1, 0.32));
      fin.add(at(part(new ConeGeometry(0.15, 0.4, 12), pinkMat, false), 0, 0.24, 0.05, 1, 1, 0.25));
      head.add(fin);
    }
  } else if (kind === "buffalo") {
    // Chỏm lông nhỏ trên đỉnh trán giữa hai sừng
    const tuft1 = at(part(new ConeGeometry(0.14, 0.32, 10), furMat), -0.08, 0.82, 0.12);
    tuft1.rotation.z = 0.2;
    const tuft2 = at(part(new ConeGeometry(0.11, 0.26, 10), furMat), 0.1, 0.8, 0.12);
    tuft2.rotation.z = -0.25;
    head.add(tuft1, tuft2);
    // Đôi tai trâu bầu dục nằm ngang dưới gốc sừng, lòng tai hồng
    for (const s of [-1, 1]) {
      const ear = new Group();
      ear.position.set(s * 0.86, 0.16, -0.02);
      ear.rotation.z = s * -0.18;
      ear.add(at(part(sphere(0.26, 16), earMat), s * 0.2, 0, 0, 1.45, 0.72, 0.42));
      ear.add(at(part(sphere(0.16, 12), pinkMat, false), s * 0.2, -0.02, 0.08, 1.3, 0.55, 0.25));
      head.add(ear);
      buffaloEars.push(ear);
    }
  } else if (kind === "horse") {
    // Bờm mái rủ nhẹ trên trán + dải bờm dày chạy dọc đỉnh đầu ra sau gáy (màu earMat)
    for (const [x, y, z, rx, rz, sx, sy, sz] of [
      [0.02, 0.82, 0.36, 0.35, -0.22, 0.95, 1.15, 0.85],
      [-0.14, 0.78, 0.44, 0.5, 0.25, 0.75, 1.05, 0.75],
      [0.2, 0.76, 0.38, 0.42, -0.45, 0.75, 1, 0.75],
    ] as const) {
      const lock = at(part(sphere(0.22, 14), earMat), x, y, z, sx, sy, sz);
      lock.rotation.set(rx, 0, rz);
      head.add(lock);
    }
    for (const [y, z, r] of [
      [0.78, -0.05, 0.26],
      [0.62, -0.44, 0.27],
      [0.32, -0.68, 0.28],
      [-0.04, -0.78, 0.27],
      [-0.38, -0.74, 0.24],
    ] as const) {
      head.add(at(part(sphere(r, 14), earMat), 0, y, z, 0.75, 1.15, 1.1));
    }
  }

  // Máy quay theo chiều cao thật của mô hình (tư thế ngồi, cả tai / sừng); điểm nắm ở đỉnh đầu
  const modelH = new Box3().setFromObject(root).max.y;
  for (const g of Object.values(hats)) {
    g.visible = false;
    head.add(g);
  }
  const grabTargetY = frameCamera(camera, modelH, mode);
  const foot = new Vector3();
  const placeShadow = () => {
    pivot.updateMatrixWorld(true);
    root.localToWorld(foot.set(0, 0, 0)); // gốc root = giữa hai chân
    // Bị nhấc lên (lift: 0 → 1): con vật treo lơ lửng nên mặt đất phải nằm dưới chân một khoảng, kể cả khi chân
    // thả xuống thấp hơn chỗ đứng cũ, để chân không bao giờ chạm / vượt qua bóng.
    const ground = Math.min(0, foot.y) - lift * 0.45;
    // Đang ngồi (chân thu lại): thân tròn chạm đất che mất bóng, hạ bóng xuống thêm chút cho lộ ra dưới mông
    shadow.position.y = ground + 0.01 - 0.14 * (1 - cur.legs) * (1 - lift);
    const h = foot.y - ground; // độ cao chân so với mặt đất
    const lean = Math.sin(pivot.rotation.z) ** 2; // 0 (thẳng) … 1 (nằm ngang)
    const far = 1 / (1 + h * 0.9);
    shadow.position.x = foot.x * 0.85 + pivot.position.x * 0.15; // thân nghiêng: bóng phủ từ chân về phía thân
    shadow.scale.set((1 + lean * 0.7) * (0.55 + 0.45 * far) * (1 + squash * 0.9), 1 - lean * 0.25, 1);
    shadowMat.opacity = SHADOW_OPACITY * (0.45 + 0.55 * far);
  };
  // Tiếp đất: squash > 0 = bẹp xuống (dãn ngang), < 0 = vươn cao; dao động tắt dần trong LAND_S giây.
  // Bắt đầu sau một nhịp ngắn để con vật kịp rơi từ chỗ treo xuống đất (lift giảm về 0).
  const LAND_S = 0.65;
  let landAt = -1;
  let squash = 0;
  const landSquash = (now: number) => {
    if (landAt < 0) return 0;
    const u = (now - landAt) / 1000 / LAND_S;
    if (u < 0) return 0;
    if (u >= 1) return (landAt = -1), 0;
    return Math.sin(u * Math.PI * 2.6) * (1 - u) ** 2 * 0.3;
  };
  // Nhảy khi bấm (JUMP_S giây): lấy đà (bẹp) → bật lên (vươn dài, bay theo đường parabol) → chạm đất (bẹp) → đứng yên.
  // Trả về [độ cao, squash].
  const JUMP_S = 0.72;
  const JUMP_H = 0.32; // × chiều cao con vật
  let jumpAt = -1;
  const jumpState = (now: number): [number, number] => {
    if (jumpAt < 0) return [0, 0];
    const u = (now - jumpAt) / 1000 / JUMP_S;
    if (u >= 1) return (jumpAt = -1), [0, 0];
    if (u < 0.16) return [0, Math.sin((u / 0.16) * Math.PI) * 0.2]; // lấy đà
    if (u < 0.7) {
      const a = (u - 0.16) / 0.54; // 0 → 1 trên không
      return [4 * a * (1 - a) * JUMP_H * modelH, -0.12 * Math.cos(a * Math.PI)]; // lên thì vươn, xuống thì co lại
    }
    const b = (u - 0.7) / 0.3; // chạm đất
    return [0, Math.sin(b * Math.PI * 2) * (1 - b) * 0.22];
  };
  const grabY = modelH; // đỉnh đầu lúc ngồi
  let tilt = 0;
  let lift = 0;

  // ---------- Hoạt hình ----------
  let pose: Pet3DPose = "sit";
  let dragPose = false; // "drag": tay giơ cao như "alert", nhấc lên treo ở đỉnh đầu
  let poseTimer: ReturnType<typeof setTimeout> | undefined;
  let talkUntil = 0;
  let look = true;
  const lookAt = { x: 0, y: 0 };
  const onPointer = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    lookAt.x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (innerWidth / 2)));
    lookAt.y = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height * 0.35)) / (innerHeight / 2)));
  };
  addEventListener("pointermove", onPointer);

  // Giá trị hiện tại của các khớp (tiến dần tới đích)
  const cur = { lift: 0, legs: 0, armL: 0, armR: 0, headTilt: 0, headPitch: 0, headYaw: 0, eyes: 1, wing: 0 };
  const ease = (k: keyof typeof cur, target: number, dt: number, speed = 10) => {
    cur[k] += (target - cur[k]) * (1 - Math.exp(-speed * dt));
  };

  let raf = 0;
  let last = 0;
  let acc = 0;
  let frames = 0;
  let fpsT = performance.now();
  let fps = 0;
  let frameMs = 0;
  let blinkAt = performance.now() + 2500;

  const step = (now: number) => {
    raf = requestAnimationFrame(step);
    if (document.hidden) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    acc += now - last;
    last = now;
    if (acc < 1000 / FPS - 1) return; // giới hạn 30 khung hình / giây
    acc = 0;
    const t0 = performance.now();
    const t = now / 1000;
    const talking = now < talkUntil;
    const dragging = dragPose;

    // Đích theo tư thế
    const up = pose === "stand" || pose === "alert" || (talking && pose !== "sleep"); // nói: đứng dậy vẫy tay
    ease("lift", up ? 0.42 : 0, dt);
    ease("legs", up || dragging ? 1 : 0.01, dt, 14);
    let aL = 0;
    let aR = 0;
    if (pose === "wave") aR = 2.5 + Math.sin(t * 12) * 0.35;
    if (pose === "alert") (aL = -2.6), (aR = 2.6);
    if (talking && pose !== "alert") aR = 2.5 + Math.sin(t * 12) * 0.35;
    // Bị kéo ("xách gáy"): hai tay giơ cao khua so le
    if (dragging) (aL = -2.45 + Math.sin(t * 20) * 0.35), (aR = 2.45 + Math.sin(t * 20) * 0.35);
    ease("armL", aL, dt);
    ease("armR", aR, dt, 14);
    ease("headTilt", pose === "wave" ? 0.12 : pose === "sleep" ? -0.18 : talking ? Math.sin(t * 8) * 0.06 : 0, dt);
    ease("headPitch", pose === "sleep" ? 0.35 : look ? lookAt.y * 0.3 : 0, dt, 6);
    ease("headYaw", pose === "sleep" || !look ? 0 : lookAt.x * 0.6, dt, 6);
    // Mắt: nhắm khi ngủ / vẫy / nói, còn lại chớp mắt định kỳ
    let eyesT = dragging ? 1.25 : pose === "sleep" || pose === "wave" || talking ? 0.12 : 1; // bị kéo: mắt tròn xoe
    if (eyesT === 1 && now > blinkAt) {
      eyesT = 0.1;
      if (now > blinkAt + 140) blinkAt = now + 2500 + Math.random() * 3000;
    }
    ease("eyes", eyesT, dt, 25);
    // Há miệng: mấp máy khi nói; bị kéo thì há to kêu "á!" (rung nhẹ)
    const open = dragging ? 1.1 + 0.12 * Math.sin(t * 20) : talking ? 0.35 + 0.65 * Math.abs(Math.sin(t * 9)) : 0;
    mouthOpen.scale.y += (Math.max(0.01, open) - mouthOpen.scale.y) * Math.min(1, dt * 20);
    mouthOpen.visible = mouthOpen.scale.y > 0.05;
    ease("wing", pose === "sleep" ? 0 : 1, dt);

    // Áp vào mô hình
    upper.position.y = cur.lift;
    legs.scale.y = cur.legs;
    legs.visible = cur.legs > 0.05;
    sitFeet.scale.setScalar(Math.max(0.001, 1 - cur.legs));
    sitFeet.visible = cur.legs < 0.95;
    // Bị kéo: hai chân đạp loạn xạ (ngược pha)
    for (const [i, l] of legs.children.entries()) l.rotation.x = dragging ? Math.sin(t * 24 + i * Math.PI) * 0.45 : 0;
    armL.rotation.z = cur.armL;
    armR.rotation.z = cur.armR;
    head.rotation.set(cur.headPitch, cur.headYaw, cur.headTilt);
    head.position.y = 1.96 + (pose === "sleep" ? -0.12 : 0);
    for (const e of eyes) e.scale.y = 1.2 * cur.eyes;
    const br = Math.sin(t * (pose === "sleep" ? 1.6 : 2.4));
    breath.scale.set(1 + br * 0.012, 1 - br * 0.012, 1);
    const wag = kind === "dog" && (pose === "wave" || pose === "alert" || talking) ? Math.sin(t * 22) * 0.6 : Math.sin(t * 2.2) * 0.25;
    tail.rotation.y = pose === "sleep" ? 0 : wag;
    for (const [i, w] of wings.entries()) w.rotation.y = (i ? -1 : 1) * (Math.sin(t * (pose === "wave" || pose === "alert" ? 14 : 3)) * 0.35 + 0.2) * cur.wing;
    if (kind === "dog") for (const [i, g] of ears.entries()) g.rotation.z = (i ? 1 : -1) * (0.3 + (pose === "alert" ? -0.4 : 0));
    if (kind === "buffalo") for (const [i, g] of buffaloEars.entries()) g.rotation.z = (i ? 1 : -1) * (-0.18 + (pose === "alert" || dragging ? 0.28 : pose === "sleep" ? -0.22 : 0));

    // Bị kéo: nhấc lên treo ở đỉnh đầu; đung đưa quanh đỉnh đầu
    lift += ((dragging ? 1 : 0) - lift) * (1 - Math.exp(-12 * dt));
    pivot.position.set(0, grabY + (grabTargetY - grabY - cur.lift) * lift, 0);
    root.position.y = -grabY;
    pivot.rotation.z = -tilt;
    // Tiếp đất: bẹp / vươn quanh gốc root (giữa hai chân) nên chân vẫn chạm đất
    const [hop, jumpSquash] = jumpState(now);
    root.position.y += hop;
    squash = landSquash(now) + jumpSquash;
    root.scale.set(1 + squash * 0.55, 1 - squash, 1 + squash * 0.55);
    placeShadow();

    renderer.render(scene, camera);
    frameMs = frameMs * 0.9 + (performance.now() - t0) * 0.1;
    frames++;
    if (now - fpsT >= 1000) {
      fps = (frames * 1000) / (now - fpsT);
      frames = 0;
      fpsT = now;
    }
  };
  last = performance.now();
  raf = requestAnimationFrame(step);

  return {
    play(p, ms) {
      clearTimeout(poseTimer);
      dragPose = p === "drag";
      pose = p === "drag" ? "alert" : p === "hop" ? "stand" : p;
      if (ms) poseTimer = setTimeout(() => ((pose = "sit"), (dragPose = false)), ms);
    },
    talk(ms) {
      if (pose === "sleep") pose = "sit";
      talkUntil = performance.now() + ms;
    },
    setLook(on) {
      look = on;
    },
    setTilt(deg) {
      tilt = (deg * Math.PI) / 180;
    },
    land() {
      landAt = performance.now() + 110;
    },
    jump() {
      jumpAt = performance.now();
    },
    setAccessories(a) {
      collarAll.visible = a.collar;
      collarMat.color.set(a.collarColor);
      for (const [k, g] of Object.entries(hats)) g.visible = k === a.hat;
      hatMat.color.set(a.hatColor);
      hatBandMat.color.set(a.hatColor).multiplyScalar(0.72);
    },
    resize(scale = 1) {
      if (!canvas.clientWidth || !canvas.clientHeight) return; // đang ẩn
      renderer.setPixelRatio(Math.min(4, devicePixelRatio * scale));
      renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
      // Nút nổi: tỉ lệ cố định theo khung 48×56 (frameCamera); canvas có lề FAB_PAD nên tỉ lệ canvas khác khung
      if (mode !== "fab") camera.aspect = canvas.clientWidth / canvas.clientHeight;
      camera.updateProjectionMatrix();
    },
    setColors(c) {
      furMat.color.set(c.fur);
      earMat.color.set(c.ear);
      outlineMat.color.set(c.line);
      stripeMat.color.set(c.fur).lerp(new Color(0xffffff), 0.62);
    },
    stats: () => ({ fps: Math.round(fps), frameMs: Math.round(frameMs * 100) / 100, triangles: renderer.info.render.triangles, calls: renderer.info.render.calls }),
    dispose() {
      cancelAnimationFrame(raf);
      clearTimeout(poseTimer);
      removeEventListener("pointermove", onPointer);
      for (const d of disposables) d.dispose();
      renderer.dispose();
    },
  };
}
