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
  resolveFfmpegBinaries,
  resolveFfprobe,
} from '../skills/demo-video/scripts/ffmpeg.mjs';

const cli = fileURLToPath(new URL('../bin/demo-video.mjs', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

function runCli(args: string[], env: NodeJS.ProcessEnv = process.env, cwd?: string) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env, cwd, timeout: 30_000 });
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
    assert.match(result.stdout, /--format mp4\|webm/);
  }
  for (const command of ['replay', 'doctor', 'install-skills', 'install-browser']) {
    for (const flag of ['--help', '-h']) {
      const result = runCli([command, flag]);
      assert.equal(result.status, 0, `${command} ${flag}: ${result.stderr}`);
      assert.match(result.stdout, /Usage:/);
      if (command === 'replay') {
        assert.match(result.stdout, /--format mp4\|webm/);
      }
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

    const badFormat = runCli(['replay', emptyDir, '--case', 'TC-01', '--out', join(work, 'out.avi'), '--format', 'avi']);
    assert.equal(badFormat.status, 1);
    assert.match(badFormat.stderr, /Choose mp4 or webm with --format\./);

    const mismatchWebm = runCli(['replay', emptyDir, '--case', 'TC-01', '--out', outFile, '--format', 'webm']);
    assert.equal(mismatchWebm.status, 1);
    assert.match(mismatchWebm.stderr, /Usage: demo-video replay/);

    const mismatchMp4 = runCli(['replay', emptyDir, '--case', 'TC-01', '--out', join(work, 'out.webm')]);
    assert.equal(mismatchMp4.status, 1);
    assert.match(mismatchMp4.stderr, /Usage: demo-video replay/);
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
  assert.match(missing.message, /ffmpeg-static/);

  const noX264 = checkFfmpeg('/usr/bin/ffmpeg', {
    platform: 'win32',
    run: () => 'Encoders:\n V..... libvpx\n',
  });
  assert.equal(noX264.ok, false);
  assert.equal(noX264.reason, 'missing-libx264');
  assert.match(noX264.message, /missing libx264 encoder/);
  assert.match(noX264.message, /winget install Gyan\.FFmpeg/);
  assert.match(noX264.message, /ffmpeg-static/);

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
  assert.match(missingProbe.message, /ffprobe-static/);
});

