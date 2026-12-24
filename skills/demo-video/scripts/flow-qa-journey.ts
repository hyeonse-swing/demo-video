import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderCards, replayViewport, type ReplayCaption } from './flow-qa-captions.js';
import { resolveFfmpeg, resolveFfprobe } from './ffmpeg.mjs';

type Step = { number: number; type: string; status: string; startMs?: number };
type Clip = { mediaType: 'video/mp4' | 'video/webm'; startMs: number; data: string };
type Phase = { title: string; target: string; status: string; steps: Step[]; clips: Clip[] };
type Recording = { caseId: string; title: string; language: 'en' | 'ko'; originalStatus: string; phases: Phase[] };
type Part = { name: string; duration: number; captions: ReplayCaption[]; input?: string; demuxer?: string };

const statuses: Record<string, [string, string]> = {
  passed: ['Passed', '통과'], failed: ['Failed', '실패'], blocked: ['Blocked', '차단'],
  error: ['Error', '오류'], interrupted: ['Interrupted', '중단'], 'not-run': ['Not run', '미실행'],
  'timed-out': ['Timed out', '시간 초과'], cancelled: ['Cancelled', '취소'],
};
const actions: Record<string, [string, string]> = {
  open: ['Open page', '페이지 열기'], launchApp: ['Launch app', '앱 열기'], click: ['Select', '선택'],
  fill: ['Enter text', '입력'], back: ['Go back', '뒤로'], swipe: ['Swipe', '스와이프'],
  assertVisible: ['Check visibility', '표시 확인'], assertText: ['Check text', '문구 확인'],
  assertUrl: ['Check URL', '주소 확인'], act: ['Agent action', '에이전트 동작'], assertAgent: ['Agent check', '에이전트 확인'],
};

const ffmpeg = resolveFfmpeg();
const ffprobe = resolveFfprobe();
const dimension = replayViewport.width + 'x' + replayViewport.height;
const canvas = 'color=c=0x141b29:s=' + dimension + ':r=30';
const localInput = ['-protocol_whitelist', 'file,pipe'];
const time = (value: number) => value.toFixed(3);

function clipDuration(file: string, demuxer: string): number {
  const value = execFileSync(ffprobe, ['-v', 'error', ...localInput, '-f', demuxer, '-select_streams', 'v:0',
    '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', file], { encoding: 'utf8', timeout: 15_000 });
  const result = JSON.parse(value);
  const duration = Number(result.format?.duration);
  if (!result.streams?.some((stream: { codec_type?: string }) => stream.codec_type === 'video') ||
    !Number.isFinite(duration) || duration <= 0 || duration > 1800) throw new Error('Invalid duration or missing video track.');
  return duration;
}

function renderPart(part: Part, cards: string[]) {
  const source = part.input
    ? [...localInput, '-f', part.demuxer!, '-i', part.input]
    : ['-f', 'lavfi', '-i', canvas + ':d=' + time(part.duration)];
  const { width, height } = replayViewport;
  const filters = ['[0:v]fps=30,scale=' + width + ':' + height +
    ':force_original_aspect_ratio=decrease:force_divisible_by=2,pad=' + width + ':' + height +
    ':(ow-iw)/2:(oh-ih)/2:color=0x141b29,setsar=1,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=0.9[base]'];
  for (const [index, caption] of part.captions.entries()) {
    const next = part.captions[index + 1];
    const through = next ? '*lt(t,' + time(next.at) + ')' : '';
    filters.push((index === 0 ? '[base]' : '[overlay' + (index - 1) + ']') + '[' + (index + 1) + ':v]' +
      "overlay=enable='gte(t," + time(caption.at) + ')' + through + "'[overlay" + index + ']');
  }
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-filter_complex_threads', '2', ...source,
    ...cards.flatMap(file => ['-i', file]), '-filter_complex', filters.join(';'),
    '-map', '[overlay' + (cards.length - 1) + ']', '-t', time(part.duration), '-an',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', part.name],
    { timeout: 180_000 });
}

