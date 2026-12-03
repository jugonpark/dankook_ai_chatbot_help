# 단국學칙 AI — DKU Rule Finder

> **복잡한 학칙을 한 번의 질문으로.**  
> 단국대학교 대학혁신지원사업 **2026 CTL Championship 학생공모전** (캠퍼스 생활 영역) 출품작

[![Build & Test](https://img.shields.io/badge/Build-Vite%20%2B%20React%20%2B%20TS-0a2a5e)](#)
[![AI Search](https://img.shields.io/badge/AI-Transformers.js%20(Client--Side)-14499b)](#)
[![Zero Backend](https://img.shields.io/badge/Backend-Zero%20Server%20%2F%20No%20LLM%20API-10b981)](#)

---

## 프로젝트 소개

**단국學칙 AI (DKU Rule Finder)**는 단국대학교 학부생·대학원생이 공식 용어나 조항 번호를 몰라도 일상적인 자연어 질문으로 학칙과 시행세칙을 찾고, **핵심 답변·세부 조건·예외사항·관련 조항·원문·개정일·공식 출처**를 한눈에 확인할 수 있는 정적 웹 기반 AI 학칙 검색 서비스입니다.

### 핵심 특징
- **외부 LLM API 미사용 & 완전 정적 웹**: OpenAI/Gemini/Claude API Key나 상시 백엔드 서버 없이 GitHub Pages에서 \$0로 운영 가능합니다.
- **클라이언트 AI 하이브리드 검색**: Web Worker 내에서 `Transformers.js`(`Xenova/multilingual-e5-small`, `q8` ONNX) 의미 검색과 BM25 + 한국어 문자 2-gram + 유의어 확장 검색을 **Reciprocal Rank Fusion(RRF)**으로 결합합니다.
- **안전한 Fallback**: AI 모델 로딩 전이나 실행 실패 환경에서도 키워드·유의어 검색이 즉시(<1ms) 동작하며, 근거가 불충분한 질문에는 환각 없이 안전하게 거절합니다.
- **학부 / 대학원 완전 분리**: `학부생` · `대학원생` · `전체 규정` 범위 선택으로 타 과정 규정 혼입을 방지합니다.
- **개인정보 미수집**: 회원가입·로그인·서버 전송 없이 모든 질문이 브라우저 로컬에서만 처리됩니다.

---

## 포함 규정 (공식 출처: https://rule.dankook.ac.kr/)

| 규정번호 | 규정명 | 대상 | 현행 조항 | 개정일 |
| --- | --- | --- | ---: | --- |
| `2-1-1` | 학칙 | 학부 중심 | 104조 | 2026-08-31 |
| `2-1-2` | 학칙 시행세칙 | 학부 | 77조 | 2026-08-31 |
| `2-1-3` | 대학원 학칙 | 대학원 | 56조 | 2026-08-31 |
| `2-1-4` | 대학원 학칙 시행세칙 | 대학원 | 48조 | 2026-09-30 |

---

## 실측 검색 성능 (독립 학생 질문 60문항)

| 방식 | Top-1 Accuracy | Top-3 Accuracy | Recall@3 | MRR | 근거 없는 질문 거절률 | 평균 지연시간 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Lexical-only (BM25 + 2-gram) | 85.19% | 90.74% | 88.58% | 0.8854 | 33.33% | 0.62 ms |
| Semantic-only (multilingual-e5-small) | 77.78% | 90.74% | 87.65% | 0.8509 | 100.00% | 7.43 ms |
| **Hybrid (RRF)** | **85.19%** | **96.30%** | **92.28%** | **0.9093** | **100.00%** | **8.09 ms** |

---

## 빠른 실행

```bash
# 1. 의존성 설치
npm install

# 2. 개발 서버 실행
npm run dev

# 3. 테스트 및 프로덕션 빌드
npm test
npm run build
```

### 데이터 파이프라인 재실행 (학칙 개정 시)
```bash
python scripts/extract_documents.py
python scripts/parse_articles.py
python scripts/normalize_data.py
python scripts/build_references.py
python scripts/build_knowledge.py
python scripts/validate_data.py
python -m pytest tests/test_data_pipeline.py -v
npm run build:embeddings
npm run evaluate:search
```

---

## 문서 목록

- [PRD.md](docs/PRD.md) — 제품 요구사항 정의서
- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — 시스템 아키텍처 및 ADR
- [IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) — 단계별 개발 계획
- [DATA_SCHEMA.md](docs/DATA_SCHEMA.md) — 지식 데이터베이스 및 벡터 인덱스 스키마
- [DATA_QUALITY_REPORT.md](docs/DATA_QUALITY_REPORT.md) — 4종 공식 문서 추출·품질 검증 보고서
- [SEARCH_ENGINE.md](docs/SEARCH_ENGINE.md) — BM25 · n-gram · E5 임베딩 · RRF 검색 알고리즘 설명
- [TEST_REPORT.md](docs/TEST_REPORT.md) — 테스트·벤치마크 실측 결과 및 사용자 검증 프로토콜
- [DEPLOYMENT.md](docs/DEPLOYMENT.md) — GitHub Pages 배포 가이드 및 저작권 공개 범위 안내
- [MAINTENANCE.md](docs/MAINTENANCE.md) — 학칙 개정 시 업데이트 절차
- [AI_USAGE_LOG.md](docs/AI_USAGE_LOG.md) — 개발 과정 생성형 AI 활용 기록
- [PROGRESS.md](docs/PROGRESS.md) — 개발 진행 로그 및 한계 사항
