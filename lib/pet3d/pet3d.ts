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
  DataTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  NearestFilter,
  PerspectiveCamera,
  RedFormat,
  Scene,
  SphereGeometry,
  TubeGeometry,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";

export type Pet3DKind = "cat" | "dog" | "dragon";
/** drag / hop chỉ có ở bản GLB (bản dựng bằng code coi như đứng / báo). */
export type Pet3DPose = "sit" | "stand" | "wave" | "sleep" | "alert" | "drag" | "hop";
export interface Pet3DColors {
  fur: string;
  line: string;
  ear: string;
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
  const toon = (color: string | number) => {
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
  breath.add(at(part(sphere(0.9), furMat), 0, 0.9, 0, 1, 1.05, 0.92));
  breath.add(at(part(sphere(0.6), whiteMat, false), 0, 0.8, 0.6, 1, 1.08, 0.5));

  // Chân (chỉ hiện khi đứng)
  const legs = new Group();
  for (const x of [-0.35, 0.35]) legs.add(at(part(new CapsuleGeometry(0.2, 0.35, 6, 12), furMat), x, 0.32, 0.05));
  root.add(legs);

  // Tay: khớp ở vai, khối thả xuống
  const arm = (x: number) => {
    const pivot = new Group();
    pivot.position.set(x, 1.3, 0.45);
    const a = at(part(new CapsuleGeometry(0.17, 0.5, 6, 12), furMat), 0, -0.42, 0);
    a.add(at(part(sphere(0.16), whiteMat, false), 0, -0.36, 0.02));
    pivot.add(a);
    breath.add(pivot);
    return pivot;
  };
  const armL = arm(-0.52);
  const armR = arm(0.52);

  // Đuôi: ống cong, khớp ở lưng
  const tail = new Group();
  tail.position.set(0.25, 0.45, -0.7);
  const tailCurve =
    kind === "dog"
      ? new CatmullRomCurve3([new Vector3(0, 0, 0), new Vector3(0.25, 0.25, -0.35), new Vector3(0.3, 0.75, -0.45)])
      : new CatmullRomCurve3([new Vector3(0, 0, 0), new Vector3(0.6, 0.05, -0.4), new Vector3(0.95, 0.55, -0.35), new Vector3(0.8, 1.05, -0.2)]);
  tail.add(part(new TubeGeometry(tailCurve, 24, kind === "dragon" ? 0.14 : 0.11, 10), furMat));
  if (kind === "dragon") {
    const tip = part(new ConeGeometry(0.2, 0.35, 4), hornMat);
    tip.position.copy(tailCurve.getPoint(1));
    tip.rotation.z = -0.3;
    tail.add(tip);
  }
  breath.add(tail);

  // Cánh rồng
  const wings: Group[] = [];
  if (kind === "dragon") {
    for (const s of [-1, 1]) {
      const w = new Group();
      w.position.set(s * 0.45, 1.25, -0.55);
      const g = part(new ConeGeometry(0.8, 1.6, 3), earMat);
      g.scale.set(1, 1, 0.16);
      g.rotation.z = s * -1.05;
      g.position.set(s * 0.65, 0.35, 0);
      w.add(g);
      breath.add(w);
      wings.push(w);
    }
  }

  // Đầu
  const head = new Group();
  head.position.set(0, 2.05, 0.05);
  breath.add(head);
  head.add(at(part(sphere(0.85, 32), furMat), 0, 0, 0, 1.1, 0.95, 0.95));
  head.add(at(part(sphere(0.38), whiteMat, false), 0, -0.24, 0.66, 1.25, 0.85, 0.6));
  head.add(at(part(sphere(0.08, 12), kind === "dog" || kind === "dragon" ? inkMat : pinkMat, false), 0, -0.1, 0.9, 1.2, 0.85, 1));
  for (const s of [-1, 1]) head.add(at(part(sphere(0.13, 12), pinkMat, false), s * 0.55, -0.22, 0.6, 1.2, 0.7, 0.4));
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
    } else {
      g.position.set(s * 0.42, 0.85, -0.05);
      g.rotation.z = s * -0.4;
      g.rotation.x = -0.25;
      g.add(part(new ConeGeometry(0.17, 0.85, 12), hornMat));
    }
    head.add(g);
    ears.push(g);
  }
  if (kind === "dragon") head.add(at(part(new ConeGeometry(0.12, 0.3, 8), furMat), 0, 0.78, 0.05));

  // Máy quay theo chiều cao thật của mô hình (tư thế ngồi, cả tai / sừng); điểm nắm ở đỉnh đầu
  const modelH = new Box3().setFromObject(root).max.y;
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
    ease("wing", pose === "sleep" ? 0 : 1, dt);

    // Áp vào mô hình
    upper.position.y = cur.lift;
    legs.scale.y = cur.legs;
    legs.visible = cur.legs > 0.05;
    // Bị kéo: hai chân đạp loạn xạ (ngược pha)
    for (const [i, l] of legs.children.entries()) l.rotation.x = dragging ? Math.sin(t * 24 + i * Math.PI) * 0.45 : 0;
    armL.rotation.z = cur.armL;
    armR.rotation.z = cur.armR;
    head.rotation.set(cur.headPitch, cur.headYaw, cur.headTilt);
    head.position.y = 2.05 + (pose === "sleep" ? -0.12 : 0);
    for (const e of eyes) e.scale.y = 1.2 * cur.eyes;
    const br = Math.sin(t * (pose === "sleep" ? 1.6 : 2.4));
    breath.scale.set(1 + br * 0.012, 1 - br * 0.012, 1);
    const wag = kind === "dog" && (pose === "wave" || pose === "alert" || talking) ? Math.sin(t * 22) * 0.6 : Math.sin(t * 2.2) * 0.25;
    tail.rotation.y = pose === "sleep" ? 0 : wag;
    for (const [i, w] of wings.entries()) w.rotation.y = (i ? -1 : 1) * (Math.sin(t * (pose === "wave" || pose === "alert" ? 14 : 3)) * 0.35 + 0.2) * cur.wing;
    if (kind === "dog") for (const [i, g] of ears.entries()) g.rotation.z = (i ? 1 : -1) * (0.3 + (pose === "alert" ? -0.4 : 0));

    // Bị kéo: nhấc lên treo ở đỉnh đầu; đung đưa quanh đỉnh đầu
    lift += ((dragging ? 1 : 0) - lift) * (1 - Math.exp(-12 * dt));
    pivot.position.set(0, grabY + (grabTargetY - grabY - cur.lift) * lift, 0);
    root.position.y = -grabY;
    pivot.rotation.z = -tilt;
    // Tiếp đất: bẹp / vươn quanh gốc root (giữa hai chân) nên chân vẫn chạm đất
    squash = landSquash(now);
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
