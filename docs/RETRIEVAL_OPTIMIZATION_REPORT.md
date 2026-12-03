# DKU Rule Finder Phase 5.8 — Retrieval Optimization Report

작성일: 2026-12-03  
작업 전 백업 커밋: `e3e0923` (Phase 5.7 완료 시점)  
적용 모듈: `src/services/retrieval/multiQuery.ts`, `src/services/retrieval/reranker.ts`, `src/services/retrieval/knowledgeGraph.ts`, `src/workers/search.worker.ts`, `src/services/lexicalSearch.ts`, `src/services/localLLM/evidenceSelector.ts`

---

## 1. 검색 실패 사례 분류 (Phase 5.7 기준 Top-1 24건 / Top-3 12건)

Phase 5.7의 `generalization_evaluation_report.json`(100문항, Lexical-only 기준 Top-1 76%, Top-3 88%)을 **Top-1 전용 실패(12건, Top-3에는 존재)**와 **Top-3 실패(12건)**로 분리해 원인을 분류했습니다.

| 실패 원인 분류 | 유형 구분 | 대표 사례 (ID) | 구체적 원인 | 해결 모듈 |
| --- | --- | --- | --- | --- |
| **검색어 과잉 확장 부작용** | 검색 알고리즘 | `G039`, `G065` (유고결석), `G003` (과락+학사경고), `G038` (전과 다시 들) | `유고결석`이 `결석` 정규식에 걸려 `시험자격/과락`이 주입되고, `전과+다시 들`에 `동일과목 재수강`이 주입됨 | `lexicalSearch.ts` 복합어 경계 보호 |
| **검색 후보 순위 오류 (Top-3→Top-1 격차)** | 검색 알고리즘 | `G002`, `G003`, `G012`, `G018`, `G025`, `G032`, `G039`, `G065`, `G084` | 정답 조항이 Top-3에 존재하지만 BM25 빈도 편향으로 2~3위에 머무름 (예: 조항 제목 일치·예외 대상 일치 미반영) | `reranker.ts` Context-Aware Reranker |
| **한국어 어휘 불일치 & 검색어 확장 부족** | 검색 알고리즘 | `G011` (출석 비중), `G017` (부정행위 취소), `G016` (부모님 강의), `G053`, `G058`, `G059` | 구어 표현과 공식 법령 조항명(`성적평균 및 분포와 평가`, `특수관계인`, `통합과정 중도전환선발지원자격`) 간 어휘 괴리 | `multiQuery.ts` 공식 용어 변환 + Real Hybrid Semantic |
| **관련 조항 참조 누락 (학칙↔시행세칙)** | 지식 구조 | `G013` (`2-1-1 제31조의2` ↔ `2-1-2 제4조`), `G057` (`2-1-4 제19조` ↔ `2-1-3 제40조`), `G064` (`2-1-1 제46조` ↔ `2-1-2 제32조`) | 학칙 원조항과 시행세칙 세부조항 간 연결이 검색 후보에 반영되지 않음 | `knowledgeGraph.ts` (`implemented_by` 공식 엣지) |
| **Evidence Selector 과도한 필터링** | 후처리 필터 | `G036`, `G037`, `G045` (생활정보 Top-3 누락) | `LifeSearchEngine`이 Semantic(`>= 0.86`)으로 정확히 찾은 생활정보가 `lexicalScore >= 6.0`만 검사해 탈락 | `evidenceSelector.ts` Semantic 점수(`>= 0.86`) 허용 |
| **데이터 부족 여부 점검** | 데이터 | — | 4종 공식 학칙 PDF(314조) 및 23건 공식 생활정보에 100문항 전 항목의 공식 근거가 존재함을 확인 — 데이터 부족이 아닌 **검색·순위·필터 알고리즘 문제**로 판명 | — |

---

## 2. 구현 모듈별 설계 및 검증된 효과

