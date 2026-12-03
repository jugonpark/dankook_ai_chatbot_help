# ARCHITECTURE — DKU Rule Finder (단국學칙 AI)

## 1. 시스템 개요

본 시스템은 **오프라인 데이터 구축 파이프라인(Build-time)**과 **브라우저 정적 실행 앱(Run-time)**으로 완전히 분리됩니다.

```mermaid
flowchart LR
  subgraph Build["A. 데이터 구축 단계 (개발자 PC)"]
    PDF["공식 PDF 4종<br/>data/raw/"] --> EX["extract_documents.py<br/>PyMuPDF 텍스트+표 추출"]
    EX --> PA["parse_articles.py<br/>장/절/조/항/부칙/별표 파싱"]
    PA --> NM["normalize_data.py<br/>정규화·삭제조항·시행일 분리"]
    NM --> RF["build_references.py<br/>직접/교차/외부 참조 그래프"]
    RF --> KN["build_knowledge.py<br/>조항별 요약·조건·예외·유의어 구축"]
    KN --> EM["build_embeddings.mjs / .py<br/>multilingual-e5-small 벡터화"]
    EM --> OUT["public/knowledge/<br/>JSON + embeddings.bin + manifest.json"]
    OUT --> VA["validate_data.py & evaluate_search.py"]
  end

  subgraph Runtime["B. 서비스 운영 단계 (사용자 브라우저 / GitHub Pages)"]
    UI["React + Vite + Tailwind UI"] <--> WK["Web Worker<br/>search.worker.ts"]
    WK --> LEX["Lexical Search<br/>BM25 + Char n-gram + 조항직접매칭"]
    WK --> SEM["Semantic Search<br/>Transformers.js (WASM/WebGPU)<br/>Cosine Similarity"]
    LEX --> RRF["Hybrid Fusion (RRF)<br/>+ Scope Filter + Reference Expansion"]
    SEM --> RRF
    RRF --> RB["Response Builder + Confidence Gate"]
    RB --> UI
  end
```

---

## 2. 핵심 아키텍처 결정 (ADR)

### ADR-01: 클라이언트 전용 임베딩 & 사전 계산 벡터 인덱스
- **결정**: 문서 임베딩은 빌드 타임에 `Xenova/multilingual-e5-small`(384차원, `quantized`/`q8` ONNX)으로 사전 계산하여 `public/knowledge/embeddings.bin`(`Float32Array`, L2-normalized)으로 저장합니다.
- **이유**: 사용자 브라우저에서는 질문 1건만 임베딩하면 되므로 추론 비용이 최소화되며, 외부 API Key나 백엔드 서버가 전혀 필요 없습니다.
- **호환성 보장**: 빌드 타임과 런타임 모두 동일한 `@huggingface/transformers` + `Xenova/multilingual-e5-small` + `pooling: 'mean'` + `normalize: true` + E5 prefix(`passage: ` / `query: `)를 사용하여 벡터 공간 불일치를 원천 차단합니다.

### ADR-02: Article-aware Chunking + Sub-chunk 지원
- **결정**: 기본 검색 단위는 **조항(`Article`)**이며, 600자 이상이거나 복수 항(①②③...)이 있는 긴 조항은 **항 단위 하위 청크(`sub_chunk`)**를 추가 임베딩합니다.
- **이유**: `multilingual-e5-small`의 최대 토큰 길이(512 tokens) 초과로 인한 내용 잘림을 방지하고, 하위 청크가 매칭되어도 항상 상위 조항의 제목·조건·예외사항·참조 관계를 함께 반환합니다.

### ADR-03: Web Worker 격리 및 Progressive Enhancement
- **결정**: 지식 데이터 로딩, BM25/n-gram 인덱싱, Transformers.js 모델 로딩 및 추론을 모두 `src/workers/search.worker.ts`에서 수행합니다.
- **이유**: 메인 UI 스레드 차단을 방지하고, 앱 진입 즉시 Lexical 인덱스를 준비하여 AI 모델 다운로드 전에도 0.1초 이내 검색이 가능하도록 합니다. 모델 로딩 실패 시 자동으로 `lexical-only` 모드로 전환하고 UI에 상태를 명확히 표시합니다.

### ADR-04: 버전 무결성 (`manifest.json`)
- **결정**: `public/knowledge/manifest.json`에 데이터셋 버전, 문서별 SHA-256 해시, 임베딩 모델 ID, 양자화 옵션, 차원수, 청크 수를 기록합니다.
- **이유**: 앱 시작 시 `articles.json`과 `embeddings.bin`의 `dataset_version` 및 벡터 길이를 검증하여 불일치 상태에서 잘못된 유사도 계산이 일어나는 것을 방지합니다.

### ADR-05: GitHub Pages 정적 배포 및 라우팅
- **결정**: Vite `base: './'`(또는 저장소명 기반 환경변수 `VITE_BASE_PATH`)를 사용하고, 뷰 전환은 클라이언트 상태/Hash 기반 라우팅으로 처리하여 GitHub Pages 하위 경로(`/dku-rule-finder/`) 및 새로고침 시 404 오류를 방지합니다.

---

## 3. 데이터 흐름 및 디렉터리 책임

- `data/raw/`: 원본 공식 PDF (`.gitignore` 제외)
- `data/extracted/`: PyMuPDF 페이지별 텍스트·표 중간 추출물 (`.gitignore` 제외)
- `data/processed/`: 파싱·정규화·검증 완료된 조항/부칙/별표 JSON
- `data/evaluation/`: 독립 평가 질문셋(60+ 문항) 및 검색 성능 벤치마크 결과
- `data/reports/`: 문서 점검, 파싱 품질, 평가 리포트 JSON
- `public/knowledge/`: 브라우저가 직접 fetch하는 정적 지식 데이터 및 바이너리 임베딩
- `scripts/`: Python 데이터 파이프라인 및 Node.js 임베딩/평가 스크립트
- `src/`: React + TypeScript + Tailwind 프론트엔드 및 검색 엔진
