import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { startSampleSite } from '../examples/fixture';
import { resolveFfprobe } from '../skills/demo-video/scripts/ffmpeg.mjs';

const run = promisify(execFile);
const runtime = fileURLToPath(new URL('../', import.meta.url));
const recorder = fileURLToPath(new URL('../skills/demo-video/scripts/flow-qa.mjs', import.meta.url));

test('a saved Flow QA web case becomes an MP4 from two files in a Korean path', { timeout: 45_000 }, async () => {
  const work = await mkdtemp(join(tmpdir(), 'demo-video-archive-test-'));
  try {
    const site = await startSampleSite({ strict: true });
    try {
      const input = join(work, '한글 실행');
      const output = join(work, '자막 녹화.mp4');
      await mkdir(input);
      const snapshot = JSON.stringify({
        schemaVersion: 'flow-qa/suite-1', id: 'orders', cases: [{
          id: 'TC-01', questions: [], steps: [
            { type: 'open', path: '/' },
            { type: 'assertText', locator: { by: 'role', value: 'heading', name: 'Orders' }, expected: 'Orders' },
          ],
        }],
      });
      await writeFile(join(input, 'suite.json'), snapshot);
      await writeFile(join(input, 'qa-report.json'), JSON.stringify({
        schemaVersion: 'flow-qa/report-1', runId: randomUUID(), suiteId: 'orders',
        suiteHash: createHash('sha256').update(snapshot).digest('hex'), target: { url: site.url },
        cases: [{ id: 'TC-01', status: 'passed', attempts: [{ status: 'passed' }] }],
      }));
      const { stdout } = await run(process.execPath, [
        recorder, input, '--case', 'TC-01', '--out', output, '--lang', 'ko',
      ], { env: { ...process.env, DEMO_VIDEO_RUNTIME: runtime }, timeout: 40_000 });
      assert.match(stdout, /Replay passed/);
      assert.equal((await readFile(output)).subarray(4, 8).toString('ascii'), 'ftyp');
    } finally {
      await site.close();
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('replay observes rendered text and preserves the assertion deadline', { timeout: 45_000 }, async () => {
  const work = await mkdtemp(join(tmpdir(), 'demo-video-timing-test-'));
  const site = createServer((request, response) => {
    const delay = request.url === '/early' ? 1500 : 3450;
    const label = request.url === '/early' ? '\uE001 Start \uE002 (QA) \u{F0000}' : 'Start';
    const mistake = request.url === '/early' ? '<button>Start (QAA)</button>' : '';
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(`<button onclick="setTimeout(() => document.querySelector('output span').textContent = 'Done', ${delay})">${label}</button>${mistake}<output><span>Waiting</span><span hidden>Internal detail</span></output>`);
  });
  await new Promise<void>(resolve => site.listen(0, '127.0.0.1', resolve));
  try {
    const target = { url: 'http://127.0.0.1:' + (site.address() as AddressInfo).port };
    const fixtures = [{ path: '/early', status: 'passed' }, { path: '/late', status: 'failed' }, { path: '/hidden', status: 'failed' }];
    const cases = fixtures.map(({ path }) => ({ id: path.slice(1), steps: [
      { type: 'open', path },
      { type: 'click', locator: { by: 'role', value: 'button', name: path === '/early' ? 'Start (QA)' : 'Start' } },
      { type: 'assertText', locator: { by: 'role', value: 'status' },
        ...(path === '/hidden' ? { expected: 'Internal detail', match: 'contains' } : { expected: 'Done' }) },
    ] }));
    const snapshot = JSON.stringify({ schemaVersion: 'flow-qa/suite-1', id: 'timing', cases });
    await writeFile(join(work, 'suite.json'), snapshot);
    await writeFile(join(work, 'qa-report.json'), JSON.stringify({
      schemaVersion: 'flow-qa/report-1', runId: randomUUID(), suiteId: 'timing',
      suiteHash: createHash('sha256').update(snapshot).digest('hex'), target,
      cases: fixtures.map(({ path, status }) => ({ id: path.slice(1), status, attempts: [{ status }] })),
    }));
    for (const { path, status } of fixtures) {
      const id = path.slice(1);
      const output = join(work, id + '.mp4');
      const result = await run(process.execPath, [recorder, work, '--case', id, '--out', output], {
        env: { ...process.env, DEMO_VIDEO_RUNTIME: runtime },
      }).then(({ stdout }) => ({ code: 0, stdout })).catch(error => ({
        code: error.code,
        stdout: [error.stdout, error.stderr].filter(Boolean).join('\n'),
      }));
      assert.equal(result.code, status === 'passed' ? 0 : 2, result.stdout);
      assert.match(result.stdout, new RegExp(`original ${status}[\\s\\S]*Replay ${status}`));
      assert.equal((await readFile(output)).subarray(4, 8).toString('ascii'), 'ftyp');
      const { stdout } = await run(resolveFfprobe(), [
        '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'format=duration:stream=r_frame_rate', '-of', 'json', output,
      ]);
      const video = JSON.parse(stdout);
      assert.equal(video.streams[0].r_frame_rate, '30/1');
      assert.ok(Number(video.format.duration) >= (status === 'failed' ? 5.4 : 3.9), stdout);
    }
  } finally {
    site.closeAllConnections?.();
    await new Promise<void>(resolve => site.close(() => resolve()));
    await rm(work, { recursive: true, force: true });
  }
});
