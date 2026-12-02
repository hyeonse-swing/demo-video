import { mkdir, readFile } from 'node:fs/promises';
import type { Page } from 'playwright';
import { expect } from 'playwright/test';
import { assemble, caption, finish, startRecording } from './record';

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
type Replay = { caseId: string; target: string; steps: Step[]; language: Language };

const copy: Record<Language, {
  titles: Record<Step['type'], string>;
  stepLabel: (step: number) => string;
  passed: string;
  failed: string;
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
  },
};
const assertion = { timeout: 3000 };

function find(page: Page, query: Query) {
  switch (query.by) {
    case 'role': return page.getByRole(query.value as Parameters<Page['getByRole']>[0], { name: query.name, exact: true });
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
      if (step.match === 'contains') await result.toContainText(step.expected, assertion);
      else await result.toHaveText(step.expected, assertion);
    }
  }
}

async function replaySteps(page: Page, replay: Replay) {
  const labels = copy[replay.language];
  const steps: Step[] = replay.steps[0].type === 'open' ? replay.steps
    : [{ type: 'open', url: new URL('/', replay.target).href }, ...replay.steps];
  for (const [index, step] of steps.entries()) {
    const title = labels.titles[step.type];
    if (step.type !== 'open') await caption(page, title, replay.caseId, 700);
    try {
      await runStep(page, step);
    } catch {
      await caption(page, labels.failed, replay.caseId + ' · ' + labels.stepLabel(index + 1), 1200);
      return false;
    }
    if (step.type === 'open') await caption(page, title, replay.caseId, 700);
  }
  await caption(page, labels.passed, replay.caseId, 1200);
  return true;
}

async function main() {
  const replay: Replay = JSON.parse(await readFile('case.json', 'utf8'));
  await mkdir('video');
  const context = await startRecording({
    profileDir: 'profile', outDir: 'video', overlayPath: 'overlay.js',
    viewport: { width: 1280, height: 720 }, isolateCaptionText: true, followPopups: false,
    stepLabel: copy[replay.language].stepLabel,
  });
  try {
    const page = context.pages()[0] ?? await context.newPage();
    page.setDefaultTimeout(10_000);
    const passed = await replaySteps(page, replay);
    const sidecar = await finish(context, 'video');
    assemble(sidecar, 'captioned.mp4', process.env.DEMO_VIDEO_FFMPEG);
    if (!passed) process.exitCode = 2;
  } finally {
    await context.close().catch(() => {});
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Unknown recording error.');
  process.exitCode = 1;
});
