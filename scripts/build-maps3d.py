#!/usr/bin/env python3
"""
Convert the 7 CS2 Active Duty maps from awpy (.mesh + radars + map_data.json + callouts.json)
into lazy-loaded binary meshes (.bin), radar PNGs, and metadata JSONs for Road to Major v3.

Binary format (matches validated mirage-mesh.bin):
  uint32 nv, uint32 nt
  float32[nv * 3] positions (Three.js X, Y, Z)
  float32[nv * 2] uvs (u = rx, v = 1 - ry)
  uint32[nt * 3]  indices
"""
import json
import os
import shutil
import struct
import numpy as np
from PIL import Image, ImageFilter

AWPY_DIR = "/tmp/rtm-v3-refs/awpy"
OUT_DIR = "/workspace/major-cs-v3/public/maps3d"
THREE_SCALE = 100.0 / 1024.0  # 0.09765625

MAPS = [
    ("de_mirage",  "Mirage",  0.0),   # already ~1.3 MB, no decimation needed
    ("de_nuke",    "Nuke",    0.0),   # already ~1.5 MB, keep 2 floors intact
    ("de_dust2",   "Dust2",   0.22),
    ("de_anubis",  "Anubis",  0.40),
    ("de_ancient", "Ancient", 0.34),
    ("de_train",   "Train",   0.52),
    ("de_inferno", "Inferno", 0.45),
]

os.makedirs(OUT_DIR, exist_ok=True)
map_data = json.load(open(f"{AWPY_DIR}/map_data.json"))
all_callouts = json.load(open(f"{AWPY_DIR}/callouts.json"))


def load_raw_mesh(map_id: str):
    path = f"{AWPY_DIR}/{map_id}.mesh"
    b = open(path, "rb").read()
    magic, ver, nv, nt = struct.unpack_from("<4sIII", b, 0)
    v = np.frombuffer(b, dtype="<f4", count=nv * 3, offset=16).reshape(-1, 3).astype(np.float64)
    t = np.frombuffer(b, dtype="<i4", count=nt * 3, offset=16 + nv * 12).reshape(-1, 3)
    return v, t


def cs_to_radar_px(xs, ys, d):
    px = (xs - d["pos_x"]) / d["scale"]
    py = (d["pos_y"] - ys) / d["scale"]
    if d.get("rotate"):
        px, py = 1024.0 - py.copy(), px.copy()
    return px, py


def callout_center_from_planes(planes):
    """Estimate center of convex hull defined by half-space planes [nx, ny, nz, d] where n.p <= d."""
    # Axis-aligned planes give fast and reliable bounding box!
    xmin, xmax = -1e9, 1e9
    ymin, ymax = -1e9, 1e9
    zmin, zmax = -1e9, 1e9
    for nx, ny, nz, dist in planes:
        if abs(nx) > 0.95 and abs(ny) < 0.1 and abs(nz) < 0.1:
            if nx > 0:
                xmax = min(xmax, dist / nx)
            else:
                xmin = max(xmin, dist / nx)
        elif abs(ny) > 0.95 and abs(nx) < 0.1 and abs(nz) < 0.1:
            if ny > 0:
                ymax = min(ymax, dist / ny)
            else:
                ymin = max(ymin, dist / ny)
        elif abs(nz) > 0.95 and abs(nx) < 0.1 and abs(ny) < 0.1:
            if nz > 0:
                zmax = min(zmax, dist / nz)
            else:
                zmin = max(zmin, dist / nz)
    if xmin < xmax and ymin < ymax and xmin > -1e8 and xmax < 1e8 and ymin > -1e8 and ymax < 1e8:
        cz = 0.5 * (zmin + zmax) if (zmin > -1e8 and zmax < 1e8 and zmin < zmax) else 0.0
        return (0.5 * (xmin + xmax), 0.5 * (ymin + ymax), cz)
    return None


