<p align="center">
  <img src="./public/og-share.png" alt="단잇 (DAN:IT) — 단국대학교 대학생활 AI 도우미" width="100%" />
</p>

# 단잇 (DAN:IT) — 단국대학교 대학생활 AI 도우미

> **단국과 학생을 잇다. 당신의 단국생활을 더 쉽게.**  
> 단국대학교 공식 학칙·시행세칙 4종(314조)과 대학생활 공식 안내를 바탕으로 **외부 LLM/임베딩 API 없이 브라우저 내부에서 100% 동작하는 On-device AI 도우미**입니다.

> ⚠️ **안내**: 본 서비스는 단국대학교 공식 서비스가 아닌 **2026 CTL Championship 학생 공모전 프로젝트**입니다. 최종 학사 판단 및 신청은 단국대학교 공식 포털·규정집을 확인해 주세요.

---

## 핵심 사용자 기능

- **Chatbot-First 학칙·대학생활 통합 검색**: 학부·대학원 학칙·시행세칙 4종(유효 285조, 표 55개, 최근 개정 부칙 48건)과 학교 혜택(MS 365·MATLAB·SPSS·IT4U), 장학금, 취업·비교과, 학사일정 통합 검색
- **API-Free 다중 턴 대화 엔진**: 사용자 신분·지속 조건 유지, 가정·타인 질문 구분, 저장된 채팅의 맥락 복원, 답변별 공식 출처 연결, 확인 질문의 원래 요청 보존, 복합 질문 분해(`QueryDecomposer`)
- **고정밀 하이브리드 검색 파이프라인**: `Lexical(BM25+N-gram)` + `Semantic(multilingual-e5-small ONNX)` + `Multi-Query` + `Context-Aware Reranker` + `JSON Regulation Knowledge Graph(673노드 / 1,474엣지)`
- **On-device AI Agent (13개 Allowlist 도구)**: 목표 평점 달성 가능성 계산, 재수강 vs 학점포기 시뮬레이션, 졸업·취업 통합 체크리스트, 대학원 학위취득 계획, 무료 학생 혜택·장학금 후보 탐색
- **선택적 브라우저 WebGPU Local LLM**: 사용자 명시적 동의 시 `@mlc-ai/web-llm` 기반 `Qwen3.5-0.8B` / `Qwen3.5-2B` 로컬 실행 + 근거·스타일 이중 검증 + 실패 시 즉시 안전 폴백
- **프라이버시 우선 설계**: 회원가입 없음, 외부 추론 서버 전송 0건, 대화 기록·체크리스트·모델 캐시 전량 브라우저 로컬 관리

---

## 시스템 아키텍처

```mermaid
flowchart LR
    UI["React + Tailwind Chatbot UI"] --> SW["search.worker.ts (Web Worker)"]
    UI --> LW["llm.worker.ts (WebGPU WebLLM, 선택 로드)"]
    SW --> CE["ConversationEngine + AgentOrchestrator (13 Allowlist Tools)"]
    CE --> MQ["Multi-Query + Hybrid Search (BM25 + multilingual-e5-small ONNX)"]
    MQ --> RR["Context-Aware Reranker + Bounded Knowledge Graph"]
    RR --> EV["EvidenceSelector + Grounded Response"]
    EV --> LW
```

---

## 검증된 자동화 평가 성능 (검색·Agent 실측 vs 생성형 LLM 구분)

> 아래 수치는 로컬 ONNX(`Xenova/multilingual-e5-small`) 및 결정론적 Agent 자동 평가의 실측값입니다. 실제 WebGPU `Qwen3.5-0.8B`/`2B` 생성형 답변 품질은 실기기 GPU 환경의 내장 `Browser Evaluation Lab`에서 직접 측정할 수 있습니다.

| 평가 항목 | 평가셋 | 실측 결과 |
| --- | --- | ---: |
| **하이브리드 검색 개발·회귀 (Ablation G)** | 100문항 (`generalization_100_queries.json`) | Top-1 **95.00%** / Top-3 **98.00%** / MRR **0.9677** |
| **기존 블라인드셋 회귀 재평가** | 기존 52문항 (`final_blind_52_queries.json`, 현재 신규 블라인드 아님) | Top-1 **90.38%** / Top-3 **100.00%** / 학칙 MRR **0.9390** |
| **범위 외 질문 거절 정확도** | 개발 10문항 + 블라인드 6문항 | **100.00%** |
| **On-device AI Agent 평가 (Fast Mode)** | 필수 15개 + 독립 시나리오 (`agentOrchestrator.test.ts`) | Task Completion **100%** / 계산 정확도 **100%** / 미등록 도구 실행 **0%** |
| **회귀 테스트** | Pytest + Vitest | Pytest **3/3**, Vitest **123/123 (19파일)** — 2026-12-06 재실행 |

검색 평가는 정답 조항·생활정보를 찾는 성능입니다. 답변 전체의 정확도나 실제 생성 모델 품질과 같은 지표가 아닙니다. 빠른 모드는 의미 검색 모델이 준비되면 하이브리드 검색을 사용하고, 답변 판단·구성에는 규칙과 공식 근거를 사용합니다. 대화 신뢰성 개선 및 검증 범위는 [2026-12-05 개선 보고서](docs/CONVERSATION_RELIABILITY_REPORT_2026-12-05.md)를 참고하세요.

검색 취소·가정형 신분·만료 공지의 후속 보완은 [2026-12-06 수정 보고서](docs/CONVERSATION_FOLLOWUP_FIXES_2026-12-06.md)에 기록했습니다.

---

## 로컬 실행 및 배포

```bash
npm ci
npm run dev      # http://localhost:5173/
npm test         # 전체 Vitest 회귀 테스트 (19개 파일; 검색 평가에는 로컬 ONNX 모델 캐시 필요)
npm run build    # TypeScript 검사 + 프로덕션 빌드 (dist/)
```

- **GitHub Pages 자동 배포**: 저장소 **Settings → Pages → Source: GitHub Actions** 활성화 시 `.github/workflows/deploy-pages.yml`이 자동 빌드·배포합니다.
- **모바일 및 기기 요구사항**: WebGPU 미지원 기기(모바일/구형 PC)에서도 모델 다운로드 없이 **빠른 대화 모드 + 하이브리드 검색 + Rule Agent**가 즉시 동작합니다. Local LLM(`Qwen3.5-0.8B` ~550MB / `2B` ~1.3GB)은 데스크톱 WebGPU Chrome/Edge를 권장합니다.

---

## 알려진 한계

- 학과·입학연도별 세부 졸업요건 및 매 학기 장학금 선발 공지는 공식 포털에서 최종 확인이 필요합니다.
- 기숙사 통금, 셔틀버스, 학식 메뉴 등 실시간 캠퍼스 생활 정보는 공식 학칙 범위를 벗어나므로 안내 대상에서 제외하고 거절합니다.
- WebGPU Local LLM(`0.8B`/`2B`)의 실제 GPU 응답속도(TTFT, Tokens/sec)와 실물 모바일 기기 테스트는 배포 환경에서 추가 확인이 필요합니다.
- 생성 답변의 자동 검증은 지원하는 학사 조건·수치·출처 위반을 검사하며, 모든 자연어 주장의 논리적 정확성을 증명하지는 않습니다. 근거가 부족한 항목은 확인이 필요하다고 안내합니다.
