# DKU Rule Finder — Brand & Design System (Phase 7 Polish)

작성일: 2026-12-04  
정의 파일: `src/index.css`, `src/components/Brand/BrandMark.tsx`, `public/favicon.svg`, `public/og-share.svg`

---

## 1. 브랜드 심볼 (`BrandMark`)

- **콘셉트**: 대화 말풍선 + 펼쳐진 학칙(책) + AI 포인트를 결합한 독자적 벡터 SVG 심볼 (`40×40` viewBox).
- **저작권·브랜드 준수**: 단국대학교 공식 마스코트(단웅이)나 공식 UI 로고를 무단 복제하지 않았으며, 서비스 전역에 *"단국대학교 공식 서비스가 아닌 학생 공모전 프로젝트"*임을 명시합니다.
- **적용 위치**: 사이드바 헤더, 챗봇 첫 화면(52px), AI 답변 아바타 및 로딩 상태(32px), 파비콘(`public/favicon.svg`), 웹사이트 공유 이미지(`public/og-share.svg`).

---

## 2. Semantic Design Tokens (`src/index.css`)

| 토큰 | 값 | 용도 |
| --- | --- | --- |
| `--bg` | `#f5f7fa` | 앱 전체 배경 |
| `--surface` | `#ffffff` | 기본 카드·입력창·사이드바 표면 |
| `--surface-elevated` | `#f8fafc` | 보조 표면·검색창 내부 |
| `--primary` / `--primary-hover` | `#102e60` / `#0b2247` | DKU 딥 네이비 주 버튼·제목·사용자 말풍선 |
| `--accent` / `--accent-tint` | `#2563eb` / `#eef4ff` | 포커스 링·인용 번호·활성 탭·강조 수치 |
| `--text-primary` / `--text-secondary` | `#172033` / `#64748b` | 본문 및 보조 메타 텍스트 |
| `--border` | `#e2e8f0` | 카드·구분선 테두리 |
| `--success` / `--warning` / `--error` | `#059669` / `#d97706` / `#dc2626` | 완료 체크·주의사항·오류 상태 |

---

## 3. 타이포그래피 & 레이아웃 규칙

- **폰트 스택**: `'Pretendard Variable', 'Pretendard', -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Segoe UI', sans-serif` — 외부 웹폰트 CDN 차단을 방지해 초기 로딩 지연 0ms 유지(사용자 기기에 Pretendard 설치 시 자동 적용).
- **크기 체계**: 환영 헤드라인 `28~36px`, 본문 답변 `16px / line-height 1.7`, 보조 메타 `12~14px`, Agent 핵심 계산 수치 `22~24px bold`.
- **모바일 뷰포트 안전성**: `.h-dvh-safe` (`height: 100vh; height: 100dvh;`), `viewport-fit=cover`, `.pb-safe` (`env(safe-area-inset-bottom)`), 터치 버튼 최소 `44px` (`h-11 w-11`).
- **모션 접근성**: 메시지 등장 `160ms` (`animate-msg-in`), `@media (prefers-reduced-motion: reduce)` 완전 지원.
- **테마 정책**: 라이트 테마 단일 고대비 유지 (전 화면 다크모드 부분 반전으로 인한 명암 저하를 방지하기 위해 이번 출시에서는 안정적인 라이트 테마 유지).
