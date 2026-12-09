import { execFileSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

export type EnvMap = Record<string, string | undefined>;
export type Platform =
  | 'aix'
  | 'android'
  | 'darwin'
  | 'freebsd'
  | 'haiku'
  | 'linux'
  | 'openbsd'
  | 'sunos'
  | 'win32'
  | 'cygwin'
  | 'netbsd'
  | (string & {});

export type BinarySource = 'flag' | 'env' | 'path' | 'package' | 'default';

export interface ResolvedBinary {
  binary: string;
  source: BinarySource;
  detail?: string;
}

export interface ResolveBinaryContext {
  cwd?: string;
  platform?: Platform;
}

export interface ResolveFfmpegOptions extends ResolveBinaryContext {
  ffmpeg?: string;
  ffprobe?: string;
  env?: EnvMap;
}

export interface ResolvedFfmpegBinaries {
  ffmpeg: ResolvedBinary;
  ffprobe: ResolvedBinary;
}

export type BinaryCheckFailureReason =
  | 'missing-binary'
  | 'not-executable'
  | 'missing-libx264'
  | 'exec-failed';

export interface BinaryCheckSuccess {
  ok: true;
  binary: string;
  source?: BinarySource;
  detail?: string;
}

export interface BinaryCheckFailure {
  ok: false;
  binary: string;
  source?: BinarySource;
  detail?: string;
  reason: BinaryCheckFailureReason;
  message: string;
}

export type BinaryCheckResult = BinaryCheckSuccess | BinaryCheckFailure;

export type BinaryExecRunner = (
  file: string,
  args: readonly string[],
  options: { encoding: 'utf8'; timeout: number; stdio: ['ignore', 'pipe', 'pipe'] },
) => string;

export interface CheckBinaryOptions {
  platform?: Platform;
  run?: BinaryExecRunner;
}

const FFMPEG_PACKAGES = ['ffmpeg-static', '@ffmpeg-installer/ffmpeg'] as const;
const FFPROBE_PACKAGES = ['ffprobe-static', '@ffprobe-installer/ffprobe'] as const;

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function isRegularFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function isExecutableFile(file: string, platform: Platform = process.platform): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    if (platform !== 'win32') accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findOnPath(command: string, env: EnvMap = process.env, platform: Platform = process.platform): string | undefined {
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

function extractPackageBinary(loaded: unknown): string | undefined {
  if (typeof loaded === 'string') return nonEmpty(loaded);
  if (loaded && typeof loaded === 'object') {
    const record = loaded as { path?: unknown; default?: unknown };
    if (typeof record.path === 'string') return nonEmpty(record.path);
    if (typeof record.default === 'string') return nonEmpty(record.default);
    if (record.default && typeof record.default === 'object') {
      const nested = record.default as { path?: unknown };
      if (typeof nested.path === 'string') return nonEmpty(nested.path);
    }
  }
  return undefined;
}

function resolveOptionalPackage(
  packageNames: readonly string[],
  cwd: string = process.cwd(),
  packageRoot?: string,
): ResolvedBinary | undefined {
  const roots: string[] = [];
  if (typeof cwd === 'string' && cwd.trim().length > 0) {
    roots.push(join(resolve(cwd), 'package.json'));
  }
  if (typeof packageRoot === 'string' && packageRoot.trim().length > 0) {
    const pkgManifest = join(resolve(packageRoot), 'package.json');
    if (!roots.includes(pkgManifest)) roots.push(pkgManifest);
  }
  for (const root of roots) {
    let req: ReturnType<typeof createRequire>;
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
        // Optional package is not installed or unavailable on this platform.
      }
    }
  }
  return undefined;
}

function resolveToolBinary(params: {
  explicit?: string;
  env?: EnvMap;
  cwd?: string;
  platform?: Platform;
  packageRoot?: string;
  demoEnvName: string;
  standardEnvName: string;
  command: string;
  optionalPackages: readonly string[];
}): ResolvedBinary {
  const {
    explicit,
    env = process.env,
    cwd = process.cwd(),
    platform = process.platform,
    packageRoot,
    demoEnvName,
    standardEnvName,
    command,
    optionalPackages,
  } = params;

  const fromFlag = nonEmpty(explicit);
  if (fromFlag) return { binary: fromFlag, source: 'flag' };

  const fromDemoEnv = nonEmpty(env?.[demoEnvName]);
  if (fromDemoEnv) return { binary: fromDemoEnv, source: 'env', detail: demoEnvName };

  const fromStandardEnv = nonEmpty(env?.[standardEnvName]);
  if (fromStandardEnv) return { binary: fromStandardEnv, source: 'env', detail: standardEnvName };

  const fromPath = findOnPath(command, env, platform);
  if (fromPath) return { binary: fromPath, source: 'path' };

  const fromPackage = resolveOptionalPackage(optionalPackages, cwd, packageRoot);
  if (fromPackage) return fromPackage;

  return { binary: command, source: 'default' };
}

