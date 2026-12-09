import { execFileSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const FFMPEG_PACKAGES = ['ffmpeg-static', '@ffmpeg-installer/ffmpeg'];
const FFPROBE_PACKAGES = ['ffprobe-static', '@ffprobe-installer/ffprobe'];

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function isRegularFile(file) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function isExecutableFile(file, platform = process.platform) {
  try {
    if (!statSync(file).isFile()) return false;
    if (platform !== 'win32') accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findOnPath(command, env = process.env, platform = process.platform) {
  const rawPath = env?.PATH ?? (platform === 'win32' ? env?.Path : undefined);
  if (typeof rawPath !== 'string' || rawPath.trim().length === 0) return undefined;
  const sep = platform === 'win32' ? ';' : ':';
  const dirs = rawPath.split(sep).map(part => part.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean);
  const hasExt = /\.[a-z0-9]+$/i.test(command);
  const exts = platform === 'win32' && !hasExt
    ? (typeof env?.PATHEXT === 'string' && env.PATHEXT.trim().length > 0
      ? env.PATHEXT.split(';').map(ext => ext.trim()).filter(Boolean)
      : ['.EXE', '.CMD', '.BAT', '.COM'])
    : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, command + ext);
      if (isExecutableFile(candidate, platform)) return candidate;
    }
  }
  return undefined;
}

function extractPackageBinary(loaded) {
  if (typeof loaded === 'string') return nonEmpty(loaded);
  if (loaded && typeof loaded === 'object') {
    if (typeof loaded.path === 'string') return nonEmpty(loaded.path);
    if (typeof loaded.default === 'string') return nonEmpty(loaded.default);
    if (loaded.default && typeof loaded.default === 'object' && typeof loaded.default.path === 'string') {
      return nonEmpty(loaded.default.path);
    }
  }
  return undefined;
}

function resolveOptionalPackage(packageNames, cwd = process.cwd()) {
  const roots = [];
  if (typeof cwd === 'string' && cwd.trim().length > 0) {
    roots.push(join(resolve(cwd), 'package.json'));
  }
  roots.push(import.meta.url);
  for (const root of roots) {
    let req;
    try {
      req = createRequire(root);
    } catch {
      continue;
    }
    for (const packageName of packageNames) {
      try {
        const candidate = extractPackageBinary(req(packageName));
        if (candidate && isRegularFile(candidate)) {
          return { binary: candidate, source: 'package', detail: packageName };
        }
      } catch {
        // Optional package is not installed or unavailable for this platform.
      }
    }
  }
  return undefined;
}

function resolveToolBinary({
  explicit,
  env = process.env,
  cwd = process.cwd(),
  platform = process.platform,
  demoEnvName,
  standardEnvName,
  command,
  optionalPackages,
}) {
  const fromFlag = nonEmpty(explicit);
  if (fromFlag) return { binary: fromFlag, source: 'flag' };

  const fromDemoEnv = nonEmpty(env?.[demoEnvName]);
  if (fromDemoEnv) return { binary: fromDemoEnv, source: 'env', detail: demoEnvName };

  const fromStandardEnv = nonEmpty(env?.[standardEnvName]);
  if (fromStandardEnv) return { binary: fromStandardEnv, source: 'env', detail: standardEnvName };

  const fromPath = findOnPath(command, env, platform);
  if (fromPath) return { binary: fromPath, source: 'path' };

  const fromPackage = resolveOptionalPackage(optionalPackages, cwd);
  if (fromPackage) return fromPackage;

  return { binary: command, source: 'default' };
}

export function resolveFfmpegBinary(explicit, env = process.env, { cwd = process.cwd(), platform = process.platform } = {}) {
  return resolveToolBinary({
    explicit,
    env,
    cwd,
    platform,
    demoEnvName: 'DEMO_VIDEO_FFMPEG',
    standardEnvName: 'FFMPEG_PATH',
    command: 'ffmpeg',
    optionalPackages: FFMPEG_PACKAGES,
  });
}

export function resolveFfprobeBinary(explicit, env = process.env, { cwd = process.cwd(), platform = process.platform } = {}) {
  return resolveToolBinary({
    explicit,
    env,
    cwd,
    platform,
    demoEnvName: 'DEMO_VIDEO_FFPROBE',
    standardEnvName: 'FFPROBE_PATH',
    command: 'ffprobe',
    optionalPackages: FFPROBE_PACKAGES,
  });
}

