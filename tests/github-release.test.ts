import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

const {
  buildReleaseNotes,
  ensureGitHubRelease,
  fetchPublishedMetadata,
  latestDecision,
  validateReleaseInput,
} = await import(new URL('../scripts/github-release.mjs', import.meta.url).href);

const packageName = '@ihyeon/demo-video';
const repository = 'hyeonse-swing/demo-video';
const version = '0.5.0';
const tag = `v${version}`;
const sha = 'a'.repeat(40);
const otherSha = 'b'.repeat(40);
const integrity = `sha512-${createHash('sha512').update('fixture tarball').digest('base64')}`;
const tarball = `https://registry.npmjs.org/${packageName}/-/demo-video-${version}.tgz`;

const input = { packageName, repository, version, tag, sha };
const env = {
  DEMO_VIDEO_RELEASE_VERSION: version,
  DEMO_VIDEO_RELEASE_CANDIDATE: 'true',
  GITHUB_SHA: sha,
  GITHUB_REPOSITORY: repository,
  GITHUB_EVENT_NAME: 'push',
  GITHUB_REF: 'refs/heads/main',
  GH_TOKEN: 'test-token',
};

type GhResult = { status: number; stdout: string; stderr: string };
type FixtureOptions = {
  tagSha?: string;
  annotatedCommit?: string;
  release?: Record<string, unknown>;
  latestTag?: string;
  readTagError?: GhResult;
  viewReleaseError?: GhResult;
  npmResponse?: Response;
};

function makeNpmRequest(response?: Response) {
  return async (url: string) => {
    assert.equal(url, `https://registry.npmjs.org/@ihyeon%2fdemo-video/${version}`);
    return (
      response ??
      Response.json({
        name: packageName,
        version,
        gitHead: sha,
        dist: { integrity, tarball },
      })
    );
  };
}

function fixture(options: FixtureOptions = {}) {
  const calls: string[][] = [];
  let tagObject: { type: string; sha: string } | null = options.tagSha
    ? { type: options.annotatedCommit ? 'tag' : 'commit', sha: options.tagSha }
    : null;
  const found = (value: unknown): GhResult => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
  const missingApi: GhResult = { status: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)' };
  const missingRelease: GhResult = { status: 1, stdout: '', stderr: 'release not found' };

  const run = (args: string[]): GhResult => {
    calls.push(args);
    if (args[0] === 'api' && args[1] === '-X' && args[2] === 'GET') {
      const path = args[3];
      if (path?.endsWith(`/git/ref/tags/${tag}`)) {
        if (options.readTagError) return options.readTagError;
        return tagObject ? found({ ref: `refs/tags/${tag}`, object: tagObject }) : missingApi;
      }
      if (path?.endsWith(`/git/tags/${options.tagSha}`)) {
        return found({ object: { type: 'commit', sha: options.annotatedCommit } });
      }
      if (path?.endsWith('/releases/latest')) {
        return options.latestTag ? found({ tag_name: options.latestTag }) : missingApi;
      }
    }
    if (args[0] === 'release' && args[1] === 'view') {
      assert.equal(args[2], tag);
      if (options.viewReleaseError) return options.viewReleaseError;
      return options.release ? found(options.release) : missingRelease;
    }
    if (args[0] === 'api' && args[1] === '-X' && args[2] === 'POST' && args[3]?.endsWith('/git/refs')) {
      assert.ok(args.includes(`ref=refs/tags/${tag}`));
      assert.ok(args.includes(`sha=${sha}`));
      tagObject = { type: 'commit', sha };
      return found({ ref: `refs/tags/${tag}`, object: tagObject });
    }
    if (args[0] === 'release' && args[1] === 'create') {
      return { status: 0, stdout: `https://github.com/${repository}/releases/tag/${tag}\n`, stderr: '' };
    }
    throw new Error(`Unexpected gh command: ${args.join(' ')}`);
  };

  return { calls, run, request: makeNpmRequest(options.npmResponse) };
}

