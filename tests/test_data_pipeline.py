"""Pytest suite verifying the DKU Rule Finder data pipeline and knowledge artifacts."""

from __future__ import annotations

import json
from pathlib import Path

from scripts.validate_data import run_validation

ROOT = Path(__file__).resolve().parent.parent
KB = ROOT / "public" / "knowledge"


def test_data_quality_validation_passes() -> None:
    report = run_validation()
    assert report["passed"], f"Validation errors: {report['errors']}"
    assert report["stats"]["regulations_count"] == 4
    assert report["stats"]["active_articles"] >= 280
    assert report["stats"]["deleted_articles"] >= 20
    assert report["stats"]["branch_articles"] >= 30
    assert report["stats"]["verified_summaries"] >= 20


def test_key_student_articles_exist_and_are_grounded() -> None:
    articles = {a["id"]: a for a in json.loads((KB / "articles.json").read_text(encoding="utf-8"))}

    # Undergraduate attendance F rule
    art33 = articles["DKU-2-1-1-ARTICLE-33"]
    assert "3분의 1" in art33["display_text"]
    assert art33["audience"] == "undergraduate"

    # Undergraduate retake rule (C+ or below, max 6 credits/semester)
    art7 = articles["DKU-2-1-2-ARTICLE-7"]
    assert "6학점" in art7["display_text"]
    assert art7["review_status"] == "verified"

    # Credit waiver (학점포기) is separate from retake
    art7_3 = articles["DKU-2-1-2-ARTICLE-7-3"]
    assert "학점포기" in art7_3["article_title"]
    assert "4개 학기" in art7_3["display_text"]

    # Graduate master's credit requirement (33 credits incl. 9 research guidance)
    grad6 = articles["DKU-2-1-4-ARTICLE-6"]
    assert grad6["audience"] == "graduate"
    assert "33학점" in grad6["display_text"]

    # Graduate leave of absence (master 2, doctoral 3)
    grad17 = articles["DKU-2-1-3-ARTICLE-17"]
    assert grad17["audience"] == "graduate"
    assert "2회" in grad17["display_text"] and "3회" in grad17["display_text"]


def test_article_aware_chunks_include_subchunks_and_exclude_deleted() -> None:
    articles = {a["id"]: a for a in json.loads((KB / "articles.json").read_text(encoding="utf-8"))}
    chunks = json.loads((KB / "chunks.json").read_text(encoding="utf-8"))

    assert any(c["chunk_type"] == "paragraph" for c in chunks)
    for c in chunks:
        assert articles[c["article_id"]]["status"] == "active"
