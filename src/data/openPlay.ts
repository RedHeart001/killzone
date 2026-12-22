import { KT3_PARAMS, assertComplete, type RuleParams } from "../engine/params";
import type { GameState } from "../engine/types";
import { normalizeEquipmentForTeam } from "./equipment";
import { assertValidRoster, rosterToOperatives, type Roster } from "./roster";
import type { TeamRegistry } from "./team";
import { TEAM_REGISTRY } from "./teams";

/**
 * 无任务开放对战开局（[LR] p.1）：
 * 「A game is normally played with a mission from a mission pack, but you can play
 * without one to learn the basic mechanics of the game.」
 *
 * 由于本地免费 PDF（[KA]/[TW]）没有任务地图、objective 或 VP 计分规则（§13），
 * 当前 M2 只能开无任务对局：
 * - 双方各导入一张 Legionaries 军表，转成 6 + 6 名干员（未部署，棋盘外占位）；
 * - `mode = "open_play"`，没有 objectives / terrain / 任务 VP；
 * - 流程：setup → start_deployment 掷 initiative → 有 initiative 方 choose_drop_zone 选边
 *   （对边归对方，部署区为距各自边 3" 的带状区）→ 双方轮流每批 1/3（向上取整）部署
 *   → 自动进入 TP1 Strategy → … → TP4 结束进入 game_end（终局 result 按终局 VP 比较，
 *   开放对战恒 0–0 ⇒ 平局；VP 结算与审计口径见 §14）。
 * - KT3 没有独立 scout 阶段：部署即给 Conceal order（[LR] p.1）。
 */
export interface OpenPlaySetup<R extends string = string> {
  seed: string;
  alpha: Roster<R>;
  beta: Roster<R>;
  /** 默认 KT3_PARAMS。 */
  params?: RuleParams;
  /**
   * 基座半径覆盖（英寸）。缺省按各数据卡 `baseMm` 换算（Stage 48 §53；未登记 baseMm 的队伍回落 1" 占位）。
   */
  baseRadiusIn?: number;
  /** 队伍注册表覆盖（M9 数据驱动；默认内置 TEAM_REGISTRY）。 */
  teams?: TeamRegistry;
  /** 战前装备选择（Stage 66 §72；每队至多 4 项，按队伍可用的 Faction Equipment 校验）。 */
  equipment?: { alpha?: readonly string[]; beta?: readonly string[] };
  /**
   * Stage 68 §75：LEGIONARIES 数据卡专属能力的启用门。缺省启用（新对局一致写入；
   * UI / 任务 / AI 对局 / playGame 等新对局构建器同口径）。冻结旧回放等历史口径
   * 显式传 false 时不写键 ⇒ 被动能力不触发、旧哈希不变（与 baseRadiusIn 的显式
   * 历史覆盖同惯例）。导入 Stage 68 之前的旧快照不含该键 ⇒ 能力不生效（initial
   * 重建哈希不一致时按既有口径退化，见 rules-notes §75）。
   */
  legionaryAbilities?: boolean;
}

export function createOpenPlayGame<R extends string = string>(setup: OpenPlaySetup<R>): GameState {
  const params = setup.params ?? KT3_PARAMS;
  assertComplete(params);
  if (typeof setup.seed !== "string" || setup.seed.trim() === "") {
    throw new Error("开放对战需要非空随机种子（N2：同种子可复现）");
  }
  const registry = setup.teams ?? TEAM_REGISTRY;
  assertValidRoster(setup.alpha, registry);
  assertValidRoster(setup.beta, registry);

  const alphaOps = rosterToOperatives(setup.alpha, "alpha", {
    baseRadiusIn: setup.baseRadiusIn,
    teams: registry,
  });
  const betaOps = rosterToOperatives(setup.beta, "beta", {
    baseRadiusIn: setup.baseRadiusIn,
    teams: registry,
  });
  const alphaEquipment = normalizeEquipmentForTeam(
    setup.alpha.team,
    setup.equipment?.alpha ?? [],
  );
  const betaEquipment = normalizeEquipmentForTeam(setup.beta.team, setup.equipment?.beta ?? []);
  const equipmentSelected = alphaEquipment.length > 0 || betaEquipment.length > 0;

  const seen = new Set<string>();
  for (const op of [...alphaOps, ...betaOps]) {
    if (seen.has(op.id)) throw new Error(`双方干员 id 重复：${op.id}（跨队 id 必须唯一）`);
    seen.add(op.id);
  }

  return {
    edition: params.edition,
    mode: "open_play",
    teams: ["alpha", "beta"],
    phase: "setup",
    tp: 0,
    subPhase: null,
    strategyStep: null,
    initiative: null,
    activeTeam: null,
    initiativeDecider: null,
    activeOperativeId: null,
    counteracting: false,
    pendingMove: null,
    guardWindow: null,
    guardInterruptUsed: false,
    gambitPassed: { alpha: false, beta: false },
    gambitsUsed: { alpha: [], beta: [] },
    // 开放对战的部署区要等 start_deployment 掷出 initiative 后由 choose_drop_zone 选定（[LR] p.1）
    dropZones: {},
    operatives: [...alphaOps, ...betaOps],
    casualties: [],
    objectives: [],
    terrain: [],
    accessPoints: [],
    teleportPads: [],
    result: null,
    vp: { alpha: 0, beta: 0 },
    vpLedger: [],
    cp: { alpha: params.startCp, beta: params.startCp },
    cpLedger: [],
    rng: { seed: setup.seed, drawn: 0 },
    // Stage 68 §75：LEGIONARIES 数据卡专属能力的启用门（缺省启用；显式 false 时不写键，
    // 冻结旧回放等历史口径保持哈希不变）。
    ...(setup.legionaryAbilities === false ? {} : { legionaryAbilities: true as const }),
    ...(equipmentSelected
      ? { equipment: { alpha: alphaEquipment, beta: betaEquipment } }
      : {}),
  };
}
