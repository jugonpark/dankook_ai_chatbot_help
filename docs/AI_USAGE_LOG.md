# AI USAGE LOG — 개발 과정 생성형 AI 활용 기록

> **원칙**: 생성형 AI는 **개발 단계**(설계, 코드 작성, 데이터 파싱 디버깅, 원문 기반 검수 요약 작성, 평가 질문셋 구성)에서만 활용되었으며, **서비스 운영 단계**에서는 어떠한 외부 LLM 추론 API도 호출하지 않습니다.

| 날짜 | 개발 단계 | 활용 내용 | 검증 방법 |
| --- | --- | --- | --- |
| 2026-12-03 | 환경·문서 분석 | PyMuPDF 기반 PDF 점검 스크립트(`inspect_documents.py`) 작성 및 4종 PDF 헤더·부칙·별표 구조 분석 | 실제 4종 PDF(171쪽) 실행 및 JSON 리포트 육안 대조 |
| 2026-12-03 | 파싱·정규화 | `extract_documents.py`, `parse_articles.py`, `normalize_data.py`, `build_references.py` 구현 및 실제 엣지 케이스(`<별표>`, 부칙 내 `[별표]` 참조 오탐, `전부(과)` 중첩 괄호) 수정 | `validate_data.py` 오류 0건, `pytest` 3/3 통과 |
| 2026-12-03 | 지식 데이터 구축 | 실제 2026 공식 PDF 조항 원문을 직접 대조하여 21개 핵심 학생 질의 조항의 검수 요약·조건·예외사항·유의어 작성 (`build_knowledge.py`) | 원문 수치(3분의 1 결석, C+ 이하·6학점 재수강, 4학기·6학점 학점포기, 4학기 졸업유예, 석사 33학점 등) 1:1 대조 |
| 2026-12-03 | AI 검색 엔진 | `Transformers.js` (`Xenova/multilingual-e5-small` q8) 사전 임베딩 파이프라인(`build_embeddings.mjs`), Lexical/Semantic/Hybrid RRF, Confidence Gate 구현 및 실측 분포 기반 보정 | `vitest` 8/8 통과, 60문항 벤치마크 실측 (Hybrid Top-1 85.19%, Top-3 96.30%, 거절률 100%) |
| 2026-12-03 | 프론트엔드·문서화 | React + TypeScript + Tailwind 모바일 우선 챗봇 UI, Web Worker, 학칙 탐색기, GitHub Actions 워크플로 및 프로젝트 문서 일체 작성 | `tsc -b && vite build` 성공 |
