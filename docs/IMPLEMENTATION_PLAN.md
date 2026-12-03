# IMPLEMENTATION PLAN — DKU Rule Finder (단국學칙 AI)

## 단계별 실행 계획

| 단계 | 작업 내용 | 주요 산출물 | 검증 기준 |
| --- | --- | --- | --- |
| **Phase 0** | 환경 점검, 입력 PDF 4종 구조 분석, 설계 문서 작성 | `scripts/inspect_documents.py`, `PRD.md`, `ARCHITECTURE.md`, `IMPLEMENTATION_PLAN.md` | 4종 PDF 해시·페이지·조항 패턴 확인 |
| **Phase 1** | PDF 텍스트·표 추출, 페이지 헤더 제거, 페이지 경계 문맥 복구 | `scripts/extract_documents.py` | 171쪽 전체 무누락 추출 |
| **Phase 2** | 장/절/조(가지번호)/항/호/삭제조항/부칙/별표 구조화 파싱 및 정규화 | `scripts/parse_articles.py`, `scripts/normalize_data.py` | 조항 ID 고유성, 삭제조항 분리, 부칙 시행일 보존 |
| **Phase 3** | 조항 간 참조 그래프(직접/시행세칙/주제/외부 미해결) & Article-aware Chunking | `scripts/build_references.py`, `scripts/build_knowledge.py` | 학칙↔시행세칙 연결 및 하위 청크 매핑 확인 |
| **Phase 4** | 검색 보조 데이터(요약, 조건, 예외, 키워드, 유의어, 예상 질문) 구축 및 데이터 품질 검증 | `scripts/validate_data.py`, `docs/DATA_SCHEMA.md`, `docs/DATA_QUALITY_REPORT.md` | Pytest 검증 통과, 누락·오류 0건 확인 |
| **Phase 5** | `@huggingface/transformers` (`Xenova/multilingual-e5-small`) 사전 임베딩 생성 & `embeddings.bin` 출력 | `scripts/build_embeddings.mjs`, `public/knowledge/embeddings.bin`, `manifest.json` | 384차원 정규화 벡터 수 = 청크 수 일치 |
| **Phase 6** | 클라이언트 검색 엔진(BM25, n-gram, Cosine, RRF, Reference, Confidence, Response Builder) & Web Worker 구현 | `src/services/*.ts`, `src/workers/search.worker.ts` | Vitest 단위 테스트 통과 |
| **Phase 7** | React + Tailwind UI 구현 (메인/챗봇/학칙 탐색/시스템 안내, 모바일 반응형, Fallback 상태 표시) | `src/components/**`, `src/pages/**`, `src/App.tsx` | `npm run build` 성공, Playwright/브라우저 동작 확인 |
| **Phase 8** | 60+ 독립 학생 질문셋 기반 검색 성능 평가(BM25 vs Semantic vs Hybrid) 및 튜닝 | `data/evaluation/test_queries.json`, `scripts/evaluate_search.mjs`, `docs/TEST_REPORT.md` | Top-1/Top-3/MRR/Recall/지연시간 실측 기록 |
| **Phase 9** | GitHub Actions 워크플로, 배포·유지보수·AI 활용 문서화 및 최종 검증 | `.github/workflows/deploy.yml`, `README.md`, `DEPLOYMENT.md`, `MAINTENANCE.md`, `AI_USAGE_LOG.md`, `SEARCH_ENGINE.md` | 정적 빌드·테스트 전체 통과 |