def decimate_vertex_cluster(pos, uv, idx, cell_size):
    """Fast, topology-preserving vertex clustering decimation in Three.js space."""
    if cell_size <= 0:
        return pos, uv, idx
    q = np.floor(pos / cell_size).astype(np.int64)
    # Encode 3D grid cell into unique key
    mins = q.min(axis=0)
    q = q - mins
    stride_y = int(q[:, 2].max()) + 2
    stride_x = (int(q[:, 1].max()) + 2) * stride_y
    keys = q[:, 0] * stride_x + q[:, 1] * stride_y + q[:, 2]

    uniq_keys, inverse = np.unique(keys, return_inverse=True)
    n_new = len(uniq_keys)

    # Average position and UV per cluster
    counts = np.bincount(inverse, minlength=n_new).astype(np.float64)
    new_pos = np.zeros((n_new, 3), dtype=np.float64)
    new_uv = np.zeros((n_new, 2), dtype=np.float64)
    for k in range(3):
        new_pos[:, k] = np.bincount(inverse, weights=pos[:, k], minlength=n_new) / counts
    for k in range(2):
        new_uv[:, k] = np.bincount(inverse, weights=uv[:, k], minlength=n_new) / counts

    new_idx = inverse[idx]
    # Remove degenerate triangles (any two identical vertices)
    valid = (new_idx[:, 0] != new_idx[:, 1]) & (new_idx[:, 1] != new_idx[:, 2]) & (new_idx[:, 0] != new_idx[:, 2])
    new_idx = new_idx[valid]

    # Remove duplicate triangles (same sorted vertex triple)
    sorted_tris = np.sort(new_idx, axis=1)
    tri_keys = (
        sorted_tris[:, 0].astype(np.int64) * (n_new * n_new)
        + sorted_tris[:, 1].astype(np.int64) * n_new
        + sorted_tris[:, 2].astype(np.int64)
    )
    _, uniq_tri_i = np.unique(tri_keys, return_index=True)
    new_idx = new_idx[np.sort(uniq_tri_i)]

    # Compact unused vertices
    used_verts, compact_inv = np.unique(new_idx.ravel(), return_inverse=True)
    new_pos = new_pos[used_verts]
    new_uv = new_uv[used_verts]
    new_idx = compact_inv.reshape(-1, 3)
    return new_pos, new_uv, new_idx


