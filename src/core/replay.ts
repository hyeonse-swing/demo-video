import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, createReadStream, existsSync } from 'node:fs';
import { lstat, mkdtemp, open, rm, stat, writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, extname, join, resolve } from 'node:path';
import { resolveFfmpeg, resolveFfprobe, type EnvMap } from './ffmpeg.js';
import { readJourney, type JourneyReplay } from './journey-contract.js';
import { assertSupportedNode } from './node-version.js';

export type ReplayLanguage = 'en' | 'ko';
export type ReplayFormat = 'mp4' | 'webm';
export type ReplayOutcome = 'passed' | 'failed';

export interface ReplayFlowQaOptions {
  runDir: string;
  caseId: string;
  outPath: string;
  lang?: ReplayLanguage;
  format?: ReplayFormat;
  dryRun?: boolean;
  /** Confirm this non-loopback HTTPS destination is an approved test environment. */
  allowRemote?: boolean;
  /** Additional CSS selectors hidden from browser recording frames. */
  maskSelectors?: readonly string[];
  ffmpeg?: string;
  ffprobe?: string;
  env?: EnvMap;
  cwd?: string;
}

export interface ReplayFlowQaResult {
  kind: 'web' | 'journey';
  format: ReplayFormat;
  caseId: string;
  originalRun: string;
  originalStatus: string;
  targets: string[];
  dryRun: boolean;
  outPath: string;
  outcome?: ReplayOutcome;
  exitCode: 0 | 2;
}

interface WebLocator {
  by: 'role' | 'text' | 'label' | 'testId';
  value: string;
  name?: string;
}

type WebStep =
  | { type: 'open' | 'assertUrl'; url: string }
  | { type: 'click'; locator: WebLocator }
  | { type: 'fill'; locator: WebLocator; value: string }
  | { type: 'assertVisible'; locator: WebLocator; visible: boolean }
  | { type: 'assertText'; locator: WebLocator; expected: string; match: 'equals' | 'contains' };

interface WebReplay {
  kind: 'web';
  caseId: string;
  target: string;
  steps: WebStep[];
  originalRun: string;
  originalStatus: string;
}

export type FlowQaReplayPlan = WebReplay | JourneyReplay;

const caseIdPattern = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
const runIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const locators = new Set(['role', 'text', 'label', 'testId']);
const hasText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

function isLoopback(url: URL): boolean {
  return url.hostname === 'localhost' || url.hostname.endsWith('.localhost') ||
    url.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
}

function readTarget(raw: unknown): URL {
  const url = new URL(String(raw));
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url))) ||
    url.username || url.password || url.search || url.hash) {
    throw new Error('Expected the original HTTPS or loopback HTTP target URL, without credentials, query, or hash.');
  }
  return url;
}

function readStep(step: any, target: URL, index: number): WebStep {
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
      const selected: WebLocator = { by: locator.by, value: locator.value, name: locator.name };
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

async function readLocalJsonFile(file: string, maxBytes: number): Promise<Buffer> {
  let handle;
  try {
    handle = await open(file, constants.O_RDONLY);
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'ENOENT') {
      throw new Error('Missing required input file: ' + file);
    }
    throw error;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > maxBytes) {
      throw new Error('The saved JSON file is missing or exceeds the size limit.');
    }
    const chunks: Buffer[] = [];
    for await (const chunk of handle.createReadStream({ autoClose: false, end: info.size })) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const bytes = Buffer.concat(chunks);
    if (bytes.length !== info.size) {
      throw new Error('The saved JSON file changed while it was being read.');
    }
    return bytes;
  } finally {
    await handle.close();
  }
}

function parseSavedJson(input: Buffer): any {
  try { return JSON.parse(input.toString('utf8')); }
  catch { throw new Error('Invalid saved Flow QA JSON.'); }
}

