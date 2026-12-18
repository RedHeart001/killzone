import { KT3_PARAMS, type RuleParams } from "../src/engine/params";
import type {
  ActionKind,
  Context,
  GameState,
  ObjectiveState,
  Operative,
  Point,
  TerrainFeature,
  Weapon,
} from "../src/engine/types";

/** 夹具默认武器：Legionary Warrior 的 Boltgun 与 Chainsword（[LG] p.3）。 */
export const TEST_BOLTGUN: Weapon = {
  id: "boltgun",
  name: "Boltgun",
  kind: "ranged",
  atk: 4,
  hit: 3,
  dmgNormal: 3,
  dmgCrit: 4,
  rangeIn: null,
  rules: [],
};

export const TEST_CHAINSWORD: Weapon = {
  id: "chainsword",
  name: "Chainsword",
  kind: "melee",
  atk: 5,
  hit: 3,
  dmgNormal: 4,
  dmgCrit: 5,
  rangeIn: null,
  rules: [],
};

/**
 * 测试场景。干员属性取自 Legionaries 数据卡（rules-notes §8，[LG] p.1–3）：
 * APL 3、MOVE 6"、SAVE 3+、WOUNDS 14–15。
 *
 * 仍然属于**夹具**而非规则事实的只有一项：baseRadius。基座直径要查套件数据表，
 * 本次没读，所以统一用 1"，凡涉及基座尺寸的断言都只验证几何本身。
 */

export const PARAMS: RuleParams = KT3_PARAMS;
export const ctx: Context = { params: KT3_PARAMS };

const BOARD = KT3_PARAMS.board;
const DROP = KT3_PARAMS.dropZoneDepthIn;

/** 甲方 drop zone：贴自己那条边 3" 宽。[LR] p.1 */
export const ALPHA_DROP: Point[] = [
  { x: 0, y: 0 },
  { x: BOARD.widthIn, y: 0 },
  { x: BOARD.widthIn, y: DROP },
  { x: 0, y: DROP },
];

/** 乙方 drop zone：棋盘对边。 */
export const BETA_DROP: Point[] = [
  { x: 0, y: BOARD.depthIn - DROP },
  { x: BOARD.widthIn, y: BOARD.depthIn - DROP },
  { x: BOARD.widthIn, y: BOARD.depthIn },
  { x: 0, y: BOARD.depthIn },
];

/** 中央 objective 区（任务包数据，这里用示意多边形）。 */
export const CENTER_ZONE: Point[] = [
  { x: 12, y: 9 },
  { x: 18, y: 9 },
  { x: 18, y: 13 },
  { x: 12, y: 13 },
];

function op(
  id: string,
  team: string,
  position: Point,
  over: Partial<Operative> = {},
): Operative {
  return {
    id,
    team,
    deployed: false,
    position,
    baseRadius: 1, // 夹具值，见文件头说明
    weapons: [TEST_BOLTGUN, TEST_CHAINSWORD],
    weaponsUsed: [],
    weaponUses: {},
    moveIn: 6, // [LG] p.1–3
    aplBase: 3, // [LG] p.1–3
    save: 3, // 3+ [LG] p.1–3
    woundsMax: 14, // [LG] p.2–3
    woundsCurrent: 14,
    aplSpent: 0,
    actionsUsed: new Set<ActionKind>(),
    repeatExceptions: new Set<ActionKind>(),
    activationState: "ready",
    activationStarted: false,
    order: null,
    statuses: new Set<string>(),
    stunTurns: 0,
    counteractedThisTp: false,
    counteractAnyOrder: false,
    keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"],
    breachAtReducedCost: false,
    teleportedThisActivation: false,
    aplPenalties: [],
    onGuard: false,
    cannotCounteractThisTp: false,
    cannotRetaliate: false,
    ...over,
  };
}

/** 尚未部署：双方都在棋盘外；默认由 alpha 先部署（直接用 deploy 用例时）。 */
export function makeState(over: Partial<GameState> = {}): GameState {
  return {
    edition: KT3_PARAMS.edition,
    mode: "mission",
    teams: ["alpha", "beta"],
    phase: "deploy",
    tp: 0,
    subPhase: null,
    strategyStep: null,
    initiative: "alpha",
    activeTeam: "alpha",
    initiativeDecider: null,
    activeOperativeId: null,
    counteracting: false,
    pendingMove: null,
    guardWindow: null,
    guardInterruptUsed: false,
    gambitPassed: { alpha: false, beta: false },
    gambitsUsed: { alpha: [], beta: [] },
    dropZones: { alpha: ALPHA_DROP, beta: BETA_DROP },
    operatives: [
      op("a1", "alpha", { x: -5, y: -5 }),
      op("a2", "alpha", { x: -8, y: -5 }),
      op("b1", "beta", { x: -5, y: BOARD.depthIn + 5 }),
      op("b2", "beta", { x: -8, y: BOARD.depthIn + 5 }),
    ],
    objectives: [objective("center", CENTER_ZONE)],
    casualties: [],
    terrain: [],
    accessPoints: [],
    teleportPads: [],
    result: null,
    vp: { alpha: 0, beta: 0 },
    vpLedger: [],
    cp: { alpha: KT3_PARAMS.startCp, beta: KT3_PARAMS.startCp },
    cpLedger: [],
    rng: { seed: "seed-for-tests", drawn: 0 },
    ...over,
  };
}

/**
 * 已部署完毕、进入第一个 Turning Point 的 Firefight 场景。
 * 默认 a1 是当前激活中的干员（order 已选定、AP 台账已开），alpha 回合；
 * a2/b1/b2 已部署但处于 ready 未激活，用于验证激活闸门与交替。
 */
export function makeDeployedState(over: Partial<GameState> = {}): GameState {
  const s = makeState({
    phase: "turning_point",
    tp: 1,
    subPhase: "firefight",
    strategyStep: null,
    initiative: "alpha",
    activeTeam: "alpha",
    activeOperativeId: "a1",
    operatives: [
      op("a1", "alpha", { x: 4, y: 2 }, { deployed: true, order: "engage", activationStarted: true }),
      op("a2", "alpha", { x: 12, y: 2 }, { deployed: true, order: "engage" }),
      op("b1", "beta", { x: 20, y: 20 }, { deployed: true, order: "engage" }),
      op("b2", "beta", { x: 26, y: 20 }, { deployed: true, order: "engage" }),
    ],
    ...over,
  });
  return s;
}

function objective(id: string, zone: Point[], over: Partial<ObjectiveState> = {}): ObjectiveState {
  return { id, kind: "primary", zone, controller: null, controlledTps: {}, ...over };
}

export function terrain(id: string, kind: TerrainFeature["kind"], outline: Point[]): TerrainFeature {
  return { id, kind, outline };
}
