# DKU Rule Finder — Deployment Readiness Report (GitHub Pages & Contest Submission)

작성일: 2026-12-03  
빌드 버전: Phase 6 완료 (`tsc -b && vite build` PASS)

---

## 1. 배포 준비 체크리스트 (자동 검증 완료 vs 실기기 수동 확인 필요)

| 점검 항목 | 상태 | 근거 / 비고 |
| --- | --- | --- |
| **프로덕션 정적 빌드 (`tsc -b && vite build`)** | **검증 완료 (PASS)** | `dist/index.html`, `dist/assets/*` 정상 생성 (1723 modules) |
| **GitHub Pages 상대 경로(`base`) 호환성** | **검증 완료 (PASS)** | `vite.config.ts` `base: './'` 및 `import.meta.env.BASE_URL` 기반 정적 JSON/BIN 로딩 |
| **외부 LLM/임베딩 API 호출 0건** | **검증 완료 (PASS)** | `dist/assets/*.js` 내 OpenAI/Anthropic/Gemini/Cohere 엔드포인트 **0건** |
| **별도 백엔드 서버 미사용 (완전 Serverless)** | **검증 완료 (PASS)** | 모든 검색·대화·Agent·WebGPU 추론이 브라우저 Worker 내부에서 실행 |
| **공식 출처 URL 및 개정일 표시** | **검증 완료 (PASS)** | 4종 공식 규정(`2026-08-31` 등) 개정일·시행일 및 `https://rule.dankook.ac.kr/` 링크 포함 |
| **원본 PDF 비공개 유지 (`.gitignore`)** | **검증 완료 (PASS)** | `data/raw/*.pdf`는 Git 저장소에서 제외, 구조화된 공개 조항 JSON만 배포 |
| **로컬 LLM 미지원 기기 안전 폴백** | **코드·단위 테스트 완료** | WebGPU 미지원 시 기본 **빠른 대화 모드 (Phase 4 + Phase 5.8 + Phase 6 Rule Agent)** 자동 동작 |
| **모델 다운로드 실패·취소 처리** | **코드·단위 테스트 완료** | 사용자 명시적 동의 후 다운로드, 중단·언로드·캐시 삭제·Device Lost/OOM 격리 구현 |
| **실제 GitHub Pages 외부 접속 & 모바일 브라우저 실기기 테스트** | **수동 확인 필요 (미검증)** | GitHub 원격 저장소 푸시 및 스마트폰(iOS Safari / Android Chrome) 실접속은 배포 직후 직접 확인 필요 |
| **실제 브라우저 네트워크 요청 및 WebGPU `0.8B`/`2B` 실측** | **수동 확인 필요 (미검증)** | DevTools Network 탭 및 `AI 설정 → 실제 모델 비교 평가 실행 (100문항)`으로 실기기 확인 권장 |

---

## 2. 배포 전 안전 롤백 및 기능 토글 전략

- **Git 백업 체크포인트**:
  - Phase 5.8 동결 안정 버전: `7fe3909`
  - Phase 5.7 완료 버전: `e3e0923`
  - Phase 5.6 완료 버전: `c4605ed`
- **Agent 개별 비활성화 가능 구조**: `src/services/agent/toolRegistry.ts`의 각 도구 `enabled` 플래그 또는 `ConversationEngine` 내 `agentOrchestrator.tryHandleTurn` 호출만 비활성화하면 Phase 5.8 안정 검색 챗봇으로 즉시 전환할 수 있습니다.

---

## 3. GitHub Pages 배포 명령 안내

```bash
npm run build
# dist/ 폴더를 GitHub Pages(gh-pages 브랜치 또는 GitHub Actions deploy-pages)로 배포
```
