import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, createReadStream, existsSync } from 'node:fs';
import { copyFile, cp, lstat, mkdtemp, open, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { assertSupportedNode } from './node-version.mjs';
import { resolveFfmpeg, resolveFfprobe } from './ffmpeg.mjs';
import { readJourney } from './journey-contract.mjs';

const usage = 'Usage: ' + (process.env.DEMO_VIDEO_REPLAY_COMMAND || 'node flow-qa.mjs')
  + ' <run-directory> --case <id> --out <video.mp4|video.webm> [--lang ko|en] [--format mp4|webm] [--dry-run] [--allow-remote] [--mask-selector CSS] [--ffmpeg <path>] [--ffprobe <path>]';
const id = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
const runId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const locators = new Set(['role', 'text', 'label', 'testId']);
const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

function isLoopback(url) {
  return url.hostname === 'localhost' || url.hostname.endsWith('.localhost') ||
    url.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
}

function readTarget(raw) {
  const url = new URL(raw);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url))) ||
    url.username || url.password || url.search || url.hash) {
    throw new Error('Expected the original HTTPS or loopback HTTP target URL, without credentials, query, or hash.');
  }
  return url;
}

function readStep(step, target, index) {
  const { type, path, locator, value, visible, expected, match } = step ?? {};
  const invalid = () => new Error('Invalid data for saved step ' + (index + 1) + '.');
  switch (type) {
    case 'open': {
      if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) throw invalid();
      const url = new URL(path, target);
      if (url.origin !== target.origin) throw invalid();
      return { type, url: url.href };
    }
    case 'assertUrl':
      if (!hasText(expected)) throw invalid();
      return { type, url: new URL(expected, target).href };
    case 'click':
    case 'fill':
    case 'assertVisible':
    case 'assertText': {
      if (!locators.has(locator?.by) || !hasText(locator.value) ||
        (locator.name !== undefined && (locator.by !== 'role' || !hasText(locator.name)))) throw invalid();
      const selected = { by: locator.by, value: locator.value, name: locator.name };
      if (type === 'click') return { type, locator: selected };
      if (type === 'fill' && typeof value === 'string') return { type, locator: selected, value };
      if (type === 'assertVisible' && (visible === undefined || typeof visible === 'boolean')) {
        return { type, locator: selected, visible: visible ?? true };
      }
      if (type === 'assertText' && hasText(expected) && (match === undefined || match === 'equals' || match === 'contains')) {
        return { type, locator: selected, expected, match: match ?? 'equals' };
      }
      throw invalid();
    }
    default:
      throw new Error('Recording requires fixed web steps. Unsupported step at position ' + (index + 1) + '.');
  }
}

async function readLocalJsonFile(file, maxBytes) {
  let handle;
  try {
    handle = await open(file, constants.O_RDONLY);
  } catch (error) {
    if (error?.code === 'ENOENT') throw new Error('Missing required input file: ' + file);
    throw error;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > maxBytes) throw new Error('The saved JSON file is missing or exceeds the size limit.');
    const chunks = [];
    for await (const chunk of handle.createReadStream({ autoClose: false, end: info.size })) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    if (bytes.length !== info.size) throw new Error('The saved JSON file changed while it was being read.');
    return bytes;
  } finally { await handle.close(); }
}

function parseSavedJson(input) {
  try { return JSON.parse(input.toString('utf8')); }
  catch { throw new Error('Invalid saved Flow QA JSON.'); }
}