test('validateReleaseInput accepts approved main push or workflow_dispatch and rejects invalid contexts', () => {
  assert.deepEqual(validateReleaseInput(env, version), input);
  assert.deepEqual(validateReleaseInput({ ...env, DEMO_VIDEO_RELEASE_VERSION: '' }, version), input);
  assert.deepEqual(validateReleaseInput({ ...env, GITHUB_EVENT_NAME: 'workflow_dispatch' }, version), input);

  assert.throws(() => validateReleaseInput({ ...env, GITHUB_EVENT_NAME: 'pull_request' }, version), /push or workflow_dispatch on main/);
  assert.throws(() => validateReleaseInput({ ...env, GITHUB_REF: 'refs/heads/feat/test' }, version), /push or workflow_dispatch on main/);
  assert.throws(() => validateReleaseInput({ ...env, GITHUB_REPOSITORY: 'someone/demo-video' }, version), /release repository/);
  assert.throws(() => validateReleaseInput({ ...env, DEMO_VIDEO_RELEASE_CANDIDATE: 'false' }, version), /npm release gate/);
  assert.throws(() => validateReleaseInput({ ...env, GITHUB_SHA: 'main' }, version), /commit SHA/);
  assert.throws(() => validateReleaseInput({ ...env, GITHUB_SHA: '0'.repeat(40) }, version), /commit SHA/);
  assert.throws(() => validateReleaseInput({ ...env, DEMO_VIDEO_RELEASE_VERSION: '0.5.0-rc.1' }, '0.5.0-rc.1'), /plain X.Y.Z/);
  assert.throws(() => validateReleaseInput(env, '0.4.2'), /matching package.json/);
  assert.throws(() => validateReleaseInput({ ...env, GH_TOKEN: '' }, version), /GH_TOKEN/);
});

test('buildReleaseNotes renders npm link, install command, SHA-512 integrity, source and changelog links', () => {
  const notes = buildReleaseNotes({ repository, packageName, version, sha, integrity });
  assert.match(notes, new RegExp(`npmjs\\.com/package/@ihyeon/demo-video/v/${version.replaceAll('.', '\\.')}`));
  assert.match(notes, new RegExp(`\`npm install @ihyeon/demo-video@${version.replaceAll('.', '\\.')}\``));
  assert.ok(notes.includes(`\`${integrity}\``));
  assert.ok(notes.includes(`https://github.com/${repository}/tree/${sha}`));
  assert.ok(notes.includes(`https://github.com/${repository}/blob/${sha}/README.md`));
  assert.ok(notes.includes(`https://github.com/${repository}/releases`));

  assert.throws(() => buildReleaseNotes({ version: '0.5.0-beta.1', sha, integrity }), /plain X.Y.Z/);
  assert.throws(() => buildReleaseNotes({ version, sha: 'short', integrity }), /commit SHA/);
  assert.throws(() => buildReleaseNotes({ version, sha, integrity: 'sha256-abc' }), /SHA-512/);
});

test('fetchPublishedMetadata validates npm commit SHA, tarball URL, and SHA-512 integrity', async () => {
  const meta = await fetchPublishedMetadata(version, sha, makeNpmRequest());
  assert.deepEqual(meta, { version, gitHead: sha, integrity, tarball });

  await assert.rejects(
    fetchPublishedMetadata(version, sha, makeNpmRequest(new Response(null, { status: 404 }))),
    /not published/,
  );
  await assert.rejects(
    fetchPublishedMetadata(version, sha, makeNpmRequest(Response.json({ name: packageName, version, gitHead: otherSha, dist: { integrity, tarball } }))),
    /not from commit/,
  );
  await assert.rejects(
    fetchPublishedMetadata(version, sha, makeNpmRequest(Response.json({ name: packageName, version, gitHead: sha, dist: { integrity, tarball: 'https://evil.example/a.tgz' } }))),
    /Unexpected npm tarball URL/,
  );
  await assert.rejects(
    fetchPublishedMetadata(version, sha, makeNpmRequest(Response.json({ name: packageName, version, gitHead: sha, dist: { tarball } }))),
    /SHA-512/,
  );
});

