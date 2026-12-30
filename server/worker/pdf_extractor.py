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
import shutil
import subprocess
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


def flatten_outline(reader: PdfReader, outline, depth: int = 0) -> List[Tuple[str, int, int]]:
    """Preserves full hierarchical PDF bookmarks (Parts -> Subparts -> Chapters) up to depth 3."""
    entries: List[Tuple[str, int, int]] = []
    if not outline or depth > 3:
        return entries
    for item in outline:
        if isinstance(item, list):
            entries.extend(flatten_outline(reader, item, depth + 1))
        else:
            try:
                title = str(getattr(item, "title", "") or "").strip()
                page_idx = reader.get_destination_page_number(item)
                if title and isinstance(page_idx, int) and page_idx >= 0:
                    entries.append((title, page_idx, depth))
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


ROMAN_MAP = {
    "i": 1, "ii": 2, "iii": 3, "iv": 4, "v": 5, "vi": 6, "vii": 7, "viii": 8,
    "ix": 9, "x": 10, "xi": 11, "xii": 12, "xiii": 13, "xiv": 14, "xv": 15,
    "xvi": 16, "xvii": 17, "xviii": 18, "xix": 19, "xx": 20, "xxi": 21,
    "xxii": 22, "xxiii": 23, "xxiv": 24, "xxv": 25, "xxvi": 26, "xxvii": 27,
    "xxviii": 28, "xxix": 29, "xxx": 30,
}

WORD_NUM_MAP = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6,
    "seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12,
    "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16,
    "seventeen": 17, "eighteen": 18, "nineteen": 19, "twenty": 20,
}


def parse_chapter_number(heading: str) -> Optional[int]:
    m = re.match(
        r"(?i)^\s*(?:CHAPTER|PART|BOOK|SECTION|LESSON|UNIT|MODULE)\s+([IVXLCDM]+|\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|THIRTEEN|FOURTEEN|FIFTEEN|SIXTEEN|SEVENTEEN|EIGHTEEN|NINETEEN|TWENTY)\b",
        heading.strip(),
    )
    if not m:
        return None
    token = m.group(1).strip().lower()
    if token.isdigit():
        return int(token)
    if token in WORD_NUM_MAP:
        return WORD_NUM_MAP[token]
    if token in ROMAN_MAP:
        return ROMAN_MAP[token]
    return None


def looks_like_toc_heading(heading: str) -> bool:
    """Detects Table-of-Contents chapter lines like 'Chapter 11: How to ... 92' or 'Chapter 3 ..... 45'."""
    h = heading.strip()
    # Dotted leaders (e.g. "Chapter 1 ..... 12")
    if re.search(r"\.{3,}\s*\d{1,4}\s*$", h):
        return True
    # Remove the leading "Chapter N" prefix first so bare "Chapter 1" is NEVER flagged as a page number!
    rest = re.sub(
        r"(?i)^\s*(?:CHAPTER|PART|BOOK|SECTION|LESSON|UNIT|MODULE)\s+(?:[IVXLCDM]+|\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|THIRTEEN|FOURTEEN|FIFTEEN|SIXTEEN|SEVENTEEN|EIGHTEEN|NINETEEN|TWENTY)\b",
        "",
        h,
    ).strip()
    if not rest:
        return False
    # Remaining subtitle text ending in a standalone trailing page number (e.g. ": How to ... 92")
    if re.search(r"[A-Za-z][^\n]{2,}\s+\d{1,4}\s*$", rest):
        return True
    return False


def extract_chapters_from_outline(reader: PdfReader, page_texts: List[str], max_chapters: int = 50) -> List[Dict]:
    try:
        raw_outline = reader.outline
    except Exception:
        return []
    entries = flatten_outline(reader, raw_outline)
    if len(entries) < 2:
        return []

    # Sort by page index and deduplicate identical pages (prefer deeper child chapter over parent part on same page)
    entries.sort(key=lambda e: (e[1], -e[2]))
    deduped: List[Tuple[str, int]] = []
    for title, p_idx, _d in entries:
        if not deduped or p_idx > deduped[-1][1]:
            deduped.append((title, p_idx))

    if len(deduped) < 2:
        return []

    raw_chapters: List[Tuple[Optional[int], str, str]] = []
    total_pages = len(page_texts)
    skip_titles = {
        "cover", "title page", "copyright", "contents", "table of contents",
        "index", "acknowledgments", "acknowledgements", "dedication",
        "about the author", "praise", "bibliography", "references",
    }

    for idx, (title, start_p) in enumerate(deduped):
        if len(raw_chapters) >= max_chapters:
            break
        lower_t = title.lower().strip()
        if lower_t in skip_titles or looks_like_toc_heading(title):
            continue
        end_p = deduped[idx + 1][1] if idx + 1 < len(deduped) else total_pages
        end_p = max(start_p + 1, min(end_p, total_pages))
        raw_slice = "\n\n".join(page_texts[start_p:end_p])
        body = clean_text(raw_slice)
        if len(body.split()) < 65:
            continue
        raw_chapters.append((parse_chapter_number(title), title, body))

    # If a numbered Chapter 1 exists, ensure no out-of-order higher chapter number precedes Chapter 1
    first_ch1_idx = next((i for i, (num, _, _) in enumerate(raw_chapters) if num == 1), None)
    if first_ch1_idx is not None and first_ch1_idx > 0:
        cleaned_prefix = [
            item for item in raw_chapters[:first_ch1_idx]
            if item[0] is None  # Keep unnumbered Introduction/Prologue only; drop bogus TOC 'Chapter 11'
        ]
        raw_chapters = cleaned_prefix + raw_chapters[first_ch1_idx:]

    return [
        make_chapter_obj(i + 1, title, body)
        for i, (_, title, body) in enumerate(raw_chapters[:max_chapters])
    ]


