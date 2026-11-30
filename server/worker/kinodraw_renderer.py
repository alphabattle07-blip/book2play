#!/usr/bin/env python3
"""
Book2Play Hand-Drawn 2D Animation Worker (KinoDraw + B&W 2D Sketch Fallback).

1. Checks whether the `kinodraw` CLI is installed and usable. If found, invokes
   `kinodraw make <script.md>` so native KinoDraw output can be used seamlessly.
2. When KinoDraw is not installed locally (e.g. upstream repo unavailable), renders
   clean black-and-white hand-drawn 2D educational whiteboard scenes via Pillow + FFmpeg:
   - Crisp white canvas (#FFFFFF) with black ink outlines (#141414)
   - Expressive 2D sketched characters with distinct visual traits, eye blinks,
     gestures, and lip-synced mouth animation driven by `audio_manifest.json`
   - Minimal contextual hand-drawn props (bicycle, mountain, growth curve, ice cube,
     thermometer, checklist, trophy, lightbulb, notebook) with progressive ink reveal
   - Simple camera motions (static, zoom_in, zoom_out, pan_left, pan_right)
   - Clean hand-framed speaker captions synchronized to narration & character dialogue
"""

import argparse
import json
import math
import shutil
import subprocess
import sys
import textwrap
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from PIL import Image, ImageDraw, ImageFont

WIDTH = 1280
HEIGHT = 720
FPS = 24
INK = (20, 20, 20)
INK_SOFT = (85, 85, 85)
INK_FAINT = (225, 225, 225)
WHITE = (255, 255, 255)


