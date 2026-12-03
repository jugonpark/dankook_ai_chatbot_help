# 단잇 (DAN:IT) — Brand & Design System

작성일: 2026-12-04  
브랜드명: **단잇 (DAN:IT)** (대문자 + 노란색 콜론 `:` 유지)  
메인 슬로건: **단국과 학생을 잇다**  
서비스 설명: **단국대학교 대학생활 AI 도우미**  
정의 파일: `src/index.css`, `src/components/Brand/BrandMark.tsx`, `public/favicon.svg`, `public/og-share.png`, `public/brand/danit-*.svg`

---

## 1. 곰 마스코트 SVG 에셋 체계 (`BrandMark`)

승인된 브랜드 보드(`DANIT_brand_board.png`)의 형태·비율·표정(흰색 둥근 말풍선형 곰 얼굴, 네이비 학사모 + 노란 태슬, 하늘색 볼, 윙크 미소, 노란 포인트)을 유지한 독자적 벡터 SVG 에셋 4종을 개별 제작했습니다(학교 공식 로고·캐릭터 무단 복제 없음, 비공식 학생 프로젝트 명시).

| Variant | 파일 / 컴포넌트 | 적용 위치 |
| --- | --- | --- |
| `default` (기본형) | `BrandMark variant="default"` / `public/brand/danit-default.svg` | 첫 화면 환영 Hero (88px), 공유 이미지 |
| `compact` (단순화 아바타/앱아이콘) | `BrandMark variant="compact"` / `public/favicon.svg` | 사이드바 로고(34px), AI 답변 아바타(32px), 로딩 상태, 파비콘 |
| `study` (공부하는 버전) | `BrandMark variant="study"` / `public/brand/danit-study.svg` | Agent 학점 계산·재수강/학점포기 시뮬레이션 카드(40px) |
| `guide` (안내하는 버전) | `BrandMark variant="guide"` / `public/brand/danit-guide.svg` | Agent 졸업·취업·혜택 체크리스트 카드(40px), 서비스 소개(`AboutPage`, 72px) |

---

## 2. 확정 브랜드 컬러 팔레트 (`src/index.css`)

| 토큰 | Hex | 용도 |
| --- | --- | --- |
| `--primary` / `--primary-hover` | `#0B2D6B` / `#082252` | 브랜드 신뢰감 네이비 (로고, 주 버튼, 사용자 말풍선, 마스코트 외곽선) |
| `--accent` | `#2F6EF7` | 활동성·연결성 블루 (포커스 링, 강조 수치, 인용 번호, 진행률 바) |
| `--accent-tint` | `#E6F0FF` | 친근한 라이트 블루 (배지, 활성 탭, 슬로건 필) |
| `--surface` | `#FFFFFF` | 카드·입력창·사이드바 가독성 화이트 |
| `--highlight` | `#FFC83D` | 포인트 옐로우 (마스코트 태슬·반짝임, `DAN:IT` 콜론 등 소량 포인트 전용) |
| `--text-primary` / `--text-secondary` | `#172033` / `#64748b` | 고대비 본문 및 보조 텍스트 |

---

## 3. 타이포그래피, 접근성 & 모션 규칙

- **본문/보조/강조**: 본문 `16px / line-height 1.7`, 보조 `12~14px`, Agent 핵심 평점 수치 `22~24px bold`.
- **접근성**: 장식용 마스코트는 `aria-hidden="true"`, 의미 있는 메인 마스코트에는 `role="img" aria-label="단잇(DAN:IT) 곰 마스코트"` 제공.
- **모바일 & 모션**: `.h-dvh-safe` (`100vh` + `100dvh`), `viewport-fit=cover`, `.pb-safe`, 160ms `animate-msg-in`, `prefers-reduced-motion: reduce` 준수.
