"""
Phase 2b: Normalize parsed articles.
- Keeps original_text intact for verbatim provenance
- Produces clean display_text (strips <개정 ...> / [본조신설 ...] tags for readability & search)
- Extracts revision_dates history
- Extracts grounded conditions and exceptions directly from article text (no hallucination)
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
PROCESSED_DIR = ROOT_DIR / "data" / "processed"

REV_TAG_RE = re.compile(
    r"\s*<(?:개정|신설|삭제|번호개정|전문개정|제목개정|항전문개정)[^>]*>"
    r"|\s*\[(?:본조신설|본조삭제|전문개정|제목개정|번호개정|본장삭제|항전문개정)[^\]]*\]"
)
DATE_RE = re.compile(r"\d{4}\.\s*\d{1,2}\.\s*\d{1,2}\.?")
EXCEPTION_RE = re.compile(
    r"(?:다만|단)\s*,?\s*([^.\n]+(?:다|음|함)\.?)"
    r"|([^.\n]*(?:제외한다|불허한다|허가하지 아니한다|제한한다|할 수 없다|인정하지 아니한다|예외로 한다)\.?)"
)
CONDITION_RE = re.compile(
    r"([^.\n]*(?:이상|이하|이내|초과|미만|한하여|경우에|때에는|충족하여야|취득하여야|이수하여야|신청하여야)[^.\n]*\.?)"
)


def strip_rev_tags(text: str) -> str:
    cleaned = REV_TAG_RE.sub("", text)
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned)
    cleaned = re.sub(r"\n{2,}", "\n", cleaned)
    return cleaned.strip()


def extract_revision_dates(text: str) -> list[str]:
    tags = REV_TAG_RE.findall(text)
    dates: list[str] = []
    for tag in tags:
        for d in DATE_RE.findall(tag):
            parts = [int(x) for x in re.findall(r"\d+", d)]
            if len(parts) == 3:
                iso = f"{parts[0]:04d}-{parts[1]:02d}-{parts[2]:02d}"
                if iso not in dates:
                    dates.append(iso)
    return sorted(dates)


def extract_exceptions(display_text: str) -> list[str]:
    results: list[str] = []
    for m in EXCEPTION_RE.finditer(display_text):
        snippet = (m.group(1) or m.group(2) or "").strip()
        if m.group(1):
            snippet = "다만, " + snippet
        snippet = re.sub(r"^[①-⑳\d\.\s]+", "", snippet).strip()
        if 8 <= len(snippet) <= 220 and snippet not in results:
            results.append(snippet)
        if len(results) >= 5:
            break
    return results


def extract_conditions(display_text: str) -> list[str]:
    results: list[str] = []
    for m in CONDITION_RE.finditer(display_text):
        snippet = m.group(1).strip()
        snippet = re.sub(r"^[①-⑳\d\.\s]+", "", snippet).strip()
        if (
            10 <= len(snippet) <= 220
            and not snippet.startswith(("다만", "단,"))
            and snippet not in results
        ):
            results.append(snippet)
        if len(results) >= 5:
            break
    return results


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    src = PROCESSED_DIR / "parsed_articles.json"
    articles: list[dict[str, Any]] = json.loads(src.read_text(encoding="utf-8"))

    normalized: list[dict[str, Any]] = []
    for a in articles:
        disp = strip_rev_tags(a["clean_text"])
        rev_hist = extract_revision_dates(a["original_text"])
        is_active = a["status"] == "active"

        norm_paragraphs = []
        for p in a.get("paragraphs", []):
            norm_paragraphs.append(
                {
                    "number": p["number"],
                    "symbol": p["symbol"],
                    "text": strip_rev_tags(p["text"]),
                    "items": [
                        {"number": it["number"], "text": strip_rev_tags(it["text"])}
                        for it in p.get("items", [])
                    ],
                }
            )

        rec = {
            **a,
            "display_text": disp,
            "paragraphs": norm_paragraphs,
            "revision_history": rev_hist,
            "conditions": extract_conditions(disp) if is_active else [],
            "exceptions": extract_exceptions(disp) if is_active else [],
        }
        normalized.append(rec)

    out_path = PROCESSED_DIR / "normalized_articles.json"
    out_path.write_text(json.dumps(normalized, ensure_ascii=False, indent=2), encoding="utf-8")
    active = [x for x in normalized if x["status"] == "active"]
    with_cond = sum(1 for x in active if x["conditions"])
    with_exc = sum(1 for x in active if x["exceptions"])
    print(
        f"Normalized {len(normalized)} articles ({len(active)} active). "
        f"Auto-extracted conditions: {with_cond}, exceptions: {with_exc}."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
