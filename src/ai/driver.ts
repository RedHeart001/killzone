import { baseGap, distance } from "../geometry";
import {
  chooseDropZone,
  chooseInitiative,
  declineTiltingShields,
  deploy,
  endActivation,
  finishMove,
  passCommandReroll,
  passGambit,
  rollInitiative,
  setOrder,
  skipCounteract,
  skipDevastatingOnslaught,
  skipGuard,
  skipUnendingBloodshed,
  skipWrathOfVengeance,
  startDeployment,
} from "../engine/actions";
import { stateHash } from "../engine/canonical";
import { commit, findOperative, isCounteractWindow, legalActions, otherTeam } from "../engine/engine";
import { KT3_PARAMS, type RuleParams } from "../engine/params";
import { appendStep, createReplay, recordWeights } from "../engine/replay";
import type {
  Action,
  ActionKind,
  Context,
  GameState,
  ReplayLog,
  TeamId,
  Weights,
} from "../engine/types";
import { createOpenPlayGame, type OpenPlaySetup } from "../data/openPlay";
import { runBehaviorTree } from "./behaviorTree";
import { deploymentPositions, enumerateCandidates } from "./candidates";
import { requestTacticalIntent, type IntentRequestResult, type LlmFallbackReason } from "./intent";
import type { LlmProvider } from "./llm";
import { observe, perspectiveTeam, type OrderHistoryAction } from "./observation";
import {
  DEFAULT_WEIGHTS,
  emptyScore,
  mergeWeights,
  rankActions,
  type RankedAction,
  type ScoreBreakdown,
} from "./utility";

/**
 * AI 决策驱动（M4 建立，M5 接入行为树与 LLM 意图层）：决策 → 执行 → 重新枚举 → 再决策，直到 game_end。
 *
 * 三层结构（v4 §4.5）：
 * - 效用评分：Turning Point 的 Firefight 动作，只读 Observation（无敌方 order、无骰点/种子）；
 * - 行为树：开局、部署与 Strategy 流程动作，只从 legalActions 里挑（`behaviorTree: false` 时退回 M4 确定性兜底策略，N1）；
 * - LLM 战术意图：每个 TP 开场取得权重覆盖（`runAiGameAsync` + `options.llm`；无 LLM 或失败时退回默认权重）。
 *
 * 关键保证：
 * - 每次只能从引擎枚举并过滤后的合法动作里挑；若极端情况下候选为空，走确定性兜底；
 * - 步数硬上限防止死循环；回放每一步都带 ActionSpec，可整局重放（N2）；
 * - 同种子 + 同 LLM 权重记录 ⇒ 同结果（`ReplayLog.llmWeights` 记录每个 TP 生效的权重）。
 */

export type DecisionSource = "utility" | "behavior_tree" | "fallback_policy" | "fallback";

export interface AiStepRecord {
  seq: number;
  tp: number;
  phase: GameState["phase"];
  subPhase: GameState["subPhase"];
  team: TeamId | null;
  actionId: string;
  actionKind: ActionKind;
  source: DecisionSource;
  decisionMs: number;
  totalScore: number;
  resultHash: string;
}

/** 每个 TP 的 LLM 意图日志（v4 表 A-1 `llm_turn`：tp / intent / weights / fallback）。 */
export interface LlmTurnLog {
  tp: number;
  team: TeamId | null;
  intent: string | null;
  /** 该 TP 实际生效的权重（已与默认权重合并，可直接用于效用评分）。 */
  weights: Weights;
  /** 失败退回默认权重时为 true（验收要求的日志 fallback 标记）。 */
  fallback: boolean;
  reason?: LlmFallbackReason;
  error?: string;
  attempts: number;
  provider: string | null;
  elapsedMs: number;
}

