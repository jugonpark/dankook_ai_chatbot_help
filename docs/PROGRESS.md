# PROGRESS — DKU Rule Finder 개발 진행 기록

## 2026-12-03

### Phase 0: 환경 점검 및 입력 문서 구조 분석 (완료)
- Python 3.13.14, Node.js v24.18.0, npm 11.16.0, Git 2.55.0 확인.
- `data/raw/` 공식 PDF 4종(171쪽, 중복 0건) 점검 완료 및 `PRD.md`, `ARCHITECTURE.md`, `IMPLEMENTATION_PLAN.md` 작성.

### Phase 1~4: 문서 추출, 구조화 파싱, 참조 그래프, 지식 DB 구축 및 검증 (완료)
- `scripts/extract_documents.py`, `parse_articles.py`, `normalize_data.py`, `build_references.py`, `build_knowledge.py`, `validate_data.py` 구현 및 실행.
- 파싱 중 발견한 실제 엣지 케이스 3건 수정: `<별표 1>` 꺾쇠 표기, `2-1-4` 부칙 내 `[별표]` 참조 오탐, `제19조(전부(과))` 중첩 괄호.
- 결과: 총 314조(현행 285, 삭제 29), 400개 부칙, 53개 별표/별지, 55개 표, 1,135개 참조 간선, 405개 Article-aware 청크(기본 285 + 항 하위 120), 검수 요약 21건.
- 검증: `validate_data.py` **PASSED (errors=0, warnings=0)**, `pytest tests/test_data_pipeline.py` **3/3 PASSED**.

### Phase 5~6: 브라우저 AI 임베딩 및 하이브리드 검색 엔진 (완료)
- `scripts/build_embeddings.mjs`로 `Xenova/multilingual-e5-small` (`dtype: q8`, 384d, L2-normalized) 사전 임베딩 생성 → `public/knowledge/embeddings.bin` (**607.5 KB**), `manifest.json` (`2026.09.30-de3e2673`).
- `src/services/` (`lexicalSearch.ts`, `semanticSearch.ts`, `hybridSearch.ts`, `referenceSearch.ts`, `confidence.ts`, `responseBuilder.ts`, `embedding.ts`) 및 `src/workers/search.worker.ts` 구현.

### Phase 7~9: 프론트엔드 UI, 자동 테스트 및 60문항 벤치마크 (완료)
- React 19 + TypeScript + Tailwind CSS v4 + Lucide 기반 메인/챗봇/학칙 탐색/시스템 안내 UI 및 `ArticleModal` 구현.
- 1차 벤치마크에서 발견된 한국어 조사 포함 일상어 확장, `학칙` vs `학칙시행세칙` 정확 매칭, 도메인 외 질문 임계값 보정 수행.
- 최종 실측 결과:
  - `vitest run`: **8 / 8 PASSED**
  - 60문항 벤치마크 Hybrid RRF: **Top-1 85.19%**, **Top-3 96.30%**, **Recall@3 92.28%**, **MRR 0.9093**, **근거 없는 질문 거절률 100%**, **평균 지연 8.09ms**.
  - `npm run build` (`tsc -b && vite build`): **PASSED**.

### Phase 10: 배포 준비 및 문서화 (완료)
- `.github/workflows/deploy.yml` 작성, 전체 기술 문서(`DATA_SCHEMA.md`, `DATA_QUALITY_REPORT.md`, `SEARCH_ENGINE.md`, `TEST_REPORT.md`, `DEPLOYMENT.md`, `MAINTENANCE.md`, `AI_USAGE_LOG.md`, `README.md`) 작성 완료.

### 미완료 및 한계 사항 (투명하게 기록)
1. **실제 학생 사용자 테스트 미수행**: 설문지 및 A/B 테스트 절차는 `docs/TEST_REPORT.md`에 준비했으나, 실제 재학생 참여 테스트는 아직 진행하지 못했습니다.
2. **Playwright E2E 브라우저 자동화 테스트 미실행**: 단위·통합 테스트(Pytest 3/3, Vitest 15/15)와 프로덕션 빌드는 완료했으나, 실제 Chromium 헤드리스 E2E 테스트는 추후 실행 권장.
3. **검수 요약 커버리지**: 285개 현행 조항 중 학생 빈출 21개 조항은 검수 요약(`verified`)을 제공하며, 나머지 264개 조항은 원문 발췌(`pending`) 중심으로 투명하게 안내합니다.
4. **학칙 개정 전·후 1:1 Diff**: 현재는 2024~2026년 실제 부칙 48건의 개정 이력·시행일·적용례를 제공하며, 조문 단위 전·후 Diff는 과거 버전 원본 PDF 확보 시 확장 가능합니다.
5. **실시간 공지사항/모집기간**: 최신성을 보장할 수 없는 학기별 변동 신청기간·실시간 공지는 임의로 생성하지 않고 공식 포털·일반공지 바로가기로 안내합니다.
6. **GitHub 공개 저장소 배포**: 사용자의 GitHub 계정 권한 및 규정 전문 공개 범위 확인이 필요하므로 실제 원격 푸시는 사용자 승인 후 진행합니다.

---

