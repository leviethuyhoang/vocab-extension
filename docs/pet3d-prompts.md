# Prompt cho Gemini: vẽ lại pet 3D + khung xương chi tiết

Hai prompt dưới đây dùng cho bản pet 3D (xem bản thử trong Pet Lab, `lib/pet3d/pet3d.ts`).
Tên xương, tên vật liệu, tên shape key và tên clip hoạt hình **phải giữ đúng**: phần nạp mô hình trong extension
sẽ dựa vào các tên này để đổi màu lông, chớp mắt và chạy đúng tư thế (sit, stand, wave, sleep, alert, talk, drag).

- **Prompt 1**: vẽ concept (ảnh xoay nhiều góc) cho từng con. Dùng để Gemini vẽ ảnh, hoặc đưa ảnh vào công cụ
  ảnh → 3D (Meshy, Tripo…) rồi chỉnh trong Blender.
- **Prompt 2**: nhờ Gemini viết **một script Python cho Blender** dựng mô hình, gắn khung xương, làm hoạt hình và
  xuất `.glb`. Chạy script: `blender -b -P make_pets.py -- --out ./pets`.

---

## Prompt 1: concept art (turnaround sheet)

```text
Create a character turnaround sheet for a cute chibi mascot pet used as a floating button in a browser extension
for learning vocabulary. Draw the SAME character in 4 views on one image, evenly spaced, same scale, feet on the
same ground line: front view, 3/4 front view, side view (facing right), back view. Neutral A-pose: standing upright
on two legs, arms slightly away from the body (about 30°), tail fully visible, mouth closed, eyes open.

Style: soft 3D toon look (like a vinyl toy / Animal Crossing / Pokémon plush), very round shapes, big head
(head ≈ 45% of total height), short stubby limbs, smooth surfaces, no fur strands, no textures, flat colors with
gentle cel shading, thin dark outline. Pure white background, no props, no text, no shadows except a soft contact
shadow under the feet.

Color scheme "tuxedo" (black and white): main fur #2F2F37 (soft black), secondary fur #575760 (dark gray, for ears /
wings / patches), white #FFFFFF for muzzle, belly and paw tips, pink #FFB3C7 for blush cheeks and inner ears,
eyes: large black pupils #24242C with a white sclera ring and one small white highlight.

Character: <<CHOOSE ONE>>
- CAT: pointed triangular ears with pink inner ear, long curvy tail that curls up at the end, white muzzle with a
  tiny pink triangular nose and a small "w" mouth, 3 thin whiskers on each cheek.
- DOG: floppy rounded ears hanging down the sides of the head (dark gray), a dark gray patch around the right eye,
  black oval nose, short tail pointing up, small pink tongue peeking out when smiling.
- DRAGON: two curved cream-colored horns (#F5E4B3) on top of the head, one small spiky crest between them, small
  bat-like wings on the back (dark gray membrane, 3 finger ridges each), cream horizontal stripes on the white
  belly, thick tail ending in a cream arrowhead tip, one tiny white fang visible at the mouth corner.

Output: a single wide image (16:9), high resolution, clean silhouette, suitable as reference for 3D modeling.
```

> Gợi ý: chạy 3 lần, mỗi lần thay `<<CHOOSE ONE>>` bằng một con (CAT / DOG / DRAGON). Muốn thêm ảnh từng tư thế
> (ngồi, vẫy tay, ngủ…) thì thêm câu: *"Also add a second row showing the poses: sitting, waving with the right paw,
> sleeping curled up with eyes closed, alert with both arms raised, talking with eyes closed in a happy smile."*

---

## Prompt 2: script Blender dựng mô hình + khung xương + hoạt hình → GLB

