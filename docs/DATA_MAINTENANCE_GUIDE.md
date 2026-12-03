# DKU Rule Finder — Data Maintenance Guide (Phase 7)

작성일: 2026-12-03

---

## 1. 지식 데이터 메타데이터 및 버전 정합성

`public/knowledge/manifest.json` 및 `embedding_metadata.json`에 다음 항목이 기록되어 있으며, `search.worker.ts`는 `embMeta.dataset_version === manifest.dataset_version`이 일치할 때만 벡터 인덱스를 활성화하여 호환되지 않는 데이터·인덱스 혼용을 차단합니다.

- `dataset_version`: `2026-08-31-v1` (최신 개정일 기반)
- `generated_at` (수집/생성일시), `latest_revision_date` (최신 원본 개정일), `official_source_url` (`https://rule.dankook.ac.kr/`)
- 문서별 `revision_date`, `effective_date`, `source_file`, `sha256` 해시
- `embedding.model_id` (`Xenova/multilingual-e5-small`), `dtype` (`q8`), `dimensions` (`384`), `binary_sha256`
- 지식 그래프: `public/knowledge/knowledge_graph.json` (`schema_version: 1.0.0`, 673노드 / 1,474엣지)

---

## 2. 학칙 개정 시 데이터 재구축 절차

1. 단국대학교 공식 규정집(`https://rule.dankook.ac.kr/`)에서 개정 PDF 4종을 내려받아 `data/raw/`에 배치합니다 (`.gitignore` 대상이므로 Git에 커밋하지 않음).
2. 파싱 및 검증 파이프라인 실행:
   ```bash
   python scripts/parse_articles.py
   python scripts/build_knowledge_graph.py
   python -m pytest tests/test_data_pipeline.py -v
   ```
3. 임베딩 인덱스 재생성 (Node.js):
   ```bash
   node scripts/build_embeddings.mjs
   ```
4. 전체 회귀 테스트 및 빌드 확인:
   ```bash
   npm test
   npm run build
   ```

---

## 3. 학사일정·장학·혜택 정보 최신성 관리
- `public/knowledge/life_items.json`의 각 항목은 `verified_date`와 공식 `source_url`을 포함합니다.
- 매 학기 개강 전 학사일정·장학금 신청 기간·교내 소프트웨어 라이선스 정책 변경 여부를 점검하고, 공식 페이지 확인 안내를 유지합니다.
