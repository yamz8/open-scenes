"""Make the lamp-off helper images split_lights needs (plate/helpers/wall_off.jpg, all_off.jpg) with the repo's image
model call (harness/stages/plate_detail.py), from prompts kept with the scene recipe.

usage: off_helpers.py <scene_dir> <prompts.json> [name ...]
  prompts.json: {"keep": "...said after every prompt...", "wall_off": "...", "all_off": "..."}
  all_off is made from the wall_off result (so the main light is already off and nothing else drifts), unless
  wall_off is missing. Raw model output is kept as <name>_raw.*; every run's result is also kept as <name>_tryN.jpg.
"""
import base64, json, sys
from pathlib import Path
import cv2, numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "harness/stages"))
from plate_detail import call  # noqa: E402

sd, prompts = Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text())
names = sys.argv[3:] or ["wall_off", "all_off"]
plate_p = sd / "plate/plate.jpg"
H, W = cv2.imread(str(plate_p)).shape[:2]
out = sd / "plate/helpers"; out.mkdir(parents=True, exist_ok=True)


def part(p):
    return {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(Path(p).read_bytes()).decode()}}


for name in names:
    src = out / "wall_off.jpg" if name == "all_off" and (out / "wall_off.jpg").exists() else plate_p
    data, mime = call([part(src), {"text": prompts[name] + " " + prompts.get("keep", "")}])
    (out / f"{name}_raw.{'png' if 'png' in mime else 'jpg'}").write_bytes(data)
    a = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if a.shape[:2] != (H, W):
        a = cv2.resize(a, (W, H), interpolation=cv2.INTER_LANCZOS4)
    n = len(list(out.glob(f"{name}_try*.jpg")))
    cv2.imwrite(str(out / f"{name}_try{n}.jpg"), a, [cv2.IMWRITE_JPEG_QUALITY, 96])
    cv2.imwrite(str(out / f"{name}.jpg"), a, [cv2.IMWRITE_JPEG_QUALITY, 96])
    print(f"{name}: from {src.name}, {len(data)//1024} KB {mime} -> {name}.jpg (try{n})", flush=True)