export async function readFlowQaReplay(runDir: string, caseId: string): Promise<FlowQaReplayPlan> {
  const directory = resolve(runDir);
  let dirInfo;
  try {
    dirInfo = await stat(directory);
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'ENOENT') {
      throw new Error('Run directory not found: ' + directory);
    }
    throw error;
  }
  if (!dirInfo.isDirectory()) throw new Error('Run path is not a directory: ' + directory);
  const snapshot = await readLocalJsonFile(join(directory, 'suite.json'), 16 * 1024 * 1024);
  const reportText = await readLocalJsonFile(join(directory, 'qa-report.json'), 80 * 1024 * 1024);
  const report = parseSavedJson(reportText);
  if (!['flow-qa/report-1', 'flow-qa/journey-report-1'].includes(report?.schemaVersion) || !runIdPattern.test(report.runId)) {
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
  const cases = suite.cases.filter((item: any) => item?.id === caseId);
  const results = report.cases.filter((item: any) => item?.id === caseId);
  const result = results[0];
  if (cases.length !== 1 || results.length !== 1 ||
    !['passed', 'failed', 'flaky'].includes(result.status) || !Array.isArray(result.attempts) ||
    !result.attempts.some((attempt: any) => ['passed', 'failed'].includes(attempt?.status))) {
    throw new Error('Choose a case with an executed attempt in this Flow QA report.');
  }
  const [testCase] = cases;
  if ((testCase.questions !== undefined && (!Array.isArray(testCase.questions) || testCase.questions.length)) ||
    !Array.isArray(testCase.steps) || !testCase.steps.length || testCase.steps.length > 100) {
    throw new Error('Choose a saved case with executable steps and resolved questions.');
  }
  const steps = testCase.steps.map((step: any, index: number) => readStep(step, target, index));
  if (!steps.some((step: WebStep) => step.type.startsWith('assert'))) {
    throw new Error('The saved case needs an assertion.');
  }
  return {
    kind: 'web',
    caseId,
    target: target.href,
    steps,
    originalRun: report.runId,
    originalStatus: result.status,
  };
}

function runChild(
  command: string,
  args: readonly string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; timeout: number },
): Promise<{ status: number | null; signal: string | null }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: 'ignore',
    });
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
    }, options.timeout);
    child.once('error', (error) => {
      clearTimeout(timer);
      rejectPromise(error);
    });
    child.once('close', (status, signal) => {
      clearTimeout(timer);
      resolvePromise({ status, signal });
    });
  });
}

async function writePrivateRecording(source: string, output: string): Promise<void> {
  const destination = await open(output, 'wx', 0o600);
  try {
    await pipeline(createReadStream(source), destination.createWriteStream());
  } catch (error) {
    await destination.close();
    await rm(output, { force: true });
    throw error;
  } finally {
    await destination.close();
  }
}

