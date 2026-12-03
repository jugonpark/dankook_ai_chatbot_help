# DKU Rule Finder — Privacy & Network Security Report (Phase 7)

작성일: 2026-12-03

---

## 1. 정적 번들 보안·개인정보 자동 감사 결과 (`dist/`)

| 감사 항목 | 검사 결과 | 비고 |
| --- | ---: | --- |
| **외부 LLM 추론 API 엔드포인트 (`api.openai.com`, `api.anthropic.com`, `generativelanguage.googleapis.com`, `api.cohere.ai`)** | **0건** | 완전 무API·브라우저 On-device 추론 |
| **원본 PDF/HWP 파일 `dist/` 포함 여부** | **0건** | `data/raw/*.pdf`는 `.gitignore`로 격리, 구조화된 공개 조항 JSON만 포함 |
| **개발자 개인 로컬 경로 (`C:\Users\jugon`) 노출 여부** | **0건** | 소스맵 비활성화(`sourcemap: false`) |
| **회원가입·로그인·추적 분석 스크립트** | **0건** | 개인정보 수집 없음 |

---

## 2. 허용 네트워크 요청 vs 금지 네트워크 요청

- **허용되는 정적/클라이언트 요청**:
  1. GitHub Pages 정적 웹 리소스 (`index.html`, `dist/assets/*.js`, `*.css`, `*.wasm`)
  2. 공식 지식 데이터 (`public/knowledge/*.json`, `*.bin`)
  3. 브라우저 ONNX/WebGPU 모델 가중치 다운로드 (Hugging Face / MLC 모델 저장소 — 사용자 기기 로컬 캐시)
  4. 사용자가 직접 클릭한 공식 단국대학교 홈페이지 링크 (`rule.dankook.ac.kr`, `portal.dankook.ac.kr` 등)
- **금지되는 요청 (코드 내 부재 확인)**:
  - 외부 LLM/임베딩 추론 API 호출, 사용자 질문·대화 기록 외부 전송, 사용자 동의 없는 분석/트래킹.
- **정적 호스팅 접속 로그 안내**: 정적 파일 및 모델 다운로드 시 호스팅 제공자(GitHub Pages / Hugging Face CDN)에 일반적인 HTTP 접속 정보(IP, User-Agent 등)가 전달될 수 있으나, **사용자 질문 내용과 AI 추론 자체는 외부 서버로 전송되지 않고 전량 브라우저 내부에서 실행됩니다.**

---

## 3. 사용자 데이터 제어 기능
- **대화 기록 전체 삭제**: 설정 모달(`SettingsModal.tsx`)에서 로컬 저장소(`localStorage`) 대화 세션 일괄 삭제 가능.
- **로컬 AI 모델 캐시 삭제 / 메모리 해제**: AI 설정 모달(`AISettingsModal.tsx`)에서 `Qwen3.5-0.8B` / `2B` 캐시 개별 삭제 및 `unloadModel` 가능.
- **평가 JSON 내보내기 안내**: `BrowserEvalLabModal.tsx`에서 내보낸 JSON은 로컬 기기에만 저장되며 외부 공유 전 개인정보 포함 여부 확인 안내를 제공합니다.
- **실제 브라우저 Network 탭 검증**: 배포 URL 접속 후 DevTools Network 탭에서 질문 입력 시 외부 POST 요청 0건임을 최종 수동 확인하는 것을 권장합니다.