async function readReplay(directory, caseId) {
  let dirInfo;
  try {
    dirInfo = await stat(directory);
  } catch (error) {
    if (error?.code === 'ENOENT') throw new Error('Run directory not found: ' + directory);
    throw error;
  }
  if (!dirInfo.isDirectory()) throw new Error('Run path is not a directory: ' + directory);
  const snapshot = await readLocalJsonFile(join(directory, 'suite.json'), 16 * 1024 * 1024);
  const reportText = await readLocalJsonFile(join(directory, 'qa-report.json'), 80 * 1024 * 1024);
  const report = parseSavedJson(reportText);
  if (!['flow-qa/report-1', 'flow-qa/journey-report-1'].includes(report?.schemaVersion) || !runId.test(report.runId)) {
    throw new Error('Unsupported Flow QA run report format.');
  }
  const hash = createHash('sha256').update(snapshot).digest('hex');
  if (hash !== report.suiteHash) throw new Error('The saved case snapshot does not match this Flow QA report.');
  const suite = parseSavedJson(snapshot);
  if (report.schemaVersion === 'flow-qa/journey-report-1') return readJourney(suite, report, caseId);
  if (!Array.isArray(report.cases)) throw new Error('Unsupported Flow QA run report format.');
  if (suite?.schemaVersion !== 'flow-qa/suite-1' || suite.id !== report.suiteId || !Array.isArray(suite.cases)) {
    throw new Error('Unsupported Flow QA case snapshot format.');
  }
  if ((suite.platform !== undefined && suite.platform !== 'web') ||
    (report.target?.kind !== undefined && report.target.kind !== 'web')) {
    throw new Error('This recorder supports fixed web cases. Native cases need a device recording.');
  }
  const target = readTarget(report.target?.url);
  const cases = suite.cases.filter((item) => item?.id === caseId);
  const results = report.cases.filter((item) => item?.id === caseId);
  const result = results[0];
  if (cases.length !== 1 || results.length !== 1 ||
    !['passed', 'failed', 'flaky'].includes(result.status) || !Array.isArray(result.attempts) ||
    !result.attempts.some((attempt) => ['passed', 'failed'].includes(attempt?.status))) {
    throw new Error('Choose a case with an executed attempt in this Flow QA report.');
  }
  const [testCase] = cases;
  if ((testCase.questions !== undefined && (!Array.isArray(testCase.questions) || testCase.questions.length)) ||
    !Array.isArray(testCase.steps) || !testCase.steps.length || testCase.steps.length > 100) {
    throw new Error('Choose a saved case with executable steps and resolved questions.');
  }
  const steps = testCase.steps.map((step, index) => readStep(step, target, index));
  if (!steps.some((step) => step.type.startsWith('assert'))) throw new Error('The saved case needs an assertion.');
  return { caseId, target: target.href, steps, originalRun: report.runId, originalStatus: result.status };
}

