import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { resolveFfprobe } from '../skills/demo-video/scripts/ffmpeg.mjs';

const run = promisify(execFile);
const [movie = 'artifacts/npm-replay.mp4'] = process.argv.slice(2);
const output = resolve(movie);
const project = process.cwd();
const temp = await mkdtemp(join(tmpdir(), 'demo-video-npm-'));
const consumer = join(temp, '새 소비자');
const npm = process.env.npm_execpath;
assert.ok(npm, 'Run via npm run smoke:package.');
const packageName = '@ihyeon/demo-video';
const source = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'));
const env = {
  ...process.env,
  npm_config_cache: join(temp, 'npm-cache'),
  PLAYWRIGHT_BROWSERS_PATH: join(temp, 'browser-cache'),
  CODEX_HOME: join(temp, 'Codex home'),
  DEMO_VIDEO_RUNTIME: join(temp, 'missing external runtime'),
};
const npmRun = (args, cwd = consumer) => run(process.execPath, [npm, ...args], { cwd, env, timeout: 300_000 });
const cli = (...args) => npmRun(['exec', '--offline', '--no', '--', 'demo-video', ...args]);
const fixture = createServer((request, response) => {
  response.setHeader('content-security-policy', "default-src 'self'; script-src 'self'");
  if (request.url === '/actions.js') {
    response.setHeader('content-type', 'text/javascript');
    return response.end("document.querySelector('button').onclick=()=>{document.querySelector('output').textContent='Recorded';};");
  }
  response.setHeader('content-type', 'text/html; charset=utf-8');
  response.end('<!doctype html><button>Record</button><output>Ready</output><script src="/actions.js"></script>');
});