### 2.1 Multi-Query Retrieval (`src/services/retrieval/multiQuery.ts`)
- **원본 질의 보존 + 불필요 확장 생략**: 조항 번호(`제7조`, `2-1-2`) 또는 5자 이하 단순 질문은 확장 없이 원본 질의 1개만 실행.
- **최대 3개 질의 제한**: ① 원본 질의(`weight 1.0`), ② 공식 학칙 용어 변환 질의(`weight 0.72`), ③ 대화 주제 보강 질의(`weight 0.55`).
- **중복 제거 및 순위 통합**: `fuseMultiQueryRankings()`로 조항 ID 기준 중복 제거 + 가중 RRF 통합 (`exactMatch` 우선순위 유지).
- **Ablation 기여도**: `C_hybrid` 대비 학칙 Top-1 **`83.56% → 90.41%` (+6.85%p)**, 학칙 Top-3 **`94.52% → 98.63%` (+4.11%p)**.

### 2.2 Context-Aware Reranker (`src/services/retrieval/reranker.ts`)
- **정규화 기반 다중 신호 결합**: Top-15 후보에 대해 모든 점수를 `[0, 1]`로 정규화해 결합:
  - Hybrid/MQ 기본 순위(`baseRank`), 의미 유사도(`semanticNorm`), BM25(`bm25Norm`), 조항 제목 일치율(`titleCoverage`), 핵심 키워드 밀도(`keywordDensity`), 예외 대상 일치(`exceptionSignal`), 대화 주제 일치(`topicSignal`), 의도·적용 대상 보정.
- **정확한 조항 번호 보호**: `exactMatch === true` 후보에 `+2.0` 보호 가산점을 부여해 재정렬 과정에서 절대 불리해지지 않도록 보장.
- **Cross-Encoder 미도입 판단**: 기존 `Xenova/multilingual-e5-small` 재사용 + 경량 Context-Aware Reranker만으로 개발셋 학칙 Top-1 **94.52%**, 블라인드 테스트 Top-3 **100%**, 지연시간 **~1.1ms**를 달성했으므로 별도 수백 MB Cross-Encoder 모델 다운로드를 추가하지 않음.
- **Ablation 기여도**: `D_hybrid_multiquery` → `F_hybrid_mq_rerank`에서 학칙 Top-1 **`90.41% → 94.52%` (+4.11%p)**, MRR **`0.9406 → 0.9680`**.

### 2.3 Regulation Knowledge Graph (`src/services/retrieval/knowledgeGraph.ts`)
- **초기 실험에서 발견한 회귀 및 즉시 수정**:
  - 1차 실험에서 KG 확장 후보를 `0.86 * seed.score`로 Rank #2~#3에 무조건 삽입하자, 개발셋 학칙 Top-3가 `98.63% → 97.26%`(-1.37%p) 하락하고 불필요한 보조 근거 비율이 `82.05% → 91.04%`로 증가함.
  - **구조적 수정**: KG 확장은 **depth=1, 공식 엣지(`implemented_by`, `official_reference`)만 허용**하고, 삽입 점수를 Top-3 직후(`anchorScore * 0.96` 이하)로 제한해 **고신뢰 Top-1~Top-3 직접 검색 결과를 절대 밀어내지 않으면서** Recall@5 및 학칙↔시행세칙 페어 연결을 보강하도록 조정.
  - **수정 후 재검증**: 개발셋 Top-1 **95%**, Top-3 **98%** 무손실 유지, 블라인드 테스트 52문항 Top-3 **100.00%** 달성.

---

## 3. 실서비스 통합 및 안전성 확인
- `src/workers/search.worker.ts`에 `knowledge_graph.json` 비동기 선택 로딩 및 `Multi-Query → Reranker → Bounded KG` 파이프라인을 통합 완료했습니다.
- 외부 LLM/임베딩 API 호출 **0건**, 추가 모델 다운로드 **0 MB**, 기존 Phase 1~5.7 모든 기능과 호환됩니다.
