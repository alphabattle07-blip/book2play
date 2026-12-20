#!/usr/bin/env python3
"""
Book2Play PDF Book & Chapter Extractor.

Extracts title, author, page count, and clean structured chapters from user-uploaded PDFs
using pypdf:
  1. Uses native PDF outline/bookmarks when available to split real chapters accurately.
  2. Falls back to heading-pattern detection (CHAPTER 1, Part I, Section 1, etc.).
  3. Falls back to clean ~900-word readable chapter segments so every text PDF works cleanly.
"""

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from pypdf import PdfReader


def clean_text(raw: str) -> str:
    text = raw.replace("\r\n", "\n").replace("\r", "\n")
    # Remove isolated page number lines
    lines = []
    for ln in text.split("\n"):
        stripped = ln.strip()
        if re.fullmatch(r"\d{1,4}", stripped):
            continue
        lines.append(ln)
    text = "\n".join(lines)
    # Rejoin hyphenated line breaks (e.g. "knowl-\nedge" -> "knowledge")
    text = re.sub(r"([A-Za-z])-\n([a-z])", r"\1\2", text)
    # Collapse excessive blank lines
    paragraphs = []
    for block in re.split(r"\n{2,}", text):
        cleaned = re.sub(r"\s+", " ", block.replace("\n", " ")).strip()
        if cleaned:
            paragraphs.append(cleaned)
    return "\n\n".join(paragraphs)


def flatten_outline(reader: PdfReader, outline, depth: int = 0) -> List[Tuple[str, int]]:
    entries: List[Tuple[str, int]] = []
    if not outline or depth > 1:
        return entries
    for item in outline:
        if isinstance(item, list):
            # Only descend if top level had few entries
            if len(entries) < 3:
                entries.extend(flatten_outline(reader, item, depth + 1))
        else:
            try:
                title = str(getattr(item, "title", "") or "").strip()
                page_idx = reader.get_destination_page_number(item)
                if title and isinstance(page_idx, int) and page_idx >= 0:
                    entries.append((title, page_idx))
            except Exception:
                continue
    return entries


def make_chapter_obj(number: int, title: str, body: str) -> Dict:
    words = [w for w in body.split() if w]
    wc = len(words)
    preview = body[:165].replace("\n", " ").strip()
    if len(body) > 165:
        preview += "..."
    return {
        "id": f"ch-{number}",
        "number": number,
        "title": title[:96].strip() or f"Chapter {number}",
        "wordCount": wc,
        "estimatedReadMinutes": max(1, round(wc / 220)),
        "estimatedPlayMinutes": 1,
        "preview": preview,
        "content": body,
    }


def extract_chapters_from_outline(reader: PdfReader, page_texts: List[str], max_chapters: int = 50) -> List[Dict]:
    try:
        raw_outline = reader.outline
    except Exception:
        return []
    entries = flatten_outline(reader, raw_outline)
    if len(entries) < 2:
        return []

    # Sort by page index and deduplicate identical pages
    entries.sort(key=lambda e: e[1])
    deduped: List[Tuple[str, int]] = []
    for title, p_idx in entries:
        if not deduped or p_idx > deduped[-1][1]:
            deduped.append((title, p_idx))

    if len(deduped) < 2:
        return []

    chapters: List[Dict] = []
    total_pages = len(page_texts)
    skip_titles = {"cover", "title page", "copyright", "contents", "table of contents", "index", "acknowledgments", "dedication"}

    for idx, (title, start_p) in enumerate(deduped):
        if len(chapters) >= max_chapters:
            break
        if title.lower().strip() in skip_titles:
            continue
        end_p = deduped[idx + 1][1] if idx + 1 < len(deduped) else total_pages
        end_p = max(start_p + 1, min(end_p, total_pages))
        raw_slice = "\n\n".join(page_texts[start_p:end_p])
        body = clean_text(raw_slice)
        if len(body.split()) < 65:
            continue
        chapters.append(make_chapter_obj(len(chapters) + 1, title, body))

    return chapters


