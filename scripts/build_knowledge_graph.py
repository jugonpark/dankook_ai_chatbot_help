"""Build lightweight JSON Regulation Knowledge Graph from official DKU articles & life items.

No Neo4j or external graph DB required — outputs static public/knowledge/knowledge_graph.json.
Distinguishes official vs semantic edges and records provenance, generation_method, and review_status.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KB_DIR = ROOT / "public" / "knowledge"
OUT_PATH = KB_DIR / "knowledge_graph.json"

SYSTEM_TAXONOMY: list[tuple[str, str, str, list[str]]] = [
    ("SYS-RETAKE", "동일과목 재수강", "undergraduate", ["재수강", "동일과목"]),
    ("SYS-SEM-RETAKE", "학기재수강", "undergraduate", ["학기재수강"]),
    ("SYS-WAIVER", "학점포기", "undergraduate", ["학점포기"]),
    ("SYS-LEAVE", "휴학", "all", ["휴학", "입대휴학", "육아휴학", "창업휴학"]),
    ("SYS-RETURN", "복학", "all", ["복학"]),
    ("SYS-DEFERRAL", "학사학위취득유예", "undergraduate", ["취득유예", "졸업유예"]),
    ("SYS-EARLY-GRAD", "조기졸업", "undergraduate", ["조기졸업"]),
    ("SYS-MULTI-MAJOR", "다전공·복수전공·부전공", "undergraduate", ["다전공", "복수전공", "부전공"]),
    ("SYS-TRANSFER", "전부(과) / 전과", "undergraduate", ["전부(과)", "전과"]),
    ("SYS-PROBATION", "학사경고·제적", "all", ["학사경고", "제적"]),
    ("SYS-ATTENDANCE", "출석·시험자격·성적평가", "all", ["시험자격", "출결", "성적평균", "성적평가"]),
    ("SYS-EXCUSED", "유고결석", "undergraduate", ["유고결석"]),
    ("SYS-CREDITS", "학기당 수강·취득학점", "all", ["수강학점", "취득학점", "학점이월"]),
    ("SYS-GRADUATION", "졸업요건·수료·학위수여", "all", ["졸업요건", "수료학점", "학위수여"]),
    ("SYS-THESIS", "학위논문·논문심사", "all", ["논문심사", "논문지도", "학위논문"]),
]

COMPARABLE_SYSTEM_PAIRS: list[tuple[str, str, str]] = [
    ("SYS-RETAKE", "SYS-WAIVER", "동일과목 재수강 vs 학점포기"),
    ("SYS-RETAKE", "SYS-SEM-RETAKE", "동일과목 재수강 vs 학기재수강"),
    ("SYS-LEAVE", "SYS-DEFERRAL", "휴학 vs 학사학위취득유예"),
    ("SYS-EARLY-GRAD", "SYS-GRADUATION", "조기졸업 vs 일반 졸업요건"),
]

# Explicit curated official 학칙 <-> 시행세칙 pairs for key student systems where cross-ref text is implicit
CURATED_IMPLEMENTED_BY_PAIRS: list[tuple[str, str, str]] = [
    ("DKU-2-1-1-ARTICLE-31-2", "DKU-2-1-2-ARTICLE-4", "수강신청학점이월제 ↔ 학기당 수강학점 시행세칙"),
    ("DKU-2-1-1-ARTICLE-46", "DKU-2-1-2-ARTICLE-32", "다전공 학칙 ↔ 다전공 학위수여 시행세칙"),
    ("DKU-2-1-3-ARTICLE-40", "DKU-2-1-4-ARTICLE-19", "대학원 논문심사 학칙 ↔ 논문심사위원 시행세칙"),
    ("DKU-2-1-1-ARTICLE-21", "DKU-2-1-2-ARTICLE-15", "학부 휴학 학칙 ↔ 휴학기간 및 휴학횟수 시행세칙"),
    ("DKU-2-1-1-ARTICLE-33", "DKU-2-1-2-ARTICLE-12", "시험자격·평가 학칙 ↔ 성적평균 및 분포와 평가 시행세칙"),
    ("DKU-2-1-1-ARTICLE-33", "DKU-2-1-2-ARTICLE-12-2", "시험자격·평가 학칙 ↔ 유고결석자 출석인정 시행세칙"),
    ("DKU-2-1-1-ARTICLE-47", "DKU-2-1-2-ARTICLE-40", "졸업요건 학칙 ↔ 조기졸업 신청자격 시행세칙"),
    ("DKU-2-1-1-ARTICLE-19-2", "DKU-2-1-2-ARTICLE-25", "전부(과) 이수과목 학칙 ↔ 전과 과목이수 시행세칙"),
]


def build_graph() -> dict:
    regulations = json.loads((KB_DIR / "regulations.json").read_text(encoding="utf-8"))
    articles = json.loads((KB_DIR / "articles.json").read_text(encoding="utf-8"))
    life_items = json.loads((KB_DIR / "life_items.json").read_text(encoding="utf-8"))

    active_articles = [a for a in articles if a.get("status") == "active"]
    active_ids = {a["id"] for a in active_articles}

    nodes: list[dict] = []
    edges: list[dict] = []
    edge_keys: set[tuple[str, str, str]] = set()

    def add_edge(
        source: str,
        target: str,
        etype: str,
        relation_class: str,
        provenance: str,
        generation_method: str,
        review_status: str,
        weight: float = 1.0,
    ) -> None:
        key = (source, target, etype)
        if source == target or key in edge_keys:
            return
        edge_keys.add(key)
        edges.append(
            {
                "id": f"E-{len(edges) + 1:05d}",
                "source": source,
                "target": target,
                "type": etype,
                "relation_class": relation_class,
                "provenance": provenance,
                "generation_method": generation_method,
                "review_status": review_status,
                "weight": weight,
            }
        )

    # 1. Audience nodes
    nodes.append({"id": "AUD-undergraduate", "type": "audience", "label": "학부생 (학사과정)"})
    nodes.append({"id": "AUD-graduate", "type": "audience", "label": "대학원생 (석사·박사·통합과정)"})

    # 2. Regulation nodes
    for reg in regulations:
        nodes.append(
            {
                "id": f"REG-{reg['id']}",
                "type": "regulation",
                "label": reg["regulation_name"],
                "audience": reg["audience"],
                "revision_date": reg.get("revision_date"),
            }
        )

    # 3. Academic system nodes
    for sys_id, sys_label, sys_aud, sys_kws in SYSTEM_TAXONOMY:
        nodes.append(
            {
                "id": sys_id,
                "type": "system",
                "label": sys_label,
                "audience": sys_aud,
                "keywords": sys_kws,
            }
        )

    for s1, s2, basis in COMPARABLE_SYSTEM_PAIRS:
        add_edge(s1, s2, "comparable_with", "semantic", basis, "domain_curated", "curated", 0.9)
        add_edge(s2, s1, "comparable_with", "semantic", basis, "domain_curated", "curated", 0.9)

    # 4. Article, condition, and exception nodes + official edges
    for art in active_articles:
        aid = art["id"]
        nodes.append(
            {
                "id": aid,
                "type": "article",
                "label": f"{art['regulation_name']} {art['article_number']}({art['article_title']})",
                "regulation_id": art["regulation_id"],
                "audience": art["audience"],
                "chapter": art.get("chapter"),
            }
        )
        add_edge(
            aid,
            f"AUD-{art['audience']}",
            "applies_to",
            "official",
            art["regulation_id"],
            "document_metadata",
            "auto_verified",
            1.0,
        )

        # Official parsed cross-references
        for rel in art.get("related_articles", []):
            target_id = rel.get("target_id")
            if target_id not in active_ids:
                continue
            rtype = rel.get("type")
            basis = rel.get("basis", art["regulation_id"])
            if rtype == "direct_reference":
                add_edge(
                    aid,
                    target_id,
                    "official_reference",
                    "official",
                    basis,
                    "regex_article_parser",
                    "auto_verified",
                    1.0,
                )
            elif rtype == "regulation_pair":
                add_edge(
                    aid,
                    target_id,
                    "implemented_by",
                    "official",
                    basis,
                    "regulation_pair_matcher",
                    "auto_verified",
                    0.95,
                )

        # Conditions & Exceptions nodes (compact, capped to avoid bloat)
        for c_idx, cond in enumerate(art.get("conditions", [])[:2], start=1):
            cid = f"COND-{aid}-{c_idx}"
            nodes.append({"id": cid, "type": "condition", "label": cond[:120], "article_id": aid})
            add_edge(
                cid,
                aid,
                "same_system",
                "official",
                f"{art['regulation_id']} {art['article_number']}",
                "article_condition_extractor",
                "auto_verified",
                0.85,
            )

        for e_idx, exc in enumerate(art.get("exceptions", [])[:2], start=1):
            eid = f"EXC-{aid}-{e_idx}"
            nodes.append({"id": eid, "type": "exception", "label": exc[:120], "article_id": aid})
            add_edge(
                eid,
                aid,
                "exception_of",
                "official",
                f"{art['regulation_id']} {art['article_number']}",
                "article_exception_extractor",
                "auto_verified",
                1.0,
            )

        # Map article to academic systems
        title_and_kw = f"{art['article_title']} {' '.join(art.get('keywords', []))}"
        for sys_id, _sys_label, sys_aud, sys_kws in SYSTEM_TAXONOMY:
            if sys_aud != "all" and sys_aud != art["audience"]:
                continue
            if any(re.search(re.escape(kw), title_and_kw) for kw in sys_kws):
                add_edge(
                    aid,
                    sys_id,
                    "same_system",
                    "semantic",
                    f"title/keyword match ({art['article_title']})",
                    "topic_taxonomy_rule",
                    "curated",
                    0.8,
                )

    # 5. Curated official 학칙 <-> 시행세칙 implementing pairs (bidirectional)
    for src, dst, basis in CURATED_IMPLEMENTED_BY_PAIRS:
        if src in active_ids and dst in active_ids:
            add_edge(src, dst, "implemented_by", "official", basis, "domain_curated", "curated", 1.0)
            add_edge(dst, src, "implemented_by", "official", basis, "domain_curated", "curated", 1.0)

    # 6. Campus service / life_items nodes & edges
    for item in life_items:
        lid = item["id"]
        nodes.append(
            {
                "id": lid,
                "type": "campus_service",
                "label": item["title"],
                "service_type": item["type"],
                "department": item.get("department", ""),
            }
        )
        for rid in item.get("related_ids", []):
            if rid in active_ids:
                add_edge(
                    rid,
                    lid,
                    "related_service",
                    "official",
                    item.get("source_url", "DKU official"),
                    "life_item_mapping",
                    "curated",
                    0.95,
                )
                add_edge(
                    lid,
                    rid,
                    "related_service",
                    "official",
                    item.get("source_url", "DKU official"),
                    "life_item_mapping",
                    "curated",
                    0.95,
                )

    # Summary stats
    node_counts: dict[str, int] = {}
    for n in nodes:
        node_counts[n["type"]] = node_counts.get(n["type"], 0) + 1
    edge_counts: dict[str, int] = {}
    class_counts: dict[str, int] = {}
    for e in edges:
        edge_counts[e["type"]] = edge_counts.get(e["type"], 0) + 1
        class_counts[e["relation_class"]] = class_counts.get(e["relation_class"], 0) + 1

    graph = {
        "schema_version": "1.0.0",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "stats": {
            "total_nodes": len(nodes),
            "total_edges": len(edges),
            "nodes_by_type": node_counts,
            "edges_by_type": edge_counts,
            "edges_by_class": class_counts,
        },
        "nodes": nodes,
        "edges": edges,
    }

    OUT_PATH.write_text(json.dumps(graph, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {OUT_PATH} ({OUT_PATH.stat().st_size / 1024:.1f} KB)")
    print("Stats:", json.dumps(graph["stats"], ensure_ascii=False, indent=2))
    return graph


if __name__ == "__main__":
    build_graph()
