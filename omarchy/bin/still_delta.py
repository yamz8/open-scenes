"""Put the motion of a rendered clip on the untouched still: out(t) = still + render(t) - render(0), in linear light.

The renderer adds a security-camera look (halation, lamp boost) that changes the painting even when nothing moves;
this keeps every pixel of frame 0 equal to the still and carries over only what changes (lights, mist, wires).

usage: still_delta.py <still image> <frames dir (NNNN.png)> <out.mp4> [--fps 30] [--crf 16] [--png-dir DIR]
"""
import argparse, subprocess
from pathlib import Path
import cv2, numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("still"); ap.add_argument("frames"); ap.add_argument("out")
ap.add_argument("--fps", type=int, default=30); ap.add_argument("--crf", type=int, default=16); ap.add_argument("--png-dir")
a = ap.parse_args()

def lin(s): s = s.astype(np.float32) / 255; return np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)
def srgb8(l):
    l = np.clip(l, 0, 1); s = np.where(l <= 0.0031308, l * 12.92, 1.055 * l ** (1 / 2.4) - 0.055)
    return (s * 255 + 0.5).astype(np.uint8)

files = sorted(Path(a.frames).glob("*.png"))
r0 = lin(cv2.imread(str(files[0])))
H, W = r0.shape[:2]
still8 = cv2.resize(cv2.imread(a.still), (W, H), interpolation=cv2.INTER_AREA)
still = lin(still8)
enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(a.fps), "-i", "-",
                        "-c:v", "libx264", "-preset", "slow", "-crf", str(a.crf), "-pix_fmt", "yuv420p", "-movflags", "+faststart", a.out], stdin=subprocess.PIPE)
if a.png_dir: Path(a.png_dir).mkdir(parents=True, exist_ok=True)
for i, f in enumerate(files):
    out = still8 if i == 0 else srgb8(still + lin(cv2.imread(str(f))) - r0)
    enc.stdin.write(out.tobytes())
    if a.png_dir: cv2.imwrite(str(Path(a.png_dir) / f.name), out)
enc.stdin.close(); enc.wait()
print(f"{len(files)} frames {W}x{H} -> {a.out}")
