import { execFileSync } from 'node:child_process';

function pickBinary(...candidates) {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) return candidate.trim();
  }
  return undefined;
}

export function resolveFfmpeg(explicit, env = process.env) {
  return pickBinary(explicit, env?.DEMO_VIDEO_FFMPEG, env?.FFMPEG_PATH, 'ffmpeg');
}

export function resolveFfprobe(explicit, env = process.env) {
  return pickBinary(explicit, env?.DEMO_VIDEO_FFPROBE, env?.FFPROBE_PATH, 'ffprobe');
}

export function ffmpegInstallHint(platform = process.platform) {
  switch (platform) {
    case 'darwin': return 'brew install ffmpeg';
    case 'linux': return 'sudo apt-get update && sudo apt-get install -y ffmpeg';
    case 'win32': return 'winget install Gyan.FFmpeg (or choco install ffmpeg)';
    default: return 'install FFmpeg with libx264 and ffprobe from https://ffmpeg.org/download.html';
  }
}

function classifyFailure(binary, error, flag, envName, platform) {
  const hint = ffmpegInstallHint(platform);
  const override = `or pass ${flag} <path> or set ${envName}`;
  if (error?.code === 'ENOENT') {
    return {
      ok: false,
      binary,
      reason: 'missing-binary',
      message: `binary not found (${binary}). Install with: ${hint} — ${override}.`,
    };
  }
  if (error?.code === 'EACCES') {
    return {
      ok: false,
      binary,
      reason: 'not-executable',
      message: `binary is not executable (${binary}). Fix permissions, install with: ${hint}, ${override}.`,
    };
  }
  return {
    ok: false,
    binary,
    reason: 'exec-failed',
    message: `failed to run (${binary}). Check the binary, install with: ${hint}, ${override}.`,
  };
}

export function checkFfmpeg(binary = resolveFfmpeg(), { platform = process.platform, run = execFileSync } = {}) {
  let encoders;
  try {
    encoders = run(binary, ['-hide_banner', '-encoders'], {
      encoding: 'utf8',
      timeout: 5_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    return classifyFailure(binary, error, '--ffmpeg', 'FFMPEG_PATH', platform);
  }
  if (!/\blibx264\b/.test(String(encoders ?? ''))) {
    const hint = ffmpegInstallHint(platform);
    return {
      ok: false,
      binary,
      reason: 'missing-libx264',
      message: `missing libx264 encoder (${binary}). Install an FFmpeg build with libx264 (${hint}), or pass --ffmpeg <path> or set FFMPEG_PATH.`,
    };
  }
  return { ok: true, binary };
}

export function checkFfprobe(binary = resolveFfprobe(), { platform = process.platform, run = execFileSync } = {}) {
  try {
    run(binary, ['-version'], {
      encoding: 'utf8',
      timeout: 5_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    return classifyFailure(binary, error, '--ffprobe', 'FFPROBE_PATH', platform);
  }
  return { ok: true, binary };
}
