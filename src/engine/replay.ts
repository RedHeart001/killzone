import { actionFromSpec, ReplayError, specMatchesStepMeta } from "./actionSpec";
import type { UniqueAbilityRegistry } from "./unique";
import { stateHash } from "./canonical";
import { commit } from "./engine";
import { KT3_PARAMS, type RuleParams } from "./params";
import type {
  Context,
  DamageObserver,
  GameState,
  ReplayLog,
  ReplayStep,
  Weights,
} from "./types";

/**
 * 回放日志（v4 §4.7）。三样东西缺一不可：
 * 种子决定骰点，动作序列决定状态迁移，llmWeights 决定 AI 每次挑了哪个动作。
 * 少了第三样，同种子重放会走出另一局棋——N2 就在 LLM 层破掉。
 *
 * M7 起 ReplayStep 还带可序列化的 `action`（ActionSpec）：
 * 重放时用 actionFromSpec 重建动作，逐步重跑 commit 并与录制时的步骤元数据逐项核对。
 * 引擎是纯函数，所以「同种子 + 同动作序列」必然得到同一状态（N2）。
 */

export function createReplay(seed: string, edition: string): ReplayLog {
  return { seed, edition, steps: [], llmWeights: {} };
}

export function appendStep(log: ReplayLog, step: ReplayStep): ReplayLog {
  log.steps.push({ ...step, seq: log.steps.length });
  return log;
}

export function recordWeights(log: ReplayLog, tp: number, weights: Weights): ReplayLog {
  log.llmWeights[tp] = { ...weights };
  return log;
}

export function serialize(log: ReplayLog): string {
  return JSON.stringify(log, null, 2);
}

/**
 * N6：跨版本一律拒绝，不尝试兼容。
 * 旧回放在新引擎下「勉强能播」是最坏结果——它会安静地给出错误结论。
 */
export function parse(raw: string, expectedEdition: string): ReplayLog {
  const log = JSON.parse(raw) as ReplayLog;
  if (log.edition !== expectedEdition) {
    throw new Error(`回放版本不符：文件是 ${log.edition}，当前引擎是 ${expectedEdition}。拒绝重放。`);
  }
  if (!log.seed || !Array.isArray(log.steps)) throw new Error("回放日志缺 seed 或 steps");
  return { ...log, llmWeights: log.llmWeights ?? {} };
}

export interface ReplayStepResult {
  /** 该步的步骤序号（等于 ReplayStep.seq）。 */
  seq: number;
  stateHashBefore: string;
  stateHashAfter: string;
  step: ReplayStep;
}

export interface ReplayResult {
  /** 重放到最后一步（或 upTo）后的状态。 */
  state: GameState;
  /** 每步重放后的状态指纹，长度 = 实际重放步数。 */
  hashes: string[];
  /** 每步的详细结果。 */
  steps: ReplayStepResult[];
}

export interface ReplayOptions {
  /** 只重放前 N 步（单步/逐步回放）；缺省重放全部。 */
  upTo?: number;
  /** 每一步成功重放后的回调（战报统计用，例如记录每步存活干员）。 */
  onStep?: (state: GameState, index: number) => void;
  /**
   * 可选伤害观察者（战报统计双方伤害输出用）：动作 apply 期间每次实际扣伤回调一次。
   * 不传时行为与未引入该回调前完全一致，不改变状态哈希与回放结果。
   */
  onDamage?: DamageObserver;
  /**
   * 数据卡专属动作（`unique`）的能力注册表（§25）。
   * 日志里含 `unique` 步骤时必须提供，否则重建失败并抛 ReplayError（不静默跳过）。
   */
  uniqueAbilities?: UniqueAbilityRegistry;
}

function checkLogAgainstInitial(initial: GameState, log: ReplayLog, params: RuleParams): void {
  if (log.edition !== params.edition) {
    throw new ReplayError(
      `回放版本不符：日志是 ${log.edition}，当前引擎是 ${params.edition}。拒绝重放（N6）。`,
    );
  }
  if (log.edition !== initial.edition) {
    throw new ReplayError(
      `回放版本不符：日志是 ${log.edition}，初始状态是 ${initial.edition}。拒绝重放（N6）。`,
    );
  }
  if (log.seed !== initial.rng.seed) {
    throw new ReplayError(
      `回放种子不符：日志种子 ${log.seed} 与初始状态种子 ${initial.rng.seed} 不一致，拒绝重放`,
    );
  }
}

