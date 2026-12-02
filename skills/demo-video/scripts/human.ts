import type { Locator, Page } from 'playwright';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const last = new WeakMap<Page, { x: number; y: number }>();

export async function moveTo(page: Page, x: number, y: number) {
  const from = last.get(page) ?? { x: 40, y: 40 };
  const dist = Math.hypot(x - from.x, y - from.y);
  const steps = Math.max(12, Math.min(60, Math.round(dist / 12)));
  const bend = rand(-0.2, 0.2) * dist;
  const unit = dist || 1;
  const cx = (from.x + x) / 2 + (-(y - from.y) / unit) * bend;
  const cy = (from.y + y) / 2 + ((x - from.x) / unit) * bend;
  for (let i = 1; i <= steps; i++) {
    const t = ease(i / steps);
    const px = (1 - t) ** 2 * from.x + 2 * (1 - t) * t * cx + t ** 2 * x;
    const py = (1 - t) ** 2 * from.y + 2 * (1 - t) * t * cy + t ** 2 * y;
    await page.mouse.move(px, py);
    // Some apps swallow mouse events, so drive the overlay cursor directly too.
    await page.evaluate(([a, b]) => (window as any).__demo?.place(a, b), [px, py]).catch(() => {});
    await sleep(rand(8, 16));
  }
  last.set(page, { x, y });
}

export async function scrollIntoView(page: Page, target: Locator, maxIterations = 40) {
  const viewport = page.viewportSize() ?? { width: 1440, height: 900 };
  // Wheel events scroll whatever is under the cursor, so park it over the target's own scroll pane.
  const pane = await target.evaluate((el) => {
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) {
        const r = p.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }
    }
    return null;
  }).catch(() => null);
  const center = pane ?? { x: viewport.width / 2, y: viewport.height / 2 };
  if (pane) await moveTo(page, pane.x, pane.y);
  let prev: string | null = null;
  for (let i = 0; i < maxIterations; i++) {
    const box = await target.boundingBox();
    if (!box) break;
    const key = `${box.x},${box.y},${box.width},${box.height}`;
    if (key === prev) break;
    prev = key;
    const delta = box.y + box.height / 2 - center.y;
    if (Math.abs(delta) < 40) {
      await sleep(80);
      continue;
    }
    await page.mouse.wheel(0, Math.sign(delta) * Math.min(Math.abs(delta), 120));
    await sleep(60);
  }
}

export async function click(page: Page, target: Locator) {
  await scrollIntoView(page, target);
  const box = await target.boundingBox();
  if (!box) throw new Error('click target has no bounding box');
  const fx = rand(0.35, 0.65);
  const fy = rand(0.35, 0.65);
  const reaches = await target.evaluate((el, [a, b]) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width * a, r.top + r.height * b);
    return !!hit && (hit === el || el.contains(hit));
  }, [fx, fy]);
  if (!reaches) throw new Error('click point is covered or clipped; target not reachable');
  // Every click and type rings its target; the ring stays until the next one or highlight(page, null).
  await target.evaluate((el) => (window as any).__demo?.highlight(el)).catch(() => {});
  await moveTo(page, box.x + box.width * fx, box.y + box.height * fy);
  await sleep(rand(120, 260));
  await page.mouse.down();
  await sleep(rand(50, 110));
  await page.mouse.up();
  await sleep(rand(150, 300));
}

export async function type(page: Page, target: Locator, text: string) {
  await click(page, target);
  for (const ch of text) {
    await page.keyboard.type(ch);
    await sleep(rand(35, 85));
  }
}
