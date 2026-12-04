# Demo Video

**English** · [한국어](README.ko.md)

Two Codex skills for recording a web flow as a captioned MP4 and saving reusable app setup. Start from a GitHub PR, a web URL, or a saved Flow QA run. Caption cards use Hyeonse Design System with rounded corners.

## Install

Use Node.js 22.23.5+, 24.22.3+, or 26.13.1+ within those LTS release lines. These minimums include the [November 2026 Node.js security fixes](https://nodejs.org/en/blog/vulnerability/november-2026-security-releases). Recording requires Chromium, FFmpeg with libx264, and FFprobe. GitHub PR workflows also use Git and the GitHub CLI.

```sh
git clone https://github.com/hyeonse-swing/demo-video.git
cd demo-video
npm ci
npx playwright install chromium --only-shell
node scripts/install.mjs
```

The installer runs in PowerShell and Unix shells. It copies both skills into `~/.codex/skills` or the skill directory under `CODEX_HOME`. Run `node scripts/install.mjs --update` to replace an existing copy and keep a backup. On Linux, add `--with-deps` to the Chromium install command if the browser's system dependencies are missing. Set `DEMO_VIDEO_RUNTIME` to this checkout's absolute path to reuse its locked Playwright and tsx installation for Flow QA replay.

To sign in before recording, install full Chromium with `npx playwright install chromium` and use the [sign-in handoff](skills/demo-video/references/recording.md#sign-in-before-recording).

### Verified setup

Clean installation and MP4 generation passed on macOS 26.6.2 (Apple silicon) with Node.js 24.22.3, Playwright 1.65.2, tsx 4.23.15, and FFmpeg 7.1. The regression suite also passed on macOS with Node.js 22.23.5 and 26.13.1. The compatibility workflow runs a clean install and records a synthetic sample MP4 on Ubuntu 24.04 and Windows Server 2025 at each of the three minimum Node.js versions. Each job installs fresh dependencies and Chromium, exercises the PowerShell-compatible installer and the Flow QA archive path, and verifies its MP4 with FFprobe. [Compatibility runs](https://github.com/hyeonse-swing/demo-video/actions/workflows/compatibility.yml)

## Reproduce a recording

```sh
npm run demo:sample -- ./demo-video-sample.mp4
```

The sample starts a local order page with a strict Content Security Policy. The recording scrolls to an order, opens its details in a new tab, and returns to the original tab. The output is a 390×844 MP4 with English captions and click highlighting. Use `npm test` to check the first document in a site-opened tab, overlay layout under CSP, and the Node version floor.

## Use in Codex

- `$demo-video Record this PR in a mobile viewport.`
- `$demo-video Record the product detail flow at https://example.com.`
- `$demo-video Record TC-001 from this saved Flow QA run.`
- `$demo-video-profile Create a reusable profile for this app.`

Flow QA replay uses `suite.json` and `qa-report.json` from an existing run. Captions default to English. Request Korean in your prompt or pass `--lang ko` to the replay script. [Flow QA replay](skills/demo-video/references/flow-qa.md)

[Web recording](skills/demo-video/references/recording.md) · [GitHub PR setup](skills/demo-video/references/pull-request.md) · [App profiles](skills/demo-video/references/app-profiles.md)

## License

The project is licensed under the [MIT License](LICENSE).