def convert_map(map_id: str, display_name: str, cell_size: float):
    d = map_data[map_id]
    v, t = load_raw_mesh(map_id)

    # Radar mask (dilated slightly to keep boundary walls)
    radar_src = f"{AWPY_DIR}/radars/{map_id}.png"
    rad = np.array(Image.open(radar_src).convert("RGBA"))
    mask_img = Image.fromarray((rad[:, :, 3] > 30).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(11))
    mask = np.array(mask_img) > 0

    # Also include lower radar mask if present (Nuke / Train)
    lower_src = f"{AWPY_DIR}/radars/{map_id}_lower.png"
    has_lower = os.path.exists(lower_src)
    if has_lower:
        rad_low = np.array(Image.open(lower_src).convert("RGBA"))
        mask_low = np.array(
            Image.fromarray((rad_low[:, :, 3] > 30).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(11))
        ) > 0
        mask = mask | mask_low

    # Project vertices to radar space
    vpx, vpy = cs_to_radar_px(v[:, 0], v[:, 1], d)
    tri_px = vpx[t]
    tri_py = vpy[t]

    # Filter triangles inside playable radar mask and drop giant skybox quads
    all_in = np.ones(len(t), dtype=bool)
    for k in range(3):
        vx = np.clip(tri_px[:, k], 0, 1023).astype(np.int32)
        vy = np.clip(tri_py[:, k], 0, 1023).astype(np.int32)
        inb = (tri_px[:, k] >= -12) & (tri_px[:, k] < 1036) & (tri_py[:, k] >= -12) & (tri_py[:, k] < 1036)
        all_in &= inb & mask[vy, vx]

    ext = np.maximum(tri_px.max(axis=1) - tri_px.min(axis=1), tri_py.max(axis=1) - tri_py.min(axis=1))
    keep = all_in & (ext < 260.0)
    t_kept = t[keep]

    # Compact vertices
    used, inv = np.unique(t_kept.ravel(), return_inverse=True)
    v_kept = v[used]
    idx = inv.reshape(-1, 3)

    # Compute z0 (1st percentile of kept vertices)
    z0 = float(np.percentile(v_kept[:, 2], 1))

    # Transform to Three.js coordinates (matching mirage-meta.json)
    kpx, kpy = cs_to_radar_px(v_kept[:, 0], v_kept[:, 1], d)
    rx = kpx / 1024.0
    ry = kpy / 1024.0

    pos = np.column_stack([
        (kpx - 512.0) * THREE_SCALE,
        ((v_kept[:, 2] - z0) / d["scale"]) * THREE_SCALE,
        (kpy - 512.0) * THREE_SCALE,
    ])
    uv = np.column_stack([rx, 1.0 - ry])

    # Clamp extreme vertical outliers (skybox roofs/pits)
    y_hi = float(np.percentile(pos[:, 1], 99.5)) + 6.0
    y_lo = float(np.percentile(pos[:, 1], 0.5)) - 3.0
    tri_y = pos[idx, 1]
    y_ok = (tri_y.max(axis=1) <= y_hi) & (tri_y.min(axis=1) >= y_lo)
    idx = idx[y_ok]
    used2, inv2 = np.unique(idx.ravel(), return_inverse=True)
    pos = pos[used2]
    uv = uv[used2]
    idx = inv2.reshape(-1, 3)

    # Decimate if cell_size > 0
    if cell_size > 0:
        pos, uv, idx = decimate_vertex_cluster(pos, uv, idx, cell_size)

    nv = len(pos)
    nt = len(idx)

    # Write binary mesh
    bin_path = f"{OUT_DIR}/{map_id}.bin"
    with open(bin_path, "wb") as f:
        f.write(struct.pack("<II", nv, nt))
        f.write(pos.astype("<f4").tobytes())
        f.write(uv.astype("<f4").tobytes())
        f.write(idx.astype("<u4").tobytes())

    # Copy radar PNG (and lower if present)
    shutil.copyfile(radar_src, f"{OUT_DIR}/{map_id}_radar.png")
    if has_lower:
        shutil.copyfile(lower_src, f"{OUT_DIR}/{map_id}_radar_lower.png")

    # Extract callouts & landmark positions from callouts.json
    raw_callouts = all_callouts.get(map_id, [])
    grouped = {}
    for entry in raw_callouts:
        name = entry["name"]
        c = callout_center_from_planes(entry.get("planes", []))
        if c is not None:
            grouped.setdefault(name, []).append(c)

    landmarks = {}
    callout_names = []
    for name, pts in grouped.items():
        callout_names.append(name)
        arr = np.array(pts, dtype=np.float64)
        cx, cy, cz = arr.mean(axis=0)
        cpx, cpy = cs_to_radar_px(np.array([cx]), np.array([cy]), d)
        lrx = float(np.clip(cpx[0] / 1024.0, 0.05, 0.95))
        lry = float(np.clip(cpy[0] / 1024.0, 0.05, 0.95))
        tx = round((lrx - 0.5) * 100.0, 3)
        tz = round((lry - 0.5) * 100.0, 3)
        ty = round(((cz - z0) / d["scale"]) * THREE_SCALE, 3)
        # Clamp y inside mesh bounds
        ty = float(np.clip(ty, float(pos[:, 1].min()) + 0.5, float(pos[:, 1].max()) - 1.0))
        landmarks[name] = {
            "x": tx,
            "y": round(ty, 3),
            "z": tz,
            "rx": round(lrx, 4),
            "ry": round(lry, 4),
        }

    meta = {
        "map": map_id,
        "displayName": display_name,
        "vertices": int(nv),
        "triangles": int(nt),
        "hasLowerRadar": has_lower,
        "bounds": {
            "min": [round(float(x), 3) for x in pos.min(axis=0)],
            "max": [round(float(x), 3) for x in pos.max(axis=0)],
        },
        "radarTransform": {
            "pos_x": float(d["pos_x"]),
            "pos_y": float(d["pos_y"]),
            "scale": float(d["scale"]),
            "rotate": bool(d.get("rotate", False)),
            "z0": round(z0, 3),
            "threeScale": THREE_SCALE,
        },
        "calloutNames": sorted(set(callout_names)),
        "landmarks": landmarks,
    }
    meta_path = f"{OUT_DIR}/{map_id}_meta.json"
    with open(meta_path, "w") as f:
        json.dump(meta, f, indent=2)

    size_mb = os.path.getsize(bin_path) / (1024 * 1024)
    print(f"{map_id:10s} | verts={nv:6d} | tris={nt:6d} | bin={size_mb:.2f} MB | callouts={len(landmarks):2d} | lower={has_lower}")
    return size_mb


total_mb = 0.0
for map_id, display_name, cell_size in MAPS:
    total_mb += convert_map(map_id, display_name, cell_size)
print(f"TOTAL BIN SIZE: {total_mb:.2f} MB")
