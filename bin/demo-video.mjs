#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { checkFfmpeg, checkFfprobe, resolveFfmpeg, resolveFfprobe } from '../skills/demo-video/scripts/ffmpeg.mjs';
import { assertSupportedNode } from '../skills/demo-video/scripts/node-version.mjs';

const require = createRequire(import.meta.url);
const pkg = require('../package.json');
const root = fileURLToPath(new URL('../', import.meta.url));
const help = `Usage: demo-video <command> [options]

Commands:
  replay <run-directory> --case <id> --out <video.mp4> [--lang en|ko] [--dry-run] [--ffmpeg <path>] [--ffprobe <path>]
  doctor [--ffmpeg <path>] [--ffprobe <path>]
  install-skills [--update] [skills-directory]
  install-browser [--full] [--with-deps]

Options:
  -v, --version   Print the installed version
  -h, --help      Show help
`;
const doctorHelp = 'Usage: demo-video doctor [--ffmpeg <path>] [--ffprobe <path>]';
const browserHelp = 'Usage: demo-video install-browser [--full] [--with-deps]';

function runNode(script, args, env = process.env) {
  const result = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit', env });
  if (result.error) throw result.error;
  if (result.status === null) throw new Error('Demo Video command ended with signal ' + result.signal + '.');
  return result.status;
}

async function doctor({ ffmpeg, ffprobe } = {}) {
  const ffmpegBinary = resolveFfmpeg(ffmpeg);
  const ffprobeBinary = resolveFfprobe(ffprobe);
  console.log('Node.js ' + process.versions.node + ' (' + process.platform + ')');
  let failed = false;

  try {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ headless: true, timeout: 15_000 });
    await browser.close();
    console.log('OK  Chromium');
  } catch {
    failed = true;
    // The Playwright launch log can contain machine-local browser paths.
    console.error('ERROR  Chromium. Run demo-video install-browser. On Linux, use --with-deps if system libraries are missing.');
  }

  const ffmpegResult = checkFfmpeg(ffmpegBinary);
  if (ffmpegResult.ok) {
    console.log('OK  FFmpeg with libx264');
  } else {
    failed = true;
    console.error('ERROR  FFmpeg with libx264: ' + ffmpegResult.message);
  }

  const ffprobeResult = checkFfprobe(ffprobeBinary);
  if (ffprobeResult.ok) {
    console.log('OK  FFprobe');
  } else {
    failed = true;
    console.error('ERROR  FFprobe: ' + ffprobeResult.message);
  }

  return failed ? 1 : 0;
}

async function main([command, ...args]) {
  assertSupportedNode();
  if (!command || command === '--help' || command === '-h') return console.log(help.trimEnd());
  if (command === '--version' || command === '-v') {
    if (args.length) throw new Error(help.trimEnd());
    return console.log(pkg.version);
  }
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
    let parsed;
    try {
      parsed = parseArgs({
        args,
        allowPositionals: true,
        options: {
          help: { type: 'boolean', short: 'h' },
          ffmpeg: { type: 'string' },
          ffprobe: { type: 'string' },
        },
      });
    } catch {
      throw new Error(doctorHelp);
    }
    if (parsed.values.help) return console.log(doctorHelp);
    if (parsed.positionals.length) throw new Error(doctorHelp);
    return doctor({ ffmpeg: parsed.values.ffmpeg, ffprobe: parsed.values.ffprobe });
  }
  if (command === 'install-browser') {
    if (args.includes('--help') || args.includes('-h')) return console.log(browserHelp);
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
