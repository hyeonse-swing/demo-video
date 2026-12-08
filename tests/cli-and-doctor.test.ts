import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  checkFfmpeg,
  checkFfprobe,
  ffmpegInstallHint,
  resolveFfmpeg,
  resolveFfprobe,
} from '../skills/demo-video/scripts/ffmpeg.mjs';

const cli = fileURLToPath(new URL('../bin/demo-video.mjs', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

function runCli(args: string[], env: NodeJS.ProcessEnv = process.env) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env, timeout: 30_000 });
}

function locateBinary(fallback: string, configured?: string) {
  if (configured && configured !== fallback) return configured;
  const command = process.platform === 'win32' ? 'where.exe' : 'which';
  const output = execFileSync(command, [fallback], { encoding: 'utf8' });
  const found = output.split(/\r?\n/).map(line => line.trim()).find(Boolean);
  assert.ok(found, `Expected ${fallback} on PATH for test`);
  return found;
}

test('CI stability regression guard: browser and FFmpeg tests run sequentially without sub-10s page timeouts', () => {
  assert.match(manifest.scripts.test, /--test-concurrency=1\b/);
  const recordTest = readFileSync(new URL('./record.test.ts', import.meta.url), 'utf8');
  for (const match of recordTest.matchAll(/setDefaultTimeout\((\d[\d_]*)\)/g)) {
    const timeoutMs = Number(match[1].replaceAll('_', ''));
    assert.ok(timeoutMs >= 10_000, `Expected record.test.ts timeout >= 10000ms, got ${timeoutMs}`);
  }
});

test('CLI parity: --version, -v, --help, -h, and subcommand help exit 0 with expected output', () => {
  for (const flag of ['--version', '-v']) {
    const result = runCli([flag]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `${manifest.version}\n`);
    assert.equal(result.stderr, '');
  }
  for (const args of [[], ['--help'], ['-h']]) {
    const result = runCli(args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Usage: demo-video/);
    assert.match(result.stdout, /--version/);
    assert.match(result.stdout, /--ffmpeg/);
  }
  for (const command of ['replay', 'doctor', 'install-skills', 'install-browser']) {
    for (const flag of ['--help', '-h']) {
      const result = runCli([command, flag]);
      assert.equal(result.status, 0, `${command} ${flag}: ${result.stderr}`);
      assert.match(result.stdout, /Usage:/);
    }
  }
  const unknown = runCli(['nonexistent-command']);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /Usage: demo-video/);
});