```text
You are a senior technical artist. Write ONE self-contained Python script for Blender 4.2+ (bpy only, no add-ons
except the built-in glTF exporter) that procedurally builds, rigs, animates and exports three cute chibi pets:
cat, dog and dragon. The models will run in a browser with three.js as an animated floating mascot, so they must be
light, clean and follow the naming contract below EXACTLY (the web app looks things up by these names).

Run command: blender -b -P make_pets.py -- --out ./pets
Output files: ./pets/cat.glb, ./pets/dog.glb, ./pets/dragon.glb. At the end print a summary per pet: triangle
count, bone count, list of actions with frame ranges, file size.

## 1. Style and proportions
- Cute chibi, round toy-like shapes, big head (≈45% of total height), short stubby limbs, smooth shading,
  no textures (flat colors only), toon look (the web app adds cel shading and an outline itself).
- Units: meters. Total height standing ≈ 0.50 m. +Y up in glTF (Blender +Z up, exporter converts), character
  faces +Y in Blender (= +Z in glTF), feet on the ground plane (z = 0), centered on x = 0.
- Build meshes from subdivided primitives (UV spheres / metaballs converted to mesh / curves for tails), then join
  into ONE mesh object named "Body" (eyes and horns may be separate objects parented to the "head" bone).
- Budget: ≤ 4,000 triangles per pet in total, quads where possible, apply all modifiers before export,
  shade smooth with auto-smooth / weighted normals, no n-gons on deforming areas, no interior faces.

## 2. Materials (exact names; the app recolors "Fur" and "FurAccent" at runtime)
Principled BSDF, metallic 0, roughness 0.8, no textures:
- "Fur"       #2F2F37  main body / head / limbs / tail
- "FurAccent" #575760  dog ears and eye patch, dragon wing membranes, cat tail tip (optional)
- "White"     #FFFFFF  muzzle, belly, paw tips, eye highlights
- "Pink"      #FFB3C7  cheeks (blush), inner ears, cat nose, dog tongue
- "Eye"       #24242C  pupils, dog nose, mouth line geometry
- "Sclera"    #FFFFFF  white ring around the pupils (separate material so it can be hidden)
- "Horn"      #F5E4B3  dragon horns, dragon tail tip, dragon belly stripes

## 3. Armature (object named "Rig"; bone names EXACTLY as below; use Blender ".L/.R" suffixes)
root (at the feet center, on the ground; never deforms, carries no animation except "Drag" offset)
└─ hips
   ├─ spine → chest → neck → head
   │                    head children: ear.L, ear.R (cat: 1 bone each; dog: ear.L, ear_02.L, ear.R, ear_02.R
   │                    for floppy ears), jaw (small, for a slight mouth open), eye.L, eye.R (rotate to look around)
   │          chest children: shoulder.L → upper_arm.L → forearm.L → hand.L (and the same for .R)
   │                          dragon only: wing.L → wing_02.L → wing_03.L (and .R), placed on the upper back
   ├─ thigh.L → shin.L → foot.L (and .R)
   └─ tail_01 → tail_02 → tail_03 → tail_04 → tail_05 (cat 5 bones, dog 3 bones: tail_01..tail_03,
      dragon 6 bones: tail_01..tail_05 + tail_tip)
Also add an Empty named "GrabPoint" parented to the "head" bone, located at the very top of the head
(where a user's mouse "holds" the pet when dragging), and an Empty named "BubbleAnchor" above the right side of the
head (where a speech bubble appears).
- Bone roll/orientation: consistent (Y along the bone), rest pose = neutral A-pose (arms ~30° down from horizontal).
- Skinning: automatic weights, then clean up: head/ears/horns rigid to head, eyes rigid, smooth weights on spine,
  tail and limbs; max 4 influences per vertex, weights normalized.

## 4. Shape keys on "Body" (exact names, values 0..1)
- "Blink"  eyes fully closed (a curved line, like sleeping)
- "Happy"  eyes closed in a happy ∩ smile (used while talking / waving)
- "MouthOpen" small open mouth
- dog only: "Tongue" tongue sticking out a little
(If eyes are separate objects, put Blink/Happy on the eye mesh instead and name it "Eyes".)

## 5. Animations (Actions with EXACT names, 30 fps, each pushed to its own NLA track so the glTF exporter writes
one animation clip per action; looping clips must have the first and last frame identical)
1. "Idle_Sit"  (loop, 72 frames) sitting on the ground (thighs forward, belly down), gentle breathing
   (chest scale ±2%), tail slow sway ±12°, ears tiny twitch once, dragon wings slow flap ±10°.
2. "Stand"     (loop, 72 frames) standing on two legs, breathing, tail sway.
3. "Wave"      (loop, 24 frames) standing or sitting, right arm raised high (upper_arm.R up ~140°) waving the hand
   left-right, head tilted 8°, Happy = 1, dog: tail fast wag ±35° and Tongue = 1, dragon: fast wing flaps.
4. "Sleep"     (loop, 120 frames) sitting curled, head lowered and tilted, Blink = 1, slow deep breathing,
   ears/wings folded down, tail wrapped around the feet.
5. "Alert"     (loop, 18 frames) standing, both arms raised high, small hop (hips up 2 cm), ears up,
   dog: tail wag, dragon: wings spread wide.
6. "Talk"      (loop, 27 frames) sitting, right arm raised high and gesturing back and forth (between ~105° and
   ~150°), head nodding ±3°, Happy = 1 (eyes closed smiling), MouthOpen stays 0.
7. "Drag"      (loop, 30 frames) the pet is held by the top of its head ("GrabPoint"): body hangs below the head,
   legs dangle and swing slightly, both arms raised, Happy = 1. The app rotates the whole rig around GrabPoint
   for the pendulum swing, so do NOT add a big side swing here.
8. "Hop"       (one-shot, 20 frames) small happy jump in place, used for celebrations.
Keep the root bone at the origin in every clip (no root motion) except Hop / Alert vertical motion on "hips".

## 6. Export (glTF 2.0 binary)
- One .glb per pet, include: selected Rig + meshes + empties, animations (NLA tracks, "export all actions"),
  shape keys (morph targets) and shape-key animation, skinning; +Y up; apply modifiers; no cameras or lights.
- NO Draco compression (export_draco_mesh_compression_enable=False): the app cannot decode Draco inside a
  Chrome MV3 extension. Target size ≤ 400 KB per file.

## 7. Code quality
- Clear functions per step (build_cat/dog/dragon, build_rig, skin, make_shape_keys, animate_*, export).
- Parameters at the top (colors, proportions, frame counts) so they are easy to tweak.
- The script must run headless without errors on a fresh Blender scene (delete default cube/light/camera first)
  and be deterministic (no randomness).
- Comment the non-obvious parts (bone placement, weight cleanup, NLA setup for export).
```

