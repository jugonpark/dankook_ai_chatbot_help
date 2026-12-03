# DKU Rule Finder — GitHub Pages Deployment Guide (Phase 7)

작성일: 2026-12-03

---

## 1. 배포 환경 구성 확인
- **Vite Base 설정 (`vite.config.ts`)**: `base: process.env.VITE_BASE_PATH || './'` — GitHub Pages 저장소 하위 경로(`https://<user>.github.io/<repo>/`)와 루트 경로 모두 호환.
- **정적 데이터 및 Worker 경로**: 모든 지식 JSON/BIN은 `import.meta.env.BASE_URL` 기준 상대 경로로 로딩되며, ES Module Worker(`worker.format = 'es'`)로 번들링됩니다.
- **HTTPS & WebGPU**: GitHub Pages는 기본 HTTPS를 제공하므로 Chrome/Edge에서 `navigator.gpu`(WebGPU)가 정상 노출됩니다.
- **모델 라이선스**: `Xenova/multilingual-e5-small` (MIT), `Qwen3.5-0.8B` / `Qwen3.5-2B` (Apache-2.0) — 클라이언트 브라우저가 공식 공개 저장소에서 직접 다운로드·캐시합니다.

---

## 2. GitHub Actions 자동 배포 절차 (`.github/workflows/deploy-pages.yml`)

1. GitHub 저장소의 **Settings → Pages → Build and deployment → Source**를 **`GitHub Actions`**로 설정합니다.
2. 로컬 변경사항을 검토 후 승인된 저장소에 푸시합니다:
   ```bash
   git add -A
   git commit -m "Release candidate: Phase 7 production optimization"
   git push origin master
   ```
3. `.github/workflows/deploy-pages.yml`이 자동으로 다음 단계를 수행합니다:
   - `npm ci` (깨끗한 의존성 설치)
   - `npm run build` (`tsc -b && vite build`)
   - `dist/assets/` 내 외부 LLM API 엔드포인트 0건 자동 검증
   - `actions/deploy-pages`로 정적 배포

---

## 3. 장애 대응 및 이전 안정 버전 복구

- **기능 플래그 긴급 비활성화**: `src/config/featureFlags.ts`에서 `ENABLE_LOCAL_LLM` 또는 `ENABLE_AGENT`를 `false`로 전환 후 재배포하면 기본 안정 검색 챗봇으로 즉시 축소 운영 가능합니다.
- **Git 안정 커밋 복구**:
  - Phase 6 완료 안정 커밋: `edd47c2`
  - Phase 5.8 동결 검색 안정 커밋: `7fe3909`
  ```bash
  git checkout <commit-hash>
  npm ci && npm run build
  ```
