# DEPLOYMENT — GitHub Pages 정적 웹 배포 가이드

## 1. 배포 구조 및 정책 확인

- **정적 호스팅**: GitHub Pages (외부 LLM API Key 없음, 백엔드 서버 없음, 운영 비용 \$0).
- **하위 경로 대응**: `vite.config.ts`가 `VITE_BASE_PATH || './'`를 지원하며, `useRuleSearch.ts`가 `new URL(import.meta.env.BASE_URL, window.location.href)`로 `knowledge/*.json` 및 `embeddings.bin`을 불러오므로 `https://<username>.github.io/<repo-name>/` 하위 경로와 새로고침에서도 정상 동작합니다.
- **모델 파일 호스팅**: `Xenova/multilingual-e5-small` (원본 `intfloat/multilingual-e5-small`, MIT License) ONNX 파일은 Hugging Face Hub CDN에서 브라우저로 직접 다운로드·캐싱되므로 GitHub Pages의 저장소 용량 제한(권장 1 GB 이하, 단일 파일 100 MB 이하)을 전혀 초과하지 않습니다.
- **정적 지식 데이터 크기**: `public/knowledge/` 전체 합계 약 2.3 MB (`embeddings.bin` 607.5 KB 포함) — GitHub Pages 정책 내에서 매우 쾌적하게 서빙됩니다.

---

## 2. 저작권 및 공개 범위 주의사항 (중요)

- **원본 PDF 비공개**: `data/raw/` 및 `data/extracted/`는 `.gitignore`에 등록되어 있어 공개 Git 저장소에 업로드되지 않습니다.
- **규정 전문 재배포 확인**: 현재 `public/knowledge/articles.json`에는 검색 및 원문 펼쳐보기 기능을 위한 정제 텍스트가 포함되어 있습니다. 공개 저장소에 업로드하기 전에 단국대학교 공식 규정 텍스트의 재배포 허용 범위를 확인하시고, 전문 공개가 제한되는 경우 `articles.json`에서 `original_text`/`display_text`를 제거하고 검수 요약·조항 번호·공식 원문 링크(`https://rule.dankook.ac.kr/`) 중심으로 경량화하여 배포하시기 바랍니다.

---

## 3. GitHub Pages 배포 절차

1. GitHub에 새 저장소(예: `dku-rule-finder`) 생성 (사용자 권한 및 공개 범위 확인 후 진행).
2. 로컬에서 Git 초기화 및 푸시:
   ```bash
   git init
   git add .
   git commit -m "Initial release: DKU Rule Finder"
   git branch -M main
   git remote add origin https://github.com/<your-id>/dku-rule-finder.git
   git push -u origin main
   ```
3. GitHub 저장소 **Settings → Pages → Build and deployment → Source**에서 **GitHub Actions** 선택.
4. `.github/workflows/deploy.yml`이 자동으로 `npm ci` → `npm test` → `npm run build` → GitHub Pages 배포를 수행합니다.

---

## 4. 배포 전 최종 체크리스트

- [x] `npm install` / `npm ci` 정상 동작
- [x] `npm test` (Vitest 8/8) 통과
- [x] `npm run build` 정상 동작 (`dist/` 생성)
- [x] 외부 LLM API 호출 및 API Key 없음
- [x] `data/raw/` 원본 PDF `.gitignore` 제외 확인
- [ ] GitHub 공개 저장소 생성 및 실제 배포 URL 최종 접속 테스트 (사용자 계정 승인 후 진행)
