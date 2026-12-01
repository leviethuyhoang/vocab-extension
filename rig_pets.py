#!/usr/bin/env python3
"""
rig_pets.py — Automated Blender 4.2+ rigging, palette conversion & animation pipeline
for chibi browser-extension mascots (Three.js).

Takes three raw image-to-3D textured meshes (cat_raw.glb, dog_raw.glb, dragon_raw.glb)
and converts each into a clean, lightweight, flat-palette, rigged and animated .glb
following the exact naming contract expected by the web app.

Run headless:
    blender -b -P rig_pets.py -- --in ./raw --out ./pets
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
from collections import Counter, deque
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Sequence, Set, Tuple

# Allow importing pure-Python helpers outside Blender for unit testing.
try:
    import bpy
    import bmesh
    from mathutils import Matrix, Quaternion, Vector
    from mathutils.kdtree import KDTree

    HAS_BPY = True
except ImportError:  # pragma: no cover - outside Blender
    bpy = None  # type: ignore[assignment]
    bmesh = None  # type: ignore[assignment]
    Matrix = Quaternion = Vector = KDTree = None  # type: ignore[assignment]
    HAS_BPY = False


# ==============================================================================
# 0. TOP-LEVEL PARAMETERS
# ==============================================================================

PETS: Tuple[str, ...] = ("cat", "dog", "dragon")

TARGET_HEIGHT: float = 0.50       # Total standing character height in meters (+Z up)
MERGE_DISTANCE: float = 0.0005    # Weld threshold in meters (0.5 mm on 0.50 m mesh)
MAX_TRIANGLES: int = 4000         # Strict triangle budget per pet
FPS: int = 30                     # Animation frame rate
MAX_INFLUENCES: int = 4           # Max bone weights per vertex for WebGL/Three.js
DRACO_LEVEL: int = 6              # Draco mesh compression level (0..10)

# Exact flat material palette (sRGB hex). "Sclera" shares #FFFFFF with "White"
# and is assigned specifically to white faces inside the left/right eye regions.
PALETTE_HEX: Dict[str, str] = {
    "Fur": "#2F2F37",
    "FurAccent": "#575760",
    "White": "#FFFFFF",
    "Pink": "#FFB3C7",
    "Eye": "#24242C",
    "Sclera": "#FFFFFF",
    "Horn": "#F5E4B3",  # dragon only
}

MATERIAL_ROUGHNESS: float = 0.8
MATERIAL_METALLIC: float = 0.0

# Exact animation clip names, frame counts (at 30 fps, frames 1..N), and loop flags.
ANIMATION_SPECS: Tuple[Tuple[str, int, bool], ...] = (
    ("Idle_Sit", 72, True),
    ("Stand", 72, True),
    ("Wave", 24, True),
    ("Sleep", 120, True),
    ("Alert", 18, True),
    ("Talk", 27, True),
    ("Drag", 30, True),
    ("Hop", 20, False),
    ("Blink", 6, False),
)


# ==============================================================================
# COLOR SPACE UTILITIES (sRGB <-> Linear <-> CIE L*a*b* D65)
# ==============================================================================

def hex_to_srgb(hex_str: str) -> Tuple[float, float, float]:
    """Convert '#RRGGBB' hex string to normalized sRGB floats in [0, 1]."""
    h = hex_str.lstrip("#")
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def srgb_channel_to_linear(c: float) -> float:
    """IEC 61966-2-1 sRGB to scene-linear transfer function."""
    c = max(0.0, min(1.0, c))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def linear_channel_to_srgb(c: float) -> float:
    """Scene-linear to IEC 61966-2-1 sRGB transfer function."""
    c = max(0.0, min(1.0, c))
    return 12.92 * c if c <= 0.0031308 else 1.055 * (c ** (1.0 / 2.4)) - 0.055


def srgb_to_linear_rgb(rgb: Tuple[float, float, float]) -> Tuple[float, float, float]:
    return (
        srgb_channel_to_linear(rgb[0]),
        srgb_channel_to_linear(rgb[1]),
        srgb_channel_to_linear(rgb[2]),
    )


def linear_rgb_to_lab(rgb_lin: Tuple[float, float, float]) -> Tuple[float, float, float]:
    """Convert scene-linear RGB (Rec.709 / sRGB primaries, D65 white) to CIE L*a*b*."""
    r, g, b = (max(0.0, min(1.0, v)) for v in rgb_lin)
    # Linear RGB -> CIE XYZ (D65)
    x = r * 0.4124564 + g * 0.3575761 + b * 0.1804375
    y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750
    z = r * 0.0193339 + g * 0.1191920 + b * 0.9503041

    # Normalize by D65 reference white
    xn, yn, zn = 0.95047, 1.00000, 1.08883

    def f(t: float) -> float:
        delta = 6.0 / 29.0
        return t ** (1.0 / 3.0) if t > delta ** 3 else (t / (3.0 * delta * delta)) + (4.0 / 29.0)

    fx, fy, fz = f(x / xn), f(y / yn), f(z / zn)
    L = 116.0 * fy - 16.0
    a = 500.0 * (fx - fy)
    b_val = 200.0 * (fy - fz)
    return (L, a, b_val)


def srgb_to_lab(rgb_srgb: Tuple[float, float, float]) -> Tuple[float, float, float]:
    return linear_rgb_to_lab(srgb_to_linear_rgb(rgb_srgb))


def lab_dist_sq(c1: Tuple[float, float, float], c2: Tuple[float, float, float]) -> float:
    return (c1[0] - c2[0]) ** 2 + (c1[1] - c2[1]) ** 2 + (c1[2] - c2[2]) ** 2


def material_names_for_pet(pet: str) -> List[str]:
    """Exact ordered material list for a pet."""
    names = ["Fur", "FurAccent", "White", "Pink", "Eye", "Sclera"]
    if pet == "dragon":
        names.append("Horn")
    return names


def build_lab_palette(pet: str) -> Dict[str, Tuple[float, float, float]]:
    """Precompute CIE Lab values for active base colors ('Sclera' is separated geometrically)."""
    keys = ["Fur", "FurAccent", "White", "Pink", "Eye"]
    if pet == "dragon":
        keys.append("Horn")
    return {k: srgb_to_lab(hex_to_srgb(PALETTE_HEX[k])) for k in keys}


def nearest_palette_color_lab(
    sample_lab: Tuple[float, float, float],
    palette_lab: Dict[str, Tuple[float, float, float]],
    allow_eye: bool = True,
) -> str:
    """Return the nearest palette key in CIE Lab space."""
    best_name = "Fur"
    best_d2 = float("inf")
    for name, ref_lab in palette_lab.items():
        if name == "Eye" and not allow_eye:
            continue
        d2 = lab_dist_sq(sample_lab, ref_lab)
        if d2 < best_d2:
            best_d2 = d2
            best_name = name
    return best_name


def smooth_face_materials(
    assignments: List[str],
    face_neighbors: List[List[int]],
    passes: int = 2,
) -> List[str]:
    """
    Despeckle face material assignments: a face whose >= 3 neighbors share another
    material switches to that material. Deterministic synchronous updates.
    """
    current = list(assignments)
    for _ in range(passes):
        updated = list(current)
        changed = False
        for f_idx, nbrs in enumerate(face_neighbors):
            if not nbrs:
                continue
            counts = Counter(current[n] for n in nbrs)
            # Deterministic tie-breaking: highest count first, then alphabetical material name.
            top_mat, top_count = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[0]
            threshold = 3 if len(nbrs) >= 3 else len(nbrs)
            if top_mat != current[f_idx] and top_count >= threshold and threshold > 0:
                updated[f_idx] = top_mat
                changed = True
        current = updated
        if not changed:
            break
    return current


# ==============================================================================
# 1. IMPORT, CLEAN, NORMALIZE & DECIMATE
# ==============================================================================

def reset_scene() -> None:
    """Start from a completely clean, deterministic Blender scene at 30 fps."""
    if bpy.context.active_object and bpy.context.active_object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")

    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)

    for block_collection in (
        bpy.data.meshes,
        bpy.data.armatures,
        bpy.data.materials,
        bpy.data.images,
        bpy.data.actions,
        bpy.data.cameras,
        bpy.data.lights,
        bpy.data.node_groups,
    ):
        for block in list(block_collection):
            if block.users == 0:
                block_collection.remove(block)

    try:
        bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
    except Exception:
        pass

    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.render.fps_base = 1.0
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    scene.frame_start = 1
    scene.frame_set(1)


def count_mesh_triangles(mesh: "bpy.types.Mesh") -> int:
    return sum(max(0, len(poly.vertices) - 2) for poly in mesh.polygons)


def set_active_only(obj: "bpy.types.Object") -> None:
    if bpy.context.active_object and bpy.context.active_object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def _detect_cardinal_yaw_to_minus_y(obj: "bpy.types.Object") -> float:
    """
    Confirm or fix cardinal Z rotation (0, 90, 180, -90 deg) so the character's
    bilateral symmetry axis is X and its front (white muzzle/belly + nose) faces -Y,
    while the tail protrudes toward +Y. Defaults to 0 deg when already facing -Y.
    """
    mesh = obj.data
    if len(mesh.vertices) < 20:
        return 0.0

    coords = [v.co.copy() for v in mesh.vertices]
    zs = [c.z for c in coords]
    z_min, z_max = min(zs), max(zs)
    h = max(1e-5, z_max - z_min)

    # Evaluate bilateral reflection symmetry on upper body/head/arms (z in 25%..95% H)
    upper = [c for c in coords if (z_min + 0.25 * h) <= c.z <= (z_min + 0.95 * h)]
    if len(upper) < 20:
        upper = coords

    cx = 0.5 * (min(c.x for c in upper) + max(c.x for c in upper))
    cy = 0.5 * (min(c.y for c in upper) + max(c.y for c in upper))

    kd = KDTree(len(upper))
    for i, c in enumerate(upper):
        kd.insert(c, i)
    kd.balance()

    # Median mirror error across X=cx vs Y=cy (median ignores asymmetric tail curl)
    stride = max(1, len(upper) // 400)
    err_x: List[float] = []
    err_y: List[float] = []
    for c in upper[::stride]:
        _, _, dx = kd.find(Vector((2.0 * cx - c.x, c.y, c.z)))
        _, _, dy = kd.find(Vector((c.x, 2.0 * cy - c.y, c.z)))
        err_x.append(dx)
        err_y.append(dy)
    err_x.sort()
    err_y.sort()
    med_x = err_x[len(err_x) // 2]
    med_y = err_y[len(err_y) // 2]

    # Only swap X/Y by +-90 deg if Y symmetry is dramatically better than X symmetry
    swap_xy = med_y < med_x * 0.60

    # Determine front vs back along the forward candidate axis:
    # In our pets, the tail protrudes furthest behind in the lower-back band (15%..60% H).
    mid_band = [c for c in coords if (z_min + 0.15 * h) <= c.z <= (z_min + 0.60 * h)] or coords
    foot_band = [c for c in coords if c.z <= (z_min + 0.08 * h)] or coords

    if not swap_xy:
        foot_cy = sum(c.y for c in foot_band) / len(foot_band)
        max_pos_y = max(c.y - foot_cy for c in mid_band)
        max_neg_y = max(foot_cy - c.y for c in mid_band)
        # If tail clearly extends toward -Y instead of +Y, flip 180 deg; otherwise keep 0 deg.
        return math.pi if max_neg_y > max_pos_y * 1.25 else 0.0
    else:
        foot_cx = sum(c.x for c in foot_band) / len(foot_band)
        max_pos_x = max(c.x - foot_cx for c in mid_band)
        max_neg_x = max(foot_cx - c.x for c in mid_band)
        # Rotate around +Z so tail ends up at +Y and front ends up at -Y.
        # Rz(+90 deg): (+X -> +Y, -X -> -Y); Rz(-90 deg): (-X -> +Y, +X -> -Y).
        return (math.pi * 0.5) if max_pos_x >= max_neg_x else (-math.pi * 0.5)


def normalize_mesh_transform(obj: "bpy.types.Object", target_height: float = TARGET_HEIGHT) -> None:
    """
    Orient character to face Blender -Y with +Z up, scale height to 0.50 m,
    place feet at z = 0, center bilaterally on x = 0, and center feet on y = 0.
    """
    set_active_only(obj)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    yaw = _detect_cardinal_yaw_to_minus_y(obj)
    if abs(yaw) > 1e-4:
        obj.rotation_euler = (0.0, 0.0, yaw)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    verts = obj.data.vertices
    zs = [v.co.z for v in verts]
    z_min, z_max = min(zs), max(zs)
    cur_h = max(1e-6, z_max - z_min)
    scale_factor = target_height / cur_h

    obj.scale = (scale_factor, scale_factor, scale_factor)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # Re-read scaled vertices to place feet at z = 0 and center root at feet center (0, 0, 0)
    verts = obj.data.vertices
    z_min = min(v.co.z for v in verts)

    # Center X using feet + head cranium (avoids side-curled tail skewing x = 0)
    core_x = [v.co.x for v in verts if v.co.z <= 0.12 * target_height or v.co.z >= 0.62 * target_height]
    if not core_x:
        core_x = [v.co.x for v in verts]
    center_x = 0.5 * (min(core_x) + max(core_x))

    # Center Y on the feet contact patch so 'root' at (0, 0, 0) is exact feet center
    feet_y = [v.co.y for v in verts if (v.co.z - z_min) <= 0.05 * target_height]
    if not feet_y:
        feet_y = [v.co.y for v in verts]
    center_y = 0.5 * (min(feet_y) + max(feet_y))

    obj.location = (-center_x, -center_y, -z_min)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def clean_mesh_geometry(obj: "bpy.types.Object", merge_dist: float = MERGE_DISTANCE) -> None:
    """
    Merge vertices by distance, remove interior faces and loose geometry,
    and recalculate normals pointing outside.
    """
    set_active_only(obj)

    # 1. Weld close vertices & drop degenerate/loose elements in BMesh (preserves UVs)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=merge_dist)

    loose_faces = [f for f in bm.faces if f.calc_area() < 1e-11]
    if loose_faces:
        bmesh.ops.delete(bm, geom=loose_faces, context="FACES")

    loose_edges = [e for e in bm.edges if len(e.link_faces) == 0]
    if loose_edges:
        bmesh.ops.delete(bm, geom=loose_edges, context="EDGES")

    loose_verts = [v for v in bm.verts if len(v.link_edges) == 0]
    if loose_verts:
        bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()

    # 2. Remove interior faces + any residual loose geometry via Edit Mode operators
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_mode(type="FACE")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.mesh.select_interior_faces()
    bpy.ops.mesh.delete(type="FACE")

    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.delete_loose(use_verts=True, use_edges=True, use_faces=False)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.data.update()


def decimate_and_smooth(obj: "bpy.types.Object", max_tris: int = MAX_TRIANGLES) -> None:
    """
    Reduce mesh to <= max_tris using Decimate (COLLAPSE), then apply smooth shading
    and Weighted Normals.
    """
    set_active_only(obj)

    # Collapse decimation (up to 3 passes in case UV seam boundaries resist exact ratio)
    for attempt in range(3):
        tris = count_mesh_triangles(obj.data)
        if tris <= max_tris:
            break
        margin = 16 + attempt * 25
        target = max(100, max_tris - margin)
        ratio = max(0.01, min(0.99, target / float(tris)))
        dec = obj.modifiers.new(name="DecimateCollapse", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = ratio
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=dec.name)

    # Guarantee triangulated topology is strictly <= max_tris
    if count_mesh_triangles(obj.data) > max_tris:
        dec = obj.modifiers.new(name="DecimateFinal", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = (max_tris - 32) / float(count_mesh_triangles(obj.data))
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=dec.name)

    apply_smooth_and_weighted_normals(obj)


def apply_smooth_and_weighted_normals(obj: "bpy.types.Object") -> None:
    """Shade smooth all polygons and apply Weighted Normals (Blender 4.2+ safe)."""
    set_active_only(obj)
    n_polys = len(obj.data.polygons)
    if n_polys > 0:
        obj.data.polygons.foreach_set("use_smooth", [True] * n_polys)

    wn = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA_WITH_ANGLE"
    wn.weight = 50
    wn.keep_sharp = True
    bpy.ops.object.modifier_apply(modifier=wn.name)
    obj.data.update()


def import_and_clean(raw_glb_path: Path) -> "bpy.types.Object":
    """Step 1: Fresh scene, import <pet>_raw.glb, join into 'Body', clean, normalize & decimate."""
    reset_scene()
    bpy.ops.import_scene.gltf(filepath=str(raw_glb_path))

    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not mesh_objs:
        raise RuntimeError(f"No mesh objects found in {raw_glb_path}")

    # Clear parenting while preserving world transforms, then remove non-mesh nodes
    bpy.ops.object.select_all(action="DESELECT")
    for o in mesh_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = mesh_objs[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")

    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    bpy.ops.object.select_all(action="DESELECT")
    for o in mesh_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = mesh_objs[0]
    if len(mesh_objs) > 1:
        bpy.ops.object.join()

    body = bpy.context.view_layer.objects.active
    body.name = "Body"
    body.data.name = "Body"

    # Normalize to 0.50 m first so MERGE_DISTANCE (0.0005 m) is invariant to raw export units,
    # then clean geometry and re-lock exact ground/center bounds before decimating.
    normalize_mesh_transform(body, TARGET_HEIGHT)
    clean_mesh_geometry(body, MERGE_DISTANCE)
    normalize_mesh_transform(body, TARGET_HEIGHT)
    decimate_and_smooth(body, MAX_TRIANGLES)
    return body


# ==============================================================================
# 2. TEXTURE SAMPLING -> CIE LAB PALETTE MATERIALS & EYE/SCLERA SEGMENTATION
# ==============================================================================

class ImageSampler:
    """
    Fast in-memory pixel sampler for a Blender Image datablock.
    Handles Blender's color management semantics:
      - Non-float 8-bit images (img.is_float == False) expose byte/255 values in the
        image's configured colorspace (typically 'sRGB').
      - Float buffers (img.is_float == True) expose scene-linear values.
    """

    def __init__(self, img: "bpy.types.Image") -> None:
        self.width: int = max(1, img.size[0])
        self.height: int = max(1, img.size[1])
        self.is_float: bool = bool(getattr(img, "is_float", False))
        cs_name = getattr(img.colorspace_settings, "name", "sRGB") if img.colorspace_settings else "sRGB"
        self.is_srgb_encoded: bool = (not self.is_float) and ("srgb" in cs_name.lower())
        buf = [0.0] * (self.width * self.height * 4)
        img.pixels.foreach_get(buf)
        self.pixels: List[float] = buf

    def sample_lab(self, u: float, v: float) -> Tuple[float, float, float]:
        """Bilinear UV lookup (with REPEAT wrap) converted to CIE L*a*b*."""
        u_wrap = u % 1.0
        v_wrap = v % 1.0
        fx = u_wrap * self.width - 0.5
        fy = v_wrap * self.height - 0.5
        x0 = int(math.floor(fx))
        y0 = int(math.floor(fy))
        tx = fx - x0
        ty = fy - y0

        w, h = self.width, self.height
        x0_i, x1_i = x0 % w, (x0 + 1) % w
        y0_i, y1_i = y0 % h, (y0 + 1) % h

        p = self.pixels
        i00 = (y0_i * w + x0_i) * 4
        i10 = (y0_i * w + x1_i) * 4
        i01 = (y1_i * w + x0_i) * 4
        i11 = (y1_i * w + x1_i) * 4

        w00 = (1.0 - tx) * (1.0 - ty)
        w10 = tx * (1.0 - ty)
        w01 = (1.0 - tx) * ty
        w11 = tx * ty

        r = p[i00] * w00 + p[i10] * w10 + p[i01] * w01 + p[i11] * w11
        g = p[i00 + 1] * w00 + p[i10 + 1] * w10 + p[i01 + 1] * w01 + p[i11 + 1] * w11
        b = p[i00 + 2] * w00 + p[i10 + 2] * w10 + p[i01 + 2] * w01 + p[i11 + 2] * w11

        if self.is_srgb_encoded:
            return srgb_to_lab((r, g, b))
        return linear_rgb_to_lab((r, g, b))


def _find_base_color_source_for_material(
    mat: Optional["bpy.types.Material"],
) -> Tuple[Optional[ImageSampler], Tuple[float, float, float]]:
    """
    Extract an ImageSampler (if textured) or fallback linear RGB base color from an
    imported glTF material's shader graph.
    """
    default_lin = srgb_to_linear_rgb(hex_to_srgb(PALETTE_HEX["Fur"]))
    if mat is None:
        return None, default_lin

    if mat.use_nodes and mat.node_tree:
        nodes = mat.node_tree.nodes
        principled = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
        if principled and "Base Color" in principled.inputs:
            sock = principled.inputs["Base Color"]
            # Breadth-first trace upstream from Base Color socket to find TEX_IMAGE
            visited = set()
            queue = deque([sock])
            while queue:
                cur_sock = queue.popleft()
                for link in cur_sock.links:
                    fn = link.from_node
                    if fn in visited:
                        continue
                    visited.add(fn)
                    if fn.type == "TEX_IMAGE" and getattr(fn, "image", None) is not None:
                        if fn.image.size[0] > 0 and fn.image.size[1] > 0:
                            return ImageSampler(fn.image), default_lin
                    for in_sock in fn.inputs:
                        if in_sock.is_linked:
                            queue.append(in_sock)
            c = sock.default_value
            default_lin = (float(c[0]), float(c[1]), float(c[2]))

        # Secondary check: any TEX_IMAGE node with pixel data in this material
        for n in nodes:
            if n.type == "TEX_IMAGE" and getattr(n, "image", None) is not None:
                if n.image.size[0] > 0 and n.image.size[1] > 0:
                    return ImageSampler(n.image), default_lin
    else:
        c = mat.diffuse_color
        default_lin = (float(c[0]), float(c[1]), float(c[2]))

    return None, default_lin


def _build_face_adjacency(mesh: "bpy.types.Mesh") -> List[List[int]]:
    """Build edge-adjacent face neighbor lists for every polygon."""
    edge_to_faces: Dict[Tuple[int, int], List[int]] = {}
    for p_idx, poly in enumerate(mesh.polygons):
        verts = poly.vertices
        n = len(verts)
        for i in range(n):
            a, b = verts[i], verts[(i + 1) % n]
            key = (a, b) if a < b else (b, a)
            edge_to_faces.setdefault(key, []).append(p_idx)

    neighbors: List[Set[int]] = [set() for _ in range(len(mesh.polygons))]
    for f_list in edge_to_faces.values():
        if len(f_list) > 1:
            for f_a in f_list:
                for f_b in f_list:
                    if f_a != f_b:
                        neighbors[f_a].add(f_b)
    return [sorted(s) for s in neighbors]


def _segment_eyes_and_sclera(
    mesh: "bpy.types.Mesh",
    assignments: List[str],
    face_labs: List[Tuple[float, float, float]],
    face_neighbors: List[List[int]],
) -> Tuple[Set[int], Set[int], "Vector", "Vector"]:
    """
    Step 2 + Step 3 bridge:
      - Locate left (+X) and right (-X) eye pupil regions on the front of the head.
      - Reclassify surrounding/enclosed 'White' faces inside each eye's oval radius
        (excluding the central muzzle around x = 0) to 'Sclera'.
      - Return (eye_faces_L, eye_faces_R, eye_center_L, eye_center_R).
    """
    polys = mesh.polygons
    verts = mesh.vertices
    h = TARGET_HEIGHT

    head_front_z_min = 0.50 * h
    head_front_z_max = 0.86 * h
    head_verts = [v.co for v in verts if v.co.z >= head_front_z_min]
    head_cy = (
        0.5 * (min(c.y for c in head_verts) + max(c.y for c in head_verts))
        if head_verts
        else 0.0
    )

    face_centers = [p.center.copy() for p in polys]
    face_areas = [p.area for p in polys]

    def find_eye_pupil_cluster(side_sign: float) -> Set[int]:
        """Find the primary 'Eye' connected component on +X (side_sign=+1) or -X (side_sign=-1)."""
        candidates: Set[int] = set()
        for idx, mat_name in enumerate(assignments):
            if mat_name != "Eye":
                continue
            c = face_centers[idx]
            nrm = polys[idx].normal
            # Must sit on the lateral front face of the head (avoid central nose/mouth at x ~ 0)
            if (
                side_sign * c.x > 0.018
                and head_front_z_min <= c.z <= head_front_z_max
                and c.y < head_cy + 0.015
                and nrm.y < -0.10
            ):
                candidates.add(idx)

        # Fallback if baked lighting shifted pupil slightly toward '#2F2F37' Fur:
        # look for dark faces bordered by White sclera on the upper front cheek/eye zone.
        if not candidates:
            white_set = {i for i, m in enumerate(assignments) if m == "White"}
            dark_bordered: List[Tuple[float, int]] = []
            for idx in range(len(polys)):
                c = face_centers[idx]
                if not (
                    side_sign * c.x > 0.024
                    and (0.55 * h) <= c.z <= (0.82 * h)
                    and c.y < head_cy - 0.01
                    and polys[idx].normal.y < -0.20
                ):
                    continue
                if assignments[idx] in ("Fur", "Eye", "FurAccent") and face_labs[idx][0] < 32.0:
                    touches_white = any(nb in white_set for nb in face_neighbors[idx])
                    dark_bordered.append((face_labs[idx][0] - (8.0 if touches_white else 0.0), idx))
            if dark_bordered:
                dark_bordered.sort()
                seed = dark_bordered[0][1]
                seed_c = face_centers[seed]
                for _, idx in dark_bordered:
                    if (face_centers[idx] - seed_c).length <= 0.026:
                        assignments[idx] = "Eye"
                        candidates.add(idx)

        if not candidates:
            return set()

        # Connected components among candidate 'Eye' faces; pick largest front-facing eye blob
        visited: Set[int] = set()
        best_comp: Set[int] = set()
        best_score = -1.0
        for start in sorted(candidates):
            if start in visited:
                continue
            comp: Set[int] = set()
            q = deque([start])
            visited.add(start)
            while q:
                cur = q.popleft()
                comp.add(cur)
                for nb in face_neighbors[cur]:
                    if nb in candidates and nb not in visited:
                        visited.add(nb)
                        q.append(nb)
            area = sum(face_areas[i] for i in comp)
            mean_x = sum(abs(face_centers[i].x) for i in comp) / len(comp)
            # Score favors substantial lateral eye blobs over tiny whisker specks
            score = area * (1.0 + 4.0 * min(mean_x, 0.08))
            if score > best_score:
                best_score = score
                best_comp = comp
        return best_comp

    pupil_L = find_eye_pupil_cluster(+1.0)
    pupil_R = find_eye_pupil_cluster(-1.0)

    def grow_sclera_around_pupil(pupil: Set[int], side_sign: float) -> Tuple[Set[int], "Vector"]:
        if not pupil:
            # Geometric fallback on front of head if raw mesh had unpainted eyes
            fallback = Vector((side_sign * 0.048, head_cy - 0.085, 0.66 * h))
            near = {
                i
                for i, c in enumerate(face_centers)
                if (c - fallback).length <= 0.020 and polys[i].normal.y < -0.2
            }
            for i in near:
                assignments[i] = "Eye"
            return near, fallback

        tot_area = sum(face_areas[i] for i in pupil) or 1.0
        pupil_center = sum((face_centers[i] * face_areas[i] for i in pupil), Vector((0.0, 0.0, 0.0))) / tot_area
        pupil_rad = max(0.012, max((face_centers[i] - pupil_center).length for i in pupil))
        max_sclera_rad = min(0.042, pupil_rad * 1.85)

        # Flood-fill White faces touching the pupil (highlight dot inside + sclera ring outside),
        # bounded strictly by max_sclera_rad and |x| > 0.016 so the central muzzle stays 'White'.
        sclera: Set[int] = set()
        q = deque(sorted(pupil))
        seen = set(pupil)
        while q:
            cur = q.popleft()
            for nb in face_neighbors[cur]:
                if nb in seen:
                    continue
                seen.add(nb)
                if assignments[nb] == "White":
                    c = face_centers[nb]
                    if (
                        side_sign * c.x > 0.015
                        and (c - pupil_center).length <= max_sclera_rad
                        and polys[nb].normal.y < -0.05
                    ):
                        sclera.add(nb)
                        q.append(nb)

        for idx in sclera:
            assignments[idx] = "Sclera"

        region = pupil | sclera
        reg_area = sum(face_areas[i] for i in region) or 1.0
        reg_center = sum((face_centers[i] * face_areas[i] for i in region), Vector((0.0, 0.0, 0.0))) / reg_area
        return region, reg_center

    region_L, center_L = grow_sclera_around_pupil(pupil_L, +1.0)
    region_R, center_R = grow_sclera_around_pupil(pupil_R, -1.0)
    return region_L, region_R, center_L, center_R


def create_palette_material(name: str, hex_color: str) -> "bpy.types.Material":
    """Create a flat Principled BSDF material (metallic 0, roughness 0.8, no textures)."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out_node = nt.nodes.new(type="ShaderNodeOutputMaterial")
    out_node.location = (260, 0)

    bsdf = nt.nodes.new(type="ShaderNodeBsdfPrincipled")
    bsdf.location = (0, 0)
    r_lin, g_lin, b_lin = srgb_to_linear_rgb(hex_to_srgb(hex_color))
    bsdf.inputs["Base Color"].default_value = (r_lin, g_lin, b_lin, 1.0)
    bsdf.inputs["Metallic"].default_value = MATERIAL_METALLIC
    bsdf.inputs["Roughness"].default_value = MATERIAL_ROUGHNESS
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.25

    nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])
    mat.diffuse_color = (r_lin, g_lin, b_lin, 1.0)
    mat.metallic = MATERIAL_METALLIC
    mat.roughness = MATERIAL_ROUGHNESS
    return mat