try {
  await mkdir(consumer);
  await mkdir(dirname(output), { recursive: true });
  let spec = process.env.DEMO_VIDEO_PACKAGE_SPEC;
  if (!spec) {
    const packed = JSON.parse((await npmRun(['pack', '--json', '--pack-destination', temp], project)).stdout)[0];
    const requiredPaths = [
      'skills/demo-video/SKILL.md',
      'skills/demo-video-profile/SKILL.md',
      'dist/esm/index.js',
      'dist/esm/index.d.ts',
      'dist/esm/cli.js',
      'dist/cjs/cjs.js',
      'dist/cjs/cjs.d.ts',
      'dist/cjs/package.json',
      'dist/runtime/flow-qa-replay.js',
      'dist/runtime/flow-qa-journey.js',
      'llms.txt',
    ];
    const paths = packed.files.map(file => file.path);
    for (const path of requiredPaths) assert.ok(paths.includes(path), 'Missing ' + path);
    assert.ok(paths.every(path => /^(?:LICENSE|README(?:\.ko)?\.md|llms\.txt|package\.json|bin\/demo-video\.mjs|dist\/(?:esm|cjs|runtime)\/|scripts\/install\.mjs|skills\/(?:demo-video|demo-video-profile)\/(?:SKILL\.md|agents\/|references\/|scripts\/))/.test(path)));
    assert.ok(paths.every(path => !/(?:^|\/)(?:node_modules|profiles|\.env[^/]*)(?:\/|$)/i.test(path)), 'Unexpected private files in tarball.');
    spec = join(temp, packed.filename);
  }
  await npmRun(['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund',
    '--registry=https://registry.npmjs.org/', spec]);
  const install = join(consumer, 'node_modules', '@ihyeon', 'demo-video');
  const installed = JSON.parse(await readFile(join(install, 'package.json'), 'utf8'));
  assert.equal(installed.name, packageName);
  assert.equal(installed.version, source.version);
  assert.equal(installed.engines.node, source.engines.node);
  assert.deepEqual(Object.keys(installed.dependencies).sort(), ['playwright']);
  assert.equal(installed.dependencies.playwright, source.dependencies.playwright);
  const lock = JSON.parse(await readFile(join(consumer, 'package-lock.json'), 'utf8'));
  assert.ok(Object.keys(lock.packages).every(path => !/(?:^|\/)flow-qa$/.test(path)), 'Flow QA must not be installed.');
  assert.ok(Object.keys(lock.packages).every(path => !/(?:^|\/)tsx$/.test(path)), 'tsx must not be installed at runtime.');

  // Verify programmatic ESM and CJS entrypoints from the fresh consumer.
  const esmCheck = await run(process.execPath, [
    '--input-type=module',
    '-e',
    "import { replayFlowQa, runDoctor, resolveFfmpegBinaries, installSkills } from '@ihyeon/demo-video'; " +
    "const bins = resolveFfmpegBinaries(); " +
    "console.log(JSON.stringify({ esm: [typeof replayFlowQa, typeof runDoctor, typeof installSkills], sources: [bins.ffmpeg.source, bins.ffprobe.source] }));",
  ], { cwd: consumer, env });
  const esmParsed = JSON.parse(esmCheck.stdout);
  assert.deepEqual(esmParsed.esm, ['function', 'function', 'function']);

  const cjsCheck = await run(process.execPath, [
    '-e',
    "const api = require('@ihyeon/demo-video'); " +
    "const bins = api.resolveFfmpegBinaries(); " +
    "console.log(JSON.stringify({ cjs: [typeof api.replayFlowQa, typeof api.runDoctor, typeof api.installSkills], sources: [bins.ffmpeg.source, bins.ffprobe.source] }));",
  ], { cwd: consumer, env });
  assert.equal(cjsCheck.stderr, '', 'CJS require should not emit warnings');
  const cjsParsed = JSON.parse(cjsCheck.stdout);
  assert.deepEqual(cjsParsed.cjs, ['function', 'function', 'function']);

  const version = await cli('--version');
  assert.equal(version.stdout.trim(), installed.version);
  const shortVersion = await cli('-v');
  assert.equal(shortVersion.stdout.trim(), installed.version);

  await cli('install-skills');
  const skillsRoot = join(env.CODEX_HOME, 'skills');
  for (const name of ['demo-video', 'demo-video-profile']) {
    assert.equal(await readFile(join(skillsRoot, name, 'SKILL.md'), 'utf8'),
      await readFile(join(install, 'skills', name, 'SKILL.md'), 'utf8'));
  }
  assert.deepEqual((await readdir(skillsRoot)).sort(), ['demo-video', 'demo-video-profile']);
  await cli('install-browser');
  const diagnostic = await cli('doctor');
  assert.match(diagnostic.stdout, /OK  Chromium/);
  assert.match(diagnostic.stdout, /OK  FFmpeg with libx264 \((?:flag|env: .+|PATH|package: .+)\)/);
  assert.match(diagnostic.stdout, /OK  FFprobe \((?:flag|env: .+|PATH|package: .+)\)/);

  await new Promise((ready, reject) => {
    fixture.once('error', reject);
    fixture.listen(0, '127.0.0.1', ready);
  });
  const archive = join(temp, '저장한 실행');
  await mkdir(archive);
  const URL = 'http://127.0.0.1:' + fixture.address().port;
  const snapshot = JSON.stringify({ schemaVersion: 'flow-qa/suite-1', id: 'fixture', cases: [{
    id: 'TC-01', steps: [
      { type: 'open', path: '/' },
      { type: 'click', locator: { by: 'role', value: 'button', name: 'Record' } },
      { type: 'assertText', locator: { by: 'role', value: 'status' }, expected: 'Recorded' },
    ],
  }] });
  await writeFile(join(archive, 'suite.json'), snapshot);
  await writeFile(join(archive, 'qa-report.json'), JSON.stringify({
    schemaVersion: 'flow-qa/report-1', suiteId: 'fixture', runId: randomUUID(),
    suiteHash: createHash('sha256').update(snapshot).digest('hex'), target: { url: URL },
    cases: [{ id: 'TC-01', status: 'passed', attempts: [{ status: 'passed' }] }],
  }));
  assert.deepEqual((await readdir(archive)).sort(), ['qa-report.json', 'suite.json']);
  const replay = await cli('replay', archive, '--case', 'TC-01', '--out', output, '--lang', 'ko');
  assert.match(replay.stdout, /original passed[\s\S]*Replay passed/);
  const probe = JSON.parse((await run(resolveFfprobe(undefined, env), [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'stream=codec_name,width,height,r_frame_rate:format=duration', '-of', 'json', output,
  ], { env })).stdout);
  assert.deepEqual(probe.streams, [{ codec_name: 'h264', width: 1280, height: 720, r_frame_rate: '30/1' }]);
  assert.ok(Number(probe.format.duration) > 1);
  console.log(JSON.stringify({
    package: packageName, version: installed.version, platform: process.platform,
    node: process.version, source: process.env.DEMO_VIDEO_PACKAGE_SPEC ? 'npm registry' : 'packed tarball',
    skills: ['demo-video', 'demo-video-profile'], flowQaInstalled: false, tsxInstalled: false, video: probe,
  }, null, 2));
} finally {
  if (fixture.listening) await new Promise(ready => fixture.close(ready));
  await rm(temp, { recursive: true, force: true });
}
