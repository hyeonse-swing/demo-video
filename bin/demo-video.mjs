#!/usr/bin/env node
import { runCli } from '../dist/esm/cli.js';

try {
  process.exitCode = (await runCli(process.argv.slice(2))) ?? 0;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
