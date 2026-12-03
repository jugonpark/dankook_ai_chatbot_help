# PHASE2 PLAN — 단국대학교 통합 대학생활 지원 서비스 확장 계획

> **작성일**: 2026-12-03  
> **원칙**: Phase 1에서 완성된 학칙 검색 엔진·데이터·UI·테스트를 파괴하지 않고 **비파괴적(Non-destructive)**으로 확장합니다.

---

## 1. 기존 Phase 1 구현 분석 및 기준선(Baseline)

| 영역 | 현재 구현 | 기준 성능 / 상태 |
| --- | --- | --- |
| 학칙 지식 DB | `public/knowledge/articles.json` (314조: 현행 285, 삭제 29), `tables.json` (55), `chunks.json` (405) | Pytest 3/3 PASSED, 오류 0건 |
| 임베딩 | `public/knowledge/embeddings.bin` (607.5 KB, `Xenova/multilingual-e5-small` `q8`, 384d) | `dataset_version: 2026.09.30-de3e2673` |
| 검색 엔진 | `src/services/` (Lexical BM25+2-gram, Semantic Cosine, RRF, Confidence Gate, ResponseBuilder) + `search.worker.ts` | Vitest 8/8 PASSED; 60문항 Hybrid Top-1 **85.19%**, Top-3 **96.30%**, MRR **0.9093**, 거절률 **100%** |
| 프론트엔드 | `App.tsx`, `ChatPage`, `ExplorePage`, `AboutPage`, `Header`, `AnswerCard`, `ArticleModal` | `tsc -b && vite build` PASSED (278 KB JS) |

---

## 2. Phase 2 확장 설계

### A. 추가 지식 데이터 스키마 (`public/knowledge/life_items.json`)
기존 `articles.json`(공식 규정 `type: "regulation"`)은 **전혀 수정하지 않고 그대로 유지**하며, 대학생활 지원 정보는 별도 정적 파일 `public/knowledge/life_items.json`과 `public/knowledge/life_embeddings.bin`으로 분리합니다.

지원 유형(`LifeItemType`):
- `academic_guide`: 학사행정 신청 가이드 (휴학·복학·전과·다전공·학점포기·졸업유예·유고결석·인터넷 증명발급)
- `student_benefit`: 학생 지원 혜택 (MS 365, MATLAB/Simulink, SPSS, 웹메일/IT4U, 졸업생 맞춤정보)
- `campus_service`: 교내 서비스 (인터넷 증명발급 `icert`, 포털/웹정보시스템, 도서관/CS경영센터)
- `scholarship`: 교내·국가 장학금 제도 (범정·혜당, 성적우수, 성적향상, 근로·봉사·복지·DKU 마일리지·국가장학금)
- `career`: 취업 및 진로 (대학일자리플러스센터, 1:1 컨설팅, 추천채용, 취업 프로그램)
- `extracurricular`: 비교과 프로그램 (영웅스토리, 자율학습·AX-EL 클럽, DKU 마일리지)
- `academic_event`: 공식 학사일정 (2026~2027학년도 주요 일정, D-Day 및 `.ics` 내보내기 지원)
- `graduation`: 졸업 관련 정보 (졸업·수료·학사학위취득유예·초과학기 비교, 졸업자가진단 안내)

필수 메타데이터 필드 (Section 9 준수):
`id`, `type`, `title`, `summary`, `audience`, `campus`, `cost`, `post_graduation_available`, `department`, `conditions`, `exceptions`, `required_documents`, `application_steps`, `source_url`, `effective_date`, `collected_at`, `last_verified_at`, `expires_at`, `review_status`, `related_ids`, `keywords`, `synonyms`, `event_date` (학사일정용).

추가 정적 파일:
- `public/knowledge/addenda_recent.json`: Phase 1에서 이미 파싱한 400개 실제 부칙(`data/processed/parsed_addenda.json`) 중 최근 개정 이력(2024~2026)을 추출하여 **학칙 개정사항** 메뉴에 근거 데이터로 제공!

