import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { confirmRelease, packageVersion, shouldPublish, versionChanged } from '../scripts/npm-release.mjs';

const name = '@ihyeon/demo-video';
const version = '0.1.1';
const sha = '1'.repeat(40);
const artifact = 'fixture tarball';
const integrity = `sha512-${createHash('sha512').update(artifact).digest('base64')}`;
const dist = { integrity, tarball: `https://registry.npmjs.org/${name}/-/demo-video-${version}.tgz` };

test('release versions agree across the manifest and both lockfile entries', () => {
  const manifest = { name, version };
  const lock = { ...manifest, packages: { '': manifest } };
  assert.equal(packageVersion(manifest, lock), version);
  assert.throws(() => packageVersion(manifest, { ...lock, version: '0.1.0' }), /must match/);
  assert.throws(() => packageVersion(manifest, { ...lock, packages: {} }), /must match/);
});

test('publish only an increasing stable version and skip ordinary pushes and retries', () => {
  assert.equal(versionChanged('0.1.0', '0.1.0'), false);
  assert.equal(versionChanged(version, '0.1.0'), true);
  assert.equal(versionChanged('0.1.10', '0.1.9'), true);
  assert.throws(() => versionChanged('0.1.0', version), /must increase/);
  assert.throws(() => versionChanged('0.1.2-rc.1', version), /stable X.Y.Z/);
  assert.equal(shouldPublish(version, null, '0.1.0'), true);
  assert.equal(shouldPublish(version, {}, '0.1.2'), false);
  assert.throws(() => shouldPublish(version, null, '0.1.2'), /must exceed/);
});

test('wait for the public tarball and latest while allowing a rerun of an older release', async () => {
  const request = (tarball: Response, latest: string) => async (url: string) => {
    if (url === dist.tarball) return tarball;
    return Response.json({ name, version: url.endsWith('/latest') ? latest : version, gitHead: sha, dist });
  };
  assert.equal(await confirmRelease(version, sha, true, request(new Response(null, { status: 404 }), version)), false);
  assert.equal(await confirmRelease(version, sha, true, request(new Response(artifact), '0.1.0')), false);
  assert.equal(await confirmRelease(version, sha, true, request(new Response(artifact), version)), true);
  assert.equal(await confirmRelease(version, sha, false, request(new Response(artifact), '0.1.2')), true);
});

test('reject a release from a different commit or with the wrong public tarball bytes', async () => {
  await assert.rejects(confirmRelease(version, sha, true, async () => Response.json({ name, version, dist })), /not from commit/);
  await assert.rejects(confirmRelease(version, sha, true, async url => url === dist.tarball
    ? new Response('wrong tarball')
    : Response.json({ name, version, gitHead: sha, dist })), /integrity mismatch/);
});
