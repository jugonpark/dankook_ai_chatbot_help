# DATA SCHEMA — DKU Rule Finder 지식 데이터베이스 스키마

모든 정적 지식 데이터는 `public/knowledge/`에 저장되며, `manifest.json`의 `dataset_version`으로 문서 데이터와 바이너리 임베딩의 버전 일치 여부를 검증합니다.

## 1. `articles.json` (조항 단위 지식 레코드)

```json
{
  "id": "DKU-2-1-2-ARTICLE-7",
  "regulation_id": "2-1-2",
  "regulation_name": "학칙 시행세칙",
  "audience": "undergraduate",
  "chapter": "제3장 수강신청",
  "section": "",
  "article_number": "제7조",
  "article_title": "동일과목 재수강",
  "original_text": "원문 보존 텍스트 (개정 이력 태그 포함)",
  "display_text": "개정 태그를 정제한 가독성 원문",
  "paragraphs": [
    {
      "number": 1,
      "symbol": "①",
      "text": "항 본문",
      "items": [{ "number": 1, "text": "호 본문" }]
    }
  ],
  "tables": ["DKU-2-1-2-TABLE-1"],
  "summary": "검수된 학생 친화 요약 (미검수 시 빈 문자열)",
  "conditions": ["세부 적용 조건 목록"],
  "exceptions": ["예외사항 및 주의점 목록"],
  "keywords": ["검색 키워드"],
  "synonyms": ["학생 일상 표현 유의어"],
  "example_questions": ["대표 예상 질문"],
  "related_articles": [
    {
      "target_id": "DKU-2-1-2-ARTICLE-7-3",
      "type": "same_topic",
      "label": "학칙 시행세칙 제7조의3(학점포기)",
      "basis": "shared_academic_topic"
    }
  ],
  "external_references": ["외부 규정명"],
  "revision_date": "2026-08-31",
  "effective_date": "2026-08-31",
  "revision_history": ["2011-09-26", "2024-08-12"],
  "source_file": "(2-1-2)학칙 시행세칙(20260831)_일부개정.pdf",
  "source_url": "https://rule.dankook.ac.kr/",
  "source_locator": { "page_start": 2, "page_end": 3 },
  "status": "active",
  "review_status": "verified"
}
```

### 주요 설계 규칙
- **고유 ID**: `DKU-{규정번호}-ARTICLE-{조번호}` (가지번호 `제7조의2` → `DKU-2-1-2-ARTICLE-7-2`).
- **삭제 조항**: `status: "deleted"`로 이력을 보존하되, `chunks.json` 및 기본 검색 인덱스에서는 제외합니다.
- **시행일(`effective_date`)**: 부칙에 명시적 시행일(`YYYY-MM-DD`)이 확인된 경우에만 기록하며, 그렇지 않으면 `null`로 유지합니다(예: 대학원 학칙 `2-1-3`의 `"2026학년도 2학기부터 시행한다"`).
- **검수 상태(`review_status`)**: 원문 대조를 완료한 요약 조항만 `"verified"`로 표기하며, 나머지 조항은 `"pending"`으로 유지해 UI에서 원문 발췌 중심으로 투명하게 안내합니다.

## 2. `chunks.json` & `embeddings.bin` & `embedding_metadata.json`
- **Article-aware Chunking**: 현행 조항 285개에 대해 조항 단위 기본 청크 285개 + 긴 조항(500자 이상 & 2개 항 이상)에 대한 항 단위 하위 청크 120개 = 총 **405개 청크**.
- `embeddings.bin`: `405 × 384 × 4 bytes = 622,080 bytes (607.5 KB)`의 L2-정규화 `Float32Array` 바이너리.
- `embedding_metadata.json`: 각 청크의 `article_id`, `audience`, `paragraph_number`와 모델 파라미터(`Xenova/multilingual-e5-small`, `q8`, `mean`, `normalize: true`, `query: `/`passage: `) 기록.

## 3. `manifest.json`
- `dataset_version`: 4개 원본 PDF의 SHA-256 해시 조합으로 생성(`2026.09.30-de3e2673`).
- 브라우저 Web Worker가 초기화 시 `manifest.dataset_version === embedding_metadata.dataset_version`을 확인하여 호환되지 않는 인덱스의 동시 사용을 방지합니다.