def replace_textures_with_palette(
    body: "bpy.types.Object",
    pet: str,
) -> Tuple[Set[int], Set[int], "Vector", "Vector"]:
    """
    Step 2: Sample base-color texture at each face UV center, map to nearest palette
    material in CIE Lab space, despeckle, separate 'Sclera' around both eyes,
    strip original textures/materials while keeping UVs.
    """
    mesh = body.data
    polys = mesh.polygons

    # Cache sampler per imported material slot
    slot_samplers: List[Tuple[Optional[ImageSampler], Tuple[float, float, float]]] = []
    for slot in body.material_slots:
        slot_samplers.append(_find_base_color_source_for_material(slot.material))

    # Fallback sampler from any loaded image if material slots were empty
    fallback_sampler: Optional[ImageSampler] = None
    if not any(s[0] is not None for s in slot_samplers):
        for img in bpy.data.images:
            if img.name not in ("Render Result", "Viewer Node") and img.size[0] > 0 and img.size[1] > 0:
                fallback_sampler = ImageSampler(img)
                break

    # Ensure at least one UV map exists (keep active UV map, drop extra leftover UV layers)
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    active_uv = mesh.uv_layers.active or mesh.uv_layers[0]
    for uv_layer in list(mesh.uv_layers):
        if uv_layer != active_uv:
            mesh.uv_layers.remove(uv_layer)
    active_uv = mesh.uv_layers[0]

    # Optional fallback to vertex color attribute if mesh had no image texture at all
    vcol_layer = mesh.color_attributes.active_color if hasattr(mesh, "color_attributes") else None

    palette_lab = build_lab_palette(pet)
    verts = mesh.vertices
    head_front_z = 0.48 * TARGET_HEIGHT
    head_ys = [v.co.y for v in verts if v.co.z >= head_front_z]
    head_mid_y = 0.5 * (min(head_ys) + max(head_ys)) if head_ys else 0.0

    face_labs: List[Tuple[float, float, float]] = []
    raw_assignments: List[str] = []

    uv_data = active_uv.data
    for poly in polys:
        # Compute UV centroid of the face
        n_loops = len(poly.loop_indices)
        u_sum = 0.0
        v_sum = 0.0
        for l_idx in poly.loop_indices:
            uv = uv_data[l_idx].uv
            u_sum += uv.x
            v_sum += uv.y
        u_center = u_sum / n_loops
        v_center = v_sum / n_loops

        sampler: Optional[ImageSampler] = None
        fallback_lin = srgb_to_linear_rgb(hex_to_srgb(PALETTE_HEX["Fur"]))
        if 0 <= poly.material_index < len(slot_samplers):
            sampler, fallback_lin = slot_samplers[poly.material_index]
        if sampler is None:
            sampler = fallback_sampler

        if sampler is not None:
            sample_lab = sampler.sample_lab(u_center, v_center)
        elif vcol_layer is not None and vcol_layer.domain == "CORNER":
            rc = gc = bc = 0.0
            for l_idx in poly.loop_indices:
                col = vcol_layer.data[l_idx].color
                rc += col[0]
                gc += col[1]
                bc += col[2]
            sample_lab = linear_rgb_to_lab((rc / n_loops, gc / n_loops, bc / n_loops))
        elif vcol_layer is not None and vcol_layer.domain == "POINT":
            rc = gc = bc = 0.0
            for v_idx in poly.vertices:
                col = vcol_layer.data[v_idx].color
                rc += col[0]
                gc += col[1]
                bc += col[2]
            sample_lab = linear_rgb_to_lab((rc / n_loops, gc / n_loops, bc / n_loops))
        else:
            sample_lab = linear_rgb_to_lab(fallback_lin)

        face_labs.append(sample_lab)

        # Only faces on the front hemisphere of the head can be 'Eye' (#24242C);
        # dark AO shadows under feet/crotch/tail map cleanly to 'Fur' (#2F2F37).
        fc = poly.center
        on_front_head = (fc.z >= head_front_z) and (fc.y <= head_mid_y + 0.025)
        raw_assignments.append(nearest_palette_color_lab(sample_lab, palette_lab, allow_eye=on_front_head))

    # Smooth speckles: a face whose 3 neighbors share another material switches to it
    neighbors = _build_face_adjacency(mesh)
    smoothed = smooth_face_materials(raw_assignments, neighbors, passes=2)

    # Identify eye regions & assign 'Sclera' to white faces inside left/right eye regions
    eye_faces_L, eye_faces_R, eye_center_L, eye_center_R = _segment_eyes_and_sclera(
        mesh, smoothed, face_labs, neighbors
    )

    # Replace object material slots with clean flat Principled BSDF palette materials
    old_mats = [m for m in bpy.data.materials]
    mesh.materials.clear()

    mat_names = material_names_for_pet(pet)
    mat_index_by_name: Dict[str, int] = {}
    for idx, m_name in enumerate(mat_names):
        mat = create_palette_material(m_name, PALETTE_HEX[m_name])
        mesh.materials.append(mat)
        mat_index_by_name[m_name] = idx

    for p_idx, poly in enumerate(polys):
        mat_name = smoothed[p_idx]
        if mat_name not in mat_index_by_name:
            mat_name = "Fur"
        poly.material_index = mat_index_by_name[mat_name]

    # Strip leftover imported materials, vertex color attributes, and all texture images (keep UVs)
    if hasattr(mesh, "color_attributes"):
        for attr in list(mesh.color_attributes):
            mesh.color_attributes.remove(attr)

    for m in old_mats:
        if m.name not in mat_index_by_name and m.users == 0:
            bpy.data.materials.remove(m)
    for img in list(bpy.data.images):
        bpy.data.images.remove(img)

    # Refresh custom weighted normals after material slot reassignment
    apply_smooth_and_weighted_normals(body)

    return eye_faces_L, eye_faces_R, eye_center_L, eye_center_R


