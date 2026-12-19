import { hashJson } from "../engine/canonical";
import type { RuleParams } from "../engine/params";
import type {
  AccessPointFeature,
  Action,
  ActionKind,
  ActivationState,
  AplPenalty,
  CpEvent,
  GameMode,
  GameState,
  ObjectiveState,
  Operative,
  Order,
  Phase,
  Point,
  StrategyStep,
  TeamId,
  TeleportPadFeature,
  TerrainFeature,
  TurningPointPhase,
  Weapon,
} from "../engine/types";

/** 敌方 order 的信念分布（两项之和为 1）。 */
export interface EnemyOrderBelief {
  engage: number;
  conceal: number;
}

/**
 * AI 观测层（v4 §4.5「不完全信息：AI 不能读完整状态」）。
 *
 * 引擎给 AI 的不是 GameState，而是一份显式裁剪过的 Observation：
 * - 己方干员完整可见（order、AP 台账、武器使用记录等）；
 * - 敌方只给公开信息（位置、伤口、SAVE、武器数据卡、expended/on guard 标记），
 *   **不含 order**，order 用 `enemyOrderBelief` 的概率分布代替；
 * - 不含 `rng.seed` / `rng.drawn` / 任何骰点，只给一个不可逆的种子承诺哈希；
 * - 合法动作由引擎枚举后放进 `legalActions`，AI 只能从这里面挑。
 *
 * 设计纪律：`observe` 之外任何评分/决策函数只接收 Observation，
 * 不接触 GameState，也不 import rng.ts（避免「偷看骰子」在 API 形状上成为可能）。
 */
export interface OperativeView {
  id: string;
  team: TeamId;
  position: Point;
  baseRadius: number;
  moveIn: number;
  aplBase: number;
  save: number;
  woundsMax: number;
  woundsCurrent: number;
  weapons: Weapon[];
  order: Order;
  statuses: string[];
  onGuard: boolean;
  activationState: ActivationState;
  activationStarted: boolean;
  aplSpent: number;
  actionsUsed: ActionKind[];
  weaponsUsed: string[];
  weaponUses: Record<string, number>;
  repeatExceptions: ActionKind[];
  keywords: string[];
  breachAtReducedCost: boolean;
  teleportedThisActivation: boolean;
  counteractedThisTp: boolean;
  cannotCounteractThisTp: boolean;
  cannotRetaliate: boolean;
  stunTurns: number;
  aplPenalties: AplPenalty[];
  deployed: boolean;
}

/**
 * 敌方公开视图。刻意不包含 order、activationStarted、aplSpent、actionsUsed、
 * weaponsUsed、weaponUses、repeatExceptions、aplPenalties、stunTurns。
 */
export interface EnemyView {
  id: string;
  team: TeamId;
  position: Point;
  baseRadius: number;
  moveIn: number;
  aplBase: number;
  save: number;
  woundsMax: number;
  woundsCurrent: number;
  weapons: Weapon[];
  statuses: string[];
  onGuard: boolean;
  activationState: ActivationState;
  deployed: boolean;
  counteractedThisTp: boolean;
  cannotCounteractThisTp: boolean;
  cannotRetaliate: boolean;
}

export interface ObjectiveView {
  id: string;
  kind: ObjectiveState["kind"];
  zone: Point[];
  controller: TeamId | null;
  controlledTps: Record<TeamId, number>;
}

export interface Observation {
  perspective: TeamId;
  mode: GameMode;
  phase: Phase;
  tp: number;
  subPhase: TurningPointPhase | null;
  strategyStep: StrategyStep | null;
  teams: TeamId[];
  initiative: TeamId | null;
  activeTeam: TeamId | null;
  activeOperativeId: string | null;
  counteracting: boolean;
  guardWindow: TeamId | null;
  guardInterruptUsed: boolean;
  pendingMove: GameState["pendingMove"];
  myOperatives: OperativeView[];
  enemyOperatives: EnemyView[];
  enemyOrderBelief: Record<string, EnemyOrderBelief>;
  objectives: ObjectiveView[];
  vp: Record<TeamId, number>;
  cp: Record<TeamId, number>;
  cpLedger: CpEvent[];
  casualties: string[];
  dropZones: Record<TeamId, Point[]>;
  terrain: TerrainFeature[];
  accessPoints: AccessPointFeature[];
  teleportPads: TeleportPadFeature[];
  params: RuleParams;
  legalActions: Action[];
  /** 对随机种子的不可逆承诺；不是种子本身，无法反推骰点。 */
  rngCommitment: string;
}

function clonePoint(p: Point): Point {
  return { x: p.x, y: p.y };
}

function cloneWeapon(w: Weapon): Weapon {
  return { ...w, rules: w.rules.map((r) => ({ ...r })) };
}

function cloneWeapons(list: Weapon[]): Weapon[] {
  return list.map(cloneWeapon);
}

function clonePoints(poly: Point[]): Point[] {
  return poly.map(clonePoint);
}

function cloneTerrain(t: TerrainFeature[]): TerrainFeature[] {
  return t.map((f) => ({ ...f, outline: clonePoints(f.outline) }));
}