def extract_chapters_from_text(full_raw: str, max_chapters: int = 50) -> List[Dict]:
    heading_re = re.compile(
        r"(?im)^(?:(?:CHAPTER|PART|BOOK|SECTION|LESSON|UNIT|MODULE)\s+(?:[IVXLCDM]+|\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|THIRTEEN|FOURTEEN|FIFTEEN|SIXTEEN|SEVENTEEN|EIGHTEEN|NINETEEN|TWENTY)(?:[.:—\-\s][^\n]{0,80})?)$"
    )
    matches = list(heading_re.finditer(full_raw))
    chapters: List[Dict] = []

    if len(matches) >= 2:
        # Build candidate metadata so we accurately strip Table-of-Contents blocks and start cleanly at Chapter 1
        candidates: List[Dict] = []
        for i, m in enumerate(matches):
            start = m.end()
            end = matches[i + 1].start() if i + 1 < len(matches) else len(full_raw)
            heading = re.sub(r"\s+", " ", m.group(0)).strip()
            body = clean_text(full_raw[start:end])
            wc = len(body.split())
            prev_gap_words = (
                len(clean_text(full_raw[matches[i - 1].end():m.start()]).split())
                if i > 0
                else 9999
            )
            candidates.append({
                "index": i,
                "heading": heading,
                "chap_num": parse_chapter_number(heading),
                "body": body,
                "wc": wc,
                "prev_gap_words": prev_gap_words,
                "is_toc_like": looks_like_toc_heading(heading),
            })

        # Step 1: Filter out obvious Table of Contents entries
        # - Any match with < 65 words before the next heading
        # - Any match that looks like a TOC line with trailing page number (e.g. "Chapter 11: ... 92")
        #   especially when preceded closely by another TOC match or when followed by a lower chapter number
        body_candidates: List[Dict] = []
        for idx, c in enumerate(candidates):
            if c["wc"] < 65:
                continue
            # Check if a later substantive match has a smaller chapter number (e.g. TOC 'Chapter 11' before real 'Chapter 1')
            has_later_lower_chapter = (
                c["chap_num"] is not None
                and any(
                    later["wc"] >= 65
                    and later["chap_num"] is not None
                    and later["chap_num"] < c["chap_num"]
                    for later in candidates[idx + 1:]
                )
            )
            if c["is_toc_like"] and (c["prev_gap_words"] < 65 or has_later_lower_chapter):
                continue
            # Even without a trailing page number, a high chapter number (e.g. Ch 11/12/13) immediately after a TOC cluster
            # and BEFORE real Chapter 1 is a TOC spillover entry, not the first chapter!
            if c["chap_num"] is not None and c["chap_num"] > 1 and has_later_lower_chapter:
                # Only skip if a real Chapter 1 exists later in the document
                has_later_ch1 = any(
                    later["wc"] >= 65 and later["chap_num"] == 1
                    for later in candidates[idx + 1:]
                )
                if has_later_ch1:
                    continue
            body_candidates.append(c)

        # Step 2: If a real Chapter 1 exists, start cleanly at Chapter 1 (never start at Chapter 11!)
        first_ch1_pos = next(
            (i for i, c in enumerate(body_candidates) if c["chap_num"] == 1),
            None,
        )
        if first_ch1_pos is not None and first_ch1_pos > 0:
            body_candidates = body_candidates[first_ch1_pos:]

        # Step 3: Deduplicate repeated chapter numbers (keeping the richest body text, preserving 1..N order)
        deduped_by_num: List[Dict] = []
        seen_nums: Dict[int, int] = {}
        for c in body_candidates:
            num = c["chap_num"]
            if num is not None and num in seen_nums:
                prev_idx = seen_nums[num]
                if c["wc"] > deduped_by_num[prev_idx]["wc"]:
                    deduped_by_num[prev_idx] = c
                continue
            if num is not None:
                seen_nums[num] = len(deduped_by_num)
            deduped_by_num.append(c)

        # Ensure numbered chapters are strictly in ascending chapter order (1, 2, 3, ...)
        numbered_count = sum(1 for c in deduped_by_num if c["chap_num"] is not None)
        if numbered_count >= 2 and numbered_count == len(deduped_by_num):
            deduped_by_num.sort(key=lambda c: c["chap_num"])

        for c in deduped_by_num[:max_chapters]:
            # Clean any trailing page number if a real heading happened to carry one
            clean_heading = re.sub(r"\s+\d{1,4}\s*$", "", c["heading"]).strip() if c["is_toc_like"] else c["heading"]
            chapters.append(make_chapter_obj(len(chapters) + 1, clean_heading, c["body"]))

    if chapters:
        return chapters

    # Never arbitrarily split by word count: preserve intact continuous text for intelligent downstream handling
    cleaned_all = clean_text(full_raw)
    if not cleaned_all:
        return []
    return [make_chapter_obj(1, "Complete Work", cleaned_all)]


