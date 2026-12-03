"""Horizontal opening-position check for the calibrated B01 MuJoCo scene (metres)."""
import json
from pathlib import Path

import ifcopenshell
import ifcopenshell.geom
import numpy as np


# The simulated north wall is at Y=4.55 in the demo IFC coordinate system.
WALL_Y = 4.55
DEMO_TOLERANCE_M = 0.05
X = np.arange(2.95, 6.50, .005)


def measured_edges(folder: Path, edge_pixels=None):
    meta = json.loads((folder / "metadata.json").read_text())
    pose = np.asarray(meta["pose"]["T_world_from_camera"])
    k = np.asarray(meta["intrinsics"]["K"])
    spec = meta["depth"]
    depth = np.fromfile(folder / "depth.bin", dtype="<f4").reshape(spec["height"], spec["width"])
    edges = []
    for height in np.linspace(1.06, 1.75, 8):
        world = np.column_stack((X, np.full_like(X, height), np.full_like(X, -WALL_Y)))
        local = (world - pose[:3, 3]) @ pose[:3, :3]
        distance = -local[:, 2]
        u = np.rint(k[0, 2] + k[0, 0] * local[:, 0] / distance).astype(int)
        v = np.rint(k[1, 2] - k[1, 1] * local[:, 1] / distance).astype(int)
        visible = (distance > 0) & (u >= 0) & (v >= 0) & (u < spec["width"]) & (v < spec["height"])
        offset = np.full_like(X, np.nan)
        offset[visible] = depth[v[visible], u[visible]] - distance[visible]
        wall = abs(offset) < .018
        recessed = offset > .024
        # A recessed span must be bounded by observed wall on BOTH sides.
        starts = np.flatnonzero(recessed & ~np.r_[False, recessed[:-1]])
        ends = np.flatnonzero(recessed & ~np.r_[recessed[1:], False])
        for left, right in zip(starts, ends):
            if (X[right] - X[left] > 1.0 and left >= 5 and right+5 < len(X)
                    and wall[left-5:left].sum() >= 3 and wall[right+1:right+6].sum() >= 3):
                edges.append((X[left], X[right]))
                if edge_pixels is not None:
                    edge_pixels.extend([(u[left], v[left]), (u[right], v[right])])
    if len(edges) < 5 or np.max(np.ptp(edges, axis=0)) > .04:
        return None
    return np.median(edges, axis=0)


def compare(model_path, guid, capture, *, export_scan=False):
    origin = json.loads((capture/"original"/"capture.json").read_text())["source"]
    if origin.get("simulator") != "MuJoCo" or origin.get("robot") != "Unitree Go2":
        raise ValueError("Unknown capture coordinate system")
    model = ifcopenshell.open(str(model_path))
    target = model.by_guid(guid)
    if not target.is_a("IfcWindow") or target.Name != "W-B01-01":
        raise ValueError("The pinned IFC does not contain the calibrated B01 window.")
    opening = target.FillsVoids[0].RelatingOpeningElement
    settings = ifcopenshell.geom.settings()
    settings.set("use-world-coords", True)
    shape = ifcopenshell.geom.create_shape(settings, opening)
    xyz = np.asarray(shape.geometry.verts).reshape(-1,3)
    lo, hi = xyz.min(axis=0), xyz.max(axis=0)
    if abs(lo[1] - WALL_Y) > .03 or abs((lo[2]+hi[2])/2 - 1.38) > .05:
        raise ValueError("The reference opening is outside the calibrated wall.")
    expected = float((lo[0]+hi[0])/2)
    samples = {}
    view_edges = {}
    accepted_pixels = {}
    for folder in sorted((capture / "original" / "frames").iterdir()):
        pixels = []
        edges = measured_edges(folder, pixels)
        if edges is not None:
            accepted_pixels[folder.name] = pixels
            view_edges[folder.name] = edges
            samples[folder.name] = float(np.mean(edges))
    if len(samples) < 2 or np.ptp(list(samples.values())) > .05:
        raise ValueError("The saved depth views do not resolve consistent opening edges.")
    observed = float(np.median(list(samples.values())))
    delta = observed - expected
    # Treat borderline differences as unresolved given pixel sampling and cross-view spread.
    margin = .01 + max(abs(x - observed) for x in samples.values())
    if abs(abs(delta) - DEMO_TOLERANCE_M) <= margin:
        raise ValueError("The measured offset is too close to the demo tolerance to classify.")
    folder = capture/"original"/"frames"/next(iter(samples))
    meta = json.loads((folder/"metadata.json").read_text())
    pose, k = np.asarray(meta["pose"]["T_world_from_camera"]), np.asarray(meta["intrinsics"]["K"])
    def project(x, height):
        px, py, pz = (np.array([x, height, -WALL_Y]) - pose[:3, 3]) @ pose[:3, :3]
        return [float(k[0, 2] - k[0, 0]*px/pz), float(k[1, 2] + k[1, 1]*py/pz)]

    centres = {key: project(x, 1.38) for key, x in [("design", expected), ("measured", observed)]}
    outline = [project(x, z) for x, z in [(lo[0],lo[2]), (hi[0],lo[2]), (hi[0],hi[2]), (lo[0],hi[2])]]
    # Only lateral edges were measured. Use the sampled vertical band, not an inferred opening height.
    sides = [[project(x, 1.06), project(x, 1.75)] for x in view_edges[folder.name]]
    overlay = dict(width=meta["rgb"]["width"], height=meta["rgb"]["height"], centres=centres,
                   design_outline=outline, measured_edges=sides)
    report = dict(outcome="discrepancy" if abs(delta) > DEMO_TOLERANCE_M else "clear", overlay=overlay,
                design_m=expected, observed_m=observed, delta_m=delta,
                tolerance_m=DEMO_TOLERANCE_M, views=list(samples))
    if export_scan:
        if __package__:
            from .scan_evidence import save_evidence
        else:
            from scan_evidence import save_evidence
        try:
            report["scan_sha256"] = save_evidence(capture, accepted_pixels, lo, hi, WALL_Y)
        except (OSError, ValueError):
            pass  # Missing display imagery does not invalidate a depth measurement.
    return report


if __name__ == "__main__":
    import sys
    try:
        report = compare(Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]), export_scan=True)
    except (OSError, KeyError, IndexError, RuntimeError, TypeError, ValueError):
        report = {"outcome":"inconclusive",
                  "reason":"Insufficient evidence for the calibrated B01 horizontal-position check."}
    print(json.dumps(report, allow_nan=False))
