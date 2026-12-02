import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const captions = {
  open: '페이지 열기',
  click: '항목 선택',
  fill: '값 입력',
  assertVisible: '요소 표시 상태 확인',
  assertText: '화면 문구 확인',
  assertUrl: '페이지 주소 확인',
};
const usage = 'Usage: node flow-qa.mjs <run-directory> --case <id> --out <video.mp4> [--project <Flow QA install directory>] [--dry-run]';
const json = JSON.stringify;

async function flowQaInstall(project) {
  const fromProject = createRequire(join(project, 'package.json'));
  let manifest;
  try {
    manifest = fromProject.resolve('@ihyeon/flow-qa/package.json');
  } catch {
    throw new Error('Find a local @ihyeon/flow-qa installation or pass its project directory with --project.');
  }
  const load = (file) => import(pathToFileURL(join(dirname(manifest), 'dist', 'src', file)).href);
  const [schema, report, selection, compiler] = await Promise.all([
    load('schema.js'), load('report.js'), load('case-selection.js'), load('compiler.js'),
  ]);
  const require = createRequire(manifest);
  return { ...schema, ...report, ...selection, ...compiler,
    web: require.resolve('@e2e-dev/web'), e2e: require.resolve('e2e') };
}

async function readReplay(runDir, caseId, flowQa) {
  const [snapshot, reportText] = await Promise.all([
    readFile(join(runDir, 'suite.json')), readFile(join(runDir, 'qa-report.json'), 'utf8'),
  ]);
  const report = JSON.parse(reportText);
  if (!flowQa.isSavedReport(report)) throw new Error('This Flow QA report is invalid or uses an unsupported format.');
  const hash = createHash('sha256').update(snapshot).digest('hex');
  if (hash !== report.suiteHash) throw new Error('The saved case snapshot does not match this Flow QA report.');
  const suite = flowQa.suiteSchema.parse(JSON.parse(snapshot));
  if (report.suiteId !== suite.id) throw new Error('The report and the case snapshot have different suite IDs.');
  if (suite.platform === 'mobile' || report.target.kind === 'mobile') {
    throw new Error('This recorder supports Flow QA web cases. Native iOS/Android cases need a device recording.');
  }
  const target = flowQa.targetSchema.parse({ url: report.target.url });
  const result = report.cases.find((item) => item.id === caseId);
  if (!result?.attempts.some((attempt) => ['passed', 'failed'].includes(attempt.status))) {
    throw new Error('Choose a case with an executed attempt in this Flow QA report.');
  }
  const selection = flowQa.selectCases(suite, [caseId]).suite;
  const testCase = selection.cases[0];
  if (testCase.questions.length) throw new Error('Resolve the case questions in Flow QA before recording.');
  const unsupported = testCase.steps.find((step) => !Object.hasOwn(captions, step.type));
  if (unsupported) throw new Error('Recording requires fixed web steps. Unsupported step: ' + unsupported.type);
  return { target, report, result, selection, testCase };
}

