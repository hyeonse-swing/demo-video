import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sleep } from './human.js';
import { resolveFfmpeg } from './ffmpeg.mjs';
import { assertSupportedNode } from './node-version.mjs';

const DEFAULT_VIEWPORT = { width: 1440, height: 900 };
const localOverlayPath = fileURLToPath(new URL('./overlay.js', import.meta.url));
export const defaultOverlayPath = existsSync(localOverlayPath)
  ? localOverlayPath
  : fileURLToPath(new URL('../../skills/demo-video/scripts/overlay.js', import.meta.url));

type Cut = { start: number; end: number };
type Segment = { page: Page; t0: number; cuts: Cut[]; open: number | null; file?: string };
type Span = { seg: Segment; start: number; end: number | null };

type Recording = {
  browser?: Browser;
  segments: Segment[];
  byPage: WeakMap<Page, Segment>;
  timeline: Span[];
  stack: Segment[];
  finishing: boolean;
  step: number;
  stepLabel?: (step: number) => string;
};

const recordings = new WeakMap<BrowserContext, Recording>();
const elapsed = (seg: Segment) => (Date.now() - seg.t0) / 1000;

function getRecording(context: BrowserContext) {
  const recording = recordings.get(context);
  if (!recording) throw new Error('Start recording this browser context first.');
  return recording;
}

function drop(recording: Recording, seg: Segment) {
  const index = recording.stack.indexOf(seg);
  if (index >= 0) recording.stack.splice(index, 1);
}

function endActive(recording: Recording) {
  const cur = recording.timeline.at(-1);
  if (cur && cur.end === null) cur.end = elapsed(cur.seg);
}

export function activate(page: Page) {
  const recording = getRecording(page.context());
  const seg = recording.byPage.get(page);
  if (!seg) throw new Error('Page is outside the recording.');
  const cur = recording.timeline.at(-1);
  if (cur?.seg === seg && cur.end === null) return;
  endActive(recording);
  recording.timeline.push({ seg, start: elapsed(seg), end: null });
  drop(recording, seg);
  recording.stack.push(seg);
}

type StorageState = Awaited<ReturnType<BrowserContext['storageState']>>;
type RecordingOptions = {
  outDir: string;
  overlayPath: string;
  brand?: Record<string, string>;
  viewport?: { width: number; height: number };
  isolateCaptionText?: boolean;
  followPopups?: boolean;
  stepLabel?: (step: number) => string;
} & (
  | { profileDir: string; storageState?: never }
  | { profileDir?: never; storageState: StorageState }
);

function loadCaptionStyles(overlayPath: string) {
  const directory = join(dirname(overlayPath), 'hds');
  return ['tokens.css', 'components.css']
    .map((file) => readFileSync(join(directory, file), 'utf8'))
    .join('\n')
    // HDS document-level tokens belong to the caption's shadow host.
    .replace(/:root((?:\[[^\]]+\]|:not\([^)]*\))*)/g,
      (_, qualifier: string) => qualifier ? `:host(${qualifier})` : ':host');
}

export function overlaySource(overlayPath: string, brand = {}, isolateCaptionText = false) {
  const overlay = readFileSync(overlayPath, 'utf8');
  const styles = loadCaptionStyles(overlayPath);
  return `window.__demoBrand = ${JSON.stringify(brand)};\nwindow.__demoIsolateCaptionText = ${isolateCaptionText};\nwindow.__demoCaptionStyles = ${JSON.stringify(styles)};\n${overlay}`;
}

export function recordingOffset(page: Page) {
  const segment = getRecording(page.context()).byPage.get(page);
  if (!segment) throw new Error('Page is outside the recording.');
  return elapsed(segment);
}

export async function startRecording(opts: RecordingOptions) {
  assertSupportedNode();
  const viewport = opts.viewport ?? DEFAULT_VIEWPORT;
  if (![viewport.width, viewport.height].every(n => Number.isInteger(n) && n >= 2)) {
    throw new Error('Recording viewport width and height must be integers of at least 2 pixels.');
  }

  const overlay = overlaySource(opts.overlayPath, opts.brand, opts.isolateCaptionText);
  const videoOptions = { viewport, recordVideo: { dir: opts.outDir, size: viewport } };
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  try {
    if (opts.storageState) {
      browser = await chromium.launch({ headless: true });
      const ownedBrowser = browser;
      context = await browser.newContext({ ...videoOptions, storageState: opts.storageState });
      context.once('close', () => { void ownedBrowser.close().catch(() => {}); });
    } else {
      context = await chromium.launchPersistentContext(opts.profileDir, { ...videoOptions, headless: true });
    }
    // This runs in every new document, including tabs and popups.
    await context.addInitScript({ content: overlay });
  } catch (error) {
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
    throw error;
  }

  const recording: Recording = {
    browser,
    segments: [],
    byPage: new WeakMap(),
    timeline: [],
    stack: [],
    finishing: false,
    step: 0,
    stepLabel: opts.stepLabel,
  };
  recordings.set(context, recording);
  const track = (page: Page) => {
    const seg: Segment = { page, t0: Date.now(), cuts: [], open: null };
    recording.segments.push(seg);
    recording.byPage.set(page, seg);
    if (opts.followPopups === false && recording.timeline.length) return;
    activate(page);
    page.on('close', () => {
      if (recording.finishing) return;
      drop(recording, seg);
      if (recording.timeline.at(-1)?.seg !== seg) return;
      endActive(recording);
      const back = recording.stack.at(-1);
      if (back) activate(back.page);
    });
  };
  context.pages().forEach(track);
  context.on('page', track);
  return context;
}

