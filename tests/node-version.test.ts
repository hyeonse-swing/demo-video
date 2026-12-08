import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assertSupportedNode, supportedNodeRange } from '../skills/demo-video/scripts/node-version.mjs';

test('the runtime and the package share the supported Node version range without capping Node 27+', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(manifest.engines.node, '^22.13.0 || ^24.22.3 || >=26.13.1');
  assert.equal(manifest.engines.node, supportedNodeRange);
  for (const version of ['22.13.0', '22.23.5', '24.22.3', '24.23.0', '26.13.1', '27.0.0', '28.5.0']) {
    assert.doesNotThrow(() => assertSupportedNode(version), version);
  }
  for (const version of ['20.20.0', '22.12.9', '23.0.0', '24.22.2', '25.0.0', '26.13.0', '27.0.0-alpha.0']) {
    assert.throws(() => assertSupportedNode(version), /Unsupported Node\.js/, version);
  }
});