/**
 * 重放单步：校验步骤头、重建动作、提交、逐项核对录制数据。
 * 任何不一致都抛 ReplayError。
 */
function stepForward(
  state: GameState,
  step: ReplayStep,
  index: number,
  params: RuleParams,
  onDamage?: DamageObserver,
  uniqueAbilities?: UniqueAbilityRegistry,
): { state: GameState; entry: ReplayStepResult } {
  const where = `回放第 ${index} 步`;
  if (step.seq !== index) {
    throw new ReplayError(`${where}: seq=${String(step.seq)} 应为 ${index}（步骤须连续编号）`);
  }
  if (step.action === undefined) {
    throw new ReplayError(
      `${where}（${step.actionKind}:${step.actionId}）缺少动作参数，无法重建动作；` +
        `该日志来自旧版本或手工步骤，拒绝重放（N6）`,
    );
  }
  const metaError = specMatchesStepMeta(step.action, step);
  if (metaError !== null) throw new ReplayError(`${where}: ${metaError}`);

  let action;
  try {
    action = actionFromSpec(step.action, params, {
      ...(uniqueAbilities !== undefined ? { uniqueAbilities } : {}),
    });
  } catch (error) {
    if (error instanceof ReplayError) throw new ReplayError(`${where}: ${error.message}`);
    throw error;
  }

  const beforeHash = stateHash(state);
  const ctx: Context = onDamage ? { params, damageObserver: onDamage } : { params };
  const result = commit(state, action, ctx);
  if (!result.ok) {
    throw new ReplayError(
      `${where}（${step.actionKind}:${step.actionId}）重建后的动作被引擎拒绝：` +
        `${result.reason} / ${result.detail}`,
    );
  }

  if (result.step.phase !== step.phase) {
    throw new ReplayError(
      `${where}（${step.actionId}）阶段不符：录制时 ${step.phase}，重放时 ${result.step.phase}`,
    );
  }
  if (result.step.actionKind !== step.actionKind) {
    throw new ReplayError(
      `${where}（${step.actionId}）动作类型不符：录制时 ${step.actionKind}，重放时 ${result.step.actionKind}`,
    );
  }
  if (result.step.actorId !== step.actorId) {
    throw new ReplayError(
      `${where}（${step.actionId}）行动者不符：录制时 ${step.actorId}，重放时 ${result.step.actorId}`,
    );
  }
  if (result.step.actionId !== step.actionId) {
    throw new ReplayError(
      `${where} 动作 id 不符：录制时 ${step.actionId}，重放时 ${result.step.actionId}`,
    );
  }
  const costRecorded = { ap: step.cost.ap, cp: step.cost.cp ?? 0 };
  const costReplayed = { ap: result.step.cost.ap, cp: result.step.cost.cp ?? 0 };
  if (costRecorded.ap !== costReplayed.ap || costRecorded.cp !== costReplayed.cp) {
    throw new ReplayError(
      `${where}（${step.actionId}）成本不符：录制时 AP ${costRecorded.ap} / CP ${costRecorded.cp}，` +
        `重放时 AP ${costReplayed.ap} / CP ${costReplayed.cp}`,
    );
  }
  if (result.step.rngDraws !== step.rngDraws) {
    throw new ReplayError(
      `${where}（${step.actionId}）随机数消耗不符：录制时 ${step.rngDraws}，重放时 ${result.step.rngDraws}`,
    );
  }

  const next = result.state;
  const entry: ReplayStepResult = {
    seq: index,
    stateHashBefore: beforeHash,
    stateHashAfter: stateHash(next),
    step: result.step,
  };
  return { state: next, entry };
}

