# Security Policy

## Supported Versions

Security fixes are provided for the latest published `0.x` minor release of `@ihyeon/demo-video`.

| Version | Supported |
| --- | --- |
| Latest published `0.x` minor | Yes |
| Older `0.x` minors | No |

## Reporting a Vulnerability

Please report security vulnerabilities privately through GitHub Security Advisories:

- https://github.com/hyeonse-swing/demo-video/security/advisories/new

Do **not** open a public issue or pull request for undisclosed security vulnerabilities.

When reporting, please include:
- The affected surface (CLI, programmatic API, replay runtime, or bundled skills) and version
- Clear reproduction steps or a minimal proof of concept
- Expected impact and any known mitigations

You can expect an initial acknowledgment within 7 days.

## Security Model & Telemetry

Demo Video is local-first and sends zero product telemetry:

- Recording, caption rendering, and MP4 encoding run locally using Playwright Chromium and your resolved FFmpeg/FFprobe binaries.
- App profiles, temporary replay workspaces, and generated videos remain on your machine.
- Replays only contact the target URL (HTTPS, or loopback HTTP) recorded in the verified Flow QA suite/report pair, and `--dry-run` validates inputs without making network requests.