### Phase 2: 단국대학교 통합 대학생활 지원 서비스 확장 (완료)
- **확장 계획서**: `docs/PHASE2_PLAN.md` 작성.
- **공식 대학생활 지식 DB 구축**: `scripts/build_life_knowledge.py`, `scripts/build_life_embeddings.mjs`
  - `public/knowledge/life_items.json`: 23건 (학생 혜택 4, 교내 서비스 1, 학사행정 가이드 8, 졸업 안내 1, 장학금 2, 취업·진로 1, 비교과·마일리지 2, 공식 학사일정 4) — 모든 항목에 `source_url`, `collected_at`, `last_verified_at`, `expires_at`, `review_status` 기록.
  - `public/knowledge/life_embeddings.bin`: 34.5 KB (`Xenova/multilingual-e5-small` `q8`).
  - `public/knowledge/addenda_recent.json`: 실제 4개 규정 PDF에서 추출한 최근(2024~2026) 부칙 48건.
- **P0 & P1 기능 구현**:
  - 통합 자연어 검색 (`LifeSearchEngine` + `search.worker.ts` + `AnswerCard.tsx` 규정/안내 구분 출력)
  - 사용자 맞춤 프로필 (`UserProfileBar` — 6개 이용자 유형 + 캠퍼스/학년/입학연도, `localStorage` 로컬 저장)
  - 학교 혜택 & 교내 서비스 (`LifeCatalogPage`, 이용자격·비용·졸업 후 유지 여부·만료 경고·즐겨찾기)
  - 졸업 준비 도우미 (`GraduationPage` — 졸업/수료/졸업유예/초과학기 비교 + 체크리스트 + 공식 졸업자가진단 링크)
  - 학점 시뮬레이터 (`GpaSimulatorPage` + `gpaCalculator.ts` — P/F 분리, 목표평점, 학칙 `제7조` 재수강 A 상한·6학점 경고, `제7조의3` 학점포기 4학기·6학점·의치약/유예 제외)
  - 학사행정 가이드 8종, 장학금, 취업·진로, 비교과·마일리지, 학사일정 D-Day & `.ics` 내보내기 (`CalendarPage`, `icsExport.ts`), 학칙 개정사항 (`RevisionsPage`).
- **검증 결과**:
  - Pytest **3/3 PASSED**, Vitest **15/15 PASSED** (Phase 1 8 + Phase 2 7), `npm run build` **PASSED**.
  - 60문항 Phase 1 학칙 회귀 테스트 **0.00% 회귀** (Hybrid Top-1 85.19%, Top-3 96.30%, MRR 0.9093, 거절률 100%).
  - `dist/assets/*.js` 외부 LLM API 엔드포인트 참조 **0건** 확인.

---

### Phase 3: Chatbot-First UI/UX 리디자인 (완료)
- **복구 커밋 확보**: `6c5c890` (`Checkpoint: Phase 1 & Phase 2 complete before Phase 3 UI/UX redesign`).
- **레이아웃 전면 개편**:
  - 상단 가로 스크롤 13개 메뉴 및 대형 네이비 배너 완전 제거.
  - 데스크톱 접이식 좌측 사이드바(`Sidebar.tsx`, 256px/68px) + 모바일 슬라이드 Drawer + 56px 최소 헤더(`Header.tsx`) + 통합 학생·검색 범위 설정 모달(`SettingsModal.tsx`) 구현.
- **챗봇 첫 화면 & 대화 화면**:
  - 중앙 환영 문구(`"단국생활, 무엇이 궁금한가요?"`), 대형 입력창 + 질문 자동완성(`ChatComposer.tsx`), 학생 유형별 추천 카드 4개.
  - 본문 16px / 행간 1.7, 스마트 자동 스크롤(이전 답변 읽는 중 강제 스크롤 방지), 최근 대화 기록(`useChatSessions.ts`, 로컬 저장 + 삭제), 즐겨찾기 전용 페이지(`FavoritesPage.tsx`).
  - Perplexity형 번호 출처(`[1]`, `[2]`), 원문 펼치기/접기, 맥락형 기능 연결(`재수강 시뮬레이터 열기`, `졸업 준비 체크리스트 열기`, `학사행정 신청 가이드 보기` 등).
- **검증 결과**: Pytest **3/3 PASSED**, Vitest **15/15 PASSED**, `tsc -b && vite build` **PASSED**.
- **참고**: Chrome 원격 디버깅(`DevToolsActivePort`) 미활성화로 자동 스크린샷 캡처는 생략되었으며, 로컬 개발 서버(`http://localhost:5173/`)에서 직접 확인 가능합니다.

---

### Phase 4: API-Free Contextual Conversation Engine (완료)
- **복구 커밋 확보**: `b1dcbf8` (`Checkpoint: Phase 3 Chatbot-First UI/UX redesign complete before Phase 4`).
- **대화 엔진 모듈 구축 (`src/services/conversation/`)**:
  - `dialogueState.ts` (`ConversationMemoryStore` 세션별 완전 격리), `entityExtractor.ts`, `topicTracker.ts`, `intentClassifier.ts` (19개 의도), `queryRewriter.ts` (생략형 후속 질문 재구성), `slotManager.ts` (학부/대학원 모호 질문 확인), `toolRouter.ts` (자연어 평점 계산 → `gpaCalculator.ts` 실행), `dialoguePolicy.ts`, `responseTemplates.ts` (4종 공식 제도 비교표 포함), `conversationEngine.ts`.
