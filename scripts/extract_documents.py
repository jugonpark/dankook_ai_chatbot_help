"""
Phase 1: Extract structured page-level text and tables from official DKU PDFs.

- Strips repeating Hancom PDF page headers (e.g. '학   칙 2-1-1 / 1page', '학칙시행세칙2-1-2～1')
- Preserves exact page numbers for every line so articles retain source_locator page ranges
- Extracts document-level metadata (규정명, 규정번호, 제정일, 개정일, 주관부서, 유관부서)
- Detects vector-drawn tables via PyMuPDF's rule-based line detector (fast, no heavy layout model)
- Writes per-document extracted JSON to data/extracted/<regulation_id>.json
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any

import pymupdf

ROOT_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT_DIR / "data" / "raw"
EXTRACTED_DIR = ROOT_DIR / "data" / "extracted"

REG_CONFIG: dict[str, dict[str, str]] = {
    "2-1-1": {
        "regulation_name": "학칙",
        "audience": "undergraduate",
        "source_url": "https://rule.dankook.ac.kr/",
    },
    "2-1-2": {
        "regulation_name": "학칙 시행세칙",
        "audience": "undergraduate",
        "source_url": "https://rule.dankook.ac.kr/",
    },
    "2-1-3": {
        "regulation_name": "대학원 학칙",
        "audience": "graduate",
        "source_url": "https://rule.dankook.ac.kr/",
    },
    "2-1-4": {
        "regulation_name": "대학원 학칙 시행세칙",
        "audience": "graduate",
        "source_url": "https://rule.dankook.ac.kr/",
    },
}

FILENAME_RE = re.compile(r"\((\d+-\d+-\d+)\)(.+?)\((\d{8})\)")

# Repeating page header patterns observed in Hancom-exported DKU PDFs
PAGE_HEADER_PATTERNS = [
    re.compile(r"^학\s*칙\s*2-1-1\s*/\s*\d+\s*page\s*$", re.IGNORECASE),
    re.compile(r"^학칙\s*시행세칙\s*2-1-2\s*[～~-]\s*\d+\s*$"),
    re.compile(r"^대학원\s*학칙\s*2-1-3\s*[～~-]\s*\d+\s*$"),
    re.compile(r"^대학원\s*학칙\s*시행세칙\s*2-1-4\s*[～~-]\s*\d+\s*$"),
    re.compile(r"^-\s*\d+\s*-$"),
]

DATE_RE = re.compile(r"(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def is_page_header(line: str) -> bool:
    s = line.strip()
    if not s:
        return False
    return any(p.match(s) for p in PAGE_HEADER_PATTERNS)


def parse_korean_date(text: str) -> str | None:
    m = DATE_RE.search(text)
    if not m:
        return None
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    return f"{y:04d}-{mo:02d}-{d:02d}"


def extract_doc_metadata(first_page_lines: list[str], fallback_rev: str | None) -> dict[str, Any]:
    meta: dict[str, Any] = {
        "enacted_date": None,
        "full_revision_date": None,
        "revision_date": fallback_rev,
        "managing_department": None,
        "related_department": None,
        "previous_name": None,
    }
    for ln in first_page_lines[:15]:
        s = ln.strip()
        if s.startswith("제정"):
            meta["enacted_date"] = parse_korean_date(s)
        elif s.startswith("전문개정"):
            meta["full_revision_date"] = parse_korean_date(s)
        elif s.startswith("개정"):
            d = parse_korean_date(s)
            if d:
                meta["revision_date"] = d
        elif s.startswith("주관부서"):
            meta["managing_department"] = s.split(":", 1)[-1].strip()
        elif s.startswith("유관부서"):
            meta["related_department"] = s.split(":", 1)[-1].strip()
        elif s.startswith("[구 :"):
            meta["previous_name"] = s
    return meta


def extract_tables_from_page(page: pymupdf.Page, page_num: int) -> list[dict[str, Any]]:
    """Extract tables using PyMuPDF's rule-based table finder (fast lines strategy)."""
    tables_out: list[dict[str, Any]] = []
    # Only run table extraction on pages that actually have enough vector lines/rects
    if len(page.get_drawings()) < 6:
        return tables_out
    try:
        finder = page.find_tables(vertical_strategy="lines", horizontal_strategy="lines")
        for idx, tbl in enumerate(finder.tables):
            rows = tbl.extract()
            if not rows:
                continue
            cleaned_rows = [
                [
                    re.sub(r"\s+", " ", (cell or "")).strip()
                    for cell in row
                ]
                for row in rows
            ]
            # Filter out degenerate 1x1 boxes (often decorative borders or formulas)
            if len(cleaned_rows) < 2 or (len(cleaned_rows[0]) < 2 and len(cleaned_rows) < 3):
                continue
            tables_out.append(
                {
                    "page": page_num,
                    "table_index_on_page": idx + 1,
                    "bbox": [round(v, 1) for v in tbl.bbox],
                    "row_count": len(cleaned_rows),
                    "col_count": len(cleaned_rows[0]) if cleaned_rows else 0,
                    "headers": cleaned_rows[0],
                    "rows": cleaned_rows[1:],
                }
            )
    except Exception:
        pass
    return tables_out