function cloneAccessPoints(list: AccessPointFeature[]): AccessPointFeature[] {
  return list.map((ap) => ({
    ...ap,
    accessPoint: { a: clonePoint(ap.accessPoint.a), b: clonePoint(ap.accessPoint.b) },
    ...(ap.sideWalls
      ? { sideWalls: ap.sideWalls.map((s) => ({ a: clonePoint(s.a), b: clonePoint(s.b) })) }
      : {}),
  }));
}

function cloneTeleportPads(list: TeleportPadFeature[]): TeleportPadFeature[] {
  return list.map((p) => ({ ...p, position: clonePoint(p.position) }));
}

function operativeView(op: Operative): OperativeView {
  return {
    id: op.id,
    team: op.team,
    position: clonePoint(op.position),
    baseRadius: op.baseRadius,
    moveIn: op.moveIn,
    aplBase: op.aplBase,
    save: op.save,
    woundsMax: op.woundsMax,
    woundsCurrent: op.woundsCurrent,
    weapons: cloneWeapons(op.weapons),
    order: op.order ?? "conceal",
    statuses: [...op.statuses],
    onGuard: op.onGuard,
    activationState: op.activationState,
    activationStarted: op.activationStarted,
    aplSpent: op.aplSpent,
    actionsUsed: [...op.actionsUsed],
    weaponsUsed: [...op.weaponsUsed],
    weaponUses: { ...op.weaponUses },
    repeatExceptions: [...op.repeatExceptions],
    keywords: [...op.keywords],
    breachAtReducedCost: op.breachAtReducedCost,
    teleportedThisActivation: op.teleportedThisActivation,
    counteractedThisTp: op.counteractedThisTp,
    cannotCounteractThisTp: op.cannotCounteractThisTp,
    cannotRetaliate: op.cannotRetaliate,
    stunTurns: op.stunTurns,
    aplPenalties: op.aplPenalties.map((p) => ({ ...p })),
    deployed: op.deployed,
  };
}

function enemyView(op: Operative): EnemyView {
  return {
    id: op.id,
    team: op.team,
    position: clonePoint(op.position),
    baseRadius: op.baseRadius,
    moveIn: op.moveIn,
    aplBase: op.aplBase,
    save: op.save,
    woundsMax: op.woundsMax,
    woundsCurrent: op.woundsCurrent,
    weapons: cloneWeapons(op.weapons),
    statuses: [...op.statuses],
    onGuard: op.onGuard,
    activationState: op.activationState,
    deployed: op.deployed,
    counteractedThisTp: op.counteractedThisTp,
    cannotCounteractThisTp: op.cannotCounteractThisTp,
    cannotRetaliate: op.cannotRetaliate,
  };
}

/**
 * 信念初始化：不读敌方 order，只给先验与公开的 on guard 标记。
 * M4 不做历史学习；`updateOrderBelief` 的接口留给 M5。
 */
function initialBeliefs(enemies: EnemyView[]): Record<string, EnemyOrderBelief> {
  const out: Record<string, EnemyOrderBelief> = {};
  for (const e of enemies) {
    if (e.onGuard) out[e.id] = { engage: 0.9, conceal: 0.1 };
    else out[e.id] = { engage: 0.5, conceal: 0.5 };
  }
  return out;
}

/**
 * 从完整状态构造 AI 观测（引擎侧入口，AI 评分函数拿不到 GameState）。
 * 公开规则参数 params 由调用方传入并随观测交给评分层。
 */
export function observe(
  state: GameState,
  perspective: TeamId,
  legalActions: Action[],
  params: RuleParams,
): Observation {
  if (!state.teams.includes(perspective)) {
    throw new Error(`未知观测视角 ${perspective}（本局阵营：${state.teams.join(", ")}）`);
  }
  const mine: OperativeView[] = [];
  const enemies: EnemyView[] = [];
  for (const op of state.operatives) {
    if (op.team === perspective) mine.push(operativeView(op));
    else enemies.push(enemyView(op));
  }
  const objectives: ObjectiveView[] = state.objectives.map((o) => ({
    id: o.id,
    kind: o.kind,
    zone: clonePoints(o.zone),
    controller: o.controller,
    controlledTps: { ...o.controlledTps },
  }));
  const dropZones: Record<TeamId, Point[]> = {};
  for (const [team, zone] of Object.entries(state.dropZones)) dropZones[team] = clonePoints(zone);

  const obs: Observation = {
    perspective,
    mode: state.mode,
    phase: state.phase,
    tp: state.tp,
    subPhase: state.subPhase,
    strategyStep: state.strategyStep,
    teams: [...state.teams],
    initiative: state.initiative,
    activeTeam: state.activeTeam,
    activeOperativeId: state.activeOperativeId,
    counteracting: state.counteracting,
    guardWindow: state.guardWindow,
    guardInterruptUsed: state.guardInterruptUsed,
    pendingMove: state.pendingMove ? { ...state.pendingMove } : null,
    myOperatives: mine,
    enemyOperatives: enemies,
    enemyOrderBelief: initialBeliefs(enemies),
    objectives,
    vp: { ...state.vp },
    cp: { ...state.cp },
    cpLedger: state.cpLedger.map((e) => ({ ...e })),
    casualties: [...state.casualties],
    dropZones,
    terrain: cloneTerrain(state.terrain),
    accessPoints: cloneAccessPoints(state.accessPoints),
    teleportPads: cloneTeleportPads(state.teleportPads),
    params,
    legalActions: [...legalActions],
    rngCommitment: hashJson({ rngSeed: state.rng.seed }),
  };
  assertObservationSafe(obs, state);
  return obs;
}

