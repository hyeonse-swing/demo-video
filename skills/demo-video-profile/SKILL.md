---
name: demo-video-profile
description: Create or update an app profile for the demo-video web recording skill. Inspect a repository, GitHub PR, or app URL for launch setup, test auth, test data, and branding, then save a reusable profile for matching future demo recordings.
---

# Demo Video Profile

Create a user-local app profile that `$demo-video` can select from a PR repository and changed paths or a web URL.

1. Identify the app from the supplied repository, PR, URL, or workspace. For a monorepo, identify the app directory and any other apps using the same repo or origin. Use `gh` to read GitHub PR metadata when relevant.
2. Use the repository's instructions, package scripts, Playwright config and fixtures, routing, and design tokens to find the smallest repeatable web setup. Record the entry route and visible result. Include only evidence-backed commands, environment classifications, login approach, or fixture details. If only a URL is available, save the known origin and flow and leave unknown setup fields out. Store environment variable names only, never secret values, session state, or customer data.
3. Read the installed `demo-video/references/app-profiles.md` next to this skill under the user skill root. Choose a stable profile ID and use that format. If a maintained app map already exists, a profile can match its namespace or domain and point to it with `reference`. Update the matching existing ID when requested. Use the user profile directory, or an explicitly requested destination. For user-local profiles, create the directory with mode 700 and save files with mode 600.
4. Validate the file with the installed `demo-video/scripts/profile.mjs` before saving it. Resolve the actual PR repository with representative changed paths or the app URL and verify it selects this ID. If multiple installed profiles match, refine the app paths or URL prefixes using evidence. Report the profile path, how it matches, and any still-unknown details. Only run real services, authenticate, or record a video if the user requested that work.
