# Demo Video

[English](https://github.com/hyeonse-swing/demo-video/blob/main/README.md) · **한국어**

웹 흐름을 자막 MP4로 녹화하고 앱 실행 설정을 재사용할 수 있게 저장하는 CLI, Node.js 프로그래밍 API, 그리고 Codex 스킬 두 가지를 제공합니다. GitHub PR, 웹 URL, 저장된 Flow QA 실행에서 시작할 수 있어요. 자막 카드는 Hyeonse Design System의 둥근 모서리 스타일을 사용합니다.

Demo Video는 GitHub PR이나 웹 URL만으로 단독 사용할 수 있으며, Flow QA 등 다른 `@ihyeon` 패키지들과 함께 연계해 쓰는 구성은 [@ihyeon QA Suite 호환 허브](https://qa.hyeonse.dev/?lang=ko)에서 확인할 수 있습니다.

## 설치

`^22.13.0 || ^24.22.3 || >=26.13.1`에 해당하는 Node.js가 필요해요. 각 메이저 라인에서는 [2026년 11월 Node.js 보안 수정](https://nodejs.org/en/blog/vulnerability/november-2026-security-releases)이 포함된 최신 보안 패치(22.23.5+, 24.22.3+, 26.13.1+) 사용을 권장합니다. 런타임은 사전 컴파일된 JavaScript와 `playwright` 의존성만 사용하며 `tsx`·`esbuild` 런타임 의존성은 제거됐어요. 녹화에는 Chromium, `libx264`를 지원하는 FFmpeg, FFprobe가 필요합니다. GitHub PR 사용에는 Git과 GitHub CLI도 사용합니다.

```sh
npm install -g @ihyeon/demo-video
demo-video --version
demo-video install-browser
demo-video doctor
demo-video install-skills
```

설치 명령은 PowerShell과 Unix 셸에서 실행할 수 있어요. Codex에서도 쓰려면 `demo-video install-skills`로 두 스킬을 `~/.codex/skills` 또는 `CODEX_HOME` 아래의 스킬 폴더에 복사하세요. 경로를 직접 지정할 수 있고, 기존 복사본을 백업하고 교체하려면 `--update`를 붙이면 됩니다. 앱 프로필은 사용자 로컬 설정에 보관합니다.

Linux에서 Chromium 시스템 라이브러리가 빠져 있다면 `demo-video install-browser`에 `--with-deps`를 추가하세요. 녹화 전 로그인에 일반 브라우저 창이 필요하면 `demo-video install-browser --full`을 실행하세요. [로그인 상태 전달 절차](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/recording.md#sign-in-before-recording)

### FFmpeg / FFprobe 자동 탐색

Demo Video는 GPL 바이너리를 번들하지 않아요. 대신 아래 우선순위로 바이너리를 찾습니다.

1. CLI 플래그: `--ffmpeg <경로>` / `--ffprobe <경로>`
2. 패키지 환경 변수: `DEMO_VIDEO_FFMPEG` / `DEMO_VIDEO_FFPROBE`
3. 일반 환경 변수: `FFMPEG_PATH` / `FFPROBE_PATH`
4. 시스템 `PATH` (`ffmpeg` / `ffprobe`)
5. 프로젝트에 선택 설치된 npm 패키지(`ffmpeg-static` 또는 `@ffmpeg-installer/ffmpeg`, `ffprobe-static` 또는 `@ffprobe-installer/ffprobe`)

`demo-video doctor`는 각 바이너리가 어느 경로(`flag`, `env: ...`, `PATH`, `package: ...`)에서 선택됐는지 함께 표시합니다. 바이너리가 없거나 `libx264` 인코더가 빠져 있으면 OS별 설치 명령(`brew`, `apt-get`, `winget`, `choco`)과 선택 패키지(`ffmpeg-static`·`ffprobe-static`) 안내를 함께 출력해요.

## 저장한 QA 실행 재실행

```sh
demo-video replay ./saved-run --case TC-001 --out ./demo.mp4
# FFmpeg 없이 단일 웹 재실행 (WebM 폴백):
demo-video replay ./saved-run --case TC-001 --out ./demo.webm --format webm
```

`saved-run` 폴더에 `suite.json`과 `qa-report.json`을 넣으면 됩니다. Demo Video는 사전 컴파일된 자체 Node.js 런타임과 `playwright` 의존성만으로 실행하므로 `tsx`가 필요 없어요. `--dry-run`을 붙이면 대상 사이트에 접속하기 전에 두 파일을 검증할 수 있습니다. 기본 자막은 영어이고, `--lang ko`로 한국어를 선택할 수 있어요. 기본 출력 형식은 `mp4`(FFmpeg H.264)입니다. FFmpeg·FFprobe가 없는 환경에서는 단일 웹 재실행에 한해 `--format webm`과 `.webm` 출력 경로를 지정하면 Playwright가 화면 자막·클릭 강조와 함께 녹화한 WebM 파일을 바로 저장합니다. 여러 클립을 이어 붙이는 교차 환경 여정은 FFmpeg 기반 `--format mp4`가 필요합니다. 종료 코드 2는 검증 실패가 담긴 영상을 생성했다는 뜻입니다. [Flow QA 재실행 안내](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/flow-qa.md)

여러 환경을 오간 QA도 같은 명령으로 영상으로 만들어요. 두 JSON에 담긴 어드민·앱·웹 녹화를 실행 순서대로 합치고, 저장된 검증 결과와 실패 단계를 자막으로 표시합니다.

## 녹화 개인정보 보호

합성 테스트 데이터와 녹화 전용 프로필을 사용하세요. `--dry-run`은 사이트에 접속하지 않고 입력 파일을 검사해 대상 origin을 보여 줍니다. 웹 재실행은 기본적으로 루프백 대상에서 시작합니다. 원격 HTTPS 테스트 주소와 조작을 직접 검토한 경우에만 `--allow-remote` 또는 API의 `allowRemote: true`를 지정하세요. 메인 페이지 이동은 검토한 origin으로 제한됩니다. 테스트 앱은 실행 중 외부 리소스를 읽을 수 있습니다.

브라우저 녹화에서는 텍스트 입력란, 텍스트 영역, 수정 가능한 영역과 `[data-qa-private]` 영역을 가립니다. `--mask-selector '.customer-address'`를 반복 지정하거나 API에 `maskSelectors: ['.customer-address']`를 넘겨 다른 영역을 가릴 수 있습니다. Shadow DOM과 캔버스는 민감한 내용을 감싸는 요소를 지정하세요. 공유 전에는 팝업, 동적 콘텐츠, 자막과 여정 원본 클립을 포함해 전체 영상을 확인하세요. 저장된 여정은 기존 화면을 사용합니다.

재실행은 비공개 임시 폴더에서 처리하고 종료 시 폴더를 삭제합니다. POSIX에서 출력은 소유자만 읽고 쓸 수 있게 생성합니다. 원본 영상, `cuts.json`, 브라우저 프로필과 스킬 설치 백업은 공유·동기화 폴더 밖에 보관하세요. 보관 기간이 지나면 영상·로컬 입력·녹화 폴더와 복사본·백업을 함께 삭제하세요.

## 프로그래밍 API

`@ihyeon/demo-video`는 TypeScript 타입 선언(`.d.ts`)과 함께 ESM·CommonJS 이중 진입점을 제공합니다.

```ts
import {
  installSkills,
  replayFlowQa,
  resolveFfmpegBinaries,
  runDoctor,
} from '@ihyeon/demo-video';

const binaries = resolveFfmpegBinaries();
console.log(binaries.ffmpeg, binaries.ffprobe);

const health = await runDoctor();
if (!health.ok) {
  throw new Error('환경 진단 실패');
}

const replay = await replayFlowQa({
  runDir: './saved-run',
  caseId: 'TC-001',
  outPath: './demo.mp4',
  lang: 'ko',
  format: 'mp4', // 기본값. FFmpeg 없이 단일 웹 재실행 시 'webm'과 .webm 경로 지정
});
console.log(replay.format, replay.outcome, replay.outPath);

await installSkills({ update: true });
```

CommonJS 환경에서도 `const { replayFlowQa, runDoctor, resolveFfmpegBinaries, installSkills } = require('@ihyeon/demo-video')`로 같은 API를 호출할 수 있어요.

## 호환성

| 항목 | 지원 / 검증 범위 |
| --- | --- |
| **Node.js** | `engines.node`: `^22.13.0 \|\| ^24.22.3 \|\| >=26.13.1` (Node 27+를 막지 않아요). CI에서 Node 22.13.0(하한), 22.23.5, 24.22.3, 26.13.1을 검증하며 최신 보안 패치 사용을 권장합니다. |
| **모듈 형식 / 타입** | `exports` 기반 ESM(`import`)·CommonJS(`require`) 이중 지원, `dist/` 사전 컴파일 및 엄격한 `.d.ts` 제공(런타임 의존성은 `playwright`만 포함, `tsx`는 개발 전용). |
| **운영체제** | CI에서 Ubuntu 24.04(Linux), Windows Server 2025(Windows), macOS 15의 빈 npm 설치·ESM/CJS 로딩·스킬 설치·재실행·FFprobe H.264 MP4 검증을 확인했습니다. [호환성 실행 기록](https://github.com/hyeonse-swing/demo-video/actions/workflows/compatibility.yml) |
| **FFmpeg / FFprobe** | MP4 출력 및 교차 환경 여정 합성에 외부 바이너리(`libx264` 포함 FFmpeg, `ffprobe`)가 필요하며 GPL 바이너리는 번들하지 않아요. `--ffmpeg`·`--ffprobe` > `DEMO_VIDEO_FFMPEG`·`DEMO_VIDEO_FFPROBE` > `FFMPEG_PATH`·`FFPROBE_PATH` > `PATH` > 사용자 선택 설치 패키지(`ffmpeg-static`·`@ffmpeg-installer/ffmpeg`, `ffprobe-static`·`@ffprobe-installer/ffprobe`) 순으로 자동 탐색합니다. 단일 웹 재실행은 FFmpeg·FFprobe 없이 `--format webm`으로 녹화할 수 있어요. |
| **Chromium** | `demo-video install-browser`로 Playwright Chromium headless shell을 설치합니다(Linux는 `--with-deps`, 로그인용 일반 창은 `--full`). |
| **지원 Flow QA 보고서** | 단일 웹 재실행: `flow-qa/suite-1` + `flow-qa/report-1`(`open`, `click`, `fill`, `assertVisible`, `assertText`, `assertUrl`). 교차 환경 여정: `flow-qa/journey-1` + `flow-qa/journey-report-1`(내장 `video/webm`·`video/mp4` 클립 최대 32개 / 40 MiB). |
| **미검증 범위** | 홀수 비-LTS Node.js(23.x, 25.x), Node.js 27+(엔진 범위는 허용하지만 CI 미실행), Alpine/musl Linux 및 Windows ARM64, `libx264`가 없는 FFmpeg 빌드, 모바일 시뮬레이터 직접 녹화(Demo Video는 `flow-qa/journey-report-1`에 담긴 클립을 합성합니다). |

## 소스에서 샘플 녹화

```sh
git clone https://github.com/hyeonse-swing/demo-video.git
cd demo-video
npm ci
npm run build
npx playwright install chromium --only-shell
npm run demo:sample -- ./demo-video-sample.mp4
```

엄격한 CSP(Content Security Policy)를 적용한 로컬 주문 페이지를 시작합니다. 주문까지 스크롤하고 상세 화면을 새 탭에서 연 뒤 원래 탭으로 돌아가는 흐름을 녹화해요. 결과물은 영어 자막과 클릭 강조가 들어간 390×844 MP4입니다. `npm test`로 빌드와 함께 새 탭의 첫 문서, CSP 환경의 오버레이 위치, CLI·`doctor` 진단, 선택 FFmpeg 패키지 자동 탐색, 프로그래밍 ESM/CJS API, Node 버전 범위를 검증할 수 있어요.

## Codex에서 사용하기

- `$demo-video 이 PR의 변경 흐름을 모바일 크기로 녹화해줘.`
- `$demo-video https://example.com에서 상품 상세를 여는 흐름을 녹화해줘.`
- `$demo-video 저장된 Flow QA 실행의 TC-001을 녹화해줘.`
- `$demo-video-profile 이 앱의 녹화 프로필을 만들어줘.`

[웹 녹화](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/recording.md) · [GitHub PR 설정](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/pull-request.md) · [앱 프로필](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/app-profiles.md)

## npm 릴리스

`npm version patch --no-git-tag-version`(또는 `minor`)으로 `package.json`과 `package-lock.json`의 버전을 함께 올리세요. 새 버전을 `main`에 푸시하면 호환성 검사 통과 후 `dist/`를 빌드해 Trusted Publishing으로 npm에 게시합니다. 버전이 같으면 게시를 건너뛰고, 새 릴리스에서는 npm tarball과 소스 커밋을 확인합니다. [릴리스 워크플로](https://github.com/hyeonse-swing/demo-video/actions/workflows/compatibility.yml)

## 라이선스

이 프로젝트에는 [MIT 라이선스](https://github.com/hyeonse-swing/demo-video/blob/main/LICENSE)가 적용됩니다.
