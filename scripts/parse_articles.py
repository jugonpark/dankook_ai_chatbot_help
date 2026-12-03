"""
Phase 2: Parse extracted PDF pages into structured chapters, sections, articles,
paragraphs, items, addenda (부칙), appendices (별표/별지), and inline tables.

Outputs:
- data/processed/parsed_regulations.json
- data/processed/parsed_articles.json
- data/processed/parsed_tables.json
- data/processed/parsed_addenda.json
- data/processed/parsed_appendices.json
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
EXTRACTED_DIR = ROOT_DIR / "data" / "extracted"
PROCESSED_DIR = ROOT_DIR / "data" / "processed"

CHAPTER_RE = re.compile(r"^\s*(제\s*(\d+)\s*장(?:\s*의\s*(\d+))?)\s*(.*)$")
SECTION_RE = re.compile(r"^\s*(제\s*(\d+)\s*절(?:\s*의\s*(\d+))?)\s*(.*)$")
ARTICLE_RE = re.compile(
    r"^\s*(제\s*(\d+)\s*조(?:\s*의\s*(\d+))?)\s*(?:\(([^()]*(?:\([^()]*\)[^()]*)*)\)|(\[본조삭제[^\]]*\]|<삭제[^>]*>|삭제))(.*)$"
)
ADDENDUM_START_RE = re.compile(r"^\s*부\s*칙(?:\s*[<(\[].*[>)\]])?\s*$")
APPENDIX_START_RE = re.compile(
    r"^\s*[\[<]\s*(별\s*표|별\s*지\s*서\s*식|별\s*지)\s*([^\]>]*?)[\]>](?!\s*[,은는이가을를의에중와과])(?:\s+(.*)|$)"
)
DELETED_MARKER_RE = re.compile(r"\[본조삭제[^\]]*\]|^삭제\b|^<삭제[^>]*>")

CIRCLED_NUMS = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"
PARA_SPLIT_RE = re.compile(f"(?=[{CIRCLED_NUMS}])")
ITEM_LINE_RE = re.compile(r"^\s*(\d+)\.\s+(.*)$")
REV_TAG_RE = re.compile(r"<(?:개정|신설|삭제|번호개정|전문개정|제목개정)[^>]*>|\[(?:본조신설|본조삭제|전문개정|제목개정|번호개정|본장삭제)[^\]]*\]")


def normalize_article_num(num: str, branch: str | None) -> tuple[str, str]:
    """Return (display_number, id_suffix), e.g. ('제7조의2', '7-2')."""
    if branch:
        return f"제{num}조의{branch}", f"{num}-{branch}"
    return f"제{num}조", num


def clean_wrapped_lines(lines: list[str]) -> str:
    """
    Rejoin PDF mid-word line wraps while keeping structural breaks
    (paragraphs ①②..., numbered items 1., 2., sub-items 가., 나., bullet -).
    """
    if not lines:
        return ""
    out: list[str] = []
    for raw in lines:
        s = raw.strip()
        if not s:
            continue
        is_structural = bool(
            s[0] in CIRCLED_NUMS
            or re.match(r"^\d+\.\s", s)
            or re.match(r"^[가-하]\.\s", s)
            or s.startswith("-")
            or s.startswith("※")
            or s.startswith("[")
        )
        if not out:
            out.append(s)
        elif is_structural:
            out.append(s)
        else:
            prev = out[-1]
            # If previous line ended with sentence punctuation or revision tag, keep newline or space
            if prev.endswith(("다.", "음.", "함.", ">", "]")):
                out[-1] = prev + " " + s
            else:
                # Korean PDF line-wrap often splits mid-word without space
                # Add space only if prev ends with ASCII/punctuation or s starts with ASCII/opening punct
                if prev[-1].isascii() or s[0] in "(<「｢‘“\"'":
                    out[-1] = prev + " " + s
                else:
                    out[-1] = prev + s
    return "\n".join(out)


def parse_paragraphs(body_text: str) -> list[dict[str, Any]]:
    """Split article body into structured paragraphs (항) and items (호)."""
    cleaned = body_text.strip()
    if not cleaned:
        return []

    # Check if circled numbers exist
    has_circled = any(ch in cleaned for ch in CIRCLED_NUMS)
    paragraphs: list[dict[str, Any]] = []

    if has_circled:
        parts = [p.strip() for p in PARA_SPLIT_RE.split(cleaned) if p.strip()]
        for part in parts:
            if part[0] in CIRCLED_NUMS:
                p_num = CIRCLED_NUMS.index(part[0]) + 1
                p_body = part[1:].strip()
            else:
                p_num = 0
                p_body = part
            items = []
            for ln in p_body.splitlines():
                im = ITEM_LINE_RE.match(ln)
                if im:
                    items.append({"number": int(im.group(1)), "text": im.group(2).strip()})
            paragraphs.append(
                {
                    "number": p_num,
                    "symbol": CIRCLED_NUMS[p_num - 1] if p_num > 0 else "",
                    "text": p_body,
                    "items": items,
                }
            )
    else:
        items = []
        for ln in cleaned.splitlines():
            im = ITEM_LINE_RE.match(ln)
            if im:
                items.append({"number": int(im.group(1)), "text": im.group(2).strip()})
        paragraphs.append({"number": 1, "symbol": "", "text": cleaned, "items": items})

    return paragraphs


def extract_effective_date_from_addenda(
    addenda: list[dict[str, Any]], revision_date: str | None
) -> str | None:
    """
    Only return an explicit effective_date if the latest addendum explicitly states
    a concrete YYYY년 M월 D일 implementation date matching/following the revision_date.
    Never guess effective_date = revision_date.
    """
    if not addenda:
        return None
    latest = addenda[-1]
    text = latest.get("text", "")
    # Look for explicit date: "2026년 9월 1일부터 시행한다" or "2026. 8. 31.부터 시행한다"
    m = re.search(r"(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일\s*부터\s*시행", text)
    if m:
        return f"{int(m.group(1)):04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    m2 = re.search(r"(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?\s*부터\s*시행", text)
    if m2:
        return f"{int(m2.group(1)):04d}-{int(m2.group(2)):02d}-{int(m2.group(3)):02d}"
    # If it says "공포한 날부터 시행한다" without an explicit promulgation date, return None
    return None


def parse_document(doc_data: dict[str, Any]) -> dict[str, Any]:
    reg_id = doc_data["regulation_id"]
    reg_name = doc_data["regulation_name"]
    audience = doc_data["audience"]
    rev_date = doc_data["metadata"].get("revision_date")
    source_file = doc_data["source_file"]
    source_url = doc_data["source_url"]

    # Flatten all lines with their page number
    tagged_lines: list[tuple[int, str]] = []
    for p in doc_data["pages"]:
        pno = p["page"]
        for ln in p["lines"]:
            tagged_lines.append((pno, ln))

    mode = "preamble"  # preamble | body | addenda | appendix
    current_chapter = ""
    current_section = ""

    articles: list[dict[str, Any]] = []
    addenda: list[dict[str, Any]] = []
    appendices: list[dict[str, Any]] = []

    current_article: dict[str, Any] | None = None
    current_addendum: dict[str, Any] | None = None
    current_appendix: dict[str, Any] | None = None

    def flush_article() -> None:
        nonlocal current_article
        if current_article is not None:
            raw_joined = "\n".join(current_article["_raw_lines"]).strip()
            clean_body = clean_wrapped_lines(current_article["_raw_lines"])
            # Check deleted status
            body_without_header = clean_body
            is_deleted = bool(
                current_article["_deleted_flag"]
                or (
                    "[본조삭제" in raw_joined
                    and len(REV_TAG_RE.sub("", clean_body).strip()) < 15
                )
            )
            current_article["original_text"] = raw_joined
            current_article["clean_text"] = clean_body
            current_article["paragraphs"] = [] if is_deleted else parse_paragraphs(body_without_header)
            current_article["status"] = "deleted" if is_deleted else "active"
            del current_article["_raw_lines"]
            del current_article["_deleted_flag"]
            articles.append(current_article)
            current_article = None

    def flush_addendum() -> None:
        nonlocal current_addendum
        if current_addendum is not None:
            current_addendum["text"] = clean_wrapped_lines(current_addendum["_raw_lines"])
            del current_addendum["_raw_lines"]
            addenda.append(current_addendum)
            current_addendum = None

    def flush_appendix() -> None:
        nonlocal current_appendix
        if current_appendix is not None:
            current_appendix["text"] = "\n".join(current_appendix["_raw_lines"]).strip()
            del current_appendix["_raw_lines"]
            appendices.append(current_appendix)
            current_appendix = None

    for pno, line in tagged_lines:
        s = line.strip()
        if not s:
            continue

        # Detect transition to appendix ([별표 ...] or [별지 ...])
        app_m = APPENDIX_START_RE.match(s)
        if app_m and mode in ("body", "addenda", "appendix"):
            flush_article()
            flush_addendum()
            flush_appendix()
            mode = "appendix"
            kind = re.sub(r"\s+", "", app_m.group(1))
            label = app_m.group(2).strip()
            title = app_m.group(3).strip()
            current_appendix = {
                "id": f"DKU-{reg_id}-APPENDIX-{len(appendices) + 1}",
                "regulation_id": reg_id,
                "kind": kind,
                "label": f"[{kind} {label}]".strip(),
                "title": title,
                "page_start": pno,
                "page_end": pno,
                "_raw_lines": [s],
            }
            continue

        # Detect transition to addenda (부칙)
        if ADDENDUM_START_RE.match(s) and mode in ("body", "addenda"):
            flush_article()
            flush_addendum()
            mode = "addenda"
            current_addendum = {
                "id": f"DKU-{reg_id}-ADDENDUM-{len(addenda) + 1}",
                "regulation_id": reg_id,
                "header": s,
                "page_start": pno,
                "page_end": pno,
                "_raw_lines": [],
            }
            continue

        if mode == "appendix":
            if current_appendix is not None:
                current_appendix["page_end"] = pno
                current_appendix["_raw_lines"].append(s)
            continue

        if mode == "addenda":
            if current_addendum is not None:
                current_addendum["page_end"] = pno
                current_addendum["_raw_lines"].append(s)
            continue

        # In preamble or body: detect Chapter, Section, Article
        ch_m = CHAPTER_RE.match(s)
        if ch_m:
            flush_article()
            mode = "body"
            ch_num = re.sub(r"\s+", "", ch_m.group(1))
            ch_title = ch_m.group(4).strip()
            current_chapter = f"{ch_num} {ch_title}".strip()
            current_section = ""
            continue

        sec_m = SECTION_RE.match(s)
        if sec_m and mode == "body":
            flush_article()
            sec_num = re.sub(r"\s+", "", sec_m.group(1))
            sec_title = sec_m.group(4).strip()
            current_section = f"{sec_num} {sec_title}".strip()
            continue

        art_m = ARTICLE_RE.match(s)
        if art_m:
            # Avoid false positives like "제1조에 따라..." in mid-sentence (must have title or deletion marker)
            art_num_str, id_suffix = normalize_article_num(art_m.group(2), art_m.group(3))
            art_title = (art_m.group(4) or "").strip()
            del_marker = (art_m.group(5) or "").strip()
            rest = (art_m.group(6) or "").strip()

            flush_article()
            mode = "body"

            is_del_flag = bool(del_marker) or bool(DELETED_MARKER_RE.match(rest))
            first_body_line = f"{del_marker} {rest}".strip() if del_marker else rest

            current_article = {
                "id": f"DKU-{reg_id}-ARTICLE-{id_suffix}",
                "regulation_id": reg_id,
                "regulation_name": reg_name,
                "audience": audience,
                "chapter": current_chapter,
                "section": current_section,
                "article_number": art_num_str,
                "article_title": art_title,
                "original_text": "",
                "clean_text": "",
                "paragraphs": [],
                "tables": [],
                "revision_date": rev_date,
                "effective_date": None,
                "source_file": source_file,
                "source_url": source_url,
                "source_locator": {"page_start": pno, "page_end": pno},
                "status": "active",
                "_raw_lines": [first_body_line] if first_body_line else [],
                "_deleted_flag": is_del_flag,
            }
            continue

        # Append line to current article if we're inside one
        if mode == "body" and current_article is not None:
            current_article["source_locator"]["page_end"] = pno
            current_article["_raw_lines"].append(s)

    flush_article()
    flush_addendum()
    flush_appendix()

    # Attach explicit effective_date if found in latest addendum
    eff_date = extract_effective_date_from_addenda(addenda, rev_date)
    if eff_date:
        for a in articles:
            a["effective_date"] = eff_date

    # Map extracted tables to articles or appendices by page overlap
    tables_structured: list[dict[str, Any]] = []
    for idx, tbl in enumerate(doc_data.get("tables", []), start=1):
        t_id = f"DKU-{reg_id}-TABLE-{idx}"
        t_page = tbl["page"]
        linked_article_id = None
        linked_appendix_id = None

        # Prefer appendix if page falls in appendix range
        for app in appendices:
            if app["page_start"] <= t_page <= app["page_end"]:
                linked_appendix_id = app["id"]
                break

        if not linked_appendix_id:
            # Find article on that page whose text shares header tokens with the table
            candidates = [
                a for a in articles
                if a["source_locator"]["page_start"] <= t_page <= a["source_locator"]["page_end"]
            ]
            if len(candidates) == 1:
                linked_article_id = candidates[0]["id"]
            elif candidates:
                header_tokens = [h for h in tbl.get("headers", []) if len(h) >= 2]
                best = None
                best_hits = -1
                for c in candidates:
                    hits = sum(1 for tok in header_tokens if tok in c["original_text"])
                    if hits > best_hits:
                        best_hits = hits
                        best = c
                if best is not None:
                    linked_article_id = best["id"]

        tbl_rec = {
            "id": t_id,
            "regulation_id": reg_id,
            "page": t_page,
            "linked_article_id": linked_article_id,
            "linked_appendix_id": linked_appendix_id,
            "row_count": tbl["row_count"],
            "col_count": tbl["col_count"],
            "headers": tbl["headers"],
            "rows": tbl["rows"],
        }
        tables_structured.append(tbl_rec)
        if linked_article_id:
            for a in articles:
                if a["id"] == linked_article_id:
                    a["tables"].append(t_id)
                    break

    active_count = sum(1 for a in articles if a["status"] == "active")
    deleted_count = sum(1 for a in articles if a["status"] == "deleted")

    reg_meta = {
        "id": reg_id,
        "regulation_name": reg_name,
        "audience": audience,
        "enacted_date": doc_data["metadata"].get("enacted_date"),
        "full_revision_date": doc_data["metadata"].get("full_revision_date"),
        "revision_date": rev_date,
        "effective_date": eff_date,
        "managing_department": doc_data["metadata"].get("managing_department"),
        "related_department": doc_data["metadata"].get("related_department"),
        "source_file": source_file,
        "source_url": source_url,
        "sha256": doc_data["sha256"],
        "page_count": doc_data["page_count"],
        "article_count": len(articles),
        "active_article_count": active_count,
        "deleted_article_count": deleted_count,
        "addenda_count": len(addenda),
        "appendix_count": len(appendices),
        "table_count": len(tables_structured),
    }

    return {
        "regulation": reg_meta,
        "articles": articles,
        "tables": tables_structured,
        "addenda": addenda,
        "appendices": appendices,
    }


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

    reg_ids = ["2-1-1", "2-1-2", "2-1-3", "2-1-4"]
    all_regs = []
    all_articles = []
    all_tables = []
    all_addenda = []
    all_appendices = []

    for rid in reg_ids:
        src = EXTRACTED_DIR / f"{rid}.json"
        if not src.exists():
            print(f"Missing extracted file: {src}")
            return 1
        doc_data = json.loads(src.read_text(encoding="utf-8"))
        parsed = parse_document(doc_data)
        all_regs.append(parsed["regulation"])
        all_articles.extend(parsed["articles"])
        all_tables.extend(parsed["tables"])
        all_addenda.extend(parsed["addenda"])
        all_appendices.extend(parsed["appendices"])

        r = parsed["regulation"]
        print(
            f"Parsed [{r['id']}] {r['regulation_name']} | "
            f"articles={r['article_count']} (active={r['active_article_count']}, deleted={r['deleted_article_count']}) | "
            f"addenda={r['addenda_count']} | appendices={r['appendix_count']} | "
            f"tables={r['table_count']} | effective={r['effective_date']}"
        )

    # Check duplicate IDs
    ids = [a["id"] for a in all_articles]
    dups = {x for x in ids if ids.count(x) > 1}
    if dups:
        print(f"WARNING: Duplicate article IDs detected: {sorted(dups)}")

    (PROCESSED_DIR / "parsed_regulations.json").write_text(
        json.dumps(all_regs, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (PROCESSED_DIR / "parsed_articles.json").write_text(
        json.dumps(all_articles, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (PROCESSED_DIR / "parsed_tables.json").write_text(
        json.dumps(all_tables, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (PROCESSED_DIR / "parsed_addenda.json").write_text(
        json.dumps(all_addenda, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (PROCESSED_DIR / "parsed_appendices.json").write_text(
        json.dumps(all_appendices, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        f"TOTAL: {len(all_articles)} articles "
        f"({sum(1 for a in all_articles if a['status'] == 'active')} active, "
        f"{sum(1 for a in all_articles if a['status'] == 'deleted')} deleted), "
        f"{len(all_tables)} tables, {len(all_addenda)} addenda, {len(all_appendices)} appendices."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
