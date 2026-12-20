#!/usr/bin/env python3
"""
Book2Play NotebookLM-Inspired Editorial Whiteboard & Motion Graphics Renderer.

Renders crisp 9:16 vertical (720x1280, default mobile-first) or 16:9 (1280x720)
24fps educational story videos on warm speckled paper (#FAF8F3) with charcoal ink
(#1E242B) and selective editorial color accents (amber, cobalt blue, crimson, emerald).

Visual Beat Layouts:
  1. editorial_sketch  - Isometric/grid sketchpad + spot-colored hand-drawn hero art
  2. pillars_temple    - 4-stage animated temple diagram (Hero -> 2 Pillars -> Counterexample -> 3rd Amber Pillar + Blue Frame)
  3. split_compare     - Crimson Myth/Trap (X) vs Cobalt/Emerald New Standard (Check) with spot art
  4. step_flow         - 3-Step numbered vertical blueprint with animated checkmarks & arrows

Plus kinetic 2-4 word handwritten captions on a paper tape strip synced to speech audio!
"""

import argparse
import json
import math
import random
import subprocess
import textwrap
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from PIL import Image, ImageDraw, ImageFont

FPS = 24

# Warm NotebookLM Editorial Palette (White & Black + Selective Color Accents)
PAPER_BG = (250, 248, 243)       # #FAF8F3 warm cream paper
PAPER_RGBA = (250, 248, 243, 255)
INK = (30, 36, 43)               # #1E242B deep charcoal ink
INK_SOFT = (112, 118, 126)       # #70767E muted pencil grey
GRID_LINE = (232, 228, 219)      # #E8E4DB subtle drafting grid
TAPE_BG = (228, 226, 220, 238)   # #E4E2DC paper caption tape
WHITE = (255, 255, 255)

ACCENTS = {
    "amber":   ((230, 159, 76), (247, 222, 187)),   # warm orange/gold + soft wash
    "blue":    ((25, 130, 196), (212, 234, 249)),   # cobalt blue + soft wash
    "crimson": ((185, 28, 28),  (250, 220, 220)),   # counterexample crimson + wash
    "emerald": ((21, 128, 61),  (212, 242, 223)),   # mastery emerald + wash
}