async function captionedTest(flowQa, replay) {
  const { selection, testCase, target } = replay;
  const { source, stepMap } = flowQa.compileSuiteWithStepMap(selection, target);
  const locations = stepMap.cases[testCase.id];
  const lines = source.trimEnd().split('\n');
  const header = lines.findIndex((line) => line.startsWith('test('));
  const body = [...locations.setupLines, ...locations.stepLines.flat()];
  if (header < 0 || lines.at(-1) !== '});' || locations.stepLines.some((group) => group.length !== 1)
    || body.length !== lines.length - header - 2 || body.some((line, index) => line !== header + index + 2)) {
    throw new Error('The installed Flow QA compiler produced an unsupported test layout.');
  }
  const signature = /async \(\{ (app(?:, \w+)*) \}\) => \{$/;
  const fixtures = lines[header].match(signature)?.[1].split(', ');
  if (!fixtures) throw new Error('The installed Flow QA compiler produced an unsupported test signature.');
  if (!fixtures.includes('browser')) fixtures.push('browser');
  const testHeader = lines[header].replace(signature, 'async ({ ' + fixtures.join(', ') + ' }) => {');
  const overlay = await readFile(new URL('./overlay.js', import.meta.url), 'utf8');
  const paintCaption = [
    '([text, label]) => {', overlay,
    '  const root = document.getElementById("__demo-root");',
    '  if (!root) throw new Error("Demo Video overlay did not mount.");',
    '  if (!root.inert) {',
    '    root.inert = true;',
    '    const style = document.createElement("style");',
    '    style.textContent = "#__demo-caption [data-demo-caption]::after { content: attr(data-demo-caption) }";',
    '    root.append(style);',
    '  }',
    '  window.__demo.caption(text, undefined, label);',
    // Render text through CSS so Flow QA text locators see only the app's text.
    '  for (const node of root.querySelectorAll("#__demo-caption > *")) {',
    '    node.dataset.demoCaption = node.textContent;',
    '    node.textContent = "";',
    '  }',
    '  return null;',
    '}',
  ].join('\n');
  const captionCode = [
    'async function show(browser, title, marker, delay = 700) {',
    '  await browser.evaluate(' + json(paintCaption) + ', [title, marker]);',
    '  await new Promise((done) => setTimeout(done, delay));',
    '}',
  ];
  const steps = testCase.steps.flatMap((step, index) => {
    const line = lines[locations.stepLines[index][0] - 1];
    const label = testCase.id + ' · ' + (index + 1) + '/' + testCase.steps.length;
    const caption = '  await show(browser, ' + json(captions[step.type]) + ', ' + json(label) + ');';
    // The first navigation creates the document that hosts the caption.
    return step.type === 'open' ? [line, caption] : [caption, line];
  });
  return [
    "import { test } from " + json(flowQa.web) + ";",
    "import { expect } from " + json(flowQa.e2e) + ";",
    ...captionCode, testHeader, '  try {',
    ...locations.setupLines.map((line) => '  ' + lines[line - 1]),
    ...steps.map((line) => '  ' + line),
    '    await show(browser, "재실행 통과", ' + json(testCase.id) + ', 1200);',
    '  } catch (error) {',
    '    await show(browser, "재실행 실패", ' + json(testCase.id) + ', 1200).catch(() => {});',
    '    throw error;',
    '  }',
    '});',
    '',
  ].join('\n');
}

async function record(flowQa, replay, output) {
  const directory = await mkdtemp(join(tmpdir(), 'demo-video-flow-qa-'));
  try {
    const testFile = join(directory, 'case.e2e.ts');
    const configFile = join(directory, 'e2e.config.ts');
    await writeFile(testFile, await captionedTest(flowQa, replay), { mode: 0o600 });
    await writeFile(configFile, [
      'import { web } from ' + json(flowQa.web) + ';',
      'export default {',
      '  projectId: ' + json(replay.selection.id) + ',',
      '  targets: [{ name: "replay", engine: web(), app: { url: ' + json(replay.target.url) + ' } }],',
      '  tests: ["case.e2e.ts"], workers: 1, output: "raw", cache: "off", trace: "off", video: "on",',
      '  timeout: 240000, assertionTimeout: 3000, retries: 0,',
      '};',
    ].join('\n'), { mode: 0o600 });
    const engine = join(dirname(flowQa.e2e), 'cli', 'bin.js');
    const run = spawnSync(process.execPath, [engine, 'run', testFile, '--config', configFile], {
      cwd: directory, encoding: 'utf8', timeout: 300000,
    });
    if (run.error) throw run.error;
    const files = await readdir(directory, { recursive: true, withFileTypes: true });
    const videos = files.filter((file) => file.isFile() && ['.webm', '.mp4'].includes(extname(file.name)));
    if (videos.length !== 1) throw new Error('Flow QA replay did not produce one recording (engine exit ' + run.status + ').');
    const [video] = videos;
    const encoded = join(directory, 'captioned.mp4');
    const cached = join(homedir(), '.cache', 'demo-video', 'runtime', 'bin', 'ffmpeg');
    const ffmpeg = process.env.DEMO_VIDEO_FFMPEG || (await lstat(cached).catch(() => null) ? cached : 'ffmpeg');
    const encode = spawnSync(ffmpeg, ['-v', 'error', '-i', join(video.parentPath, video.name), '-an',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', encoded], { stdio: 'inherit' });
    if (encode.error) throw encode.error;
    if (encode.status !== 0) throw new Error('FFmpeg did not finish the MP4.');
    await copyFile(encoded, output, constants.COPYFILE_EXCL);
    return run.status === 0 ? 'passed' : 'failed';
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { help: { type: 'boolean' }, case: { type: 'string' }, out: { type: 'string' },
      project: { type: 'string' }, 'dry-run': { type: 'boolean' } },
  });
  if (values.help) {
    console.log(usage);
  } else {
    if (positionals.length !== 1 || !values.case || !values.out || extname(values.out) !== '.mp4') throw new Error(usage);
    const runDir = resolve(positionals[0]);
    const output = resolve(values.out);
    if (await lstat(output).catch((error) => { if (error.code !== 'ENOENT') throw error; })) {
      throw new Error('Choose a new output path. A file already exists there.');
    }
    const parent = await lstat(dirname(output));
    if (!parent.isDirectory()) throw new Error('Choose an existing output directory.');
    const flowQa = await flowQaInstall(values.project ? resolve(values.project) : runDir);
    const replay = await readReplay(runDir, values.case, flowQa);
    console.log('Flow QA ' + replay.report.runId + ' · ' + values.case + ' · ' + replay.target.url
      + ' · original ' + replay.result.status);
    if (!values['dry-run']) {
      process.umask(0o077);
      const status = await record(flowQa, replay, output);
      console.log('Replay ' + status + ' · ' + output);
      if (status !== 'passed') process.exitCode = 2;
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
