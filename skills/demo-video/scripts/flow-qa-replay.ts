import { copyFile, mkdir, readFile } from 'node:fs/promises';
import type { Page } from 'playwright';
import { expect } from 'playwright/test';
import { defaultOverlayPath, finish, recordingOffset, startRecording } from './record.js';
import { assembleCaptionedReplay, replayViewport, type ReplayCaption } from './flow-qa-captions.js';
import { resolveFfmpeg } from './ffmpeg.mjs';

type Query = {
  by: 'role' | 'text' | 'label' | 'testId';
  value: string;
  name?: string;
};
type Step =
  | { type: 'open' | 'assertUrl'; url: string }
  | { type: 'click'; locator: Query }
  | { type: 'fill'; locator: Query; value: string }
  | { type: 'assertVisible'; locator: Query; visible: boolean }
  | { type: 'assertText'; locator: Query; expected: string; match: 'equals' | 'contains' };
type Language = 'ko' | 'en';
type Format = 'mp4' | 'webm';
type SavedStatus = 'passed' | 'failed' | 'flaky';
type Replay = {
  caseId: string;
  target: string;
  steps: Step[];
  language: Language;
  format?: Format;
  maskSelectors?: string[];
  originalStatus: SavedStatus;
};

const copy: Record<Language, {
  titles: Record<Step['type'], string>;
  stepLabel: (step: number) => string;
  passed: string;
  failed: string;
  original: Record<SavedStatus, string>;
}> = {
  ko: {
    titles: {
      open: '페이지 열기',
      click: '항목 선택',
      fill: '값 입력',
      assertVisible: '요소 표시 상태 확인',
      assertText: '화면 문구 확인',
      assertUrl: '페이지 주소 확인',
    },
    stepLabel: (step) => step + '단계',
    passed: '재실행 통과',
    failed: '재실행 실패',
    original: { passed: '원본 통과', failed: '원본 실패', flaky: '원본 재시도 후 통과' },
  },
  en: {
    titles: {
      open: 'Open page',
      click: 'Select item',
      fill: 'Enter value',
      assertVisible: 'Check visibility',
      assertText: 'Check screen text',
      assertUrl: 'Check page URL',
    },
    stepLabel: (step) => 'Step ' + step,
    passed: 'Replay passed',
    failed: 'Replay failed',
    original: { passed: 'Original passed', failed: 'Original failed', flaky: 'Original passed on retry' },
  },
};
const assertion = { timeout: 3000 };

function find(page: Page, query: Query) {
  switch (query.by) {
    case 'role': {
      const role = query.value as Parameters<Page['getByRole']>[0];
      if (query.name === undefined) return page.getByRole(role);
      // The Flow QA semantic tree omits private-use icon glyphs from accessible names.
      const separator = '[\\s\\p{Co}]';
      const literal = query.name.trim().split(/\s+/u)
        .map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join(separator + '+');
      return page.getByRole(role, { name: new RegExp('^' + separator + '*' + literal + separator + '*$', 'u') });
    }
    case 'text': return page.getByText(query.value, { exact: true });
    case 'label': return page.getByLabel(query.value, { exact: true });
    case 'testId': return page.getByTestId(query.value);
  }
}

async function runStep(page: Page, step: Step) {
  switch (step.type) {
    case 'open': await page.goto(step.url); return;
    case 'assertUrl': await expect(page).toHaveURL(step.url, assertion); return;
    case 'click': await find(page, step.locator).click(); return;
    case 'fill': await find(page, step.locator).fill(step.value); return;
    case 'assertVisible': {
      const result = expect(find(page, step.locator));
      await (step.visible ? result : result.not).toBeVisible(assertion);
      return;
    }
    case 'assertText': {
      const result = expect(find(page, step.locator));
      // Flow QA reads rendered text, so hidden descendants cannot satisfy an assertion.
      const options = { ...assertion, useInnerText: true };
      if (step.match === 'contains') await result.toContainText(step.expected, options);
      else await result.toHaveText(step.expected, options);
    }
  }
}

async function showLiveCaption(page: Page, title: string, subtitle: string, label: string) {
  try {
    await page.waitForFunction(() => (window as any).__demo?.mount(), undefined, { timeout: 3000 });
    await page.evaluate(
      ([t, s, e]) => (window as any).__demo?.caption(t, s, e),
      [title, subtitle, label] as const,
    );
  } catch {
    // Ignore overlay errors on navigation or closed/error documents.
  }
}

async function highlightLiveTarget(page: Page, step: Step) {
  if (step.type !== 'click' && step.type !== 'fill') return;
  try {
    const box = await find(page, step.locator).first().boundingBox({ timeout: 1000 });
    if (!box) return;
    await page.waitForFunction(() => (window as any).__demo?.mount(), undefined, { timeout: 1000 });
    await page.evaluate((rect) => (window as any).__demo?.highlight(rect), box);
  } catch {
    // Let runStep handle locator waiting and failures.
  }
}