def load_font(size: int, style: str = "sans") -> ImageFont.FreeTypeFont:
    if style == "hand":
        candidates = [
            "/System/Library/Fonts/Supplemental/ChalkboardSE.ttc",
            "/System/Library/Fonts/MarkerFelt.ttc",
            "/System/Library/Fonts/Helvetica.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
    elif style == "bold":
        candidates = [
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
            "/System/Library/Fonts/HelveticaNeue.ttc",
            "/System/Library/Fonts/Helvetica.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
    else:
        candidates = [
            "/System/Library/Fonts/HelveticaNeue.ttc",
            "/System/Library/Fonts/Helvetica.ttc",
            "/System/Library/Fonts/Supplemental/Arial.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]

    for p in candidates:
        if Path(p).exists():
            try:
                return ImageFont.truetype(p, size=size)
            except Exception:
                continue
    return ImageFont.load_default()


FONT_HERO = load_font(44, "bold")
FONT_H1 = load_font(36, "bold")
FONT_H2 = load_font(28, "bold")
FONT_PILLAR = load_font(34, "bold")
FONT_BODY = load_font(22, "sans")
FONT_LABEL = load_font(18, "bold")
FONT_MICRO = load_font(15, "bold")
FONT_CAPTION = load_font(34, "hand")
FONT_CREDIT = load_font(13, "sans")


def ease_out_cubic(u: float) -> float:
    u = max(0.0, min(1.0, u))
    return 1.0 - (1.0 - u) ** 3


def ease_out_back(u: float) -> float:
    u = max(0.0, min(1.0, u))
    c1 = 1.70158
    c3 = c1 + 1.0
    return 1.0 + c3 * ((u - 1.0) ** 3) + c1 * ((u - 1.0) ** 2)


def build_paper_background(width: int, height: int, seed: int = 42) -> Image.Image:
    """Generates a warm NotebookLM-style speckled archival paper canvas."""
    bg = Image.new("RGBA", (width, height), PAPER_RGBA)
    draw = ImageDraw.Draw(bg)
    rng = random.Random(seed)
    # Subtle warm organic paper speckles
    for _ in range(int(width * height * 0.00055)):
        x = rng.randint(0, width - 1)
        y = rng.randint(0, height - 1)
        r = rng.choice([1, 1, 1, 2])
        tone = rng.choice([
            (226, 220, 208, 170),
            (218, 210, 198, 150),
            (234, 224, 215, 160),
            (205, 198, 188, 130),
        ])
        draw.ellipse([x, y, x + r, y + r], fill=tone)
    return bg


def apply_alpha(img: Image.Image, opacity: float) -> Image.Image:
    if opacity >= 0.99:
        return img
    if opacity <= 0.01:
        return Image.new("RGBA", img.size, (0, 0, 0, 0))
    out = img.copy()
    alpha = out.getchannel("A")
    alpha = alpha.point(lambda a: int(a * max(0.0, min(1.0, opacity))))
    out.putalpha(alpha)
    return out


def apply_draw_on_reveal(img: Image.Image, progress: float) -> Image.Image:
    p = max(0.02, min(1.0, progress))
    if p >= 0.99:
        return img
    w, h = img.size
    reveal_w = max(1, int(w * p))
    cropped = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    cropped.paste(img.crop((0, 0, reveal_w, h)), (0, 0))
    return cropped


def load_rgba_safe(path_str: Optional[str], knockout_white: bool = False) -> Optional[Image.Image]:
    if not path_str or not Path(path_str).exists():
        return None
    img = Image.open(path_str).convert("RGBA")
    if knockout_white:
        # Smoothly knock out pure-white paper background on FLUX/Gemini raster sketches
        # so charcoal ink + amber/blue watercolor art floats seamlessly on our warm speckled paper!
        px = img.getdata()
        new_data = []
        for r, g, b, a in px:
            # Luminance near white -> transparent with smooth soft edge
            min_c = min(r, g, b)
            if min_c >= 246:
                new_data.append((r, g, b, 0))
            elif min_c >= 220:
                fade = int(((246 - min_c) / 26.0) * a)
                new_data.append((r, g, b, fade))
            else:
                new_data.append((r, g, b, a))
        img.putdata(new_data)
    return img


def paste_centered(
    canvas: Image.Image,
    sprite: Image.Image,
    cx: int,
    cy: int,
    max_w: int,
    max_h: int,
    scale: float = 1.0,
    opacity: float = 1.0,
    draw_on_p: Optional[float] = None,
) -> None:
    if opacity <= 0.02:
        return
    sw, sh = sprite.size
    ratio = min(max_w / max(1, sw), max_h / max(1, sh)) * max(0.1, scale)
    nw = max(12, int(sw * ratio))
    nh = max(12, int(sh * ratio))
    resized = sprite.resize((nw, nh), Image.Resampling.LANCZOS)
    if draw_on_p is not None and draw_on_p < 0.99:
        resized = apply_draw_on_reveal(resized, draw_on_p)
    if opacity < 0.99:
        resized = apply_alpha(resized, opacity)
    px = int(cx - nw / 2)
    py = int(cy - nh / 2)
    canvas.alpha_composite(resized, dest=(px, py))


def draw_centered_text(
    draw: ImageDraw.ImageDraw,
    text: str,
    cx: int,
    cy: int,
    font: ImageFont.FreeTypeFont,
    fill: Tuple[int, int, int],
) -> None:
    bb = draw.textbbox((0, 0), text, font=font)
    tw = bb[2] - bb[0]
    th = bb[3] - bb[1]
    draw.text((int(cx - tw / 2), int(cy - th / 2 - bb[1] / 2)), text, fill=fill, font=font)


def draw_vertical_text(
    canvas: Image.Image,
    text: str,
    cx: int,
    cy: int,
    font: ImageFont.FreeTypeFont,
    fill: Tuple[int, int, int, int],
) -> None:
    """Renders crisp 90-degree rotated vertical label (like Belief / Justification / Truth pillars!)."""
    tmp = Image.new("RGBA", (420, 90), (0, 0, 0, 0))
    td = ImageDraw.Draw(tmp)
    bb = td.textbbox((0, 0), text, font=font)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    td.text(((420 - tw) // 2, (90 - th) // 2 - bb[1] // 2), text, fill=fill, font=font)
    rotated = tmp.rotate(90, expand=True, resample=Image.Resampling.BICUBIC)
    px = int(cx - rotated.width / 2)
    py = int(cy - rotated.height / 2)
    canvas.alpha_composite(rotated, dest=(px, py))


def draw_check_badge(draw: ImageDraw.ImageDraw, cx: int, cy: int, radius: int, bg_color: Tuple[int, int, int], is_x: bool = False) -> None:
    draw.ellipse([cx - radius, cy - radius, cx + radius, cy + radius], fill=bg_color)
    if is_x:
        d = int(radius * 0.42)
        draw.line([(cx - d, cy - d), (cx + d, cy + d)], fill=WHITE, width=4)
        draw.line([(cx + d, cy - d), (cx - d, cy + d)], fill=WHITE, width=4)
    else:
        draw.line(
            [
                (cx - int(radius * 0.42), cy + int(radius * 0.04)),
                (cx - int(radius * 0.10), cy + int(radius * 0.36)),
                (cx + int(radius * 0.44), cy - int(radius * 0.32)),
            ],
            fill=WHITE,
            width=4,
            joint="curve",
        )


def draw_kinetic_caption(
    canvas: Image.Image,
    active_seg: Optional[dict],
    t: float,
    width: int,
    height: int,
) -> None:
    """NotebookLM-style 2-4 word handwritten phrase caption on warm paper tape."""
    if not active_seg:
        return
    words = active_seg["text"].strip().split()
    if not words:
        return

    # Chunk into snappy 3-word phrases
    chunks: List[str] = []
    i = 0
    while i < len(words):
        step = 3 if (len(words) - i) > 4 else min(3, len(words) - i)
        chunks.append(" ".join(words[i : i + step]))
        i += step

    seg_start = float(active_seg["startSeconds"])
    seg_end = max(seg_start + 0.3, float(active_seg["endSeconds"]))
    rel = max(0.0, min(0.999, (t - seg_start) / (seg_end - seg_start)))
    phrase = chunks[int(rel * len(chunks))]

    overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    bb = od.textbbox((0, 0), phrase, font=FONT_CAPTION)
    tw = bb[2] - bb[0]
    th = bb[3] - bb[1]
    pad_x = 26
    pad_y = 14
    tape_w = min(width - 64, tw + pad_x * 2)
    tape_h = th + pad_y * 2
    cx = width // 2
    cy = int(height * 0.875)
    x0 = int(cx - tape_w / 2)
    y0 = int(cy - tape_h / 2)

    od.rectangle([x0, y0, x0 + tape_w, y0 + tape_h], fill=TAPE_BG)
    od.text((int(cx - tw / 2), int(cy - th / 2 - bb[1] / 2)), phrase, fill=(*INK, 255), font=FONT_CAPTION)
    canvas.alpha_composite(overlay)


def draw_top_book_tag(draw: ImageDraw.ImageDraw, book_title: str, scene_label: str, width: int, accent_main: Tuple[int, int, int]) -> None:
    tag = book_title.upper()[:34]
    bb = draw.textbbox((0, 0), tag, font=FONT_MICRO)
    tw = bb[2] - bb[0]
    cx = width // 2
    draw.text((int(cx - tw / 2), 48), tag, fill=INK_SOFT, font=FONT_MICRO)
    draw.line([(cx - 28, 74), (cx + 28, 74)], fill=accent_main, width=3)


def draw_story_frame_beat(
    canvas: Image.Image,
    draw: ImageDraw.ImageDraw,
    beat: dict,
    obj_sprites: List[Image.Image],
    t: float,
    frac: float,
    width: int,
    height: int,
) -> None:
    """
    Full-frame story-accurate 2D hand-drawn whiteboard scene (powered by Gemini's exact
    scene.image_prompt -> Cloudflare FLUX). Keeps the viewer's focus 100% on the story action!
    """
    cx = width // 2
    accent_main = ACCENTS.get(beat.get("accentColor", "amber"), ACCENTS["amber"])[0]

    # Clean dark charcoal scene header pill at top
    hero_term = (beat.get("heroTerm") or "Story Scene").strip()
    card_u = ease_out_back(min(1.0, t / 0.65))
    lines = textwrap.wrap(hero_term, width=24)[:2]
    box_w = int(min(width - 88, max(300, max(len(l) for l in lines) * 21 + 56)) * (0.88 + 0.12 * card_u))
    box_h = 68 if len(lines) == 1 else 104
    x0 = cx - box_w // 2
    y0 = int(height * 0.082)
    draw.rounded_rectangle([x0, y0, x0 + box_w, y0 + box_h], radius=14, fill=INK)
    for li, ln in enumerate(lines):
        ly = y0 + (box_h // 2 if len(lines) == 1 else 32 + li * 38)
        draw_centered_text(draw, ln, cx, ly, FONT_H2, WHITE)

    # Clean warm whiteboard panel framing the story illustration
    pad_x = int(width * 0.055)
    pad_top = int(height * 0.185)
    pad_bot = int(height * 0.775)
    draw.rounded_rectangle(
        [pad_x, pad_top, width - pad_x, pad_bot],
        radius=22,
        fill=(255, 254, 251, 250),
        outline=(215, 210, 200),
        width=2,
    )

    # Subtle accent corner marks (hand-drawn sketchbook feel)
    draw.line([(pad_x + 22, pad_top + 14), (pad_x + 56, pad_top + 14)], fill=accent_main, width=3)

    if len(obj_sprites) >= 1:
        hero_scale = 1.0 + 0.06 * frac
        paste_centered(
            canvas,
            obj_sprites[0],
            cx,
            (pad_top + pad_bot) // 2,
            width - pad_x * 2 - 28,
            (pad_bot - pad_top) - 28,
            scale=hero_scale,
            opacity=ease_out_cubic(t / 0.6),
            draw_on_p=min(1.0, t / 1.35),
        )


def draw_editorial_sketch_beat(
    canvas: Image.Image,
    draw: ImageDraw.ImageDraw,
    beat: dict,
    obj_sprites: List[Image.Image],
    char_sprite: Optional[Image.Image],
    t: float,
    frac: float,
    width: int,
    height: int,
) -> None:
    accent_main, accent_wash = ACCENTS.get(beat.get("accentColor", "amber"), ACCENTS["amber"])
    cx = width // 2

    # 1. Architectural drafting grid card (subtle notebook pad aesthetic like Frame 1!)
    pad_x = int(width * 0.08)
    pad_top = int(height * 0.19)
    pad_bot = int(height * 0.72)
    draw.rounded_rectangle([pad_x, pad_top, width - pad_x, pad_bot], radius=22, fill=(255, 254, 250, 245), outline=(210, 204, 194), width=2)

    # Subtle graph paper lines inside the sketchpad
    step = 32
    for gx in range(pad_x + step, width - pad_x, step):
        draw.line([(gx, pad_top + 8), (gx, pad_bot - 8)], fill=GRID_LINE, width=1)
    for gy in range(pad_top + step, pad_bot, step):
        draw.line([(pad_x + 8, gy), (width - pad_x - 8, gy)], fill=GRID_LINE, width=1)

    # Soft watercolor splash ellipse behind hero art
    splash_u = ease_out_cubic(t / 1.1)
    sr = int(170 * splash_u)
    if sr > 10:
        splash_layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        sd = ImageDraw.Draw(splash_layer)
        sd.ellipse([cx - sr, int(height * 0.44) - int(sr * 0.75), cx + sr, int(height * 0.44) + int(sr * 0.75)], fill=(*accent_wash, 145))
        canvas.alpha_composite(splash_layer)

    # 2. Primary hero illustration (full-bleed bespoke FLUX editorial sketch or spot-colored vector!)
    has_bespoke = bool(beat.get("hasBespokeHero"))
    if len(obj_sprites) >= 1:
        hero_scale = 1.0 + 0.065 * frac
        if has_bespoke:
            # Let the bespoke FLUX ink-and-watercolor illustration command the entire sketchpad cleanly!
            paste_centered(
                canvas,
                obj_sprites[0],
                cx,
                int(height * 0.455),
                int(width * 0.78),
                int(height * 0.48),
                scale=hero_scale,
                opacity=ease_out_cubic(t / 0.75),
                draw_on_p=min(1.0, t / 1.5),
            )
        else:
            paste_centered(
                canvas,
                obj_sprites[0],
                cx - (35 if len(obj_sprites) > 1 else 0),
                int(height * 0.44),
                int(width * 0.56),
                int(height * 0.34),
                scale=hero_scale,
                opacity=ease_out_cubic(t / 0.8),
                draw_on_p=min(1.0, t / 1.8),
            )

    # 3. Secondary supporting illustration (only when not using a full-bleed bespoke FLUX sketch)
    if len(obj_sprites) >= 2 and not has_bespoke:
        u2 = ease_out_cubic((t - 1.1) / 0.9)
        bob = int(math.sin(t * 2.2) * 7)
        paste_centered(
            canvas,
            obj_sprites[1],
            int(width * 0.72),
            int(height * 0.33) + bob,
            int(width * 0.30),
            int(height * 0.18),
            scale=0.92 + 0.08 * u2,
            opacity=u2,
        )

    # 4. Expressive character spot sketch tucked cleanly at bottom-left (skipped if full-bleed bespoke FLUX art already depicts the scene!)
    if char_sprite is not None and not has_bespoke:
        uc = ease_out_cubic((t - 0.5) / 0.8)
        paste_centered(
            canvas,
            char_sprite,
            int(width * 0.22),
            int(height * 0.61),
            int(width * 0.26),
            int(height * 0.21),
            scale=1.0,
            opacity=uc,
        )

    # 5. Bold NotebookLM Charcoal Concept Title Card above sketchpad
    hero_term = beat.get("heroTerm") or "Core Insight"
    card_u = ease_out_back(min(1.0, t / 0.75))
    lines = textwrap.wrap(hero_term, width=22)[:2]
    box_w = int(min(width - 96, max(320, max(len(l) for l in lines) * 23 + 64)) * (0.85 + 0.15 * card_u))
    box_h = 74 if len(lines) == 1 else 112
    x0 = cx - box_w // 2
    y0 = int(height * 0.085)
    draw.rounded_rectangle([x0, y0, x0 + box_w, y0 + box_h], radius=14, fill=INK)
    for li, ln in enumerate(lines):
        ly = y0 + (box_h // 2 if len(lines) == 1 else 36 + li * 40)
        draw_centered_text(draw, ln, cx, ly, FONT_H2 if len(lines) > 1 else FONT_H1, WHITE)


def draw_pillars_temple_beat(
    canvas: Image.Image,
    draw: ImageDraw.ImageDraw,
    beat: dict,
    char_sprite: Optional[Image.Image],
    t: float,
    frac: float,
    width: int,
    height: int,
) -> None:
    """
    Modeled directly on Frames 2-6 of the NotebookLM reference video:
      Stage 1 (0.00-0.18): Bold charcoal hero card ('Knowledge')
      Stage 2 (0.18-0.46): 2-Pillar Temple (Belief | Truth) + thinking character underneath
      Stage 3 (0.46-0.70): Crimson 'Counterexample' header + cobalt checkmarks + crimson X
      Stage 4 (0.70-1.00): 3rd Amber Pillar ('Justification') forges into center + blue highlight frame
    """
    cx = width // 2
    hero_term = (beat.get("heroTerm") or "Mastery")[:18]
    pillars = beat.get("pillars") or ["Clarity", "Practice", "Proof"]
    p1, p2, p3 = pillars[0][:14], pillars[1][:14], pillars[2][:14]
    badge_label = beat.get("badgeLabel") or "Counterexample"

    blue_main = ACCENTS["blue"][0]
    amber_main, amber_wash = ACCENTS["amber"]
    crimson_main = ACCENTS["crimson"][0]

    # STAGE 1: Bold centered dark concept card (like Frame 2 "Knowledge")
    if frac < 0.18:
        u = ease_out_back(frac / 0.12)
        bw = int(420 * (0.75 + 0.25 * u))
        bh = int(175 * (0.75 + 0.25 * u))
        cy = int(height * 0.45)
        draw.rounded_rectangle([cx - bw // 2, cy - bh // 2, cx + bw // 2, cy + bh // 2], radius=16, fill=INK)
        draw_centered_text(draw, hero_term, cx, cy, FONT_HERO, WHITE)
        return

    # STAGE 2-4: Architectural Temple Diagram
    temple_y = int(height * 0.30)
    roof_h = 84
    roof_w = int(width * 0.72)
    pillar_h = 265
    pillar_w = 114
    base_y = temple_y + roof_h + 18 + pillar_h + 12

    # Smooth entrance of temple
    t_u = ease_out_cubic((frac - 0.18) / 0.10)
    slide_off = int((1.0 - t_u) * 40)

    # Pediment triangle (roof)
    roof_pts = [
        (cx, temple_y + slide_off),
        (cx - roof_w // 2, temple_y + roof_h + slide_off),
        (cx + roof_w // 2, temple_y + roof_h + slide_off),
    ]
    draw.polygon(roof_pts, fill=INK)
    draw_centered_text(draw, hero_term, cx, temple_y + roof_h - 24 + slide_off, FONT_H2, WHITE)

    # Left & Right Pillars (always present in Stages 2-4)
    p_top = temple_y + roof_h + 18 + slide_off
    left_x = cx - int(roof_w * 0.36)
    right_x = cx + int(roof_w * 0.36)

    for px, label in [(left_x, p1), (right_x, p2)]:
        draw.rounded_rectangle([px - pillar_w // 2, p_top, px + pillar_w // 2, p_top + pillar_h], radius=10, fill=INK)
        draw_vertical_text(canvas, label, px, p_top + pillar_h // 2, FONT_PILLAR, (*WHITE, 255))

    # Foundation base slab
    draw.rectangle([cx - roof_w // 2, base_y + slide_off, cx + roof_w // 2, base_y + 30 + slide_off], fill=INK)

    # STAGE 3 (0.46 - 0.70): Crimson "Counterexample" + Blue Checkmarks + Red X (Frame 4!)
    if 0.46 <= frac < 0.72:
        cu = ease_out_back(min(1.0, (frac - 0.46) / 0.08))
        draw_centered_text(draw, badge_label, cx, temple_y - 54, FONT_H1, crimson_main)
        rad = max(8, int(23 * cu))
        draw_check_badge(draw, left_x, p_top - 4, rad, blue_main, is_x=False)
        draw_check_badge(draw, right_x, p_top - 4, rad, blue_main, is_x=False)
        draw_check_badge(draw, cx + int(roof_w * 0.32), temple_y + 42, rad, crimson_main, is_x=True)

    # STAGE 4 (0.70 - 1.00): 3rd Pillar forges in Warm Amber -> transitions to Cobalt-Framed Completed Temple!
    if frac >= 0.70:
        p3_u = ease_out_cubic((frac - 0.70) / 0.14)
        p3_slide = int((1.0 - p3_u) * 55)
        # Glows warm amber as it forges (Frame 5), then locks into charcoal (Frame 6)!
        p3_fill = amber_main if frac < 0.85 else INK
        draw.rounded_rectangle(
            [cx - pillar_w // 2, p_top + p3_slide, cx + pillar_w // 2, p_top + pillar_h + p3_slide],
            radius=10,
            fill=p3_fill,
        )
        draw_vertical_text(canvas, p3, cx, p_top + pillar_h // 2 + p3_slide, FONT_PILLAR, (*WHITE, 255))

        # Cobalt blue rounded highlight box around the completed 3-pillar standard (Frame 6!)
        if frac >= 0.85:
            fu = ease_out_cubic((frac - 0.85) / 0.08)
            frame_overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
            fd = ImageDraw.Draw(frame_overlay)
            pad = 24
            fd.rounded_rectangle(
                [cx - roof_w // 2 - pad, temple_y - 18, cx + roof_w // 2 + pad, base_y + 46],
                radius=28,
                outline=(*blue_main, int(245 * fu)),
                width=4,
            )
            canvas.alpha_composite(frame_overlay)

    # Expressive character illustration pondering below the temple (like Frame 3 & 4!)
    if char_sprite is not None and frac < 0.84:
        fade_out = 1.0 if frac < 0.72 else max(0.0, 1.0 - (frac - 0.72) / 0.12)
        paste_centered(
            canvas,
            char_sprite,
            cx,
            base_y + 128,
            int(width * 0.34),
            190,
            scale=1.0,
            opacity=t_u * fade_out,
        )


def draw_split_compare_beat(
    canvas: Image.Image,
    draw: ImageDraw.ImageDraw,
    beat: dict,
    obj_sprites: List[Image.Image],
    t: float,
    frac: float,
    width: int,
    height: int,
) -> None:
    cx = width // 2
    crimson_main, crimson_wash = ACCENTS["crimson"]
    blue_main, blue_wash = ACCENTS["blue"]

    hero = beat.get("heroTerm") or "The Core Shift"
    left_c = beat.get("leftCompare") or {"label": "COMMON TRAP", "text": "Acting on impulse without reflection."}
    right_c = beat.get("rightCompare") or {"label": "NEW STANDARD", "text": "Applying deliberate principles every day."}

    # Header
    draw_centered_text(draw, hero[:28], cx, int(height * 0.115), FONT_H1, INK)

    card_x = int(width * 0.08)
    card_w = width - card_x * 2
    card_h = 250

    # TOP CARD: Crimson Trap (X)
    u1 = ease_out_cubic(t / 0.7)
    y1 = int(height * 0.19) + int((1.0 - u1) * 30)
    draw.rounded_rectangle([card_x, y1, card_x + card_w, y1 + card_h], radius=20, fill=WHITE, outline=crimson_main, width=3)
    draw.rounded_rectangle([card_x + 22, y1 + 20, card_x + 210, y1 + 54], radius=10, fill=crimson_wash)
    draw.text((card_x + 36, y1 + 27), left_c["label"], fill=crimson_main, font=FONT_LABEL)
    draw_check_badge(draw, card_x + card_w - 38, y1 + 38, 22, crimson_main, is_x=True)

    lines1 = textwrap.wrap(left_c["text"], width=28)[:3]
    for li, ln in enumerate(lines1):
        draw.text((card_x + 26, y1 + 78 + li * 34), ln, fill=INK, font=FONT_BODY)

    if len(obj_sprites) >= 1:
        paste_centered(canvas, obj_sprites[0], card_x + card_w - 92, y1 + 158, 130, 125, opacity=u1)

    # Animated Down Arrow connecting Trap -> Shift
    if frac >= 0.25:
        au = ease_out_cubic((frac - 0.25) / 0.10)
        ay0 = y1 + card_h + 18
        ay1 = ay0 + int(62 * au)
        draw.line([(cx, ay0), (cx, ay1)], fill=INK, width=5)
        draw.polygon([(cx, ay1 + 14), (cx - 14, ay1 - 4), (cx + 14, ay1 - 4)], fill=INK)

    # BOTTOM CARD: Cobalt Blue New Standard (Check)
    if frac >= 0.30:
        u2 = ease_out_cubic((frac - 0.30) / 0.12)
        y2 = y1 + card_h + 108 + int((1.0 - u2) * 35)
        draw.rounded_rectangle([card_x, y2, card_x + card_w, y2 + card_h], radius=20, fill=WHITE, outline=blue_main, width=4)
        draw.rounded_rectangle([card_x + 22, y2 + 20, card_x + 224, y2 + 54], radius=10, fill=blue_wash)
        draw.text((card_x + 36, y2 + 27), right_c["label"], fill=blue_main, font=FONT_LABEL)
        draw_check_badge(draw, card_x + card_w - 38, y2 + 38, 22, blue_main, is_x=False)

        lines2 = textwrap.wrap(right_c["text"], width=28)[:3]
        for li, ln in enumerate(lines2):
            draw.text((card_x + 26, y2 + 78 + li * 34), ln, fill=INK, font=FONT_BODY)

        if len(obj_sprites) >= 2:
            paste_centered(canvas, obj_sprites[1], card_x + card_w - 92, y2 + 158, 130, 125, opacity=u2)


def draw_step_flow_beat(
    canvas: Image.Image,
    draw: ImageDraw.ImageDraw,
    beat: dict,
    obj_sprites: List[Image.Image],
    t: float,
    frac: float,
    width: int,
    height: int,
) -> None:
    cx = width // 2
    hero = beat.get("heroTerm") or "Action Blueprint"
    steps = beat.get("steps") or [
        {"num": "01", "title": "Recognize", "detail": "Spot the core trigger before reacting."},
        {"num": "02", "title": "Reframe", "detail": "Apply the chapter principle deliberately."},
        {"num": "03", "title": "Repeat", "detail": "Practice daily until it becomes automatic."},
    ]

    draw_centered_text(draw, hero[:28], cx, int(height * 0.115), FONT_H1, INK)

    step_colors = [ACCENTS["amber"][0], ACCENTS["blue"][0], ACCENTS["emerald"][0]]
    card_x = int(width * 0.08)
    card_w = width - card_x * 2
    card_h = 152
    start_y = int(height * 0.18)

    for idx, st in enumerate(steps[:3]):
        trigger = idx * 0.22
        if frac < trigger:
            continue
        u = ease_out_cubic((frac - trigger) / 0.14)
        cy = start_y + idx * (card_h + 34) + int((1.0 - u) * 28)
        col = step_colors[idx % len(step_colors)]

        draw.rounded_rectangle([card_x, cy, card_x + card_w, cy + card_h], radius=18, fill=WHITE, outline=INK, width=3)
        # Numbered colored circle badge
        bx = card_x + 48
        by = cy + card_h // 2
        draw.ellipse([bx - 28, by - 28, bx + 28, by + 28], fill=col)
        draw_centered_text(draw, st["num"], bx, by, FONT_H2, WHITE)

        # Title + concise detail
        draw.text((card_x + 94, cy + 22), st["title"][:26], fill=INK, font=FONT_H2)
        dlines = textwrap.wrap(st["detail"], width=34)[:2]
        for li, ln in enumerate(dlines):
            draw.text((card_x + 94, cy + 66 + li * 30), ln, fill=INK_SOFT, font=FONT_BODY)

        # Animated checkmark stamps on right once step settles
        if frac >= trigger + 0.15:
            cu = ease_out_back(min(1.0, (frac - trigger - 0.15) / 0.08))
            draw_check_badge(draw, card_x + card_w - 36, cy + 36, max(8, int(19 * cu)), col, is_x=False)

        # Connecting arrow to next step
        if idx < 2 and frac >= (idx + 1) * 0.22:
            draw.line([(bx, cy + card_h + 2), (bx, cy + card_h + 24)], fill=INK, width=3)
            draw.polygon([(bx, cy + card_h + 30), (bx - 7, cy + card_h + 20), (bx + 7, cy + card_h + 20)], fill=INK)

    # Closing editorial illustration tucked cleanly below step 3
    if len(obj_sprites) >= 1 and frac >= 0.45:
        ou = ease_out_cubic((frac - 0.45) / 0.15)
        paste_centered(canvas, obj_sprites[0], cx, int(height * 0.76), 190, 145, opacity=ou)


def apply_subtle_camera(frame: Image.Image, direction: str, frac: float) -> Image.Image:
    if direction == "static":
        return frame
    w, h = frame.size
    scale = 1.0 + 0.032 * frac if direction == "zoom_in" else (1.032 - 0.032 * frac if direction == "zoom_out" else 1.028)
    cw, ch = int(w / scale), int(h / scale)
    dx, dy = w - cw, h - ch
    if direction == "pan_right":
        left = int(dx * frac)
    elif direction == "pan_left":
        left = int(dx * (1.0 - frac))
    else:
        left = dx // 2
    top = dy // 2
    return frame.crop((left, top, left + cw, top + ch)).resize((w, h), Image.Resampling.BILINEAR)


def render_scene(
    scene: dict,
    scene_audio: dict,
    book_title: str,
    credits_line: str,
    out_mp4: str,
    ffmpeg_bin: str,
    paper_bg: Image.Image,
    width: int,
    height: int,
) -> dict:
    duration = float(scene_audio["totalDurationSeconds"])
    total_frames = max(1, int(round(duration * FPS)))
    segments = scene_audio.get("segments", [])
    camera_dir = scene.get("cameraDirection", "static")
    scene_transition = scene.get("sceneTransition", "fade")
    visual_beat = scene.get("visualBeat") or {"layout": "editorial_sketch", "accentColor": "amber", "heroTerm": scene.get("title", "Insight")}
    layout = visual_beat.get("layout", "editorial_sketch")
    accent_main = ACCENTS.get(visual_beat.get("accentColor", "amber"), ACCENTS["amber"])[0]

    # Split loaded sprites into editorial objects & modular character frames
    obj_sprites: List[Image.Image] = []
    char_frames: Optional[Dict[str, Image.Image]] = None
    char_display_name = ""

    for layer in scene.get("layers", []):
        is_ai_raster = layer.get("source") == "ai_generated" and layer.get("format") == "png"
        base_img = load_rgba_safe(layer.get("pngPath"), knockout_white=is_ai_raster)
        if base_img is None:
            continue
        if is_ai_raster and layer.get("role") == "environment":
            visual_beat["hasBespokeHero"] = True
        if layer.get("role") == "character" and char_frames is None:
            char_display_name = (layer.get("characterDisplayName") or layer.get("assetName") or "").strip().lower()
            char_frames = {
                "idle": base_img,
                "talk": load_rgba_safe(layer.get("talkPngPath")) or base_img,
                "blink": load_rgba_safe(layer.get("blinkPngPath")) or base_img,
                "step": load_rgba_safe(layer.get("altStepPngPath")) or base_img,
            }
        elif layer.get("role") != "character":
            obj_sprites.append(base_img)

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
        f"{width}x{height}",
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

        active_seg: Optional[dict] = None
        for seg in segments:
            if seg["startSeconds"] <= t <= seg["endSeconds"]:
                active_seg = seg
                break
        active_speaker = (active_seg["speaker"] if active_seg else "").strip().lower()

        # Select live multi-frame character sprite (lip-sync + blink)
        char_sprite: Optional[Image.Image] = None
        if char_frames is not None:
            is_speaking = bool(active_speaker and char_display_name == active_speaker)
            is_blinking = (int(t * 2.1) % 7 == 0) and ((t * 2.1) % 1.0 < 0.14)
            if is_speaking and (int(t * 8.0) % 2 == 0):
                char_sprite = char_frames["talk"]
            elif is_blinking:
                char_sprite = char_frames["blink"]
            else:
                char_sprite = char_frames["idle"]

        canvas = paper_bg.copy()
        draw = ImageDraw.Draw(canvas)

        draw_top_book_tag(draw, book_title, scene.get("title", ""), width, accent_main)

        if layout == "story_frame":
            draw_story_frame_beat(canvas, draw, visual_beat, obj_sprites, t, frac, width, height)
        elif layout == "pillars_temple":
            draw_pillars_temple_beat(canvas, draw, visual_beat, char_sprite, t, frac, width, height)
        elif layout == "split_compare":
            draw_split_compare_beat(canvas, draw, visual_beat, obj_sprites, t, frac, width, height)
        elif layout == "step_flow":
            draw_step_flow_beat(canvas, draw, visual_beat, obj_sprites, t, frac, width, height)
        else:
            draw_editorial_sketch_beat(canvas, draw, visual_beat, obj_sprites, char_sprite, t, frac, width, height)

        # Kinetic 2-4 word handwritten caption tape at bottom
        draw_kinetic_caption(canvas, active_seg, t, width, height)

        # Subtle attribution watermark tucked at bottom-right (CC BY 4.0 compliance)
        if credits_line:
            credit_short = credits_line[:74]
            cb = draw.textbbox((0, 0), credit_short, font=FONT_CREDIT)
            cw = cb[2] - cb[0]
            draw.text((width - cw - 24, height - 30), credit_short, fill=(165, 160, 152), font=FONT_CREDIT)

        rgb_frame = apply_subtle_camera(canvas.convert("RGB"), camera_dir, frac)

        # Smooth scene entry transition (warm paper fade)
        if t < 0.38:
            u = ease_out_cubic(t / 0.38)
            paper_rgb = Image.new("RGB", (width, height), PAPER_BG)
            rgb_frame = Image.blend(paper_rgb, rgb_frame, u)

        proc.stdin.write(rgb_frame.tobytes())

    proc.stdin.close()
    stderr_bytes = proc.stderr.read() if proc.stderr else b""
    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"FFmpeg whiteboard scene {scene['sceneNumber']} failed: {stderr_bytes.decode('utf-8', 'ignore')}")

    return {
        "sceneNumber": scene["sceneNumber"],
        "videoPath": out_mp4,
        "durationSeconds": round(duration, 2),
        "width": width,
        "height": height,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Book2Play NotebookLM-Style Editorial Whiteboard Renderer")
    parser.add_argument("--plan", required=True)
    parser.add_argument("--audio-manifest", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()

    plan = json.loads(Path(args.plan).read_text(encoding="utf-8"))
    audio_manifest = json.loads(Path(args.audio_manifest).read_text(encoding="utf-8"))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    aspect = plan.get("aspectRatio", "9:16")
    width, height = (720, 1280) if aspect == "9:16" else (1280, 720)
    paper_bg = build_paper_background(width, height, seed=2026)

    audio_by_scene = {int(s["sceneNumber"]): s for s in audio_manifest.get("scenes", [])}
    rendered_scenes = []

    for scene in plan.get("scenes", []):
        s_num = int(scene["sceneNumber"])
        s_audio = audio_by_scene.get(s_num)
        if not s_audio:
            raise RuntimeError(f"Missing audio manifest entry for scene {s_num}")

        out_mp4 = str(out_dir / f"scene_{s_num}.mp4")
        info = render_scene(
            scene=scene,
            scene_audio=s_audio,
            book_title=plan.get("bookTitle", "Book2Play"),
            credits_line=plan.get("creditsLine", ""),
            out_mp4=out_mp4,
            ffmpeg_bin=args.ffmpeg,
            paper_bg=paper_bg,
            width=width,
            height=height,
        )
        rendered_scenes.append(info)

    result = {
        "engineUsed": "book2play-multisource-whiteboard-2d",
        "scenesDir": str(out_dir),
        "scenes": rendered_scenes,
        "notes": [
            f"Rendered {len(rendered_scenes)} NotebookLM-style editorial whiteboard scenes ({width}x{height} @ {FPS}fps) on textured paper.",
        ],
    }
    (out_dir / "render_manifest.json").write_text(json.dumps(result, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
