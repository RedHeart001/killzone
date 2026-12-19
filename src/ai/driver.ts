import { performance } from "node:perf_hooks";
import { baseGap, distance } from "../geometry";
import {
  chooseDropZone,
  chooseInitiative,
  deploy,
  endActivation,
  finishMove,
  passGambit,
  rollInitiative,
  setOrder,
  skipCounteract,
  skipGuard,
  startDeployment,
} from "../engine/actions";
import { stateHash } from "../engine/canonical";
import { commit, findOperative, isCounteractWindow, legalActions, otherTeam } from "../engine/engine";
import { KT3_PARAMS, type RuleParams } from "../engine/params";
import { appendStep, createReplay } from "../engine/replay";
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
import { deploymentPositions, enumerateCandidates } from "./candidates";
import { observe, perspectiveTeam } from "./observation";
import {
  DEFAULT_WEIGHTS,
  emptyScore,
  rankActions,
  type RankedAction,
  type ScoreBreakdown,
} from "./utility";

/**
 * AI 决策驱动（M4）：决策 → 执行 → 重新枚举 → 再决策，直到 game_end。
 *
 * 关键保证：
 * - 每次只能从引擎枚举并过滤后的合法动作里挑；若极端情况下候选为空，走确定性兜底；
 * - 评分层只拿 Observation（无敌方 order、无骰点/种子），不预览 commit；
 * - 行动/部署/策略阶段的非效用决策（部署位、选边、roll、gambit）走确定性兜底策略，
 *   不依赖行为树或 LLM（N1）；M5 会用行为树替换这一层；
 * - 步数硬上限防止死循环；回放每一步都带 ActionSpec，可整局重放（N2）。
 */

export type DecisionSource = "utility" | "fallback_policy" | "fallback";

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

export interface AiGameOptions {
  /** 覆盖默认效用权重（M5 的 LLM 权重也可从这里注入）。 */
  weights?: Weights;
  /** 按 TP 覆盖权重（键为 TP 序号）。 */
  weightsByTp?: Record<number, Weights>;
  /** 关闭行为树/LLM 时仍能完赛（N1）；M4 的部署/策略兜底策略始终可用。 */
  behaviorTree?: boolean;
  /** 步数上限，默认 5000；超过即抛错以暴露死循环。 */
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
  fallbacks: number;
  maxDecisionMs: number;
  totalDecisionMs: number;
  hash: string;
}

interface Decision {
  ranked: RankedAction[];
  source: DecisionSource;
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

function decide(state: GameState, ctx: Context, options: AiGameOptions): Decision {
  const candidates = enumerateCandidates(state, ctx.params);
  const legal = legalActions(candidates, state, ctx);
  if (legal.length === 0) return { ranked: [], source: "fallback" };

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

  // turning_point：策略与火拼交给效用评分；评分只读 Observation。
  const perspective = perspectiveTeam(state);
  const obs = observe(state, perspective, legal, ctx.params);
  const weights = options.weightsByTp?.[state.tp] ?? options.weights ?? DEFAULT_WEIGHTS;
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
 * AI 对 AI 自动跑完整局（默认从 setup 开始，直到 game_end）。
 * 同种子 + 同选项 ⇒ 同动作序列 + 同终局哈希（N2）。
 */
export function runAiGame(setup: OpenPlaySetup, options: AiGameOptions = {}): AiGameResult {
  const params = setup.params ?? KT3_PARAMS;
  const start = createOpenPlayGame(setup);
  let state = start;
  let replay = createReplay(setup.seed, params.edition);
  const ctx: Context = { params };
  const records: AiStepRecord[] = [];
  const maxSteps = options.maxSteps ?? 5000;
  let commits = 0;
  let decisions = 0;
  let fallbacks = 0;
  let maxDecisionMs = 0;
  let totalDecisionMs = 0;

  while (state.phase !== "game_end") {
    if (commits >= maxSteps) {
      throw new Error(`AI 对局超过步数上限 ${maxSteps}（phase=${state.phase}, tp=${state.tp}），疑似死循环`);
    }
    const t0 = performance.now();
    const decision = decide(state, ctx, options);
    const decisionMs = performance.now() - t0;
    decisions += 1;
    totalDecisionMs += decisionMs;
    if (decisionMs > maxDecisionMs) maxDecisionMs = decisionMs;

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
      const action = fallbackAction(state, params);
      const result = commit(state, action, ctx);
      if (!result.ok) {
        throw new Error(
          `AI 兜底动作 ${action.id} 提交失败：${result.reason} / ${result.detail}`,
        );
      }
      committed = result;
      chosen = { action, score: { ...emptyScore(), total: 0 } };
      source = "fallback";
      fallbacks += 1;
    }

    const record: AiStepRecord = {
      seq: commits,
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
    records.push(record);
    options.onStep?.(record, committed.state);
    state = committed.state;
    replay = appendStep(replay, committed.step);
    commits += 1;
  }

  return {
    start,
    state,
    replay,
    steps: records,
    commits,
    decisions,
    fallbacks,
    maxDecisionMs,
    totalDecisionMs,
    hash: stateHash(state),
  };
}
