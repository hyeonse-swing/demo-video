import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { startSampleSite } from '../examples/fixture';
import * as esmApi from '../dist/esm/index.js';

const execFileAsync = promisify(execFile);

const cjsEntry = fileURLToPath(new URL('../dist/cjs/cjs.js', import.meta.url));
const cliEntry = fileURLToPath(new URL('../bin/demo-video.mjs', import.meta.url));
const overlayFile = fileURLToPath(new URL('../skills/demo-video/scripts/overlay.js', import.meta.url));

test('programmatic ESM and CJS APIs expose matching exports and CJS loads without warnings', () => {
  const cjsProbe = spawnSync(
    process.execPath,
    ['-e', `const api = require(${JSON.stringify(cjsEntry)}); console.log(JSON.stringify(Object.keys(api).sort()));`],
    { encoding: 'utf8' },
  );
  assert.equal(cjsProbe.status, 0, cjsProbe.stderr);
  assert.equal(cjsProbe.stderr, '', 'CJS require should not emit warnings');
  const cjsKeys = JSON.parse(cjsProbe.stdout);
  const esmKeys = Object.keys(esmApi).sort();
  assert.deepEqual(cjsKeys, esmKeys);
  for (const name of ['replayFlowQa', 'runDoctor', 'resolveFfmpegBinaries', 'installSkills', 'assertSupportedNode']) {
    assert.equal(typeof (esmApi as Record<string, unknown>)[name], 'function', `Expected export ${name}`);
  }
});

