#!/usr/bin/env python3
"""
Book2Play EPUB Structural Extractor (Python stdlib only — zero extra dependencies).

Inspects EPUB container.xml, OPF manifest/spine, EPUB3 <nav epub:type="toc"> or EPUB2 NCX TOC,
and extracts ordered sections with exact original wording + HTML content for intelligent chapter extraction.
"""

import argparse
import html
import json
import posixpath
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple


def local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1].lower() if "}" in tag else tag.lower()


def html_to_clean_text(raw_html: str) -> str:
    s = raw_html
    body_match = re.search(r"<body\b[^>]*>([\s\S]*?)</body>", s, flags=re.I)
    if body_match:
        s = body_match.group(1)
    s = re.sub(r"<script\b[^>]*>[\s\S]*?</script>", "", s, flags=re.I)
    s = re.sub(r"<style\b[^>]*>[\s\S]*?</style>", "", s, flags=re.I)
    s = re.sub(r"<span\b[^>]*class=[\"'][^\"']*\bpagenum\b[^\"']*[\"'][^>]*>[\s\S]*?</span>", "", s, flags=re.I)
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"</?(?:p|div|section|article|blockquote|li|tr|h[1-6]|hr|pre)\b[^>]*>", "\n\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s)
    paragraphs = []
    for block in re.split(r"\n{2,}", s.replace("\r\n", "\n").replace("\r", "\n")):
        cleaned = re.sub(r"\s+", " ", block.replace("\n", " ")).strip()
        if cleaned:
            paragraphs.append(cleaned)
    return "\n\n".join(paragraphs)


def extract_first_heading(raw_html: str) -> str:
    m = re.search(r"<h[1-3]\b[^>]*>([\s\S]*?)</h[1-3]>", raw_html, flags=re.I)
    if not m:
        return ""
    cleaned = re.sub(r"<[^>]+>", " ", m.group(1))
    return re.sub(r"\s+", " ", html.unescape(cleaned)).strip()


def resolve_zip_path(base_dir: str, href: str) -> str:
    clean_href = href.split("#", 1)[0].strip()
    if not clean_href:
        return ""
    joined = posixpath.normpath(posixpath.join(base_dir, clean_href)) if base_dir else posixpath.normpath(clean_href)
    return joined.lstrip("/")


def parse_ncx_toc(zf: zipfile.ZipFile, ncx_path: str) -> List[Tuple[str, str, Optional[str]]]:
    entries: List[Tuple[str, str, Optional[str]]] = []
    ncx_dir = posixpath.dirname(ncx_path)
    try:
        root = ET.fromstring(zf.read(ncx_path))
    except Exception:
        return entries

    for elem in root.iter():
        if local_name(elem.tag) != "navpoint":
            continue
        label_text = ""
        src_href = ""
        for child in elem:
            cn = local_name(child.tag)
            if cn == "navlabel":
                for sub in child.iter():
                    if local_name(sub.tag) == "text" and sub.text:
                        label_text = re.sub(r"\s+", " ", sub.text).strip()
            elif cn == "content":
                src_href = child.attrib.get("src", "").strip()
        if label_text and src_href:
            file_part, _, frag = src_href.partition("#")
            resolved = resolve_zip_path(ncx_dir, file_part)
            entries.append((label_text, resolved, frag or None))
    return entries


def parse_nav_xhtml_toc(zf: zipfile.ZipFile, nav_path: str) -> List[Tuple[str, str, Optional[str]]]:
    entries: List[Tuple[str, str, Optional[str]]] = []
    nav_dir = posixpath.dirname(nav_path)
    try:
        raw = zf.read(nav_path).decode("utf-8", errors="replace")
    except Exception:
        return entries

    # Locate <nav ... epub:type="toc" ...>...</nav> (or first <nav>)
    nav_match = re.search(r"<nav\b[^>]*toc[^>]*>([\s\S]*?)</nav>", raw, flags=re.I)
    if not nav_match:
        nav_match = re.search(r"<nav\b[^>]*>([\s\S]*?)</nav>", raw, flags=re.I)
    if not nav_match:
        return entries

    for m in re.finditer(r"<a\b[^>]*href=[\"']([^\"']+)[\"'][^>]*>([\s\S]*?)</a>", nav_match.group(1), flags=re.I):
        href = m.group(1).strip()
        label = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", m.group(2)))).strip()
        if not label or not href:
            continue
        file_part, _, frag = href.partition("#")
        resolved = resolve_zip_path(nav_dir, file_part)
        entries.append((label, resolved, frag or None))
    return entries


