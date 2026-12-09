import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { startSampleSite } from '../examples/fixture';
import * as esmApi from '../dist/esm/index.js';

const cjsEntry = fileURLToPath(new URL('../dist/cjs/cjs.js', import.meta.url));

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
    assert.equal(dry.exitCode, 0);
    assert.equal(dry.outcome, undefined);

    const recorded = await esmApi.replayFlowQa({ runDir, caseId: 'TC-API-1', outPath, lang: 'en' });
    assert.equal(recorded.dryRun, false);
    assert.equal(recorded.kind, 'web');
    assert.equal(recorded.outcome, 'passed');
    assert.equal(recorded.exitCode, 0);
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
