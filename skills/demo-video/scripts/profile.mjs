import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';
import { parseArgs } from 'node:util';
import { assertSupportedNode } from './node-version.mjs';

const profileDir = process.env.DEMO_VIDEO_PROFILE_DIR
  || join(homedir(), '.config', 'demo-video', 'profiles');
const profileId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const repositoryId = /^[a-z0-9.-]+\/[a-z0-9_.-]+\/[a-z0-9_.-]+$/i;
const namespaceId = /^[a-z0-9.-]+\/[a-z0-9_.-]+$/i;
const domainLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const environments = new Set(['local', 'dev', 'preview', 'staging', 'production']);

const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
const segmentPrefix = (value, prefix) => prefix === '/' || value === prefix || value.startsWith(prefix + '/');

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function asWebUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Expected an HTTP or HTTPS URL.');
  }
  check(['http:', 'https:'].includes(url.protocol), 'Expected an HTTP or HTTPS URL.');
  return url;
}

function readProfile(file) {
  let profile;
  try {
    profile = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error('Could not read a JSON profile.');
  }
  check(isObject(profile) && typeof profile.id === 'string' && profileId.test(profile.id), 'Expected a lowercase profile ID.');
  check(basename(file) === profile.id + '.json', 'Profile ID must match the file name.');
  check(typeof profile.name === 'string' && profile.name.trim(), 'Expected an app name.');
  check(isObject(profile.match), 'Expected a match object.');
  const { repository, repositoryNamespace, paths = [], urls = [], domains = [] } = profile.match;
  check(repository === undefined || (typeof repository === 'string' && repositoryId.test(repository)), 'Expected repository in host/owner/repo format.');
  check(repositoryNamespace === undefined || (typeof repositoryNamespace === 'string' && namespaceId.test(repositoryNamespace)), 'Expected repositoryNamespace in host/owner format.');
  check(Array.isArray(domains) && domains.every((domain) => typeof domain === 'string'
    && domain.includes('.') && domain.split('.').every((label) => domainLabel.test(label))),
  'Expected canonical lowercase domains without protocol, wildcard, or port.');
  check(Array.isArray(paths) && paths.every((path) =>
    typeof path === 'string' && path.length && !path.startsWith('/') && !path.endsWith('/')
    && !path.split('/').some((part) => !part || part === '.' || part === '..')
    && !/[?*]/.test(path)), 'Expected paths to contain literal repository-relative prefixes.');
  check(!paths.length || repository, 'Repository paths require a repository match.');
  check(Array.isArray(urls), 'Expected an array of URL matches.');
  for (const rule of urls) {
    check(isObject(rule) && typeof rule.origin === 'string', 'Expected an origin for each URL match.');
    check(asWebUrl(rule.origin).origin === rule.origin, 'Use a canonical origin without credentials, path, or query.');
    const path = rule.pathPrefix;
    check(path === undefined || (typeof path === 'string' && path.startsWith('/')
      && (path === '/' || !path.endsWith('/')) && !/[?#]/.test(path)), 'Expected an absolute URL path prefix without a query or fragment.');
    check(environments.has(rule.environment), 'Expected local, dev, preview, staging, or production.');
  }
  check(repository || repositoryNamespace || urls.length || domains.length, 'At least one repository or web match is required.');
  check(profile.reference === undefined || (typeof profile.reference === 'string'
    && isAbsolute(profile.reference) && profile.reference.endsWith('.md')), 'Expected an absolute Markdown reference path.');
  for (const field of ['setup', 'auth', 'fixtures', 'flow']) {
    check(profile[field] === undefined || typeof profile[field] === 'string', 'Expected ' + field + ' to be text.');
  }
  if (profile.brand !== undefined) {
    check(isObject(profile.brand) && Object.entries(profile.brand).every(([key, value]) =>
      (key === 'font' && typeof value === 'string' && value.trim())
      || (['primary', 'bg', 'fg'].includes(key) && typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value))),
    'Expected brand colors in #RRGGBB and an optional font name.');
  }
  return profile;
}

function loadProfiles() {
  let entries;
  try {
    entries = readdirSync(profileDir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return entries.filter((entry) => entry.isFile() && entry.name.endsWith('.json')).flatMap((entry) => {
    const file = join(profileDir, entry.name);
    try {
      return [{ file, profile: readProfile(file) }];
    } catch (error) {
      console.error('Skipping ' + entry.name + ': ' + error.message);
      return [];
    }
  });
}

function byRepository(entries, repository, changedPaths) {
  check(repositoryId.test(repository), 'Expected repository in host/owner/repo format.');
  const canonical = repository.toLowerCase();
  const repo = entries.filter(({ profile }) => profile.match.repository?.toLowerCase() === canonical);
  const applicable = repo.filter(({ profile }) => profile.match.paths?.some((path) =>
    changedPaths.some((changed) => segmentPrefix(changed, path))));
  if (applicable.length) return applicable;
  const repoWide = changedPaths.length ? repo.filter(({ profile }) => !profile.match.paths?.length) : repo;
  if (repoWide.length) return repoWide;
  const namespace = canonical.split('/').slice(0, 2).join('/');
  return entries.filter(({ profile }) => profile.match.repositoryNamespace?.toLowerCase() === namespace);
}

function byUrl(entries, target) {
  const url = asWebUrl(target);
  const matches = entries.flatMap((entry) => (entry.profile.match.urls ?? []).flatMap((rule) => {
    const prefix = rule.pathPrefix ?? '/';
    return rule.origin === url.origin && segmentPrefix(url.pathname, prefix)
      ? [{ ...entry, environment: rule.environment, specificity: prefix.length }]
      : [];
  }));
  if (!matches.length) {
    const domainMatches = entries.flatMap((entry) => (entry.profile.match.domains ?? [])
      .filter((domain) => url.hostname === domain || url.hostname.endsWith('.' + domain))
      .map((domain) => ({ ...entry, specificity: domain.length })));
    const longestDomain = Math.max(0, ...domainMatches.map(({ specificity }) => specificity));
    return [...new Map(domainMatches
      .filter(({ specificity }) => specificity === longestDomain)
      .map(({ file, profile }) => [profile.id, { file, profile }])).values()];
  }
  const longest = Math.max(0, ...matches.map(({ specificity }) => specificity));
  const unique = new Map();
  for (const { specificity, ...entry } of matches) {
    if (specificity === longest) unique.set(entry.profile.id + '/' + entry.environment, entry);
  }
  return [...unique.values()];
}

function main() {
  const { values, positionals } = parseArgs({
    options: {
      id: { type: 'string' },
      repo: { type: 'string' },
      url: { type: 'string' },
      path: { type: 'string', multiple: true },
    },
    allowPositionals: true,
  });
  const [command, file] = positionals;
  if (command === 'validate' && positionals.length === 2 && !Object.keys(values).length) {
    return { status: 'valid', id: readProfile(file).id };
  }
  check(command === 'resolve' && positionals.length === 1
    && [values.id, values.repo, values.url].filter((value) => value !== undefined).length === 1
    && (!values.path || values.repo),
  'Use validate <file>, or resolve with --id, --repo [--path ...], or --url.');
  check(values.id === undefined || profileId.test(values.id), 'Expected a lowercase profile ID.');
  const profiles = loadProfiles();
  const candidates = values.id !== undefined ? profiles.filter(({ profile }) => profile.id === values.id)
    : values.repo !== undefined ? byRepository(profiles, values.repo, values.path ?? [])
    : byUrl(profiles, values.url);
  if (!candidates.length) return { status: 'unmatched' };
  if (candidates.length > 1) return {
    status: 'ambiguous',
    candidates: candidates.map(({ profile, environment }) => ({ id: profile.id, name: profile.name, environment })),
  };
  return { status: 'matched', ...candidates[0] };
}

try {
  assertSupportedNode();
  console.log(JSON.stringify(main(), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