test('CLI replay reports clear non-zero errors for missing input directory and missing JSON files', async () => {
  const work = await mkdtemp(join(tmpdir(), 'demo-video-cli-missing-'));
  try {
    const missingDir = join(work, 'no-such-run');
    const outFile = join(work, 'out.mp4');
    const missingDirResult = runCli(['replay', missingDir, '--case', 'TC-01', '--out', outFile]);
    assert.equal(missingDirResult.status, 1);
    assert.match(missingDirResult.stderr, /Run directory not found/);

    const emptyDir = join(work, 'empty-run');
    await mkdir(emptyDir);
    const missingJsonResult = runCli(['replay', emptyDir, '--case', 'TC-01', '--out', outFile]);
    assert.equal(missingJsonResult.status, 1);
    assert.match(missingJsonResult.stderr, /Missing required input file:.*suite\.json/);

    await writeFile(join(emptyDir, 'suite.json'), '{}');
    const missingReportResult = runCli(['replay', emptyDir, '--case', 'TC-01', '--out', outFile]);
    assert.equal(missingReportResult.status, 1);
    assert.match(missingReportResult.stderr, /Missing required input file:.*qa-report\.json/);

    const missingOutDir = runCli(['replay', emptyDir, '--case', 'TC-01', '--out', join(work, 'no-dir', 'out.mp4')]);
    assert.equal(missingOutDir.status, 1);
    assert.match(missingOutDir.stderr, /Choose an existing output directory/);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('FFmpeg/FFprobe binary resolution, OS install hints, and capability classification', () => {
  assert.equal(resolveFfmpeg(undefined, {}), 'ffmpeg');
  assert.equal(resolveFfmpeg(undefined, { FFMPEG_PATH: '/opt/ffmpeg' }), '/opt/ffmpeg');
  assert.equal(resolveFfmpeg(undefined, { FFMPEG_PATH: '/opt/ffmpeg', DEMO_VIDEO_FFMPEG: '/custom/ffmpeg' }), '/custom/ffmpeg');
  assert.equal(resolveFfmpeg('/cli/ffmpeg', { FFMPEG_PATH: '/opt/ffmpeg', DEMO_VIDEO_FFMPEG: '/custom/ffmpeg' }), '/cli/ffmpeg');
  assert.equal(resolveFfmpeg('  ', { FFMPEG_PATH: '  ' }), 'ffmpeg');

  assert.equal(resolveFfprobe(undefined, {}), 'ffprobe');
  assert.equal(resolveFfprobe(undefined, { FFPROBE_PATH: '/opt/ffprobe' }), '/opt/ffprobe');
  assert.equal(resolveFfprobe(undefined, { FFPROBE_PATH: '/opt/ffprobe', DEMO_VIDEO_FFPROBE: '/custom/ffprobe' }), '/custom/ffprobe');
  assert.equal(resolveFfprobe('/cli/ffprobe', { FFPROBE_PATH: '/opt/ffprobe' }), '/cli/ffprobe');

  assert.match(ffmpegInstallHint('darwin'), /brew install ffmpeg/);
  assert.match(ffmpegInstallHint('linux'), /apt-get install -y ffmpeg/);
  assert.match(ffmpegInstallHint('win32'), /winget install Gyan\.FFmpeg/);
  assert.match(ffmpegInstallHint('win32'), /choco install ffmpeg/);

  const missing = checkFfmpeg('/missing/ffmpeg', {
    platform: 'linux',
    run: () => { throw Object.assign(new Error('not found'), { code: 'ENOENT' }); },
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, 'missing-binary');
  assert.match(missing.message, /binary not found/);
  assert.match(missing.message, /apt-get install -y ffmpeg/);

  const noX264 = checkFfmpeg('/usr/bin/ffmpeg', {
    platform: 'win32',
    run: () => 'Encoders:\n V..... libvpx\n',
  });
  assert.equal(noX264.ok, false);
  assert.equal(noX264.reason, 'missing-libx264');
  assert.match(noX264.message, /missing libx264 encoder/);
  assert.match(noX264.message, /winget install Gyan\.FFmpeg/);

  const valid = checkFfmpeg('/usr/bin/ffmpeg', {
    platform: 'darwin',
    run: () => 'Encoders:\n V..... libx264 libx264 H.264\n',
  });
  assert.equal(valid.ok, true);

  const missingProbe = checkFfprobe('/missing/ffprobe', {
    platform: 'darwin',
    run: () => { throw Object.assign(new Error('not found'), { code: 'ENOENT' }); },
  });
  assert.equal(missingProbe.ok, false);
  assert.equal(missingProbe.reason, 'missing-binary');
  assert.match(missingProbe.message, /brew install ffmpeg/);
});

test('doctor reports missing binaries, invalid binaries, missing libx264, and accepts custom paths', { timeout: 120_000 }, async () => {
  const work = await mkdtemp(join(tmpdir(), 'demo-video-doctor-test-'));
  const cleanEnv = { ...process.env };
  delete cleanEnv.DEMO_VIDEO_FFMPEG;
  delete cleanEnv.DEMO_VIDEO_FFPROBE;
  delete cleanEnv.FFMPEG_PATH;
  delete cleanEnv.FFPROBE_PATH;

  try {
    const missingBin = join(work, 'missing-ffmpeg');
    const missingProbe = join(work, 'missing-ffprobe');
    const expectedHint = process.platform === 'darwin' ? /brew install ffmpeg/
      : process.platform === 'win32' ? /winget install Gyan\.FFmpeg/
        : /apt-get install -y ffmpeg/;

    // Missing binaries via CLI flags
    const viaFlags = runCli(['doctor', '--ffmpeg', missingBin, '--ffprobe', missingProbe], cleanEnv);
    assert.equal(viaFlags.status, 1);
    assert.match(viaFlags.stderr, /FFmpeg with libx264: binary not found/);
    assert.match(viaFlags.stderr, /FFprobe: binary not found/);
    assert.match(viaFlags.stderr, expectedHint);

    // Missing binaries via FFMPEG_PATH / FFPROBE_PATH env vars
    const viaEnv = runCli(['doctor'], { ...cleanEnv, FFMPEG_PATH: missingBin, FFPROBE_PATH: missingProbe });
    assert.equal(viaEnv.status, 1);
    assert.match(viaEnv.stderr, /FFmpeg with libx264: binary not found/);
    assert.match(viaEnv.stderr, /FFprobe: binary not found/);

    // Invalid binary (node executable rejects -hide_banner -encoders)
    const invalidBin = runCli(['doctor', '--ffmpeg', process.execPath], cleanEnv);
    assert.equal(invalidBin.status, 1);
    assert.match(invalidBin.stderr, /FFmpeg with libx264: failed to run/);

    // Missing libx264 encoder with a real executable script (POSIX)
    if (process.platform !== 'win32') {
      const noX264Bin = join(work, 'fake-ffmpeg-no-x264');
      await writeFile(noX264Bin, '#!/bin/sh\necho "Encoders:"\necho " V..... libvpx"\n');
      await chmod(noX264Bin, 0o755);
      const noX264Result = runCli(['doctor', '--ffmpeg', noX264Bin], cleanEnv);
      assert.equal(noX264Result.status, 1);
      assert.match(noX264Result.stderr, /FFmpeg with libx264: missing libx264 encoder/);
      assert.match(noX264Result.stderr, expectedHint);
    }

    // Valid custom paths via CLI flags and via FFMPEG_PATH / FFPROBE_PATH
    const realFfmpeg = locateBinary('ffmpeg', resolveFfmpeg());
    const realFfprobe = locateBinary('ffprobe', resolveFfprobe());

    const okFlags = runCli(['doctor', '--ffmpeg', realFfmpeg, '--ffprobe', realFfprobe], cleanEnv);
    assert.equal(okFlags.status, 0, okFlags.stderr);
    assert.match(okFlags.stdout, /OK  Chromium/);
    assert.match(okFlags.stdout, /OK  FFmpeg with libx264/);
    assert.match(okFlags.stdout, /OK  FFprobe/);

    const okEnv = runCli(['doctor'], { ...cleanEnv, FFMPEG_PATH: realFfmpeg, FFPROBE_PATH: realFfprobe });
    assert.equal(okEnv.status, 0, okEnv.stderr);
    assert.match(okEnv.stdout, /OK  FFmpeg with libx264/);
    assert.match(okEnv.stdout, /OK  FFprobe/);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});
