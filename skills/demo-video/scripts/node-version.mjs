const securityMinimums = new Map([
  [22, [23, 5]],
  [24, [22, 3]],
  [26, [13, 1]],
]);

export const supportedNodeRange = [...securityMinimums]
  .map(([major, minimum]) => '^' + [major, ...minimum].join('.')).join(' || ');

export function assertSupportedNode(version = process.versions.node) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (match) {
    const [major, minor, patch] = match.slice(1).map(Number);
    const minimum = securityMinimums.get(major);
    if (minimum && (minor > minimum[0] || (minor === minimum[0] && patch >= minimum[1]))) return;
  }
  throw new Error('Unsupported Node.js ' + version + '. Use an up-to-date LTS release matching ' + supportedNodeRange + '.');
}
