# Demo Video

GitHub PR 또는 웹 URL에서 사용자 흐름을 녹화하고, 자막·클릭 강조·확대가 들어간 로컬 MP4를 만드는 Codex 스킬 프로젝트입니다.
자막은 Hyeonse Design System의 다크 테마 Card와 Badge를 둥근 모서리로 표시합니다.

## 설치

```sh
./scripts/install.sh
```

`$CODEX_HOME/skills`에 설치합니다. `CODEX_HOME`이 없으면 `~/.codex/skills`를 사용합니다. 기존 설치를 업데이트할 때는 `./scripts/install.sh --update`로 이전 버전을 백업한 뒤 교체할 수 있습니다.

녹화에는 Node.js 20 이상, Playwright Chromium, FFmpeg(`libx264` 포함), FFprobe가 필요합니다. GitHub PR에서 시작할 때는 `git`과 `gh`도 사용합니다. Codex는 [녹화 안내](skills/demo-video/references/recording.md)에 따라 작업 디렉터리에 실행 도구를 준비하거나 기존 도구를 재사용합니다.

## 사용

- **녹화** `$demo-video 이 PR의 변경 화면을 모바일 크기로 30초 안에 보여줘`
- **URL 녹화** `$demo-video https://example.com에서 상품 상세를 여는 흐름을 녹화해줘`
- **Flow QA 케이스 녹화** `$demo-video 이 Flow QA 실행 폴더의 TC-001을 영어 자막 영상으로 뽑아줘`
- **앱 설정 생성** `$demo-video-profile 이 저장소의 고객 웹 데모 설정을 만들어줘`

Flow QA 케이스는 `suite.json`과 `qa-report.json` 두 파일로 연결합니다. Demo Video가 자체 Playwright로 웹 케이스를 다시 실행하고 MP4를 만듭니다. 영어 자막이 기본이고, 한국어는 `--lang ko`로 선택할 수 있습니다. [CLI 예제와 지원 범위](skills/demo-video/references/flow-qa.md)

앱 설정이 없는 환경에서는 저장소와 URL에서 직접 실행 방법을 찾습니다. 반복 녹화할 앱의 설정은 [앱 프로필 형식](skills/demo-video/references/app-profiles.md)에 맞춰 `~/.config/demo-video/profiles/`에 저장합니다. 앱별 문서와 설정은 각 사용자가 연결합니다.

## 구성

- [demo-video](skills/demo-video/SKILL.md)에서 PR·URL 확인, 브라우저 녹화, MP4 합성, 영상 검증을 안내합니다.
- [demo-video-profile](skills/demo-video-profile/SKILL.md)에서 로컬 앱 프로필을 작성합니다.
- `scripts/install.sh`로 두 스킬을 함께 설치합니다.