export interface AiGameOptions {
  /** 覆盖默认效用权重。 */
  weights?: Weights;
  /** 按 TP 覆盖权重（键为 TP 序号）；优先级低于当 TP 的 LLM 意图权重。 */
  weightsByTp?: Record<number, Weights>;
  /** 行为树开关（默认开）；关掉后部署/策略退回确定性兜底策略，仍能完赛（N1）。 */
  behaviorTree?: boolean;
  /**
   * LLM 提供商。仅在 `runAiGameAsync` 中使用；`runAiGame` 为同步离线入口，传入会报错。
   * 不传时完全不调用 LLM，`ReplayLog.llmWeights` 保持 `{}`（N1）。
   */
  llm?: LlmProvider;
  /** 单次 LLM 调用超时（毫秒），默认 4000。 */
  llmTimeoutMs?: number;
  /** 输出格式错误最多尝试次数，默认 2（丢弃重试一次）。 */
  llmMaxAttempts?: number;
  /** AI 对 AI 时给 LLM 摘要使用的视角；缺省取 TP 开场时的 perspectiveTeam。 */
  llmPerspective?: TeamId;
  /**
   * 决策视角覆盖（Stage 34 单阵营接管用）：只影响 Observation 的己方/敌方视角，
   * 不改变合法动作集与确定性；缺省按 perspectiveTeam(state) 推断。
   */
  perspective?: TeamId;
  /** 步数上限；旧模式默认 5000，全灭实心战场默认 16000（仍是防死循环的硬上限）。超过即抛错。 */
  maxSteps?: number;
  onStep?: (record: AiStepRecord, state: GameState) => void;
}

export interface AiGameResult {
  start: GameState;
  state: GameState;
  replay: ReplayLog;
  steps: AiStepRecord[];
  commits: number;
  decisions: number;
  /** 引擎动作兜底次数（候选为空或所有候选 commit 失败）；正常对局应为 0。 */
  fallbacks: number;
  /** LLM 失败退回默认权重的次数（与引擎动作兜底分开统计）。 */
  llmFallbacks: number;
  llmLog: LlmTurnLog[];
  maxDecisionMs: number;
  totalDecisionMs: number;
  hash: string;
}

/**
 * 单步推演用的运行时状态（§31：棋盘界面「AI 推演」用）。
 *
 * 与整局 `runAiGame` 的口径一致（同一套 `decide` / 兜底 / 权重 / 公开历史），
 * 但把「选一个动作」和「提交」拆开：本模块只**选**动作，提交仍由调用方走引擎唯一入口
 * （界面里是 `dispatchAction → applyAction → commit`），从而不破坏 Action 单入口。
 *
 * `history` 是公开动作历史（§27 的 order 信念用），`tpWeights` 是每个 TP 的效用权重
 * （无 LLM 时为空；界面推演只用默认权重，带 LLM 的自演走服务端 `/api/llm/ai-game`）。
 */
export interface AiTurnState {
  tpWeights: Record<number, Weights>;
  history: OrderHistoryAction[];
}

export function createAiTurnState(replay?: ReplayLog): AiTurnState {
  return {
    tpWeights: replay ? { ...replay.llmWeights } : {},
    history: [],
  };
}

export interface AiChoice {
  action: Action;
  source: DecisionSource;
  totalScore: number;
}

/**
 * 为当前状态挑一个 AI 动作（不提交、不改状态、不掷骰）。
 * 与整局驱动共用 `decide`（行为树 + 效用评分）与兜底动作：候选为空时返回兜底动作。
 */
export function chooseAiAction(
  state: GameState,
  params: RuleParams,
  turn: AiTurnState = createAiTurnState(),
  options: AiGameOptions = {},
): AiChoice {
  const ctx: Context = { params };
  const decision = decide(state, ctx, options, turn.tpWeights, turn.history);
  const best = decision.ranked[0];
  if (best) return { action: best.action, source: decision.source, totalScore: best.score.total };
  return { action: legalFallbackAction(state, { params }), source: "fallback", totalScore: 0 };
}

