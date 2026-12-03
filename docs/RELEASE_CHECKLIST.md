# DKU Rule Finder — Final Release Candidate Checklist (Phase 7)

작성일: 2026-12-03

---

## 1. 자동 검증 완료 항목 (PASS)

- [x] **Phase 6 백업 커밋 확보**: `edd47c2`
- [x] **Python 데이터 파이프라인 테스트 (`pytest`)**: **3/3 PASSED**
- [x] **Vitest 전체 회귀 테스트 (9개 파일, 기준 완화 0건)**: **32/32 PASSED**
  - Phase 5.8 개발 100문항 Ablation: Top-1 **95%** / Top-3 **98%** (변동 없음)
  - Phase 5.8 블라인드 52문항: Top-1 **90.38%** / Top-3 **100%** (변동 없음)
  - Phase 6 Agent 15+ 시나리오: Task Completion **100%** / Calculation **100%** / Invalid Tool **0%**
- [x] **TypeScript 검사 및 Vite 프로덕션 빌드 (`tsc -b && vite build`)**: **PASS**
- [x] **초기 번들 코드 스플리팅**: 메인 JS `496.23 kB → 411.84 kB` (-17.0%), 13개 지연 청크 분리, `knowledge_graph.json`(702 KB) 비동기 후속 로딩
- [x] **신규 생성형 모델 다운로드 없이 기본 챗봇 즉시 사용 가능**: `llm.worker.ts` 초기 미로드 확인
- [x] **외부 LLM/임베딩 API 엔드포인트 0건 / 원본 PDF 0건 / 개인 경로 0건 (`dist/`)**: 확인 완료
- [x] **공식 규정 출처 URL 및 개정일 표시**: 확인 완료
- [x] **기능 플래그 (`src/config/featureFlags.ts`) 및 이전 안정 커밋 복구 경로**: 확보 완료
- [x] **GitHub Actions Pages 배포 워크플로우 (`.github/workflows/deploy-pages.yml`)**: 구성 완료

---

## 2. 배포 직후 사용자 실기기 수동 확인 필요 항목 (미검증 — 완료 미표시)

- [ ] **GitHub 원격 저장소 푸시 및 실제 공개 GitHub Pages URL 외부 접속 확인** (사용자 저장소 권한 및 승인 필요)
- [ ] **실제 모바일 기기(iOS Safari / Android Chrome) 320px~1920px 화면·키보드 동작 확인**
- [ ] **Chrome DevTools Lighthouse (FCP / LCP / INP / CLS) 및 Network 탭 외부 요청 0건 확인**
- [ ] **실GPU WebGPU 환경에서 `BrowserEvalLabModal`로 `Qwen3.5-0.8B` vs `Qwen3.5-2B` 실측 비교**
- [ ] **학칙 구조화 원문 공개 배포 범위 최종 확인 (공모전 출품 규정 기준)**