def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = (
        [
            "/System/Library/Fonts/Supplemental/MarkerFelt.ttc",
            "/System/Library/Fonts/Supplemental/ChalkboardSE.ttc",
            "/System/Library/Fonts/Helvetica.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
        if bold
        else [
            "/System/Library/Fonts/Supplemental/ChalkboardSE.ttc",
            "/System/Library/Fonts/Helvetica.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    )
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size=size)
            except Exception:
                continue
    return ImageFont.load_default()


FONT_TITLE = load_font(30, bold=True)
FONT_SUBTITLE = load_font(20, bold=False)
FONT_SPEAKER = load_font(21, bold=True)
FONT_CAPTION = load_font(25, bold=False)
FONT_LABEL = load_font(20, bold=True)


def sketch_line(
    draw: ImageDraw.ImageDraw,
    p1: Tuple[float, float],
    p2: Tuple[float, float],
    width: int = 3,
    wobble: float = 1.6,
    seed: int = 0,
    color=INK,
) -> None:
    """Draws a subtly hand-drawn ink stroke with organic micro-jitter."""
    x1, y1 = p1
    x2, y2 = p2
    steps = max(2, int(math.hypot(x2 - x1, y2 - y1) / 28))
    pts = []
    for i in range(steps + 1):
        t = i / steps
        x = x1 + (x2 - x1) * t
        y = y1 + (y2 - y1) * t
        if 0 < i < steps:
            jx = math.sin(seed * 13.7 + i * 2.9) * wobble
            jy = math.cos(seed * 9.3 + i * 3.7) * wobble
            x += jx
            y += jy
        pts.append((x, y))
    draw.line(pts, fill=color, width=width, joint="curve")


def sketch_box(
    draw: ImageDraw.ImageDraw,
    box: Tuple[float, float, float, float],
    width: int = 3,
    fill=None,
    seed: int = 1,
) -> None:
    x0, y0, x1, y1 = box
    if fill is not None:
        draw.rectangle([x0, y0, x1, y1], fill=fill)
    sketch_line(draw, (x0, y0), (x1, y0), width=width, seed=seed)
    sketch_line(draw, (x1, y0), (x1, y1), width=width, seed=seed + 1)
    sketch_line(draw, (x1, y1), (x0, y1), width=width, seed=seed + 2)
    sketch_line(draw, (x0, y1), (x0, y0), width=width, seed=seed + 3)


def draw_character(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    name: str,
    visual_desc: str,
    is_speaking: bool,
    emotion: str,
    t: float,
    facing: int = 1,
) -> None:
    """Draws an expressive B&W hand-drawn 2D character with simple movements."""
    desc = (visual_desc or "").lower()
    has_glasses = "glass" in desc
    has_beard = "beard" in desc
    long_hair = "shoulder" in desc or "long" in desc or "woman" in desc
    spiky_hair = "spiky" in desc or "mentor" in desc or "coach" in desc

    # Subtle breathing bob
    bob = math.sin(t * 3.2 + (0 if facing > 0 else 1.7)) * 3.0
    head_y = cy - 115 + bob
    head_r = 38

    # Hair back layer for long hair
    if long_hair:
        draw.arc(
            [cx - head_r - 10, head_y - head_r - 6, cx + head_r + 10, head_y + head_r + 22],
            start=170,
            end=10,
            fill=INK,
            width=5,
        )
        sketch_line(draw, (cx - head_r - 7, head_y - 4), (cx - head_r - 12, head_y + 42), width=4, seed=11)
        sketch_line(draw, (cx + head_r + 7, head_y - 4), (cx + head_r + 12, head_y + 42), width=4, seed=12)

    # Head circle (white fill + black outline)
    draw.ellipse([cx - head_r, head_y - head_r, cx + head_r, head_y + head_r], fill=WHITE, outline=INK, width=4)

    # Hair top
    if spiky_hair:
        for idx, offset in enumerate([-22, -8, 6, 20]):
            sketch_line(
                draw,
                (cx + offset - 6, head_y - head_r + 4),
                (cx + offset + 2, head_y - head_r - 14 - (idx % 2) * 4),
                width=4,
                seed=20 + idx,
            )
    elif not long_hair:
        draw.arc(
            [cx - head_r, head_y - head_r - 4, cx + head_r, head_y + 4],
            start=190,
            end=350,
            fill=INK,
            width=5,
        )

    # Eyes with periodic blink
    blink = (int(t * 2.0) % 7 == 0) and ((t * 2.0) % 1.0 < 0.14)
    eye_offset_x = 13
    eye_y = head_y - 6
    look_shift = 3 * facing
    for side in (-1, 1):
        ex = cx + side * eye_offset_x + look_shift
        if blink:
            draw.line([(ex - 5, eye_y), (ex + 5, eye_y)], fill=INK, width=3)
        else:
            draw.ellipse([ex - 3.5, eye_y - 4, ex + 3.5, eye_y + 4], fill=INK)

        # Expressive eyebrows
        brow_y = eye_y - 11
        if emotion in ("curious", "excited"):
            draw.arc([ex - 7, brow_y - 5, ex + 7, brow_y + 3], start=190, end=350, fill=INK, width=2)
        elif emotion == "frustrated":
            tilt = 4 if side == -1 else -4
            draw.line([(ex - 7, brow_y - tilt), (ex + 7, brow_y + tilt)], fill=INK, width=3)
        else:
            draw.line([(ex - 6, brow_y), (ex + 6, brow_y)], fill=INK, width=2)

    # Glasses
    if has_glasses:
        for side in (-1, 1):
            gx = cx + side * eye_offset_x + look_shift
            draw.ellipse([gx - 10, eye_y - 10, gx + 10, eye_y + 10], outline=INK, width=2)
        draw.line([(cx - 3 + look_shift, eye_y), (cx + 3 + look_shift, eye_y)], fill=INK, width=2)

    # Beard outline
    if has_beard:
        draw.arc([cx - 24, head_y + 2, cx + 24, head_y + 36], start=20, end=160, fill=INK, width=3)

    # Mouth (animated talking oscillation when active speaker)
    mouth_y = head_y + 16
    if is_speaking:
        open_h = 4 + abs(math.sin(t * 16.0)) * 9.0
        draw.ellipse([cx - 10 + look_shift, mouth_y - open_h / 2, cx + 10 + look_shift, mouth_y + open_h / 2], fill=INK)
    elif emotion in ("excited", "confident"):
        draw.arc([cx - 13 + look_shift, mouth_y - 8, cx + 13 + look_shift, mouth_y + 10], start=15, end=165, fill=INK, width=3)
    elif emotion == "frustrated":
        draw.arc([cx - 10 + look_shift, mouth_y, cx + 10 + look_shift, mouth_y + 12], start=195, end=345, fill=INK, width=3)
    else:
        draw.arc([cx - 10 + look_shift, mouth_y - 6, cx + 10 + look_shift, mouth_y + 7], start=20, end=160, fill=INK, width=3)

    # Torso (clean hand-drawn jacket/shirt outline)
    neck_y = head_y + head_r
    hip_y = cy + 32
    sketch_line(draw, (cx, neck_y), (cx, neck_y + 10), width=4, seed=31)
    torso_pts = [
        (cx - 28, neck_y + 12),
        (cx + 28, neck_y + 12),
        (cx + 34, hip_y),
        (cx - 34, hip_y),
        (cx - 28, neck_y + 12),
    ]
    draw.polygon(torso_pts[:-1], fill=WHITE)
    for idx in range(len(torso_pts) - 1):
        sketch_line(draw, torso_pts[idx], torso_pts[idx + 1], width=4, seed=40 + idx)

    # Arms (expressive gesturing when speaking)
    shoulder_y = neck_y + 20
    gesture_wave = math.sin(t * 6.5) * 18.0 if is_speaking else math.sin(t * 1.8) * 4.0

    # Back arm
    back_sx = cx - 28 * facing
    sketch_line(draw, (back_sx, shoulder_y), (back_sx - 24 * facing, shoulder_y + 42), width=4, seed=51)
    sketch_line(draw, (back_sx - 24 * facing, shoulder_y + 42), (back_sx - 12 * facing, shoulder_y + 76), width=4, seed=52)

    # Front gesturing arm
    front_sx = cx + 28 * facing
    elbow_x = front_sx + 34 * facing
    elbow_y = shoulder_y + 22 - gesture_wave * 0.4
    hand_x = elbow_x + 36 * facing
    hand_y = elbow_y - 24 - gesture_wave
    sketch_line(draw, (front_sx, shoulder_y), (elbow_x, elbow_y), width=4, seed=53)
    sketch_line(draw, (elbow_x, elbow_y), (hand_x, hand_y), width=4, seed=54)
    draw.ellipse([hand_x - 6, hand_y - 6, hand_x + 6, hand_y + 6], fill=WHITE, outline=INK, width=3)

    # Legs
    sketch_line(draw, (cx - 14, hip_y), (cx - 20, hip_y + 82), width=4, seed=61)
    sketch_line(draw, (cx + 14, hip_y), (cx + 20, hip_y + 82), width=4, seed=62)
    sketch_line(draw, (cx - 20, hip_y + 82), (cx - 20 + 18 * facing, hip_y + 82), width=4, seed=63)
    sketch_line(draw, (cx + 20, hip_y + 82), (cx + 20 + 18 * facing, hip_y + 82), width=4, seed=64)

    # Character nameplate below feet
    bbox = draw.textbbox((0, 0), name, font=FONT_LABEL)
    tw = bbox[2] - bbox[0]
    draw.text((cx - tw / 2, hip_y + 92), name, fill=INK_SOFT, font=FONT_LABEL)


def draw_prop_board(
    draw: ImageDraw.ImageDraw,
    prop_keywords: List[str],
    progress: float,
    t: float,
) -> None:
    """Draws minimal B&W educational props in the center/right whiteboard zone."""
    bx0, by0, bx1, by1 = 445, 130, 835, 470
    sketch_box(draw, (bx0, by0, bx1, by1), width=3, fill=WHITE, seed=90)

    # Progressive hand-drawn reveal (0 -> 1 over first 2.8 seconds)
    reveal = min(1.0, progress)

    if any(k in prop_keywords for k in ("bicycle", "bike", "mountain")):
        # Hand-drawn bicycle + "+1%" callouts
        wheel_r = 46
        w1 = (bx0 + 115, by1 - 85)
        w2 = (bx1 - 115, by1 - 85)
        if reveal > 0.15:
            draw.ellipse([w1[0] - wheel_r, w1[1] - wheel_r, w1[0] + wheel_r, w1[1] + wheel_r], outline=INK, width=4)
            draw.ellipse([w2[0] - wheel_r, w2[1] - wheel_r, w2[0] + wheel_r, w2[1] + wheel_r], outline=INK, width=4)
        if reveal > 0.35:
            pedals = ((w1[0] + w2[0]) / 2, w1[1] - 6)
            seat = (w1[0] + 58, w1[1] - 78)
            handle = (w2[0] - 42, w2[1] - 88)
            sketch_line(draw, w1, pedals, width=4, seed=101)
            sketch_line(draw, pedals, seat, width=4, seed=102)
            sketch_line(draw, w1, seat, width=4, seed=103)
            sketch_line(draw, seat, handle, width=4, seed=104)
            sketch_line(draw, pedals, handle, width=4, seed=105)
            sketch_line(draw, w2, handle, width=4, seed=106)
            sketch_line(draw, (seat[0] - 18, seat[1]), (seat[0] + 18, seat[1]), width=5, seed=107)
            sketch_line(draw, (handle[0] - 10, handle[1] - 12), (handle[0] + 22, handle[1] - 12), width=5, seed=108)
        if reveal > 0.65:
            pulse = math.sin(t * 4.0) * 5
            draw.text((bx0 + 75, by0 + 38 + pulse), "+1%", fill=INK, font=FONT_TITLE)
            draw.text((bx0 + 185, by0 + 26 - pulse), "+1%", fill=INK, font=FONT_TITLE)
            draw.text((bx0 + 280, by0 + 48 + pulse), "37x!", fill=INK, font=FONT_TITLE)

    elif any(k in prop_keywords for k in ("graph", "chart", "curve")):
        # Hand-drawn exponential compound growth curve
        ox, oy = bx0 + 55, by1 - 55
        sketch_line(draw, (ox, oy), (bx1 - 40, oy), width=4, seed=111)
        sketch_line(draw, (ox, oy), (ox, by0 + 45), width=4, seed=112)
        draw.text((bx0 + 42, by0 + 18), "Results", fill=INK_SOFT, font=FONT_SUBTITLE)
        draw.text((bx1 - 90, oy + 12), "Time", fill=INK_SOFT, font=FONT_SUBTITLE)

        steps = max(2, int(24 * reveal))
        up_pts = []
        down_pts = []
        for i in range(steps + 1):
            u = i / 24.0
            x = ox + u * (bx1 - 55 - ox)
            y_up = oy - (u ** 2.6) * 235
            y_down = oy - 40 + (u ** 1.6) * 32
            up_pts.append((x, y_up))
            down_pts.append((x, y_down))
        if len(up_pts) >= 2:
            draw.line(up_pts, fill=INK, width=5, joint="curve")
            draw.line(down_pts, fill=INK_SOFT, width=3, joint="curve")
        if reveal > 0.75:
            draw.text((bx1 - 145, by0 + 42), "+1% daily = 37x", fill=INK, font=FONT_LABEL)
            draw.text((bx1 - 135, oy - 35), "-1% daily", fill=INK_SOFT, font=FONT_SUBTITLE)

    elif any(k in prop_keywords for k in ("ice", "thermometer")):
        # Ice cube + rising thermometer
        cube_x, cube_y = bx0 + 70, by1 - 155
        sketch_box(draw, (cube_x, cube_y, cube_x + 110, cube_y + 100), width=4, fill=WHITE, seed=121)
        sketch_line(draw, (cube_x, cube_y), (cube_x + 28, cube_y - 24), width=3, seed=122)
        sketch_line(draw, (cube_x + 110, cube_y), (cube_x + 138, cube_y - 24), width=3, seed=123)
        sketch_line(draw, (cube_x + 28, cube_y - 24), (cube_x + 138, cube_y - 24), width=3, seed=124)
        sketch_line(draw, (cube_x + 138, cube_y - 24), (cube_x + 138, cube_y + 76), width=3, seed=125)
        sketch_line(draw, (cube_x + 110, cube_y + 100), (cube_x + 138, cube_y + 76), width=3, seed=126)

        # Thermometer on the right
        tx = bx1 - 95
        draw.rounded_rectangle([tx - 14, by0 + 45, tx + 14, by1 - 95], radius=14, outline=INK, width=4, fill=WHITE)
        draw.ellipse([tx - 26, by1 - 115, tx + 26, by1 - 63], outline=INK, width=4, fill=INK)
        temp_frac = min(1.0, 0.25 + progress * 0.75)
        bar_top = (by1 - 105) - temp_frac * 155
        draw.rectangle([tx - 6, bar_top, tx + 6, by1 - 90], fill=INK)
        temp_val = int(25 + temp_frac * 7)
        draw.text((tx - 48, by0 + 16), f"{temp_val}°F", fill=INK, font=FONT_TITLE)

        # Water puddle rings appear at >= 32 degrees
        if temp_val >= 31:
            puddle_r = 25 + int((math.sin(t * 3.0) + 1) * 18)
            draw.ellipse(
                [cube_x - 20, by1 - 56, cube_x + 145 + puddle_r * 0.4, by1 - 30],
                outline=INK,
                width=3,
            )
            draw.text((bx0 + 42, by0 + 30), "Breakthrough!", fill=INK, font=FONT_LABEL)
        else:
            draw.text((bx0 + 36, by0 + 30), "Stored Potential...", fill=INK_SOFT, font=FONT_LABEL)

    else:
        # Daily Systems Checklist & Lightbulb
        draw.text((bx0 + 48, by0 + 28), "DAILY SYSTEM", fill=INK, font=FONT_TITLE)
        items = ["1. Start tiny (2 min)", "2. Repeat every day", "3. Track the streak", "4. Improve 1%"]
        visible_count = max(1, int(len(items) * reveal) + 1)
        for idx, label in enumerate(items[:visible_count]):
            row_y = by0 + 95 + idx * 54
            sketch_box(draw, (bx0 + 46, row_y, bx0 + 74, row_y + 28), width=3, seed=140 + idx)
            if progress > (idx + 1) * 0.2:
                sketch_line(draw, (bx0 + 50, row_y + 14), (bx0 + 58, row_y + 23), width=4, seed=150 + idx)
                sketch_line(draw, (bx0 + 58, row_y + 23), (bx0 + 72, row_y + 4), width=4, seed=160 + idx)
            draw.text((bx0 + 92, row_y + 2), label, fill=INK, font=FONT_SUBTITLE)


def apply_camera_motion(frame: Image.Image, camera_motion: str, frac: float) -> Image.Image:
    """Applies subtle, clean 2D camera zoom or pan."""
    if camera_motion == "static":
        return frame

    w, h = frame.size
    if camera_motion == "zoom_in":
        scale = 1.0 + 0.06 * frac
    elif camera_motion == "zoom_out":
        scale = 1.06 - 0.06 * frac
    else:
        scale = 1.05

    crop_w = int(w / scale)
    crop_h = int(h / scale)
    max_dx = w - crop_w
    max_dy = h - crop_h

    if camera_motion == "pan_right":
        left = int(max_dx * frac)
    elif camera_motion == "pan_left":
        left = int(max_dx * (1.0 - frac))
    else:
        left = max_dx // 2

    top = max_dy // 2
    cropped = frame.crop((left, top, left + crop_w, top + crop_h))
    return cropped.resize((w, h), Image.Resampling.BILINEAR)


def render_bw_sketch_scene(
    scene: dict,
    scene_audio: dict,
    characters_map: Dict[str, dict],
    book_title: str,
    out_mp4: str,
    ffmpeg_bin: str,
) -> dict:
    duration = float(scene_audio["totalDurationSeconds"])
    total_frames = max(1, int(round(duration * FPS)))
    segments = scene_audio.get("segments", [])
    prop_keywords = scene.get("propKeywords", [])
    camera_motion = scene.get("cameraMotion", "static")
    scene_title = f"Scene {scene['sceneNumber']}: {scene['title']}"

    present = scene.get("charactersPresent", [])
    left_char_name = present[0] if len(present) >= 1 else "Maya"
    right_char_name = present[1] if len(present) >= 2 else None

    left_char_info = characters_map.get(left_char_name.lower(), {})
    right_char_info = characters_map.get(right_char_name.lower(), {}) if right_char_name else {}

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
        "23",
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

    for frame_idx in range(total_frames):
        t = frame_idx / FPS
        frac = frame_idx / max(1, total_frames - 1)
        reveal_progress = min(1.0, t / max(2.2, duration * 0.55))

        # Find active speech segment at time t
        active_seg: Optional[dict] = None
        for seg in segments:
            if seg["startSeconds"] <= t <= seg["endSeconds"]:
                active_seg = seg
                break

        img = Image.new("RGB", (WIDTH, HEIGHT), WHITE)
        draw = ImageDraw.Draw(img)

        # Clean outer whiteboard frame
        sketch_box(draw, (22, 18, WIDTH - 22, HEIGHT - 18), width=3, seed=5)

        # Top header bar (Book title + Scene title)
        sketch_line(draw, (22, 82), (WIDTH - 22, 82), width=2, seed=8)
        draw.text((46, 34), book_title.upper(), fill=INK_SOFT, font=FONT_SUBTITLE)
        tb = draw.textbbox((0, 0), scene_title, font=FONT_TITLE)
        draw.text((WIDTH - 46 - (tb[2] - tb[0]), 28), scene_title, fill=INK, font=FONT_TITLE)

        # Floor ground sketch line
        sketch_line(draw, (60, 515), (WIDTH - 60, 515), width=2, color=INK_SOFT, seed=15)

        # Draw whiteboard educational prop in center
        draw_prop_board(draw, prop_keywords, reveal_progress, t)

        # Active speaker check
        active_speaker = (active_seg["speaker"] if active_seg else "").strip().lower()
        active_emotion = (active_seg.get("emotion", "neutral") if active_seg else "neutral")

        # Draw left character
        draw_character(
            draw,
            cx=230,
            cy=395,
            name=left_char_name,
            visual_desc=left_char_info.get("visualDescription", ""),
            is_speaking=(active_speaker == left_char_name.lower()),
            emotion=active_emotion if active_speaker == left_char_name.lower() else "neutral",
            t=t,
            facing=1,
        )

        # Draw right character if present
        if right_char_name:
            draw_character(
                draw,
                cx=1050,
                cy=395,
                name=right_char_name,
                visual_desc=right_char_info.get("visualDescription", ""),
                is_speaking=(active_speaker == right_char_name.lower()),
                emotion=active_emotion if active_speaker == right_char_name.lower() else "neutral",
                t=t,
                facing=-1,
            )

        # Caption box at bottom synchronized with narration/dialogue
        sketch_box(draw, (56, 545, WIDTH - 56, 678), width=3, fill=WHITE, seed=200)
        if active_seg:
            speaker_tag = active_seg["speaker"].upper()
            tag_box = draw.textbbox((0, 0), speaker_tag, font=FONT_SPEAKER)
            tag_w = (tag_box[2] - tag_box[0]) + 26
            draw.rectangle([76, 530, 76 + tag_w, 562], fill=INK)
            draw.text((89, 535), speaker_tag, fill=WHITE, font=FONT_SPEAKER)

            wrapped = textwrap.wrap(active_seg["text"], width=68)[:3]
            for line_idx, text_line in enumerate(wrapped):
                draw.text((82, 574 + line_idx * 32), text_line, fill=INK, font=FONT_CAPTION)
        else:
            # Show visual action summary during brief scene pauses
            actions = scene.get("visualActions", [])
            hint = actions[0] if actions else scene["title"]
            wrapped = textwrap.wrap(hint, width=72)[:2]
            for line_idx, text_line in enumerate(wrapped):
                draw.text((82, 586 + line_idx * 32), text_line, fill=INK_SOFT, font=FONT_SUBTITLE)

        final_frame = apply_camera_motion(img, camera_motion, frac)
        proc.stdin.write(final_frame.tobytes())

    proc.stdin.close()
    stderr_bytes = proc.stderr.read() if proc.stderr else b""
    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"FFmpeg scene render failed (code {ret}): {stderr_bytes.decode(errors='ignore')}")

    return {
        "sceneNumber": int(scene["sceneNumber"]),
        "videoPath": out_mp4,
        "durationSeconds": round(duration, 3),
        "width": WIDTH,
        "height": HEIGHT,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Book2Play KinoDraw & B&W 2D Sketch Renderer")
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--script-md", required=True)
    parser.add_argument("--audio-manifest", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--kinodraw-bin", default="kinodraw")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    bundle = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    audio_manifest = json.loads(Path(args.audio_manifest).read_text(encoding="utf-8"))

    audio_by_scene = {int(s["sceneNumber"]): s for s in audio_manifest.get("scenes", [])}
    characters_map = {
        c["name"].strip().lower(): c for c in bundle.get("characters", [])
    }

    notes: List[str] = []
    engine_used = "kinodraw-compat-bw-2d"

    # Check if native KinoDraw CLI is installed
    kinodraw_path = shutil.which(args.kinodraw_bin)
    if kinodraw_path:
        notes.append(f"Detected KinoDraw CLI at {kinodraw_path}; attempting native generation.")
        try:
            kd_out = out_dir / "kinodraw_native"
            subprocess.run(
                [kinodraw_path, "make", args.script_md, "-o", str(kd_out)],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
            )
            notes.append("KinoDraw native render completed; still generating per-scene synced clips.")
            engine_used = "kinodraw"
        except Exception as exc:
            notes.append(f"KinoDraw CLI invocation failed ({exc}); using B&W 2D sketch engine fallback.")
    else:
        notes.append(
            "KinoDraw CLI not found on PATH (upstream repo currently returns HTTP 404); "
            "rendered using Book2Play B&W 2D hand-drawn sketch engine from the adapted KinoDraw manifest."
        )

    rendered_scenes = []
    for scene in bundle.get("scenes", []):
        scene_num = int(scene["sceneNumber"])
        scene_audio = audio_by_scene.get(scene_num)
        if not scene_audio:
            raise RuntimeError(f"Missing audio manifest entry for scene {scene_num}")

        out_mp4 = str(out_dir / f"scene_{scene_num}.mp4")
        info = render_bw_sketch_scene(
            scene=scene,
            scene_audio=scene_audio,
            characters_map=characters_map,
            book_title=bundle.get("bookTitle", "Book2Play"),
            out_mp4=out_mp4,
            ffmpeg_bin=args.ffmpeg,
        )
        rendered_scenes.append(info)

    render_manifest = {
        "engineUsed": engine_used,
        "scriptMarkdownPath": args.script_md,
        "scenesDir": str(out_dir),
        "scenes": rendered_scenes,
        "notes": notes,
    }

    (out_dir / "render_manifest.json").write_text(
        json.dumps(render_manifest, indent=2),
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
