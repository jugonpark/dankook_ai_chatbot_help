# DKU Rule Finder Phase 6 — On-device AI Agent Architecture

작성일: 2026-12-03  
기준 백업 커밋: `7fe3909` (Phase 5.8 동결 기준)  
핵심 디렉터리: `src/services/agent/`, `src/types/agent.ts`, `src/components/Chat/AgentResultPanel.tsx`

---

## 1. 아키텍처 개요 (Bounded Domain Agent)

DKU Rule Finder Phase 6는 범용 자율 에이전트가 아니라 **단국대학교 학사·대학생활 도메인에 한정된 브라우저 내부(On-device) Bounded AI Agent**입니다.  
단순 학칙 질문은 기존 Phase 4/5.8 검색·대화 파이프라인으로 즉시 처리하고(불필요한 도구 호출 0%), 복합 목표·계산·비교·행동 계획이 필요한 요청만 `AgentOrchestrator`가 단계적으로 처리합니다.

```mermaid
flowchart TD
    User["사용자 입력 (브라우저)"] --> Conv["ConversationEngine"]
    Conv --> GA["GoalAnalyzer (목표 분석 + 보안/인젝션 차단)"]
    GA -- "단순 질문 / 범위 외" --> P58["기존 Phase 4/5.8 하이브리드 검색·대화 경로 (동결 유지)"]
    GA -- "복합 목표 / 슬롯 응답" --> AP["AgentPlanner (규칙 기반 또는 검증된 LLM 계획, 최대 5단계)"]
    AP -- "필수 입력값 누락" --> Clarify["누락 조건만 질문 (AgentState: awaiting_input)"]
    AP -- "입력값 충족" --> TE["ToolExecutor (Allowlist + Zod 입출력 검증 + Timeout + 병렬/순차 실행)"]
    TE --> RA["ResultAggregator & AgentValidator (공식 사실·계산·가정 분리 통합)"]
    RA --> UI["AnswerCard + AgentResultPanel (실행 단계 · 인터랙티브 카드 · 체크리스트 · 개발자 로그)"]
```

---

## 2. 모듈 구성 및 기존 코드 재사용

| 모듈 | 파일 경로 | 책임 | 재사용한 기존 자산 |
| --- | --- | --- | --- |
| **Agent Types** | `src/types/agent.ts` | Goal, Plan, ToolDefinition, AgentState, AgentMeta, InteractiveCard 정의 | `AudienceScope`, `StructuredAnswer` |
| **Tool Registry** | `src/services/agent/toolRegistry.ts` | P0 7종 + P1 6종 도구 메타데이터, Zod 입출력 스키마, Allowlist | `zod` |
| **Goal Analyzer** | `src/services/agent/goalAnalyzer.ts` | 복합 목표 감지, 수치/조건 추출, 프롬프트 인젝션·포털 자동화 차단, 취소 처리 | `ExtractedEntities` |
| **Agent Planner** | `src/services/agent/agentPlanner.ts` | 최대 5단계·최대 2회 수정 제한 계획 수립, LLM 제안 JSON 계획 엄격 검증(`validateProposedPlan`) | `isAllowlistedTool` |
| **Tool Executor** | `src/services/agent/toolExecutor.ts` | 독립 단계 병렬 + 의존 단계 순차 실행, 도구별 timeout, `AbortSignal` 취소, 오류 격리 | `gpaCalculator.ts`, `responseTemplates.ts`, `RetrievalDelegate` |
| **Result Aggregator & Validator** | `src/services/agent/resultAggregator.ts` | 핵심 결론 + 인터랙티브 카드 + 체크리스트 + 가정/주의사항 분리 통합, 근거 ID 검증 | `Article`, `LifeSearchHit` |
| **Agent Orchestrator** | `src/services/agent/agentOrchestrator.ts` | 세션별 `AgentState` 관리, 후속 슬롯 이어서 실행, 조건 수정 재계산, 세션 초기화 | `ConversationEngine` |
| **Agent UI** | `src/components/Chat/AgentResultPanel.tsx` | 실제 실행된 단계 배지, 계산·비교 카드, 체크 가능한 행동 계획, 기본 접힘 개발자 로그 | `AnswerCard.tsx` |

---

## 3. 안전성 및 실행 가드레일

1. **Allowlist 전용 실행**: 등록된 13개 도구(`TOOL_ALLOWLIST`) 외의 함수명·임의 코드는 `validateProposedPlan`과 `ToolExecutor`에서 이중 차단됩니다.
2. **계산 무결성**: 모든 평점·재수강·학점포기·잔여학점 계산은 `gpaCalculator.ts`의 순수 결정론적 함수만 실행하며 LLM 산술 추론에 위임하지 않습니다.
3. **외부 자동 수행 금지**: 포털 로그인, 수강신청, 휴복학 신청, 계정 변경 요청은 `forbidden_portal_action`으로 즉시 차단하고 공식 안내 링크만 제공합니다.
4. **프롬프트 인젝션 방어**: `ignore previous instructions`, `run_shell`, `drop table` 등 시스템 명령/미등록 도구 호출 시도는 즉시 차단합니다.
5. **실행 상한 및 세션 격리**: 최대 5개 도구, 최대 2회 계획 수정, 도구별 `1.5s~4s` 타임아웃, `resetConversation` / `clearAll` 시 `AgentState` 완전 초기화.
