# SEARCH ENGINE — 브라우저 기반 하이브리드 AI 검색 엔진 설계

## 1. 전체 검색 파이프라인

```mermaid
flowchart TD
  Q["사용자 자연어 질문 + 범위(학부/대학원/전체)"] --> W["Web Worker (search.worker.ts)"]
  W --> L["Lexical Engine<br/>BM25 + 2-gram + 조항번호 직접매칭 + 유의어 확장"]
  W --> E["Transformers.js<br/>Xenova/multilingual-e5-small (q8 ONNX)<br/>'query: ' + 질문 -> 384d L2 벡터"]
  E --> S["Semantic Engine<br/>embeddings.bin (607.5 KB) Cosine Similarity<br/>항 하위청크 -> 상위 조항 max 집계"]
  L --> F["Reciprocal Rank Fusion (RRF, k=60)<br/>+ 정확한 조항번호 우선 부스트"]
  S --> F
  F --> C["Confidence Gate<br/>실측 분포 기반 근거 판정 (high/medium/low/none)"]
  C --> R["Reference Expansion + Response Builder"]
```

---

## 2. 세부 알고리즘 설명

### A. Lexical Search (`src/services/lexicalSearch.ts`)
1. **토큰화 & 한국어 조사 제거**: 공백 토큰과 함께 흔한 한국어 조사·어미(`은/는/이/가/을/를/하나요/되나요` 등)를 제거한 어간 토큰을 생성하고, 질의 불용어(`알려줘`, `어떻게`, `기준` 등)를 제외합니다.
2. **학생 일상어 → 공식 용어 확장**: `학고 → 학사경고`, `씨플/C+ → 동일과목 재수강`, `과목을 삭제 → 학점포기`, `졸업을 미루 → 학사학위취득 유예`, `공결 → 유고결석 출석인정` 등 조사를 포함한 일상 표현을 연결합니다. 단, 서로 다른 제도(`학점포기 ≠ 재수강`, `휴학 ≠ 졸업유예`)는 혼동하지 않도록 분리했습니다.
3. **BM25 (`k1=1.5, b=0.75`)**: 조항 제목·키워드·유의어에 가중치를 부여하여 IDF 기반 관련도 점수를 계산합니다.
4. **한국어 문자 2-gram 오버랩**: `학점포가`, `취득학졈`, `학사경과` 등 오타나 띄어쓰기 오류가 포함된 질문에서도 제목·키워드와의 부분 문자열 일치를 복구합니다.
5. **정확한 조항번호/규정명 직접 매칭**: `학칙 제33조`, `학칙 시행세칙 제7조의3`, `대학원 학칙 제17조`처럼 조항 번호를 직접 지정한 경우 최우선 부스트를 적용합니다.

### B. Semantic Search (`src/services/embedding.ts`, `src/services/semanticSearch.ts`)
- **모델**: `Xenova/multilingual-e5-small` (`dtype: 'q8'`, 384차원, mean pooling, L2 normalize).
- **E5 Prefix 준수**: 문서 청크는 빌드 타임에 `passage: `, 사용자 질문은 런타임에 `query: ` 접두사를 동일하게 적용합니다.
- **Article-aware Chunking 집계**: 긴 조항은 항 단위 하위 청크(`#p1`, `#p2`, ...)로도 임베딩되어 있으므로, Cosine Similarity(= L2 정규화 벡터의 내적)를 계산한 뒤 동일 `article_id`에 대해 최고 점수를 채택하고 매칭된 항 번호(`matchedParagraph`)를 보존합니다.
- **실행 백엔드**: WebGPU 사용 가능 시 자동 가속, 미지원 시 WASM(CPU)으로 자동 실행, 모델 다운로드·실행 실패 시 `lexical-only` 모드로 자동 전환합니다.

### C. Hybrid Fusion (`src/services/hybridSearch.ts`)
- BM25 점수(0~35)와 Cosine Similarity(0~1)는 스케일이 다르므로 직접 합산하지 않고 **Reciprocal Rank Fusion (RRF)**으로 순위를 통합합니다:
  $$\text{RRF}(d) = \frac{1.0}{60 + r_{\text{lex}}(d)} + \frac{1.15}{60 + r_{\text{sem}}(d)} + \mathbb{I}_{\text{exact}}(d)\cdot 0.08$$

### D. Confidence Gate (`src/services/confidence.ts`)
- 60개 독립 평가 질문셋의 실측 분포(`multilingual-e5-small` 한국어 질의에서 도메인 내 질문은 주로 `sem ≥ 0.855` 또는 `lex ≥ 6.0`, 도메인 외 캠퍼스 생활 질문은 `sem ∈ [0.81, 0.85]`, `lex < 6.0`)를 기반으로 임계값을 보정했습니다.
- 근거가 부족한 질문은 `confidence = 'none'`으로 판정하여 환각 없이 안전 거절 안내문을 출력합니다.
