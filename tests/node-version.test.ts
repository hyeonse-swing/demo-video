import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assertSupportedNode, supportedNodeRange } from '../skills/demo-video/scripts/node-version.mjs';

test('the runtime and the package share the patched Node versions', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(manifest.engines.node, supportedNodeRange);
  for (const version of ['22.23.5', '24.22.3', '26.13.1', '24.23.0']) {
    assert.doesNotThrow(() => assertSupportedNode(version));
  }
  for (const version of ['20.20.0', '22.23.4', '24.22.2', '26.13.0', '27.0.0-alpha.0']) {
    assert.throws(() => assertSupportedNode(version), /Unsupported Node.js/);
  }
});
