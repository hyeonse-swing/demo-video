---
name: demo-video
description: Record a captioned web demo MP4 from a GitHub pull request, a web URL, or a saved Flow QA run. Reuse project launch, test, and branding settings when available.
---

# Demo Video

Deliver a local MP4 showing the requested web flow and its visible result. For PR and URL walkthroughs, use the user's language for captions unless they specify another one. Saved Flow QA replays default to English captions.

## Resolve the target

- **Saved Flow QA run.** Use [Flow QA replay](references/flow-qa.md). Single-web cases replay the saved assertions on a new attempt. A recorded journey renders the existing attempt from its saved files, with no second execution.
- **GitHub PR link.** Read [PR setup](references/pull-request.md). Identify the changed UI and its route, then record a preview tied to the PR revision or start that revision in an isolated checkout using the repo's development or E2E setup.
- **Web URL.** Start at that URL. Use the supplied steps or choose a short, representative flow based on the visible page. Follow the requested device size, route, and time limit.
- **App profile.** Read [app profiles](references/app-profiles.md) and resolve an installed profile by PR repository and changed paths, by URL, or by an explicitly named ID. Read the matched profile and any local Markdown reference it names. Apply its guidance when it fits the current target.

## Record

For Flow QA replay, follow its linked reference through MP4 verification. For PR and URL walkthroughs, use the steps below.

1. Identify the starting state, actions, and visible success state. Prefer the app's existing E2E fixture and auth setup for flows that need data. For an external site, keep the walkthrough within the authorized actions. Use a local fixture for consequential submissions unless the user authorizes the actual action.
2. Follow [web recording](references/recording.md) to prepare a private scratch directory, dry-run the steps, and capture. When sign-in is required, let the user sign in directly in a dedicated headed browser. Resume after the login and record the requested flow from the signed-in state. Use only shareable data in the recording.
3. Use FFprobe to confirm the assembled MP4 and check extracted frames for caption placement, visible highlights, and the final result. Verify any duration limit the user gave. Inspect transitions or frames that could reveal credentials or private data before delivering.
4. Link the local MP4. Report the URL or environment without secret parameters, the PR SHA when applicable, the duration, and any mocked or unverified steps. Stop only the local processes you started.