test('FFmpeg/FFprobe optional package fallback and precedence when PATH has no binaries', async () => {
  const work = await mkdtemp(join(tmpdir(), 'demo-video-opt-pkg-'));
  try {
    const emptyPathDir = join(work, 'empty-bin');
    const pathBinDir = join(work, 'path-bin');
    const consumer = join(work, 'consumer');
    const fakeFfmpeg = join(work, process.platform === 'win32' ? 'fake-ffmpeg.exe' : 'fake-ffmpeg');
    const fakeFfprobe = join(work, process.platform === 'win32' ? 'fake-ffprobe.exe' : 'fake-ffprobe');
    const pathFfmpeg = join(pathBinDir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
    const pathFfprobe = join(pathBinDir, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');

    await mkdir(emptyPathDir, { recursive: true });
    await mkdir(pathBinDir, { recursive: true });
    await mkdir(join(consumer, 'node_modules', '@ffmpeg-installer', 'ffmpeg'), { recursive: true });
    await mkdir(join(consumer, 'node_modules', '@ffprobe-installer', 'ffprobe'), { recursive: true });
    await writeFile(fakeFfmpeg, '#!/bin/sh\necho ok\n');
    await writeFile(fakeFfprobe, '#!/bin/sh\necho ok\n');
    await writeFile(pathFfmpeg, '#!/bin/sh\necho ok\n');
    await writeFile(pathFfprobe, '#!/bin/sh\necho ok\n');
    if (process.platform !== 'win32') {
      await chmod(fakeFfmpeg, 0o755);
      await chmod(fakeFfprobe, 0o755);
      await chmod(pathFfmpeg, 0o755);
      await chmod(pathFfprobe, 0o755);
    }

    // Install @ffmpeg-installer/ffmpeg and @ffprobe-installer/ffprobe first
    await writeFile(
      join(consumer, 'node_modules', '@ffmpeg-installer', 'ffmpeg', 'package.json'),
      JSON.stringify({ name: '@ffmpeg-installer/ffmpeg', version: '1.0.0', main: 'index.js' }),
    );
    await writeFile(
      join(consumer, 'node_modules', '@ffmpeg-installer', 'ffmpeg', 'index.js'),
      `module.exports = { path: ${JSON.stringify(fakeFfmpeg)} };\n`,
    );
    await writeFile(
      join(consumer, 'node_modules', '@ffprobe-installer', 'ffprobe', 'package.json'),
      JSON.stringify({ name: '@ffprobe-installer/ffprobe', version: '1.0.0', main: 'index.js' }),
    );
    await writeFile(
      join(consumer, 'node_modules', '@ffprobe-installer', 'ffprobe', 'index.js'),
      `module.exports = { path: ${JSON.stringify(fakeFfprobe)} };\n`,
    );

    const noPathEnv = { PATH: emptyPathDir };
    const fromInstaller = resolveFfmpegBinaries({ env: noPathEnv, cwd: consumer });
    assert.deepEqual(fromInstaller.ffmpeg, { binary: fakeFfmpeg, source: 'package', detail: '@ffmpeg-installer/ffmpeg' });
    assert.deepEqual(fromInstaller.ffprobe, { binary: fakeFfprobe, source: 'package', detail: '@ffprobe-installer/ffprobe' });

    // Adding ffmpeg-static and ffprobe-static takes precedence over @*-installer/*
    const staticFfmpeg = join(work, process.platform === 'win32' ? 'static-ffmpeg.exe' : 'static-ffmpeg');
    const staticFfprobe = join(work, process.platform === 'win32' ? 'static-ffprobe.exe' : 'static-ffprobe');
    await writeFile(staticFfmpeg, '#!/bin/sh\necho ok\n');
    await writeFile(staticFfprobe, '#!/bin/sh\necho ok\n');
    await mkdir(join(consumer, 'node_modules', 'ffmpeg-static'), { recursive: true });
    await mkdir(join(consumer, 'node_modules', 'ffprobe-static'), { recursive: true });
    await writeFile(
      join(consumer, 'node_modules', 'ffmpeg-static', 'package.json'),
      JSON.stringify({ name: 'ffmpeg-static', version: '1.0.0', main: 'index.js' }),
    );
    await writeFile(
      join(consumer, 'node_modules', 'ffmpeg-static', 'index.js'),
      `module.exports = ${JSON.stringify(staticFfmpeg)};\n`,
    );
    await writeFile(
      join(consumer, 'node_modules', 'ffprobe-static', 'package.json'),
      JSON.stringify({ name: 'ffprobe-static', version: '1.0.0', main: 'index.js' }),
    );
    await writeFile(
      join(consumer, 'node_modules', 'ffprobe-static', 'index.js'),
      `module.exports = { path: ${JSON.stringify(staticFfprobe)} };\n`,
    );

    const fromStatic = resolveFfmpegBinaries({ env: noPathEnv, cwd: consumer });
    assert.deepEqual(fromStatic.ffmpeg, { binary: staticFfmpeg, source: 'package', detail: 'ffmpeg-static' });
    assert.deepEqual(fromStatic.ffprobe, { binary: staticFfprobe, source: 'package', detail: 'ffprobe-static' });

    // System PATH overrides optional packages
    const normalizePath = (value: string) => (process.platform === 'win32' ? value.toLowerCase() : value);
    const fromPath = resolveFfmpegBinaries({ env: { PATH: pathBinDir }, cwd: consumer });
    assert.equal(fromPath.ffmpeg.source, 'path');
    assert.equal(normalizePath(fromPath.ffmpeg.binary), normalizePath(pathFfmpeg));
    assert.equal(fromPath.ffprobe.source, 'path');
    assert.equal(normalizePath(fromPath.ffprobe.binary), normalizePath(pathFfprobe));

    // FFMPEG_PATH overrides PATH
    const fromStdEnv = resolveFfmpegBinaries({
      env: { PATH: pathBinDir, FFMPEG_PATH: '/env/ffmpeg', FFPROBE_PATH: '/env/ffprobe' },
      cwd: consumer,
    });
    assert.deepEqual(fromStdEnv.ffmpeg, { binary: '/env/ffmpeg', source: 'env', detail: 'FFMPEG_PATH' });
    assert.deepEqual(fromStdEnv.ffprobe, { binary: '/env/ffprobe', source: 'env', detail: 'FFPROBE_PATH' });

    // DEMO_VIDEO_FFMPEG overrides FFMPEG_PATH
    const fromDemoEnv = resolveFfmpegBinaries({
      env: {
        PATH: pathBinDir,
        FFMPEG_PATH: '/env/ffmpeg',
        DEMO_VIDEO_FFMPEG: '/demo/ffmpeg',
        FFPROBE_PATH: '/env/ffprobe',
        DEMO_VIDEO_FFPROBE: '/demo/ffprobe',
      },
      cwd: consumer,
    });
    assert.deepEqual(fromDemoEnv.ffmpeg, { binary: '/demo/ffmpeg', source: 'env', detail: 'DEMO_VIDEO_FFMPEG' });
    assert.deepEqual(fromDemoEnv.ffprobe, { binary: '/demo/ffprobe', source: 'env', detail: 'DEMO_VIDEO_FFPROBE' });

    // Explicit flag overrides everything
    const fromFlag = resolveFfmpegBinaries({
      ffmpeg: '/flag/ffmpeg',
      ffprobe: '/flag/ffprobe',
      env: { PATH: pathBinDir, DEMO_VIDEO_FFMPEG: '/demo/ffmpeg', DEMO_VIDEO_FFPROBE: '/demo/ffprobe' },
      cwd: consumer,
    });
    assert.deepEqual(fromFlag.ffmpeg, { binary: '/flag/ffmpeg', source: 'flag' });
    assert.deepEqual(fromFlag.ffprobe, { binary: '/flag/ffprobe', source: 'flag' });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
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
    assert.match(okFlags.stdout, /OK  FFmpeg with libx264 \(flag\)/);
    assert.match(okFlags.stdout, /OK  FFprobe \(flag\)/);

    const okEnv = runCli(['doctor'], { ...cleanEnv, FFMPEG_PATH: realFfmpeg, FFPROBE_PATH: realFfprobe });
    assert.equal(okEnv.status, 0, okEnv.stderr);
    assert.match(okEnv.stdout, /OK  FFmpeg with libx264 \(env: FFMPEG_PATH\)/);
    assert.match(okEnv.stdout, /OK  FFprobe \(env: FFPROBE_PATH\)/);

    // Optional package fallback in a consumer dir with PATH lacking ffmpeg/ffprobe
    const optConsumer = join(work, 'opt-consumer');
    const emptyBin = join(work, 'empty-path');
    await mkdir(emptyBin, { recursive: true });
    await mkdir(join(optConsumer, 'node_modules', 'ffmpeg-static'), { recursive: true });
    await mkdir(join(optConsumer, 'node_modules', 'ffprobe-static'), { recursive: true });
    await writeFile(
      join(optConsumer, 'node_modules', 'ffmpeg-static', 'package.json'),
      JSON.stringify({ name: 'ffmpeg-static', version: '1.0.0', main: 'index.js' }),
    );
    await writeFile(
      join(optConsumer, 'node_modules', 'ffmpeg-static', 'index.js'),
      `module.exports = ${JSON.stringify(realFfmpeg)};\n`,
    );
    await writeFile(
      join(optConsumer, 'node_modules', 'ffprobe-static', 'package.json'),
      JSON.stringify({ name: 'ffprobe-static', version: '1.0.0', main: 'index.js' }),
    );
    await writeFile(
      join(optConsumer, 'node_modules', 'ffprobe-static', 'index.js'),
      `module.exports = { path: ${JSON.stringify(realFfprobe)} };\n`,
    );
    const noFfmpegPathEnv: NodeJS.ProcessEnv = { ...cleanEnv, PATH: emptyBin };
    if (process.platform === 'win32') noFfmpegPathEnv.Path = emptyBin;
    const okPkg = runCli(['doctor'], noFfmpegPathEnv, optConsumer);
    assert.equal(okPkg.status, 0, okPkg.stderr);
    assert.match(okPkg.stdout, /OK  FFmpeg with libx264 \(package: ffmpeg-static\)/);
    assert.match(okPkg.stdout, /OK  FFprobe \(package: ffprobe-static\)/);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});
