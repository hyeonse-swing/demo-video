import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const installer = fileURLToPath(new URL('../scripts/install.mjs', import.meta.url));

test('install, repeat, protect, and back up both skills in a path with Korean text and spaces', async () => {
  const work = await mkdtemp(join(tmpdir(), 'demo-video-install-test-'));
  const destination = join(work, '한글 이름', 'skills');
  const run = (...args: string[]) => spawnSync(process.execPath, [installer, ...args, destination], { encoding: 'utf8' });
  try {
    assert.equal(run().status, 0);
    const installed = join(destination, 'demo-video', 'SKILL.md');
    const original = await readFile(installed, 'utf8');
    assert.match(await readFile(join(destination, 'demo-video-profile', 'SKILL.md'), 'utf8'), /name: demo-video-profile/);
    assert.equal(run().status, 0);
    await writeFile(installed, 'Existing installation');
    const protect = run();
    assert.equal(protect.status, 1);
    assert.match(protect.stderr, /--update/);
    assert.equal(await readFile(installed, 'utf8'), 'Existing installation');
    const update = run('--update');
    assert.equal(update.status, 0, update.stderr);
    assert.equal(await readFile(installed, 'utf8'), original);
    const backup = (await readdir(join(work, '한글 이름'))).find(name => name.startsWith('.demo-video-backup.'));
    assert.ok(backup);
    assert.equal(await readFile(join(work, '한글 이름', backup, 'demo-video', 'SKILL.md'), 'utf8'), 'Existing installation');
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});
