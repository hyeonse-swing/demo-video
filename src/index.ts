import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runDoctor as runDoctorCore, type DoctorOptions, type DoctorResult } from './core/doctor.js';
import {
  checkFfmpeg,
  checkFfprobe,
  ffmpegInstallHint,
  formatBinarySource,
  resolveFfmpeg as resolveFfmpegCore,
  resolveFfmpegBinaries as resolveFfmpegBinariesCore,
  resolveFfmpegBinary as resolveFfmpegBinaryCore,
  resolveFfprobe as resolveFfprobeCore,
  resolveFfprobeBinary as resolveFfprobeBinaryCore,
  type BinaryCheckFailure,
  type BinaryCheckFailureReason,
  type BinaryCheckResult,
  type BinaryCheckSuccess,
  type BinaryExecRunner,
  type BinarySource,
  type CheckBinaryOptions,
  type EnvMap,
  type Platform,
  type ResolveBinaryContext,
  type ResolvedBinary,
  type ResolvedFfmpegBinaries,
  type ResolveFfmpegOptions,
} from './core/ffmpeg.js';
import {
  installSkills as installSkillsCore,
  SKILL_NAMES,
  type InstallSkillsOptions,
  type InstallSkillsResult,
} from './core/install-skills.js';
import {
  readJourney,
  type JourneyClip,
  type JourneyPhase,
  type JourneyReplay,
  type JourneyStep,
} from './core/journey-contract.js';
import { assertSupportedNode, supportedNodeRange } from './core/node-version.js';
import {
  readFlowQaReplay,
  replayFlowQa as replayFlowQaCore,
  type FlowQaReplayPlan,
  type ReplayFlowQaOptions,
  type ReplayFlowQaResult,
  type ReplayFormat,
  type ReplayLanguage,
  type ReplayOutcome,
} from './core/replay.js';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function resolveFfmpegBinary(
  explicit?: string,
  env?: EnvMap,
  options?: ResolveBinaryContext,
): ResolvedBinary {
  return resolveFfmpegBinaryCore(explicit, env, options, packageRoot);
}

export function resolveFfprobeBinary(
  explicit?: string,
  env?: EnvMap,
  options?: ResolveBinaryContext,
): ResolvedBinary {
  return resolveFfprobeBinaryCore(explicit, env, options, packageRoot);
}

export function resolveFfmpegBinaries(options?: ResolveFfmpegOptions): ResolvedFfmpegBinaries {
  return resolveFfmpegBinariesCore(options, packageRoot);
}

export function resolveFfmpeg(
  explicit?: string,
  env?: EnvMap,
  options?: ResolveBinaryContext,
): string {
  return resolveFfmpegCore(explicit, env, options, packageRoot);
}

export function resolveFfprobe(
  explicit?: string,
  env?: EnvMap,
  options?: ResolveBinaryContext,
): string {
  return resolveFfprobeCore(explicit, env, options, packageRoot);
}

export function runDoctor(options?: DoctorOptions): Promise<DoctorResult> {
  return runDoctorCore(options, packageRoot);
}

export function installSkills(options?: InstallSkillsOptions): Promise<InstallSkillsResult> {
  return installSkillsCore(packageRoot, options);
}

export function replayFlowQa(options: ReplayFlowQaOptions): Promise<ReplayFlowQaResult> {
  return replayFlowQaCore(packageRoot, options);
}

export {
  assertSupportedNode,
  checkFfmpeg,
  checkFfprobe,
  ffmpegInstallHint,
  formatBinarySource,
  readFlowQaReplay,
  readJourney,
  SKILL_NAMES,
  supportedNodeRange,
};

export type {
  BinaryCheckFailure,
  BinaryCheckFailureReason,
  BinaryCheckResult,
  BinaryCheckSuccess,
  BinaryExecRunner,
  BinarySource,
  CheckBinaryOptions,
  DoctorOptions,
  DoctorResult,
  EnvMap,
  FlowQaReplayPlan,
  InstallSkillsOptions,
  InstallSkillsResult,
  JourneyClip,
  JourneyPhase,
  JourneyReplay,
  JourneyStep,
  Platform,
  ReplayFlowQaOptions,
  ReplayFlowQaResult,
  ReplayFormat,
  ReplayLanguage,
  ReplayOutcome,
  ResolveBinaryContext,
  ResolvedBinary,
  ResolvedFfmpegBinaries,
  ResolveFfmpegOptions,
};
export type { DoctorBinaryResult, DoctorChromiumResult } from './core/doctor.js';
