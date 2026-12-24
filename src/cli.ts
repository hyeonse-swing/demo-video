import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { assertSupportedNode } from './core/node-version.js';

const require = createRequire(import.meta.url);
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const pkg = require(join(packageRoot, 'package.json')) as { version: string };

const help = `Usage: demo-video <command> [options]

Commands:
  replay <run-directory> --case <id> --out <video.mp4|video.webm> [--lang en|ko] [--format mp4|webm] [--dry-run] [--allow-remote] [--mask-selector CSS] [--ffmpeg <path>] [--ffprobe <path>]
  doctor [--ffmpeg <path>] [--ffprobe <path>]
  install-skills [--update] [skills-directory]
  install-browser [--full] [--with-deps]

Options:
  -v, --version   Print the installed version
  -h, --help      Show help
`;
const replayHelp = 'Usage: demo-video replay <run-directory> --case <id> --out <video.mp4|video.webm> [--lang ko|en] [--format mp4|webm] [--dry-run] [--allow-remote] [--mask-selector CSS] [--ffmpeg <path>] [--ffprobe <path>]';
const doctorHelp = 'Usage: demo-video doctor [--ffmpeg <path>] [--ffprobe <path>]';
const installHelp = 'Usage: demo-video install-skills [--update] [skills-directory]';
const browserHelp = 'Usage: demo-video install-browser [--full] [--with-deps]';
const caseIdPattern = /^[a-z0-9][a-z0-9_-]{0,79}$/i;

export async function runCli(argv: string[]): Promise<number> {
  assertSupportedNode();
  const [command, ...args] = argv;
  if (!command || command === '--help' || command === '-h') {
    console.log(help.trimEnd());
    return 0;
  }
  if (command === '--version' || command === '-v') {
    if (args.length) throw new Error(help.trimEnd());
    console.log(pkg.version);
    return 0;
  }

  if (command === 'replay') {
    let parsed;
    try {
      parsed = parseArgs({
        args,
        allowPositionals: true,
        options: {
          help: { type: 'boolean', short: 'h' },
          case: { type: 'string' },
          out: { type: 'string' },
          lang: { type: 'string', default: 'en' },
          format: { type: 'string', default: 'mp4' },
          'dry-run': { type: 'boolean' },
          'allow-remote': { type: 'boolean' },
          'mask-selector': { type: 'string', multiple: true },
          ffmpeg: { type: 'string' },
          ffprobe: { type: 'string' },
        },
      });
    } catch {
      throw new Error(replayHelp);
    }
    if (parsed.values.help) {
      console.log(replayHelp);
      return 0;
    }
    const format = parsed.values.format;
    if (format !== 'mp4' && format !== 'webm') {
      throw new Error('Choose mp4 or webm with --format.');
    }
    const expectedExt = format === 'webm' ? '.webm' : '.mp4';
    const caseId = parsed.values.case;
    const outPath = parsed.values.out;
    if (parsed.positionals.length !== 1 || !caseId || !caseIdPattern.test(caseId) || extname(outPath ?? '') !== expectedExt) {
      throw new Error(replayHelp);
    }
    const lang = parsed.values.lang;
    if (lang !== 'ko' && lang !== 'en') {
      throw new Error('Choose ko or en with --lang.');
    }
    const { replayFlowQa } = await import('./core/replay.js');
    const result = await replayFlowQa(packageRoot, {
      runDir: parsed.positionals[0],
      caseId,
      outPath: outPath!,
      lang,
      format,
      dryRun: Boolean(parsed.values['dry-run']),
      allowRemote: parsed.values['allow-remote'],
      maskSelectors: parsed.values['mask-selector'],
      ffmpeg: parsed.values.ffmpeg,
      ffprobe: parsed.values.ffprobe,
    });
    console.log('Flow QA ' + result.originalRun + ' · ' + result.caseId + ' · ' + result.targets.join(' → ') + ' · original ' + result.originalStatus);
    if (!result.dryRun && result.outcome) {
      console.log((result.kind === 'journey' ? 'Recorded QA ' : 'Replay ') + result.outcome + ' · ' + result.outPath);
    }
    return result.exitCode;
  }

  if (command === 'install-skills') {
    let parsed;
    try {
      parsed = parseArgs({
        args,
        allowPositionals: true,
        options: {
          update: { type: 'boolean' },
          help: { type: 'boolean', short: 'h' },
        },
      });
    } catch {
      throw new Error(installHelp);
    }
    if (parsed.values.help) {
      console.log(installHelp);
      return 0;
    }
    if (parsed.positionals.length > 1) throw new Error(installHelp);
    const { installSkills } = await import('./core/install-skills.js');
    const result = await installSkills(packageRoot, {
      destination: parsed.positionals[0],
      update: Boolean(parsed.values.update),
    });
    if (result.backupDir) {
      console.log('Previous installation backup: ' + result.backupDir);
    }
    console.log('Installed Demo Video skills in ' + result.destination);
    return 0;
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
    if (parsed.values.help) {
      console.log(doctorHelp);
      return 0;
    }
    if (parsed.positionals.length) throw new Error(doctorHelp);
    const [{ runDoctor }, { formatBinarySource }] = await Promise.all([
      import('./core/doctor.js'),
      import('./core/ffmpeg.js'),
    ]);
    const report = await runDoctor({
      ffmpeg: parsed.values.ffmpeg,
      ffprobe: parsed.values.ffprobe,
    }, packageRoot);
    console.log('Node.js ' + report.nodeVersion + ' (' + report.platform + ')');
    if (report.chromium.ok) {
      console.log('OK  Chromium');
    } else {
      console.error('ERROR  Chromium. ' + report.chromium.message);
    }
    if (report.ffmpeg.ok) {
      console.log('OK  FFmpeg with libx264 (' + formatBinarySource(report.ffmpeg) + ')');
    } else {
      console.error('ERROR  FFmpeg with libx264: ' + report.ffmpeg.message);
    }
    if (report.ffprobe.ok) {
      console.log('OK  FFprobe (' + formatBinarySource(report.ffprobe) + ')');
    } else {
      console.error('ERROR  FFprobe: ' + report.ffprobe.message);
    }
    return report.ok ? 0 : 1;
  }

  if (command === 'install-browser') {
    if (args.includes('--help') || args.includes('-h')) {
      console.log(browserHelp);
      return 0;
    }
    if (args.some(argument => !['--full', '--with-deps'].includes(argument))) {
      throw new Error(browserHelp);
    }
    const { spawnSync } = await import('node:child_process');
    const result = spawnSync(
      process.execPath,
      [
        join(dirname(require.resolve('playwright/package.json')), 'cli.js'),
        'install', 'chromium',
        ...(!args.includes('--full') ? ['--only-shell'] : []),
        ...(args.includes('--with-deps') ? ['--with-deps'] : []),
      ],
      { stdio: 'inherit', env: process.env },
    );
    if (result.error) throw result.error;
    if (result.status === null) throw new Error('Demo Video command ended with signal ' + result.signal + '.');
    return result.status;
  }

  throw new Error(help.trimEnd());
}
