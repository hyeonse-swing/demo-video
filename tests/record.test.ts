import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { BrowserContext, Page } from 'playwright';
import { startSampleSite } from '../examples/fixture';
import { caption, finish, highlight, startRecording } from '../skills/demo-video/scripts/record';

const overlayPath = fileURLToPath(new URL('../skills/demo-video/scripts/overlay.js', import.meta.url));

async function withRecording(strict: boolean, verify: (page: Page, context: BrowserContext, work: string) => Promise<void>, maskSelectors: string[] = []) {
  const work = await mkdtemp(join(tmpdir(), 'demo-video-test-'));
  try {
    const site = await startSampleSite({ strict });
    try {
      const context = await startRecording({
        profileDir: join(work, 'browser'), outDir: work, overlayPath, viewport: { width: 390, height: 844 }, maskSelectors,
      });
      try {
        const page = context.pages()[0] ?? await context.newPage();
        page.setDefaultTimeout(15_000);
        await page.goto(site.url);
        await verify(page, context, work);
      } finally {
        await context.close();
      }
    } finally {
      await site.close();
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

test('the first document in a site-opened popup can display captions and enter the timeline', async () => {
  await withRecording(false, async (page, context, work) => {
    await caption(page, 'Order list', undefined, 150);
    const [popup] = await Promise.all([
      page.waitForEvent('popup'), page.getByRole('button', { name: 'Open details' }).click(),
    ]);
    popup.setDefaultTimeout(15_000);
    await popup.getByRole('heading', { name: 'Order details' }).waitFor();
    await caption(popup, 'Order details', undefined, 150);
    assert.equal(await popup.locator('#__demo-root').count(), 1);
    await popup.close();
    await caption(page, 'Back to list', undefined, 150);
    const timeline = JSON.parse(await readFile(await finish(context, work), 'utf8'));
    assert.equal(timeline.length, 3);
    assert.equal(timeline[0].file, timeline[2].file);
    assert.notEqual(timeline[1].file, timeline[0].file);
  });
});

test('strict CSP keeps the recorder fixed while the page blocks inline styles', async () => {
  await withRecording(true, async (page) => {
    const button = page.getByRole('button', { name: 'Open details' });
    await button.scrollIntoViewIfNeeded();
    await highlight(page, '#open-detail');
    await caption(page, 'Open details', undefined, 150);
    const state = await page.evaluate(() => {
      const blocked = document.createElement('style');
      blocked.textContent = 'html { --inline-test: allowed }';
      document.head.append(blocked);
      const root = document.querySelector('#__demo-root')!;
      const ring = document.querySelector('#__demo-ring')!;
      const ringBounds = ring.getBoundingClientRect();
      const buttonBounds = document.querySelector('#open-detail')!.getBoundingClientRect();
      return {
        scrollY,
        rootPosition: getComputedStyle(root).position,
        pointerEvents: getComputedStyle(root).pointerEvents,
        ringPosition: getComputedStyle(ring).position,
        ringTop: ringBounds.top,
        buttonTop: buttonBounds.top,
        inline: getComputedStyle(document.documentElement).getPropertyValue('--inline-test'),
      };
    });
    assert.ok(state.scrollY > 0);
    assert.equal(state.rootPosition, 'fixed');
    assert.equal(state.pointerEvents, 'none');
    assert.equal(state.ringPosition, 'absolute');
    assert.equal(state.ringTop, state.buttonTop - 6);
    assert.equal(state.inline, '');
  });
});


test('recording masks inputs and marked page content before use under strict CSP', async () => {
  await withRecording(true, async page => {
    await page.evaluate(() => {
      const input = document.createElement('input');
      input.setAttribute('aria-label', 'Private test data');
      const label = document.createElement('p');
      label.dataset.qaPrivate = '';
      label.textContent = 'Private fixture label';
      const address = document.createElement('p');
      address.className = 'customer-address';
      address.textContent = 'Synthetic address';
      const visible = document.createElement('p');
      visible.id = 'visible';
      visible.textContent = 'Product title';
      document.body.append(input, label, address, visible);
    });
    const input = page.getByLabel('Private test data');
    await input.fill('synthetic-person@example.test');
    assert.equal(await input.inputValue(), 'synthetic-person@example.test');
    for (const selector of ['input[aria-label="Private test data"]', '[data-qa-private]', '.customer-address']) {
      assert.equal(await page.locator(selector).evaluate(node => getComputedStyle(node).opacity), '0');
    }
    assert.equal(await page.locator('#visible').evaluate(node => getComputedStyle(node).opacity), '1');
  }, ['.customer-address']);
});
