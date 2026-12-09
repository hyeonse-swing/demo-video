const supportedMajors = new Map<number, readonly [number, number]>([
  [22, [13, 0]],
  [24, [22, 3]],
]);
const openFloor = [26, 13, 1] as const;

export const supportedNodeRange: string = [
  ...[...supportedMajors].map(([major, minimum]) => '^' + [major, ...minimum].join('.')),
  '>=' + openFloor.join('.'),
].join(' || ');

export function assertSupportedNode(version: string = process.versions.node): void {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (match) {
    const [major, minor, patch] = match.slice(1).map(Number);
    if (major > openFloor[0]) return;
    const minimum = major === openFloor[0] ? openFloor.slice(1) : supportedMajors.get(major);
    if (minimum && (minor > minimum[0] || (minor === minimum[0] && patch >= minimum[1]))) return;
  }
  throw new Error('Unsupported Node.js ' + version + '. Use a supported Node.js release matching ' + supportedNodeRange + '.');
}
