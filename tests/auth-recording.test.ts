import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from 'playwright';
import { assemble, caption, finish, startRecording } from '../skills/demo-video/scripts/record';
import { resolveFfmpeg } from '../skills/demo-video/scripts/ffmpeg.mjs';

const overlay = fileURLToPath(new URL('../skills/demo-video/scripts/overlay.js', import.meta.url));

test('login session cookies survive the switch to recording without filming the sign-in form', { timeout: 30_000 }, async () => {
  const work = await mkdtemp(join(tmpdir(), 'demo-video-login-test-'));
  const site = createServer(async (req, res) => {
    if (req.url === '/login' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const fields = new URLSearchParams(body);
      if (fields.get('user') !== 'sample' || fields.get('password') !== 'test-only') {
        res.writeHead(401).end('Rejected');
        return;
      }
      res.writeHead(303, {
        'Set-Cookie': 'demo-session=accepted; Path=/; HttpOnly; SameSite=Strict',
        Location: '/account',
      }).end();
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url === '/account' && req.headers.cookie === 'demo-session=accepted') {
      res.end('<h1>Private account</h1>');
    } else {
      res.statusCode = req.url === '/account' ? 401 : 200;
      res.end('<form method="post" action="/login">' +
        '<label>User <input name="user"></label><label>Password <input type="password" name="password"></label>' +
        '<button>Sign in</button></form>');
    }
  });
  try {
    await new Promise<void>((resolve, reject) => {
      site.once('error', reject);
      site.listen(0, '127.0.0.1', resolve);
    });
    const address = site.address() as { port: number };
    const account = 'http://127.0.0.1:' + address.port + '/account';
    const loginBrowser = await chromium.launch();
    let storageState;
    try {
      const login = await loginBrowser.newContext();
      const page = await login.newPage();
      assert.equal((await page.goto(account))?.status(), 401);
      await page.getByLabel('User').fill('sample');
      await page.getByLabel('Password').fill('test-only');
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.getByRole('heading', { name: 'Private account' }).waitFor();
      storageState = await login.storageState();
      assert.equal(storageState.cookies[0].expires, -1);
    } finally {
      await loginBrowser.close();
    }

    const recording = await startRecording({ storageState, outDir: work, overlayPath: overlay });
    try {
      const page = await recording.newPage();
      assert.equal((await page.goto(account))?.status(), 200);
      await page.getByRole('heading', { name: 'Private account' }).waitFor();
      assert.equal(await page.getByLabel('Password').count(), 0);
      await caption(page, 'Account after sign-in', undefined, 650);
      const clip = join(work, 'account.mp4');
      assemble(await finish(recording, work), clip, resolveFfmpeg());
      assert.equal((await readFile(clip)).subarray(4, 8).toString('ascii'), 'ftyp');
    } finally {
      await recording.close();
    }
  } finally {
    site.closeAllConnections?.();
    await new Promise<void>(resolve => site.close(() => resolve()));
    await rm(work, { recursive: true, force: true });
  }
});