/** 把刚提交的 AI 动作记进公开历史（与整局驱动的运行时历史同口径）。 */
export function recordAiHistory(turn: AiTurnState, action: Action, tp: number): AiTurnState {
  return {
    tpWeights: turn.tpWeights,
    history: [...turn.history, { actorId: action.actorId, kind: action.kind, tp }],
  };
}

interface Decision {
  ranked: RankedAction[];
  source: DecisionSource;
}

interface GameRuntime {
  /** 对局初始状态（供结果返回；GameState 不可变，旧引用不会被 commit 修改）。 */
  start: GameState;
  state: GameState;
  replay: ReplayLog;
  steps: AiStepRecord[];
  commits: number;
  decisions: number;
  fallbacks: number;
  maxDecisionMs: number;
  totalDecisionMs: number;
  llmLog: LlmTurnLog[];
  /** 每个 TP 的 LLM 生效权重（无 LLM 时为空）。 */
  tpWeights: Record<number, Weights>;
  /** 已为该 TP 尝试过 LLM（含无提供商）的标记，防止重复调用。 */
  llmTpHandled: Set<number>;
  /**
   * 公开动作历史（§27）：每次成功提交后追加 `{ actorId, kind, tp }`，
   * 供 `updateOrderBelief` 更新敌方 order 信念（只含公开字段，不含骰点/order）。
   */
  history: OrderHistoryAction[];
}

function deploymentScore(state: GameState, action: Action, params: RuleParams): number {
  if (!action.spec || action.spec.kind !== "deploy") return 0;
  const op = findOperative(state, action.actorId);
  if (!op) return 0;
  const to = action.spec.to;
  const selfBase = { position: to, baseRadius: op.baseRadius };
  const friends = state.operatives.filter((o) => o.team === op.team && o.deployed && o.id !== op.id);
  const enemies = state.operatives.filter((o) => o.team !== op.team && o.deployed);
  const minFriendGap = friends.length
    ? Math.min(...friends.map((f) => baseGap(selfBase, f)))
    : 12;
  const minEnemyGap = enemies.length ? Math.min(...enemies.map((e) => baseGap(selfBase, e))) : 0;
  const zone = state.dropZones[op.team] ?? [];
  const cx = zone.length > 0 ? zone.reduce((s, p) => s + p.x, 0) / zone.length : params.board.widthIn / 2;
  const cy = zone.length > 0 ? zone.reduce((s, p) => s + p.y, 0) / zone.length : params.board.depthIn / 2;
  const centerPenalty = distance(to, { x: cx, y: cy }) * 0.02;
  return minFriendGap * 0.7 + minEnemyGap * 0.15 - centerPenalty;
}

function rankDeployActions(state: GameState, actions: Action[], params: RuleParams): RankedAction[] {
  const ranked: RankedAction[] = actions.map((action) => {
    const value = deploymentScore(state, action, params);
    const score: ScoreBreakdown = { ...emptyScore(), position: value, total: value };
    return { action, score };
  });
  ranked.sort(
    (a, b) =>
      b.score.total - a.score.total ||
      (a.action.id < b.action.id ? -1 : a.action.id > b.action.id ? 1 : 0),
  );
  return ranked;
}

function edgePolicy(state: GameState): "top" | "bottom" | "left" | "right" {
  const team = state.initiative ?? state.activeTeam;
  const index = team ? state.teams.indexOf(team) : 0;
  return index <= 0 ? "top" : "bottom";
}

function weightsForTp(
  options: AiGameOptions,
  tpWeights: Record<number, Weights>,
  tp: number,
): Weights {
  return tpWeights[tp] ?? options.weightsByTp?.[tp] ?? options.weights ?? DEFAULT_WEIGHTS;
}