export function resolveFfmpegBinary(
  explicit?: string,
  env: EnvMap = process.env,
  options: ResolveBinaryContext = {},
  packageRoot?: string,
): ResolvedBinary {
  return resolveToolBinary({
    explicit,
    env,
    cwd: options.cwd,
    platform: options.platform,
    packageRoot,
    demoEnvName: 'DEMO_VIDEO_FFMPEG',
    standardEnvName: 'FFMPEG_PATH',
    command: 'ffmpeg',
    optionalPackages: FFMPEG_PACKAGES,
  });
}

export function resolveFfprobeBinary(
  explicit?: string,
  env: EnvMap = process.env,
  options: ResolveBinaryContext = {},
  packageRoot?: string,
): ResolvedBinary {
  return resolveToolBinary({
    explicit,
    env,
    cwd: options.cwd,
    platform: options.platform,
    packageRoot,
    demoEnvName: 'DEMO_VIDEO_FFPROBE',
    standardEnvName: 'FFPROBE_PATH',
    command: 'ffprobe',
    optionalPackages: FFPROBE_PACKAGES,
  });
}

export function resolveFfmpegBinaries(
  options: ResolveFfmpegOptions = {},
  packageRoot?: string,
): ResolvedFfmpegBinaries {
  const { ffmpeg, ffprobe, env = process.env, cwd, platform } = options;
  return {
    ffmpeg: resolveFfmpegBinary(ffmpeg, env, { cwd, platform }, packageRoot),
    ffprobe: resolveFfprobeBinary(ffprobe, env, { cwd, platform }, packageRoot),
  };
}

export function resolveFfmpeg(
  explicit?: string,
  env: EnvMap = process.env,
  options: ResolveBinaryContext = {},
  packageRoot?: string,
): string {
  return resolveFfmpegBinary(explicit, env, options, packageRoot).binary;
}

export function resolveFfprobe(
  explicit?: string,
  env: EnvMap = process.env,
  options: ResolveBinaryContext = {},
  packageRoot?: string,
): string {
  return resolveFfprobeBinary(explicit, env, options, packageRoot).binary;
}

export function formatBinarySource(resolved?: ResolvedBinary): string {
  if (!resolved) return 'PATH';
  switch (resolved.source) {
    case 'flag': return 'flag';
    case 'env': return resolved.detail ? `env: ${resolved.detail}` : 'env';
    case 'path': return 'PATH';
    case 'package': return resolved.detail ? `package: ${resolved.detail}` : 'optional package';
    default: return 'PATH';
  }
}

export function ffmpegInstallHint(platform: Platform = process.platform): string {
  switch (platform) {
    case 'darwin': return 'brew install ffmpeg';
    case 'linux': return 'sudo apt-get update && sudo apt-get install -y ffmpeg';
    case 'win32': return 'winget install Gyan.FFmpeg (or choco install ffmpeg)';
    default: return 'install FFmpeg with libx264 and ffprobe from https://ffmpeg.org/download.html';
  }
}

function classifyFailure(
  resolved: string | ResolvedBinary,
  error: unknown,
  flag: string,
  envName: string,
  optionalHint: string,
  platform: Platform,
): BinaryCheckFailure {
  const binary = typeof resolved === 'string' ? resolved : resolved.binary;
  const extra = typeof resolved === 'string'
    ? {}
    : { source: resolved.source, ...(resolved.detail ? { detail: resolved.detail } : {}) };
  const hint = ffmpegInstallHint(platform);
  const override = `install optional ${optionalHint}, or pass ${flag} <path> or set ${envName}`;
  const code = (error as { code?: string } | null)?.code;
  if (code === 'ENOENT') {
    return {
      ok: false,
      binary,
      ...extra,
      reason: 'missing-binary',
      message: `binary not found (${binary}). Install with: ${hint} — or ${override}.`,
    };
  }
  if (code === 'EACCES') {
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

export function checkFfmpeg(
  target: string | ResolvedBinary = resolveFfmpegBinary(),
  options: CheckBinaryOptions = {},
): BinaryCheckResult {
  const { platform = process.platform, run = execFileSync as BinaryExecRunner } = options;
  const binary = typeof target === 'string' ? target : target.binary;
  const extra = typeof target === 'string'
    ? {}
    : { source: target.source, ...(target.detail ? { detail: target.detail } : {}) };
  let encoders: string;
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

export function checkFfprobe(
  target: string | ResolvedBinary = resolveFfprobeBinary(),
  options: CheckBinaryOptions = {},
): BinaryCheckResult {
  const { platform = process.platform, run = execFileSync as BinaryExecRunner } = options;
  const binary = typeof target === 'string' ? target : target.binary;
  const extra = typeof target === 'string'
    ? {}
    : { source: target.source, ...(target.detail ? { detail: target.detail } : {}) };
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