- **Web Worker & UI 통합**: `search.worker.ts`에 `ConversationEngine` 연결 및 `RESET_CONVERSATION` 지원, `AnswerCard.tsx`에 맥락 반영 검색 안내·슬롯 선택지 버튼·제도 비교표·계산 결과 카드 추가.
- **30개 다중 턴 시나리오(90턴) 실측 결과 (`data/reports/conversation_evaluation_report.json`)**:
  - Policy/Intent **100%**, Topic Tracking **98.33%**, Contextual Retrieval Top-1 **92.42%** / Top-3 **100%**, Context Contamination **0%**, Out-of-Scope Refusal **100%**, 평균 응답 **1.14ms**.
- **전체 테스트 & 빌드**: Pytest **3/3 PASSED**, Vitest **17/17 PASSED**, `tsc -b && vite build` **PASSED**.
- **문서화**: `CONVERSATION_ARCHITECTURE.md`, `DIALOGUE_STATE_SCHEMA.md`, `CONVERSATION_TEST_REPORT.md`, `LOCAL_LLM_FEASIBILITY.md` 작성 완료. (선택적 P2 로컬 생성형 LLM은 타당성 검토 후 기본 비활성화·미구현 상태로 명확히 문서화함.)

---

### Phase 5: On-device Local LLM (`@mlc-ai/web-llm`) & Grounded Conversational AI (완료)
- **복구 커밋 확보**: `3469d53` (`Checkpoint: Phase 4 Contextual Conversation Engine complete before Phase 5`).
- **공식 WebLLM 모델 검증 (`@mlc-ai/web-llm` `prebuiltAppConfig.model_list`, 총 173개)**:
  - `Qwen3.5-0.8B-q4f16_1-MLC` (VRAM 1,629.49 MB, `low_resource_required: true`, Apache-2.0) — 기본 `자연스러운 AI 대화` 모드
  - `Qwen3.5-0.8B-q4f32_1-MLC` (VRAM 1,894.19 MB) — `shader-f16` 미지원 WebGPU 대체
  - `Qwen3.5-2B-q4f16_1-MLC` (VRAM 2,245.44 MB, `low_resource_required: false`, Apache-2.0) — 실험용 `고급 AI 대화` 모드
- **핵심 구현**:
  - 이중 Worker 분리: `src/workers/search.worker.ts` (검색·대화 엔진) / `src/workers/llm.worker.ts` (`CreateMLCEngine`, Non-thinking, 취소·언로드·캐시 삭제·GPU Device Lost/OOM 격리).
  - 2계층 안전 응답 & 10항목 검증: `modelRegistry.ts`, `deviceCapability.ts`, `outputSchemas.ts`(Zod), `promptTemplates.ts`, `contextBuilder.ts`, `evidenceValidator.ts`, `hybridRouter.ts`, `groundedGenerator.ts`, `useLocalLLM.ts`, `AISettingsModal.tsx`.
  - 사용자 동의 기반 다운로드 UI, Stale Request Token Guard(새 대화·모드 전환 시 이전 응답 혼입 차단), 검증 실패·오류 시 Phase 4 즉시 폴백.
- **검증 결과**:
  - Pytest **3/3 PASSED**, Vitest **23/23 PASSED** (Phase 1·2·4·5 전체 통과), `tsc -b && vite build` **PASSED**.
