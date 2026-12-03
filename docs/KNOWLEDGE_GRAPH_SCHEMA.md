# DKU Rule Finder — Regulation Knowledge Graph Schema

작성일: 2026-12-03  
생성 스크립트: `scripts/build_knowledge_graph.py`  
정적 산출물: `public/knowledge/knowledge_graph.json` (702.0 KB, Neo4j/외부 DB 미사용)  
런타임 엔진: `src/services/retrieval/knowledgeGraph.ts`

---

## 1. 그래프 규모 요약 (실측)

- **총 노드 수**: **673개**
- **총 엣지 수**: **1,474개** (`official`: **1,348개** / `semantic`: **126개**)

### 1.1 노드 유형 (`nodes_by_type`)

| Node Type | 개수 | ID 규칙 | 설명 |
| --- | ---: | --- | --- |
| `regulation` | 4 | `REG-2-1-1` ~ `REG-2-1-4` | 단국대학교 공식 규정 4종 (학칙, 학칙 시행세칙, 대학원 학칙, 대학원 학칙 시행세칙) |
| `article` | 285 | `DKU-2-1-*-ARTICLE-*` | 유효(active) 학칙 조항 (삭제 조항 29건 제외) |
| `system` | 15 | `SYS-*` | 핵심 학사 제도 (재수강, 학기재수강, 학점포기, 휴학, 복학, 졸업유예, 조기졸업, 다전공, 전과, 학사경고·제적, 출석·성적, 유고결석, 수강학점, 졸업요건, 논문심사) |
| `audience` | 2 | `AUD-undergraduate`, `AUD-graduate` | 적용 대상 과정 (학부 / 대학원) |
| `condition` | 185 | `COND-<articleId>-<n>` | 조항에서 추출된 핵심 신청 조건 |
| `exception` | 159 | `EXC-<articleId>-<n>` | 조항에서 추출된 핵심 예외사항 (의·치·약대 제외, 해병대군사학과, 졸업유예 불가 등) |
| `campus_service` | 23 | `DKU-LIFE-*` | 공식 대학생활 정보·혜택·행정 가이드 (`life_items.json`) |

### 1.2 관계 유형 (`edges_by_type`)

| Edge Type | 개수 | Relation Class | 생성 방식 (`generation_method`) | 검수 상태 (`review_status`) | 설명 |
| --- | ---: | --- | --- | --- | --- |
| `official_reference` | 60 | `official` | `regex_article_parser` | `auto_verified` | 조항 원문 내 명시적 타 조항 인용 |
| `implemented_by` | 613 | `official` | `regulation_pair_matcher`, `domain_curated` | `auto_verified` / `curated` | 학칙 ↔ 시행세칙 구체화 관계 |
| `applies_to` | 285 | `official` | `document_metadata` | `auto_verified` | 조항 → 적용 대상 과정 |
| `exception_of` | 159 | `official` | `article_exception_extractor` | `auto_verified` | 예외사항 → 해당 조항 |
| `related_service` | 46 | `official` | `life_item_mapping` | `curated` | 조항 ↔ 교내 신청/안내 서비스 |
| `same_system` | 303 | `official` / `semantic` | `article_condition_extractor`, `topic_taxonomy_rule` | `auto_verified` / `curated` | 동일 학사 제도 소속 조항·조건 |
| `comparable_with` | 8 | `semantic` | `domain_curated` | `curated` | 비교 가능한 제도 쌍 (예: 재수강 ↔ 학점포기, 휴학 ↔ 졸업유예) |

---

## 2. JSON 스키마 예시

```json
{
  "id": "E-00042",
  "source": "DKU-2-1-1-ARTICLE-21",
  "target": "DKU-2-1-2-ARTICLE-15",
  "type": "implemented_by",
  "relation_class": "official",
  "provenance": "학부 휴학 학칙 ↔ 휴학기간 및 휴학횟수 시행세칙",
  "generation_method": "domain_curated",
  "review_status": "curated",
  "weight": 1.0
}
```

---

## 3. 안전 탐색 가드레일 (`RegulationKnowledgeGraph.expandCandidates`)

1. **무한 반복 방지**: `visited` 집합으로 이미 방문한 노드 재탐색 차단.
2. **깊이 및 후보 상한**: `maxDepth = 1` 하드캡, `seedCount <= 2`, `maxAddedCandidates <= 2`.
3. **공식 관계 전용 확장**: 검색 후보 확장 시 `relation_class === 'official'`인 `implemented_by` 및 `official_reference` 엣지만 사용 (`semantic` 엣지에 의한 무관 조항 확산 차단).
4. **Top-3 순위 보호**: 확장된 후보는 Top-3 직접 검색 결과 하단(`anchorScore * 0.96` 이하)에만 배치해 Top-1/Top-3 정밀도를 훼손하지 않습니다.
