# Record a saved Flow QA case

Use the run directory containing `suite.json` and `qa-report.json` and an explicit case ID. These two files are the entire interface. Demo Video checks the saved snapshot hash, selects a case with an executed attempt, and replays its steps and checks against the saved URL with Demo Video's Playwright runtime. The Flow QA package is unnecessary on the recording machine.

```sh
node "$DEMO_VIDEO_SKILL/scripts/flow-qa.mjs" \
  /path/to/workspace/.flowqa/runs/RUN_ID --case TC-001 --out /path/to/demo.mp4 --dry-run
```

Set `DEMO_VIDEO_SKILL` to the installed `demo-video` skill directory. Use the Playwright, Chromium, tsx, and FFmpeg setup in [recording](recording.md). The script defaults to `~/.cache/demo-video/runtime/`. Set `DEMO_VIDEO_RUNTIME` to a different directory containing the Playwright and tsx install, or `DEMO_VIDEO_FFMPEG` to an explicit FFmpeg binary.

Captions default to English (`--lang en`). Use `--lang ko` when the user requests Korean captions. The app UI follows the target's own locale.

Confirm the target, case, and test data are fit for a new execution, including any writes. Omit `--dry-run` to record. Use deterministic web steps with a reproducible starting state. The replay opens a fresh browser context and uses the original target URL, with zero retries. Restore any required test data before recording and use a shareable test account where applicable.

The clip captions the action sequence and shows both the saved outcome and the new replay outcome on the final card. Caption rendering and display time are applied after the replay so the app's assertion deadlines remain unchanged. Exit 0 indicates a passed replay. Exit 2 provides an MP4 of a failed replay. Exit 1 indicates the case or recording could not be prepared or exported. Native device sessions and model-driven `act` / `assertAgent` steps use a separate recording path. Older or incomplete results need the saved suite snapshot and a valid run report.

Check the MP4 with FFprobe and inspect the captioned frames and final screen before sharing. Report the original and replay outcomes and note the replay environment. Keep the snapshot, raw browser output, and account data local.