test('new version creates an exact-SHA tag and non-draft release with verified npm notes', async () => {
  const { calls, run, request } = fixture({ latestTag: 'v0.4.2' });
  const result = await ensureGitHubRelease(input, { run, request });
  assert.equal(result.status, 'created');
  assert.equal(result.latest, true);
  assert.equal(result.integrity, integrity);

  const create = calls.find(args => args[0] === 'release' && args[1] === 'create');
  assert.ok(create);
  assert.equal(create[create.indexOf('--target') + 1], sha);
  assert.ok(create.includes('--verify-tag'));
  assert.ok(create.includes('--generate-notes'));
  assert.ok(create.includes('--latest=true'));
  assert.equal(create.includes('--draft'), false);
  assert.equal(create.includes('--prerelease'), false);

  const notes = create[create.indexOf('--notes') + 1];
  assert.ok(notes);
  assert.ok(notes.includes(`npm install ${packageName}@${version}`));
  assert.ok(notes.includes(integrity));
  assert.ok(calls.some(args => args[0] === 'api' && args[2] === 'POST'));
});

test('rerun is idempotent when matching release and tag (including annotated tag) already exist', async () => {
  const { calls, run, request } = fixture({
    tagSha: otherSha,
    annotatedCommit: sha,
    release: {
      tagName: tag,
      targetCommitish: sha,
      isDraft: false,
      isPrerelease: false,
      url: `https://github.com/${repository}/releases/tag/${tag}`,
    },
  });
  const result = await ensureGitHubRelease(input, { run, request });
  assert.equal(result.status, 'existing');
  assert.equal(result.latest, null);
  assert.equal(result.url, `https://github.com/${repository}/releases/tag/${tag}`);
  assert.equal(calls.some(args => (args[0] === 'release' && args[1] === 'create') || args[2] === 'POST'), false);
  assert.equal(calls.some(args => args[3]?.endsWith('/releases/latest')), false);
});

test('existing tag or release mismatch stops without mutation', async () => {
  const tagCollision = fixture({ tagSha: otherSha });
  await assert.rejects(ensureGitHubRelease(input, tagCollision), /different commit/);
  assert.equal(tagCollision.calls.some(args => (args[0] === 'release' && args[1] === 'create') || args[2] === 'POST'), false);

  const draftRelease = fixture({
    tagSha: sha,
    release: { tagName: tag, targetCommitish: sha, isDraft: true, isPrerelease: false },
  });
  await assert.rejects(ensureGitHubRelease(input, draftRelease), /metadata that does not match/);
  assert.equal(draftRelease.calls.some(args => (args[0] === 'release' && args[1] === 'create') || args[2] === 'POST'), false);

  const shaMismatchRelease = fixture({
    tagSha: sha,
    release: { tagName: tag, targetCommitish: otherSha, isDraft: false, isPrerelease: false },
  });
  await assert.rejects(ensureGitHubRelease(input, shaMismatchRelease), /metadata that does not match/);

  const npmMismatch = fixture({
    npmResponse: Response.json({ name: packageName, version, gitHead: otherSha, dist: { integrity, tarball } }),
  });
  await assert.rejects(ensureGitHubRelease(input, npmMismatch), /not from commit/);
  assert.equal(npmMismatch.calls.length, 0);
});

test('historical rerun does not replace newer latest and non-semver latest avoids promotion', async () => {
  assert.deepEqual(latestDecision('0.5.0', 'v0.6.0'), {
    latest: false,
    reason: 'current latest release is the same or newer',
  });
  assert.equal(latestDecision('0.5.0', 'release-2026').latest, false);
  assert.equal(latestDecision('0.5.0', null).latest, true);

  const { calls, run, request } = fixture({ latestTag: 'v0.6.0' });
  const result = await ensureGitHubRelease(input, { run, request });
  assert.equal(result.latest, false);
  assert.ok(calls.find(args => args[0] === 'release' && args[1] === 'create')?.includes('--latest=false'));
});

test('non-404 GitHub CLI failures are not mistaken for missing tag or release', async () => {
  const tagErr = fixture({ readTagError: { status: 1, stdout: '', stderr: 'gh: server error (HTTP 500)' } });
  await assert.rejects(ensureGitHubRelease(input, tagErr), /HTTP 500/);
  assert.equal(tagErr.calls.some(args => (args[0] === 'release' && args[1] === 'create') || args[2] === 'POST'), false);

  const releaseErr = fixture({ viewReleaseError: { status: 1, stdout: '', stderr: 'HTTP 502 Bad Gateway' } });
  await assert.rejects(ensureGitHubRelease(input, releaseErr), /HTTP 502/);
  assert.equal(releaseErr.calls.some(args => (args[0] === 'release' && args[1] === 'create') || args[2] === 'POST'), false);
});
