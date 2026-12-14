import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readJourney } from '../skills/demo-video/scripts/journey-contract.mjs';
import { resolveFfmpeg, resolveFfprobe } from '../skills/demo-video/scripts/ffmpeg.mjs';

const cli = fileURLToPath(new URL('../bin/demo-video.mjs', import.meta.url));
const stage = { target: 'admin', platform: 'web', title: 'Admin', steps: [{ type: 'assertText' }] };
const suite = { schemaVersion: 'flow-qa/journey-1', id: 'journey', case: {
  id: 'TC-42', title: 'Use benefit', phases: [stage, { ...stage, target: 'app', platform: 'mobile', title: 'App' },
    { ...stage, target: 'web', title: 'Web' }],
} };

test('a saved journey video preserves the failure and consumes only its two JSON files', { timeout: 60_000 }, async () => {
  const temp = await mkdtemp(join(tmpdir(), 'demo-journey-test-'));
  try {
    const input = join(temp, 'capture.webm');
    const ffmpeg = resolveFfmpeg();
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=blue:s=320x240:r=30:d=0.6', '-c:v', 'libvpx-vp9', input]);
    const footage = await readFile(input);
    await rm(input);
    const captured = { mediaType: 'video/webm', startMs: 0, sha256: createHash('sha256').update(footage).digest('hex'), data: footage.toString('base64') };
    const snapshot = JSON.stringify(suite);
    const report = {
      schemaVersion: 'flow-qa/journey-report-1', runId: '67786567-33cf-4967-bcfb-18e87283d25d',
      suiteId: suite.id, suiteHash: createHash('sha256').update(snapshot).digest('hex'),
      caseId: 'TC-42', status: 'failed', recorded: true,
      phases: suite.case.phases.map(({ target, title, platform }, index) => {
        const status = ['passed', 'failed', 'not-run'][index];
        return { target, title, platform, status, clips: index < 2 ? [captured] : [],
          steps: [{ number: 1, type: 'assertText', status, ...(index < 2 ? { startMs: 200 } : {}) }] };
      }),
    };
    assert.throws(() => readJourney(suite, { ...report, status: 'passed' }, 'TC-42'), /disagrees/);
    await writeFile(join(temp, 'suite.json'), snapshot);
    await writeFile(join(temp, 'qa-report.json'), JSON.stringify(report));
    assert.deepEqual((await readdir(temp)).sort(), ['qa-report.json', 'suite.json']);
    const output = join(temp, 'result.mp4');
    const args = [cli, 'replay', temp, '--case', 'TC-42', '--out', output];
    const rendered = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 45_000 });
    assert.equal(rendered.status, 2, rendered.stderr || rendered.stdout);
    assert.match(rendered.stdout, /admin → app → web.*original failed/);
    const metadata = JSON.parse(execFileSync(resolveFfprobe(),
      ['-v', 'error', '-show_entries', 'stream=codec_name,width,height', '-of', 'json', output], { encoding: 'utf8' }));
    assert.deepEqual(metadata.streams, [{ codec_name: 'h264', width: 1280, height: 720 }]);

    await rm(output);
    const webmRejected = spawnSync(
      process.execPath,
      [cli, 'replay', temp, '--case', 'TC-42', '--out', join(temp, 'result.webm'), '--format', 'webm'],
      { encoding: 'utf8' },
    );
    assert.equal(webmRejected.status, 1);
    assert.match(webmRejected.stderr, /Multi-clip journey stitching requires MP4.*FFmpeg/i);

    captured.sha256 = 'a'.repeat(64);
    await writeFile(join(temp, 'qa-report.json'), JSON.stringify(report));
    const invalid = spawnSync(process.execPath, [...args, '--dry-run'], { encoding: 'utf8' });
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /video failed integrity checks/);
  } finally { await rm(temp, { recursive: true, force: true }); }
});
