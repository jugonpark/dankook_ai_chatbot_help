# CONVERSATION ARCHITECTURE — API-Free Contextual Conversation Engine

> **작성일**: 2026-12-03  
> **핵심 원칙**: 외부 LLM API 없이, 브라우저 내 결정론적 대화 상태 추적(DST) + 맥락형 질문 재구성 + 기존 Hybrid Search(`multilingual-e5-small` + BM25 + RRF)를 결합하여 자연스러운 다중 턴 대화를 구현합니다.

---

## 1. 전체 처리 파이프라인

```mermaid
flowchart TD
  U["사용자 발화 (Turn t) + conversationId + Scope"] --> MEM["ConversationMemoryStore<br/>세션별 독립 DialogueState 로드"]
  MEM --> ENT["EntityExtractor<br/>학부/대학원·석박사·학과·학점·평점·성적·조항번호 추출"]
  ENT --> TOP["TopicTracker<br/>20개 학사/생활 주제 추적 · 주제 전환 판별"]
  TOP --> INT["IntentClassifier<br/>19개 의도 분류 (greeting~out_of_scope)"]
  INT --> RW["QueryRewriter<br/>생략어/지시어('그럼','박사는?','유예중에도?') 재구성"]
  RW --> SLOT["SlotManager + ToolRouter + ComparisonMatcher"]
  SLOT --> POL["DialoguePolicy<br/>GREET / THANK / CLARIFY_SLOT / RUN_TOOL /<br/>COMPARE_SYSTEMS / SHOW_SOURCE / SEARCH"]
  POL -->|검색 필요| RET["기존 Hybrid Search (Web Worker)<br/>Lexical + multilingual-e5-small + LifeSearch"]
  RET --> TPL["ResponseTemplates<br/>첫 턴 상세 / 후속 턴 핵심 집중 응답"]
  POL -->|직접 응답/도구/비교| TPL
  TPL --> UPD["DialogueState 갱신 & 브라우저 로컬 저장"]
```

---

## 2. 모듈 구성 (`src/services/conversation/`)

| 모듈 | 책임 |
| --- | --- |
| `dialogueState.ts` | `DialogueState` 초기 생성 및 `ConversationMemoryStore` (세션 ID별 완전 격리, 새 대화 시 초기화) |
| `entityExtractor.ts` | 학부/대학원, 석사/박사/통합, 단과대·학과, 학년, 입학연도, 캠퍼스, 다중 학점·평점, 과목 등급, 조항번호 추출 (미제공 정보 추정 금지) |
| `topicTracker.ts` | 20개 학사·생활 주제 탐지, 검색된 조항 ID 기반 주제 보강, 명시적 주제 전환 시 이전 맥락 혼입 차단 |
| `intentClassifier.ts` | 19개 의도(`greeting`, `gratitude`, `calculation`, `source_request`, `comparison`, `correction`, `exception`, `quantity`, `deadline`, `cost`, `application_method`, `eligibility`, `condition`, `definition`, `follow_up`, `topic_change`, `explanation`, `out_of_scope`, `unknown`) 분류 |
| `queryRewriter.ts` | 원본 질문을 보존하고 생략형 후속 질문을 자립적 검색 질의로 재구성 (`"박사는?"` → `"박사학위과정 휴학 조건 및 기준"`) |
| `slotManager.ts` | `scope='all'`에서 학부/대학원 기준이 크게 다른 주제(졸업·휴학·수강학점·제적)일 때만 간결한 선택지 확인 질문 생성 |
| `toolRouter.ts` | 자연어 평점 계산 질의를 검증된 `gpaCalculator.ts` 순수 함수로 라우팅 (AI 산술 환각 원천 차단) |
| `dialoguePolicy.ts` | 최종 행동(`DialoguePolicyAction`) 결정과 근거 생성을 분리 |
| `responseTemplates.ts` | 인사·감사·확인질문·계산결과·제도비교(재수강vs학점포기, 휴학vs졸업유예, 졸업vs수료, 석사vs박사)·원문요청·후속턴 집중 응답 생성 |
| `conversationEngine.ts` | 전체 턴 실행 오케스트레이터 (`search.worker.ts` 내에서 Web Worker 비동기 실행) |

---

## 3. 기존 검색 엔진 및 UI와의 통합
- `src/workers/search.worker.ts`에 `ConversationEngine` 인스턴스를 두고, `SEARCH` 요청에 `conversationId`가 포함되면 대화 엔진이 맥락을 해석·재구성한 뒤 기존 `executeHybridRetrieval`을 호출합니다.
- `RESET_CONVERSATION` 메시지로 새 대화 시작 또는 대화 삭제 시 워커 메모리의 `DialogueState`도 즉시 초기화합니다.
- `AnswerCard.tsx`는 `conversationMeta.wasRewritten`이 참일 때 `"이전 대화 맥락 반영 검색: ..."`을 투명하게 표시하고, `quickReplies`·`comparisonTable`·`calculationResult`를 깔끔하게 렌더링합니다.