---

## Cách B: từ ảnh concept → mô hình 3D → gắn xương

### Bước 1: ảnh → mô hình 3D (Meshy hoặc Tripo)
1. Cắt ảnh concept thành từng góc nhìn riêng (trước, ngang, sau), nền trắng / trong suốt.
2. Vào **Meshy** (meshy.ai → Image to 3D, chọn *Multi-view* nếu có để đưa cả 3 góc) hoặc **Tripo** (tripo3d.ai).
   Thiết lập: phong cách *Cartoon / Stylized*, topology *Quad*, số đa giác mục tiêu **khoảng 10.000**
   (script sẽ giảm tiếp còn ≤ 4.000 tam giác), **có texture màu** (để script đọc màu và chia vật liệu).
   **Không cần** dùng tính năng tự gắn xương / hoạt hình của Meshy / Tripo (script sẽ làm theo đúng tên chuẩn).
3. Tải về dạng **GLB**, đặt tên `cat_raw.glb`, `dog_raw.glb`, `dragon_raw.glb` vào cùng một thư mục.
4. Mở thử trong Blender (File → Import → glTF) để chắc mô hình đứng thẳng, không thủng, không dính khối thừa.
   Nếu tư thế chưa phải chữ A (tay sát người, chân dính nhau) thì làm lại bước 2 với ảnh tư thế chữ A.

