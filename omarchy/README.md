# Omarchy theme backgrounds with Open Scenes

This folder holds the recipe for turning Omarchy theme stills into live backgrounds (loops) with the Open Scenes
engine. It holds no images or videos: stills are read from a local checkout of `omarchy-themes-backgrounds`, and
finished loops are written into a local checkout of `omarchy-themes-loops`, so each asset keeps one home and its
own pull-request workflow.

## Why use the engine for a loop

- **The still stays exact.** Static pixels are the original image, so frame 0 of the loop is the still, with no
  re-encode drift.
- **The restart can be perfect.** Motion is computed, not taken from a generated clip, so if every effect runs on
  the same period the last frame joins the first with nothing to blend.
- **Every motion is a setting**: speed, amount and direction of mist, wind, lights and particles.

## Which stills fit

Good: motion is lights, mist, wind in foliage or particles in a scene with real depth.

| Still | What moves |
|---|---|
| jade-horse/01-mountain-horses (default) | mist through the valleys, pine sway, moon glow |
| retro-82/4-gateway | door glow, power lines in the wind, ground mist |
| nord/2-night-hawks | diner lights, street mist or rain, passing headlights |
| tokyo-night/1-winding-road | car headlights along the road, haze |
| ristretto/3-industrial-moon | window lights, haze between towers |
| tokyo-night/6-oma-cityscape | window lights, drifting clouds |
| ethereal/2-meadow | fog, tree sway, dust in the light |
| retro-82/2-dusk-guardian | mist, grass sway |
| lupine/02-cherry-blossom-white | branch sway, falling petals |
| gruvbox/5-leaves, ristretto/2-coffee-beans | leaf sway |

Poor: water as the main motion (the engine has no water), rocket smoke, churning painted clouds (Solitude),
abstract or graphic designs, space.

## Workflow

1. `omarchy/bin/open-scenes-gpu up --spot-fallback --wait 6`: create the GPU worker (Google Cloud, g2-standard-8 +
   NVIDIA L4) from the latest disk snapshot, in the first region that has an L4 free. On-demand is tried first,
   then Spot. The harness reaches it as `open-scenes-gpu` (`SCENE_WORKER=open-scenes-gpu` in `.env`).
2. `./harness/scene init <slug>`, put the still at `scenes/<slug>/plate/plate.jpg`, copy the scene folder to the
   worker (`rsync -a scenes/<slug>/ open-scenes-gpu:projects/open-scenes/scenes/<slug>/`).
3. Scenes with lights need lamp-off helpers (`plate/helpers/wall_off.jpg`, `all_off.jpg`) before `split_lights`;
   nothing in the harness makes them. `omarchy/bin/off_helpers.py <scene_dir> <prompts.json>` makes them with the
   repo's Gemini image call (all-off is made from the wall-off result); check that nothing but the light changed.
   Free-hanging wires: write `plate/cables_found.json` (rough points as fractions of the frame; the build snaps
   them to the real wire) and set `"cables": {"enabled": true}`.
4. `rsync -a scenes/<slug>/ open-scenes-gpu:projects/open-scenes/scenes/<slug>/`, then `./harness/scene build <slug>`.
5. Record on the worker (`node server/director.mjs` running there):
   `node omarchy/bin/capture_canvas.mjs --scene <slug> --out ~/cap/x --duration 10 --fps 30 --lights omarchy/scenes/<slug>/lights.mjs --query "snow=0&noise=0&ip=0&glare=0&autoExp=0&sharp=0&tempNoise=0&mountShake=0"`.
   Headless Chrome on the server renders WebGPU on the L4 but its page screenshots are black, so this reads the
   canvas directly (harness `capture_event` cannot be used there).
6. `omarchy/bin/still_delta.py <still> ~/cap/x out.mp4`: frame = still + render(t) - render(0) in linear light, so
   frame 0 is exactly the still and only the motion is added (the renderer's camera look brightens lamps).
7. `omarchy/bin/open-scenes-gpu down`: stop, snapshot the disk, delete the VM and its disk (keeps 2 snapshots).

Measured on the 02A laundry plate (Spot L4, 2026-12-10): full build about 6.5 min of GPU time.

## Not done yet

- A loop period shared by every effect, so a capture restarts exactly.
- 4K recording and encoding to the omarchy-themes-loops standard (1080p works: about 0.5 s per frame on the L4).
- Mist and wire sway are not periodic yet, so clips do not loop seamlessly.

## Scenes

| Scene | Still | Status |
|---|---|---|
| `91-retro82-gateway` | retro-82/4-gateway (art: Raja Nandepu) | built; 10 s 1080p test clip (door glow breathes, cyan rings pulse, wires and mist drift) |