async function record(replay, output, binaries = {}) {
  const runtime = resolve(process.env.DEMO_VIDEO_RUNTIME || join(homedir(), '.cache', 'demo-video', 'runtime'));
  const packageRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const fromRuntime = createRequire(join(runtime, 'package.json'));
  const fromScript = createRequire(import.meta.url);
  const compiledName = replay.kind === 'journey' ? 'flow-qa-journey.js' : 'flow-qa-replay.js';
  const entry = replay.kind === 'journey' ? 'flow-qa-journey.ts' : 'flow-qa-replay.ts';

  const runtimeCompiled = join(runtime, 'dist', 'runtime', compiledName);
  const packageCompiled = join(packageRoot, 'dist', 'runtime', compiledName);

  let runnerArgs;
  let playwright;
  let useLegacyTsx = false;
  let tsx;

  if (existsSync(runtimeCompiled) && existsSync(join(runtime, 'dist', 'runtime', 'recording-privacy'))) {
    try {
      playwright = fromRuntime.resolve('playwright/test');
      runnerArgs = [runtimeCompiled];
    } catch {
      // Fall through to local/legacy checks.
    }
  }
  if (!runnerArgs && existsSync(packageCompiled)) {
    try {
      playwright = fromScript.resolve('playwright/test');
      runnerArgs = [packageCompiled];
    } catch {
      // Fall through to legacy tsx runtime.
    }
  }
  if (!runnerArgs) {
    try {
      tsx = fromRuntime.resolve('tsx/cli');
      playwright = fromRuntime.resolve('playwright/test');
      useLegacyTsx = true;
    } catch {
      throw new Error('Prepare the Demo Video runtime (Playwright and compiled dist/runtime or tsx) or set DEMO_VIDEO_RUNTIME.');
    }
  }

  const temporary = await mkdtemp(join(tmpdir(), 'demo-video-flow-qa-'));
  try {
    if (useLegacyTsx) {
      let source = fileURLToPath(new URL('./' + entry, import.meta.url));
      let localPlaywright;
      try { localPlaywright = fromScript.resolve('playwright/test'); }
      catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
      if (localPlaywright !== playwright) {
        // A skill copied outside its npm tree can still use a configured runtime.
        await Promise.all([entry, 'flow-qa-captions.ts', 'record.ts', 'human.ts', 'overlay.js', 'node-version.mjs', 'ffmpeg.mjs'].map((file) =>
          copyFile(new URL('./' + file, import.meta.url), join(temporary, file))));
        await cp(new URL('./hds/', import.meta.url), join(temporary, 'hds'), { recursive: true });
        await symlink(join(runtime, 'node_modules'), join(temporary, 'node_modules'), 'junction');
        source = join(temporary, entry);
      }
      runnerArgs = [tsx, source];
    }
    await writeFile(join(temporary, 'case.json'), JSON.stringify(replay), { mode: 0o600 });
    const childEnv = {
      ...process.env,
      PATH: join(runtime, 'bin') + delimiter + (process.env.PATH ?? ''),
    };
    if (replay.format !== 'webm') {
      childEnv.DEMO_VIDEO_FFMPEG = resolveFfmpeg(binaries.ffmpeg, process.env, { cwd: process.cwd() });
      childEnv.DEMO_VIDEO_FFPROBE = resolveFfprobe(binaries.ffprobe, process.env, { cwd: process.cwd() });
    }
    const run = spawnSync(process.execPath, runnerArgs, {
      cwd: temporary, stdio: 'ignore', timeout: 300000,
      env: childEnv,
    });
    if (run.error) throw run.error;
    if (run.status !== 0 && run.status !== 2) throw new Error('Demo Video could not finish the recording. ' + (run.signal ?? 'exit code ' + run.status));
    const outputArtifact = replay.format === 'webm' ? 'captioned.webm' : 'captioned.mp4';
    const destination = await open(output, 'wx', 0o600);
    try {
      await pipeline(createReadStream(join(temporary, outputArtifact)), destination.createWriteStream());
    } catch (error) {
      await destination.close();
      await rm(output, { force: true });
      throw error;
    } finally {
      await destination.close();
    }
    return run.status === 0 ? 'passed' : 'failed';
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

try {
  assertSupportedNode();
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' }, case: { type: 'string' }, out: { type: 'string' },
      lang: { type: 'string', default: 'en' }, format: { type: 'string', default: 'mp4' }, 'dry-run': { type: 'boolean' },
      ffmpeg: { type: 'string' }, ffprobe: { type: 'string' },
      'allow-remote': { type: 'boolean' }, 'mask-selector': { type: 'string', multiple: true },
    },
  });
  if (values.help) {
    console.log(usage);
  } else {
    if (values.format !== 'mp4' && values.format !== 'webm') {
      throw new Error('Choose mp4 or webm with --format.');
    }
    const expectedExt = values.format === 'webm' ? '.webm' : '.mp4';
    if (positionals.length !== 1 || !values.case || !id.test(values.case) || extname(values.out ?? '') !== expectedExt) {
      throw new Error(usage);
    }
    if (values.lang !== 'ko' && values.lang !== 'en') throw new Error('Choose ko or en with --lang.');
    const output = resolve(values.out);
    if (await lstat(output).catch((error) => { if (error.code !== 'ENOENT') throw error; })) {
      throw new Error('Choose a new output path. A file already exists there.');
    }
    const outputDir = await stat(dirname(output)).catch((error) => {
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return undefined;
      throw error;
    });
    if (!outputDir?.isDirectory()) throw new Error('Choose an existing output directory.');
    const replay = await readReplay(resolve(positionals[0]), values.case);
    const journey = replay.kind === 'journey';
    if (journey && values.format === 'webm') {
      throw new Error('Multi-clip journey stitching requires MP4 output with FFmpeg (--format mp4). WebM fallback (--format webm) is only supported for single-target web replays.');
    }
    const maskSelectors = values['mask-selector'] ?? [];
    if (maskSelectors.length > 100 || maskSelectors.some(selector => !selector.trim() || selector.length > 500 || /[{}]/.test(selector))) {
      throw new Error('Pass up to 100 CSS selectors as recording masks.');
    }
    const targets = journey ? replay.phases.map(phase => phase.target).join(' → ') : new URL(replay.target).origin;
    console.log('Flow QA ' + replay.originalRun + ' · ' + values.case + ' · ' + targets + ' · original ' + replay.originalStatus);
    if (!values['dry-run']) {
      if (!journey && !isLoopback(new URL(replay.target)) && values['allow-remote'] !== true) {
        throw new Error('Remote web replay requires --allow-remote after confirming the test environment.');
      }
      if (journey && maskSelectors.length) throw new Error('Masks apply during web recording. Review or edit saved journey clips before sharing.');
      if (journey && !replay.recorded) throw new Error('This journey report was saved without screen recording.');
      const outcome = await record({ ...replay, language: values.lang, format: values.format, maskSelectors }, output, {
        ffmpeg: values.ffmpeg, ffprobe: values.ffprobe,
      });
      console.log((journey ? 'Recorded QA ' : 'Replay ') + outcome + ' · ' + output);
      if (outcome !== 'passed') process.exitCode = 2;
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
