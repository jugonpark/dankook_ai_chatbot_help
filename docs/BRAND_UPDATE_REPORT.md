# 단잇 (DAN:IT) 브랜드 리브랜딩 적용 보고서

작성일: 2026-12-04  
작업 전 체크포인트 커밋: `7442aa6`  
기준 참고 자료: `DANIT_brand/ANTIGRAVITY_PROMPT.md`, `DANIT_brand_handoff.md`, `assets/DANIT_brand_board.png`

---

## 1. 브랜드 전환 요약

| 항목 | 변경 전 | 변경 후 |
| --- | --- | --- |
| **서비스명** | 단국學칙 AI (DKU Rule Finder) | **단잇 (DAN:IT)** (대소문자 및 노란색 콜론 `:` 유지) |
| **슬로건** | — | **단국과 학생을 잇다** |
| **설명** | AI 학칙 검색 서비스 | **단국대학교 대학생활 AI 도우미** |
| **브랜드 컬러** | `#102E60` / `#2563EB` / `#EEF4FF` | **`#0B2D6B` / `#2F6EF7` / `#E6F0FF` / `#FFFFFF` / `#FFC83D`(소량 포인트)** |
| **마스코트** | 일반 책/말풍선 심볼 | **승인된 곰 마스코트 기반 개별 SVG 4종 (`default`, `compact`, `study`, `guide`)** |
| **공유 이미지** | `public/og-share.svg` | **`public/og-share.png` (1200×630 실제 PNG 렌더링) + `public/favicon.svg`** |

---

## 2. 실제 코드 적용 내역

- **개별 SVG 에셋 제작**:
  - `src/components/Brand/BrandMark.tsx` (`BrandMark` 4종 + `DanitWordmark`)
  - `public/brand/danit-default.svg`, `public/brand/danit-study.svg`, `public/brand/danit-guide.svg`, `public/favicon.svg`, `public/og-share.png`
- **주요 UI 전면 반영**:
  - `src/index.css`: 확정 5색 팔레트 토큰 반영
  - `index.html`: `<title>단잇 (DAN:IT) — 단국대학교 대학생활 AI 도우미</title>`, `og:image` `./og-share.png`
  - `src/components/Layout/Header.tsx` & `Sidebar.tsx`: `BrandMark(compact)` + `DanitWordmark` + *"단국대학교 대학생활 AI 도우미"*
  - `src/pages/ChatPage.tsx`: Hero 대형 `BrandMark(default, 88px)` + `DanitWordmark` + *"단국과 학생을 잇다"* + *"당신의 단국생활을 더 쉽게. / 입학부터 졸업까지, 무엇이든 물어보세요."*, 대화 아바타 및 로딩 상태 `BrandMark(compact, 32px)`
  - `src/components/Chat/AgentResultPanel.tsx`: 학점 계산·비교 카드에 `study` 마스코트, 졸업·취업·혜택 체크리스트 카드에 `guide` 마스코트 적용
  - `src/pages/AboutPage.tsx`, `AnswerCard.tsx`, `README.md`: 명칭 및 `guide` 마스코트 통일, 비공식 학생 공모전 프로젝트 고지 유지
- **호환성 유지**: 내부 `localStorage` 키(`dku-rule-finder:*`), 검색 엔진, 대화 엔진, Local LLM, Agent, 평가 데이터셋은 일절 변경하지 않았습니다.

---

## 3. 검증 결과 및 미검증 항목

- **Pytest / Vitest / TypeScript / Vite Build**: 아래 최종 검증에서 전 항목 PASS (기존 32개 테스트 및 검색·Agent 성능 변동 없음).
- **SVG 에셋 시각 검증**: PyMuPDF로 `danit-default`, `danit-study`, `danit-guide`, `favicon.svg` 및 `public/og-share.png`(1200×630)를 실제 PNG로 렌더링하여 육안 검수 완료.
- **미검증 항목**: 에이전트 환경에 Chrome 원격 디버깅이 없어 실제 브라우저 화면(320/360/390px 모바일 및 데스크톱) 자동 스크린샷은 미수행 상태입니다. 로컬 미리보기(`http://localhost:5173/`)에서 직접 확인 후 원격 푸시 승인을 진행해 주세요.
