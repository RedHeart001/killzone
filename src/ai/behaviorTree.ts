import { baseGap, distance } from "../geometry";
import type { Action, Point } from "../engine/types";
import type { Observation } from "./observation";
import { emptyScore, type RankedAction } from "./utility";

/**
 * 行为树（M5，v4 §4.5）。
 *
 * 负责「回合开场 / 一次性决策」——开局、选部署区、部署落点与 Strategy 阶段的流程动作：
 * 这些阶段没有可连续打分的动作序列，且部署阶段只能看到对方已经公开的落点。
 * 所有叶子只能从 `obs.legalActions`（引擎过滤后的合法动作）里挑，自身不改状态、不碰 rng。
 * Turning Point 的 Firefight 动作仍交给效用评分（`utility.ts`）。
 *
 * 节点返回值约定：返回 `BehaviorTreeResult` 表示成功（至少有一个候选动作），
 * 返回 `null` 表示该分支不适用，由父选择器继续尝试下一个分支。
 */
export interface BehaviorTreeContext {
  obs: Observation;
}

export interface BehaviorTreeResult {
  /** 命中的分支名（供日志/测试定位）。 */
  branch: string;
  /** 按行为树策略排序的候选动作；第一个为首选动作。 */
  ranked: RankedAction[];
}

export interface BehaviorTreeNode {
  readonly name: string;
  tick(ctx: BehaviorTreeContext): BehaviorTreeResult | null;
}

function compareActionIds(a: Action, b: Action): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function rankBy(
  actions: Action[],
  valueOf: (action: Action) => number,
  scoreField?: (action: Action) => Partial<ReturnType<typeof emptyScore>>,
): RankedAction[] {
  const ranked = actions.map((action) => {
    const value = valueOf(action);
    const fields = scoreField?.(action);
    const score = { ...emptyScore(), ...(fields ?? {}), total: value };
    return { action, score };
  });
  ranked.sort((a, b) => b.score.total - a.score.total || compareActionIds(a.action, b.action));
  return ranked;
}

function legalOfKind(obs: Observation, kind: Action["kind"]): Action[] {
  return obs.legalActions.filter((action) => action.kind === kind);
}

function leaf(
  name: string,
  branch: string,
  tickLeaf: (obs: Observation) => RankedAction[] | null,
): BehaviorTreeNode {
  return {
    name,
    tick({ obs }) {
      const ranked = tickLeaf(obs);
      if (!ranked || ranked.length === 0) return null;
      return { branch, ranked };
    },
  };
}

export function selectorNode(name: string, children: BehaviorTreeNode[]): BehaviorTreeNode {
  return {
    name,
    tick(ctx) {
      for (const child of children) {
        const result = child.tick(ctx);
        if (result !== null) return result;
      }
      return null;
    },
  };
}

/** 开局：setup 阶段唯一合法动作 start_deployment。 */
const startDeploymentLeaf = leaf("setup.start_deployment", "setup.start_deployment", (obs) => {
  if (obs.phase !== "setup") return null;
  const actions = legalOfKind(obs, "start_deployment");
  if (actions.length === 0) return null;
  return rankBy(actions, () => 0);
});

/** 选部署区：开放对战里 initiative 方按阵营顺序确定选 top / bottom（确定性且不依赖隐藏信息）。 */
const chooseDropZoneLeaf = leaf("deploy.choose_edge", "deploy.choose_edge", (obs) => {
  if (obs.phase !== "deploy" || Object.keys(obs.dropZones).length > 0) return null;
  const actions = legalOfKind(obs, "choose_drop_zone");
  if (actions.length === 0) return null;
  const team = obs.initiative ?? obs.activeTeam;
  const index = team ? obs.teams.indexOf(team) : 0;
  const preferredEdge = index <= 0 ? "top" : "bottom";
  return rankBy(
    actions,
    (action) => (action.spec?.kind === "choose_drop_zone" && action.spec.edge === preferredEdge ? 1 : 0),
  );
});

/**
 * 部署落点：与已部署友军拉开、避开对方已经公开的落点、留在部署区中心附近。
 * 只读取 `obs.enemyOperatives` 中 `deployed === true` 的公开位置，不偷看未部署棋子。
 */
