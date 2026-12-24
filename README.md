# Demo Video

**English** · [한국어](https://github.com/hyeonse-swing/demo-video/blob/main/README.ko.md)

CLI, programmatic Node.js API, and two Codex skills for recording a web flow as a captioned MP4 and saving reusable app setup. Start from a GitHub PR, a web URL, or a saved Flow QA run. Caption cards use Hyeonse Design System with rounded corners.

Demo Video works standalone from any GitHub PR or web URL; when pairing it with Flow QA or other `@ihyeon` packages, see the [@ihyeon QA Suite compatibility hub](https://qa.hyeonse.dev/).

## Install

Requires Node.js matching `^22.13.0 || ^24.22.3 || >=26.13.1` (the latest security-patched release in each line — such as 22.23.5+, 24.22.3+, or 26.13.1+ with the [November 2026 Node.js security fixes](https://nodejs.org/en/blog/vulnerability/november-2026-security-releases) — is recommended). Runtime dependencies are precompiled JavaScript + `playwright` only (zero `tsx` / `esbuild` runtime dependency). Recording also requires Chromium, FFmpeg with `libx264`, and FFprobe. GitHub PR workflows use Git and the GitHub CLI.

```sh
npm install -g @ihyeon/demo-video
demo-video --version
demo-video install-browser
demo-video doctor
demo-video install-skills
```

The installer runs in PowerShell and Unix shells. Run `demo-video install-skills` when you want Codex discovery. It copies both skills into the `skills` folder under `CODEX_HOME` or `~/.codex`. Add `--update` to replace an existing copy and keep a backup. You can also pass an explicit skill directory. App profiles stay in your local configuration.

On Linux, add `--with-deps` to `demo-video install-browser` if system libraries are missing. For a headed sign-in browser, use `demo-video install-browser --full`. [Sign-in handoff](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/recording.md#sign-in-before-recording)

### FFmpeg / FFprobe resolution

Demo Video does not bundle GPL binaries. Binaries are resolved in this precedence order:

1. CLI flags: `--ffmpeg <path>` / `--ffprobe <path>`
2. Package environment variables: `DEMO_VIDEO_FFMPEG` / `DEMO_VIDEO_FFPROBE`
3. Standard environment variables: `FFMPEG_PATH` / `FFPROBE_PATH`
4. System `PATH` (`ffmpeg` / `ffprobe`)
5. Optional user-installed npm packages in your project (`ffmpeg-static` or `@ffmpeg-installer/ffmpeg`; `ffprobe-static` or `@ffprobe-installer/ffprobe`)

`demo-video doctor` reports which source resolved each binary (`flag`, `env: ...`, `PATH`, or `package: ...`). When a dependency is missing or lacks `libx264`, `demo-video doctor` prints an OS-specific install command (`brew`, `apt-get`, `winget`, or `choco`) along with the optional `ffmpeg-static` / `ffprobe-static` fallback.

## Replay two saved QA files

```sh
demo-video replay ./saved-run --case TC-001 --out ./demo.mp4
# Without FFmpeg (single-target web replay fallback):
demo-video replay ./saved-run --case TC-001 --out ./demo.webm --format webm
```

Place `suite.json` and `qa-report.json` in `saved-run`. Demo Video runs on its own precompiled Node.js runtime and `playwright` dependency (no `tsx` required). Use `--dry-run` to validate the pair before contacting the test site. Captions default to English. Add `--lang ko` for Korean captions. The default output format is `mp4` (H.264 via FFmpeg). For single-target web replays in environments without FFmpeg/FFprobe, pass `--format webm` with a `.webm` output path to save Playwright's recorded WebM directly with on-screen captions and click highlights. Multi-clip cross-environment journeys require `--format mp4` with FFmpeg. Exit code 2 means the replay failed its checks and still produced a video. [Replay details](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/flow-qa.md)

For a saved cross-environment journey, the same command renders the captured admin, app, and web footage in order. It uses the recorded QA outcome and caption timings. The two JSON files contain the whole recorded journey, including the clips.

## Recording privacy

Use synthetic test data and a dedicated recording profile. `--dry-run` checks the saved input without opening the site and reports its origin. Live web replay defaults to loopback. Use `--allow-remote` (`allowRemote: true` in the API) after reviewing the exact remote HTTPS test target and actions. Main-page navigation stays on the reviewed origin. The app may load other resources during replay.

Text inputs, textareas, editable areas, and sections marked `[data-qa-private]` are hidden during browser recording. Add repeatable `--mask-selector '.customer-address'` options or pass `maskSelectors: ['.customer-address']` to conceal other rendered areas. Mark the host around sensitive shadow DOM or canvas content. Review every output before sharing, including popups, dynamic content, captions, and saved journey clips. A stitched journey uses its existing pixels with the local report and suite.

Replay uses a private temporary workspace and deletes it when the export finishes. The output is created with owner-only permissions on POSIX. Keep raw clips, `cuts.json`, browser profiles, and skill-install backups outside shared or synchronized folders. Set a retention period and delete the videos, local inputs, recording directory, and any copies or backups when they expire.

## Programmatic API

`@ihyeon/demo-video` exposes dual ESM and CommonJS entrypoints with TypeScript declarations (`.d.ts`):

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
  throw new Error('Environment checks failed');
}

const replay = await replayFlowQa({
  runDir: './saved-run',
  caseId: 'TC-001',
  outPath: './demo.mp4',
  lang: 'en',
  format: 'mp4', // default; pass 'webm' with a .webm outPath for single-web replay without FFmpeg
});
console.log(replay.format, replay.outcome, replay.outPath);

await installSkills({ update: true });
```

CommonJS consumers can load the same functions with `const { replayFlowQa, runDoctor, resolveFfmpegBinaries, installSkills } = require('@ihyeon/demo-video')`.

## Compatibility

| Area | Supported / Verified |
| --- | --- |
| **Node.js** | `engines.node`: `^22.13.0 \|\| ^24.22.3 \|\| >=26.13.1` (Node 27+ is not capped). CI verifies Node 22.13.0 (floor), 22.23.5, 24.22.3, and 26.13.1. Latest security patches are recommended. |
| **Module formats & types** | Dual ESM (`import`) and CommonJS (`require`) via `exports`, precompiled to `dist/` with strict `.d.ts` declarations (`playwright` is the only runtime dependency; `tsx` is dev-only). |
| **Operating systems** | Verified in CI on Ubuntu 24.04 (Linux), Windows Server 2025 (Windows), and macOS 15 (fresh npm install, ESM/CJS import, skill install, replay, and FFprobe H.264 MP4 check). [Compatibility runs](https://github.com/hyeonse-swing/demo-video/actions/workflows/compatibility.yml) |
| **FFmpeg / FFprobe** | External binaries required for MP4 output and journey stitching: FFmpeg compiled with `libx264` and `ffprobe` (GPL binaries are not bundled). Resolved via `--ffmpeg` / `--ffprobe` > `DEMO_VIDEO_FFMPEG` / `DEMO_VIDEO_FFPROBE` > `FFMPEG_PATH` / `FFPROBE_PATH` > `PATH` > optional user-installed `ffmpeg-static` / `@ffmpeg-installer/ffmpeg` and `ffprobe-static` / `@ffprobe-installer/ffprobe`. Single-target web replays can use `--format webm` without FFmpeg/FFprobe. |
| **Chromium** | Playwright Chromium headless shell installed via `demo-video install-browser` (`--with-deps` on Linux, `--full` for headed sign-in). |
| **Flow QA reports** | Single-target web replay: `flow-qa/suite-1` + `flow-qa/report-1` (`open`, `click`, `fill`, `assertVisible`, `assertText`, `assertUrl`). Cross-environment journey: `flow-qa/journey-1` + `flow-qa/journey-report-1` (embedded `video/webm` and `video/mp4` clips, up to 32 clips / 40 MiB). |
| **Not verified** | Odd non-LTS Node.js lines (23.x, 25.x); Node.js 27+ (allowed by `>=26.13.1`, not yet CI-tested); Alpine/musl Linux and Windows ARM64; FFmpeg builds without `libx264`; live native mobile simulator capture (Demo Video composites pre-recorded clips from `flow-qa/journey-report-1`). |

## Reproduce a recording from source

```sh
git clone https://github.com/hyeonse-swing/demo-video.git
cd demo-video
npm ci
npm run build
npx playwright install chromium --only-shell
npm run demo:sample -- ./demo-video-sample.mp4
```

The sample starts a local order page with a strict Content Security Policy. The recording scrolls to an order, opens its details in a new tab, and returns to the original tab. The output is a 390×844 MP4 with English captions and click highlighting. Use `npm test` to run the build and verify the first document in a site-opened tab, overlay layout under CSP, CLI and `doctor` diagnostics, optional FFmpeg package auto-detection, programmatic ESM/CJS APIs, and the Node version range.

## Use in Codex

- `$demo-video Record this PR in a mobile viewport.`
- `$demo-video Record the product detail flow at https://example.com.`
- `$demo-video Record TC-001 from this saved Flow QA run.`
- `$demo-video-profile Create a reusable profile for this app.`

[Web recording](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/recording.md) · [GitHub PR setup](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/pull-request.md) · [App profiles](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/app-profiles.md)

## npm releases

Update `package.json` and `package-lock.json` together with `npm version patch --no-git-tag-version` (or `minor`). A push to `main` with a higher version builds `dist/` and publishes to npm through Trusted Publishing after all compatibility checks pass. The workflow skips publication when the version stays the same and verifies the published tarball and source commit for each release. [Release workflow](https://github.com/hyeonse-swing/demo-video/actions/workflows/compatibility.yml)

## License

The project is licensed under the [MIT License](https://github.com/hyeonse-swing/demo-video/blob/main/LICENSE).
