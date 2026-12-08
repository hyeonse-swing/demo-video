import { constants } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assemble, caption, finish, highlight, startRecording,
} from '../skills/demo-video/scripts/record';
import { resolveFfmpeg } from '../skills/demo-video/scripts/ffmpeg.mjs';
import { startSampleSite } from './fixture';

async function main() {
  process.umask(0o077);
  const output = resolve(process.argv[2] ?? 'demo-video-sample.mp4');
  if (extname(output) !== '.mp4') throw new Error('Choose an .mp4 output path.');
  await mkdir(dirname(output), { recursive: true });
  const work = await mkdtemp(join(tmpdir(), 'demo-video-sample-'));
  const overlayPath = fileURLToPath(new URL('../skills/demo-video/scripts/overlay.js', import.meta.url));
  try {
    const site = await startSampleSite({ strict: true });
    try {
      const context = await startRecording({
        profileDir: join(work, 'browser'), outDir: work, overlayPath, viewport: { width: 390, height: 844 },
      });
      try {
        const page = context.pages()[0] ?? await context.newPage();
        await page.goto(site.url);
        await caption(page, 'Find the sample order', undefined, 750);
        const open = page.getByRole('button', { name: 'Open details' });
        await open.scrollIntoViewIfNeeded();
        await highlight(page, '#open-detail');
        await caption(page, 'Open the order details', 'CSP is enabled on the sample site', 950);
        const [popup] = await Promise.all([page.waitForEvent('popup'), open.click()]);
        await popup.getByRole('heading', { name: 'Order details' }).waitFor();
        await highlight(popup, 'h1');
        await caption(popup, 'Ready to ship', 'The details opened in a new tab', 1050);
        await popup.close();
        await caption(page, 'Back to the order list', undefined, 750);
        const movie = join(work, 'sample.mp4');
        assemble(await finish(context, work), movie, resolveFfmpeg());
        await copyFile(movie, output, constants.COPYFILE_EXCL);
        console.log(output);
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

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
