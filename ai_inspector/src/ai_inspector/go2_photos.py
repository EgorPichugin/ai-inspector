"""Browser previews of the committed MuJoCo RGB-D observations."""
from io import BytesIO
import json
from pathlib import Path
import re

from PIL import Image


FRAME_NAME = re.compile(r"window-[0-9]{2,4}")


def available_views(mission: Path) -> list[str]:
    frames = mission / "capture" / "original" / "frames"
    if not frames.is_dir():
        return []
    return sorted(
        folder.name for folder in frames.iterdir()
        if FRAME_NAME.fullmatch(folder.name) and (folder / "rgb.jpg").is_file()
    )


def depth_png(folder: Path) -> bytes:
    spec = json.loads((folder / "metadata.json").read_text(encoding="utf-8"))["depth"]
    width, height = spec["width"], spec["height"]
    depth = Image.frombytes("F", (width, height), (folder / "depth.bin").read_bytes(), "raw", "F;32F")
    # Match the simulator's fixed 0–4 m scale across views. Zero is missing depth.
    luminance = depth.point(lambda distance: 255 - distance * (255 / 4)).convert("L")
    valid = depth.point(lambda distance: distance * 65535).convert("L").point(lambda x: 255 if x else 0)
    luminance.paste(0, mask=valid.point(lambda x: 255 - x))
    output = BytesIO()
    luminance.save(output, format="PNG")
    return output.getvalue()