export async function replayFlowQa(
  packageRoot: string,
  options: ReplayFlowQaOptions,
): Promise<ReplayFlowQaResult> {
  assertSupportedNode();
  const {
    runDir,
    caseId,
    outPath,
    lang = 'en',
    format = 'mp4',
    dryRun = false,
    allowRemote = false,
    maskSelectors,
    ffmpeg,
    ffprobe,
    env = process.env,
    cwd = process.cwd(),
  } = options;

  if (format !== 'mp4' && format !== 'webm') {
    throw new Error('Choose mp4 or webm with --format.');
  }
  const expectedExt = format === 'webm' ? '.webm' : '.mp4';
  if (!runDir || !caseId || !caseIdPattern.test(caseId) || extname(outPath ?? '') !== expectedExt) {
    throw new Error(`Expected runDir, a valid caseId, and a ${expectedExt} outPath.`);
  }
  if (maskSelectors !== undefined && (!Array.isArray(maskSelectors) || maskSelectors.length > 100 ||
      maskSelectors.some(selector => typeof selector !== 'string' || !selector.trim() || selector.length > 500 || /[{}]/.test(selector)))) {
    throw new Error('Pass up to 100 CSS selectors as recording masks.');
  }
  if (lang !== 'ko' && lang !== 'en') {
    throw new Error('Choose ko or en with --lang.');
  }

  const output = resolve(cwd, outPath);
  const existingOut = await lstat(output).catch((error) => {
    if ((error as { code?: string } | null)?.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (existingOut) {
    throw new Error('Choose a new output path. A file already exists there.');
  }
  const outputDir = await stat(dirname(output)).catch((error) => {
    const code = (error as { code?: string } | null)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined;
    throw error;
  });
  if (!outputDir?.isDirectory()) {
    throw new Error('Choose an existing output directory.');
  }

  const replay = await readFlowQaReplay(resolve(cwd, runDir), caseId);
  if (replay.kind === 'journey' && format === 'webm') {
    throw new Error('Multi-clip journey stitching requires MP4 output with FFmpeg (--format mp4). WebM fallback (--format webm) is only supported for single-target web replays.');
  }
  const targets = replay.kind === 'journey'
    ? replay.phases.map(phase => phase.target)
    : [new URL(replay.target).origin];

  if (dryRun) {
    return {
      kind: replay.kind,
      format,
      caseId,
      originalRun: replay.originalRun,
      originalStatus: replay.originalStatus,
      targets,
      dryRun: true,
      outPath: output,
      exitCode: 0,
    };
  }

  if (replay.kind === 'web' && !isLoopback(new URL(replay.target)) && allowRemote !== true) {
    throw new Error('Remote web replay requires --allow-remote or allowRemote: true after confirming the test environment.');
  }
  if (replay.kind === 'journey' && maskSelectors?.length) {
    throw new Error('Masks apply during web recording. Review or edit saved journey clips before sharing.');
  }
  if (replay.kind === 'journey' && !replay.recorded) {
    throw new Error('This journey report was saved without screen recording.');
  }

  const entryFile = replay.kind === 'journey' ? 'flow-qa-journey.js' : 'flow-qa-replay.js';
  const entryPath = join(packageRoot, 'dist', 'runtime', entryFile);
  if (!existsSync(entryPath)) {
    throw new Error('Compiled Demo Video runtime is missing (' + entryPath + '). Run npm run build first.');
  }

  const temporary = await mkdtemp(join(tmpdir(), 'demo-video-flow-qa-'));
  try {
    await writeFile(join(temporary, 'case.json'), JSON.stringify({ ...replay, language: lang, format, maskSelectors }), { mode: 0o600 });
    const childEnv: NodeJS.ProcessEnv = {
      ...env,
      PATH: join(packageRoot, 'bin') + delimiter + (env.PATH ?? ''),
    };
    if (format === 'mp4') {
      childEnv.DEMO_VIDEO_FFMPEG = resolveFfmpeg(ffmpeg, env, { cwd }, packageRoot);
      childEnv.DEMO_VIDEO_FFPROBE = resolveFfprobe(ffprobe, env, { cwd }, packageRoot);
    }
    const run = await runChild(process.execPath, [entryPath], {
      cwd: temporary,
      timeout: 300_000,
      env: childEnv,
    });
    if (run.status !== 0 && run.status !== 2) {
      const detail = run.signal ? 'terminated by signal ' + run.signal : 'exit code ' + run.status;
      throw new Error('Demo Video could not finish the recording. ' + detail);
    }
    const outputArtifact = format === 'webm' ? 'captioned.webm' : 'captioned.mp4';
    await writePrivateRecording(join(temporary, outputArtifact), output);
    const outcome: ReplayOutcome = run.status === 0 ? 'passed' : 'failed';
    return {
      kind: replay.kind,
      format,
      caseId,
      originalRun: replay.originalRun,
      originalStatus: replay.originalStatus,
      targets,
      dryRun: false,
      outPath: output,
      outcome,
      exitCode: outcome === 'passed' ? 0 : 2,
    };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
