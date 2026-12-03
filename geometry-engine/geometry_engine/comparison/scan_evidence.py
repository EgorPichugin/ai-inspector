"""Display samples from accepted B01 views, in IFC metres (X, Y, Z)."""
import hashlib
import json
from pathlib import Path
from tempfile import NamedTemporaryFile

import numpy as np
from PIL import Image


def unproject(u, v, distances, k, pose):
    camera = np.column_stack(((u-k[0, 2])*distances/k[0, 0],
                              (k[1, 2]-v)*distances/k[1, 1], -distances))
    world = camera @ pose[:3, :3].T + pose[:3, 3]
    return np.column_stack((world[:, 0], -world[:, 2], world[:, 1]))


def save_evidence(capture, accepted_pixels, lo, hi, wall_y):
    clouds, edge_hits = [], []
    for frame, pixels in accepted_pixels.items():
        folder = capture / "original" / "frames" / frame
        meta = json.loads((folder/"metadata.json").read_text())
        pose, k = np.asarray(meta["pose"]["T_world_from_camera"]), np.asarray(meta["intrinsics"]["K"])
        spec = meta["depth"]
        depth = np.fromfile(folder/"depth.bin", dtype="<f4").reshape(spec["height"], spec["width"])
        with Image.open(folder/"rgb.jpg") as photo:
            grey = np.asarray(photo.convert("L"))
        v, u = np.mgrid[:depth.shape[0]:5, :depth.shape[1]:5]
        dist = depth[v, u]
        valid = np.isfinite(dist) & (dist > 0)
        u, v, dist = u[valid], v[valid], dist[valid]
        xyz = unproject(u, v, dist, k, pose)
        # Crop the inspection wall and its reveal. Missing returns remain empty.
        crop = ((xyz[:, 0] >= 2.85) & (xyz[:, 0] <= 6.55) &
                (abs(xyz[:, 1]-wall_y) <= .32) & (xyz[:, 2] >= .05) & (xyz[:, 2] <= 2.69))
        clouds.append(np.column_stack((xyz[crop], grey[v[crop], u[crop]])))
        u, v = np.asarray(pixels).T
        edge_hits.extend(unproject(u, v, depth[v,u], k, pose))
    cloud = np.concatenate(clouds)
    if not len(cloud):
        raise ValueError("No depth returns on the inspection wall")
    _, idx = np.unique(np.floor(cloud[:, :3]/.018).astype(int), axis=0, return_index=True)
    samples = cloud[idx].copy()
    samples[:, :3] *= 1000
    outline = [[x, wall_y, z] for x,z in ((lo[0],lo[2]),(hi[0],lo[2]),(hi[0],hi[2]),(lo[0],hi[2]))]
    body = json.dumps(dict(points_mm=np.rint(samples).astype(int).tolist(),
                           edge_hits_mm=np.rint(np.asarray(edge_hits)*1000).astype(int).tolist(),
                           design_mm=np.rint(np.asarray(outline)*1000).astype(int).tolist()),
                      separators=(",", ":"), allow_nan=False).encode()
    digest = hashlib.sha256(body).hexdigest()
    target = capture.parent / ("scan-" + digest + ".json")
    if not target.exists():
        with NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
            tmp.write(body)
        try:
            Path(tmp.name).replace(target)
        finally:
            Path(tmp.name).unlink(missing_ok=True)
    return digest

