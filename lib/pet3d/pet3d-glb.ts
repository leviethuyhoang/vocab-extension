// Pet 3D từ file GLB thật (mô hình làm theo docs/pet3d-prompts.md: Meshy/Tripo → script Blender gắn xương → .glb).
// Cùng interface Pet3D với bản dựng bằng code (pet3d.ts) để Pet Lab / nút nổi dùng thay nhau được.
// "Hợp đồng" tên trong file (xem docs/pet3d-prompts.md):
// - vật liệu "Fur" / "FurAccent": đổi màu theo cài đặt màu lông (setColors),
// - clip: Idle_Sit, Stand, Wave, Sleep, Alert, Talk, Drag, Hop (chạy 1 lần), Blink (chạy ngẫu nhiên, cộng chồng lên),
// - xương "head": xoay thêm để nhìn theo chuột (sau khi AnimationMixer đã đặt tư thế),
// - Empty "GrabPoint": điểm nắm khi kéo (cả mô hình treo và đung đưa quanh điểm này).
// Vật liệu gốc được đổi sang MeshToonMaterial (3 nấc sáng) + viền đen kiểu "inverted hull", giống bản dựng bằng code.
// Không hỗ trợ file nén Draco: DRACOLoader giải nén trong Web Worker tạo từ blob:, CSP của extension MV3 chặn việc
// này. Mô hình ≤ 4.000 tam giác nên file không nén vẫn nhỏ (vài trăm KB, đọc từ ổ đĩa, không tốn mạng).
import {
  AnimationClip,
  AnimationMixer,
  AnimationUtils,
  BackSide,
  Box3,
  Color,
  DataTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  LoopOnce,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  NearestFilter,
  PerspectiveCamera,
  Plane,
  Quaternion,
  Raycaster,
  RedFormat,
  Scene,
  SkinnedMesh,
  Vector2,
  Vector3,
  WebGLRenderer,
  Euler,
  type AnimationAction,
  type Material,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Pet3D, Pet3DColors, Pet3DKind, Pet3DPose } from "./pet3d";
import { frameCamera, type Pet3DMode } from "./frame";

const FPS = 30;
const FADE = 0.25; // giây crossfade giữa hai clip
/** Clip theo tư thế. Talk / Drag / Hop / Blink điều khiển riêng. */
const POSE_CLIP: Record<Pet3DPose, string> = {
  sit: "Idle_Sit",
  stand: "Stand",
  wave: "Wave",
  sleep: "Sleep",
  alert: "Alert",
  drag: "Drag",
  hop: "Hop",
};
export const GLB_CLIPS = ["Idle_Sit", "Stand", "Wave", "Sleep", "Alert", "Talk", "Drag", "Hop", "Blink"] as const;
/** Tư thế mắt đang mở (mới chớp mắt): các clip còn lại tự nhắm / cười híp mắt. */
const EYES_OPEN = new Set<string>(["Idle_Sit", "Stand", "Alert", "Hop"]);

export interface Pet3DGlbInfo {
  url: string;
  kb: number;
  loadMs: number;
  clips: string[];
  /** Clip trong hợp đồng mà file không có. */
  missing: string[];
  bones: number;
  hasHead: boolean;
  hasGrab: boolean;
}
export interface Pet3DGlb extends Pet3D {
  info: Pet3DGlbInfo;
}

/** Địa chỉ file GLB của từng con trong gói extension (đặt file ở public/pets/<kind>.glb). */
export const petGlbUrl = (kind: Pet3DKind) => chrome.runtime.getURL(`/pets/${kind}.glb`);

/** Tên clip có thể bị thêm tiền tố ("Rig|Wave", "Rig.001|Wave") hoặc đổi hoa thường: so theo phần cuối. */
const clipKey = (name: string) => name.split("|").pop()!.trim().toLowerCase();