function decide(
  state: GameState,
  ctx: Context,
  options: AiGameOptions,
  tpWeights: Record<number, Weights>,
  history: readonly OrderHistoryAction[],
): Decision {
  const candidates = enumerateCandidates(state, ctx.params);
  const legal = legalActions(candidates, state, ctx);
  if (legal.length === 0) return { ranked: [], source: "fallback" };
  const perspective =
    options.perspective !== undefined && state.teams.includes(options.perspective)
      ? options.perspective
      : perspectiveTeam(state);

  // 非激活阶段（开局、部署、Strategy 流程）：默认走行为树，关闭后退回确定性兜底策略。
  const isFlowPhase =
    state.phase === "setup" ||
    state.phase === "deploy" ||
    (state.phase === "turning_point" && state.subPhase === "strategy");
  if (isFlowPhase) {
    if (options.behaviorTree !== false) {
      const obs = observe(state, perspective, legal, ctx.params, {
        history: { actions: history },
      });
      const bt = runBehaviorTree(obs);
      if (bt.handled) return { ranked: bt.ranked, source: "behavior_tree" };
    }

    if (state.phase === "setup") {
      const ranked: RankedAction[] = legal.map((action) => ({
        action,
        score: { ...emptyScore(), total: 0 },
      }));
      return { ranked, source: "fallback_policy" };
    }

    if (state.phase === "deploy") {
      const team = state.initiative ?? state.activeTeam;
      const zoneChosen = Object.keys(state.dropZones).length > 0;
      if (!zoneChosen && team) {
        const edge = edgePolicy(state);
        const preferred = legal.filter(
          (a) => a.spec?.kind === "choose_drop_zone" && a.spec.edge === edge,
        );
        const list = preferred.length > 0 ? preferred : legal;
        const ranked: RankedAction[] = list.map((action) => ({
          action,
          score: { ...emptyScore(), total: 0 },
        }));
        return { ranked, source: "fallback_policy" };
      }
      return { ranked: rankDeployActions(state, legal, ctx.params), source: "fallback_policy" };
    }
    // Strategy 阶段在 behaviorTree: false 时保持 M4 行为：交给效用评分（roll/choose/pass 均合法可选）。
  }

  // Turning Point（Firefight，以及关闭行为树时的 Strategy）：效用评分只读 Observation。
  const obs = observe(state, perspective, legal, ctx.params, { history: { actions: history } });
  const weights = weightsForTp(options, tpWeights, state.tp);
  const ranked = rankActions(obs, legal, weights);
  return { ranked, source: "utility" };
}