# ==============================================================================
# 3 & 4. AUTOMATIC BONE PLACEMENT, JSON I/O, RIGGING & WEIGHT CLEANUP
# ==============================================================================

def canonical_bone_parents(pet: str) -> List[Tuple[str, Optional[str]]]:
    """Return the exact ordered (bone_name, parent_name) contract for each pet."""
    bones: List[Tuple[str, Optional[str]]] = [
        ("root", None),
        ("hips", "root"),
        ("spine", "hips"),
        ("chest", "spine"),
        ("neck", "chest"),
        ("head", "neck"),
        ("eye.L", "head"),
        ("eye.R", "head"),
        ("jaw", "head"),
    ]
    if pet == "cat":
        bones.extend([
            ("ear.L", "head"),
            ("ear.R", "head"),
        ])
    elif pet == "dog":
        bones.extend([
            ("ear.L", "head"),
            ("ear_02.L", "ear.L"),
            ("ear.R", "head"),
            ("ear_02.R", "ear.R"),
        ])
    # dragon: no ear bones (horns are rigid on head)

    bones.extend([
        ("shoulder.L", "chest"),
        ("upper_arm.L", "shoulder.L"),
        ("forearm.L", "upper_arm.L"),
        ("hand.L", "forearm.L"),
        ("shoulder.R", "chest"),
        ("upper_arm.R", "shoulder.R"),
        ("forearm.R", "upper_arm.R"),
        ("hand.R", "forearm.R"),
    ])

    if pet == "dragon":
        bones.extend([
            ("wing.L", "chest"),
            ("wing_02.L", "wing.L"),
            ("wing_03.L", "wing_02.L"),
            ("wing.R", "chest"),
            ("wing_02.R", "wing.R"),
            ("wing_03.R", "wing_02.R"),
        ])

    bones.extend([
        ("thigh.L", "hips"),
        ("shin.L", "thigh.L"),
        ("foot.L", "shin.L"),
        ("thigh.R", "hips"),
        ("shin.R", "thigh.R"),
        ("foot.R", "shin.R"),
    ])

    tail_count = 3 if pet == "dog" else 5
    prev = "hips"
    for i in range(1, tail_count + 1):
        bname = f"tail_{i:02d}"
        bones.append((bname, prev))
        prev = bname
    if pet == "dragon":
        bones.append(("tail_tip", prev))

    return bones


def _percentile(sorted_vals: Sequence[float], q: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return sorted_vals[0]
    pos = max(0.0, min(1.0, q)) * (len(sorted_vals) - 1)
    lo = int(math.floor(pos))
    hi = min(len(sorted_vals) - 1, lo + 1)
    t = pos - lo
    return sorted_vals[lo] * (1.0 - t) + sorted_vals[hi] * t


def _lerp3(
    a: Tuple[float, float, float],
    b: Tuple[float, float, float],
    t: float,
) -> Tuple[float, float, float]:
    return (
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    )


def _dist3(a: Tuple[float, float, float], b: Tuple[float, float, float]) -> float:
    return math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2)