def extract_epub(epub_path: Path) -> Dict:
    with zipfile.ZipFile(str(epub_path), "r") as zf:
        names = set(zf.namelist())
        if "META-INF/container.xml" not in names:
            raise RuntimeError("Invalid EPUB file: missing META-INF/container.xml")

        container_root = ET.fromstring(zf.read("META-INF/container.xml"))
        opf_path = ""
        for elem in container_root.iter():
            if local_name(elem.tag) == "rootfile":
                opf_path = elem.attrib.get("full-path", "").strip()
                if opf_path:
                    break
        if not opf_path or opf_path not in names:
            raise RuntimeError("Invalid EPUB file: OPF package manifest not found")

        opf_dir = posixpath.dirname(opf_path)
        opf_root = ET.fromstring(zf.read(opf_path))

        title = ""
        author = ""
        manifest: Dict[str, Tuple[str, str, str]] = {}
        spine_ids: List[str] = []
        nav_path = ""
        ncx_path = ""

        for elem in opf_root.iter():
            ln = local_name(elem.tag)
            if ln == "title" and not title and elem.text:
                title = elem.text.strip()
            elif ln == "creator" and not author and elem.text:
                author = elem.text.strip()
            elif ln == "item":
                item_id = elem.attrib.get("id", "")
                href = elem.attrib.get("href", "")
                media_type = elem.attrib.get("media-type", "")
                props = elem.attrib.get("properties", "")
                resolved = resolve_zip_path(opf_dir, href)
                if item_id and resolved:
                    manifest[item_id] = (resolved, media_type, props)
                    if "nav" in props.split():
                        nav_path = resolved
                    if media_type == "application/x-dtbncx+xml" or resolved.lower().endswith(".ncx"):
                        ncx_path = resolved
            elif ln == "itemref":
                idref = elem.attrib.get("idref", "")
                if idref:
                    spine_ids.append(idref)

        # Read spine HTML files in exact order
        spine_files: List[Tuple[str, str]] = []
        for idref in spine_ids:
            entry = manifest.get(idref)
            if not entry:
                continue
            fpath, media_type, _ = entry
            if fpath not in names:
                continue
            if "html" not in media_type and not fpath.lower().endswith((".xhtml", ".html", ".htm")):
                continue
            try:
                raw_html = zf.read(fpath).decode("utf-8", errors="replace")
                spine_files.append((fpath, raw_html))
            except Exception:
                continue

        if not spine_files:
            raise RuntimeError("No readable HTML chapters found inside EPUB archive.")

        # Build TOC from EPUB3 nav or EPUB2 NCX
        toc_entries = parse_nav_xhtml_toc(zf, nav_path) if nav_path and nav_path in names else []
        if not toc_entries and ncx_path and ncx_path in names:
            toc_entries = parse_ncx_toc(zf, ncx_path)

        file_html_map = {fp: raw for fp, raw in spine_files}
        sections: List[Dict] = []

        # Strategy 1: Map TOC entries directly to files / anchor slices
        if len(toc_entries) >= 2:
            # Group TOC entries by file so intra-file anchor slices work cleanly
            toc_by_file: Dict[str, List[Tuple[str, Optional[str]]]] = {}
            ordered_files_seen: List[str] = []
            for label, fpath, frag in toc_entries:
                if fpath not in file_html_map:
                    continue
                if fpath not in toc_by_file:
                    toc_by_file[fpath] = []
                    ordered_files_seen.append(fpath)
                toc_by_file[fpath].append((label, frag))

            for fpath in ordered_files_seen:
                raw_html = file_html_map[fpath]
                entries_in_file = toc_by_file[fpath]
                if len(entries_in_file) == 1:
                    label, _ = entries_in_file[0]
                    txt = html_to_clean_text(raw_html)
                    if len(txt.split()) >= 35:
                        sections.append({
                            "title": label,
                            "content": txt,
                            "detectionMethod": "epub_toc",
                        })
                else:
                    # Slice by fragment IDs within the same XHTML file
                    located: List[Tuple[str, int]] = []
                    for label, frag in entries_in_file:
                        if not frag:
                            located.append((label, 0))
                            continue
                        m = re.search(rf'(?:id|name)=["\']{re.escape(frag)}["\']', raw_html, flags=re.I)
                        if m:
                            tag_start = raw_html.rfind("<", 0, m.start())
                            located.append((label, tag_start if tag_start != -1 else m.start()))
                    located.sort(key=lambda x: x[1])
                    for idx, (label, start_pos) in enumerate(located):
                        end_pos = located[idx + 1][1] if idx + 1 < len(located) else len(raw_html)
                        txt = html_to_clean_text(raw_html[start_pos:end_pos])
                        if len(txt.split()) >= 35:
                            sections.append({
                                "title": label,
                                "content": txt,
                                "detectionMethod": "epub_toc",
                            })

        # Strategy 2: Spine files directly with their native HTML headings
        if len(sections) < 2 and len(spine_files) >= 2:
            sections = []
            for idx, (_fpath, raw_html) in enumerate(spine_files):
                txt = html_to_clean_text(raw_html)
                if len(txt.split()) < 45:
                    continue
                heading = extract_first_heading(raw_html) or f"Chapter {len(sections) + 1}"
                sections.append({
                    "title": heading,
                    "content": txt,
                    "detectionMethod": "html_structure",
                })

        combined_html = "\n\n".join(raw for _, raw in spine_files)
        combined_text = "\n\n".join(html_to_clean_text(raw) for _, raw in spine_files)

        return {
            "title": title,
            "author": author,
            "pageCount": max(1, len(combined_text.split()) // 280),
            "rawHtml": combined_html,
            "rawText": combined_text,
            "epubSections": sections,
        }


def main() -> None:
    parser = argparse.ArgumentParser(description="Book2Play EPUB Structural Extractor")
    parser.add_argument("--epub", required=True, help="Path to EPUB file")
    parser.add_argument("--out", required=True, help="Path to output JSON file")
    args = parser.parse_args()

    result = extract_epub(Path(args.epub))
    Path(args.out).write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    try:
        main()
    except Exception as err:
        print(str(err), file=sys.stderr)
        sys.exit(1)