export function resolveFfmpegBinaries({ ffmpeg, ffprobe, env = process.env, cwd = process.cwd(), platform = process.platform } = {}) {
  return {
    ffmpeg: resolveFfmpegBinary(ffmpeg, env, { cwd, platform }),
    ffprobe: resolveFfprobeBinary(ffprobe, env, { cwd, platform }),
  };
}

export function resolveFfmpeg(explicit, env = process.env, options = {}) {
  return resolveFfmpegBinary(explicit, env, options).binary;
}

export function resolveFfprobe(explicit, env = process.env, options = {}) {
  return resolveFfprobeBinary(explicit, env, options).binary;
}

export function formatBinarySource(resolved) {
  if (!resolved) return 'PATH';
  switch (resolved.source) {
    case 'flag': return 'flag';
    case 'env': return resolved.detail ? `env: ${resolved.detail}` : 'env';
    case 'path': return 'PATH';
    case 'package': return resolved.detail ? `package: ${resolved.detail}` : 'optional package';
    default: return 'PATH';
  }
}

export function ffmpegInstallHint(platform = process.platform) {
  switch (platform) {
    case 'darwin': return 'brew install ffmpeg';
    case 'linux': return 'sudo apt-get update && sudo apt-get install -y ffmpeg';
    case 'win32': return 'winget install Gyan.FFmpeg (or choco install ffmpeg)';
    default: return 'install FFmpeg with libx264 and ffprobe from https://ffmpeg.org/download.html';
  }
}

function classifyFailure(resolved, error, flag, envName, optionalHint, platform) {
  const binary = typeof resolved === 'string' ? resolved : resolved.binary;
  const extra = typeof resolved === 'string' ? {} : { source: resolved.source, ...(resolved.detail ? { detail: resolved.detail } : {}) };
  const hint = ffmpegInstallHint(platform);
  const override = `install optional ${optionalHint}, or pass ${flag} <path> or set ${envName}`;
  if (error?.code === 'ENOENT') {
    return {
      ok: false,
      binary,
      ...extra,
      reason: 'missing-binary',
      message: `binary not found (${binary}). Install with: ${hint} — or ${override}.`,
    };
  }
  if (error?.code === 'EACCES') {
    return {
      ok: false,
      binary,
      ...extra,
      reason: 'not-executable',
      message: `binary is not executable (${binary}). Fix permissions, install with: ${hint}, or ${override}.`,
    };
  }
  return {
    ok: false,
    binary,
    ...extra,
    reason: 'exec-failed',
    message: `failed to run (${binary}). Check the binary, install with: ${hint}, or ${override}.`,
  };
}

export function checkFfmpeg(target = resolveFfmpegBinary(), { platform = process.platform, run = execFileSync } = {}) {
  const binary = typeof target === 'string' ? target : target.binary;
  const extra = typeof target === 'string' ? {} : { source: target.source, ...(target.detail ? { detail: target.detail } : {}) };
  let encoders;
  try {
    encoders = run(binary, ['-hide_banner', '-encoders'], {
      encoding: 'utf8',
      timeout: 5_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    return classifyFailure(target, error, '--ffmpeg', 'FFMPEG_PATH', 'ffmpeg-static', platform);
  }
  if (!/\blibx264\b/.test(String(encoders ?? ''))) {
    const hint = ffmpegInstallHint(platform);
    return {
      ok: false,
      binary,
      ...extra,
      reason: 'missing-libx264',
      message: `missing libx264 encoder (${binary}). Install an FFmpeg build with libx264 (${hint}), install optional ffmpeg-static, or pass --ffmpeg <path> or set FFMPEG_PATH.`,
    };
  }
  return { ok: true, binary, ...extra };
}

export function checkFfprobe(target = resolveFfprobeBinary(), { platform = process.platform, run = execFileSync } = {}) {
  const binary = typeof target === 'string' ? target : target.binary;
  const extra = typeof target === 'string' ? {} : { source: target.source, ...(target.detail ? { detail: target.detail } : {}) };
  try {
    run(binary, ['-version'], {
      encoding: 'utf8',
      timeout: 5_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    return classifyFailure(target, error, '--ffprobe', 'FFPROBE_PATH', 'ffprobe-static', platform);
  }
  return { ok: true, binary, ...extra };
}
