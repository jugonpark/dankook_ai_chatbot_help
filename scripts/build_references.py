"""
Phase 3a: Build typed cross-reference graph across the 4 official regulations.

Reference categories (strictly separated):
1. direct_reference   : Explicit article citations in official text (e.g. '학칙 제31조', '제10조제2항')
2. regulation_pair    : Thematic link between 학칙(2-1-1)↔시행세칙(2-1-2) or 대학원학칙(2-1-3)↔시행세칙(2-1-4)
3. same_topic         : Same-audience related articles sharing core academic domain tags
4. external_unresolved: Citations to external laws/regulations not present in the 4 source PDFs
"""

from __future__ import annotations

import json
import re
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
PROCESSED_DIR = ROOT_DIR / "data" / "processed"

# Explicit citation patterns: optional regulation prefix + 제N조(의M)
DIRECT_REF_RE = re.compile(
    r"(?:(대학원\s*학칙\s*시행세칙|대학원\s*학칙|학칙\s*시행세칙|시행세칙|세칙|학칙)\s*)?"
    r"제\s*(\d+)\s*조(?:\s*의\s*(\d+))?"
)

# External laws/regulations inside Korean corner brackets ｢...｣ or 「...」
EXT_REG_RE = re.compile(r"[｢「『]([^｣」』]{2,40})[｣」』]")

PAIR_MAP = {
    "2-1-1": "2-1-2",
    "2-1-2": "2-1-1",
    "2-1-3": "2-1-4",
    "2-1-4": "2-1-3",
}

TOPIC_RULES: dict[str, list[str]] = {
    "수강신청": ["수강신청", "수강학점", "초과신청", "폐강", "수강정정"],
    "재수강": ["재수강", "학기재수강"],
    "학점포기": ["학점포기"],
    "출석_결석": ["출석", "결석", "유고결석", "시험자격"],
    "성적_평가": ["성적", "평점평균", "과락", "상대평가", "절대평가"],
    "학사경고_제적": ["학사경고", "제적", "유급", "자퇴"],
    "휴학_복학": ["휴학", "복학", "연구휴학"],
    "전부과": ["전부(과)", "전과", "전공변경"],
    "다전공": ["다전공", "복수전공", "부전공", "연계전공", "융합전공"],
    "졸업_유예": ["졸업요건", "학사학위취득", "유예", "졸업논문", "조기졸업", "졸업인증"],
    "등록_등록금": ["등록금", "등록절차", "수업연한 초과"],
    "대학원_취득학점": ["취득학점", "보충과목", "연구지도학점", "연계과정"],
    "대학원_논문_시험": ["학위청구논문", "자격시험", "외국어시험", "종합시험", "논문심사", "지도교수"],
}


def resolve_target_reg(source_reg: str, prefix: str | None) -> str:
    if not prefix:
        return source_reg
    p = re.sub(r"\s+", "", prefix)
    if p == "대학원학칙시행세칙":
        return "2-1-4"
    if p == "대학원학칙":
        return "2-1-3"
    if p == "학칙시행세칙":
        return "2-1-2"
    if p in ("시행세칙", "세칙"):
        return "2-1-4" if source_reg in ("2-1-3", "2-1-4") else "2-1-2"
    if p == "학칙":
        return "2-1-3" if source_reg in ("2-1-3", "2-1-4") else "2-1-1"
    return source_reg