/** 极端兜底：候选为空或全部 commit 失败时，仍能沿阶段流走一步。 */
function fallbackAction(state: GameState, params: RuleParams): Action {
  if (state.phase === "setup") return startDeployment();
  if (state.phase === "deploy") {
    if (Object.keys(state.dropZones).length === 0) {
      const initiative = state.initiative;
      if (!initiative) throw new Error("部署阶段缺少 initiative，无法选部署区");
      return chooseDropZone(initiative, edgePolicy(state), params);
    }
    const team = state.activeTeam;
    if (!team) throw new Error("部署阶段缺少 activeTeam");
    const op = state.operatives.find((o) => o.team === team && !o.deployed);
    if (!op) throw new Error("部署阶段找不到未部署干员");
    const points = deploymentPositions(state, op, params);
    const to = points[0] ?? { x: params.board.widthIn / 2, y: params.dropZoneDepthIn / 2 };
    return deploy(op.id, to, `fallback:deploy:${op.id}`);
  }
  if (state.phase !== "turning_point") {
    throw new Error("game_end 阶段没有兜底动作");
  }
  if (state.subPhase === "strategy") {
    if (state.strategyStep === "roll") return rollInitiative();
    if (state.strategyStep === "decide") {
      const decider = state.initiativeDecider;
      if (!decider) throw new Error("策略阶段缺少 initiativeDecider");
      const other = otherTeam(state, decider);
      return chooseInitiative(decider, other ?? decider, params, `fallback:chooseInitiative:${decider}`);
    }
    const team = state.activeTeam ?? state.initiative;
    if (!team) throw new Error("gambit 轮次缺少行动方");
    return passGambit(team, `fallback:passGambit:${team}`);
  }
  if (state.pendingDevastatingOnslaught) {
    const team = state.pendingDevastatingOnslaught.team;
    return skipDevastatingOnslaught(team, `fallback:skipDevastatingOnslaught:${team}`);
  }
  if (state.pendingTiltingShields) {
    const team = state.pendingTiltingShields.turn;
    return declineTiltingShields(team, `fallback:declineTilting:${team}`);
  }
  if (state.pendingRollWindow) {
    const team = state.pendingRollWindow.turn;
    return passCommandReroll(team, `fallback:passReroll:${team}`);
  }
  if (state.pendingWrathOfVengeance) {
    const team = state.pendingWrathOfVengeance.team;
    return skipWrathOfVengeance(team, `fallback:skipWrath:${team}`);
  }
  if (state.pendingUnendingBloodshed) {
    const team = state.pendingUnendingBloodshed.team;
    return skipUnendingBloodshed(team, `fallback:skipUnending:${team}`);
  }
  if (state.guardWindow) {
    const team = state.guardWindow;
    return skipGuard(team, `fallback:skipGuard:${team}`);
  }
  if (state.pendingMove) {
    const op = findOperative(state, state.pendingMove.actorId);
    if (!op) throw new Error("pendingMove 找不到干员");
    return finishMove(op.id, op.position, `fallback:finishMove:${op.id}`);
  }
  if (state.counteracting && state.activeOperativeId) {
    const op = findOperative(state, state.activeOperativeId);
    if (!op) throw new Error("反制中找不到干员");
    return skipCounteract(op.team, `fallback:skipCounteract:${op.team}`);
  }
  if (state.activeOperativeId) {
    const op = findOperative(state, state.activeOperativeId);
    if (!op) throw new Error("激活中找不到干员");
    return endActivation(op.id, `fallback:endAct:${op.id}`);
  }
  const team = state.activeTeam;
  if (!team) throw new Error("火拼阶段缺少 activeTeam");
  if (isCounteractWindow(state, team)) {
    return skipCounteract(team, `fallback:skipCounteract:${team}`);
  }
  const ready = state.operatives.find(
    (o) =>
      o.team === team &&
      o.deployed &&
      o.activationState === "ready" &&
      o.woundsCurrent > 0,
  );
  if (ready) return setOrder(ready.id, "conceal", `fallback:order:${ready.id}`);
  return skipCounteract(team, `fallback:skipCounteract:${team}`);
}

/**
 * 兜底也必须过引擎唯一合法性闸门：先验兜底动作，失败时仅从正式候选的合法集合取一个。
 * 特别防止障碍场里按中心部署或原地 finishMove 绕过部署/路径校验。
 */
function legalFallbackAction(state: GameState, ctx: Context): Action {
  const action = fallbackAction(state, ctx.params);
  if (legalActions([action], state, ctx).length > 0) return action;
  const alternatives = legalActions(enumerateCandidates(state, ctx.params), state, ctx);
  const alternative = alternatives[0];
  if (alternative) return alternative;
  throw new Error(`AI 找不到合法动作（兜底动作 ${action.id} 未通过引擎校验）`);
}

function createRuntime(setup: OpenPlaySetup, params: RuleParams): GameRuntime {
  const start = createOpenPlayGame(setup);
  return {
    start,
    state: start,
    replay: createReplay(setup.seed, params.edition),
    steps: [],
    commits: 0,
    decisions: 0,
    fallbacks: 0,
    maxDecisionMs: 0,
    totalDecisionMs: 0,
    llmLog: [],
    tpWeights: {},
    llmTpHandled: new Set<number>(),
    history: [],
  };
}

