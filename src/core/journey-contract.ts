import { createHash } from 'node:crypto';

export interface JourneyStep {
  number: number;
  type: string;
  status: string;
  startMs?: number;
}

export interface JourneyClip {
  mediaType: 'video/mp4' | 'video/webm';
  startMs: number;
  data: string;
}

export interface JourneyPhase {
  target: string;
  title: string;
  platform: 'web' | 'mobile';
  status: string;
  steps: JourneyStep[];
  clips: JourneyClip[];
}

export interface JourneyReplay {
  kind: 'journey';
  caseId: string;
  title: string;
  originalRun: string;
  originalStatus: string;
  recorded: boolean;
  phases: JourneyPhase[];
}

const statuses = new Set(['passed', 'failed', 'blocked', 'error', 'interrupted', 'not-run']);
const stepStatuses = new Set(['passed', 'failed', 'blocked', 'timed-out', 'cancelled', 'not-run']);
const id = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
const validText = (value: unknown): value is string =>
  typeof value === 'string' && value.length >= 1 && value.length <= 160 && !/[\p{Cc}\p{Cf}]/u.test(value);
const validTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1_800_000;

export function readJourney(suiteInput: unknown, reportInput: unknown, caseId: string): JourneyReplay {
  const suite = suiteInput as Record<string, any>;
  const report = reportInput as Record<string, any>;
  const authored = suite?.case?.phases;
  if (suite?.schemaVersion !== 'flow-qa/journey-1' || !id.test(suite.id ?? '') || suite.id !== report?.suiteId ||
    suite.case?.id !== caseId || report.caseId !== caseId || !validText(suite.case?.title) ||
    !Array.isArray(authored) || authored.length < 2 || authored.length > 12 ||
    !Array.isArray(report.phases) || report.phases.length !== authored.length ||
    !statuses.has(report.status) || report.status === 'not-run' || typeof report.recorded !== 'boolean') {
    throw new Error('The journey report does not match the saved case.');
  }
  let totalBytes = 0;
  let totalClips = 0;
  let failure: string | undefined;
  const phases: JourneyPhase[] = report.phases.map((phase: any, index: number) => {
    const configured = authored[index];
    if (!phase || !configured || phase.target !== configured.target || !id.test(phase.target ?? '') ||
      phase.title !== configured.title || !validText(phase.title) ||
      phase.platform !== configured.platform || !['web', 'mobile'].includes(phase.platform) ||
      !statuses.has(phase.status) || (failure ? phase.status !== 'not-run' : phase.status === 'not-run') ||
      !Array.isArray(configured.steps) || !Array.isArray(phase.steps) || phase.steps.length > 100 ||
      phase.steps.length !== configured.steps.length || !Array.isArray(phase.clips)) {
      throw new Error('Invalid journey phase ' + (index + 1) + '.');
    }
    const steps: JourneyStep[] = phase.steps.map((step: any, number: number) => {
      if (!step || step.number !== number + 1 || step.type !== configured.steps[number]?.type ||
        typeof step.type !== 'string' || !/^[a-zA-Z]+$/.test(step.type) || !stepStatuses.has(step.status) ||
        (step.startMs !== undefined && !validTime(step.startMs)) ||
        (phase.status === 'not-run' && step.status !== 'not-run')) throw new Error('Invalid journey step result.');
      return { number: step.number, type: step.type, status: step.status, startMs: step.startMs };
    });
    if (!failure && phase.status !== 'passed') failure = phase.status;
    const clips: JourneyClip[] = phase.clips.map((clip: any, position: number) => {
      if (++totalClips > 32 || !report.recorded || phase.status === 'not-run' || !clip ||
        !['video/webm', 'video/mp4'].includes(clip.mediaType) || !validTime(clip.startMs) ||
        (position > 0 && clip.startMs < phase.clips[position - 1].startMs) ||
        typeof clip.data !== 'string' || clip.data.length === 0 || !/^[a-f0-9]{64}$/.test(clip.sha256 ?? '')) {
        throw new Error('Invalid embedded journey video.');
      }
      if (Math.ceil(clip.data.length * 0.75) > 40 * 1024 * 1024 - totalBytes + 2) {
        throw new Error('Embedded journey videos exceed the 40 MiB limit.');
      }
      const bytes = Buffer.from(clip.data, 'base64');
      totalBytes += bytes.length;
      const magic = clip.mediaType === 'video/mp4' ? bytes.toString('ascii', 4, 8) === 'ftyp'
        : bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
      if (!magic || totalBytes > 40 * 1024 * 1024 || bytes.toString('base64') !== clip.data ||
        createHash('sha256').update(bytes).digest('hex') !== clip.sha256) throw new Error('An embedded journey video failed integrity checks.');
      return { mediaType: clip.mediaType, startMs: clip.startMs, data: clip.data };
    });
    return { target: phase.target, title: phase.title, platform: phase.platform, status: phase.status, steps, clips };
  });
  if ((failure ?? 'passed') !== report.status) throw new Error('The journey result disagrees with its phases.');
  return {
    kind: 'journey',
    caseId,
    title: suite.case.title,
    originalRun: report.runId,
    originalStatus: report.status,
    recorded: report.recorded,
    phases,
  };
}