async function ensureOverlay(page: Page) {
  await page.waitForFunction(() => (window as any).__demo?.mount(), undefined, { timeout: 5000 });
}

// The caption stays visible through the action, until another caption replaces it.
export const caption = async (page: Page, title: string, subtitle?: string, dwellMs = 2500) => {
  const recording = getRecording(page.context());
  await ensureOverlay(page);
  const step = ++recording.step;
  const label = recording.stepLabel?.(step) ?? `Step ${step}`;
  await page.evaluate(([t, s, e]) => (window as any).__demo.caption(t, s, e), [title, subtitle, label]);
  await sleep(dwellMs);
};

export const clearCaption = (page: Page) => page.evaluate(() => (window as any).__demo?.caption(null));

export const highlight = async (page: Page, selector: string | null) => {
  await ensureOverlay(page);
  await page.evaluate((s) => (window as any).__demo.highlight(s), selector);
};

export const zoom = async (page: Page, selector: string | null, scale?: number) => {
  await ensureOverlay(page);
  await page.evaluate(([s, k]) => (window as any).__demo.zoom(s, k), [selector, scale] as const);
  await sleep(900);
};

export function cutStart(page: Page) {
  const seg = getRecording(page.context()).byPage.get(page)!;
  seg.open = (Date.now() - seg.t0) / 1000;
}

export function cutEnd(page: Page) {
  const seg = getRecording(page.context()).byPage.get(page)!;
  if (seg.open === null) return;
  seg.cuts.push({ start: seg.open, end: (Date.now() - seg.t0) / 1000 });
  seg.open = null;
}

export async function finish(context: BrowserContext, outDir: string) {
  const recording = getRecording(context);
  recording.finishing = true;
  endActive(recording);
  try {
    for (const seg of recording.segments) seg.file = await seg.page.video()?.path();
  } finally {
    await context.close();
    await recording.browser?.close().catch(() => {});
  }
  const sidecar = recording.timeline
    .filter((s) => s.seg.file && s.end! > s.start)
    .map((s) => ({ file: s.seg.file!, start: s.start, end: s.end!, cuts: s.seg.cuts }));
  const path = join(outDir, 'cuts.json');
  writeFileSync(path, JSON.stringify(sidecar, null, 2));
  return path;
}

export function assemble(sidecarPath: string, output: string, ffmpeg = resolveFfmpeg()) {
  const sidecar: { file: string; start: number; end: number; cuts: Cut[] }[] = JSON.parse(readFileSync(sidecarPath, 'utf8'));
  const args: string[] = ['-y'];
  const filters: string[] = [];
  const labels: string[] = [];
  let n = 0;
  sidecar.forEach((seg, i) => {
    args.push('-protocol_whitelist', 'file,pipe', '-i', seg.file);
    let from = seg.start;
    const keep: [number, number][] = [];
    for (const c of [...seg.cuts].sort((a, b) => a.start - b.start)) {
      if (c.end <= from || c.start >= seg.end) continue;
      if (c.start > from) keep.push([from, c.start]);
      from = c.end;
    }
    if (from < seg.end) keep.push([from, seg.end]);
    for (const [a, b] of keep) {
      filters.push(`[${i}:v]trim=start=${a}:end=${b},setpts=PTS-STARTPTS,scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=30,setsar=1[v${n}]`);
      labels.push(`[v${n}]`);
      n++;
    }
  });
  if (!n) throw new Error('The recording has no playable spans after applying cuts.');
  filters.push(`${labels.join('')}concat=n=${n}:v=1:a=0[out]`);
  args.push('-filter_complex', filters.join(';'), '-map', '[out]',
    '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output);
  execFileSync(ffmpeg, args, { stdio: 'inherit', timeout: 5 * 60_000 });
}