def _trace_tail_polyline(
    tail_pts: List[Tuple[float, float, float]],
    base_pt: Tuple[float, float, float],
    num_segments: int,
) -> List[Tuple[float, float, float]]:
    """
    Trace an ordered centerline through rear tail vertices from base_pt to the
    curled tip so curved cat/dragon tails get smooth, centered chains.
    """
    if len(tail_pts) < 6:
        # Clean default curved tail behind torso (+Y, curling +Z)
        return [
            _lerp3(base_pt, (0.0, base_pt[1] + 0.12, base_pt[2] + 0.09), i / num_segments)
            for i in range(num_segments + 1)
        ]

    # Step through tail cloud using greedy local-neighborhood centroids from base to tip
    remaining = list(tail_pts)
    waypoints: List[Tuple[float, float, float]] = [base_pt]
    cur = base_pt
    step_radius = 0.032

    for _ in range(24):
        near = [p for p in remaining if _dist3(p, cur) <= step_radius]
        if not near:
            # Jump to nearest unvisited tail vertex if within reasonable gap
            nearest = min(remaining, key=lambda p: _dist3(p, cur))
            if _dist3(nearest, cur) > 0.065:
                break
            near = [p for p in remaining if _dist3(p, nearest) <= step_radius]
        cx = sum(p[0] for p in near) / len(near)
        cy = sum(p[1] for p in near) / len(near)
        cz = sum(p[2] for p in near) / len(near)
        nxt = (cx, cy, cz)
        if _dist3(nxt, cur) > 0.004:
            waypoints.append(nxt)
        near_set = set(near)
        remaining = [p for p in remaining if p not in near_set]
        cur = nxt
        if not remaining:
            break

    if len(waypoints) < 2:
        furthest = max(tail_pts, key=lambda p: _dist3(p, base_pt))
        waypoints = [base_pt, furthest]

    # Resample waypoints at uniform arc-length intervals (num_segments + 1 joints)
    cum_len = [0.0]
    for i in range(1, len(waypoints)):
        cum_len.append(cum_len[-1] + _dist3(waypoints[i - 1], waypoints[i]))
    total_len = max(1e-5, cum_len[-1])

    resampled: List[Tuple[float, float, float]] = [waypoints[0]]
    for s in range(1, num_segments):
        target_d = total_len * (s / float(num_segments))
        seg_idx = 0
        while seg_idx + 1 < len(cum_len) - 1 and cum_len[seg_idx + 1] < target_d:
            seg_idx += 1
        d0, d1 = cum_len[seg_idx], cum_len[seg_idx + 1]
        t = (target_d - d0) / max(1e-6, d1 - d0)
        resampled.append(_lerp3(waypoints[seg_idx], waypoints[seg_idx + 1], t))
    resampled.append(waypoints[-1])
    return resampled