def extract_chapters_from_text(full_raw: str, max_chapters: int = 50) -> List[Dict]:
    heading_re = re.compile(
        r"(?im)^(?:(?:CHAPTER|PART|BOOK|SECTION|LESSON|UNIT|MODULE)\s+(?:[IVXLCDM]+|\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE)(?:[.:—\-\s][^\n]{0,80})?)$"
    )
    matches = list(heading_re.finditer(full_raw))
    chapters: List[Dict] = []

    if len(matches) >= 2:
        for i, m in enumerate(matches):
            if len(chapters) >= max_chapters:
                break
            start = m.end()
            end = matches[i + 1].start() if i + 1 < len(matches) else len(full_raw)
            heading = re.sub(r"\s+", " ", m.group(0)).strip()
            body = clean_text(full_raw[start:end])
            if len(body.split()) < 65:
                continue
            chapters.append(make_chapter_obj(len(chapters) + 1, heading, body))

    if chapters:
        return chapters

    # Clean ~900-word chunking fallback so ANY PDF (including short essays or single-chapter docs) works!
    cleaned_all = clean_text(full_raw)
    paragraphs = [p for p in cleaned_all.split("\n\n") if p.strip()]
    buf: List[str] = []
    buf_words = 0

    for para in paragraphs:
        wc = len(para.split())
        buf.append(para)
        buf_words += wc
        if buf_words >= 900 and len(chapters) < max_chapters:
            chapters.append(make_chapter_obj(len(chapters) + 1, f"Chapter {len(chapters) + 1}", "\n\n".join(buf)))
            buf = []
            buf_words = 0

    if buf and (buf_words >= 30 or not chapters) and len(chapters) < max_chapters:
        title = "Full Document" if not chapters else f"Chapter {len(chapters) + 1}"
        chapters.append(make_chapter_obj(len(chapters) + 1, title, "\n\n".join(buf)))

    return chapters


def extract_pdf(pdf_path: Path) -> Dict:
    reader = PdfReader(str(pdf_path))
    if reader.is_encrypted:
        try:
            reader.decrypt("")
        except Exception as exc:
            raise RuntimeError("This PDF is password-protected and cannot be read.") from exc

    meta = reader.metadata or {}
    meta_title = str(getattr(meta, "title", "") or meta.get("/Title", "") or "").strip()
    meta_author = str(getattr(meta, "author", "") or meta.get("/Author", "") or "").strip()

    page_texts: List[str] = []
    for page in reader.pages:
        try:
            txt = page.extract_text() or ""
        except Exception:
            txt = ""
        page_texts.append(txt)

    full_raw = "\n\n".join(page_texts)
    total_words = len(full_raw.split())
    if total_words < 25:
        raise RuntimeError(
            "No readable text was found in this PDF. It may be a scanned image PDF — please upload a text-based PDF."
        )

    chapters = extract_chapters_from_outline(reader, page_texts)
    if not chapters:
        chapters = extract_chapters_from_text(full_raw)

    if not chapters:
        raise RuntimeError("Could not extract any readable chapters from this PDF.")

    synopsis_src = chapters[0]["content"][:260].replace("\n", " ").strip()
    if len(chapters[0]["content"]) > 260:
        synopsis_src += "..."

    return {
        "title": meta_title,
        "author": meta_author,
        "pageCount": len(reader.pages),
        "totalWords": total_words,
        "synopsis": synopsis_src,
        "chapters": chapters,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Book2Play PDF Book Extractor")
    parser.add_argument("--pdf", required=True, help="Path to PDF file")
    parser.add_argument("--out", required=True, help="Path to output JSON file")
    args = parser.parse_args()

    result = extract_pdf(Path(args.pdf))
    Path(args.out).write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    try:
        main()
    except Exception as err:
        print(str(err), file=sys.stderr)
        sys.exit(1)