def extract_pdf(path: Path) -> dict[str, Any]:
    m = FILENAME_RE.search(path.name)
    if not m:
        raise ValueError(f"Unexpected filename format: {path.name}")
    reg_id = m.group(1)
    rev_raw = m.group(3)
    rev_from_file = f"{rev_raw[:4]}-{rev_raw[4:6]}-{rev_raw[6:8]}"
    cfg = REG_CONFIG[reg_id]

    doc = pymupdf.open(path)
    pages_data: list[dict[str, Any]] = []
    all_tables: list[dict[str, Any]] = []
    removed_headers = 0

    for i, page in enumerate(doc):
        page_num = i + 1
        raw_text = page.get_text("text") or ""
        raw_lines = raw_text.splitlines()
        cleaned_lines: list[str] = []
        for ln in raw_lines:
            if is_page_header(ln):
                removed_headers += 1
                continue
            # Normalize trailing spaces while preserving meaningful content
            stripped = ln.rstrip()
            if stripped.strip():
                cleaned_lines.append(stripped)

        page_tables = extract_tables_from_page(page, page_num)
        all_tables.extend(page_tables)

        pages_data.append(
            {
                "page": page_num,
                "lines": cleaned_lines,
                "text": "\n".join(cleaned_lines),
                "table_count": len(page_tables),
            }
        )

    doc.close()
    first_lines = pages_data[0]["lines"] if pages_data else []
    meta = extract_doc_metadata(first_lines, rev_from_file)

    return {
        "regulation_id": reg_id,
        "regulation_name": cfg["regulation_name"],
        "audience": cfg["audience"],
        "source_file": path.name,
        "source_url": cfg["source_url"],
        "sha256": sha256_file(path),
        "file_size_bytes": path.stat().st_size,
        "page_count": len(pages_data),
        "removed_header_lines": removed_headers,
        "metadata": meta,
        "pages": pages_data,
        "tables": all_tables,
    }


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    EXTRACTED_DIR.mkdir(parents=True, exist_ok=True)

    pdf_files = sorted(RAW_DIR.glob("*.pdf"))
    if not pdf_files:
        print(f"No PDF files found in {RAW_DIR}")
        return 1

    seen_hashes: dict[str, str] = {}
    summary: list[dict[str, Any]] = []

    for pdf_path in pdf_files:
        h = sha256_file(pdf_path)
        if h in seen_hashes:
            print(f"Skipping duplicate file {pdf_path.name} (duplicate of {seen_hashes[h]})")
            continue
        seen_hashes[h] = pdf_path.name

        data = extract_pdf(pdf_path)
        out_path = EXTRACTED_DIR / f"{data['regulation_id']}.json"
        out_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        print(
            f"Extracted [{data['regulation_id']}] {data['regulation_name']} | "
            f"{data['page_count']}p | headers_stripped={data['removed_header_lines']} | "
            f"tables={len(data['tables'])} | rev={data['metadata']['revision_date']}"
        )
        summary.append(
            {
                "regulation_id": data["regulation_id"],
                "regulation_name": data["regulation_name"],
                "page_count": data["page_count"],
                "removed_header_lines": data["removed_header_lines"],
                "table_count": len(data["tables"]),
                "sha256": data["sha256"],
                "metadata": data["metadata"],
            }
        )

    (EXTRACTED_DIR / "extraction_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
