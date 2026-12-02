import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const probe = JSON.parse(execFileSync(process.env.DEMO_VIDEO_FFPROBE || 'ffprobe', [
  '-v', 'error', '-select_streams', 'v:0',
  '-show_entries', 'stream=codec_name,width,height:format=duration', '-of', 'json', process.argv[2],
], { encoding: 'utf8' }));
assert.deepEqual(probe.streams, [{ codec_name: 'h264', width: 390, height: 844 }]);
assert.ok(Number(probe.format.duration) > 1, 'Expected a playable video longer than one second.');
console.log(JSON.stringify(probe));