function takeStep(
  runtime: GameRuntime,
  ctx: Context,
  options: AiGameOptions,
  params: RuleParams,
): void {
  const state = runtime.state;
  const t0 = performance.now();
  const decision = decide(state, ctx, options, runtime.tpWeights, runtime.history);
  const decisionMs = performance.now() - t0;
  runtime.decisions += 1;
  runtime.totalDecisionMs += decisionMs;
  if (decisionMs > runtime.maxDecisionMs) runtime.maxDecisionMs = decisionMs;

  let committed: ReturnType<typeof commit> | null = null;
  let chosen: RankedAction | null = null;
  for (const entry of decision.ranked) {
    const result = commit(state, entry.action, ctx);
    if (result.ok) {
      committed = result;
      chosen = entry;
      break;
    }
  }

  let source: DecisionSource = decision.source;
  if (!committed) {
    const action = legalFallbackAction(state, ctx);
    const result = commit(state, action, ctx);
    if (!result.ok) {
      throw new Error(
        `AI 兜底动作 ${action.id} 提交失败：${result.reason} / ${result.detail}`,
      );
    }
    committed = result;
    chosen = { action, score: { ...emptyScore(), total: 0 } };
    source = "fallback";
    runtime.fallbacks += 1;
  }

  const record: AiStepRecord = {
    seq: runtime.commits,
    tp: state.tp,
    phase: state.phase,
    subPhase: state.subPhase,
    team: state.activeTeam ?? state.initiative ?? state.initiativeDecider,
    actionId: chosen!.action.id,
    actionKind: chosen!.action.kind,
    source,
    decisionMs,
    totalScore: chosen!.score.total,
    resultHash: committed.hash,
  };
  runtime.steps.push(record);
  options.onStep?.(record, committed.state);
  runtime.state = committed.state;
  runtime.replay = appendStep(runtime.replay, committed.step);
  runtime.history.push({
    actorId: chosen!.action.actorId,
    kind: chosen!.action.kind,
    tp: record.tp,
  });
  runtime.commits += 1;
}

/**
 * 每个 TP 开场（Strategy roll 之前）调用一次 LLM 意图层。
 * 重复调用会标记该 TP 已处理；成功/失败都会把该 TP 生效权重交给效用评分，
 * 并在回放日志记录 `llmWeights[tp]`（失败时的默认权重也记录，便于复现）。
 */
async function prepareLlmIntent(
  runtime: GameRuntime,
  ctx: Context,
  options: AiGameOptions,
): Promise<void> {
  const state = runtime.state;
  if (
    state.phase !== "turning_point" ||
    state.subPhase !== "strategy" ||
    state.strategyStep !== "roll"
  ) {
    return;
  }
  const tp = state.tp;
  if (runtime.llmTpHandled.has(tp)) return;
  runtime.llmTpHandled.add(tp);
  const provider = options.llm;
  if (!provider) return;

  const perspective =
    options.llmPerspective && state.teams.includes(options.llmPerspective)
      ? options.llmPerspective
      : options.perspective && state.teams.includes(options.perspective)
        ? options.perspective
        : perspectiveTeam(state);
  const legal = legalActions(
    enumerateCandidates(state, ctx.params),
    state,
    ctx,
  );
  const obs = observe(state, perspective, legal, ctx.params, {
    history: { actions: runtime.history },
  });
  const t0 = performance.now();
  let result: IntentRequestResult;
  try {
    result = await requestTacticalIntent(provider, obs, {
      timeoutMs: options.llmTimeoutMs,
      maxAttempts: options.llmMaxAttempts,
    });
  } catch (error) {
    // 意图层任何意外异常都只降级为默认权重，绝不让 LLM 挂掉整局（N1）。
    result = {
      ok: false,
      intent: null,
      weights: {},
      fallback: true,
      reason: "provider_error",
      error: error instanceof Error ? error.message : String(error),
      attempts: 0,
    };
  }
  const elapsedMs = performance.now() - t0;
  const fallbackWeights = mergeWeights(options.weightsByTp?.[tp] ?? options.weights);
  const weights = result.ok && result.intent !== null ? mergeWeights(result.weights) : fallbackWeights;
  const entry: LlmTurnLog = {
    tp,
    team: perspective,
    intent: result.intent,
    weights,
    fallback: result.fallback,
    ...(result.reason ? { reason: result.reason } : {}),
    ...(result.error ? { error: result.error } : {}),
    attempts: result.attempts,
    provider: provider.name,
    elapsedMs,
  };
  runtime.llmLog.push(entry);
  runtime.tpWeights[tp] = weights;
  runtime.replay = recordWeights(runtime.replay, tp, weights);
}

