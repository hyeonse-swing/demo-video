import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { startSampleSite } from '../examples/fixture';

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