test('programmatic installSkills installs, deduplicates, protects, and backs up with update', async () => {
  const work = await mkdtemp(join(tmpdir(), 'demo-video-api-skills-'));
  try {
    const dest = join(work, 'skills');
    const first = await esmApi.installSkills({ destination: dest });
    assert.equal(first.changed, true);
    assert.deepEqual(first.skills, ['demo-video', 'demo-video-profile']);
    assert.equal(first.backupDir, undefined);

    const second = await esmApi.installSkills({ destination: dest });
    assert.equal(second.changed, false);

    const skillFile = join(dest, 'demo-video', 'SKILL.md');
    await writeFile(skillFile, 'modified');
    await assert.rejects(() => esmApi.installSkills({ destination: dest }), /--update/);

    const updated = await esmApi.installSkills({ destination: dest, update: true });
    assert.equal(updated.changed, true);
    assert.ok(updated.backupDir);
    assert.equal(await readFile(join(updated.backupDir!, 'demo-video', 'SKILL.md'), 'utf8'), 'modified');
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('programmatic runDoctor returns structured status and source metadata', { timeout: 60_000 }, async () => {
  const result = await esmApi.runDoctor();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.chromium.ok, true);
  assert.equal(result.ffmpeg.ok, true);
  assert.equal(result.ffprobe.ok, true);
  assert.ok(['flag', 'env', 'path', 'package', 'default'].includes(result.ffmpeg.source));
  assert.ok(['flag', 'env', 'path', 'package', 'default'].includes(result.ffprobe.source));

  const failing = await esmApi.runDoctor({ ffmpeg: '/nonexistent/demo-video-ffmpeg', ffprobe: '/nonexistent/demo-video-ffprobe' });
  assert.equal(failing.ok, false);
  assert.equal(failing.ffmpeg.ok, false);
  assert.equal(failing.ffmpeg.source, 'flag');
  if (!failing.ffmpeg.ok) {
    assert.equal(failing.ffmpeg.reason, 'missing-binary');
    assert.match(failing.ffmpeg.message, /ffmpeg-static/);
  }
  assert.equal(failing.ffprobe.ok, false);
  assert.equal(failing.ffprobe.source, 'flag');
});

test('programmatic replayFlowQa supports dryRun and produces a valid H.264 MP4 without tsx', { timeout: 60_000 }, async () => {
  const work = await mkdtemp(join(tmpdir(), 'demo-video-api-replay-'));
  const site = await startSampleSite({ strict: true });
  try {
    const runDir = join(work, 'run');
    const outPath = join(work, 'api-replay.mp4');
    await mkdir(runDir);
    const snapshot = JSON.stringify({
      schemaVersion: 'flow-qa/suite-1',
      id: 'orders-api',
      cases: [{
        id: 'TC-API-1',
        steps: [
          { type: 'open', path: '/' },
          { type: 'assertText', locator: { by: 'role', value: 'heading', name: 'Orders' }, expected: 'Orders' },
        ],
      }],
    });
    await writeFile(join(runDir, 'suite.json'), snapshot);
    await writeFile(join(runDir, 'qa-report.json'), JSON.stringify({
      schemaVersion: 'flow-qa/report-1',
      runId: randomUUID(),
      suiteId: 'orders-api',
      suiteHash: createHash('sha256').update(snapshot).digest('hex'),
      target: { url: site.url },
      cases: [{ id: 'TC-API-1', status: 'passed', attempts: [{ status: 'passed' }] }],
    }));

    const dry = await esmApi.replayFlowQa({ runDir, caseId: 'TC-API-1', outPath, dryRun: true });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.kind, 'web');
    assert.equal(dry.format, 'mp4');
    assert.equal(dry.exitCode, 0);
    assert.equal(dry.outcome, undefined);

    const recorded = await esmApi.replayFlowQa({ runDir, caseId: 'TC-API-1', outPath, lang: 'en' });
    assert.equal(recorded.dryRun, false);
    assert.equal(recorded.kind, 'web');
    assert.equal(recorded.format, 'mp4');
    assert.equal(recorded.outcome, 'passed');
    assert.equal(recorded.exitCode, 0);
    if (process.platform !== 'win32') assert.equal((await stat(outPath)).mode & 0o777, 0o600);
    const probe = JSON.parse(execFileSync(esmApi.resolveFfprobe(), [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name,width,height,r_frame_rate:format=duration',
      '-of', 'json', outPath,
    ], { encoding: 'utf8' }));
    assert.deepEqual(probe.streams, [{ codec_name: 'h264', width: 1280, height: 720, r_frame_rate: '30/1' }]);
    assert.ok(Number(probe.format.duration) > 1);
  } finally {
    await site.close();
    await rm(work, { recursive: true, force: true });
  }
});

test('Korean/CJK caption fallback stack and --format webm replay succeed without FFmpeg or FFprobe', { timeout: 60_000 }, async () => {
  const overlayCss = await readFile(overlayFile, 'utf8');
  const captionFontMatch = overlayCss.match(/#__demo-caption\s*\{[\s\S]*?font-family:\s*([^;]+);/);
  assert.ok(captionFontMatch, 'Expected font-family declaration on #__demo-caption');
  const captionFont = captionFontMatch[1];
  for (const fallback of ["'Noto Sans CJK KR'", "'Apple SD Gothic Neo'", "'Malgun Gothic'", 'sans-serif']) {
    assert.ok(captionFont.includes(fallback), `Expected ${fallback} in caption font-family: ${captionFont}`);
  }
  assert.ok(
    captionFont.indexOf("'Noto Sans CJK KR'") < captionFont.lastIndexOf('sans-serif'),
    'CJK fallback fonts must appear before generic sans-serif',
  );

  const work = await mkdtemp(join(tmpdir(), 'demo-video-webm-ko-'));
  const site = await startSampleSite({ strict: true });
  try {
    const emptyBin = join(work, 'empty-bin');
    const runDir = join(work, 'run');
    const apiOut = join(work, 'ko-replay-api.webm');
    const cliOut = join(work, 'ko-replay-cli.webm');
    await mkdir(emptyBin);
    await mkdir(runDir);

    const snapshot = JSON.stringify({
      schemaVersion: 'flow-qa/suite-1',
      id: 'orders-ko-webm',
      cases: [{
        id: 'TC-KO-WEBM',
        steps: [
          { type: 'open', path: '/' },
          { type: 'click', locator: { by: 'role', value: 'button', name: 'Open details' } },
          { type: 'assertText', locator: { by: 'role', value: 'heading', name: 'Orders' }, expected: 'Orders' },
        ],
      }],
    });
    await writeFile(join(runDir, 'suite.json'), snapshot);
    await writeFile(join(runDir, 'qa-report.json'), JSON.stringify({
      schemaVersion: 'flow-qa/report-1',
      runId: randomUUID(),
      suiteId: 'orders-ko-webm',
      suiteHash: createHash('sha256').update(snapshot).digest('hex'),
      target: { url: site.url },
      cases: [{ id: 'TC-KO-WEBM', status: 'passed', attempts: [{ status: 'passed' }] }],
    }));

    const noFfmpegEnv: NodeJS.ProcessEnv = { ...process.env, PATH: emptyBin };
    if (process.platform === 'win32') noFfmpegEnv.Path = emptyBin;
    delete noFfmpegEnv.DEMO_VIDEO_FFMPEG;
    delete noFfmpegEnv.DEMO_VIDEO_FFPROBE;
    delete noFfmpegEnv.FFMPEG_PATH;
    delete noFfmpegEnv.FFPROBE_PATH;

    await assert.rejects(
      () => esmApi.replayFlowQa({
        runDir,
        caseId: 'TC-KO-WEBM',
        outPath: join(work, 'bad.avi'),
        format: 'avi' as unknown as esmApi.ReplayFormat,
        env: noFfmpegEnv,
        cwd: work,
      }),
      /Choose mp4 or webm/,
    );

    const recorded = await esmApi.replayFlowQa({
      runDir,
      caseId: 'TC-KO-WEBM',
      outPath: apiOut,
      lang: 'ko',
      format: 'webm',
      env: noFfmpegEnv,
      cwd: work,
    });
    assert.equal(recorded.dryRun, false);
    assert.equal(recorded.kind, 'web');
    assert.equal(recorded.format, 'webm');
    assert.equal(recorded.outcome, 'passed');
    assert.equal(recorded.exitCode, 0);

    const ebmlMagic = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
    const apiBytes = await readFile(apiOut);
    assert.ok((await stat(apiOut)).size > 1000, 'Expected non-empty WebM recording');
    assert.deepEqual(apiBytes.subarray(0, 4), ebmlMagic, 'Expected EBML/WebM magic bytes 1a 45 df a3');

    const cliRun = await execFileAsync(
      process.execPath,
      [cliEntry, 'replay', runDir, '--case', 'TC-KO-WEBM', '--out', cliOut, '--lang', 'ko', '--format', 'webm'],
      { encoding: 'utf8', env: noFfmpegEnv, cwd: work, timeout: 60_000 },
    );
    assert.match(cliRun.stdout, /Replay passed/);
    const cliBytes = await readFile(cliOut);
    assert.ok(cliBytes.length > 1000, 'Expected non-empty WebM recording from CLI');
    assert.deepEqual(cliBytes.subarray(0, 4), ebmlMagic, 'Expected EBML/WebM magic bytes 1a 45 df a3 from CLI');
  } finally {
    await site.close();
    await rm(work, { recursive: true, force: true });
  }
});


test('web replay requires remote opt-in and refuses a cross-origin navigation through local redirects', { timeout: 30_000 }, async () => {
  const work = await mkdtemp(join(tmpdir(), 'demo-video-private-'));
  const outPath = join(work, 'private.webm');
  const options = { runDir: work, caseId: 'TC-PRIVATE', outPath, format: 'webm' as const };
  let foreignRequests = 0;
  const foreign = createServer((_request, response) => { foreignRequests++; response.end('not the test site'); });
  const site = createServer((request, response) => {
    response.writeHead(302, { location: request.url === '/first' ? '/second' : `http://127.0.0.1:${(foreign.address() as AddressInfo).port}/` });
    response.end();
  });
  try {
    await Promise.all([foreign, site].map(server => new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))));
    const snapshot = JSON.stringify({
      schemaVersion: 'flow-qa/suite-1', id: 'privacy-replay', cases: [{ id: 'TC-PRIVATE', steps: [
        { type: 'open', path: '/first' }, { type: 'assertUrl', expected: '/second' },
      ] }],
    });
    await writeFile(join(work, 'suite.json'), snapshot);
    const saveReport = (url: string) => writeFile(join(work, 'qa-report.json'), JSON.stringify({
      schemaVersion: 'flow-qa/report-1', runId: randomUUID(), suiteId: 'privacy-replay',
      suiteHash: createHash('sha256').update(snapshot).digest('hex'), target: { url },
      cases: [{ id: 'TC-PRIVATE', status: 'passed', attempts: [{ status: 'passed' }] }],
    }));
    await writeFile(join(work, 'qa-report.json'), '<qa-private@example.test>');
    await assert.rejects(esmApi.replayFlowQa({ ...options, dryRun: true }), { message: 'Invalid saved Flow QA JSON.' });
    await saveReport('https://preview.example.test/customer-id-57');
    const planned = await esmApi.replayFlowQa({ ...options, dryRun: true });
    assert.deepEqual(planned.targets, ['https://preview.example.test']);
    await assert.rejects(esmApi.replayFlowQa(options), /requires --allow-remote/);

    await saveReport(`http://127.0.0.1:${(site.address() as AddressInfo).port}`);
    await assert.rejects(esmApi.replayFlowQa(options), /could not finish the recording/);
    assert.equal(foreignRequests, 0);
    await assert.rejects(stat(outPath), { code: 'ENOENT' });
  } finally {
    await Promise.all([foreign, site].map(server => new Promise<void>(resolve => server.close(() => resolve()))));
    await rm(work, { recursive: true, force: true });
  }
});