/**
 * 从给定初始状态重放回放日志（M7）。
 *
 * 逐步校验，任何不一致都抛 ReplayError，不返回部分结果：
 * - N6：日志 edition 与初始状态 edition、引擎 params.edition 一致；
 * - 种子一致：`log.seed === initial.rng.seed`；
 * - 步骤序号连续；每步必须带可重建的 `action`（ActionSpec），且与步骤头
 *   （actionId / actionKind / actorId）一致；
 * - 重建的动作必须被引擎接受（与实战走同一套闸门），并核对录制时的
 *   `phase` / `cost`（AP、CP）/ `rngDraws` 与本次重跑完全一致；
 * - 结束时累计 rngDraws 必须等于 `state.rng.drawn`（随机数序号不漂移）。
 */
export function replayGame(
  initial: GameState,
  log: ReplayLog,
  params: RuleParams = KT3_PARAMS,
  options: ReplayOptions = {},
): ReplayResult {
  checkLogAgainstInitial(initial, log, params);

  const total = log.steps.length;
  const limit = options.upTo === undefined ? total : options.upTo;
  if (!Number.isInteger(limit) || limit < 0 || limit > total) {
    throw new ReplayError(`upTo=${String(options.upTo)} 超出回放步骤范围 0..${total}`);
  }

  let state = initial;
  const hashes: string[] = [];
  const steps: ReplayStepResult[] = [];
  // 中途状态起步时，初始状态已经消耗过随机数；累计值要带上这一基数（§22）。
  let totalDraws = initial.rng.drawn;

  for (let index = 0; index < limit; index++) {
    const { state: next, entry } = stepForward(
      state,
      log.steps[index]!,
      index,
      params,
      options.onDamage,
      options.uniqueAbilities,
    );
    state = next;
    totalDraws += entry.step.rngDraws;
    hashes.push(entry.stateHashAfter);
    steps.push(entry);
    options.onStep?.(state, index);
  }

  if (totalDraws !== state.rng.drawn) {
    throw new ReplayError(
      `回放随机数序号漂移：前 ${limit} 步累计消耗 ${totalDraws}，但状态已消耗 ${state.rng.drawn}`,
    );
  }

  return { state, hashes, steps };
}

/** 逐步回放游标（M7「可单步」）：每次 advance 只重放并校验一步。 */
export interface ReplaySession {
  readonly total: number;
  /** 已重放的步数（0 = 还在初始状态）。 */
  readonly index: number;
  readonly state: GameState;
  /** 已重放步骤的状态指纹。 */
  readonly hashes: readonly string[];
  /** 是否还有下一步。 */
  readonly done: boolean;
  /** 重放一步；已到末尾时返回 null。 */
  advance(): GameState | null;
  /** 连续重放到第 n 步（n 为该步之后的步数，0..total），返回该处状态。 */
  runTo(n: number): GameState;
}

export function createReplaySession(
  initial: GameState,
  log: ReplayLog,
  params: RuleParams = KT3_PARAMS,
  options: ReplayOptions = {},
): ReplaySession {
  checkLogAgainstInitial(initial, log, params);
  const total = log.steps.length;
  let state = initial;
  let index = 0;
  const hashes: string[] = [];

  const advance = (): GameState | null => {
    if (index >= total) return null;
    const { state: next, entry } = stepForward(
      state,
      log.steps[index]!,
      index,
      params,
      options.onDamage,
      options.uniqueAbilities,
    );
    state = next;
    hashes.push(entry.stateHashAfter);
    index += 1;
    return state;
  };

  const runTo = (n: number): GameState => {
    if (!Number.isInteger(n) || n < 0 || n > total) {
      throw new ReplayError(`runTo(${String(n)}) 超出回放步骤范围 0..${total}`);
    }
    if (n < index) {
      throw new ReplayError(`runTo(${n}) 不能倒退（当前已到第 ${index} 步）`);
    }
    while (index < n) advance();
    return state;
  };

  return {
    get total() {
      return total;
    },
    get index() {
      return index;
    },
    get state() {
      return state;
    },
    get hashes() {
      return hashes;
    },
    get done() {
      return index >= total;
    },
    advance,
    runTo,
  };
}
