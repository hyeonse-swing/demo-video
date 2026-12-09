import {
  checkFfmpeg,
  checkFfprobe,
  resolveFfmpegBinaries,
  type BinaryCheckResult,
  type BinarySource,
  type EnvMap,
  type Platform,
} from './ffmpeg.js';
import { assertSupportedNode } from './node-version.js';

export interface DoctorOptions {
  ffmpeg?: string;
  ffprobe?: string;
  env?: EnvMap;
  cwd?: string;
  platform?: Platform;
}

export interface DoctorChromiumResult {
  ok: boolean;
  message?: string;
}

export type DoctorBinaryResult = BinaryCheckResult & {
  source: BinarySource;
  detail?: string;
};

export interface DoctorResult {
  ok: boolean;
  nodeVersion: string;
  platform: Platform;
  chromium: DoctorChromiumResult;
  ffmpeg: DoctorBinaryResult;
  ffprobe: DoctorBinaryResult;
}

export async function runDoctor(
  options: DoctorOptions = {},
  packageRoot?: string,
): Promise<DoctorResult> {
  assertSupportedNode();
  const platform = options.platform ?? process.platform;
  const resolved = resolveFfmpegBinaries(options, packageRoot);

  let chromiumResult: DoctorChromiumResult;
  try {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ headless: true, timeout: 15_000 });
    await browser.close();
    chromiumResult = { ok: true };
  } catch {
    // The Playwright launch log can contain machine-local browser paths.
    chromiumResult = {
      ok: false,
      message: 'Run demo-video install-browser. On Linux, use --with-deps if system libraries are missing.',
    };
  }

  const ffmpegCheck = checkFfmpeg(resolved.ffmpeg, { platform });
  const ffmpegResult: DoctorBinaryResult = {
    ...ffmpegCheck,
    source: resolved.ffmpeg.source,
    ...(resolved.ffmpeg.detail ? { detail: resolved.ffmpeg.detail } : {}),
  };

  const ffprobeCheck = checkFfprobe(resolved.ffprobe, { platform });
  const ffprobeResult: DoctorBinaryResult = {
    ...ffprobeCheck,
    source: resolved.ffprobe.source,
    ...(resolved.ffprobe.detail ? { detail: resolved.ffprobe.detail } : {}),
  };

  return {
    ok: chromiumResult.ok && ffmpegResult.ok && ffprobeResult.ok,
    nodeVersion: process.versions.node,
    platform,
    chromium: chromiumResult,
    ffmpeg: ffmpegResult,
    ffprobe: ffprobeResult,
  };
}