### B. 통합 자연어 검색 아키텍처 (회귀 0% 보장)
- 기존 `LexicalSearchEngine` + `SemanticSearchEngine` (`articles.json` + `embeddings.bin`)는 **100% 그대로 유지**하여 학칙 검색 정확도 회귀를 원천 차단합니다.
- 신규 `LifeSearchEngine` (`src/services/lifeSearch.ts`)가 `life_items.json`과 `life_embeddings.bin`을 대상으로 동일한 BM25 + 2-gram + `multilingual-e5-small` Cosine + RRF 검색을 병렬 수행합니다.
- `search.worker.ts`는 사용자 질문 1건당:
  1. 학칙 검색 결과(`StructuredAnswer`) 산출
  2. 대학생활 지원 정보 검색 결과(`relatedLifeItems: LifeSearchHit[]`) 산출
  3. 두 결과를 명확한 유형 배지(**공식 규정** vs **학교 혜택 / 학사안내 / 교내 서비스**)로 구분하여 함께 반환합니다. (예: `"졸업유예 어떻게 해?"` → 공식 규정 `학칙 시행세칙 제53조의2` + 학사행정 가이드 `졸업유예 신청 가이드` 동시 제공; `"무료 오피스 MS 365 어떻게 써?"` → 공식 학칙은 없더라도 `student_benefit` 결과로 정확 응답!)

### C. 신규 모듈 및 파일 계획
- **데이터/스크립트**:
  - `scripts/build_life_knowledge.py` → `public/knowledge/life_items.json`, `public/knowledge/addenda_recent.json`
  - `scripts/build_life_embeddings.mjs` → `public/knowledge/life_embeddings.bin`, `public/knowledge/life_embedding_metadata.json`
- **타입/서비스**:
  - `src/types/life.ts` (Phase 2 통합 데이터·프로필·학점 시뮬레이터 타입)
  - `src/services/lifeSearch.ts` (대학생활 지원 데이터 하이브리드 검색)
  - `src/services/gpaCalculator.ts` (단순 평점 / 학칙 기반 재수강(`제7조`)·학점포기(`제7조의3`)·P/F·목표 평점·남은 졸업학점 순수 함수 엔진 — 100% 단위 테스트 가능)
  - `src/services/icsExport.ts` (학사일정 `.ics` 캘린더 파일 생성기)
  - `src/hooks/useUserProfile.ts` (사용자 유형 6종 + 캠퍼스/학년/입학연도 + 즐겨찾기 `localStorage` 관리, 개인정보 미수집)
- **UI 페이지 (실제 구현된 메뉴만 활성화)**:
  - `src/components/Profile/UserProfileBar.tsx` (신입생/재학생/복학생/졸업예정자/대학원생/졸업생 + 캠퍼스/학년/입학연도 설정)
  - `src/pages/BenefitsPage.tsx` (학교 혜택 & 교내 서비스)
  - `src/pages/GraduationPage.tsx` (졸업/수료/졸업유예/초과학기 비교 + 자가 체크리스트 + 공식 졸업자가진단 링크)
  - `src/pages/GpaSimulatorPage.tsx` (학점 관리 & 학칙 기반 재수강/학점포기 시뮬레이터)
  - `src/pages/AdminGuidePage.tsx` (학사행정 신청 가이드 8종)
  - `src/pages/LifeCatalogPage.tsx` (장학금 / 취업·진로 / 비교과·마일리지 / 교내 서비스 / 즐겨찾기 공용 고품질 탐색기)
  - `src/pages/CalendarPage.tsx` (공식 학사일정 D-Day + `.ics` 내보내기)
  - `src/pages/RevisionsPage.tsx` (실제 4개 규정 PDF의 최근 부칙·개정 이력 조회)

---

## 3. 예상 위험 및 완화 전략

1. **기존 학칙 검색 회귀 위험**: `articles.json` 및 `embeddings.bin`을 건드리지 않고, `life_items` 검색은 독립 채널로 병합한 뒤 기존 8개 Vitest + 60문항 벤치마크로 회귀 테스트를 수행합니다.
2. **정보 최신성 및 만료 위험**: 모든 `life_items`에 `collected_at`, `last_verified_at`, `expires_at`을 기록하고, 만료일 경과 시 UI에 `"오래된 정보 — 공식 홈페이지 재확인 필요"` 경고 배지를 자동 표시합니다.
3. **졸업 판정·신청기간 오안내 위험**: 입학연도/학과별 상이한 졸업 기준과 학기별 변동 신청기간은 임의로 생성하지 않으며, 공식 포털·졸업자가진단·일반공지 바로가기를 명시합니다.
