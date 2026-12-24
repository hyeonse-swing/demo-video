import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const tscBin = join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');

function runTsc(config) {
  execFileSync(process.execPath, [tscBin, '-p', join(root, config)], {
    cwd: root,
    stdio: 'inherit',
  });
}

await rm(join(root, 'dist'), { recursive: true, force: true });
runTsc('tsconfig.runtime.json');
runTsc('tsconfig.esm.json');
runTsc('tsconfig.cjs.json');

await mkdir(join(root, 'dist', 'runtime'), { recursive: true });
for (const file of ['ffmpeg.mjs', 'node-version.mjs']) {
  await copyFile(
    join(root, 'skills', 'demo-video', 'scripts', file),
    join(root, 'dist', 'runtime', file),
  );
}

await writeFile(join(root, 'dist', 'runtime', 'recording-privacy'), '1\n');
await writeFile(join(root, 'dist', 'cjs', 'package.json'), '{\n  "type": "commonjs"\n}\n');
