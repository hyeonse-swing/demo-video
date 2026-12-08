# Demo Video

**English** · [한국어](https://github.com/hyeonse-swing/demo-video/blob/main/README.ko.md)

Two Codex skills for recording a web flow as a captioned MP4 and saving reusable app setup. Start from a GitHub PR, a web URL, or a saved Flow QA run. Caption cards use Hyeonse Design System with rounded corners.

Demo Video works standalone from any GitHub PR or web URL; when pairing it with Flow QA or other `@ihyeon` packages, see the [@ihyeon QA Suite compatibility hub](https://qa.hyeonse.dev/).

## Install

Requires Node.js matching `^22.13.0 || ^24.22.3 || >=26.13.1` (the latest security-patched release in each line — such as 22.23.5+, 24.22.3+, or 26.13.1+ with the [November 2026 Node.js security fixes](https://nodejs.org/en/blog/vulnerability/november-2026-security-releases) — is recommended). Recording also requires Chromium, FFmpeg with `libx264`, and FFprobe. GitHub PR workflows use Git and the GitHub CLI.

```sh
npm install -g @ihyeon/demo-video
demo-video --version
demo-video install-browser
demo-video doctor
demo-video install-skills
```

The installer runs in PowerShell and Unix shells. Run `demo-video install-skills` when you want Codex discovery. It copies both skills into the `skills` folder under `CODEX_HOME` or `~/.codex`. Add `--update` to replace an existing copy and keep a backup. You can also pass an explicit skill directory. App profiles stay in your local configuration.

On Linux, add `--with-deps` to `demo-video install-browser` if system libraries are missing. For a headed sign-in browser, use `demo-video install-browser --full`. [Sign-in handoff](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/recording.md#sign-in-before-recording)

If FFmpeg or FFprobe is not on `PATH`, pass `--ffmpeg <path>` and `--ffprobe <path>` to `demo-video doctor` or `demo-video replay`, or set `FFMPEG_PATH` / `FFPROBE_PATH` (or `DEMO_VIDEO_FFMPEG` / `DEMO_VIDEO_FFPROBE`). When a dependency is missing or lacks `libx264`, `demo-video doctor` reports the exact failing capability and prints an OS-specific install command (`brew`, `apt-get`, `winget`, or `choco`).

## Replay two saved QA files

```sh
demo-video replay ./saved-run --case TC-001 --out ./demo.mp4
```

Place `suite.json` and `qa-report.json` in `saved-run`. Demo Video runs on its own with its packaged Playwright and tsx dependencies. Use `--dry-run` to validate the pair before contacting the test site. Captions default to English. Add `--lang ko` for Korean captions. Exit code 2 means the replay failed its checks and still produced an MP4. [Replay details](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/flow-qa.md)

For a saved cross-environment journey, the same command renders the captured admin, app, and web footage in order. It uses the recorded QA outcome and caption timings. The two JSON files contain the whole recorded journey, including the clips.

## Compatibility

| Area | Supported / Verified |
| --- | --- |
| **Node.js** | `engines.node`: `^22.13.0 \|\| ^24.22.3 \|\| >=26.13.1` (Node 27+ is not capped). CI verifies Node 22.13.0 (floor), 22.23.5, 24.22.3, and 26.13.1. Latest security patches are recommended. |
| **Operating systems** | Verified in CI on Ubuntu 24.04 (Linux), Windows Server 2025 (Windows), and macOS 15 (fresh npm install, skill install, replay, and FFprobe H.264 MP4 check). [Compatibility runs](https://github.com/hyeonse-swing/demo-video/actions/workflows/compatibility.yml) |
| **FFmpeg / FFprobe** | External system binaries required: FFmpeg compiled with `libx264` and `ffprobe` (GPL binaries are not bundled). Configurable via `--ffmpeg` / `--ffprobe`, `FFMPEG_PATH` / `FFPROBE_PATH`, or `DEMO_VIDEO_FFMPEG` / `DEMO_VIDEO_FFPROBE`. |
| **Chromium** | Playwright Chromium headless shell installed via `demo-video install-browser` (`--with-deps` on Linux, `--full` for headed sign-in). |
| **Flow QA reports** | Single-target web replay: `flow-qa/suite-1` + `flow-qa/report-1` (`open`, `click`, `fill`, `assertVisible`, `assertText`, `assertUrl`). Cross-environment journey: `flow-qa/journey-1` + `flow-qa/journey-report-1` (embedded `video/webm` and `video/mp4` clips, up to 32 clips / 40 MiB). |
| **Not verified** | Odd non-LTS Node.js lines (23.x, 25.x); Node.js 27+ (allowed by `>=26.13.1`, not yet CI-tested); Alpine/musl Linux and Windows ARM64; FFmpeg builds without `libx264`; live native mobile simulator capture (Demo Video composites pre-recorded clips from `flow-qa/journey-report-1`). |

## Reproduce a recording from source

```sh
git clone https://github.com/hyeonse-swing/demo-video.git
cd demo-video
npm ci
npx playwright install chromium --only-shell
npm run demo:sample -- ./demo-video-sample.mp4
```

The sample starts a local order page with a strict Content Security Policy. The recording scrolls to an order, opens its details in a new tab, and returns to the original tab. The output is a 390×844 MP4 with English captions and click highlighting. Use `npm test` to check the first document in a site-opened tab, overlay layout under CSP, CLI and `doctor` diagnostics, and the Node version range.

## Use in Codex

- `$demo-video Record this PR in a mobile viewport.`
- `$demo-video Record the product detail flow at https://example.com.`
- `$demo-video Record TC-001 from this saved Flow QA run.`
- `$demo-video-profile Create a reusable profile for this app.`

[Web recording](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/recording.md) · [GitHub PR setup](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/pull-request.md) · [App profiles](https://github.com/hyeonse-swing/demo-video/blob/main/skills/demo-video/references/app-profiles.md)

## npm releases

Update `package.json` and `package-lock.json` together with `npm version patch --no-git-tag-version` (or `minor`). A push to `main` with a higher version publishes to npm through Trusted Publishing after all compatibility checks pass. The workflow skips publication when the version stays the same and verifies the published tarball and source commit for each release. [Release workflow](https://github.com/hyeonse-swing/demo-video/actions/workflows/compatibility.yml)

## License

The project is licensed under the [MIT License](https://github.com/hyeonse-swing/demo-video/blob/main/LICENSE).