const deployLeaf = leaf("deploy.place", "deploy.place", (obs) => {
  if (obs.phase !== "deploy" || Object.keys(obs.dropZones).length === 0) return null;
  const actions = legalOfKind(obs, "deploy");
  if (actions.length === 0) return null;

  const scoreDeploy = (action: Action): number => {
    if (!action.spec || action.spec.kind !== "deploy") return -1e9;
    const actor = obs.myOperatives.find((o) => o.id === action.actorId);
    if (!actor) return -1e9;
    const to = action.spec.to;
    const selfBase = { position: to, baseRadius: actor.baseRadius };
    const friends = obs.myOperatives.filter(
      (o) => o.deployed && o.woundsCurrent > 0 && o.id !== actor.id,
    );
    const enemies = obs.enemyOperatives.filter((o) => o.deployed && o.woundsCurrent > 0);
    const minFriendGap = friends.length
      ? Math.min(...friends.map((f) => baseGap(selfBase, f)))
      : 12;
    const minEnemyGap = enemies.length
      ? Math.min(...enemies.map((e) => baseGap(selfBase, e)))
      : 0;
    const zone = obs.dropZones[actor.team] ?? [];
    const center: Point =
      zone.length > 0
        ? {
            x: zone.reduce((sum, p) => sum + p.x, 0) / zone.length,
            y: zone.reduce((sum, p) => sum + p.y, 0) / zone.length,
          }
        : { x: obs.params.board.widthIn / 2, y: obs.params.board.depthIn / 2 };
    const centerPenalty = distance(to, center) * 0.02;
    return minFriendGap * 0.7 + minEnemyGap * 0.15 - centerPenalty;
  };

  return rankBy(actions, scoreDeploy, (action) => ({
    position: scoreDeploy(action),
  }));
});

/** Strategy roll：流程动作 roll_initiative（真正掷骰由引擎 commit 完成）。 */
const rollInitiativeLeaf = leaf("strategy.roll", "strategy.roll", (obs) => {
  if (obs.phase !== "turning_point" || obs.subPhase !== "strategy" || obs.strategyStep !== "roll") {
    return null;
  }
  const actions = legalOfKind(obs, "roll_initiative");
  if (actions.length === 0) return null;
  return rankBy(actions, () => 0);
});

/**
 * Strategy decide：按公开 CP 发放规则（[LR] p.1）挑对己方 CP 收益更高的归属。
 * TP1 双方同额 → 选自己（平局确定性）；TP2+ 让出 initiative 可得 +2 而非 +1。
 */
const chooseInitiativeLeaf = leaf("strategy.decide", "strategy.decide", (obs) => {
  if (obs.phase !== "turning_point" || obs.subPhase !== "strategy" || obs.strategyStep !== "decide") {
    return null;
  }
  const actions = legalOfKind(obs, "choose_initiative");
  if (actions.length === 0) return null;
  const gainOf = (action: Action): number => {
    if (!action.spec || action.spec.kind !== "choose_initiative") return 0;
    if (obs.tp === 1) return obs.params.firstStrategyPhaseCp;
    return action.spec.chosenTeam === obs.perspective
      ? obs.params.laterStrategyPhaseCp.withInitiative
      : obs.params.laterStrategyPhaseCp.withoutInitiative;
  };
  return rankBy(
    actions,
    (action) => {
      const chosen =
        action.spec?.kind === "choose_initiative" ? action.spec.chosenTeam : action.actorId;
      const selfTieBreak = chosen === obs.perspective ? 0.000001 : 0;
      return gainOf(action) + selfTieBreak;
    },
    (action) => ({ cp: gainOf(action) }),
  );
});

/** Strategy gambits：无 ploy 数据时固定 pass（候选枚举只产生 pass_gambit）。 */
const passGambitLeaf = leaf("strategy.gambit", "strategy.gambit", (obs) => {
  if (obs.phase !== "turning_point" || obs.subPhase !== "strategy" || obs.strategyStep !== "gambits") {
    return null;
  }
  const actions = legalOfKind(obs, "pass_gambit");
  if (actions.length === 0) return null;
  return rankBy(actions, () => 0);
});

/** 根选择器：按阶段顺序尝试非激活阶段分支；Firefight 不归行为树管（返回 handled: false）。 */
const rootNode: BehaviorTreeNode = selectorNode("root", [
  startDeploymentLeaf,
  chooseDropZoneLeaf,
  deployLeaf,
  rollInitiativeLeaf,
  chooseInitiativeLeaf,
  passGambitLeaf,
]);

export interface RunBehaviorTreeResult extends BehaviorTreeResult {
  handled: boolean;
}

/**
 * 运行行为树。只读 `obs.legalActions`，不修改任何状态。
 * 不适用（Firefight 等）时返回 `{ handled: false, branch: "none", ranked: [] }`。
 */
export function runBehaviorTree(obs: Observation): RunBehaviorTreeResult {
  const result = rootNode.tick({ obs });
  if (result === null) return { handled: false, branch: "none", ranked: [] };
  return { handled: true, ...result };
}

/** 供测试/调试：当前行为树根节点名与已覆盖阶段分支。 */
export const BEHAVIOR_TREE_BRANCHES = [
  "setup.start_deployment",
  "deploy.choose_edge",
  "deploy.place",
  "strategy.roll",
  "strategy.decide",
  "strategy.gambit",
] as const;