export async function createPet3DGlb(
  canvas: HTMLCanvasElement,
  kind: Pet3DKind,
  colors: Pet3DColors,
  opts: { url?: string; mode?: Pet3DMode } = {}
): Promise<Pet3DGlb> {
  const { url = petGlbUrl(kind), mode = "lab" } = opts;
  // ---------- Nạp file ----------
  const t0 = performance.now();
  const res = await fetch(url).catch(() => null);
  if (!res?.ok) throw new Error(`Không có file ${url.replace(/^.*\/pets\//, "public/pets/")}`);
  const buf = await res.arrayBuffer();
  const sniff = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(buf.byteLength, 1 << 16)));
  if (sniff.includes("KHR_draco_mesh_compression"))
    throw new Error("File nén Draco: xuất lại từ Blender với export_draco_mesh_compression_enable=False (extension MV3 không chạy được bộ giải nén Draco).");
  const gltf = await new GLTFLoader().parseAsync(buf, "");
  const loadMs = Math.round(performance.now() - t0);

  // ---------- Cảnh ----------
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  const scene = new Scene();
  scene.add(new HemisphereLight(0xffffff, 0x8a8aa0, 1.6));
  const sun = new DirectionalLight(0xffffff, 1.6);
  sun.position.set(3, 6, 5);
  scene.add(sun);

  const model = gltf.scene;
  // pivot: gốc xoay khi kéo (đặt ở GrabPoint), bình thường trùng gốc toạ độ
  const pivot = new Group();
  pivot.add(model);
  scene.add(pivot);
  model.updateMatrixWorld(true);
  const box = new Box3().setFromObject(model);
  const height = Math.max(0.01, box.max.y - box.min.y);
  // Đặt chân lên mặt đất, giữa trục x / z
  model.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);

  const camera = new PerspectiveCamera(30, canvas.clientWidth / canvas.clientHeight || 48 / 56);
  const grabTargetY = frameCamera(camera, height, mode);

  // ---------- Vật liệu: toon + viền ----------
  const ramp = new DataTexture(new Uint8Array([90, 170, 255]), 3, 1, RedFormat);
  ramp.minFilter = ramp.magFilter = NearestFilter;
  ramp.needsUpdate = true;
  const owned: { dispose(): void }[] = [ramp];
  const furMats: MeshToonMaterial[] = [];
  const accentMats: MeshToonMaterial[] = [];
  const toonOf = new Map<Material, MeshToonMaterial>();
  const toToon = (m: Material) => {
    let t = toonOf.get(m);
    if (t) return t;
    const src = m as Material & { color?: Color; map?: unknown };
    t = new MeshToonMaterial({ color: src.color?.clone() ?? new Color(0xffffff), gradientMap: ramp, name: m.name });
    // Vật liệu tên "Fur.001" (Blender thêm hậu tố khi trùng) vẫn tính là Fur
    const base = m.name.replace(/\.\d+$/, "");
    if (base === "Fur") furMats.push(t);
    if (base === "FurAccent") accentMats.push(t);
    toonOf.set(m, t);
    owned.push(t);
    m.dispose();
    return t;
  };
  // Viền: bản sao mặt sau, đẩy đỉnh ra theo pháp tuyến (chạy trước skinning nên viền bám theo xương)
  const outlineMat = new MeshBasicMaterial({ color: new Color(colors.line), side: BackSide });
  const outlineW = { value: height * 0.008 };
  outlineMat.onBeforeCompile = (sh) => {
    sh.uniforms.uOutline = outlineW;
    sh.vertexShader = "uniform float uOutline;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed += normalize(normal) * uOutline;");
  };
  owned.push(outlineMat);

  const meshes: Mesh[] = [];
  model.traverse((o) => {
    if ((o as Mesh).isMesh) meshes.push(o as Mesh);
  });
  let bones = 0;
  model.traverse((o) => {
    if ((o as { isBone?: boolean }).isBone) bones++;
  });
  for (const mesh of meshes) {
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(toToon) : toToon(mesh.material);
    mesh.frustumCulled = false; // hộp bao của mesh có xương không theo tư thế: tránh bị cắt mất khi giơ tay
    owned.push(mesh.geometry);
    const names = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => m.name.replace(/\.\d+$/, ""));
    if (names.every((n) => n === "Eye" || n === "Sclera")) continue; // mắt nằm trong mặt: không cần viền
    let outline: Mesh;
    if ((mesh as SkinnedMesh).isSkinnedMesh) {
      const sm = mesh as SkinnedMesh;
      const o = new SkinnedMesh(sm.geometry, outlineMat);
      o.bind(sm.skeleton, sm.bindMatrix);
      o.bindMode = sm.bindMode;
      outline = o;
    } else outline = new Mesh(mesh.geometry, outlineMat);
    // Dùng chung mảng morph (shape key) để viền nhắm mắt / há miệng theo mesh chính
    outline.morphTargetInfluences = mesh.morphTargetInfluences;
    outline.morphTargetDictionary = mesh.morphTargetDictionary;
    outline.frustumCulled = false;
    outline.position.copy(mesh.position);
    outline.quaternion.copy(mesh.quaternion);
    outline.scale.copy(mesh.scale);
    mesh.parent!.add(outline);
  }

  const applyColors = (c: Pet3DColors) => {
    for (const m of furMats) m.color.set(c.fur);
    for (const m of accentMats) m.color.set(c.ear);
    outlineMat.color.set(c.line);
  };
  applyColors(colors);

  // ---------- Clip ----------
  const mixer = new AnimationMixer(model);
  const clipByKey = new Map<string, AnimationClip>();
  for (const c of gltf.animations) clipByKey.set(clipKey(c.name), c);
  const clip = (name: string) => clipByKey.get(name.toLowerCase());
  const missing = GLB_CLIPS.filter((n) => !clip(n));
  const fallback = clip("Idle_Sit") ?? gltf.animations[0];
  const actions = new Map<string, AnimationAction>();
  const action = (name: string): AnimationAction | null => {
    const c = clip(name) ?? (name === "Blink" ? undefined : fallback);
    if (!c) return null;
    let a = actions.get(c.name);
    if (!a) {
      a = mixer.clipAction(c);
      actions.set(c.name, a);
    }
    return a;
  };
  // Blink: cộng chồng (additive) lên clip đang chạy, so với khung đầu (mắt mở)
  let blinkAction: AnimationAction | null = null;
  const blinkClip = clip("Blink");
  if (blinkClip) {
    const add = AnimationUtils.makeClipAdditive(blinkClip.clone());
    blinkAction = mixer.clipAction(add);
    blinkAction.setLoop(LoopOnce, 1);
  }
  // Không có clip Blink: dùng shape key "Blink" nếu có (cách dựng ở Prompt 2)
  const blinkMorphs: [number[], number][] = [];
  if (!blinkAction)
    for (const m of meshes) {
      const i = m.morphTargetDictionary?.Blink;
      if (i != null && m.morphTargetInfluences) blinkMorphs.push([m.morphTargetInfluences, i]);
    }

  let current: AnimationAction | null = null;
  let currentName = "";
  const playClip = (name: string) => {
    const next = action(name);
    if (!next || next === current) return;
    next.reset();
    next.enabled = true;
    if (name === "Hop") {
      next.setLoop(LoopOnce, 1);
      next.clampWhenFinished = true;
    }
    next.setEffectiveWeight(1).fadeIn(current ? FADE : 0).play();
    current?.fadeOut(FADE);
    current = next;
    currentName = clip(name) ? name : "Idle_Sit";
  };

  // ---------- Trạng thái ----------
  let pose: Pet3DPose = "sit";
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

  const headBone = model.getObjectByName("head") ?? null;
  const grab = model.getObjectByName("GrabPoint") ?? null;
  const headBase = new Quaternion();
  if (headBone) headBase.copy(headBone.quaternion);
  // Điểm nắm (toạ độ của model khi đứng yên): không có GrabPoint thì lấy đỉnh đầu
  // (toạ độ thế giới lúc đứng yên, model đã đặt chân lên mặt đất)
  const grabLocal = new Vector3(0, height, 0);
  if (grab) {
    model.updateMatrixWorld(true);
    grab.getWorldPosition(grabLocal);
  }

  // Kéo bằng chuột ngay trên canvas: nắm ở GrabPoint, đung đưa như con lắc theo vận tốc ngang
  const drag = { on: false, x: 0, y: height * 1.25, vx: 0, swing: 0, swingV: 0 };
  const ray = new Raycaster();
  const plane = new Plane(new Vector3(0, 0, 1), 0);
  const hit = new Vector3();
  const toWorld = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    return ray.ray.intersectPlane(plane, hit);
  };
  let prevPose: Pet3DPose = "sit";
  const onDown = (e: PointerEvent) => {
    if (!toWorld(e)) return;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* sự kiện giả (thử tự động) không giữ con trỏ được */
    }
    prevPose = pose === "drag" ? "sit" : pose;
    drag.on = true;
    drag.x = hit.x;
    drag.y = hit.y;
    setPose("drag");
  };
  const onMove = (e: PointerEvent) => {
    if (!drag.on || !toWorld(e)) return;
    drag.vx += hit.x - drag.x;
    drag.x = hit.x;
    drag.y = Math.max(grabLocal.y * 0.6, hit.y);
  };
  const onUp = () => {
    if (!drag.on) return;
    drag.on = false;
    setPose(prevPose === "sleep" ? "sit" : prevPose);
  };
  // Chỉ trong Pet Lab: trên nút nổi, nút tự lo kéo thả (nút báo đang kéo bằng play("drag") + setTilt)
  if (mode === "lab") {
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.style.cursor = "grab";
    canvas.style.touchAction = "none";
  }
  let tilt = 0; // radian, từ setTilt (nút nổi đung đưa khi kéo)
  let lift = 0; // 0..1: nhấc lên treo ở điểm nắm khi bị kéo

  const baseClip = () => {
    if (pose === "drag" || pose === "hop") return POSE_CLIP[pose];
    if (performance.now() < talkUntil && (pose === "sit" || pose === "stand")) return "Talk";
    return POSE_CLIP[pose];
  };
  function setPose(p: Pet3DPose) {
    pose = p;
    playClip(baseClip());
  }
  mixer.addEventListener("finished", (e) => {
    if (e.action === current && pose === "hop") setPose("sit");
  });
  setPose("sit");

  // ---------- Vòng vẽ ----------
  let raf = 0;
  let last = performance.now();
  let acc = 0;
  let frames = 0;
  let fpsT = performance.now();
  let fps = 0;
  let frameMs = 0;
  let blinkAt = performance.now() + 2500;
  let blinkMorphUntil = 0;
  const cur = { yaw: 0, pitch: 0 };
  const qLook = new Quaternion();
  const qParent = new Quaternion();
  const euler = new Euler();

  const step = (now: number) => {
    raf = requestAnimationFrame(step);
    if (document.hidden) {
      last = now; // không cộng dồn thời gian ẩn tab vào dt
      return;
    }
    acc += now - last;
    last = now;
    if (acc < 1000 / FPS - 1) return; // giới hạn 30 khung hình / giây
    const frameDt = Math.min(0.1, acc / 1000);
    acc = 0;
    const t1 = performance.now();

    // Hết thời gian nói thì quay về clip của tư thế
    const want = baseClip();
    if (want !== currentName && !(currentName === "Idle_Sit" && !clip(want))) playClip(want);

    // Chớp mắt ngẫu nhiên khi mắt đang mở
    if (now > blinkAt) {
      blinkAt = now + 2500 + Math.random() * 3500;
      if (EYES_OPEN.has(currentName)) {
        if (blinkAction) blinkAction.reset().play();
        else if (blinkMorphs.length) blinkMorphUntil = now + 150;
      }
    }

    if (headBone) headBone.quaternion.copy(headBase);
    mixer.update(frameDt);
    if (headBone) headBase.copy(headBone.quaternion);
    for (const [inf, i] of blinkMorphs) inf[i] = now < blinkMorphUntil ? 1 : 0;

    // Đầu nhìn theo chuột: xoay thêm quanh trục thế giới (yaw quanh Y, cúi / ngẩng quanh X)
    const k = 1 - Math.exp(-6 * frameDt);
    const free = look && pose !== "sleep" && pose !== "drag";
    cur.yaw += ((free ? lookAt.x * 0.6 : 0) - cur.yaw) * k;
    cur.pitch += ((free ? lookAt.y * 0.3 : 0) - cur.pitch) * k;
    if (headBone?.parent) {
      headBone.parent.updateWorldMatrix(true, false);
      headBone.parent.getWorldQuaternion(qParent);
      qLook.setFromEuler(euler.set(cur.pitch, cur.yaw, 0));
      // đổi phép xoay từ hệ thế giới sang hệ của xương cha: q' = P⁻¹ · Q · P
      qLook.premultiply(qParent.clone().invert()).multiply(qParent);
      headBone.quaternion.premultiply(qLook);
    }

    // Treo ở điểm nắm (GrabPoint) khi bị kéo; đung đưa quanh điểm đó (setTilt từ nút nổi, hoặc kéo trong Pet Lab)
    const dragging = pose === "drag";
    lift += ((dragging ? 1 : 0) - lift) * (1 - Math.exp(-12 * frameDt));
    let swing = 0;
    if (dragging && mode === "lab") {
      drag.swingV += (-drag.vx * 6 - drag.swing * 40) * frameDt - drag.swingV * 4 * frameDt;
      drag.swing = Math.max(-0.6, Math.min(0.6, drag.swing + drag.swingV * frameDt * 8));
      drag.vx *= 0.5;
      swing = drag.swing + Math.sin(now / 400) * 0.04;
    } else drag.swing = drag.swingV = 0;
    const gx = drag.on ? drag.x : grabLocal.x;
    const gy = drag.on ? drag.y : grabLocal.y + (grabTargetY - grabLocal.y) * lift;
    pivot.position.set(gx, gy, 0);
    model.position.set(base.x - grabLocal.x, base.y - grabLocal.y, base.z - grabLocal.z);
    pivot.rotation.z = swing - tilt;

    renderer.render(scene, camera);
    frameMs = frameMs * 0.9 + (performance.now() - t1) * 0.1;
    frames++;
    if (now - fpsT >= 1000) {
      fps = (frames * 1000) / (now - fpsT);
      frames = 0;
      fpsT = now;
    }
  };
  const base = model.position.clone();
  raf = requestAnimationFrame(step);

  return {
    info: {
      url,
      kb: Math.round(buf.byteLength / 1024),
      loadMs,
      clips: gltf.animations.map((c) => c.name),
      missing,
      bones,
      hasHead: !!headBone,
      hasGrab: !!grab,
    },
    play(p, ms) {
      clearTimeout(poseTimer);
      setPose(p);
      if (ms && p !== "hop") poseTimer = setTimeout(() => setPose("sit"), ms);
    },
    talk(ms) {
      if (pose === "sleep") pose = "sit";
      talkUntil = performance.now() + ms;
      playClip(baseClip());
    },
    setLook(on) {
      look = on;
    },
    setColors: applyColors,
    setTilt(deg) {
      tilt = (deg * Math.PI) / 180;
    },
    resize(scale = 1) {
      if (!canvas.clientWidth || !canvas.clientHeight) return; // đang ẩn
      renderer.setPixelRatio(Math.min(4, devicePixelRatio * scale));
      renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
      // Nút nổi: tỉ lệ cố định theo khung 48×56 (frameCamera); canvas có lề FAB_PAD nên tỉ lệ canvas khác khung
      if (mode !== "fab") camera.aspect = canvas.clientWidth / canvas.clientHeight;
      camera.updateProjectionMatrix();
    },
    stats: () => ({ fps: Math.round(fps), frameMs: Math.round(frameMs * 100) / 100, triangles: renderer.info.render.triangles, calls: renderer.info.render.calls }),
    dispose() {
      cancelAnimationFrame(raf);
      clearTimeout(poseTimer);
      removeEventListener("pointermove", onPointer);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.style.cursor = canvas.style.touchAction = "";
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
      for (const d of owned) d.dispose();
      renderer.dispose();
    },
  };
}
