# MAINTENANCE — 학칙 개정 시 지식 데이터 업데이트 가이드

단국대학교 학칙 또는 시행세칙이 개정될 경우, 프론트엔드 코드를 수정하지 않고 **지식 데이터(`public/knowledge/`)만 재구축하여 재배포**할 수 있습니다.

## 업데이트 절차 (8단계)

1. **신규 공식 문서 배치**: 규정관리시스템(`https://rule.dankook.ac.kr/`)에서 개정된 공식 PDF를 내려받아 `data/raw/`의 기존 파일과 교체합니다.
2. **해시 비교 및 문서 점검**:
   ```bash
   python scripts/inspect_documents.py
   ```
   `data/reports/inspection_report.json`의 SHA-256 해시와 기존 `public/knowledge/manifest.json`의 해시를 비교해 변경된 문서를 식별합니다.
3. **추출 및 구조화 재실행**:
   ```bash
   python scripts/extract_documents.py
   python scripts/parse_articles.py
   python scripts/normalize_data.py
   python scripts/build_references.py
   ```
4. **변경 조항 검수**: 개정된 조항이 `scripts/build_knowledge.py`의 `VERIFIED_KNOWLEDGE`에 포함되어 있다면 요약·조건·예외사항을 개정 원문에 맞게 갱신합니다.
5. **지식 DB 생성 및 품질 검증**:
   ```bash
   python scripts/build_knowledge.py
   python scripts/validate_data.py
   python -m pytest tests/test_data_pipeline.py -v
   ```
6. **임베딩 및 `manifest.json` 재계산**:
   ```bash
   npm run build:embeddings
   ```
   이 명령은 새로운 `dataset_version`을 발급하고 `embeddings.bin`, `embedding_metadata.json`, `manifest.json`을 원자적으로 갱신합니다.
7. **검색 테스트 및 성능 재측정**:
   ```bash
   npm test
   npm run evaluate:search
   ```
8. **빌드 및 재배포**:
   ```bash
   npm run build
   git add public/knowledge/ docs/
   git commit -m "Update DKU regulations dataset"
   git push origin main
   ```
   GitHub Actions가 자동으로 테스트 후 GitHub Pages를 업데이트합니다.
