# Record a saved Flow QA case

Use the run directory containing `suite.json` and `qa-report.json` and an explicit case ID. The script checks the saved snapshot hash, selects a case with an executed attempt, and replays it against the report's original URL using the installed Flow QA compiler and web engine. It writes the MP4 separately from the original run.

```sh
node "$DEMO_VIDEO_SKILL/scripts/flow-qa.mjs" \
  /path/to/workspace/.flowqa/runs/RUN_ID --case TC-001 --out /path/to/demo.mp4 --dry-run
```

Set `DEMO_VIDEO_SKILL` to the installed `demo-video` skill directory. Add `--project /path/to/project` if the local `@ihyeon/flow-qa` install is outside the run directory's ancestors. Use Flow QA 0.12, its Chromium, and FFmpeg with `libx264`. The script finds the existing Demo Video FFmpeg runtime or uses PATH. `DEMO_VIDEO_FFMPEG` can provide an explicit binary path.

Confirm the target, case, and test data are fit for a new execution, including any writes. Omit `--dry-run` to record. Use deterministic web steps with a reproducible starting state. The replay opens a fresh browser context and uses the original target URL, with zero retries. Restore any required test data before recording and use a shareable test account where applicable.

The clip captions the action sequence and its observed replay outcome. Exit 0 indicates a passed replay. Exit 2 provides an MP4 of a failed replay. Exit 1 indicates the case or recording could not be prepared or exported. Native device sessions and model-driven `act` / `assertAgent` steps use a separate recording path. Older or incomplete results need the saved suite snapshot and a valid run report.

Check the MP4 with FFprobe and inspect the captioned frames and final screen before sharing. Report the original and replay outcomes and note the replay environment. Keep the snapshot, raw browser output, and account data local.
