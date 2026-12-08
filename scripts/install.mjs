import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { assertSupportedNode } from '../skills/demo-video/scripts/node-version.mjs';

const names = ['demo-video', 'demo-video-profile'];
const source = fileURLToPath(new URL('../skills', import.meta.url));
const usage = 'Usage: ' + (process.env.DEMO_VIDEO_INSTALL_COMMAND || 'node scripts/install.mjs')
  + ' [--update] [skills-directory]';

async function info(path) {
  try { return await lstat(path); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  }
}

async function sameTree(from, to) {
  const [sourceEntry, destinationEntry] = await Promise.all([lstat(from), info(to)]);
  if (sourceEntry.isFile() && destinationEntry?.isFile()) {
    const [original, installed] = await Promise.all([readFile(from), readFile(to)]);
    return original.equals(installed);
  }
  if (!sourceEntry.isDirectory() || !destinationEntry?.isDirectory()) return false;
  const [original, installed] = await Promise.all([readdir(from), readdir(to)]);
  if (original.length !== installed.length) return false;
  return (await Promise.all(original.map(name => sameTree(join(from, name), join(to, name))))).every(Boolean);
}

async function install(destination, update) {
  await mkdir(destination, { recursive: true });
  destination = await realpath(destination);
  const changes = [];
  for (const name of names) {
    const target = join(destination, name);
    if (await sameTree(join(source, name), target)) continue;
    const existing = await info(target);
    if (existing && !update) {
      throw new Error('A different installation exists at ' + target + '. Use --update to back it up and replace it.');
    }
    changes.push({ name, target, existing, installed: false });
  }
  if (!changes.length) return destination;

  const staging = await mkdtemp(join(destination, '.demo-video-install.'));
  let backup;
  try {
    for (const change of changes) {
      await cp(join(source, change.name), join(staging, change.name), { recursive: true });
    }
    if (changes.some(change => change.existing)) {
      backup = await mkdtemp(join(dirname(destination), '.demo-video-backup.'));
      console.log('Previous installation backup: ' + backup);
    }
    for (const change of changes) {
      if (change.existing) {
        await rename(change.target, join(backup, change.name));
        change.saved = true;
      }
      await rename(join(staging, change.name), change.target);
      change.installed = true;
    }
  } catch (error) {
    for (const change of changes.reverse()) {
      try {
        if (change.installed) await rename(change.target, join(staging, change.name));
        if (change.saved) await rename(join(backup, change.name), change.target);
      } catch {
        // Keep restoring remaining skills and preserve the original install error.
      }
    }
    throw error;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return destination;
}

try {
  assertSupportedNode();
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { update: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
  });
  if (values.help) console.log(usage);
  else {
    if (positionals.length > 1) throw new Error(usage);
    const destination = resolve(positionals[0] ?? join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'skills'));
    console.log('Installed Demo Video skills in ' + await install(destination, values.update));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