async function clearLiveHighlight(page: Page) {
  try {
    await page.evaluate(() => (window as any).__demo?.highlight(null));
  } catch {
    // Ignore if page navigated or closed.
  }
}

async function replaySteps(page: Page, replay: Replay, liveOverlay: boolean) {
  const labels = copy[replay.language];
  const steps: Step[] = replay.steps[0].type === 'open' ? replay.steps
    : [{ type: 'open', url: new URL('/', replay.target).href }, ...replay.steps];
  const captions: ReplayCaption[] = [];
  let failedStep: number | undefined;
  for (const [index, step] of steps.entries()) {
    const label = labels.stepLabel(index + 1);
    const title = labels.titles[step.type];
    captions.push({ at: recordingOffset(page), title, subtitle: replay.caseId, label });
    try {
      if (liveOverlay) {
        if (step.type === 'open') {
          await runStep(page, step);
          await showLiveCaption(page, title, replay.caseId, label);
          await page.waitForTimeout(450);
        } else if (step.type === 'click' || step.type === 'fill') {
          await showLiveCaption(page, title, replay.caseId, label);
          await highlightLiveTarget(page, step);
          await page.waitForTimeout(350);
          await runStep(page, step);
          await clearLiveHighlight(page);
        } else {
          await showLiveCaption(page, title, replay.caseId, label);
          await runStep(page, step);
          await page.waitForTimeout(450);
        }
      } else {
        await runStep(page, step);
      }
    } catch {
      if (liveOverlay) await clearLiveHighlight(page);
      failedStep = index + 1;
      break;
    }
  }
  const passed = failedStep === undefined;
  const detail = failedStep === undefined ? replay.caseId : replay.caseId + ' · ' + labels.stepLabel(failedStep);
  const verdictTitle = passed ? labels.passed : labels.failed;
  const verdictLabel = labels.original[replay.originalStatus];
  captions.push({
    at: recordingOffset(page), title: verdictTitle,
    subtitle: detail, label: verdictLabel,
  });
  if (liveOverlay) {
    await showLiveCaption(page, verdictTitle, detail, verdictLabel);
    await page.waitForTimeout(1000);
  } else {
    // Capture the final painted frame after the verdict has been determined.
    await page.waitForTimeout(150);
  }
  return { passed, captions };
}

async function limitPrimaryNavigation(page: Page, origin: string): Promise<() => void> {
  // Chromium pauses each hop, including redirects that Playwright context routing skips.
  const session = await page.context().newCDPSession(page);
  const { frameTree } = await session.send('Page.getFrameTree');
  let refused = false;
  session.on('Fetch.requestPaused', ({ request, requestId, frameId }) => {
    if (frameId === frameTree.frame.id && new URL(request.url).origin !== origin) {
      refused = true;
      void session.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    } else {
      void session.send('Fetch.continueRequest', { requestId }).catch(() => {});
    }
  });
  await session.send('Fetch.enable', { patterns: [{ resourceType: 'Document', requestStage: 'Request' }] });
  return () => {
    if (refused) throw new Error('Replay navigation left the configured test origin.');
  };
}

async function main() {
  const replay: Replay = JSON.parse(await readFile('case.json', 'utf8'));
  const format: Format = replay.format === 'webm' ? 'webm' : 'mp4';
  const liveOverlay = format === 'webm';
  await mkdir('video', { mode: 0o700 });
  const context = await startRecording({
    profileDir: 'profile', outDir: 'video', overlayPath: defaultOverlayPath,
    viewport: replayViewport, isolateCaptionText: true, followPopups: false,
    maskSelectors: replay.maskSelectors, blockServiceWorkers: true,
  });
  try {
    const page = context.pages()[0] ?? await context.newPage();
    page.setDefaultTimeout(15_000);
    const verifyOrigin = await limitPrimaryNavigation(page, new URL(replay.target).origin);
    const { passed, captions } = await replaySteps(page, replay, liveOverlay);
    const sidecar = await finish(context, 'video');
    verifyOrigin();
    if (format === 'webm') {
      const [segment] = JSON.parse(await readFile(sidecar, 'utf8')) as { file?: string }[];
      if (!segment?.file) throw new Error('The replay has no playable video.');
      await copyFile(segment.file, 'captioned.webm');
    } else {
      await assembleCaptionedReplay(sidecar, 'captioned.mp4', captions, resolveFfmpeg());
    }
    if (!passed) process.exitCode = 2;
  } finally {
    await context.close().catch(() => {});
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Unknown recording error.');
  process.exitCode = 1;
});
