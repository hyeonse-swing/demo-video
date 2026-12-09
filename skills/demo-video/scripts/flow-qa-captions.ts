import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { defaultOverlayPath, overlaySource } from './record.js';
import { resolveFfmpeg } from './ffmpeg.mjs';

export type ReplayCaption = { at: number; title: string; subtitle: string; label: string };
export const replayViewport = { width: 1280, height: 720 };
const framesPerSecond = 30;

export async function renderCards(captions: ReplayCaption[], directory: string) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: replayViewport, reducedMotion: 'reduce' });
    await context.addInitScript({ content: overlaySource(defaultOverlayPath, {}, true) });
    const page = await context.newPage();
    await page.goto('about:blank');
    await page.waitForFunction(() => (window as any).__demo?.mount());
    const files = [];
    for (const [index, caption] of captions.entries()) {
      await page.evaluate(({ title, subtitle, label }) =>
        (window as any).__demo.caption(title, subtitle, label), caption);
      const file = join(directory, `caption-${index}.png`);
      await page.screenshot({ path: file, omitBackground: true });
      files.push(file);
    }
    return files;
  } finally {
    await browser.close();
  }
}

export async function assembleCaptionedReplay(sidecar: string, output: string, captions: ReplayCaption[],
  ffmpeg = resolveFfmpeg()) {
  const [segment] = JSON.parse(await readFile(sidecar, 'utf8')) as { file: string; start: number; end: number }[];
  if (!segment || captions.length < 2) throw new Error('The replay has no playable video.');
  const files = await renderCards(captions, 'video');
  const branches = captions.map((_, index) => `[raw${index}]`).join('');
  const filters = [
    `[0:v]fps=${framesPerSecond},setsar=1,tpad=stop_mode=clone:stop_duration=1,split=${captions.length}${branches}`,
  ];
  const frames = (seconds: number) => Math.round(seconds * framesPerSecond);
  for (const [index, caption] of captions.entries()) {
    const start = frames(index === 0 ? segment.start : caption.at);
    const end = Math.max(start + 1, frames(captions[index + 1]?.at ?? segment.end));
    const minimum = captions[index + 1] ? 0.7 : 1.2;
    const padding = Math.max(0, frames(minimum) - (end - start));
    filters.push(`[raw${index}]trim=start_frame=${start}:end_frame=${end},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop=${padding}[step${index}]`);
    filters.push(`[step${index}][${index + 1}:v]overlay[out${index}]`);
  }
  const outputs = captions.map((_, index) => `[out${index}]`).join('');
  // The PNG and video streams have different input time bases. Re-clock the
  // concatenated frames so FFmpeg presents the padded cards at the intended rate.
  filters.push(`${outputs}concat=n=${captions.length}:v=1:a=0,setpts=N/(${framesPerSecond}*TB),fps=${framesPerSecond}[out]`);
  execFileSync(ffmpeg, [
    '-y', '-filter_complex_threads', '2', '-protocol_whitelist', 'file,pipe', '-i', segment.file,
    ...files.flatMap((file) => ['-protocol_whitelist', 'file,pipe', '-i', file]),
    '-filter_complex', filters.join(';'), '-map', '[out]',
    '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output,
  ], { stdio: 'inherit', timeout: 5 * 60_000 });
}