function assertNotOverStepLimit(runtime: GameRuntime, maxSteps: number): void {
  if (runtime.commits >= maxSteps) {
    throw new Error(
      `AI 对局超过步数上限 ${maxSteps}（phase=${runtime.state.phase}, tp=${runtime.state.tp}），疑似死循环`,
    );
  }
}

function defaultMaxSteps(setup: OpenPlaySetup): number {
  // 全灭模式有大量无战场目标价值的防守/反击窗口，且实心障碍需要多步绕行；
  // 保留旧模式 5000 的行为与哈希，只提高全灭自动推演的安全上限。
  return setup.eliminationRules?.version === 1 ? 16000 : 5000;
}

function buildResult(runtime: GameRuntime): AiGameResult {
  return {
    start: runtime.start,
    state: runtime.state,
    replay: runtime.replay,
    steps: runtime.steps,
    commits: runtime.commits,
    decisions: runtime.decisions,
    fallbacks: runtime.fallbacks,
    llmFallbacks: runtime.llmLog.filter((entry) => entry.fallback).length,
    llmLog: runtime.llmLog,
    maxDecisionMs: runtime.maxDecisionMs,
    totalDecisionMs: runtime.totalDecisionMs,
    hash: stateHash(runtime.state),
  };
}

/**
 * AI 对 AI 自动跑完整局（同步离线入口，不调用 LLM；默认行为树 + 效用评分）。
 * 同种子 + 同选项 ⇒ 同动作序列 + 同终局哈希（N2）。需要 LLM 意图层请用 `runAiGameAsync`。
 */
export function runAiGame(setup: OpenPlaySetup, options: AiGameOptions = {}): AiGameResult {
  if (options.llm) {
    throw new Error("runAiGame 是同步离线入口；使用 LLM 意图层请调用 runAiGameAsync");
  }
  const params = setup.params ?? KT3_PARAMS;
  const runtime = createRuntime(setup, params);
  const ctx: Context = { params };
  const maxSteps = options.maxSteps ?? defaultMaxSteps(setup);

  while (runtime.state.phase !== "game_end") {
    assertNotOverStepLimit(runtime, maxSteps);
    takeStep(runtime, ctx, options, params);
  }
  return buildResult(runtime);
}

/**
 * 异步 AI 对局入口：在同步循环基础上，每个 TP 开场等待 LLM 意图（可配置超时/重试）。
 * 不传 `options.llm` 时与 `runAiGame` 完全等价（不联网，N1）。
 */
export async function runAiGameAsync(
  setup: OpenPlaySetup,
  options: AiGameOptions = {},
): Promise<AiGameResult> {
  const params = setup.params ?? KT3_PARAMS;
  const runtime = createRuntime(setup, params);
  const ctx: Context = { params };
  const maxSteps = options.maxSteps ?? defaultMaxSteps(setup);

  while (runtime.state.phase !== "game_end") {
    assertNotOverStepLimit(runtime, maxSteps);
    await prepareLlmIntent(runtime, ctx, options);
    takeStep(runtime, ctx, options, params);
  }
  return buildResult(runtime);
}