- **투명한 한계 기록**:
  - 현재 환경의 Chrome 원격 디버깅 미활성화로 실제 GPU에서의 WebGPU 다운로드 시간·TTFT·Tokens/sec 실측 벤치마크는 아직 수행되지 않았습니다(Mock LLM + 실제 `prebuiltAppConfig` 검증 완료). 브라우저(http://localhost:5173/)에서 WebGPU 지원 Chrome으로 바로 실행·측정 가능합니다.

---

### Phase 5.6: Local LLM Answer Quality & Natural Conversation Optimization (완료)
- **복구 커밋 확보**: `f5815d6` (`Checkpoint: Phase 5 Local LLM baseline before Phase 5.6 answer quality optimization`).
- **핵심 품질 개선**:
  - **Unified Answer Renderer (`AnswerCard.tsx`)**: 로컬 AI 설명과 기존 Phase 4 답변 중복 출력 완전 제거(단일 통합 답변 표시).
  - **EvidenceSelector (`evidenceSelector.ts`)**: 질문과 무관한 검색 후보(`재입학` 등) 및 주제 외 서비스(`증명서 발급`) 제거, 이미 질문한 후속 질문 중복 추천 차단.
  - **ResponsePlanner (`responsePlanner.ts`)**: 의도·복잡도별 동적 `maxTokens`(160~384), `temperature`(0.2~0.3), `top_p`(0.85) 및 해요체 길이 지침 적용.
  - **AnswerStyleValidator (`answerStyleValidator.ts`) + 1회 재시도 (`groundedGenerator.ts`)**: `FACT-1` 등 내부 식별자 노출, AI 역할 자기소개, `학칙`/`학칙 시행세칙` 명칭 혼동, 과도한 길이·반복 문장 차단 후 1회 재생성 → 실패 시 Phase 4 안전 폴백.
  - **실사용 12턴 시나리오 보강**: `"너는 어떤 챗봇이야?"`, `"A+ 받을 수 있어?"`, `"두 제도의 차이를 알려줘."`, `"나 막학기인데 성적을 좀 올리고 싶어..."` 전 항목 검증 (`tests/answerQuality.test.ts`).
- **검증 결과**: Pytest **3/3 PASSED**, Vitest **26/26 PASSED** (5개 테스트 파일 전체 통과), `tsc -b && vite build` **PASSED**. 상세 내용은 `docs/ANSWER_QUALITY_REPORT.md` 기록.

---

### Phase 5.7: 챗봇 범용성 및 실제 AI 추론 검증 (완료)
- **복구 커밋 확보**: `c4605ed` (`Checkpoint: Phase 5.6 answer quality optimization complete before Phase 5.7`).
- **독립 평가 데이터셋 100문항 구축 (`data/evaluation/generalization_100_queries.json`, `public/knowledge/eval_generalization_100.json`)**:
  - 기존 Phase 1(60문항)·Phase 4(30시나리오)와 0건 중복. 학부 학칙(20), 졸업(10), 휴학·행정(10), 혜택·장학·취업·비교과(10), 대학원(10), 줄임말·오타·비문(10), 복합 질문(10), 잘못된 전제(10), 범위 외 질문(10).
- **하드코딩 없는 구조적 개선**:
  - `src/services/conversation/queryDecomposer.ts`: 한국어 구문 경계 기반 범용 복합 질문 분해기 구현 및 `ConversationEngine` 병렬 검색·결과 병합(`① / ②`) 통합.
  - `intentClassifier.ts`: `OUT_OF_SCOPE_RE` 오탐(`포털 메뉴` vs `학식/식당 메뉴`) 및 미탐(주차·축제·편의점·영업시간) 구조 개선.
  - `evidenceSelector.ts`: `LifeSearchHit.lexicalScore >= 6.0` + 직접 키워드/동의어 일치 시 학칙 토픽에 의해 생활정보가 삭제되는 버그 수정 및 복합 질문 2차 근거 보존(`preserveMultiQuestionSecondary`).
  - `lexicalSearch.ts`: 한국어 경음(`씨쁠`), ㄷ-불규칙 활용(`다시 들`), 구어 명사화(`짤림`) 일반화 반영.
- **100문항 자동 벤치마크 실측 결과 (`data/reports/generalization_evaluation_report.json`)**:
  - 전체 Top-1 **76.00%** / Top-3 **88.00%**, 학칙 Top-3 **87.67%**, 대학생활 Top-3 **82.35%**, 복합 질문 2개 근거 동시 확보 **90.00%**, 잘못된 전제 근거 확보 **100.00%**, 범위 외 거절 **100.00%**, 평균 응답 **1.51ms**.
- **실제 브라우저 WebGPU 비교 평가 도구 구현 (`BrowserEvalLabModal.tsx`)**:
  - `AI 설정 → 상세 기술 정보 → 실제 모델 비교 평가 실행 (100문항)`에서 **빠른 대화 / Qwen3.5-0.8B / Qwen3.5-2B**를 동일 질문셋(10/20/100문항)으로 직접 실행하고 실제 LLM 호출 여부·답변 유형·검증 결과·폴백 사유·응답시간을 JSON으로 내보낼 수 있음.
- **회귀 테스트 & 빌드**: Pytest **3/3 PASSED**, Vitest **28/28 PASSED** (6개 테스트 파일, 기존 테스트 완화 0건), `tsc -b && vite build` **PASSED**, `dist/assets/*.js` 외부 LLM API 엔드포인트 **0건**.
- **문서화**: `docs/GENERALIZATION_TEST_REPORT.md` (100문항 실측, 12건 실패 원인 분석, 모델 비교 프레임워크, Phase 6 Agent Tool Registry & Bounded Planner 설계 포함).

---

### Phase 5.8: Retrieval Intelligence & Search Accuracy Optimization (완료)
- **복구 커밋 확보**: `e3e0923` (`Checkpoint: Phase 5.7 generalization verification complete before Phase 5.8`).
- **핵심 검색 모듈 구현**:
  - `src/services/retrieval/multiQuery.ts`: 조항 번호/단순 질문 확장 생략, 최대 3개 질의(원본 + 공식 용어 변환 + 주제 보강) 생성 및 가중 RRF 중복 제거 통합.
  - `src/services/retrieval/reranker.ts`: `[0, 1]` 정규화 기반 Context-Aware Reranker (Hybrid/MQ 순위, Semantic, BM25, 제목 일치율, 키워드 밀도, 예외 대상 일치, 주제 일치, `exactMatch` 보호).
  - `scripts/build_knowledge_graph.py` → `public/knowledge/knowledge_graph.json` (673노드 / 1,474엣지, 공식 1,348 / 의미 126) + `src/services/retrieval/knowledgeGraph.ts` (depth=1, 사이클 차단, 공식 엣지 전용, Top-3 보호).
  - `src/workers/search.worker.ts`에 `Multi-Query → Reranker → Bounded KG` 통합, `lexicalSearch.ts` 복합어 과잉 확장 버그 수정, `evidenceSelector.ts` Semantic 생활정보(`>= 0.86`) 보존.
- **A–G Ablation Study 실측 (`tests/retrievalAblation.test.ts`, 로컬 ONNX `Xenova/multilingual-e5-small`, 개발·회귀 100문항)**:
  - Lexical(`A`): Top-1 79% / Top-3 88% (학칙 Top-1 75.34%)
  - Hybrid(`C`): Top-1 87% / Top-3 95% (학칙 Top-1 83.56%)
  - Hybrid + MQ(`D`): Top-1 92% / Top-3 98% (학칙 Top-1 90.41%)
  - Hybrid + Rerank(`E`): Top-1 90% / Top-3 96% (학칙 Top-1 87.67%)
  - Hybrid + MQ + Rerank(`F`): Top-1 **95%** / Top-3 **98%** (학칙 Top-1 **94.52%**, Top-3 **98.63%**, MRR **0.9680**)
  - F + Bounded KG(`G`): Top-1 **95%** / Top-3 **98%** (학칙 Top-1 **94.52%**, Top-3 **98.63%**, 생활정보 **94.12%**, 범위 외 거절 **100%**, 평균 **1.08ms**)
- **최종 블라인드 평가 (`tests/finalBlindBenchmark.test.ts`, 신규 52문항, 알고리즘 동결 후 단 1회 실행)**:
  - 전체 Top-1 **90.38%**, 전체 Top-3 **100.00%** (미적중 0건), 학칙 Top-1 **87.80%**, 학칙 Top-3 **100.00%**, MRR **0.9350**, 생활정보 **100%**, 복합 질문 필수근거 **100%**, 범위 외 거절 **100%**, 평균 **7.86ms** (P95 **19.64ms**, ONNX 임베딩 포함).
- **전체 회귀 테스트 & 빌드**: Pytest **3/3 PASSED**, Vitest **8개 파일 / 30/30 PASSED**, `tsc -b && vite build` **PASS**, 외부 LLM API 엔드포인트 **0건**.
- **문서화**: `docs/RETRIEVAL_OPTIMIZATION_REPORT.md`, `docs/KNOWLEDGE_GRAPH_SCHEMA.md`, `docs/SEARCH_BENCHMARK_REPORT.md`.

---

### Phase 6: On-device AI Agent & Personalized Academic Assistant (완료)
- **복구 커밋 확보**: `7fe3909` (`Checkpoint: Phase 5.8 retrieval optimization & blind benchmark complete before Phase 6`). Phase 5.8 검색 모듈 동결 유지.
- **On-device Bounded Agent 구현 (`src/services/agent/`)**:
  - `src/types/agent.ts`: AgentGoal, ToolDefinition, AgentPlan, AgentState, AgentMeta, AgentInteractiveCard 스키마 정의.
  - `toolRegistry.ts`: P0 7종(`searchRegulations`, `searchCampusLife`, `calculateGPA`, `calculateTargetGPA`, `simulateRetake`, `simulateWithdrawal`, `compareRegulations`) + P1 6종(`calculateRemainingCredits`, `createGraduationChecklist`, `findScholarships`, `findStudentBenefits`, `findAcademicService`, `createActionPlan`) 총 13개 도구 Allowlist + Zod 입출력 스키마 등록.
  - `goalAnalyzer.ts`, `agentPlanner.ts`, `toolExecutor.ts`, `resultAggregator.ts`, `agentOrchestrator.ts`: 최대 5도구·2회 수정 제한, 병렬/순차 실행, 도구별 timeout, `AbortSignal` 취소, 프롬프트 인젝션 및 포털 자동화 차단, 후속 슬롯 이어서 실행 및 조건 수정 재계산.
- **UI/UX 통합 (`AgentResultPanel.tsx`, `AnswerCard.tsx`)**:
  - 실제 실행된 단계 배지, 계산·비교 인터랙티브 카드, 체크 가능한 졸업·취업·대학원·혜택 행동 계획, 가정/공식 확인 주의사항 분리, 기본 접힘 개발자 실행 로그.
- **검증 결과 (`tests/agentOrchestrator.test.ts`, `data/reports/agent_evaluation_report.json`)**:
  - 필수 15개 + 독립 시나리오 전 항목 통과: Task Completion **100%**, Goal Accuracy **100%**, Tool Selection **100%**, Calculation Accuracy **100%**, Invalid Tool Execution **0%**, Unnecessary Tool Call **0%**, 평균 **5.79ms** (P95 **18ms**).
  - 전체 회귀 테스트: Pytest **3/3 PASSED**, Vitest **9개 파일 / 32/32 PASSED** (Phase 5.8 동결 성능 변동 없음), `tsc -b && vite build` **PASS**, 외부 LLM API 엔드포인트 **0건**.
- **문서화**: `docs/AGENT_ARCHITECTURE.md`, `docs/TOOL_REGISTRY_SCHEMA.md`, `docs/AGENT_TEST_REPORT.md`, `docs/DEPLOYMENT_READINESS_REPORT.md`.

---

### Phase 7: Production Optimization & Final UX Stabilization (출시 후보 완료)
- **복구 커밋 확보**: `edd47c2` (`Checkpoint: Phase 6 On-device AI Agent complete before Phase 7 optimization`).
- **초기 접속 및 번들 최적화**:
  - `src/App.tsx`: 보조 페이지 8종 및 모달 4종에 `React.lazy` + `Suspense` 적용 → 초기 메인 JS **`496.23 kB → 411.84 kB` (-17.0%)**, gzip **`145.30 kB → 125.72 kB` (-13.5%)**, 13개 지연 청크 분리.
  - `src/workers/search.worker.ts`: `knowledge_graph.json`(701.95 KB)을 `INIT_DONE` 이후 비동기 백그라운드 로딩으로 전환(초기 차단 데이터 -36%).
  - `useLocalLLM.ts`: `llm.worker.ts`(6.1 MB) 초기 미로드 유지, `deviceCapability.ts` + `AISettingsModal.tsx`에 `navigator.storage.estimate()` 가용 저장공간 표시 추가.
  - `src/config/featureFlags.ts`: 고급 기능 안전 비활성화용 기능 플래그 구성.
- **모바일·보안·배포 준비**:
  - `index.html` `viewport-fit=cover` 추가, `BrowserEvalLabModal.tsx` 로컬 내보내기 개인정보 안내 추가, `.github/workflows/deploy-pages.yml` (`npm ci` + `npm run build` + API 0건 검사 + Pages 배포) 추가.
  - `dist/` 감사: 외부 LLM API **0건**, 원본 PDF/HWP **0건**, 개인 로컬 경로 **0건**.
- **전체 회귀 테스트 & 빌드**: Pytest **3/3 PASSED**, Vitest **9개 파일 / 32/32 PASSED**, `tsc -b && vite build` **PASS**.
- **문서화**: `RELEASE_CHECKLIST.md`, `PERFORMANCE_OPTIMIZATION_REPORT.md`, `MOBILE_COMPATIBILITY_REPORT.md`, `PRIVACY_AND_NETWORK_REPORT.md`, `FINAL_LOCAL_LLM_BENCHMARK.md`, `DATA_MAINTENANCE_GUIDE.md`, `DEPLOYMENT_GUIDE.md` 작성 완료 (실기기 모바일·Lighthouse·실GPU WebGPU 비교·외부 공개 URL 접속은 미검증 수동 확인 항목으로 명확히 구분).

---

### Final UI/UX & Brand Design Polish (완료)
- **기준 커밋**: `87a83cb` (Phase 7 Release Candidate). 검색·대화·Agent·LLM 핵심 로직 무변경 유지.
- **브랜드 & 디자인 시스템**:
  - 독자 SVG 심볼 `src/components/Brand/BrandMark.tsx`, `public/favicon.svg`, `public/og-share.svg` 제작 및 전역 일관 적용(비공식 학생 공모전 프로젝트 명시).
  - `src/index.css` 시맨틱 디자인 토큰 통일, `.h-dvh-safe` (`100dvh`), `animate-msg-in` (160ms), `prefers-reduced-motion` 지원.
- **챗봇 입력 및 대화 UX**:
  - `ChatComposer.tsx`: 자동 높이 조절 `<textarea>`(1~6줄), 한글 IME 조합 오전송 방지, `Enter`/`Shift+Enter`, 키보드 방향키 자동완성 탐색, 실제 요청 취소(`handleCancelSearch`) 연결.
  - `ChatPage.tsx`: 환영 카피 개편, 아이콘 포함 역할별 Agent 체험 추천 카드, 플로팅 `"최신 답변으로 이동"` 버튼.
  - `AgentResultPanel.tsx`: `22~24px` 강조 수치 + 4.5 만점 SVG 게이지 바, 체크리스트 진행률 바 및 `localStorage` 영속 저장.
  - `Sidebar.tsx` + `useChatSessions.ts`: 대화 제목 검색, 고정/해제, 인라인 이름 변경, 날짜별 그룹화(`고정됨`/`오늘`/`이전`), 삭제 전 확인, 모바일 Drawer `Escape` 닫기.
- **문서화**: `README.md` 전면 개편, `docs/DESIGN_SYSTEM.md`, `docs/UI_POLISH_REPORT.md` 작성 완료.

---

### 단잇 (DAN:IT) 브랜드 리브랜딩 (완료)
- **체크포인트 커밋**: `7442aa6`. 기존 검색·대화·Local LLM·Agent·데이터 구조 및 내부 저장 키 무변경 유지.
- **개별 곰 마스코트 SVG 에셋 제작**: `src/components/Brand/BrandMark.tsx`(`default`, `compact`, `study`, `guide` + `DanitWordmark`), `public/brand/danit-{default,study,guide}.svg`, `public/favicon.svg`, `public/og-share.png`(1200×630 PNG).
- **브랜드 팔레트 및 전역 UI 반영**: `#0B2D6B`, `#2F6EF7`, `#E6F0FF`, `#FFFFFF`, `#FFC83D` 토큰 적용, `Header`, `Sidebar`, `ChatPage`, `AgentResultPanel`, `AboutPage`, `AnswerCard`, `index.html`, `README.md` 전체를 **단잇 (DAN:IT) — 단국과 학생을 잇다**로 통일(비공식 학생 공모전 프로젝트 고지 유지).
- **문서화**: `docs/BRAND_UPDATE_REPORT.md`, `docs/DESIGN_SYSTEM.md` 갱신 완료.

---

### DAN:IT Personal Academic Manager & Student Life Assistant (P0 + P1 완료)
- **기준 커밋**: `c10bd57`. 기존 단잇 브랜드·곰 마스코트·검색·대화·Local LLM·Agent 기능 및 성능 무손실 유지.
- **P0 개인 학사 DB & 계산 엔진**:
  - `src/types/personal.ts`, `src/services/personal/personalDb.ts` (네이티브 `IndexedDB` + 테스트용 메모리 백엔드), `academicMetrics.ts` (원시 합계 기반 누적·전공 평점, `null` 산정 불가 구분, `retakeOf` F→A 취득학점 처리, 확정/예상/포기 분리), `backupService.ts` (Zod 검증 JSON 백업/복원 미리보기, CSV 내보내기).
  - `nlCourseParser.ts`, `personalAgent.ts`, `toolRegistry.ts`: 8개 개인 데이터 도구(변경 3종 + 읽기 5종) 등록, 모든 변경은 미리보기 확인 후에만 DB 저장.
- **P0+P1 MY 단잇 대시보드 (`src/pages/MyDanitPage.tsx`, `usePersonalAcademic.ts`)**:
  - 성적·평점 대시보드(SVG 학기/누적 평점 그래프, 재수강 후보, 과목 CRUD, 빈 상태 곰 마스코트), 개인 시간표(충돌 감지·다음 수업 안내), 과제·시험 일정(D-Day·ICS 내보내기), 백업/복원/삭제, `GraduationPage.tsx` 개인 취득학점 연동.
- **검증 결과**: `tests/personalAcademicManager.test.ts` (22개 시나리오) 포함 Pytest **3/3 PASSED**, Vitest **10개 파일 / 35/35 PASSED**, `tsc -b && vite build` **PASS**.
- **문서화**: `PERSONAL_DATA_SCHEMA.md`, `PERSONAL_ACADEMIC_MANAGER.md`, `PERSONAL_DATA_PRIVACY.md`, `PERSONAL_MANAGER_TEST_REPORT.md`.

---

### DAN:IT Personal Intelligence & Daily Campus Assistant (감사 + P0/P1 확장 완료)
- **백업 체크포인트**: `35b610d`. 기존 검색·대화·Local LLM·Agent·단잇 브랜드 무손실 유지.
- **기존 구현 감사 및 안정화**:
  - `personalDb.ts`: 동일 과목명만으로 `retakeOf` 자동 확정 금지 → 사용자 명시 확인 시에만 연결 (`findPotentialRetakeCandidates` 후보 탐색 분리).
  - `personalAgent.ts` + `AnswerCard.tsx`: 동기적 `committedMutationIds` + 단조 `mutationSeq` + 확인/취소 버튼 즉시 비활성화로 중복 실행 원천 차단.
- **P0 + P1 핵심 기능 확장**:
  - `bulkGradeImporter.ts` + `MyDanitPage.tsx`: 학기별 블록/TSV/CSV 성적 일괄 붙여넣기 및 파일 업로드, 편집 가능한 미리보기 테이블, 중복/누락 검출, `linkAsRetake` 기본 해제 옵트인 연결.
  - `ChatPage.tsx` + `App.tsx`: 개인 데이터 보유 시 환영 화면에 콤팩트 **오늘의 단잇** 패널 표시(오늘 수업·다음 수업·개인 일정 D-Day·평점/졸업 진행률·공식 학사일정 분리 표시; 데이터 없을 시 기존 깔끔한 환영 화면 유지).
  - `nlScheduleParser.ts` + `personalAgent.ts`: 대화형 시간표·과제/시험 조회 및 미리보기 확인 후 저장(`1교시` 임의 시각 추정 금지, `오늘`/`내일`/`모레` 로컬 날짜 계산 및 확인 경고).
  - `retakeStrategy.ts`: 학칙 시행세칙 제7조(`<= 6학점`, `A=4.0`) 기반 결정론적 재수강 최적 조합 + 제7조의3 학점포기 비교, 미입력 시험 범위 임의 생성 없는 근거 기반 시험 공부 계획.
- **검증 결과**: `tests/personalIntelligence.test.ts` (6개 테스트) 추가 → Pytest **3/3 PASSED**, Vitest **11개 파일 / 41/41 PASSED**, `tsc -b && vite build` **PASS**. 상세 내용은 `docs/PERSONAL_INTELLIGENCE_REPORT.md` 기록 (실브라우저 IndexedDB·실기기 모바일 UI는 수동 확인 필요 항목으로 명시).

---

### DAN:IT Final Repository Audit & Release Fix (P0 + P1 완료)
- **기준 커밋**: `638b827`. 기존 검색 알고리즘·평가 기준·WebGPU/Local LLM·단잇 브랜드 무변경 유지.
- **P0 배포·일관성·안전성·시간표 수정**:
  - `.github/workflows/deploy-pages.yml`: `npm ci --onnxruntime-node-install-cuda=skip` 적용(Linux CUDA 404 해소).
  - `GpaSimulatorPage.tsx` + `academicMetrics.ts`: MY 단잇 읽기 전용 복사본 연동, 예시 vs 실제 분리, 130학점 자동 적용 금지, `rawTotalQualityPoints` 기반 목표 평점 계산.
  - `personalDb.ts` + `backupService.ts` + `personalAgent.ts` + `AnswerCard.tsx` + `App.tsx`: `enqueueWrite` 동시 쓰기 직렬화, `sanitizeRetakeReferences` 참조 무결성, `(conversationId, mutationId)` 검증, DB 실패 시 성공 메시지 차단·롤백, 대화 삭제/취소/새 대화 시 대기 요청 정리.
  - `nlScheduleParser.ts` + `nlCourseParser.ts` + `MyDanitPage.tsx` + `ChatPage.tsx`: 활성 학기(`activeAcademicYear`/`activeSemester`) 필터, 누락 요일 월요일 자동 지정 금지, 잘못된 날짜/시각 거절, 다중 과목 삭제/수정 대상 선택 요청, 대화형 시간표·일정 수정 지원.
- **P1 재수강 DP & 지연 로딩**:
  - `retakeStrategy.ts`: 12개 제한 제거 → 전체 후보 0/1 Knapsack DP + 원시 평점합계 + F/0학점/15+ 후보 경계조건 처리.
  - `usePersonalAcademic.ts`: `PersonalAgentController` 동적 `import()` 지연 로딩.
- **검증 결과**: `tests/releaseAuditFix.test.ts` (6개 감사 회귀 테스트) 추가 → Pytest **3/3 PASSED**, Vitest **12개 파일 / 47/47 PASSED**, `tsc -b && vite build` **PASS**. 상세 내용은 `docs/RELEASE_AUDIT_FIX_REPORT.md` 기록.

---

### STEP 1 실배포 검증 & STEP 2 DAN:IT Decision Engine (최종 완료)
- **STEP 1 실배포 성공 확인**: GitHub Actions Run `47369734638` (`89b7bf5`) **SUCCESS**, 공개 URL `https://jugonpark.github.io/dankook_ai_chatbot_help/` **HTTP 200** 확인.
- **STEP 2 DAN:IT Decision Engine (`src/services/personal/decisionEngine.ts`)**:
  - **나의 학사 건강진단**: 7개 공식 학칙 연동 항목(`충족`/`미충족`/`확인 필요`/`해당 없음`), 클릭 가능한 공식 조항 버튼, 근거 부족 시 판단 보류.
  - **AI 학업 전략 시뮬레이터**: 0/1 Knapsack DP + 원시 평점합계 + 전체 학기 수강학점(신규+재수강) 제약 하 4~5개 전략 비교 + SVG 막대 차트.
  - **AI 학사행정 해결 플랜**: 상황 분석 → 학칙 근거 → 조건 → 선택지 비교 → 서류 → 담당 부서 → 일정 등록 제안 (자동 DB 변경 없음).
  - **챗봇 & MY 단잇 통합**: 지연 로딩(`personalAgent`, `MyDanitPage`) 유지하여 초기 메인 번들 경량화 보존.
- **검증 결과**: `tests/decisionEngine.test.ts` 추가 → Pytest **3/3 PASSED**, Vitest **13개 파일 / 50/50 PASSED** (총 53개 자동화 테스트), `tsc -b && vite build` **PASS**. 상세 내용은 `docs/DECISION_ENGINE_REPORT.md` 기록.

---

### Final Competition Readiness & Notice-to-Action (P0-1 ~ P0-6 완료)
- **기준 커밋**: `dc4d368`.
- **P0-1 공식 학칙 교정**: 학칙 제27조(`1.5` 미만 / `2과목 이상 & 6학점 이상 과락` / 수강신청 미실시 / 의·치·약대·수업연한 초과자 예외) 및 학칙 제26조(제적) 정확 반영, 잘못된 `1.75` 및 삭제된 `제43조` 제거, 과거 학사경고 이력 보존 및 부분 성적 미확정(`확인 필요`) 처리.
- **P0-2 학업 전략 검증**: 학칙 시행세칙 제4조(일반 `19`학점 상한 vs 사용자 상한 분리), 신규+재수강 결합 탐색(`computeJointOptimalGpaPlan` — 소규모 완전탐색과 수학적 동치 검증), `F` 예상 취득학점 `0`, 반올림 전 목표 판정, 졸업유예 재수강 차단.
- **P0-3 Notice-to-Action MVP**: 전자전기공학과 공식 공지 2건(`공학인증 포기서 제출`, `2027.02 졸업예정자 영어교과 면제 신청`) 직접 검수·구조화, 6개 상태(`해야 할 일`/`확인 필요`/`완료`/`해당 없음`/`선택 신청`/`마감`) 분기, 영어 면제 `Pass(P)`·취득학점 미부여 구분.
- **P0-4 & P0-5 첫 화면 · 체험 모드 · Action-first UX**: 최초 접속 3버튼(`내 대학생활 관리하기`/`단잇 체험하기`/`그냥 질문하기`), `MemoryStorageBackend` 격리 체험 모드, 첫 화면 Notice-to-Action 카드(`이미 냄`/`안 냄`/`기억 안 남` 토글 + 확인 후 마감일 일정 등록), 고정 과거 날짜 제거.
- **P0-6 검증 & CI**: `.github/workflows/deploy-pages.yml`에 12개 오프라인 Vitest 회귀 테스트 단계 추가, `tests/competitionReadiness.test.ts` 추가 → Pytest **3/3 PASSED**, Vitest **14개 파일 / 54/54 PASSED** (총 57개 자동화 테스트), `tsc -b && vite build` **PASS**. 상세 내용은 `docs/COMPETITION_READINESS_REPORT.md` 기록.
- **Final MVP Usability Hotfix**: 실제 사용자 3-상태 학적 프로필 입력 UI(`MyDanitPage.tsx`), 프로필만 등록 시 첫 화면 맞춤 공지 노출, `Asia/Seoul` KST 시간창·전화 문의 불가/재제출 절차·`편입/전과` 미입력 확정 금지·`신청 접수` vs `P 승인 완료` 구분(`noticeEngine.ts`), 영어교과 면제 전후 잔여학점 비교(`personalAgent.ts`), 43개 가상 과목 기반 124학점 졸업예정 체험 모드 및 대화 격리(`demoData.ts`, `App.tsx`) 완료 — 개발 종료(기능 동결).