### Bước 2: nhờ Gemini viết script gắn xương + hoạt hình (Prompt 2B bên dưới)
Chạy: `blender -b -P rig_pets.py -- --in ./raw --out ./pets`. Nếu xương đặt lệch, sửa số trong file
`bones_<pet>.json` mà script sinh ra rồi chạy lại.

### Bước 3: kiểm tra
Mở file `.glb` kết quả trong Blender (hoặc kéo vào https://gltf-viewer.donmccurdy.com, xem ngay trên máy, không
tải lên đâu): xem từng clip trong danh sách Animations, kiểm tra lông có đổi màu được không (vật liệu "Fur").

### Prompt 2B (gắn xương + hoạt hình cho mô hình có sẵn)

```text
You are a senior technical artist. Write ONE self-contained Python script for Blender 4.2+ (bpy only, no add-ons
except the built-in glTF importer/exporter) that takes three ALREADY MODELED chibi pets made with an image-to-3D tool
(cat_raw.glb, dog_raw.glb, dragon_raw.glb: one textured mesh each, no rig) and turns each into a light, rigged,
animated glTF for a browser mascot (three.js). Follow the naming contract EXACTLY: the web app looks up these names.

Run: blender -b -P rig_pets.py -- --in ./raw --out ./pets
Output: ./pets/cat.glb, dog.glb, dragon.glb, plus ./pets/bones_<pet>.json (bone positions, see step 4) and a
summary print per pet (triangles, bones, actions + frame ranges, file size).

## 1. Import and clean
- Fresh scene (delete default objects). Import <pet>_raw.glb, join all meshes into one object named "Body".
- Merge vertices by distance (0.0005), recalculate normals outside, delete loose geometry, remove interior faces.
- Normalize transform: character faces Blender -Y (front), upright on +Z, feet at z = 0, centered on x = 0,
  total height scaled to 0.50 m; apply all transforms.
- Reduce to ≤ 4,000 triangles with a Decimate (collapse) modifier, preserving the silhouette, then apply.
  Shade smooth + weighted normals.

## 2. Replace the texture with flat palette materials (so the app can recolor the fur)
Sample the base-color texture at each face center (UV lookup on the image pixels), then assign every face to the
NEAREST color of this palette (in Lab color space) and create these materials (Principled BSDF, metallic 0,
roughness 0.8, no textures), exact names:
- "Fur" #2F2F37, "FurAccent" #575760, "White" #FFFFFF, "Pink" #FFB3C7, "Eye" #24242C, "Sclera" #FFFFFF
  (white faces inside the eye region), "Horn" #F5E4B3 (dragon only).
Then smooth the assignment (a face whose 3 neighbors share another material switches to it) to remove speckles.
Remove the original texture and UV-less leftovers. Keep UVs.

## 3. Eyes for blinking
Find the two eye regions (connected faces with material "Eye" plus surrounding "Sclera" on the front of the head,
left and right of x = 0). Create bones eye.L / eye.R at the center of each region, weight those faces 100% to the
matching eye bone. Blinking / happy eyes will be done by scaling the eye bones (see clips), no shape keys needed.

## 4. Armature "Rig" (bone names EXACTLY, Blender .L/.R suffixes)
root (ground, feet center) → hips → spine → chest → neck → head
  head: eye.L, eye.R, jaw, ear.L, ear.R (dog floppy ears: ear.L → ear_02.L, ear.R → ear_02.R; dragon: no ear bones,
        horns are rigid on head)
  chest: shoulder.L → upper_arm.L → forearm.L → hand.L (+ .R); dragon: wing.L → wing_02.L → wing_03.L (+ .R)
hips: thigh.L → shin.L → foot.L (+ .R); tail_01 → … → tail_05 (cat 5, dog 3, dragon 5 + tail_tip)
Place bones AUTOMATICALLY from the mesh: use the bounding box and vertex slices (e.g. the head is the largest
blob above 55% height; arms are the side protrusions between 35–55% height; legs below 20%; tail = vertices behind
the body; dragon wings = thin parts on the back above the arms; ears = parts above the head top). Write the
resulting head/tail positions of every bone to bones_<pet>.json. If that JSON already exists when the script
starts, READ bone positions from it instead (so a human can fix misplaced bones and re-run).
Add Empty "GrabPoint" at the top of the head (parent: head) and Empty "BubbleAnchor" above the right side of the
head (parent: head).
Skin with automatic weights, then clean: head region rigid to head, eye faces only to eye bones, max 4 influences,
normalized. Check that raising upper_arm.R 140° does not drag the head or the body.

## 5. Animations (Actions, EXACT names, 30 fps, one NLA track per action; loops have identical first/last frame)
1. "Idle_Sit"  loop 72f: sitting, breathing (chest scale ±2%), tail sway ±12°, dragon wings slow flap ±10°.
2. "Stand"     loop 72f: standing on two legs, breathing, tail sway.
3. "Wave"      loop 24f: right arm raised high (~140°) waving, head tilt 8°, eyes "happy" (eye bones scale Z 0.15
   and move up 2 mm), dog: fast tail wag ±35°, dragon: fast wing flaps.
4. "Sleep"     loop 120f: sitting curled, head down and tilted, eyes closed (eye bones scale Z 0.1), slow breathing,
   ears/wings folded, tail around the feet.
5. "Alert"     loop 18f: standing, both arms raised high, small hop (hips +2 cm), ears up, dragon wings spread.
6. "Talk"      loop 27f: sitting, right arm high gesturing between ~105° and ~150°, head nod ±3°, eyes happy.
7. "Drag"      loop 30f: hanging from GrabPoint (top of head): legs dangle, both arms up, eyes happy; no big
   side swing (the app adds the pendulum swing itself).
8. "Hop"       one-shot 20f: small happy jump in place.
9. "Blink"     one-shot 6f: eye bones scale Z 1 → 0.1 → 1 (the app plays it randomly on top of other clips).
No root motion (root stays at the origin); vertical motion only on "hips".

## 6. Export glTF binary
One .glb per pet: Rig + Body + empties, all actions as separate animations, skinning, +Y up, apply modifiers,
no cameras/lights, NO Draco compression (export_draco_mesh_compression_enable=False: the app cannot decode
Draco inside a Chrome MV3 extension). Target ≤ 400 KB per file.

## 7. Code quality
Parameters at the top (palette, target height, triangle budget, frame counts). Clear functions per step. Runs
headless without errors on a fresh scene, deterministic. Comment the tricky parts (texture sampling, automatic bone
placement, weight cleanup, NLA setup for export).
```

---

## Sau khi có file .glb

Đưa 3 file `cat.glb`, `dog.glb`, `dragon.glb` vào `public/pets/` rồi build lại. **Không nén Draco** (extension MV3
không chạy được bộ giải nén Draco; script cũ có `export_draco_mesh_compression_enable=True` thì đổi thành `False`).
Pet Lab → Bản thử 3D → Mô hình "File GLB" sẽ báo clip / xương còn thiếu. Bộ nạp: `lib/pet3d/pet3d-glb.ts`. Phần nạp mô hình trong extension sẽ:
đổi màu vật liệu "Fur" / "FurAccent" theo cài đặt, chạy clip theo tư thế (crossfade giữa các clip), chớp mắt bằng
clip "Blink" (hoặc shape key "Blink" nếu không có clip), xoay đầu nhìn theo chuột bằng xương "head", và lấy "GrabPoint" làm điểm nắm khi kéo.
