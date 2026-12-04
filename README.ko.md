# Demo Video

[English](README.md) · **한국어**

웹 흐름을 자막 MP4로 녹화하고, 앱의 실행 설정을 재사용할 수 있게 저장하는 Codex 스킬 두 가지를 제공합니다. GitHub PR, 웹 URL, 저장된 Flow QA 실행에서 시작할 수 있어요. 자막 카드는 Hyeonse Design System의 둥근 모서리 스타일을 사용합니다.

## 설치

Node.js 22.x는 22.23.5 이상, 24.x는 24.22.3 이상, 26.x는 26.13.1 이상이 필요합니다. 이 최소 버전에는 [2026년 11월 Node.js 보안 수정](https://nodejs.org/en/blog/vulnerability/november-2026-security-releases)이 포함돼 있어요. 녹화에는 Chromium, libx264를 지원하는 FFmpeg, FFprobe가 필요합니다. GitHub PR 사용에는 Git과 GitHub CLI도 사용합니다.

```sh
git clone https://github.com/hyeonse-swing/demo-video.git
cd demo-video
npm ci
npx playwright install chromium --only-shell
node scripts/install.mjs
```

설치 스크립트는 PowerShell과 Unix 셸에서 실행할 수 있으며, 두 스킬을 `~/.codex/skills` 또는 `CODEX_HOME` 아래의 스킬 폴더에 복사합니다. 기존 스킬을 백업하고 교체하려면 `node scripts/install.mjs --update`를 실행하세요. Linux에서 브라우저 시스템 의존성이 빠져 있다면 Chromium 설치 명령에 `--with-deps`를 추가하세요. Flow QA 재실행에서 이 저장소의 Playwright와 tsx를 쓰려면 `DEMO_VIDEO_RUNTIME`에 저장소의 절대 경로를 지정하세요.

녹화 전에 로그인하려면 `npx playwright install chromium`으로 전체 Chromium을 설치하고 [로그인 상태 전달 절차](skills/demo-video/references/recording.md#sign-in-before-recording)를 따르세요.

### 검증한 환경

macOS 26.6.2(Apple Silicon)에서 Node.js 24.22.3, Playwright 1.65.2, tsx 4.23.15, FFmpeg 7.1로 새 설치와 MP4 생성을 확인했습니다. macOS의 Node.js 22.23.5와 26.13.1에서도 회귀 테스트가 통과했어요. 호환성 워크플로는 Ubuntu 24.04와 Windows Server 2025에서 Node.js 최소 지원 버전 세 가지를 각각 검사합니다. 새 의존성과 Chromium을 설치하고, PowerShell에서 쓸 수 있는 설치 스크립트와 Flow QA 실행 파일 재생을 확인한 뒤 합성 샘플 MP4를 FFprobe로 검증합니다. [호환성 실행 기록](https://github.com/hyeonse-swing/demo-video/actions/workflows/compatibility.yml)

## 샘플 녹화

```sh
npm run demo:sample -- ./demo-video-sample.mp4
```

엄격한 CSP(Content Security Policy)를 적용한 로컬 주문 페이지를 시작합니다. 주문까지 스크롤하고 상세 화면을 새 탭에서 연 뒤 원래 탭으로 돌아가는 흐름을 녹화해요. 결과물은 영어 자막과 클릭 강조가 들어간 390×844 MP4입니다. `npm test`로 새 탭의 첫 문서, CSP 환경의 오버레이 위치, Node 최소 버전을 검증할 수 있어요.

## Codex에서 사용하기

- `$demo-video 이 PR의 변경 흐름을 모바일 크기로 녹화해줘.`
- `$demo-video https://example.com에서 상품 상세를 여는 흐름을 녹화해줘.`
- `$demo-video 저장된 Flow QA 실행의 TC-001을 녹화해줘.`
- `$demo-video-profile 이 앱의 녹화 프로필을 만들어줘.`

Flow QA 재실행의 입력은 기존 실행의 `suite.json`과 `qa-report.json`입니다. 기본 자막은 영어예요. 한국어 자막은 프롬프트에서 요청하거나 재실행 스크립트에 `--lang ko`를 지정하세요. [Flow QA 재실행 안내](skills/demo-video/references/flow-qa.md)

[웹 녹화](skills/demo-video/references/recording.md) · [GitHub PR 설정](skills/demo-video/references/pull-request.md) · [앱 프로필](skills/demo-video/references/app-profiles.md)

## 라이선스

이 프로젝트에는 [MIT 라이선스](LICENSE)가 적용됩니다.
