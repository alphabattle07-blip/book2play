#!/usr/bin/env python3
"""
Book2Play Multi-Source Black-and-White 2D Whiteboard Renderer.

Composites real rasterized SVG assets from Levni Folio, Open Peeps, Kitbitz,
CocoMaterial, our Modular Character System, and cached AI fallback assets onto
a crisp #FFFFFF whiteboard canvas at 1280x720 @ 24fps.

Supports:
- Entry / exit transitions: fade_in, fade_out, slide_in, slide_out, draw_on
- Continuous motions: zoom_in, zoom_out, move_left, move_right, rotate,
  character_movement (multi-frame blink/stride/lip-sync), object_movement
- Scene transitions: fade, wipe_left, wipe_right
- Synchronized speaker captions and attribution credits bar
"""

import argparse
import json
import math
import subprocess
import textwrap
from pathlib import Path
from typing import Dict, List, Optional

from PIL import Image, ImageDraw, ImageFont

WIDTH = 1280
HEIGHT = 720
FPS = 24
WHITE = (255, 255, 255)
INK = (17, 17, 17)
INK_SOFT = (95, 95, 95)


def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = (
        [
            "/System/Library/Fonts/Supplemental/ChalkboardSE.ttc",
            "/System/Library/Fonts/Helvetica.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
        if bold
        else [
            "/System/Library/Fonts/Helvetica.ttc",
            "/System/Library/Fonts/Supplemental/ChalkboardSE.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    )
    for p in candidates:
        if Path(p).exists():
            try:
                return ImageFont.truetype(p, size=size)
            except Exception:
                continue
    return ImageFont.load_default()


FONT_TITLE = load_font(28, bold=True)
FONT_SUBTITLE = load_font(18, bold=False)
FONT_SPEAKER = load_font(20, bold=True)
FONT_CAPTION = load_font(24, bold=False)
FONT_CREDIT = load_font(13, bold=False)


def ease_out_cubic(u: float) -> float:
    u = max(0.0, min(1.0, u))
    return 1.0 - (1.0 - u) ** 3


def apply_alpha(img: Image.Image, opacity: float) -> Image.Image:
    if opacity >= 0.99:
        return img
    out = img.copy()
    alpha = out.getchannel("A")
    alpha = alpha.point(lambda a: int(a * max(0.0, min(1.0, opacity))))
    out.putalpha(alpha)
    return out


def apply_draw_on_reveal(img: Image.Image, progress: float) -> Image.Image:
    """Simulates a crisp left-to-right + top-to-bottom whiteboard ink draw-on reveal."""
    p = max(0.02, min(1.0, progress))
    if p >= 0.99:
        return img
    w, h = img.size
    reveal_w = max(1, int(w * p))
    cropped = Image.new("RGBA", (w, h), (255, 255, 255, 0))
    piece = img.crop((0, 0, reveal_w, h))
    cropped.paste(piece, (0, 0))
    return cropped


def apply_camera(frame: Image.Image, direction: str, frac: float) -> Image.Image:
    if direction == "static":
        return frame
    w, h = frame.size
    if direction == "zoom_in":
        scale = 1.0 + 0.055 * frac
    elif direction == "zoom_out":
        scale = 1.055 - 0.055 * frac
    else:
        scale = 1.045

    cw = int(w / scale)
    ch = int(h / scale)
    dx = w - cw
    dy = h - ch
    if direction == "pan_right":
        left = int(dx * frac)
    elif direction == "pan_left":
        left = int(dx * (1.0 - frac))
    else:
        left = dx // 2
    top = dy // 2
    return frame.crop((left, top, left + cw, top + ch)).resize((w, h), Image.Resampling.BILINEAR)


def load_rgba_safe(path_str: Optional[str]) -> Optional[Image.Image]:
    if not path_str or not Path(path_str).exists():
        return None
    return Image.open(path_str).convert("RGBA")


def render_scene(
    scene: dict,
    scene_audio: dict,
    book_title: str,
    credits_line: str,
    out_mp4: str,
    ffmpeg_bin: str,
) -> dict:
    duration = float(scene_audio["totalDurationSeconds"])
    total_frames = max(1, int(round(duration * FPS)))
    segments = scene_audio.get("segments", [])
    camera_dir = scene.get("cameraDirection", "static")
    scene_transition = scene.get("sceneTransition", "fade")
    scene_title = f"Scene {scene['sceneNumber']}: {scene['title']}"

    # Preload only this scene's rasterized layer PNGs
    loaded_layers = []
    for layer in scene.get("layers", []):
        base_img = load_rgba_safe(layer.get("pngPath"))
        if base_img is None:
            continue
        loaded_layers.append(
            {
                "spec": layer,
                "idle": base_img,
                "talk": load_rgba_safe(layer.get("talkPngPath")) or base_img,
                "blink": load_rgba_safe(layer.get("blinkPngPath")) or base_img,
                "step": load_rgba_safe(layer.get("altStepPngPath")) or base_img,
            }
        )

    ffmpeg_cmd = [
        ffmpeg_bin,
        "-y",
        "-f",
        "rawvideo",
        "-vcodec",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{WIDTH}x{HEIGHT}",
        "-r",
        str(FPS),
        "-i",
        "-",
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        out_mp4,
    ]

    proc = subprocess.Popen(
        ffmpeg_cmd,
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    assert proc.stdin is not None

    for f_idx in range(total_frames):
        t = f_idx / FPS
        frac = f_idx / max(1, total_frames - 1)

        # Find active speech segment at timestamp t
        active_seg: Optional[dict] = None
        for seg in segments:
            if seg["startSeconds"] <= t <= seg["endSeconds"]:
                active_seg = seg
                break
        active_speaker = (active_seg["speaker"] if active_seg else "").strip().lower()

        canvas = Image.new("RGBA", (WIDTH, HEIGHT), (255, 255, 255, 255))
        draw = ImageDraw.Draw(canvas)

        # Clean minimalist hand-drawn border & header
        draw.rectangle([20, 16, WIDTH - 20, HEIGHT - 16], outline=INK, width=3)
        draw.line([(20, 74), (WIDTH - 20, 74)], fill=INK, width=2)
        draw.text((42, 32), book_title.upper(), fill=INK_SOFT, font=FONT_SUBTITLE)
        tb = draw.textbbox((0, 0), scene_title, font=FONT_TITLE)
        draw.text((WIDTH - 42 - (tb[2] - tb[0]), 26), scene_title, fill=INK, font=FONT_TITLE)

        # Clean whiteboard stage ground line
        draw.line([(56, 512), (WIDTH - 56, 512)], fill=(195, 195, 195), width=2)

        # Composite each resolved layer with its entry, motion, and exit animations
        for item in loaded_layers:
            spec = item["spec"]
            enter_t = float(spec.get("enterAtSeconds", 0.2))
            exit_t = float(spec.get("exitAtSeconds", duration - 0.35))
            if t < enter_t:
                continue

            entry_u = ease_out_cubic((t - enter_t) / 1.1)
            exit_u = 1.0 - max(0.0, (t - exit_t) / 0.35) if t > exit_t else 1.0

            # Pick active frame for modular characters (real mouth-open / blink / stride frames!)
            role = spec.get("role", "object")
            if role == "character":
                char_label = (spec.get("characterDisplayName") or spec.get("assetName") or "").strip().lower()
                is_speaking = bool(active_speaker and char_label == active_speaker)
                is_blinking = (int(t * 2.1) % 7 == 0) and ((t * 2.1) % 1.0 < 0.14)
                pose = spec.get("pose", "standing")
                if is_speaking and (int(t * 8.0) % 2 == 0):
                    sprite = item["talk"]
                elif pose in ("walking", "running") and (int(t * 4.5) % 2 == 1):
                    sprite = item["step"]
                elif is_blinking:
                    sprite = item["blink"]
                else:
                    sprite = item["idle"]
            else:
                sprite = item["idle"]

            # Compute transforms
            base_scale = float(spec.get("scale", 1.0))
            motion = spec.get("motionAction", "object_movement")
            entry = spec.get("entryTransition", "fade_in")
            angle = float(spec.get("rotationDeg", 0.0))

            scale = base_scale
            dx = 0.0
            dy = 0.0
            opacity = exit_u

            if entry == "fade_in":
                opacity *= entry_u
            elif entry == "slide_in":
                slide_dir = -1 if float(spec.get("x", 0.5)) < 0.5 else 1
                dx += (1.0 - entry_u) * 140.0 * slide_dir
                opacity *= min(1.0, entry_u * 1.4)
            elif entry == "draw_on":
                sprite = apply_draw_on_reveal(sprite, (t - enter_t) / 1.8)

            # Continuous motion actions
            if motion == "zoom_in":
                scale *= 1.0 + 0.08 * frac
            elif motion == "zoom_out":
                scale *= 1.08 - 0.08 * frac
            elif motion == "move_left":
                dx -= 42.0 * frac
            elif motion == "move_right":
                dx += 42.0 * frac
            elif motion == "rotate":
                angle += math.sin(t * 1.5) * 6.0
            elif motion == "object_movement":
                dy += math.sin(t * 2.2) * 6.0
            elif motion == "character_movement":
                dy += math.sin(t * 2.8) * 3.0

            # Resize & rotate sprite cleanly
            sw = max(16, int(sprite.width * scale))
            sh = max(16, int(sprite.height * scale))
            transformed = sprite.resize((sw, sh), Image.Resampling.LANCZOS)
            if abs(angle) > 0.2:
                transformed = transformed.rotate(angle, expand=True, resample=Image.Resampling.BICUBIC)
            transformed = apply_alpha(transformed, opacity)

            px = int(float(spec.get("x", 0.5)) * WIDTH + dx - transformed.width / 2)
            py = int(float(spec.get("y", 0.45)) * HEIGHT + dy - transformed.height / 2)
            canvas.alpha_composite(transformed, dest=(px, py))

            # Subtle character nameplate under feet
            if role == "character":
                label = spec.get("characterDisplayName") or spec.get("assetName") or ""
                if label:
                    lb = draw.textbbox((0, 0), label, font=FONT_SUBTITLE)
                    lw = lb[2] - lb[0]
                    draw.text(
                        (int(float(spec.get("x", 0.5)) * WIDTH - lw / 2), 516),
                        label,
                        fill=INK_SOFT,
                        font=FONT_SUBTITLE,
                    )

        # Synchronized speaker caption box
        draw.rectangle([52, 544, WIDTH - 52, 668], fill=(255, 255, 255, 245), outline=INK, width=3)
        if active_seg:
            speaker_tag = active_seg["speaker"].upper()
            sb = draw.textbbox((0, 0), speaker_tag, font=FONT_SPEAKER)
            tag_w = (sb[2] - sb[0]) + 24
            draw.rectangle([72, 529, 72 + tag_w, 560], fill=INK)
            draw.text((84, 534), speaker_tag, fill=WHITE, font=FONT_SPEAKER)

            lines = textwrap.wrap(active_seg["text"], width=68)[:3]
            for li, line in enumerate(lines):
                draw.text((76, 570 + li * 30), line, fill=INK, font=FONT_CAPTION)
        else:
            draw.text((76, 590), scene_title, fill=INK_SOFT, font=FONT_SUBTITLE)

        # Attribution credit footer (preserves CC BY 4.0 Levni attribution cleanly!)
        if credits_line:
            draw.text((54, 676), credits_line[:115], fill=INK_SOFT, font=FONT_CREDIT)

        rgb_frame = apply_camera(canvas.convert("RGB"), camera_dir, frac)

        # Scene entry transition (first 0.45s)
        if t < 0.45:
            u = ease_out_cubic(t / 0.45)
            if scene_transition == "fade":
                white_bg = Image.new("RGB", (WIDTH, HEIGHT), WHITE)
                rgb_frame = Image.blend(white_bg, rgb_frame, u)
            elif scene_transition in ("wipe_left", "wipe_right"):
                wiped = Image.new("RGB", (WIDTH, HEIGHT), WHITE)
                cut_w = max(1, int(WIDTH * u))
                if scene_transition == "wipe_left":
                    wiped.paste(rgb_frame.crop((0, 0, cut_w, HEIGHT)), (0, 0))
                else:
                    wiped.paste(rgb_frame.crop((WIDTH - cut_w, 0, WIDTH, HEIGHT)), (WIDTH - cut_w, 0))
                rgb_frame = wiped

        proc.stdin.write(rgb_frame.tobytes())

    proc.stdin.close()
    err_bytes = proc.stderr.read() if proc.stderr else b""
    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"FFmpeg whiteboard scene render failed ({ret}): {err_bytes.decode(errors='ignore')}")

    return {
        "sceneNumber": int(scene["sceneNumber"]),
        "videoPath": out_mp4,
        "durationSeconds": round(duration, 3),
        "width": WIDTH,
        "height": HEIGHT,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Book2Play Multi-Source Whiteboard 2D Renderer")
    parser.add_argument("--plan", required=True)
    parser.add_argument("--audio-manifest", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    plan = json.loads(Path(args.plan).read_text(encoding="utf-8"))
    audio_manifest = json.loads(Path(args.audio_manifest).read_text(encoding="utf-8"))
    audio_by_scene = {int(s["sceneNumber"]): s for s in audio_manifest.get("scenes", [])}

    rendered_scenes = []
    for scene in plan.get("scenes", []):
        s_num = int(scene["sceneNumber"])
        scene_audio = audio_by_scene.get(s_num)
        if not scene_audio:
            raise RuntimeError(f"Missing audio manifest entry for scene {s_num}")
        out_mp4 = str(out_dir / f"scene_{s_num}.mp4")
        info = render_scene(
            scene=scene,
            scene_audio=scene_audio,
            book_title=plan.get("bookTitle", "Book2Play"),
            credits_line=plan.get("creditsLine", ""),
            out_mp4=out_mp4,
            ffmpeg_bin=args.ffmpeg,
        )
        rendered_scenes.append(info)

    result = {
        "engineUsed": "book2play-multisource-whiteboard-2d",
        "scenesDir": str(out_dir),
        "scenes": rendered_scenes,
        "notes": [
            f"Rendered {len(rendered_scenes)} scenes with multi-source B&W SVG assets & modular characters."
        ],
    }

    (out_dir / "render_manifest.json").write_text(json.dumps(result, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
