import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { EnvMap } from './ffmpeg.js';
import { assertSupportedNode } from './node-version.js';

export const SKILL_NAMES = ['demo-video', 'demo-video-profile'] as const;

export interface InstallSkillsOptions {
  destination?: string;
  update?: boolean;
  env?: EnvMap;
}

export interface InstallSkillsResult {
  destination: string;
  skills: string[];
  changed: boolean;
  backupDir?: string;
}

async function info(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as { code?: string } | null)?.code !== 'ENOENT') throw error;
    return undefined;
  }
}

async function sameTree(from: string, to: string): Promise<boolean> {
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

export async function installSkills(
  packageRoot: string,
  options: InstallSkillsOptions = {},
): Promise<InstallSkillsResult> {
  assertSupportedNode();
  const env = options.env ?? process.env;
  const source = join(packageRoot, 'skills');
  const rawDestination = options.destination
    ?? join(env.CODEX_HOME || join(homedir(), '.codex'), 'skills');
  let destination = resolve(rawDestination);
  await mkdir(destination, { recursive: true });
  destination = await realpath(destination);

  interface Change {
    name: string;
    target: string;
    existing: Awaited<ReturnType<typeof info>>;
    saved: boolean;
    installed: boolean;
  }

  const changes: Change[] = [];
  for (const name of SKILL_NAMES) {
    const target = join(destination, name);
    if (await sameTree(join(source, name), target)) continue;
    const existing = await info(target);
    if (existing && !options.update) {
      throw new Error('A different installation exists at ' + target + '. Use --update to back it up and replace it.');
    }
    changes.push({ name, target, existing, saved: false, installed: false });
  }
  if (!changes.length) {
    return { destination, skills: [...SKILL_NAMES], changed: false };
  }

  const staging = await mkdtemp(join(destination, '.demo-video-install.'));
  let backupDir: string | undefined;
  try {
    for (const change of changes) {
      await cp(join(source, change.name), join(staging, change.name), { recursive: true });
    }
    if (changes.some(change => change.existing)) {
      backupDir = await mkdtemp(join(dirname(destination), '.demo-video-backup.'));
    }
    for (const change of changes) {
      if (change.existing && backupDir) {
        await rename(change.target, join(backupDir, change.name));
        change.saved = true;
      }
      await rename(join(staging, change.name), change.target);
      change.installed = true;
    }
  } catch (error) {
    for (const change of changes.reverse()) {
      if (change.installed) await rename(change.target, join(staging, change.name));
      if (change.saved && backupDir) await rename(join(backupDir, change.name), change.target);
    }
    throw error;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return {
    destination,
    skills: [...SKILL_NAMES],
    changed: true,
    ...(backupDir ? { backupDir } : {}),
  };
}