const FORBIDDEN_ENEMY_KEYS = [
  "order",
  "activationStarted",
  "aplSpent",
  "actionsUsed",
  "weaponsUsed",
  "weaponUses",
  "repeatExceptions",
  "aplPenalties",
  "stunTurns",
  "breachAtReducedCost",
  "teleportedThisActivation",
] as const;

/** 观测任意层级都不得出现的随机性/骰子字段（`rngCommitment` 不在此列）。 */
const FORBIDDEN_RANDOMNESS_KEYS = [
  "seed",
  "rng",
  "rngSeed",
  "rngState",
  "drawn",
  "rngDraws",
  "dice",
  "diceRolls",
  "rolls",
  "rollResults",
] as const;

function findForbiddenKey(value: unknown, forbidden: ReadonlySet<string>, path: string): string | null {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = findForbiddenKey(value[i], forbidden, `${path}[${i}]`);
      if (found !== null) return found;
    }
    return null;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (forbidden.has(key)) return `${path}.${key}`;
      const found = findForbiddenKey(child, forbidden, `${path}.${key}`);
      if (found !== null) return found;
    }
  }
  return null;
}

/**
 * 运行时防泄漏断言（M4 建立，M5 强化）：敌方视图不得出现 order/隐藏台账；
 * 观测任意层级不得带 seed/rng/骰子字段，也不得包含随机种子原文。
 */
export function assertObservationSafe(obs: Observation, state?: GameState): void {
  if (obs === null || typeof obs !== "object") throw new Error("Observation 必须是对象");
  const raw = obs as unknown as Record<string, unknown>;
  if ("rng" in raw) throw new Error("Observation 不能包含 rng 状态");
  if ("seed" in raw) throw new Error("Observation 不能包含 seed 字段");
  const randomnessPath = findForbiddenKey(
    obs,
    new Set<string>(FORBIDDEN_RANDOMNESS_KEYS),
    "observation",
  );
  if (randomnessPath !== null) {
    throw new Error(`Observation 泄漏了随机性/骰子字段 ${randomnessPath}`);
  }
  if (!Array.isArray(obs.enemyOperatives)) {
    throw new Error("Observation.enemyOperatives 必须是数组");
  }
  for (const enemy of obs.enemyOperatives) {
    const e = enemy as unknown as Record<string, unknown>;
    for (const key of FORBIDDEN_ENEMY_KEYS) {
      if (key in e) throw new Error(`敌方视图 ${enemy.id} 泄漏了隐藏字段 ${key}`);
    }
    const hiddenPath = findForbiddenKey(
      enemy,
      new Set<string>(FORBIDDEN_ENEMY_KEYS),
      `enemyOperatives.${enemy.id}`,
    );
    if (hiddenPath !== null) {
      throw new Error(`敌方视图 ${enemy.id} 泄漏了隐藏字段（${hiddenPath}）`);
    }
  }
  if (state && typeof state.rng.seed === "string" && state.rng.seed.length >= 4) {
    if (JSON.stringify(obs).includes(state.rng.seed)) {
      throw new Error("Observation 泄漏了随机种子原文");
    }
  }
  if (obs.params === undefined || obs.params === null) throw new Error("Observation 缺少规则参数");
  if (typeof obs.rngCommitment !== "string" || obs.rngCommitment.length === 0) {
    throw new Error("Observation 缺少 rngCommitment");
  }
}

/**
 * 对方中心视角：给 AI 提供当前应决策的阵营。流程动作优先取 initiativeDecider，
 * 再取 activeTeam / initiative。
 */
export function perspectiveTeam(state: GameState): TeamId {
  if (state.initiativeDecider && state.teams.includes(state.initiativeDecider)) {
    return state.initiativeDecider;
  }
  if (state.activeTeam && state.teams.includes(state.activeTeam)) return state.activeTeam;
  if (state.initiative && state.teams.includes(state.initiative)) return state.initiative;
  const first = state.teams[0];
  if (!first) throw new Error("对局没有阵营");
  return first;
}

/** 阵营的敌方阵营（两人对局）。 */
export function opponentOf(obs: Observation, team: TeamId): TeamId {
  const other = obs.teams.find((t) => t !== team);
  if (!other) throw new Error("对局必须有两方阵营");
  return other;
}

/** 观测中仍在场的干员计数辅助。 */
export function aliveCount(views: { woundsCurrent: number; deployed?: boolean }[]): number {
  return views.filter((v) => v.woundsCurrent > 0 && (v.deployed === undefined || v.deployed)).length;
}
