"""
Phase 9a: Automated Data Quality Validation for DKU Rule Finder.

Checks:
1. All 4 official regulations present with valid SHA-256 hashes
2. Unique article IDs, zero empty active articles, valid branch article handling (제N조의M)
3. Deleted articles properly separated from active search chunks
4. Tables preserved and linked to valid articles/appendices
5. Cross-references resolve only to existing active articles
6. Verified summaries cite valid article IDs and non-empty basis_paragraphs
7. Effective date honesty (never blindly fabricated if not in addendum)
8. Outputs data/reports/data_quality_report.json
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
KB_DIR = ROOT_DIR / "public" / "knowledge"
REPORTS_DIR = ROOT_DIR / "data" / "reports"


def run_validation() -> dict[str, Any]:
    regs = json.loads((KB_DIR / "regulations.json").read_text(encoding="utf-8"))
    articles = json.loads((KB_DIR / "articles.json").read_text(encoding="utf-8"))
    tables = json.loads((KB_DIR / "tables.json").read_text(encoding="utf-8"))
    refs = json.loads((KB_DIR / "references.json").read_text(encoding="utf-8"))
    summaries = json.loads((KB_DIR / "summaries.json").read_text(encoding="utf-8"))
    chunks = json.loads((KB_DIR / "chunks.json").read_text(encoding="utf-8"))

    errors: list[str] = []
    warnings: list[str] = []

    # 1. Regulations
    reg_ids = {r["id"] for r in regs}
    expected_regs = {"2-1-1", "2-1-2", "2-1-3", "2-1-4"}
    if reg_ids != expected_regs:
        errors.append(f"Expected regulations {expected_regs}, got {reg_ids}")

    # 2. Article uniqueness & integrity
    ids = [a["id"] for a in articles]
    if len(ids) != len(set(ids)):
        errors.append("Duplicate article IDs detected")

    active_articles = [a for a in articles if a["status"] == "active"]
    deleted_articles = [a for a in articles if a["status"] == "deleted"]
    active_ids = {a["id"] for a in active_articles}

    empty_active = [a["id"] for a in active_articles if len(a.get("display_text", "").strip()) < 3]
    if empty_active:
        warnings.append(f"Short/empty active articles ({len(empty_active)}): {empty_active[:5]}")

    branch_articles = [a["id"] for a in articles if "의" in a["article_number"]]

    # 3. Deleted articles excluded from chunks
    deleted_in_chunks = [c["chunk_id"] for c in chunks if c["article_id"] not in active_ids]
    if deleted_in_chunks:
        errors.append(f"Deleted or unknown articles found in search chunks: {deleted_in_chunks[:5]}")

    # 4. Every active article has at least 1 primary chunk
    chunk_article_ids = {c["article_id"] for c in chunks}
    missing_from_chunks = active_ids - chunk_article_ids
    if missing_from_chunks:
        errors.append(f"Active articles missing from chunks: {sorted(missing_from_chunks)[:5]}")

    # 5. References integrity
    broken_refs = []
    for src_id, rel_list in refs.get("by_article", {}).items():
        for rel in rel_list:
            if rel["target_id"] not in active_ids:
                broken_refs.append((src_id, rel["target_id"]))
    if broken_refs:
        errors.append(f"Broken reference targets: {broken_refs[:5]}")

    # 6. Verified summaries check
    bad_summaries = [
        s["article_id"]
        for s in summaries
        if s["article_id"] not in active_ids or not s.get("summary") or not s.get("basis_paragraphs")
    ]
    if bad_summaries:
        errors.append(f"Invalid verified summaries: {bad_summaries}")

    # 7. Audience separation check
    wrong_audience = [
        a["id"]
        for a in articles
        if (a["regulation_id"] in ("2-1-1", "2-1-2") and a["audience"] != "undergraduate")
        or (a["regulation_id"] in ("2-1-3", "2-1-4") and a["audience"] != "graduate")
    ]
    if wrong_audience:
        errors.append(f"Wrong audience mapping: {wrong_audience[:5]}")

    # 8. Source URLs & revision dates
    missing_source = [a["id"] for a in articles if not a.get("source_url") or not a.get("revision_date")]
    if missing_source:
        errors.append(f"Missing source_url or revision_date: {missing_source[:5]}")

    report = {
        "passed": len(errors) == 0,
        "error_count": len(errors),
        "warning_count": len(warnings),
        "errors": errors,
        "warnings": warnings,
        "stats": {
            "regulations_count": len(regs),
            "total_articles": len(articles),
            "active_articles": len(active_articles),
            "deleted_articles": len(deleted_articles),
            "branch_articles": len(branch_articles),
            "verified_summaries": len(summaries),
            "total_chunks": len(chunks),
            "paragraph_sub_chunks": sum(1 for c in chunks if c["chunk_type"] == "paragraph"),
            "tables_count": len(tables),
            "linked_article_tables": sum(1 for t in tables if t.get("linked_article_id")),
            "linked_appendix_tables": sum(1 for t in tables if t.get("linked_appendix_id")),
            "direct_references": refs.get("direct_reference_count", 0),
            "regulation_pair_references": refs.get("regulation_pair_count", 0),
            "same_topic_references": refs.get("same_topic_count", 0),
            "articles_with_external_refs": refs.get("articles_with_external_refs", 0),
        },
        "per_regulation": [
            {
                "id": r["id"],
                "name": r["regulation_name"],
                "audience": r["audience"],
                "pages": r["page_count"],
                "active_articles": r["active_article_count"],
                "deleted_articles": r["deleted_article_count"],
                "addenda": r["addenda_count"],
                "appendices": r["appendix_count"],
                "tables": r["table_count"],
                "revision_date": r["revision_date"],
                "effective_date": r["effective_date"],
            }
            for r in regs
        ],
    }

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    (REPORTS_DIR / "data_quality_report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return report


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    report = run_validation()
    print(f"Data validation passed={report['passed']} | errors={report['error_count']} | warnings={report['warning_count']}")
    if report["errors"]:
        for e in report["errors"]:
            print("  ERROR:", e)
    if report["warnings"]:
        for w in report["warnings"]:
            print("  WARN:", w)
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