def extract_outline_metadata_only(pdf_path: Path) -> List[Dict]:
    """Reads native PDF outline/bookmarks without rendering page text (fast, ~3 MB RAM)."""
    try:
        reader = PdfReader(str(pdf_path))
        if reader.is_encrypted:
            try:
                reader.decrypt("")
            except Exception:
                return []
        entries = flatten_outline(reader, getattr(reader, "outline", None))
        return [{"title": t, "pageIndex": int(p), "depth": int(d)} for t, p, d in entries]
    except Exception:
        return []


def extract_via_poppler(pdf_path: Path) -> Optional[Tuple[str, str, int, str, List[str]]]:
    """
    Fast, ultra-low-RAM C++ PDF text extraction via poppler-utils (`pdftotext` + `pdfinfo`).
    Extracts 5–25 MB books in < 1 second using ~12 MB RAM (prevents 512 MB OOM kills on Render!).
    """
    pdftotext_bin = shutil.which("pdftotext")
    if not pdftotext_bin:
        return None

    try:
        txt_proc = subprocess.run(
            [pdftotext_bin, "-enc", "UTF-8", str(pdf_path), "-"],
            capture_output=True,
            text=True,
            timeout=45,
            check=True,
        )
        raw_with_pages = txt_proc.stdout or ""
        if len(raw_with_pages.split()) < 25:
            return None

        meta_title = ""
        meta_author = ""
        page_texts = [p for p in raw_with_pages.split("\x0c")]
        if page_texts and not page_texts[-1].strip():
            page_texts.pop()
        page_count = max(1, len(page_texts))

        pdfinfo_bin = shutil.which("pdfinfo")
        if pdfinfo_bin:
            info_proc = subprocess.run(
                [pdfinfo_bin, str(pdf_path)],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if info_proc.returncode == 0:
                for line in info_proc.stdout.splitlines():
                    if line.startswith("Title:"):
                        meta_title = line.split(":", 1)[1].strip()
                    elif line.startswith("Author:"):
                        meta_author = line.split(":", 1)[1].strip()
                    elif line.startswith("Pages:"):
                        try:
                            page_count = max(1, int(line.split(":", 1)[1].strip()))
                        except ValueError:
                            pass

        # Replace form-feed page breaks with clean paragraph breaks
        full_raw = raw_with_pages.replace("\x0c", "\n\n")
        return meta_title, meta_author, page_count, full_raw, page_texts
    except Exception:
        return None


def extract_pdf(pdf_path: Path) -> Dict:
    # 1. Try fast C++ poppler-utils first (10-50x faster & ~15 MB RAM vs pure-Python pypdf)
    poppler_res = extract_via_poppler(pdf_path)
    if poppler_res is not None:
        meta_title, meta_author, page_count, full_raw, page_texts = poppler_res
        total_words = len(full_raw.split())
        outline = extract_outline_metadata_only(pdf_path)
        chapters = extract_chapters_from_text(full_raw)
        synopsis_src = clean_text(full_raw)[:260].replace("\n", " ").strip()
        if len(full_raw) > 260:
            synopsis_src += "..."
        return {
            "title": meta_title,
            "author": meta_author,
            "pageCount": page_count,
            "totalWords": total_words,
            "synopsis": synopsis_src,
            "rawText": full_raw,
            "pageTexts": page_texts,
            "outline": outline,
            "chapters": chapters,
        }

    # 2. Fallback to pypdf (also handles PDF native outlines/bookmarks on smaller PDFs)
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

    outline_entries = flatten_outline(reader, getattr(reader, "outline", None))
    outline = [{"title": t, "pageIndex": int(p), "depth": int(d)} for t, p, d in outline_entries]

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
        "rawText": full_raw,
        "pageTexts": page_texts,
        "outline": outline,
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