def compute_auto_bone_layout(
    verts_xyz: Sequence[Tuple[float, float, float]],
    pet: str,
    eye_center_L: Tuple[float, float, float],
    eye_center_R: Tuple[float, float, float],
    accent_verts_xyz: Optional[Sequence[Tuple[float, float, float]]] = None,
) -> Dict[str, object]:
    """
    Place all bones automatically from normalized 0.50 m mesh slices:
      - Head: largest blob above ~55% height
      - Arms: lateral protrusions between 35-55% height
      - Legs: left/right columns below ~20% height
      - Tail: rear protrusion (+Y) behind lower torso
      - Dragon wings: thin lateral/rear parts on upper back above arms
      - Ears: cat pointed tips above cranium; dog floppy lobes hanging beside head
    Returns a JSON-serializable dict with 'bones' and 'empties'.
    """
    h = TARGET_HEIGHT
    accent_pts = list(accent_verts_xyz or [])

    # 1. Neck waist detection between 46% and 62% height
    best_neck_z = 0.54 * h
    min_waist_width = float("inf")
    for i in range(16):
        z0 = (0.46 + i * 0.01) * h
        z1 = z0 + 0.015 * h
        ring_x = sorted(abs(p[0]) for p in verts_xyz if z0 <= p[2] <= z1 and abs(p[1]) < 0.09)
        if len(ring_x) >= 8:
            w = _percentile(ring_x, 0.75)
            if w < min_waist_width:
                min_waist_width = w
                best_neck_z = 0.5 * (z0 + z1)
    neck_z = max(0.48 * h, min(0.60 * h, best_neck_z))

    # 2. Crotch / hips height (lowest z near x = 0 between legs, around 16-25% H)
    crotch_candidates = [
        p[2] for p in verts_xyz
        if abs(p[0]) < 0.014 and abs(p[1]) < 0.055 and (0.10 * h) <= p[2] <= (0.30 * h)
    ]
    hips_z = max(0.16 * h, min(0.25 * h, min(crotch_candidates) if crotch_candidates else 0.20 * h))

    # Core torso & head Y centers
    torso_core = [
        p for p in verts_xyz
        if (hips_z + 0.01) <= p[2] <= (neck_z - 0.015) and abs(p[0]) < 0.065
    ]
    torso_ys = sorted(p[1] for p in torso_core) if torso_core else [0.0]
    torso_cy = _percentile(torso_ys, 0.45)  # bias slightly forward of rear tail root
    torso_back_y = _percentile(torso_ys, 0.85) if len(torso_ys) >= 4 else (torso_cy + 0.055)

    head_core = [
        p for p in verts_xyz
        if (neck_z + 0.02) <= p[2] <= (0.86 * h) and abs(p[0]) < 0.11
    ]
    head_ys = sorted(p[1] for p in head_core) if head_core else [0.0]
    head_cy = _percentile(head_ys, 0.50)
    head_front_y = _percentile(head_ys, 0.05) if len(head_ys) >= 4 else (head_cy - 0.085)

    # Cranium crown (top of spherical head near x = 0, excluding tall lateral ears/horns)
    crown_pts = sorted(p[2] for p in verts_xyz if abs(p[0]) < 0.028 and p[2] > 0.72 * h)
    crown_z = _percentile(crown_pts, 0.92) if crown_pts else 0.90 * h
    crown_z = max(0.80 * h, min(0.96 * h, crown_z))

    # Torso half-width at mid-belly (to separate lateral arms from plump belly)
    belly_xs = sorted(
        abs(p[0]) for p in verts_xyz
        if (hips_z + 0.01) <= p[2] <= (hips_z + 0.45 * (neck_z - hips_z)) and p[1] < torso_back_y
    )
    torso_half_w = _percentile(belly_xs, 0.90) if belly_xs else 0.068
    shoulder_x = max(0.038, min(0.075, torso_half_w * 0.78))

    spine_z = hips_z + 0.34 * (neck_z - hips_z)
    chest_z = hips_z + 0.68 * (neck_z - hips_z)
    shoulder_z = neck_z - 0.022

    bones: Dict[str, Dict[str, object]] = {}

    def add_bone(
        name: str,
        parent: Optional[str],
        head_pt: Tuple[float, float, float],
        tail_pt: Tuple[float, float, float],
    ) -> None:
        # Guard against zero-length bones
        if _dist3(head_pt, tail_pt) < 1e-4:
            tail_pt = (head_pt[0], head_pt[1], head_pt[2] + 0.015)
        bones[name] = {
            "parent": parent,
            "head": [round(head_pt[0], 5), round(head_pt[1], 5), round(head_pt[2], 5)],
            "tail": [round(tail_pt[0], 5), round(tail_pt[1], 5), round(tail_pt[2], 5)],
        }

    # Spine chain
    add_bone("root", None, (0.0, 0.0, 0.0), (0.0, 0.0, 0.04))
    add_bone("hips", "root", (0.0, torso_cy, hips_z), (0.0, torso_cy, spine_z))
    add_bone("spine", "hips", (0.0, torso_cy, spine_z), (0.0, _lerp3((0, torso_cy, 0), (0, head_cy, 0), 0.25)[1], chest_z))
    chest_head = tuple(bones["spine"]["tail"])  # type: ignore[arg-type]
    neck_base = (0.0, _lerp3((0, torso_cy, 0), (0, head_cy, 0), 0.65)[1], neck_z)
    add_bone("chest", "spine", chest_head, neck_base)  # type: ignore[arg-type]
    head_base = (0.0, head_cy, neck_z + 0.028)
    add_bone("neck", "chest", neck_base, head_base)
    add_bone("head", "neck", head_base, (0.0, head_cy, crown_z))

    # Eyes (point forward along -Y; align_roll(+Z) in build_rig sets local +Z = World +Z!)
    add_bone("eye.L", "head", eye_center_L, (eye_center_L[0], eye_center_L[1] - 0.022, eye_center_L[2]))
    add_bone("eye.R", "head", eye_center_R, (eye_center_R[0], eye_center_R[1] - 0.022, eye_center_R[2]))

    # Jaw
    jaw_z = max(neck_z + 0.025, min(eye_center_L[2] - 0.025, 0.58 * h))
    add_bone("jaw", "head", (0.0, head_cy - 0.02, jaw_z), (0.0, head_front_y + 0.012, jaw_z - 0.008))

    # Ears (cat & dog; dragon has none)
    if pet == "cat":
        ear_pts = [p for p in verts_xyz if p[2] >= crown_z - 0.025 and abs(p[0]) >= 0.022]
        if ear_pts:
            top_ear = sorted(ear_pts, key=lambda p: p[2], reverse=True)[: max(4, len(ear_pts) // 8)]
            tip_x = max(0.055, sum(abs(p[0]) for p in top_ear) / len(top_ear))
            tip_y = sum(p[1] for p in top_ear) / len(top_ear)
            tip_z = max(crown_z + 0.025, sum(p[2] for p in top_ear) / len(top_ear))
        else:
            tip_x, tip_y, tip_z = 0.078, head_cy, h - 0.005
        base_x = max(0.035, tip_x * 0.68)
        base_z = crown_z - 0.022
        add_bone("ear.L", "head", (base_x, tip_y, base_z), (tip_x, tip_y, tip_z))
        add_bone("ear.R", "head", (-base_x, tip_y, base_z), (-tip_x, tip_y, tip_z))

    elif pet == "dog":
        # Floppy ears hang down the sides of the head (often FurAccent #575760)
        head_side_xs = sorted(
            abs(p[0]) for p in verts_xyz if (neck_z + 0.03) <= p[2] <= (crown_z - 0.02)
        )
        max_head_x = _percentile(head_side_xs, 0.98) if head_side_xs else 0.115
        ear_accent = [
            p for p in accent_pts
            if p[2] >= (neck_z - 0.02) and abs(p[0]) >= max_head_x * 0.72
        ]
        ear_cloud = ear_accent if len(ear_accent) >= 8 else [
            p for p in verts_xyz
            if (neck_z - 0.02) <= p[2] <= (crown_z - 0.01) and abs(p[0]) >= max_head_x * 0.84
        ]
        if ear_cloud:
            zs = sorted(p[2] for p in ear_cloud)
            top_z = _percentile(zs, 0.90)
            bot_z = _percentile(zs, 0.08)
            ear_x = _percentile(sorted(abs(p[0]) for p in ear_cloud), 0.75)
            ear_y = _percentile(sorted(p[1] for p in ear_cloud), 0.50)
        else:
            top_z, bot_z, ear_x, ear_y = 0.76 * h, 0.55 * h, 0.105, head_cy
        if top_z - bot_z < 0.045:
            bot_z = top_z - 0.065
        mid_pt_L = _lerp3((ear_x * 0.90, ear_y, top_z), (ear_x, ear_y, bot_z), 0.50)
        mid_pt_R = (-mid_pt_L[0], mid_pt_L[1], mid_pt_L[2])
        add_bone("ear.L", "head", (ear_x * 0.90, ear_y, top_z), mid_pt_L)
        add_bone("ear_02.L", "ear.L", mid_pt_L, (ear_x, ear_y, bot_z))
        add_bone("ear.R", "head", (-ear_x * 0.90, ear_y, top_z), mid_pt_R)
        add_bone("ear_02.R", "ear.R", mid_pt_R, (-ear_x, ear_y, bot_z))

    # Arms (side protrusions between ~26% and ~55% height; exclude dragon back wings via y filter)
    arm_band = [
        p for p in verts_xyz
        if (0.24 * h) <= p[2] <= (neck_z - 0.005)
        and abs(p[0]) > torso_half_w * 0.92
        and p[1] <= torso_back_y + 0.015
    ]
    if arm_band:
        outer = sorted(arm_band, key=lambda p: abs(p[0]), reverse=True)[: max(6, len(arm_band) // 8)]
        hand_x = max(shoulder_x + 0.055, sum(abs(p[0]) for p in outer) / len(outer))
        hand_y = sum(p[1] for p in outer) / len(outer)
        hand_z = sum(p[2] for p in outer) / len(outer)
    else:
        hand_x, hand_y, hand_z = 0.135, torso_cy, 0.34 * h

    arm_y = 0.5 * (torso_cy + hand_y)
    for side, sgn in (("L", +1.0), ("R", -1.0)):
        clav_start = (sgn * 0.020, arm_y, shoulder_z)
        sh_joint = (sgn * shoulder_x, arm_y, shoulder_z)
        hand_tip = (sgn * hand_x, hand_y, hand_z)
        elbow = _lerp3(sh_joint, hand_tip, 0.44)
        wrist = _lerp3(sh_joint, hand_tip, 0.78)
        add_bone(f"shoulder.{side}", "chest", clav_start, sh_joint)
        add_bone(f"upper_arm.{side}", f"shoulder.{side}", sh_joint, elbow)
        add_bone(f"forearm.{side}", f"upper_arm.{side}", elbow, wrist)
        add_bone(f"hand.{side}", f"forearm.{side}", wrist, hand_tip)

    # Dragon wings (upper back protrusions above arms / behind chest)
    if pet == "dragon":
        wing_candidates = [
            p for p in (accent_pts if len(accent_pts) >= 12 else verts_xyz)
            if (chest_z - 0.02) <= p[2] <= (crown_z - 0.02)
            and p[1] >= torso_cy + 0.025
            and abs(p[0]) >= 0.030
        ]
        if wing_candidates:
            outer_w = sorted(wing_candidates, key=lambda p: abs(p[0]), reverse=True)[: max(6, len(wing_candidates) // 6)]
            wing_tip_x = max(0.095, sum(abs(p[0]) for p in outer_w) / len(outer_w))
            wing_tip_y = max(torso_back_y + 0.02, sum(p[1] for p in outer_w) / len(outer_w))
            wing_tip_z = sum(p[2] for p in outer_w) / len(outer_w)
        else:
            wing_tip_x, wing_tip_y, wing_tip_z = 0.135, torso_back_y + 0.045, neck_z + 0.03

        wing_root_z = chest_z + 0.022
        wing_root_y = torso_back_y - 0.005
        for side, sgn in (("L", +1.0), ("R", -1.0)):
            w0 = (sgn * 0.028, wing_root_y, wing_root_z)
            w3 = (sgn * wing_tip_x, wing_tip_y, wing_tip_z)
            w1 = _lerp3(w0, w3, 0.36)
            w2 = _lerp3(w0, w3, 0.70)
            add_bone(f"wing.{side}", "chest", w0, w1)
            add_bone(f"wing_02.{side}", f"wing.{side}", w1, w2)
            add_bone(f"wing_03.{side}", f"wing_02.{side}", w2, w3)

    # Legs (below hips_z, left +X and right -X)
    leg_pts = [
        p for p in verts_xyz
        if p[2] <= hips_z * 0.95 and abs(p[0]) > 0.008 and p[1] <= torso_back_y + 0.01
    ]
    if leg_pts:
        leg_x = _percentile(sorted(abs(p[0]) for p in leg_pts), 0.55)
        leg_x = max(0.028, min(0.072, leg_x))
        foot_pts = [p for p in leg_pts if p[2] <= 0.05 * h] or leg_pts
        leg_y = _percentile(sorted(p[1] for p in foot_pts), 0.55)
        toe_y = min(_percentile(sorted(p[1] for p in foot_pts), 0.08), leg_y - 0.025)
    else:
        leg_x, leg_y, toe_y = 0.042, 0.0, -0.032

    ankle_z = 0.022
    knee_z = 0.50 * (hips_z + ankle_z)
    for side, sgn in (("L", +1.0), ("R", -1.0)):
        add_bone(f"thigh.{side}", "hips", (sgn * leg_x, leg_y, hips_z), (sgn * leg_x, leg_y, knee_z))
        add_bone(f"shin.{side}", f"thigh.{side}", (sgn * leg_x, leg_y, knee_z), (sgn * leg_x, leg_y, ankle_z))
        add_bone(f"foot.{side}", f"shin.{side}", (sgn * leg_x, leg_y, ankle_z), (sgn * leg_x, toe_y, 0.008))

    # Tail (vertices behind torso_back_y in lower/mid back)
    tail_num = 3 if pet == "dog" else (6 if pet == "dragon" else 5)
    tail_cloud = [
        p for p in verts_xyz
        if p[1] > torso_back_y + 0.008 and (0.04 * h) <= p[2] <= (0.68 * h)
    ]
    tail_base_z = hips_z + 0.015
    tail_base = (0.0, torso_back_y - 0.005, tail_base_z)
    tail_joints = _trace_tail_polyline(tail_cloud, tail_base, tail_num)

    prev_tail = "hips"
    for idx in range(tail_num):
        bname = "tail_tip" if (pet == "dragon" and idx == 5) else f"tail_{idx + 1:02d}"
        add_bone(bname, prev_tail, tail_joints[idx], tail_joints[idx + 1])
        prev_tail = bname

    # Empties: GrabPoint at very top of head; BubbleAnchor above right (-X) side of head
    head_max_x = max((abs(p[0]) for p in head_core), default=0.095)
    empties = {
        "GrabPoint": [0.0, round(head_cy, 5), round(crown_z + 0.005, 5)],
        "BubbleAnchor": [round(-head_max_x * 0.95, 5), round(head_cy, 5), round(h + 0.025, 5)],
    }

    # Ensure deterministic canonical ordering in exported JSON
    ordered_bones: Dict[str, Dict[str, object]] = {}
    for bname, parent in canonical_bone_parents(pet):
        entry = bones[bname]
        entry["parent"] = parent
        ordered_bones[bname] = entry

    return {
        "pet": pet,
        "bones": ordered_bones,
        "empties": empties,
    }


def load_or_save_bone_json(
    json_path: Path,
    computed_layout: Dict[str, object],
    pet: str,
) -> Tuple[Dict[str, object], bool]:
    """
    If bones_<pet>.json already exists, read bone positions from it so a human can
    tweak joints and re-run; otherwise write the auto-computed positions to disk.
    """
    if json_path.exists():
        with json_path.open("r", encoding="utf-8") as fh:
            loaded = json.load(fh)
        merged_bones: Dict[str, Dict[str, object]] = {}
        raw_bones = loaded.get("bones", {})
        fallback_bones: Dict[str, Dict[str, object]] = computed_layout["bones"]  # type: ignore[assignment]
        for bname, canonical_parent in canonical_bone_parents(pet):
            if bname in raw_bones:
                src = raw_bones[bname]
                merged_bones[bname] = {
                    "parent": src.get("parent", canonical_parent),
                    "head": [float(x) for x in src["head"]],
                    "tail": [float(x) for x in src["tail"]],
                }
                if "roll" in src:
                    merged_bones[bname]["roll"] = float(src["roll"])
            else:
                merged_bones[bname] = fallback_bones[bname]

        empties = dict(computed_layout["empties"])  # type: ignore[arg-type]
        if isinstance(loaded.get("empties"), dict):
            for ename in ("GrabPoint", "BubbleAnchor"):
                if ename in loaded["empties"]:
                    empties[ename] = [float(x) for x in loaded["empties"][ename]]

        return {"pet": pet, "bones": merged_bones, "empties": empties}, True

    json_path.parent.mkdir(parents=True, exist_ok=True)
    with json_path.open("w", encoding="utf-8") as fh:
        json.dump(computed_layout, fh, indent=2)
        fh.write("\n")
    return computed_layout, False


def _align_bone_rolls(arm_data: "bpy.types.Armature", layout_bones: Dict[str, Dict[str, object]]) -> None:
    """
    Set deterministic, animator-friendly bone rolls in Edit Mode:
      - eye.L / eye.R: local +Z = World +Z so scaling bone Z blinks vertically
        and translating local Z +0.002 moves eyes up 2 mm.
      - Upright spine/legs: local +Z faces forward (-Y).
      - Arms/wings/tail: local +Z faces upward (+Z), overridden if JSON specifies 'roll'.
    """
    world_up = Vector((0.0, 0.0, 1.0))
    world_fwd = Vector((0.0, -1.0, 0.0))

    for bname, eb in arm_data.edit_bones.items():
        spec = layout_bones.get(bname, {})
        if "roll" in spec:
            eb.roll = float(spec["roll"])
            continue
        direction = (eb.tail - eb.head).normalized()
        if bname in ("eye.L", "eye.R", "jaw") or bname.startswith(("shoulder.", "upper_arm.", "forearm.", "hand.", "wing", "tail")):
            align_target = world_up if abs(direction.dot(world_up)) < 0.92 else world_fwd
            eb.align_roll(align_target)
        else:
            align_target = world_fwd if abs(direction.dot(world_fwd)) < 0.92 else world_up
            eb.align_roll(align_target)


def build_rig_and_empties(
    layout: Dict[str, object],
    pet: str,
) -> Tuple["bpy.types.Object", "bpy.types.Object", "bpy.types.Object"]:
    """Create Armature 'Rig' + bone-parented empties 'GrabPoint' and 'BubbleAnchor'."""
    arm_data = bpy.data.armatures.new(name="Rig")
    rig = bpy.data.objects.new(name="Rig", object_data=arm_data)
    bpy.context.collection.objects.link(rig)
    set_active_only(rig)

    bpy.ops.object.mode_set(mode="EDIT")
    layout_bones: Dict[str, Dict[str, object]] = layout["bones"]  # type: ignore[assignment]

    for bname, parent_name in canonical_bone_parents(pet):
        binfo = layout_bones[bname]
        eb = arm_data.edit_bones.new(name=bname)
        eb.head = Vector(binfo["head"])  # type: ignore[arg-type]
        eb.tail = Vector(binfo["tail"])  # type: ignore[arg-type]
        eb.use_connect = False  # Preserves JSON head edits and allows hips/eye translation
        eb.use_deform = bname != "root"
        if parent_name and parent_name in arm_data.edit_bones:
            eb.parent = arm_data.edit_bones[parent_name]

    _align_bone_rolls(arm_data, layout_bones)
    bpy.ops.object.mode_set(mode="OBJECT")

    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"

    # Create Empties parented directly to the 'head' bone with exact world-space rest locations
    empties_spec: Dict[str, List[float]] = layout["empties"]  # type: ignore[assignment]
    created_empties: Dict[str, "bpy.types.Object"] = {}
    for ename in ("GrabPoint", "BubbleAnchor"):
        emp = bpy.data.objects.new(name=ename, object_data=None)
        emp.empty_display_type = "PLAIN_AXES"
        emp.empty_display_size = 0.03
        bpy.context.collection.objects.link(emp)

        emp.parent = rig
        emp.parent_type = "BONE"
        emp.parent_bone = "head"
        emp.matrix_parent_inverse = Matrix.Identity(4)
        emp.location = (0.0, 0.0, 0.0)
        bpy.context.view_layer.update()

        # Solve exact local coordinates in bone-parent frame so matrix_parent_inverse stays Identity
        target_world = Vector(empties_spec[ename])
        emp.location = emp.matrix_world.inverted() @ target_world
        bpy.context.view_layer.update()
        created_empties[ename] = emp

    return rig, created_empties["GrabPoint"], created_empties["BubbleAnchor"]


def _point_to_segment_dist(p: "Vector", a: "Vector", b: "Vector") -> float:
    ab = b - a
    denom = ab.length_squared
    if denom < 1e-12:
        return (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / denom))
    return (p - (a + ab * t)).length


def _assign_envelope_fallback_weights(body: "bpy.types.Object", rig: "bpy.types.Object") -> None:
    """
    Deterministic smooth inverse-distance bone-segment skinning fallback in case
    Blender's heat solver fails on non-manifold pockets in an AI-generated mesh.
    """
    deform_bones = [
        b for b in rig.data.bones
        if b.use_deform and b.name not in ("eye.L", "eye.R", "jaw")
    ]
    segments = [(b.name, b.head_local.copy(), b.tail_local.copy()) for b in deform_bones]

    for bname, _, _ in segments:
        if bname not in body.vertex_groups:
            body.vertex_groups.new(name=bname)

    for v in body.data.vertices:
        co = v.co
        scored: List[Tuple[float, str]] = []
        for bname, a, b in segments:
            # Keep left/right limbs strictly on their own side
            if bname.endswith(".L") and co.x < -0.015:
                continue
            if bname.endswith(".R") and co.x > 0.015:
                continue
            d = _point_to_segment_dist(co, a, b)
            scored.append((d, bname))
        scored.sort(key=lambda item: item[0])
        top = scored[:3]
        inv = [1.0 / ((d + 0.008) ** 3) for d, _ in top]
        s = sum(inv) or 1.0
        for ( _d, bname), w in zip(top, inv):
            body.vertex_groups[bname].add([v.index], w / s, "REPLACE")


def _get_vertex_weights(body: "bpy.types.Object", v_idx: int) -> Dict[str, float]:
    v = body.data.vertices[v_idx]
    groups = body.vertex_groups
    return {groups[g.group].name: g.weight for g in v.groups if g.weight > 1e-6}


def _set_vertex_weights(
    body: "bpy.types.Object",
    v_idx: int,
    weights: Dict[str, float],
    deform_names: Set[str],
    fallback_bone: str = "hips",
) -> None:
    """Clamp to top MAX_INFLUENCES deform bones, normalize to sum = 1.0, and write to vertex."""
    v = body.data.vertices[v_idx]
    for g in list(v.groups):
        body.vertex_groups[g.group].remove([v_idx])

    filtered = [(k, max(0.0, float(val))) for k, val in weights.items() if k in deform_names and val > 0.005]
    filtered.sort(key=lambda kv: (-kv[1], kv[0]))
    top = filtered[:MAX_INFLUENCES]
    total = sum(val for _, val in top)
    if total <= 1e-8:
        fb = fallback_bone if fallback_bone in deform_names else "hips"
        top = [(fb, 1.0)]
        total = 1.0

    for bname, val in top:
        vg = body.vertex_groups.get(bname) or body.vertex_groups.new(name=bname)
        vg.add([v_idx], val / total, "REPLACE")


def pose_rotate_world(
    rig: "bpy.types.Object",
    bone_name: str,
    world_axis: Tuple[float, float, float],
    angle_deg: float,
) -> None:
    """Rotate a pose bone around an armature/world-space axis regardless of bone roll."""
    pb = rig.pose.bones.get(bone_name)
    if pb is None:
        return
    rest_rot = pb.bone.matrix_local.to_3x3()
    local_axis = (rest_rot.inverted() @ Vector(world_axis)).normalized()
    pb.rotation_quaternion = Quaternion(local_axis, math.radians(angle_deg)) @ pb.rotation_quaternion


def skin_and_clean_weights(
    body: "bpy.types.Object",
    rig: "bpy.types.Object",
    pet: str,
    eye_faces_L: Set[int],
    eye_faces_R: Set[int],
) -> None:
    """
    Step 4: Bind Body to Rig with automatic weights, then surgically clean weights:
      - Head region rigid to 'head' (with ear weights on ear bones, dragon horns rigid on 'head')
      - Eye + Sclera faces 100% to 'eye.L' / 'eye.R'
      - Isolate arms from head and core torso
      - Max 4 influences per vertex, normalized
      - Verify raising upper_arm.R 140 deg does not drag head or body
    """
    # Exclude small facial detail bones during Bone Heat solve so chin/cheeks bind cleanly
    # to 'head'/'neck' without heat-solver artifacts; re-enable them right after for eye weights.
    detail_bones = ("eye.L", "eye.R", "jaw")
    for db in detail_bones:
        if db in rig.data.bones:
            rig.data.bones[db].use_deform = False

    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")

    for db in detail_bones:
        if db in rig.data.bones:
            rig.data.bones[db].use_deform = True

    deform_names = {b.name for b in rig.data.bones if b.use_deform}
    for bname in sorted(deform_names):
        if bname not in body.vertex_groups:
            body.vertex_groups.new(name=bname)

    # Remove 'root' vertex group if auto-weights created one (root never deforms)
    if "root" in body.vertex_groups:
        body.vertex_groups.remove(body.vertex_groups["root"])

    # Verify heat solver actually populated weights; fallback to segment envelopes if heat failed
    populated = sum(1 for v in body.data.vertices if any(g.weight > 0.01 for g in v.groups))
    if populated < len(body.data.vertices) * 0.75:
        _assign_envelope_fallback_weights(body, rig)

    mesh = body.data
    verts = mesh.vertices
    polys = mesh.polygons

    eye_verts_L: Set[int] = {vi for fi in eye_faces_L for vi in polys[fi].vertices}
    eye_verts_R: Set[int] = {vi for fi in eye_faces_R for vi in polys[fi].vertices}

    # Dragon horn vertices stay 100% rigid on 'head'
    horn_mat_idx = mesh.materials.find("Horn")
    horn_verts: Set[int] = set()
    if horn_mat_idx >= 0:
        for poly in polys:
            if poly.material_index == horn_mat_idx:
                horn_verts.update(poly.vertices)

    neck_z = rig.data.bones["neck"].head_local.z
    head_base_z = rig.data.bones["head"].head_local.z
    chest_z = rig.data.bones["chest"].head_local.z
    sh_L = rig.data.bones["upper_arm.L"].head_local
    hand_L = rig.data.bones["hand.L"].tail_local
    sh_R = rig.data.bones["upper_arm.R"].head_local
    hand_R = rig.data.bones["hand.R"].tail_local
    shoulder_x = abs(sh_L.x)

    arm_bones_L = {"shoulder.L", "upper_arm.L", "forearm.L", "hand.L"}
    arm_bones_R = {"shoulder.R", "upper_arm.R", "forearm.R", "hand.R"}
    all_arm_bones = arm_bones_L | arm_bones_R
    ear_bones = {b for b in deform_names if b.startswith("ear")}
    wing_bones = {b for b in deform_names if b.startswith("wing")}

    for v in verts:
        vi = v.index
        co = v.co

        # 1. Eye region faces -> 100% eye.L / eye.R
        if vi in eye_verts_L:
            _set_vertex_weights(body, vi, {"eye.L": 1.0}, deform_names)
            continue
        if vi in eye_verts_R:
            _set_vertex_weights(body, vi, {"eye.R": 1.0}, deform_names)
            continue

        # 2. Dragon horns -> 100% rigid to 'head'
        if vi in horn_verts and co.z >= neck_z:
            _set_vertex_weights(body, vi, {"head": 1.0}, deform_names)
            continue

        w = _get_vertex_weights(body, vi)
        w.pop("eye.L", None)
        w.pop("eye.R", None)
        w.pop("jaw", None)  # Keep muzzle clean unless explicitly animated

        # 3. Head region rigid to 'head' (preserving ear bones on cat/dog ears)
        if co.z >= head_base_z:
            ear_w = {k: val for k, val in w.items() if k in ear_bones}
            wing_w = {k: val for k, val in w.items() if k in wing_bones and co.y > sh_L.y + 0.03}
            if ear_w and sum(ear_w.values()) > 0.12:
                keep_head = w.get("head", 0.0)
                new_w = dict(ear_w)
                if keep_head > 0.05:
                    new_w["head"] = keep_head
                _set_vertex_weights(body, vi, new_w, deform_names)
            elif wing_w and sum(wing_w.values()) > 0.25:
                _set_vertex_weights(body, vi, wing_w, deform_names)
            else:
                _set_vertex_weights(body, vi, {"head": 1.0}, deform_names)
            continue

        # Smooth neck collar transition zone [neck_z - 0.012, head_base_z]
        if co.z >= neck_z - 0.012 and abs(co.x) <= shoulder_x + 0.018 and co.y <= sh_L.y + 0.045:
            for ab in all_arm_bones:
                w.pop(ab, None)
            t = max(0.0, min(1.0, (co.z - (neck_z - 0.012)) / max(1e-4, head_base_z - (neck_z - 0.012))))
            if t > 0.65:
                w = {"head": t, "neck": 1.0 - t}

        # 4. Prevent cross-side arm/leg bleed and prevent arms from dragging core body/belly
        if co.x >= -0.005:
            for ab in arm_bones_R:
                w.pop(ab, None)
            for lb in ("thigh.R", "shin.R", "foot.R"):
                w.pop(lb, None)
        if co.x <= 0.005:
            for ab in arm_bones_L:
                w.pop(ab, None)
            for lb in ("thigh.L", "shin.L", "foot.L"):
                w.pop(lb, None)

        # Core torso & lower body cylinder cannot be pulled by upper_arm / forearm / hand
        dist_arm_L = _point_to_segment_dist(co, sh_L, hand_L)
        dist_arm_R = _point_to_segment_dist(co, sh_R, hand_R)
        in_core_torso = (
            abs(co.x) < shoulder_x * 0.86
            or co.z < chest_z - 0.035
            or (abs(co.x) < shoulder_x * 1.02 and min(dist_arm_L, dist_arm_R) > 0.030)
        )
        if in_core_torso:
            for ab in ("upper_arm.L", "forearm.L", "hand.L", "upper_arm.R", "forearm.R", "hand.R"):
                w.pop(ab, None)

        # Outer arm/hand vertices shouldn't stick to hips/thighs/head
        if abs(co.x) > shoulder_x + 0.022 and min(dist_arm_L, dist_arm_R) < 0.034:
            for tb in ("head", "hips", "spine", "thigh.L", "shin.L", "foot.L", "thigh.R", "shin.R", "foot.R"):
                w.pop(tb, None)

        fb_bone = "head" if co.z >= neck_z else ("chest" if co.z >= chest_z else "hips")
        _set_vertex_weights(body, vi, w, deform_names, fallback_bone=fb_bone)

    # 5. Automated verification check: raise upper_arm.R 140 deg and ensure zero head/body drag
    _verify_and_fix_arm_raise(body, rig, deform_names, head_base_z, shoulder_x)


def _verify_and_fix_arm_raise(
    body: "bpy.types.Object",
    rig: "bpy.types.Object",
    deform_names: Set[str],
    head_base_z: float,
    shoulder_x: float,
) -> None:
    """
    Pose upper_arm.R up +140 deg in world XZ plane, evaluate deformed mesh via
    depsgraph, and strip any residual right-arm weights if any head or core-body
    vertex moves by > 1.0 mm (mirroring the same cleanup to .L).
    """
    rest_coords = [v.co.copy() for v in body.data.vertices]
    arm_R_set = {"shoulder.R", "upper_arm.R", "forearm.R", "hand.R"}
    arm_L_set = {"shoulder.L", "upper_arm.L", "forearm.L", "hand.L"}

    for _pass in range(2):
        for pb in rig.pose.bones:
            pb.location = (0.0, 0.0, 0.0)
            pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)

        pose_rotate_world(rig, "upper_arm.R", (0.0, 1.0, 0.0), 140.0)
        bpy.context.view_layer.update()

        depsgraph = bpy.context.evaluated_depsgraph_get()
        eval_obj = body.evaluated_get(depsgraph)
        eval_mesh = eval_obj.to_mesh()

        offending_R: List[int] = []
        for vi, rest_co in enumerate(rest_coords):
            is_head = rest_co.z >= head_base_z - 0.005
            is_core_body = rest_co.x > -shoulder_x * 0.82
            if not (is_head or is_core_body):
                continue
            disp = (eval_mesh.vertices[vi].co - rest_co).length
            if disp > 0.001:  # > 1 mm unwanted drag
                offending_R.append(vi)

        eval_obj.to_mesh_clear()

        if not offending_R:
            break

        # Strip right-arm influence from offending head/body vertices (and symmetric +X vertices)
        kd = KDTree(len(rest_coords))
        for i, co in enumerate(rest_coords):
            kd.insert(co, i)
        kd.balance()

        for vi in offending_R:
            w = _get_vertex_weights(body, vi)
            for ab in arm_R_set:
                w.pop(ab, None)
            fb_r = "head" if rest_coords[vi].z >= head_base_z else "chest"
            _set_vertex_weights(body, vi, w, deform_names, fallback_bone=fb_r)

            co = rest_coords[vi]
            _, sym_vi, sym_d = kd.find(Vector((-co.x, co.y, co.z)))
            if sym_d < 0.012:
                sw = _get_vertex_weights(body, sym_vi)
                for ab in arm_L_set:
                    sw.pop(ab, None)
                fb_l = "head" if rest_coords[sym_vi].z >= head_base_z else "chest"
                _set_vertex_weights(body, sym_vi, sw, deform_names, fallback_bone=fb_l)

    # Restore clean rest pose
    for pb in rig.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.update()


# ==============================================================================
# 5. PROCEDURAL ANIMATIONS (9 CLIPS, 30 FPS, NLA TRACKS, BLENDER 4.2-5.0 SAFE)
# ==============================================================================

def _reset_pose(rig: "bpy.types.Object") -> None:
    for pb in rig.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def _set_world_translation_delta(
    rig: "bpy.types.Object",
    bone_name: str,
    world_delta: Tuple[float, float, float],
) -> None:
    pb = rig.pose.bones.get(bone_name)
    if pb is None:
        return
    rest_rot = pb.bone.matrix_local.to_3x3()
    pb.location = rest_rot.inverted() @ Vector(world_delta)


def _iter_action_fcurves(action: "bpy.types.Action") -> Iterable["bpy.types.FCurve"]:
    """Yield F-Curves across both Blender 4.2/4.3 flat actions and Blender 4.4+ slotted actions."""
    if hasattr(action, "layers") and len(action.layers) > 0:
        for layer in action.layers:
            for strip in layer.strips:
                if hasattr(strip, "channelbags"):
                    for bag in strip.channelbags:
                        yield from bag.fcurves
        return
    if hasattr(action, "fcurves"):
        yield from action.fcurves


def _create_bound_action(rig: "bpy.types.Object", name: str) -> "bpy.types.Action":
    """Create an Action and bind an OBJECT ActionSlot if running on Blender 4.4+."""
    if rig.animation_data is None:
        rig.animation_data_create()
    action = bpy.data.actions.new(name=name)
    action.use_fake_user = True
    rig.animation_data.action = action
    if hasattr(action, "slots"):
        slot = action.slots.new(id_type="OBJECT", name=rig.name)
        rig.animation_data.action_slot = slot
    return action


def _push_action_to_nla(rig: "bpy.types.Object", action: "bpy.types.Action", name: str, end_frame: int) -> None:
    """Linearize keyframes and push Action onto its own named NLA track for glTF export."""
    for fc in _iter_action_fcurves(action):
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"
        fc.update()

    anim = rig.animation_data
    track = anim.nla_tracks.new()
    track.name = name
    track.mute = False
    strip = track.strips.new(name=name, start=1, action=action)
    strip.name = name
    if hasattr(strip, "action_slot") and hasattr(action, "slots") and len(action.slots) > 0:
        strip.action_slot = action.slots[0]
    strip.frame_start = 1
    strip.frame_end = end_frame
    strip.action_frame_start = 1
    strip.action_frame_end = end_frame
    anim.action = None


def _key_bones(
    rig: "bpy.types.Object",
    frame: int,
    rot_bones: Sequence[str] = (),
    loc_bones: Sequence[str] = (),
    scale_bones: Sequence[str] = (),
) -> None:
    for bname in rot_bones:
        if bname in rig.pose.bones:
            rig.keyframe_insert(data_path=f'pose.bones["{bname}"].rotation_quaternion', frame=frame)
    for bname in loc_bones:
        if bname in rig.pose.bones:
            rig.keyframe_insert(data_path=f'pose.bones["{bname}"].location', frame=frame)
    for bname in scale_bones:
        if bname in rig.pose.bones:
            rig.keyframe_insert(data_path=f'pose.bones["{bname}"].scale', frame=frame)


def _apply_sitting_base(rig: "bpy.types.Object", sit_drop: float) -> None:
    """Common sitting posture: lower hips to ground and pitch stubby legs forward."""
    _set_world_translation_delta(rig, "hips", (0.0, 0.010, -sit_drop))
    for side, sgn in (("L", +1.0), ("R", -1.0)):
        pose_rotate_world(rig, f"thigh.{side}", (1.0, 0.0, 0.0), -82.0)
        pose_rotate_world(rig, f"thigh.{side}", (0.0, 0.0, 1.0), sgn * -14.0)
        pose_rotate_world(rig, f"shin.{side}", (1.0, 0.0, 0.0), 10.0)
        pose_rotate_world(rig, f"foot.{side}", (1.0, 0.0, 0.0), 65.0)
        # Relax arms slightly closer to body than raw 30 deg A-pose
        pose_rotate_world(rig, f"upper_arm.{side}", (0.0, 1.0, 0.0), sgn * 14.0)
        pose_rotate_world(rig, f"upper_arm.{side}", (1.0, 0.0, 0.0), -8.0)


def _apply_tail_sway(rig: "bpy.types.Object", tail_bones: Sequence[str], total_yaw_deg: float, lift_deg: float = 0.0) -> None:
    if not tail_bones:
        return
    per_bone_yaw = total_yaw_deg / len(tail_bones)
    per_bone_lift = lift_deg / len(tail_bones)
    for tb in tail_bones:
        pose_rotate_world(rig, tb, (0.0, 0.0, 1.0), per_bone_yaw)
        if abs(per_bone_lift) > 1e-4:
            pose_rotate_world(rig, tb, (1.0, 0.0, 0.0), per_bone_lift)


def _apply_wing_flap(rig: "bpy.types.Object", flap_deg: float, spread_deg: float = 0.0) -> None:
    for side, sgn in (("L", +1.0), ("R", -1.0)):
        if f"wing.{side}" not in rig.pose.bones:
            continue
        pose_rotate_world(rig, f"wing.{side}", (0.0, 0.0, 1.0), sgn * flap_deg * 0.55)
        pose_rotate_world(rig, f"wing_02.{side}", (0.0, 0.0, 1.0), sgn * flap_deg * 0.30)
        pose_rotate_world(rig, f"wing_03.{side}", (0.0, 0.0, 1.0), sgn * flap_deg * 0.15)
        if abs(spread_deg) > 1e-4:
            pose_rotate_world(rig, f"wing.{side}", (0.0, 1.0, 0.0), -sgn * spread_deg)


def _apply_happy_eyes(rig: "bpy.types.Object") -> None:
    """Happy eyes: scale Z to 0.15 and translate up 2 mm (+0.002 m along local/world +Z)."""
    for eb in ("eye.L", "eye.R"):
        pb = rig.pose.bones.get(eb)
        if pb:
            pb.scale = (1.0, 1.0, 0.15)
            pb.location = (0.0, 0.0, 0.002)


def _sample_frames(end_frame: int, step: int = 2) -> List[int]:
    frames = list(range(1, end_frame, step))
    if frames[-1] != end_frame:
        frames.append(end_frame)
    return frames


def build_all_animations(rig: "bpy.types.Object", pet: str) -> List[Tuple[str, int, int]]:
    """
    Step 5: Build all 9 required animations at 30 fps and push each to its own NLA track.
    Looping clips evaluate phase = 2*pi*(f-1)/(N-1) so frame 1 and frame N are identical.
    'root' remains untouched at the origin in every clip; vertical motion is on 'hips'.
    """
    hips_rest_z = rig.data.bones["hips"].head_local.z
    sit_drop = max(0.035, hips_rest_z - 0.062)

    tail_bones = [b.name for b in rig.data.bones if b.name.startswith("tail_")]
    wing_bones = [b.name for b in rig.data.bones if b.name.startswith("wing")]
    ear_bones = [b.name for b in rig.data.bones if b.name.startswith("ear")]
    limb_bones = [
        "upper_arm.L", "forearm.L", "hand.L",
        "upper_arm.R", "forearm.R", "hand.R",
        "thigh.L", "shin.L", "foot.L",
        "thigh.R", "shin.R", "foot.R",
    ]
    core_rot = ["hips", "spine", "chest", "neck", "head"] + limb_bones + tail_bones + wing_bones + ear_bones

    summary: List[Tuple[str, int, int]] = []

    # 1. Idle_Sit (loop, 72f)
    name, n_frames = "Idle_Sit", 72
    act = _create_bound_action(rig, name)
    for f in _sample_frames(n_frames, step=3):
        _reset_pose(rig)
        u = (f - 1) / float(n_frames - 1)
        phase = 2.0 * math.pi * u
        _apply_sitting_base(rig, sit_drop)
        breath = 0.02 * math.sin(phase)
        rig.pose.bones["chest"].scale = (1.0 + breath, 1.0, 1.0 + breath)
        _apply_tail_sway(rig, tail_bones, 12.0 * math.sin(phase))
        if pet == "dragon":
            _apply_wing_flap(rig, 10.0 * math.sin(phase))
        # Subtle mid-loop ear twitch that returns cleanly to 0 at f=1 and f=72
        if ear_bones and 0.42 <= u <= 0.58:
            twitch = math.sin(math.pi * (u - 0.42) / 0.16) ** 2
            pose_rotate_world(rig, "ear.L", (0.0, 1.0, 0.0), 8.0 * twitch)
        _key_bones(rig, f, rot_bones=core_rot, loc_bones=("hips",), scale_bones=("chest",))
    _push_action_to_nla(rig, act, name, n_frames)
    summary.append((name, 1, n_frames))

    # 2. Stand (loop, 72f)
    name, n_frames = "Stand", 72
    act = _create_bound_action(rig, name)
    for f in _sample_frames(n_frames, step=3):
        _reset_pose(rig)
        phase = 2.0 * math.pi * (f - 1) / float(n_frames - 1)
        for side, sgn in (("L", +1.0), ("R", -1.0)):
            pose_rotate_world(rig, f"upper_arm.{side}", (0.0, 1.0, 0.0), sgn * 10.0)
        breath = 0.02 * math.sin(phase)
        rig.pose.bones["chest"].scale = (1.0 + breath, 1.0, 1.0 + breath)
        _apply_tail_sway(rig, tail_bones, 12.0 * math.sin(phase))
        if pet == "dragon":
            _apply_wing_flap(rig, 7.0 * math.sin(phase))
        _key_bones(rig, f, rot_bones=core_rot, loc_bones=("hips",), scale_bones=("chest",))
    _push_action_to_nla(rig, act, name, n_frames)
    summary.append((name, 1, n_frames))

    # 3. Wave (loop, 24f)
    name, n_frames = "Wave", 24
    act = _create_bound_action(rig, name)
    for f in _sample_frames(n_frames, step=2):
        _reset_pose(rig)
        u = (f - 1) / float(n_frames - 1)
        phase = 2.0 * math.pi * u
        wave = math.sin(phase)
        pose_rotate_world(rig, "upper_arm.L", (0.0, 1.0, 0.0), 12.0)
        pose_rotate_world(rig, "upper_arm.R", (0.0, 1.0, 0.0), 140.0 + 14.0 * wave)
        pose_rotate_world(rig, "forearm.R", (0.0, 1.0, 0.0), 18.0 * wave)
        pose_rotate_world(rig, "hand.R", (0.0, 1.0, 0.0), 10.0 * wave)
        pose_rotate_world(rig, "head", (0.0, 1.0, 0.0), 8.0)
        _apply_happy_eyes(rig)
        if pet == "dog":
            _apply_tail_sway(rig, tail_bones, 35.0 * math.sin(2.0 * phase))
        elif pet == "dragon":
            _apply_tail_sway(rig, tail_bones, 14.0 * wave)
            _apply_wing_flap(rig, 24.0 * math.sin(2.0 * phase), spread_deg=12.0)
        else:
            _apply_tail_sway(rig, tail_bones, 16.0 * wave)
        _key_bones(
            rig, f,
            rot_bones=core_rot,
            loc_bones=("hips", "eye.L", "eye.R"),
            scale_bones=("eye.L", "eye.R"),
        )
    _push_action_to_nla(rig, act, name, n_frames)
    summary.append((name, 1, n_frames))

    # 4. Sleep (loop, 120f)
    name, n_frames = "Sleep", 120
    act = _create_bound_action(rig, name)
    for f in _sample_frames(n_frames, step=4):
        _reset_pose(rig)
        phase = 2.0 * math.pi * (f - 1) / float(n_frames - 1)
        slow_br = math.sin(phase)
        _apply_sitting_base(rig, sit_drop + 0.008)
        pose_rotate_world(rig, "spine", (1.0, 0.0, 0.0), 10.0)
        pose_rotate_world(rig, "chest", (1.0, 0.0, 0.0), 10.0 + 1.5 * slow_br)
        pose_rotate_world(rig, "head", (1.0, 0.0, 0.0), 22.0 + 2.0 * slow_br)
        pose_rotate_world(rig, "head", (0.0, 1.0, 0.0), -12.0)
        for side, sgn in (("L", +1.0), ("R", -1.0)):
            pose_rotate_world(rig, f"upper_arm.{side}", (1.0, 0.0, 0.0), -22.0)
            pose_rotate_world(rig, f"upper_arm.{side}", (0.0, 1.0, 0.0), sgn * 18.0)
        rig.pose.bones["chest"].scale = (1.0 + 0.025 * slow_br, 1.0, 1.0 + 0.025 * slow_br)
        for eb in ("eye.L", "eye.R"):
            rig.pose.bones[eb].scale = (1.0, 1.0, 0.10)
        # Fold ears / wings and curl tail around the feet
        if pet == "cat":
            pose_rotate_world(rig, "ear.L", (0.0, 1.0, 0.0), -22.0)
            pose_rotate_world(rig, "ear.R", (0.0, 1.0, 0.0), 22.0)
        elif pet == "dog":
            pose_rotate_world(rig, "ear.L", (0.0, 1.0, 0.0), 12.0)
            pose_rotate_world(rig, "ear_02.L", (0.0, 1.0, 0.0), 10.0)
            pose_rotate_world(rig, "ear.R", (0.0, 1.0, 0.0), -12.0)
            pose_rotate_world(rig, "ear_02.R", (0.0, 1.0, 0.0), -10.0)
        elif pet == "dragon":
            _apply_wing_flap(rig, 28.0, spread_deg=-18.0)
        _apply_tail_sway(rig, tail_bones, 95.0, lift_deg=-18.0)
        _key_bones(
            rig, f,
            rot_bones=core_rot,
            loc_bones=("hips",),
            scale_bones=("chest", "eye.L", "eye.R"),
        )
    _push_action_to_nla(rig, act, name, n_frames)
    summary.append((name, 1, n_frames))

    # 5. Alert (loop, 18f)
    name, n_frames = "Alert", 18
    act = _create_bound_action(rig, name)
    for f in _sample_frames(n_frames, step=2):
        _reset_pose(rig)
        u = (f - 1) / float(n_frames - 1)
        phase = 2.0 * math.pi * u
        hop = math.sin(math.pi * u) ** 2  # 0 at f=1 and f=18, +2 cm peak mid-clip
        _set_world_translation_delta(rig, "hips", (0.0, 0.0, 0.020 * hop))
        pose_rotate_world(rig, "upper_arm.L", (0.0, 1.0, 0.0), -(142.0 + 6.0 * hop))
        pose_rotate_world(rig, "upper_arm.R", (0.0, 1.0, 0.0), 142.0 + 6.0 * hop)
        if pet == "cat":
            pose_rotate_world(rig, "ear.L", (0.0, 1.0, 0.0), 10.0)
            pose_rotate_world(rig, "ear.R", (0.0, 1.0, 0.0), -10.0)
        elif pet == "dog":
            pose_rotate_world(rig, "ear.L", (0.0, 1.0, 0.0), -24.0)
            pose_rotate_world(rig, "ear.R", (0.0, 1.0, 0.0), 24.0)
            _apply_tail_sway(rig, tail_bones, 28.0 * math.sin(phase))
        elif pet == "dragon":
            _apply_wing_flap(rig, 16.0 * math.sin(phase), spread_deg=28.0)
        if pet != "dog":
            _apply_tail_sway(rig, tail_bones, 14.0 * math.sin(phase), lift_deg=12.0 * hop)
        _key_bones(rig, f, rot_bones=core_rot, loc_bones=("hips",))
    _push_action_to_nla(rig, act, name, n_frames)
    summary.append((name, 1, n_frames))

    # 6. Talk (loop, 27f)
    name, n_frames = "Talk", 27
    act = _create_bound_action(rig, name)
    for f in _sample_frames(n_frames, step=2):
        _reset_pose(rig)
        phase = 2.0 * math.pi * (f - 1) / float(n_frames - 1)
        _apply_sitting_base(rig, sit_drop)
        # Right arm gestures smoothly between ~105 deg and ~150 deg
        arm_angle = 127.5 + 22.5 * math.sin(phase)
        pose_rotate_world(rig, "upper_arm.R", (0.0, 1.0, 0.0), arm_angle)
        pose_rotate_world(rig, "forearm.R", (0.0, 1.0, 0.0), 12.0 * math.sin(phase - 0.5))
        # Head nod +-3 deg
        pose_rotate_world(rig, "head", (1.0, 0.0, 0.0), 3.0 * math.sin(2.0 * phase))
        _apply_happy_eyes(rig)
        _apply_tail_sway(rig, tail_bones, (22.0 if pet == "dog" else 12.0) * math.sin(phase))
        if pet == "dragon":
            _apply_wing_flap(rig, 12.0 * math.sin(phase), spread_deg=8.0)
        _key_bones(
            rig, f,
            rot_bones=core_rot,
            loc_bones=("hips", "eye.L", "eye.R"),
            scale_bones=("eye.L", "eye.R"),
        )
    _push_action_to_nla(rig, act, name, n_frames)
    summary.append((name, 1, n_frames))

    # 7. Drag (loop, 30f — held from GrabPoint; no big side swing)
    name, n_frames = "Drag", 30
    act = _create_bound_action(rig, name)
    for f in _sample_frames(n_frames, step=2):
        _reset_pose(rig)
        phase = 2.0 * math.pi * (f - 1) / float(n_frames - 1)
        kick = math.sin(phase)
        _set_world_translation_delta(rig, "hips", (0.0, 0.0, -0.008 + 0.003 * math.sin(2.0 * phase)))
        pose_rotate_world(rig, "upper_arm.L", (0.0, 1.0, 0.0), -(132.0 + 6.0 * kick))
        pose_rotate_world(rig, "upper_arm.R", (0.0, 1.0, 0.0), 132.0 - 6.0 * kick)
        # Dangling legs with gentle alternating fore/aft kick
        pose_rotate_world(rig, "thigh.L", (1.0, 0.0, 0.0), 10.0 * kick)
        pose_rotate_world(rig, "shin.L", (1.0, 0.0, 0.0), 12.0 + 6.0 * kick)
        pose_rotate_world(rig, "foot.L", (1.0, 0.0, 0.0), 22.0)
        pose_rotate_world(rig, "thigh.R", (1.0, 0.0, 0.0), -10.0 * kick)
        pose_rotate_world(rig, "shin.R", (1.0, 0.0, 0.0), 12.0 - 6.0 * kick)
        pose_rotate_world(rig, "foot.R", (1.0, 0.0, 0.0), 22.0)
        _apply_happy_eyes(rig)
        _apply_tail_sway(rig, tail_bones, 10.0 * kick, lift_deg=-22.0)
        if pet == "dragon":
            _apply_wing_flap(rig, 14.0 * kick, spread_deg=15.0)
        _key_bones(
            rig, f,
            rot_bones=core_rot,
            loc_bones=("hips", "eye.L", "eye.R"),
            scale_bones=("eye.L", "eye.R"),
        )
    _push_action_to_nla(rig, act, name, n_frames)
    summary.append((name, 1, n_frames))

    # 8. Hop (one-shot, 20f — celebratory jump in place)
    name, n_frames = "Hop", 20
    act = _create_bound_action(rig, name)
    for f in range(1, n_frames + 1):
        _reset_pose(rig)
        u = (f - 1) / float(n_frames - 1)
        if u < 0.20:
            # Anticipation crouch
            c = math.sin(math.pi * (u / 0.20))
            dz = -0.018 * c
            arm_up = -12.0 * c
            knee = 18.0 * c
        elif u < 0.72:
            # Airborne arc peaking at +5.5 cm
            air = math.sin(math.pi * ((u - 0.20) / 0.52))
            dz = 0.055 * air
            arm_up = 115.0 * air
            knee = -12.0 * air
        else:
            # Soft landing settle back to standing rest
            land = math.sin(math.pi * ((u - 0.72) / 0.28))
            dz = -0.010 * land
            arm_up = 0.0
            knee = 10.0 * land

        _set_world_translation_delta(rig, "hips", (0.0, 0.0, dz))
        pose_rotate_world(rig, "upper_arm.L", (0.0, 1.0, 0.0), -(10.0 + arm_up))
        pose_rotate_world(rig, "upper_arm.R", (0.0, 1.0, 0.0), 10.0 + arm_up)
        for side in ("L", "R"):
            pose_rotate_world(rig, f"thigh.{side}", (1.0, 0.0, 0.0), -knee * 0.6)
            pose_rotate_world(rig, f"shin.{side}", (1.0, 0.0, 0.0), knee)
        if pet == "dragon" and dz > 0.0:
            _apply_wing_flap(rig, -18.0 * (dz / 0.055), spread_deg=22.0 * (dz / 0.055))
        _apply_tail_sway(rig, tail_bones, 0.0, lift_deg=18.0 * max(0.0, dz / 0.055))
        _key_bones(rig, f, rot_bones=core_rot, loc_bones=("hips",))
    _push_action_to_nla(rig, act, name, n_frames)
    summary.append((name, 1, n_frames))

    # 9. Blink (one-shot, 6f — ONLY keyframes eye.L & eye.R scale so Three.js can layer it over any clip!)
    name, n_frames = "Blink", 6
    act = _create_bound_action(rig, name)
    blink_curve = {1: 1.0, 2: 0.45, 3: 0.10, 4: 0.10, 5: 0.50, 6: 1.0}
    for f, sz in blink_curve.items():
        _reset_pose(rig)
        rig.pose.bones["eye.L"].scale = (1.0, 1.0, sz)
        rig.pose.bones["eye.R"].scale = (1.0, 1.0, sz)
        _key_bones(rig, f, scale_bones=("eye.L", "eye.R"))
    _push_action_to_nla(rig, act, name, n_frames)
    summary.append((name, 1, n_frames))

    _reset_pose(rig)
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    return summary


# ==============================================================================
# 6. GLTF 2.0 BINARY EXPORT (DRACO LEVEL 6 + COMPACT ANIMATION TRACKS)
# ==============================================================================

def export_pet_glb(
    out_glb_path: Path,
    rig: "bpy.types.Object",
    body: "bpy.types.Object",
    empties: Sequence["bpy.types.Object"],
) -> bool:
    """
    Export Rig + Body + Empties to .glb (+Y up, NLA tracks as separate animations,
    export_force_sampling=False so 'Blink' exports ONLY eye scale channels, Draco level 6).
    Returns True if Draco compression was used.
    """
    out_glb_path.parent.mkdir(parents=True, exist_ok=True)
    if bpy.context.active_object and bpy.context.active_object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")

    bpy.ops.object.select_all(action="DESELECT")
    for obj in (rig, body, *empties):
        obj.select_set(True)
    bpy.context.view_layer.objects.active = rig

    rna_props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())

    base_kwargs = {
        "filepath": str(out_glb_path),
        "export_format": "GLB",
        "use_selection": True,
        "export_yup": True,
        "export_apply": True,
        "export_texcoords": True,
        "export_normals": True,
        "export_materials": "EXPORT",
        "export_cameras": False,
        "export_lights": False,
        "export_skins": True,
        "export_all_influences": False,
        "export_animations": True,
        "export_animation_mode": "NLA_TRACKS",
        "export_nla_strips": True,
        "export_nla_strips_merged_animation_name": "Animation",
        "export_force_sampling": False,  # Keeps 'Blink' strictly to eye.L/eye.R tracks & shrinks size
        "export_optimize_animation_size": True,
        "export_optimize_animation_keep_anim_armature": False,
        "export_reset_pose_bones": True,
    }

    draco_kwargs = {
        **base_kwargs,
        "export_draco_mesh_compression_enable": True,
        "export_draco_mesh_compression_level": DRACO_LEVEL,
        "export_draco_position_quantization": 14,
        "export_draco_normal_quantization": 10,
        "export_draco_texcoord_quantization": 12,
    }

    def filtered(d: Dict[str, object]) -> Dict[str, object]:
        return {k: v for k, v in d.items() if k in rna_props}

    # KHÔNG nén Draco: extension Chrome MV3 không chạy được bộ giải nén Draco (worker blob: bị CSP chặn).
    # Mô hình ≤ 4.000 tam giác nên file không nén vẫn nhỏ. (draco_kwargs giữ lại để tham khảo, không dùng.)
    del draco_kwargs
    bpy.ops.export_scene.gltf(**filtered({**base_kwargs, "export_draco_mesh_compression_enable": False}))
    return False


# ==============================================================================
# PIPELINE ORCHESTRATION & CLI
# ==============================================================================

def process_single_pet(pet: str, in_dir: Path, out_dir: Path) -> Dict[str, object]:
    raw_glb = in_dir / f"{pet}_raw.glb"
    out_glb = out_dir / f"{pet}.glb"
    bones_json = out_dir / f"bones_{pet}.json"

    body = import_and_clean(raw_glb)
    eye_faces_L, eye_faces_R, eye_cL, eye_cR = replace_textures_with_palette(body, pet)

    mesh = body.data
    verts_xyz = [(v.co.x, v.co.y, v.co.z) for v in mesh.vertices]

    accent_idx = mesh.materials.find("FurAccent")
    accent_v_indices: Set[int] = set()
    if accent_idx >= 0:
        for poly in mesh.polygons:
            if poly.material_index == accent_idx:
                accent_v_indices.update(poly.vertices)
    accent_xyz = [(mesh.vertices[i].co.x, mesh.vertices[i].co.y, mesh.vertices[i].co.z) for i in sorted(accent_v_indices)]

    auto_layout = compute_auto_bone_layout(
        verts_xyz=verts_xyz,
        pet=pet,
        eye_center_L=(eye_cL.x, eye_cL.y, eye_cL.z),
        eye_center_R=(eye_cR.x, eye_cR.y, eye_cR.z),
        accent_verts_xyz=accent_xyz,
    )
    layout, used_existing_json = load_or_save_bone_json(bones_json, auto_layout, pet)

    rig, grab_empty, bubble_empty = build_rig_and_empties(layout, pet)
    skin_and_clean_weights(body, rig, pet, eye_faces_L, eye_faces_R)
    actions_summary = build_all_animations(rig, pet)
    used_draco = export_pet_glb(out_glb, rig, body, (grab_empty, bubble_empty))

    tri_count = count_mesh_triangles(body.data)
    bone_count = len(rig.data.bones)
    size_bytes = out_glb.stat().st_size if out_glb.exists() else 0

    return {
        "pet": pet,
        "triangles": tri_count,
        "bones": bone_count,
        "actions": actions_summary,
        "size_bytes": size_bytes,
        "size_kb": size_bytes / 1024.0,
        "used_draco": used_draco,
        "used_existing_json": used_existing_json,
        "out_glb": str(out_glb),
        "bones_json": str(bones_json),
    }


def print_pet_summary(stats: Dict[str, object]) -> None:
    actions_str = ", ".join(
        f"{name} ({start}-{end})" for name, start, end in stats["actions"]  # type: ignore[misc]
    )
    bone_src = "read existing JSON" if stats["used_existing_json"] else "auto-placed & wrote JSON"
    draco_str = f"Draco L{DRACO_LEVEL}" if stats["used_draco"] else "uncompressed"
    print("=" * 78)
    print(f"PET: {str(stats['pet']).upper()}  ->  {stats['out_glb']}")
    print(f"  Triangles : {stats['triangles']} (budget <= {MAX_TRIANGLES})")
    print(f"  Bones     : {stats['bones']} ({bone_src}: {stats['bones_json']})")
    print(f"  Actions   : {len(stats['actions'])} clips @ {FPS} fps — {actions_str}")  # type: ignore[arg-type]
    print(f"  File size : {stats['size_kb']:.1f} KB ({stats['size_bytes']} B, {draco_str})")
    print("=" * 78)


def parse_cli_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    raw_args = list(sys.argv if argv is None else argv)
    script_args = raw_args[raw_args.index("--") + 1 :] if "--" in raw_args else []

    parser = argparse.ArgumentParser(
        prog="rig_pets.py",
        description="Clean, palette-convert, auto-rig and animate raw chibi pet GLBs in Blender 4.2+.",
    )
    parser.add_argument("--in", dest="in_dir", default="./raw", help="Input directory containing <pet>_raw.glb")
    parser.add_argument("--out", dest="out_dir", default="./pets", help="Output directory for <pet>.glb & bones_<pet>.json")
    parser.add_argument(
        "--pets",
        nargs="+",
        choices=PETS,
        default=list(PETS),
        help="Optional subset of pets to process (default: cat dog dragon)",
    )
    return parser.parse_args(script_args)


def main(argv: Optional[Sequence[str]] = None) -> None:
    if not HAS_BPY:
        raise SystemExit("This script must be executed inside Blender 4.2+: blender -b -P rig_pets.py -- --in ./raw --out ./pets")

    args = parse_cli_args(argv)
    in_dir = Path(args.in_dir).resolve()
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    available_pets = [p for p in args.pets if (in_dir / f"{p}_raw.glb").is_file()]
    missing_pets = [p for p in args.pets if p not in available_pets]

    if not available_pets:
        expected = ", ".join(str(in_dir / f"{p}_raw.glb") for p in args.pets)
        raise FileNotFoundError(f"No input raw GLB files found. Expected: {expected}")

    for mp in missing_pets:
        print(f"[rig_pets] WARNING: {in_dir / f'{mp}_raw.glb'} not found — skipping '{mp}'.")

    all_stats: List[Dict[str, object]] = []
    for pet in available_pets:
        all_stats.append(process_single_pet(pet, in_dir, out_dir))

    print("\nFINAL SUMMARY")
    for st in all_stats:
        print_pet_summary(st)


if __name__ == "__main__":
    main()
