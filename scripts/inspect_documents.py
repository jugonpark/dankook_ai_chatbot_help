"""
Inspect all official DKU regulation documents in data/raw/.

Checks:
- File metadata & SHA-256 hash (duplicate detection)
- PDF page counts, embedded metadata, font/text extractability
- Header/footer repetition patterns
- Structural markers: chapters (장), sections (절), articles (조, 조의2),
  paragraphs (①..⑮), items (1., 2.), addenda (부칙), appendices (별표, 별지),
  deleted articles (삭제), tables, and cross-references.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import pymupdf  # PyMuPDF

ROOT_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT_DIR / "data" / "raw"
REPORTS_DIR = ROOT_DIR / "data" / "reports"

REG_PATTERN = re.compile(r"\((\d+-\d+-\d+)\)(.+?)\((\d{8})\)")
CHAPTER_PATTERN = re.compile(r"^\s*(제\s*\d+\s*장(?:\s*의\s*\d+)?)\s*(.*)$", re.MULTILINE)
SECTION_PATTERN = re.compile(r"^\s*(제\s*\d+\s*절(?:\s*의\s*\d+)?)\s*(.*)$", re.MULTILINE)
ARTICLE_PATTERN = re.compile(
    r"^\s*(제\s*\d+\s*조(?:\s*의\s*\d+)?)\s*(?:\(([^)]+)\)|삭제)", re.MULTILINE
)
ADDENDUM_PATTERN = re.compile(r"^\s*부\s*칙", re.MULTILINE)
APPENDIX_PATTERN = re.compile(r"^\s*\[?\s*(별\s*표|별\s*지)\s*[\d\-]*", re.MULTILINE)
DELETED_PATTERN = re.compile(r"제\s*\d+\s*조(?:\s*의\s*\d+)?\s*(?:\([^)]+\))?\s*삭제")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def inspect_pdf(path: Path) -> dict[str, Any]:
    doc = pymupdf.open(path)
    page_count = len(doc)
    first_lines: Counter[str] = Counter()
    last_lines: Counter[str] = Counter()
    total_chars = 0
    pages_with_table_lines = 0
    empty_pages: list[int] = []
    full_text_parts: list[str] = []
    page_samples: dict[str, str] = {}

    for i, page in enumerate(doc):
        text = page.get_text("text") or ""
        total_chars += len(text)
        lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
        if not lines:
            empty_pages.append(i + 1)
        else:
            first_lines[lines[0]] += 1
            last_lines[lines[-1]] += 1
        full_text_parts.append(text)
        if i in (0, 1, page_count - 1):
            page_samples[f"page_{i + 1}"] = "\n".join(lines[:30])
        # Fast heuristic for vector-drawn tables (lines/rects)
        if len(page.get_drawings()) >= 8:
            pages_with_table_lines += 1

    full_text = "\n".join(full_text_parts)
    chapters = CHAPTER_PATTERN.findall(full_text)
    sections = SECTION_PATTERN.findall(full_text)
    articles = ARTICLE_PATTERN.findall(full_text)
    addenda = ADDENDUM_PATTERN.findall(full_text)
    appendices = APPENDIX_PATTERN.findall(full_text)
    deleted = DELETED_PATTERN.findall(full_text)

    m = REG_PATTERN.search(path.name)
    reg_id = m.group(1) if m else "unknown"
    reg_name = m.group(2).strip() if m else path.stem
    rev_raw = m.group(3) if m else ""
    rev_date = f"{rev_raw[:4]}-{rev_raw[4:6]}-{rev_raw[6:8]}" if len(rev_raw) == 8 else None

    result = {
        "file_name": path.name,
        "file_size_bytes": path.stat().st_size,
        "sha256": sha256_file(path),
        "regulation_id": reg_id,
        "regulation_name_from_filename": reg_name,
        "revision_date_from_filename": rev_date,
        "page_count": page_count,
        "total_chars": total_chars,
        "empty_pages": empty_pages,
        "pages_with_table_lines": pages_with_table_lines,
        "pdf_metadata": doc.metadata,
        "repeated_first_lines": first_lines.most_common(5),
        "repeated_last_lines": last_lines.most_common(5),
        "counts": {
            "chapters": len(chapters),
            "sections": len(sections),
            "articles": len(articles),
            "addenda_headers": len(addenda),
            "appendices": len(appendices),
            "deleted_articles": len(deleted),
        },
        "chapter_list": [f"{c[0]} {c[1]}".strip() for c in chapters[:30]],
        "sample_articles": [f"{a[0]}({a[1]})" if a[1] else a[0] for a in articles[:15]],
        "page_samples": page_samples,
    }
    doc.close()
    return result


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)

    files = sorted(RAW_DIR.glob("*.pdf"))
    if not files:
        print(f"No PDF files found in {RAW_DIR}")
        return 1

    docs_info: list[dict[str, Any]] = []
    seen_hashes: dict[str, str] = {}
    duplicates: list[dict[str, str]] = []

    for f in files:
        info = inspect_pdf(f)
        h = info["sha256"]
        if h in seen_hashes:
            duplicates.append({"file": f.name, "duplicate_of": seen_hashes[h], "sha256": h})
        else:
            seen_hashes[h] = f.name
        docs_info.append(info)

    report = {
        "raw_dir": str(RAW_DIR),
        "total_files": len(files),
        "duplicates": duplicates,
        "documents": docs_info,
    }

    out_path = REPORTS_DIR / "inspection_report.json"
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"Inspected {len(files)} PDF files. Duplicates: {len(duplicates)}")
    for d in docs_info:
        c = d["counts"]
        print(
            f"- [{d['regulation_id']}] {d['file_name']} | "
            f"{d['page_count']}p | {d['total_chars']} chars | "
            f"장:{c['chapters']} 절:{c['sections']} 조:{c['articles']} "
            f"부칙:{c['addenda_headers']} 별표/별지:{c['appendices']} "
            f"삭제:{c['deleted_articles']} 표추정페이지:{d['pages_with_table_lines']}"
        )
    print(f"Saved detailed report to {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