async function main() {
  const recording: Recording = JSON.parse(await readFile('case.json', 'utf8'));
  const language = recording.language === 'ko' ? 1 : 0;
  const copy = (en: string, ko: string) => language ? ko : en;
  const status = (key: string) => statuses[key]?.[language] ?? key;
  await mkdir('video', { mode: 0o700 });
  const parts: Part[] = [];
  for (const [phaseIndex, phase] of recording.phases.entries()) {
    const title = phase.title;
    const failed = phase.steps.find(step => ['failed', 'timed-out', 'blocked'].includes(step.status));
    const phaseLabel = (phaseIndex + 1) + '/' + recording.phases.length + ' · ' + phase.target;
    for (const [clipIndex, clip] of phase.clips.entries()) {
      const web = clip.mediaType === 'video/webm';
      const file = join('video', 'capture-' + phaseIndex + '-' + clipIndex + (web ? '.webm' : '.mp4'));
      await writeFile(file, Buffer.from(clip.data, 'base64'), { mode: 0o600 });
      const demuxer = web ? 'matroska' : 'mov';
      const duration = clipDuration(file, demuxer);
      const first: ReplayCaption = { at: 0, title, subtitle: phaseLabel, label: copy('Captured run', '실행 녹화') };
      const cues = new Map<number, ReplayCaption>([[0, first]]);
      for (const step of phase.steps) {
        if (step.startMs === undefined || step.status === 'not-run') continue;
        const nextClip = phase.clips[clipIndex + 1];
        if (nextClip && step.startMs >= nextClip.startMs) continue;
        const start = (step.startMs - clip.startMs) / 1000;
        if (start < -0.15 || start >= duration) continue;
        const at = Math.max(0, start);
        cues.set(at, { at, title, subtitle: (actions[step.type]?.[language] ?? step.type) + ' · ' + status(step.status),
          label: copy('Step ', '단계 ') + step.number + ' · ' + phase.target });
      }
      parts.push({ name: 'part-' + parts.length + '.mp4', duration: Math.max(0.9, duration), input: file, demuxer,
        captions: [...cues.values()].sort((left, right) => left.at - right.at) });
    }
    const subtitle = failed
      ? copy('Step ', '단계 ') + failed.number + ' · ' + (actions[failed.type]?.[language] ?? failed.type)
      : phase.clips.length ? phase.target : copy('No screen recording for this phase', '이 구간의 화면 녹화 없음');
    parts.push({ name: 'part-' + parts.length + '.mp4', duration: 1.2,
      captions: [{ at: 0, title, subtitle, label: status(phase.status) + ' · ' + phaseLabel }] });
  }
  const firstFailure = recording.phases.find(phase => !['passed', 'not-run'].includes(phase.status));
  const failedStep = firstFailure?.steps.find(step => ['failed', 'timed-out', 'blocked'].includes(step.status));
  const summary = firstFailure ? firstFailure.target + (failedStep ? ' · ' + copy('Step ', '단계 ') + failedStep.number : '') : recording.caseId;
  parts.push({ name: 'part-' + parts.length + '.mp4', duration: 1.6,
    captions: [{ at: 0, title: status(recording.originalStatus), subtitle: summary, label: copy('QA result', 'QA 결과') }] });

  const cards = await renderCards(parts.flatMap(part => part.captions), 'video');
  let offset = 0;
  for (const part of parts) {
    renderPart(part, cards.slice(offset, offset + part.captions.length));
    offset += part.captions.length;
  }
  await writeFile('parts.txt', parts.map(part => "file '" + part.name + "'").join('\n') + '\n');
  execFileSync(ffmpeg, ['-v', 'error', '-y', ...localInput, '-f', 'concat', '-safe', '1', '-i', 'parts.txt',
    '-c', 'copy', '-movflags', '+faststart', 'captioned.mp4'], { timeout: 60_000 });
  process.exitCode = recording.originalStatus === 'passed' ? 0 : 2;
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