def infer_topics(article: dict[str, Any]) -> list[str]:
    text = f"{article.get('chapter', '')} {article.get('article_title', '')} {article.get('display_text', '')[:300]}"
    topics: list[str] = []
    for topic, kws in TOPIC_RULES.items():
        if any(k in text for k in kws):
            topics.append(topic)
    return topics


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    articles: list[dict[str, Any]] = json.loads(
        (PROCESSED_DIR / "normalized_articles.json").read_text(encoding="utf-8")
    )

    by_id = {a["id"]: a for a in articles}
    active_ids = {a["id"] for a in articles if a["status"] == "active"}
    article_topics: dict[str, list[str]] = {}
    topic_index: dict[tuple[str, str], list[str]] = defaultdict(list)

    for a in articles:
        if a["status"] != "active":
            continue
        topics = infer_topics(a)
        article_topics[a["id"]] = topics
        for t in topics:
            topic_index[(a["regulation_id"], t)].append(a["id"])

    edges: list[dict[str, Any]] = []
    per_article_refs: dict[str, list[dict[str, str]]] = defaultdict(list)
    per_article_ext: dict[str, list[str]] = defaultdict(list)

    for a in articles:
        if a["status"] != "active":
            continue
        src_id = a["id"]
        src_reg = a["regulation_id"]
        text = a["display_text"]

        # 1. Direct references
        seen_targets: set[str] = set()
        for m in DIRECT_REF_RE.finditer(text):
            prefix, num, branch = m.group(1), m.group(2), m.group(3)
            target_reg = resolve_target_reg(src_reg, prefix)
            suffix = f"{num}-{branch}" if branch else num
            target_id = f"DKU-{target_reg}-ARTICLE-{suffix}"
            if target_id == src_id:
                continue
            if target_id in active_ids and target_id not in seen_targets:
                seen_targets.add(target_id)
                rel = {
                    "target_id": target_id,
                    "type": "direct_reference",
                    "label": f"{by_id[target_id]['regulation_name']} {by_id[target_id]['article_number']}({by_id[target_id]['article_title']})",
                    "basis": "official_text_citation",
                }
                per_article_refs[src_id].append(rel)
                edges.append({"source_id": src_id, **rel})

        # 2. Regulation pair links (학칙 <-> 시행세칙 sharing the same topic)
        pair_reg = PAIR_MAP[src_reg]
        pair_candidates: list[str] = []
        for t in article_topics.get(src_id, []):
            for cid in topic_index.get((pair_reg, t), []):
                if cid not in seen_targets and cid not in pair_candidates:
                    pair_candidates.append(cid)
        for cid in pair_candidates[:4]:
            seen_targets.add(cid)
            rel = {
                "target_id": cid,
                "type": "regulation_pair",
                "label": f"{by_id[cid]['regulation_name']} {by_id[cid]['article_number']}({by_id[cid]['article_title']})",
                "basis": "topic_alignment_between_parent_and_enforcement_rule",
            }
            per_article_refs[src_id].append(rel)
            edges.append({"source_id": src_id, **rel})

        # 3. Same-topic links within same regulation (cap at 3)
        same_candidates: list[str] = []
        for t in article_topics.get(src_id, []):
            for cid in topic_index.get((src_reg, t), []):
                if cid != src_id and cid not in seen_targets and cid not in same_candidates:
                    same_candidates.append(cid)
        for cid in same_candidates[:3]:
            seen_targets.add(cid)
            rel = {
                "target_id": cid,
                "type": "same_topic",
                "label": f"{by_id[cid]['regulation_name']} {by_id[cid]['article_number']}({by_id[cid]['article_title']})",
                "basis": "shared_academic_topic",
            }
            per_article_refs[src_id].append(rel)
            edges.append({"source_id": src_id, **rel})

        # 4. External unresolved references
        ext_seen: set[str] = set()
        for em in EXT_REG_RE.finditer(text):
            name = em.group(1).strip()
            if name in ("학칙", "대학원 학칙", "학칙 시행세칙", "대학원 학칙 시행세칙"):
                continue
            if name not in ext_seen:
                ext_seen.add(name)
                per_article_ext[src_id].append(name)

    out = {
        "total_edges": len(edges),
        "direct_reference_count": sum(1 for e in edges if e["type"] == "direct_reference"),
        "regulation_pair_count": sum(1 for e in edges if e["type"] == "regulation_pair"),
        "same_topic_count": sum(1 for e in edges if e["type"] == "same_topic"),
        "articles_with_external_refs": len(per_article_ext),
        "by_article": dict(per_article_refs),
        "external_by_article": dict(per_article_ext),
        "topics_by_article": article_topics,
    }

    (PROCESSED_DIR / "references.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        f"Built reference graph: {out['total_edges']} edges "
        f"(direct={out['direct_reference_count']}, pair={out['regulation_pair_count']}, "
        f"same_topic={out['same_topic_count']}), external_refs_articles={out['articles_with_external_refs']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
