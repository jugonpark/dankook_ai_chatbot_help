# DKU Rule Finder — Performance Optimization Report (Phase 7)

작성일: 2026-12-03  
기준 백업 커밋: `edd47c2` (Phase 6 완료 시점)  
측정 환경: Windows 11, Node.js `v24.18.0`, Vite `6.4.6`, TypeScript `5.x` (`npm run build` 정적 산출물 실측)

---

## 1. 최적화 전후 정적 번들 및 초기 로딩 전송량 비교 (실측)

| 항목 | 최적화 전 (Phase 6) | 최적화 후 (Phase 7) | 변화량 |
| --- | ---: | ---: | ---: |
| **초기 메인 JS (`index-*.js`)** | 496.23 kB (gzip 145.30 kB) | **411.84 kB (gzip 125.72 kB)** | **-84.39 kB (-17.0%) / gzip -13.5%** |
| **지연 로딩 청크 (React.lazy)** | 0개 (전부 초기 번들 포함) | **13개 청크 분리** (GPA 시뮬레이터 21.04 kB, 평가도구 10.92 kB, AI설정 8.21 kB 등) | 초기 화면 비필수 코드 완전 분리 |
| **초기 CSS (`index-*.css`)** | 37.98 kB (gzip 7.56 kB) | **38.02 kB (gzip 7.57 kB)** | +0.04 kB |
| **초기 HTML (`index.html`)** | 0.68 kB (gzip 0.51 kB) | **0.70 kB (gzip 0.52 kB)** | `viewport-fit=cover` 추가 |
| **초기 `INIT_DONE` 차단 지식 데이터** | ~1,950 kB (`knowledge_graph.json` 701.95 kB 포함) | **~1,248 kB** (`knowledge_graph.json` 비동기 후속 로딩) | **-701.95 kB (-36.0%)** |
| **검색 Worker (`search.worker-*.js`)** | 1,077.51 kB | 1,077.52 kB | 변동 없음 (별도 스레드) |
| **WebLLM Worker (`llm.worker-*.js`)** | 6,139.64 kB (사용자 동의 시에만 생성) | 6,139.64 kB (초기 접속 시 미로드 유지) | 초기 전송량 0 kB |
| **ONNX WASM (`ort-wasm-*.wasm`)** | 21,596.02 kB (의미 모델 비동기 초기화 시 로드) | 21,596.02 kB (비동기 초기화 유지) | 초기 화면 차단 없음 |
| **의미 검색 모델 (`multilingual-e5-small` q8)** | 최초 1회 비동기 다운로드 (브라우저 캐시 재사용) | 동일 (키워드 검색 즉시 사용 가능) | — |
| **생성형 AI 모델 (`Qwen3.5-0.8B` / `2B`)** | 사용자 동의 시 ~550 MB / ~1,300 MB | 동일 (`navigator.storage.estimate()` 가용 용량 표시 추가) | — |

---

## 2. 초기 접속 6단계 준비 파이프라인

1. **기본 UI 즉시 표시**: `ChatPage` + `Sidebar` + `Header`만 초기 JS(gzip 125.72 kB)로 렌더링.
2. **필수 지식 데이터 병렬 로딩**: `manifest.json`, `regulations.json`, `articles.json`, `tables.json`, `life_items.json`, `addenda_recent.json`.
3. **키워드 검색 + 대화/Agent 즉시 활성화 (`INIT_DONE`)**: 모델 다운로드 없이 즉각 질문 가능.
4. **지식 그래프(`knowledge_graph.json`, 702 KB) 비동기 후속 로딩**: `INIT_DONE` 이후 백그라운드 로딩.
5. **의미 검색 모델(`multilingual-e5-small`) 비동기 초기화 → Hybrid Search 자동 승격**.
6. **사용자 명시적 동의 시에만 `llm.worker.ts` 생성 및 `Qwen3.5-0.8B`/`2B` 초기화**.

---

## 3. 실측 연산 지연시간 vs 미검증 브라우저 Core Web Vitals 구분

| 지표 | 실측값 (Node/Vitest 기준) | 브라우저 실기기 상태 |
| --- | ---: | --- |
| **Lexical + DST 검색 연산시간** | 평균 1.38 ms | — |
| **Hybrid + MQ + Rerank + KG 연산시간 (ONNX 임베딩 포함)** | 평균 7.86 ms / P95 19.64 ms | — |
| **Fast Mode Agent 다중 도구 실행시간** | 평균 3.50 ms / P95 10 ms | — |
| **FCP / LCP / INP / CLS (Cold & Warm Start)** | — | **미검증** (에이전트 환경에 Chrome 원격 디버깅 부재 → 배포 후 Chrome Lighthouse / DevTools에서 직접 측정 필요) |
| **실제 WebGPU Local LLM TTFT / Tokens/sec** | — | **미검증** (실GPU Chrome에서 `BrowserEvalLabModal`로 측정 필요) |
