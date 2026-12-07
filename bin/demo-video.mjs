#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSupportedNode } from '../skills/demo-video/scripts/node-version.mjs';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const help = `Usage: demo-video <command>

  replay <run-directory> --case <id> --out <video.mp4> [--lang en|ko] [--dry-run]
  doctor
  install-skills [--update] [skills-directory]
  install-browser [--full] [--with-deps]
`;
const browserHelp = 'Usage: demo-video install-browser [--full] [--with-deps]';

function runNode(script, args, env = process.env) {
  const result = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit', env });
  if (result.error) throw result.error;
  if (result.status === null) throw new Error('Demo Video command ended with signal ' + result.signal + '.');
  return result.status;
}

async function doctor() {
  const checks = [
    ['Chromium', async () => {
      const { chromium } = await import('playwright');
      const browser = await chromium.launch({ headless: true, timeout: 15_000 });
      await browser.close();
    }, 'Run demo-video install-browser. On Linux, use --with-deps if system libraries are missing.'],
    ['FFmpeg with libx264', () => {
      const encoders = execFileSync(process.env.DEMO_VIDEO_FFMPEG || 'ffmpeg', ['-hide_banner', '-encoders'],
        { encoding: 'utf8', timeout: 5_000 });
      if (!/\blibx264\b/.test(encoders)) throw new Error('Missing libx264.');
    }, 'Install FFmpeg with libx264 or set DEMO_VIDEO_FFMPEG.'],
    ['FFprobe', () => {
      execFileSync(process.env.DEMO_VIDEO_FFPROBE || 'ffprobe', ['-version'], { timeout: 5_000 });
    }, 'Install FFprobe or set DEMO_VIDEO_FFPROBE.'],
  ];
  console.log('Node.js ' + process.versions.node + ' (' + process.platform + ')');
  let failed = false;
  for (const [name, check, remedy] of checks) {
    try {
      await check();
      console.log('OK  ' + name);
    } catch {
      failed = true;
      // The Playwright launch log can contain machine-local browser paths.
      console.error('ERROR  ' + name + '. ' + remedy);
    }
  }
  return failed ? 1 : 0;
}

async function main([command, ...args]) {
  assertSupportedNode();
  if (!command || command === '--help' || command === '-h') return console.log(help.trimEnd());
  const fromPackage = path => fileURLToPath(new URL(path, import.meta.url));
  if (command === 'replay') {
    return runNode(fromPackage('../skills/demo-video/scripts/flow-qa.mjs'), args, {
      ...process.env, DEMO_VIDEO_RUNTIME: root, DEMO_VIDEO_REPLAY_COMMAND: 'demo-video replay',
    });
  }
  if (command === 'install-skills') {
    return runNode(fromPackage('../scripts/install.mjs'), args, {
      ...process.env, DEMO_VIDEO_INSTALL_COMMAND: 'demo-video install-skills',
    });
  }
  if (command === 'doctor') {
    if (args.includes('--help')) return console.log('Usage: demo-video doctor');
    if (args.length) throw new Error('Usage: demo-video doctor');
    return doctor();
  }
  if (command === 'install-browser') {
    if (args.includes('--help')) return console.log(browserHelp);
    if (args.some(argument => !['--full', '--with-deps'].includes(argument))) throw new Error(browserHelp);
    return runNode(join(dirname(require.resolve('playwright/package.json')), 'cli.js'), [
      'install', 'chromium',
      ...(!args.includes('--full') ? ['--only-shell'] : []),
      ...(args.includes('--with-deps') ? ['--with-deps'] : []),
    ]);
  }
  throw new Error(help.trimEnd());
}

try {
  process.exitCode = (await main(process.argv.slice(2))) ?? 0;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
