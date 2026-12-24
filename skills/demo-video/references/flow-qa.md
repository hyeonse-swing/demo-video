# Record a saved Flow QA case

Use the private run directory containing `suite.json` and `qa-report.json` and an explicit case ID. These two files are the entire interface. Demo Video checks the saved snapshot hash. For a single-web case, it replays the steps and checks against the saved URL with its own Playwright runtime. For a recorded journey, it renders the actual clips embedded in the report. Both work without the Flow QA package on the recording machine.

```sh
demo-video replay \
  /path/to/workspace/.flowqa/runs/RUN_ID --case TC-001 --out /path/to/demo.mp4 --dry-run
```

For an npm installation, use `demo-video doctor` to check Chromium, FFmpeg (with `libx264`), and FFprobe. Pass `--ffmpeg` / `--ffprobe` or set `FFMPEG_PATH` / `FFPROBE_PATH` (or `DEMO_VIDEO_FFMPEG` / `DEMO_VIDEO_FFPROBE`) if the binaries are outside `PATH`; optional project packages (`ffmpeg-static`, `@ffmpeg-installer/ffmpeg`, `ffprobe-static`, `@ffprobe-installer/ffprobe`) are also auto-detected when `PATH` has no binaries. For a GitHub skill installation, use `node <installed-skill>/scripts/flow-qa.mjs` with the same arguments. That script uses the runtime at `DEMO_VIDEO_RUNTIME` or `~/.cache/demo-video/runtime/`. [Recorder setup](recording.md)

Captions default to English (`--lang en`). Use `--lang ko` when the user requests Korean captions. The app UI follows the target's own locale.

For a cross-environment journey, run `flow-qa journey <suite.json> --record --out <new-directory>` once with a separately available Flow QA CLI. Use the saved pair in the replay command above, including for a failed journey that saved a report. Demo Video reads local bytes and never repeats the journey's actions. The final card identifies the failing target and authored step when known. Exit code 2 means the saved QA failed and the MP4 was produced. Missing clips appear as text cards.

## Single-web replays

Confirm the target, case, and test data are fit for a new execution, including any writes. Omit `--dry-run` to record. Add `--allow-remote` only for a verified HTTPS test target. Use `--mask-selector` for each additional private screen area. Use deterministic web steps with a reproducible starting state. The replay opens a fresh browser context and uses the original target URL, with zero retries. Restore any required test data before recording and use a shareable test account where applicable.

The clip captions the action sequence and shows both the saved outcome and the new replay outcome on the final card. Caption rendering and display time are applied after the replay so the app's assertion deadlines remain unchanged. Exit 0 indicates a passed replay. Exit 2 provides an MP4 of a failed replay. Exit 1 indicates the case or recording could not be prepared or exported. Native device sessions and model-driven `act` / `assertAgent` steps use a separate recording path. Older or incomplete results need the saved suite snapshot and a valid run report.

Check the MP4 with FFprobe and inspect the captioned frames and final screen before sharing. Report the original and replay outcomes and note the replay environment. Keep the snapshot, raw browser output, and account data local. Apply masks at capture time. Existing journey clips require visual review or editing before sharing.
