# LOCAL LLM DEPLOYMENT — GitHub Pages 정적 배포 및 개인정보 보호 검증

## 1. 정적 배포 및 모델 호스팅 정책
- **GitHub Pages 호환성**: WebLLM 런타임(`@mlc-ai/web-llm`)은 정적 ES 모듈 번들로 빌드되며, 별도 백엔드 서버나 API Key가 전혀 필요하지 않습니다.
- **모델 파일 분리 호스팅**: `Qwen3.5-0.8B-q4f16_1-MLC`(~550MB) 및 `Qwen3.5-2B-q4f16_1-MLC`(~1.3GB) 가중치 파일은 Git 저장소에 포함하지 않으며, 사용자가 **명시적 동의**를 클릭한 경우에만 브라우저가 Hugging Face (`mlc-ai/*`, Apache-2.0) 정적 CDN에서 직접 다운로드하여 브라우저 Cache API / IndexedDB에 캐싱합니다.
- **HTTPS & WebGPU**: GitHub Pages는 기본 HTTPS를 제공하므로 WebGPU(`navigator.gpu`) 보안 컨텍스트 요구사항을 충족합니다.
- **캐시 안내**: 브라우저 캐시 삭제 또는 디스크 저장 공간 부족 시 모델이 재다운로드될 수 있음을 `AISettingsModal` 동의 화면에 명시했습니다.

## 2. 네트워크 및 개인정보 보호 검증
- **허용되는 정적 요청**: 정적 HTML/JS/CSS, `public/knowledge/*`, Hugging Face 정적 모델 가중치/WASM 파일.
- **금지되는 요청 (0건 검증)**: `dist/assets/*.js` 번들 감사 결과 `api.openai.com`, `generativelanguage.googleapis.com`, `api.anthropic.com`, `integrate.api.nvidia.com` 등 외부 LLM 추론 엔드포인트 참조 **0건**. 사용자 질문과 대화 기록은 100% 브라우저 내부에서만 처리됩니다.
