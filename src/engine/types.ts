// 类型契约，对应方案 v4 §3.2 / §4.3 / §4.7。
//
// 纪律：本文件只定义**形状**，不含任何规则取值。凡标「待 M0 复核」的枚举，
// 必须在读完第 3 版核心规则 PDF 后回填；在那之前不得按第 2 版假设写死进引擎逻辑。

import type { AttackDiceResult, FightStepLog } from "./combat";
import type { RuleParams } from "./params";
import type { ApprovedOpsActionSpec, ApprovedOpsState } from "./approvedOps";

export type TeamId = string;

export interface Point {
  x: number;
  y: number;
}

/**
 * 对局阶段骨架（第 3 版，[LR] p.1）。
 * 第 3 版没有 scout 阶段：部署即 Conceal，随后进入 TP（rules-notes §2）。
 * 每个 TP 内再分 Strategy → Firefight 两个子阶段，见 TurningPointPhase。
 */
export type Phase = "setup" | "deploy" | "turning_point" | "game_end";

/**
 * 对局模式：
 * - mission：任务包对局（任务定义/VP 规则待官方任务包，§12）；
 * - open_play：无任务开放对战（[LR] p.1 明确允许），没有 objectives、不结算任务 VP，
 *   部署区由 initiative 方在 4 条 killzone 边中选一条（§13）。
 */
export type GameMode = "open_play" | "mission" | "approved_ops";

/** TP 内的两个子阶段（[LR] p.1「Each turning point includes a Strategy and Firefight phase」）。 */
export type TurningPointPhase = "strategy" | "firefight";

/**
 * Strategy phase 内部的步骤：
 * roll = 双方掷 1D6 决定谁有决定权；decide = 决定权持有者指定 initiative 归属；
 * gambits = 从 initiative 方开始轮流使用 STRATEGIC GAMBIT 或 pass，直到连续两次 pass。
 */
export type StrategyStep = "roll" | "decide" | "gambits" | "primary" | "sequence";

/** 第 3 版对「本 TP 是否已激活」的命名与取值（[LR] p.1）。 */
export type ActivationState = "ready" | "expended";

/** 第 3 版的 order 只有两种（rules-notes §4，Lite Rules p.1）。 */
export type Order = "engage" | "conceal";

/** 通用动作类型，AP 费用见 RuleParams.apCost（rules-notes §3.1）。 */
export const ACTION_KINDS = [
  "deploy",
  "activate", // 激活开始时选定 order，不算「动作」
  "reposition",
  "dash",
  "fall_back",
  "charge",
  "onslaught_charge", // BUTCHER DEVASTATING ONSLAUGHT 免费受限 Charge（[LG] p.2，Stage 69 §77）
  "shoot",
  "fight",
  "guard",
  "operate_hatch", // Close Quarters 通用动作，1AP（[TW] p.3）
  "hatchway_fight", // Close Quarters 通用动作，1AP，视为 Fight（[TW] p.7）
  "breach", // Close Quarters 任务动作，2AP，可减至 1AP（[TW] p.4）
  "initiate_transmission", // Hivestorm 任务动作，1AP（[HG] p.2；[W-CR] objective 控制口径）
  "unique",
  "approved_ops", // AO2026 flow and operative mission actions (secondary-source kernel)
  "infernal_pact", // LEGIONARY WARRIOR 激活开始时改 Mark（[LG] p.3, p.11；0AP/0CP，不算干员动作）
  "finish_move", // 嵌入 Operate Hatch 的 Dash/Reposition 剩余移动（0AP，不算新动作；[TW] p.3）
  "on_guard_interrupt", // on guard 打断窗口中的免费 Shoot/Fight（[TW] p.7）
  "skip_guard", // 放弃 on guard 打断窗口
  "skip_unending_bloodshed", // 放弃 KHORNE 失能前反击窗口（[LG] p.7）
  "command_re_roll", // Command Re-roll：掷骰窗口重掷自己的一枚骰子（actorId 为阵营 id；[LR] p.1）
  "pass_command_reroll", // 放弃当前掷骰窗口（或本窗口本方的重掷机会）
  "skip_wrath_of_vengeance", // 放弃 Wrath of Vengeance 额外免费动作窗口（[AOD] p.7）
  "use_tilting_shields", // TILTING SHIELDS：对手掷攻击骰后、重掷前响应（[AOD] p.8, p.10）
  "decline_tilting_shields", // 放弃 TILTING SHIELDS 响应窗口
  "optics", // OPTICS：ELIMINATOR SNIPER 专属 1AP 动作（[AOD] p.3，Stage 67）
  "heroic_leader_combat_doctrine", // Heroic Leader：激活 AOD 干员时使用 Combat Doctrine（[AOD] p.1, p.10，Stage 67）
  "unleash_daemon", // UNLEASH DAEMON：ANOINTED 每场一次的 0AP 激活规则（[LG] 数据卡，Stage 68 §75）
  "spend_cp",
  "end_activation",
  // 以下为流程动作（不属于某枚干员，actorId 为阵营 id 或 "system"）
  "start_deployment", // setup → deploy，随机决定部署 initiative
  "choose_drop_zone", // 无任务开放对战：由部署 initiative 方选 killzone 边（[LR] p.1）
  "roll_initiative", // 每个 Strategy phase 掷骰决定谁有 initiative 决定权
  "choose_initiative", // 决定权持有者指定 initiative 归属，并执行 CP 发放与 ready
  "pass_gambit", // Strategic gambit 轮次里 pass
  "strategic_gambit", // 使用一个 strategy ploy
  "firefight_ploy", // 使用一个 firefight ploy（actorId 为阵营 id）
  "counteract", // 对方无 ready 干员时，选一名 expended 且 Engage（或有例外）的友方开始反制
  "skip_counteract", // 放弃本次 counteract 机会（或取消尚未做动作的反制）
  "skip_devastating_onslaught", // 放弃 BUTCHER DEVASTATING ONSLAUGHT 响应窗口（[LG] p.2）
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export type ObjectiveKind = "primary" | "secondary";

/** 可以作为 Heavy (x only) 例外的移动动作。 */
export type MoveActionKind = "reposition" | "dash" | "fall_back" | "charge";

/**
 * 武器规则（[LR] p.3；[UL] p.3 的版本修订已并入）。
 * 仅描述规则形状，不含任何具体武器的数值——数值由数据卡表提供。
 */
export type WeaponRule =
  | { type: "accurate"; x: number }
  | { type: "balanced" }
  | { type: "blast"; x: number }
  | { type: "brutal" }
  | { type: "ceaseless" }
  | { type: "devastating"; x: number; distanceIn?: number }
  | { type: "heavy"; only?: MoveActionKind[] }
  | { type: "hot" }
  | { type: "lethal"; x: number }
  | { type: "limited"; x: number }
  | { type: "piercing"; x: number }
  | { type: "piercing_crits"; x: number }
  | { type: "punishing" }
  | { type: "relentless" }
  | { type: "rending" }
  | { type: "saturate" }
  | { type: "seek" }
  /**
   * Siphon Life（[LG] 数据卡，Stage 68 §75）：Balefire Acolyte 的 Life Siphon / Fell Dagger
   * 武器规则。选择该武器时（每 TP 一次），在 Resolve Attack Dice 步骤开始时选择一名
   * 可见且 6″ 内的友方 LEGIONARY；该步骤中每枚造成伤害的攻击骰使其回复 1 点已损失伤口
   * （critical success 则回复 D3 点）。
   */
  | { type: "siphon_life" }
  /**
   * Seek Light（[LR] p.3，Stage 47）：选择合法目标时，带 Conceal 的目标不能使用 **Light 地形** 作为掩体
   * （仍有 Heavy / Blocking 来源掩体时不能选中；不取消其 cover save）。旧数据/旧快照的 `seek` 保持原义。
   */
  | { type: "seek_light" }
  | { type: "severe" }
  | { type: "shock" }
  | { type: "silent" }
  | { type: "stun" }
  | { type: "torrent"; x: number }
  | { type: "psychic" }; // PSYCHIC 关键词，纯标签

/**
 * 武器数据（[LG] p.1–3 的 NAME / ATK / HIT / DMG / WR 五栏）。
 * Dmg 是「normal/critical」两值，拆成 dmgNormal / dmgCrit；Range 放进 rangeIn（null = 无限制）。
 */
export interface Weapon {
  id: string;
  name: string;
  kind: "ranged" | "melee";
  atk: number;
  /** HIT 目标值，例如 3 表示 3+。 */
  hit: number;
  dmgNormal: number;
  dmgCrit: number;
  /** Range x：只有距离 ≤ x 的敌方才能成为合法目标；null 表示无射程限制。 */
  rangeIn: number | null;
  rules: WeaponRule[];
}

/**
 * 临时 APL 减少（例如 Breach「subtract 1 from that operative's APL stat
 * until the end of its next activation」，[TW] p.4）。
 * activationsRemaining 按「该干员自己的激活结束」递减（同 Stun 的时长口径，[UL] p.8）。
 */
export interface AplPenalty {
  amount: number;
  activationsRemaining: number;
}

export interface Operative {
  id: string;
  team: TeamId;
  /** 是否已经部署到棋盘；未部署的干员不参与部署批次计数前的任何行动。 */
  deployed: boolean;
  /** 英寸坐标；渲染时才换算像素（v4 §4.4）。 */
  position: Point;
  /** 基座半径，所有几何判定都要用它，不能用点。 */
  baseRadius: number;
  /** 数据卡上的武器列表（远程 + 近战）。 */
  weapons: Weapon[];
  /**
   * 本次激活/反制中已使用过的武器 id（Heavy 规则的「用过就不能再移动」用）。
   * 每次选定 order / 开始反制 / Ready step 重置。
   */
  weaponsUsed: string[];
  /** 全场累计各武器使用次数（Limited x 用，键为武器 id）。 */
  weaponUses: Record<string, number>;
  /** 数据卡 MOVE，英寸。这是干员属性，不是全局规则参数（rules-notes §0）。 */
  moveIn: number;
  /** 数据卡 APL：一次激活内可花的 AP 上限（rules-notes §3，Update Log p.8）。 */
  aplBase: number;
  /** 数据卡 SAVE，如 3 表示 3+。 */
  save: number;
  woundsMax: number;
  woundsCurrent: number;
  /** 本次激活已花费；由引擎在 commit 成功时累加，不是动作自己扣。 */
  aplSpent: number;
  /**
   * 本次激活已执行过的动作类型。默认同一动作一次激活只能做一次
   * （Lite Rules p.1），阵营规则可放宽——见 repeatExceptions。
   */
  actionsUsed: Set<ActionKind>;
  /**
   * 允许重复执行的例外，由阵营/干员规则填充。
   * 例：Legionaries 的 Astartes 规则允许每次激活做两次 Shoot 或两次 Fight（[LG] p.6）。
   */
  repeatExceptions: Set<ActionKind>;
  activationState: ActivationState;
  /**
   * 本次激活是否已经开始。KT3 里「激活」是一个事件：先选 order，再做动作（[LR] p.1）。
   * 开始激活时引擎清空 aplSpent 与 actionsUsed；结束（expended）时复位。
   */
  activationStarted: boolean;
  /**
   * null = 本 TP 尚未被分配 order。
   * 与 activationState 正交，绝不能合并成一个枚举（v4 §4.3；order 标记的正反面正是 ready/expended）。
   */
  order: Order | null;
  /** 眩晕、灼烧等状态标记的集合。 */
  statuses: Set<string>;
  /**
   * Stun 的剩余激活次数：0 = 未眩晕；1 = 到本次/下次激活结束；2 = 当前激活 + 下次激活都受影响。
   * 依据 [LR] p.3 Stun 与 [UL] p.8（若在自身激活中被降低，则本激活与下次激活都生效）。
   */
  stunTurns: number;
  /** Counteract 每人每 TP 只能一次（[LR] p.1）。 */
  counteractedThisTp: boolean;
  /** 阵营规则可允许无视 order 进行 counteract（如 Legionaries Astartes，[LG] p.6）。 */
  counteractAnyOrder: boolean;
  /**
   * Astartes（[AOD] p.5 / [LG] p.6）：
   * - `repeat: "shoot_fight_max2"`：每次激活可做两次 Shoot 或两次 Fight（各至多 2 次，不能 2+2）；
   * - `shootBoltRequired`：两次 Shoot 时至少一次必须用带 "bolt" 的武器；
   * - `bothShootExtraApWeapons`：两次 Shoot 都用该武器时第二次多花 1AP（bolt sniper rifle / heavy bolter）。
   * 缺省（undefined）= 无 Astartes 规则；旧状态/旧快照不写该键 ⇒ 状态哈希不变。
   */
  astartes?: {
    repeat: "shoot_fight_max2";
    shootBoltRequired: boolean;
    bothShootExtraApWeapons: string[];
  };
  /** 数据卡上出现的词/关键词原文（大写）；Breach 减费「has the word(s) on its datacard」用（[TW] p.4）。 */
  keywords: string[];
  /**
   * Astartes（[AOD] p.5 / [LG] p.6）本次激活计数：值为本次激活已执行的 `shoot`/`fight` 次数，
   * `firstShootWeaponId` 记本次激活第一次 Shoot 用的武器（用于「两次 Shoot 至少一次 bolt」判定）。
   * 可选字段：只有带 Astartes 的干员在首次行动后才写入（旧状态/旧快照不写该键 ⇒ 哈希不变）。
   * 缺省等价 `{ shoot: 0, fight: 0 }`。
   */
  astartesRepeatUsed?: { shoot: number; fight: number; firstShootWeaponId?: string };
  /**
   * Chapter Tactics（[AOD] p.4–5）：开局为队伍选定的主/副两项，值来自 `CHAPTER_TACTIC_IDS` 白名单，
   * 已去重并排序（引擎只按集合判定）。可选字段：只写 Angels of Death 干员且仅在选了至少一项时写入
   * （旧状态/旧快照/未选战规的 AOD 干员不写该键 ⇒ 状态哈希不变）。
   */
  chapterTactics?: string[];
  /** 本次激活/反制是否以减费 AP 做过 Breach；用于「(or vice versa)」限制（[TW] p.4）。 */
  breachAtReducedCost: boolean;
  /** 本次激活/反制是否已经传送过（teleport pad，每激活限一次，[TW] p.5）。 */
  teleportedThisActivation: boolean;
  /** 临时 APL 减少列表；有效 APL 计算与激活结束递减见 engine.ts。 */
  aplPenalties: AplPenalty[];
  /**
   * Mutability and Change（[LG] p.7, p.11）：本次激活 APL 加成（通常 +1）。
   * 可选字段：只在该 ploy 使用时写入，激活结束/开始新激活/Ready step/新 TP 时清除；
   * 旧状态/旧快照不写该键 ⇒ 状态哈希不变。
   */
  aplBonusThisActivation?: number;
  /**
   * IN THE EYES OF THE GODS（[LG] 数据卡，Stage 68 §75）：Aspiring Champion 每 TP 一次
   * 失能敌方后 +1 APL，直到本 Turning Point 结束（enterTurningPoint / Ready step 清除）。
   * 可选键：仅触发时写入；旧状态不含该键，哈希不变。
   */
  aplBonusThisTp?: number;
  /**
   * Mutability and Change（[LG] p.7, p.11）：本次激活不能重复同一动作（优先于 repeatExceptions
   * 与 Astartes 的 Shoot/Fight 例外）。与 aplBonusThisActivation 同生命周期，仅使用时写入。
   */
  repeatLockedThisActivation?: boolean;
  /**
   * Mutability and Change（[LG] p.7, p.11）：WARRIOR 在本 TP 内不能改变 Marks of Chaos
   * （Infernal Pact 附加规则）。可选字段：只在 Mutability 用于 WARRIOR 时写入；
   * 新 TP / game_end 清理，旧状态/旧快照不写该键 ⇒ 状态哈希不变。
   */
  marksLockedThisTp?: boolean;
  /** Guard 动作后进入 on guard（[TW] p.7）；执行任何动作/被设置上场/order 改变/下 TP 开始/未打断 control range 内敌方动作时结束。 */
  onGuard: boolean;
  /** 本 TP 以 on guard 打断过：本 TP 不能 counteract（[UL] p.8 FAQ）。 */
  cannotCounteractThisTp: boolean;
  /** Point-blank shot 后，到被打断敌方激活结束前不能 retaliate（[TW] p.7）。 */
  cannotRetaliate: boolean;
}

export interface ObjectiveState {
  id: string;
  kind: ObjectiveKind;
  /** 英寸坐标多边形，来自任务包（人工转译，v4 §4.1）。 */
  zone: Point[];
  controller: TeamId | null;
  /** 累计被各方控制的 TP 数，战报的 objective 控制时长由此聚合。 */
  controlledTps: Record<TeamId, number>;
  /**
   * 是否处于 transmitting（Hivestorm「The Great Gun Fires」INITIATE TRANSMISSION：
   * 直到下个 TP 开始；缺省视为 false，不写入旧状态/旧快照哈希）。
   */
  transmitting?: boolean;
}

/**
 * 任务 VP 条件（引擎只识别这些数据驱动的条件，不内置具体任务）。
 * - controls_any_transmitting：己方控制至少 1 个 transmitting objective marker；
 * - controls_more_transmitting_than_enemy：己方控制的 transmitting objective marker 数严格多于敌方。
 */
export type MissionVpConditionKind =
  | "controls_any_transmitting"
  | "controls_more_transmitting_than_enemy";

export interface MissionVpRule {
  id: string;
  condition: MissionVpConditionKind;
  /** 满足条件时结算的 VP（正整数）。 */
  vp: number;
}

/**
 * 任务对局进入 `GameState` 的最小运行时规则子集。
 * 仅当 `mode === "mission"` 且任务定义带 `rules` 时才写入 `GameState.missionRules`；
 * 开放对战与不带 rules 的旧任务包不写该键 ⇒ 旧回放与旧状态哈希不变（§32）。
 */
export interface MissionMoveStatModifier {
  tp: number;
  /** 该 TP 内对全体 operative Move 属性的修正（如 Hivestorm TP1 +1"、TP4 −2"）。 */
  deltaIn: number;
}

export interface MissionDashStumbleModifier {
  tp: number;
  /** 掷出该点数时触发失误（Hivestorm TP4：1）。 */
  onRoll: number;
  /** 失误时本次移动上限（Hivestorm TP4：1"）。 */
  maxMoveIn: number;
}

export type KillzoneEdge = "top" | "bottom" | "left" | "right";

export interface MissionReadyStepEffect {
  tp: number;
  /** TP Ready step 对「无 intervening Heavy」的 operative 造成 D3+1 伤害（分别掷骰）。 */
  heavyDamageDice?: "D3+1";
  /** TP Ready step 对「无 intervening Light or Heavy」的 operative 加 Shockwave token。 */
  shockwaveToken?: boolean;
}

/** 运行时任务动作（只保留引擎判定/扣费/结算所需字段；出处留在任务数据层）。 */
export interface MissionActionRuntime {
  /** 动作 id；与 `ActionKind` 同名时由该动作工厂消费（当前：initiate_transmission）。 */
  id: string;
  ap: number;
  forbiddenTurningPoints: number[];
  forbiddenInEnemyControlRange: boolean;
  effect: "objective_transmitting_until_next_tp";
}

export interface MissionRuntimeRules {
  /** 从第几个 TP 的**结束**开始结算 VP（Hivestorm: 2 = "after the first"）。 */
  vpFromTp: number;
  vpRules: MissionVpRule[];
  /** 每 TP 的 Move 属性修正（可选；无该键 = 无修正，旧快照兼容）。 */
  moveStatModifiers?: MissionMoveStatModifier[];
  /** 每 TP 的 Dash 掷骰失误规则（可选；Hivestorm TP4）。 */
  dashStumble?: MissionDashStumbleModifier[];
  /** Set up the Battle 时随机确定一条 Massif Ballistus killzone edge（Hivestorm Facing the Firing）。 */
  randomMassifBallistusEdge?: boolean;
  /** 每 TP Ready step 的额外任务规则（Hivestorm TP3 Devastating Report）。 */
  readyStepEffects?: MissionReadyStepEffect[];
  /** 任务动作（可选；无该键 = 该任务没有任务动作，旧快照兼容）。 */
  missionActions?: MissionActionRuntime[];
}

/** 第 3 版的 CP 收支项（rules-notes §6）。 */
export const CP_REASONS = [
  "start", // 开局各 2CP
  "strategy_phase_gain", // 首个 Strategy phase 各 +1；之后有先手 +1、无先手 +2
  "strategic_gambit", // Strategy phase 用的 ploy，1CP
  "firefight_ploy", // Firefight phase 用的 ploy，1CP
  "command_re_roll", // 唯一的「每 TP 可重复」firefight ploy
  "mission_action", // 任务包给的行动
  "approved_ops_ability", // AO 合成规则：Favoured of the Dark Gods Ready step 污化目标 marker
] as const;
export type CpReason = (typeof CP_REASONS)[number];

/** 可由动作扣 CP 的理由（发放类的 start / strategy_phase_gain / approved_ops_ability 不走动作扣费）。 */
export type SpendCpReason = Exclude<CpReason, "start" | "strategy_phase_gain" | "approved_ops_ability">;

export interface CpEvent {
  tp: number;
  team: TeamId;
  delta: number;
  reason: CpReason;
}

/**
 * 第 3 版 VP 收支项。本地免费 PDF 没有任务计分规则（§12）；
 * 这里只预留流水形状，任务包数据接入前不产生任何 VP 事件（§14）。
 */
export const VP_REASONS = ["mission_objective", "approved_ops"] as const;
export type VpReason = (typeof VP_REASONS)[number];

export interface VpEvent {
  tp: number;
  team: TeamId;
  delta: number;
  reason: VpReason;
}

/**
 * 终局胜负（仅 phase === "game_end" 时非 null）。
 * 任务包的官方胜利条件/平局判定/计分规则不在本地免费 PDF 中（§12）；
 * 当前只按终局 VP 做确定性比较（高者胜、相等平局），并显式标注口径，
 * 不宣称这是任务包的官方胜负规则（§14）。
 */
export interface BattleResult {
  outcome: "win" | "draw";
  /** 胜者 team id；平局为 null。 */
  winner: TeamId | null;
  /** 终局 VP 快照，供逐条核对。 */
  vp: Record<TeamId, number>;
  tp: number;
  basis: "vp_comparison" | "elimination";
  /** 仅 basis === "elimination" 时写入的全灭规则版本；旧结果不含此键。 */
  eliminationRuleVersion?: 1;
}

/** 单层决斗场的实心障碍。仅 heavy/blocking 进入首版规则；高度只供 3D 显示，不参与 2D 可见性。 */
export interface EliminationArenaObstacle {
  id: string;
  kind: "heavy" | "blocking";
  /** 英寸坐标（左下原点、y 向棋盘上方），闭合多边形，不会自交。 */
  outline: Point[];
  /** 仅视觉高度（英寸）；规则上按全高实心轮廓处理。 */
  heightIn: number;
}

/** 内嵌于新对局状态的中立决斗场。旧状态没有此键，不受代码/地图数据后续变化影响。 */
export interface EliminationArenaState {
  id: string;
  version: 1;
  widthIn: number;
  depthIn: number;
  obstacles: EliminationArenaObstacle[];
}

export interface RngState {
  seed: string;
  /** 已消耗的随机数个数。随机数是 (seed, index) 的纯函数，见 rng.ts。 */
  drawn: number;
}

/**
 * 地形特征。M0 补进状态模型：control range 的定义是「可见且 1" 以内」（[LR] p.2），
 * 而可见性取决于 intervening terrain——v4 的 GameState 里没有地形，那条判定根本写不出来。
 *
 * 第 3 版的地形类型全集在完整核心规则书里（付费），此处只放已确认出现的类型；
 * 判定细则（如「Blocking 只在到达基座之前穿过才算 intervening」）见 rules-notes §5。
 */
export type TerrainKind =
  | "blocking"
  | "heavy"
  | "light"
  | "accessible"
  | "ceiling"
  | "vantage"
  | "exposed"
  | "insignificant";

export interface TerrainFeature {
  id: string;
  kind: TerrainKind;
  /** 俯视轮廓，英寸坐标；边线用于遮挡判定。 */
  outline: Point[];
}

export type AccessPointKind = "hatchway" | "breach";

/**
 * Teleport pad（[TW] p.5，Killzone: Tomb World）：Exposed + Insignificant + Vantage 地形。
 * 免费 PDF 没给 pad 的精确尺寸/轮廓，这里用圆形占地「中心 + 半径」建模（口径见 rules-notes §10.6）：
 * - 「on the pad」= 基座圆心落在 pad 圆内；
 * - 「base touching pad」= 基座圆与 pad 圆相交/相切（圆心距 ≤ pad 半径 + baseRadius）。
 */
export interface TeleportPadFeature {
  id: string;
  /** pad 圆心（英寸坐标）；目标 pad 无人时传送者在此 set up。 */
  position: Point;
  radiusIn: number;
}

/**
 * Hatchway / Breach point（[TW] p.3–4）。两者都有 access point 与 closed/open 状态；
 * 区别是 hatchway 可由 Operate Hatch 开关，breach point 只能由 Breach 打开且不能关闭（[TW] p.4）。
 * 关闭时 access point（+ hatch/breach wall）为 Heavy + Wall；打开后为 Accessible + Insignificant + Exposed。
 */
export interface AccessPointFeature {
  id: string;
  kind: AccessPointKind;
  /** access point 线段（俯视，英寸坐标）；关门时该线段阻挡视线并作为 Heavy 掩体。 */
  accessPoint: { a: Point; b: Point };
  /** 战斗开始时均为 closed（[TW] p.3–4）。 */
  status: "closed" | "open";
  /** 门洞两侧的墙线：打开时规则要求用两侧墙判定 cover/obscured（Exposed，[TW] p.3–4）。 */
  sideWalls?: { a: Point; b: Point }[];
}

/**
 * 进行中的 Dash/Reposition：该动作在途中执行了 Operate Hatch（[TW] p.3），
 * 站在 waypoint 上、hatchway 已切换；还可用 `allowanceIn - movedIn` 的剩余距离。
 * 期间只能先解决 on guard 窗口，再用 finish_move 走完/放弃剩余移动（[UL] p.9）。
 */
export interface PendingMoveState {
  actorId: string;
  /** 进行中的移动动作种类（Dash / Reposition）。 */
  kind: "dash" | "reposition";
  /** 移动动作开始时锁定的总移动额度（中途受伤不改剩余距离，[UL] p.6）。 */
  allowanceIn: number;
  /** 已消耗的移动距离（起点到 waypoint）。 */
  movedIn: number;
}

/**
 * Fight 中 LEGIONARY KHORNE 干员刚失能、尚未移出战场时的响应窗口（[LG] p.7）。
 * 保存双方已公开的攻击骰、尚未结算成功数与当前累计日志；使用 ploy 或跳过后才移除失能者。
 * 仅实际可响应时写入；旧状态不含该键。
 */
export interface PendingUnendingBloodshedState {
  /** 触发该 Fight 的动作及行动者，供响应结束后继续原有回合交接。 */
  actionKind: "fight" | "hatchway_fight" | "on_guard_interrupt";
  actorId: string;
  actorTeam: TeamId;
  attackerId: string;
  defenderId: string;
  attackerWeaponId: string;
  defenderWeaponId: string;
  /** 本次等待响应的失能 KHORNE 与对手。 */
  operativeId: string;
  enemyId: string;
  team: TeamId;
  attackerAttack: AttackDiceResult;
  defenderAttack: AttackDiceResult;
  attackerNormals: number;
  attackerCriticals: number;
  defenderNormals: number;
  defenderCriticals: number;
  shockUsedAttacker: boolean;
  shockUsedDefender: boolean;
  devastatingToAttacker: number;
  devastatingToDefender: number;
  devastatingToOthers: Record<string, number>;
  stunnedAttacker: boolean;
  stunnedDefender: boolean;
  log: FightStepLog[];
  damageToAttacker: number;
  damageToDefender: number;
  /** 仅 on guard Fight：被打断的原激活干员与阵营，响应后若已失能须交接回合。 */
  interruptedOperativeId?: string;
  interruptedTeam?: TeamId;
}

/**
 * 掷骰响应窗口（Command Re-roll，[LR] p.1；Stage 61 §66）。
 * 掷完攻击骰或防御骰后、保留/结算前暂停；拥有骰子的一方可支付 1CP 重掷自己的一枚骰子
 * （每枚骰只能重掷一次；同一窗口可对不同骰子多次使用；Fight 双方按 initiative 起手交替）。
 * 可选状态：只在仍有可重掷骰子且可行动方 CP 足够时写入；旧状态不含该键。
 */

/** 掷骰窗口里的单颗骰子（可序列化；自动保留的 Accurate / cover 骰不在此列）。 */
export interface RollWindowDie {
  value: number;
  state: "normal" | "critical" | "fail";
  rerolled: boolean;
  /**
   * 被响应型 ploy 转换后「已保留」的骰子（Stage 63 §69：Indomitus 把 fail 保留为 normal、
   * Transhuman Physiology 把 normal 保留为 critical）。转换后的骰子不能再被 Command Re-roll
   * 重掷（已保留），故 `command_re_roll` 与重掷候选均排除 converted 骰。
   */
  converted?: boolean;
}

/** 攻击骰池快照（含已自动重掷的骰子；rolledValues 记全部实际掷出的骰面，按时间顺序）。 */
export interface RollWindowAttackPool {
  dice: RollWindowDie[];
  accurate: number;
  hitStat: number;
  lethal: number | null;
  rolledValues: number[];
  /**
   * TILTING SHIELDS（[AOD] p.8, p.10）：本池攻击骰结果小于 6 不能保留为 critical success
   * （Lethal / Rending / Severe 均不生效）。可选键：仅被该装备响应时写入。
   */
  noCritConversion?: true;
  /**
   * Obscured（[LR] p.2–3）：本池目标被遮蔽——攻击方弃 1 个成功，全部 critical 按 normal 保留，
   * 且不能改为 critical。可选键：仅目标被遮蔽时写入。
   */
  obscured?: true;
}

/** 防御骰池快照（不含 cover 直接保留的骰子）。 */
export interface RollWindowDefencePool {
  dice: RollWindowDie[];
  coverNormals: number;
  coverCriticals: number;
}

/** 射击序列尚未结算的目标（保持原结算顺序；coverOverride 按原口径）。 */
export interface RollWindowPendingTarget {
  targetId: string;
  coverOverride?: boolean;
  /** Blast 次要目标沿用主目标的 Obscured 结论（与 coverOverride 同口径）。 */
  obscuredOverride?: boolean;
}

export interface ShootRollWindowCommon {
  actionKind: "shoot" | "on_guard_interrupt";
  /** 原动作的行动者（干员 id）与阵营。 */
  actorId: string;
  actorTeam: TeamId;
  counteracting: boolean;
  attackerTeam: TeamId;
  defenderTeam: TeamId;
  /** 当前可行动方（必须等于本窗口可响应的阵营）。 */
  turn: TeamId;
  /** 本窗口连续 pass 的阵营。 */
  passed: TeamId[];
  /** 仅 on guard 打断：被打断的原激活干员与阵营（窗口关闭后收尾用）。 */
  interruptedOperativeId?: string;
  interruptedTeam?: TeamId;
  attackerId: string;
  targetId: string;
  /** 本序列所选远程武器 id（Malignant Aura 等按原规则另行叠加）。 */
  weaponId: string;
  /** 当前序列的掩体结论（已按 coverOverride 或 inCover 计算）。 */
  inCover: boolean;
  /** 当前序列目标的遮蔽结论（AUSPEX 等已计入）。 */
  obscured: boolean;
  /** 动作级 Hit 变差（Point-blank shot 等）。 */
  hitWorsen: number;
  malignantAura: boolean;
  /** 当前序列之后仍需结算的目标队列。 */
  remainingTargets: RollWindowPendingTarget[];
  /** 整次动作末尾 Hot 判定的有效 Hit 修正（含 quicksilver 等，窗口打开时锁定）。 */
  hotWorsen: number;
}

export type PendingShootRollWindow =
  | (ShootRollWindowCommon & { kind: "shoot_attack"; attackPool: RollWindowAttackPool })
  | (ShootRollWindowCommon & {
      kind: "shoot_defence";
      /** 攻击骰窗口关闭后、进入防御骰窗口时的最终攻击骰结果。 */
      attackResult: AttackDiceResult;
      defencePool: RollWindowDefencePool;
    });

export interface FightRollWindowCommon {
  kind: "fight_attack";
  actionKind: "fight" | "hatchway_fight" | "on_guard_interrupt";
  actorId: string;
  actorTeam: TeamId;
  counteracting: boolean;
  attackerTeam: TeamId;
  defenderTeam: TeamId;
  turn: TeamId;
  passed: TeamId[];
  interruptedOperativeId?: string;
  interruptedTeam?: TeamId;
  attackerId: string;
  defenderId: string;
  attackerWeaponId: string;
  defenderWeaponId: string;
  shockAssault: boolean;
  defenderCannotRetaliate: boolean;
  attackerPool: RollWindowAttackPool;
  defenderPool: RollWindowAttackPool;
}

export type PendingFightRollWindow = FightRollWindowCommon;
/** Angels of Death 的 COMBAT DOCTRINE（[AOD] p.6，Stage 64 §70）。 */
export const COMBAT_DOCTRINE_IDS = ["devastator", "tactical", "assault"] as const;
export type CombatDoctrineId = (typeof COMBAT_DOCTRINE_IDS)[number];

export interface AdaptiveTacticSwap {
  /** 被替换的副 Chapter Tactic（原选择）。 */
  from: string;
  /** 本 TP 临时替代的 Chapter Tactic。 */
  to: string;
}

/**
 * WRATH OF VENGEANCE（[AOD] p.7，Stage 65 §71）响应窗口：
 * 友方 ANGEL OF DEATH 干员反制完成第一个 1AP 动作后、反制结束前打开；
 * 使用该 Firefight ploy（1CP）可获得一个额外的免费 1AP 动作（须与第一个动作 kind 不同），
 * 放弃则反制正常结束。
 */
export interface PendingWrathOfVengeanceState {
  team: TeamId;
  operativeId: string;
  /** 第一个反制动作的 kind（第二个动作必须不同）。 */
  firstActionKind: ActionKind;
}

export type PendingRollWindowState = PendingShootRollWindow | PendingFightRollWindow;

/**
 * DEVASTATING ONSLAUGHT（[LG] p.2，Stage 69 §77）第二段响应窗口：
 * 敌方干员激活或反制结束时，友方 BUTCHER 可选一名 2″ 内敌方干员并做一次免费 Charge
 * （可把 Conceal 改为 Engage、最多移动 2″、必须停在所选目标 control range 内），或放弃。
 * 可选键：仅在满足触发条件时写入，关闭即删除；旧状态不含该键。
 */
export interface PendingDevastatingOnslaughtState {
  /** 响应方阵营（本次响应的决定方）。 */
  team: TeamId;
  /** 获得本次机会的 BUTCHER 干员 id。 */
  operativeId: string;
  /** 刚刚结束激活或反制的敌方阵营，用于窗口关闭后继续原交接。 */
  lastActorTeam: TeamId;
}

/**
 * TILTING SHIELDS（[AOD] p.8, p.10，Stage 66 补齐）响应窗口：
 * 友方 ANGEL OF DEATH 干员 fighting 或 retaliating 时，在对手掷出攻击骰之后、任何重掷之前，
 * 该阵营可使用装备（每 TP 一次）使对手本序列攻击骰结果 <6 不能保留为 critical success。
 * 窗口保存双方尚未分类 / 重掷的初始骰面；关闭后由 combat.ts 继续自动重掷与后续结算。
 */
export interface PendingTiltingShieldsState {
  actionKind: "fight" | "hatchway_fight" | "on_guard_interrupt";
  actorId: string;
  actorTeam: TeamId;
  counteracting: boolean;
  interruptedOperativeId?: string;
  interruptedTeam?: TeamId;
  attackerTeam: TeamId;
  defenderTeam: TeamId;
  attackerId: string;
  defenderId: string;
  attackerWeaponId: string;
  defenderWeaponId: string;
  shockAssault: boolean;
  defenderCannotRetaliate: boolean;
  /** 双方初始攻击骰面（未分类、未自动重掷）。 */
  attackerInitial: number[];
  defenderInitial: number[];
  /** 可响应此窗口的阵营（按起手顺序；每方至多一次使用机会）。 */
  eligibleTeams: TeamId[];
  /** 已决定（使用或放弃）的阵营。 */
  resolvedTeams: TeamId[];
  /** 已被 Tilting Shields 封锁 <6 转 critical 的攻击骰所属阵营。 */
  blockedAttackTeams: TeamId[];
  /** 当前等待响应的阵营。 */
  turn: TeamId;
}

/**
 * AUSPEX（[AOD] p.8，Stage 66 补齐）：本次激活/反制结束前，该 AOD 干员 8″ 内敌方干员不能被遮蔽。
 * 可选键：只在某阵营使用 AUSPEX 后写入；激活/反制结束、进入下一 TP 时清除。
 */
export interface AuspexEffectState {
  team: TeamId;
  operativeId: string;
}

/** Heroic Leader（[AOD] p.1, p.10）每 TP 三选一的效果来源（Stage 67）。 */
export type HeroicLeaderOption = "firefight_ploy" | "combat_doctrine" | "adjust_doctrine";

/**
 * OPTICS 持续效果（[AOD] p.3，Stage 67）：Eliminator Sniper 使用 OPTICS 后，
 * 直到其下次激活开始，该干员射击时敌方干员不能被遮蔽。可选状态键。
 */
export interface OpticsEffectState {
  team: TeamId;
  operativeId: string;
}

/** 远征单场战斗的固化来源；只出现在新远征全灭决斗，旧状态不写此键。 */
export interface CampaignBattleContext {
  version: 1;
  chapterId: string;
  nodeId: string;
  battleId: string;
  rank: number;
  bonus: { wounds: number; weaponAttack: number; weaponHit: number };
  /** 战斗中冻结的官方职责来源；引擎干员不保存 role，快照据此核对加值与甲型。 */
  roles: Record<string, string>;
  armor: Record<string, string>;
  paint: string;
}

export interface GameState {
  /** 规则版本戳：第 3 版 + 官方更新批次号（N6）。 */
  edition: string;
  /** 对局模式（开放对战 / 任务包）；决定部署区来源与 VP 结算（§13）。 */
  mode: GameMode;
  /** 双方阵营 id（顺序只用于掷骰归属，不表示先后）。 */
  teams: TeamId[];
  /**
   * 任务运行时规则（仅 mission 且任务定义带 rules 时存在；缺省不写键 ⇒ 旧状态哈希不变）。
   */
  missionRules?: MissionRuntimeRules;
  /** Approved Ops 2026 secondary-source runtime; absent from legacy states/hashes. */
  approvedOps?: ApprovedOpsState;
  /** 可选全灭决斗规则（open_play 上的版本化规则）；缺省不写键，旧状态和哈希不变。 */
  eliminationRules?: { version: 1 };
  /** 显式全灭决斗场。只有 eliminationRules 对局可带；省略仍是旧开放对战。 */
  eliminationArena?: EliminationArenaState;
  /** 远征战斗来源及开局已固化到有效干员的加值说明；缺省为普通决斗。 */
  campaign?: CampaignBattleContext;
  /**
   * Facing the Firing 随机确定的中立 killzone edge（仅 setup 规则启用时写入；旧状态不写键）。
   */
  massifBallistusEdge?: KillzoneEdge;
  phase: Phase;
  /** 当前 Turning Point 序号；setup/deploy 阶段为 0。 */
  tp: number;
  /** 仅 phase === "turning_point" 时非 null。 */
  subPhase: TurningPointPhase | null;
  /** 仅 subPhase === "strategy" 时非 null。 */
  strategyStep: StrategyStep | null;
  /** 本 TP 拥有 initiative 的一方；setup 阶段为 null，部署前随机决定。 */
  initiative: TeamId | null;
  /** 当前行动方：部署批次 / 策略 gambit 轮次 / 火拼激活。 */
  activeTeam: TeamId | null;
  /** 掷骰后等待决定 initiative 归属的一方；无待决为 null。 */
  initiativeDecider: TeamId | null;
  /** 正在进行中的激活/反制所属干员；火拼阶段同一时刻只能有一枚。 */
  activeOperativeId: string | null;
  /** true = activeOperativeId 正在执行 counteract（expended 干员的一次免费 1AP 动作）。 */
  counteracting: boolean;
  /** 非 null = 一次嵌入 Operate Hatch 的 Dash/Reposition 尚未用 finish_move 走完剩余移动。 */
  pendingMove: PendingMoveState | null;
  /** 非 null 时：该阵营拥有 on guard 打断窗口（敌方刚做完一个动作，[TW] p.7）。 */
  guardWindow: TeamId | null;
  /** 当前敌方激活是否已经用过 on guard 打断（每次敌方激活限一次，[TW] p.7）。 */
  guardInterruptUsed: boolean;
  /** 策略阶段每个玩家最近一次选择是否为 pass（连续两次 pass 结束 strategy phase）。 */
  gambitPassed: Record<TeamId, boolean>;
  /** 本 TP 每个玩家已用过的 strategic gambit id（每个 STRATEGIC GAMBIT 每 TP 限一次）。 */
  gambitsUsed: Record<TeamId, string[]>;
  /**
   * 本 TP 每个玩家已用过的 firefight ploy id（除 Command Re-roll 外每 TP 每种限一次）。
   * 可选键：只在一方首次使用 firefight ploy 后写入；旧状态不含该键，状态哈希不变。
   */
  firefightPloysUsed?: Record<TeamId, string[]>;
  /**
   * Unending Bloodshed（[LG] p.7）：Fight 中途失能后、移出战场前的响应窗口。
   * 可选键：只在失能的 LEGIONARY KHORNE 尚有未结算成功、CP 足够且本 TP 未用时写入。
   */
  pendingUnendingBloodshed?: PendingUnendingBloodshedState;
  /**
   * DEVASTATING ONSLAUGHT 第二段响应窗口（[LG] p.2，Stage 69 §77）。可选键：
   * 仅在敌方激活/反制结束且响应方 BUTCHER 在场、2″ 内有合格目标时写入。
   */
  pendingDevastatingOnslaught?: PendingDevastatingOnslaughtState;
  /**
   * WRATH OF VENGEANCE（[AOD] p.7，Stage 65 §71）：反制首动作后的响应窗口（可选）。
   * 与 `wrathExtraAction` 互斥；只在满足条件时写入，旧状态不含该键。
   */
  pendingWrathOfVengeance?: PendingWrathOfVengeanceState;
  /**
   * WRATH OF VENGEANCE 已使用后授予的额外免费 1AP 动作（可选）；第二个动作完成后清除并结束反制。
   */
  wrathExtraAction?: PendingWrathOfVengeanceState;
  /**
   * COMBAT DOCTRINE（[AOD] p.6，Stage 64 §70）：本 TP 该阵营选定的 Doctrine；
   * 由 Combat Doctrine / Adjust Doctrine 写入，进入下一 TP 时清除。可选键，按需写入。
   */
  combatDoctrine?: Record<TeamId, CombatDoctrineId>;
  /**
   * ADAPTIVE TACTICS（[AOD] p.6，Stage 64 §70）：本 TP 临时替换的副 Chapter Tactic；
   * 使用时已改写该阵营干员的 `chapterTactics`，进入下一 TP 时按本文档还原并清除本键。
   */
  adaptiveTactics?: Record<TeamId, AdaptiveTacticSwap>;
  /**
   * 掷骰后响应窗口（Command Re-roll，Stage 61 §66）。可选键：只在掷骰后仍有可重掷骰子、
   * 相关方 CP 足够时写入；旧状态不含该键，状态哈希不变。与 pendingUnendingBloodshed 互斥。
   */
  pendingRollWindow?: PendingRollWindowState;
  /**
   * TILTING SHIELDS 响应窗口（Stage 66 补齐）。可选键：仅在 AOD 干员 fighting/retaliating 且
   * 对手已掷初始攻击骰、装备未用、进入重掷前写入；旧状态不含该键。
   */
  pendingTiltingShields?: PendingTiltingShieldsState;
  /**
   * AUSPEX 持续效果（Stage 66 补齐；[AOD] p.8）：至本次激活/反制结束，该 AOD 干员 8″ 内
   * 敌方干员不能被遮蔽。可选键，仅使用后写入。
   */
  auspexEffect?: AuspexEffectState;
  /**
   * OPTICS 持续效果（[AOD] p.3，Stage 67）：可同时有多名 Eliminator Sniper（双方各一）生效；
   * 在该干员下次激活开始时（setOrder）清除。可选键，仅使用后写入。
   */
  opticsEffects?: OpticsEffectState[];
  /**
   * Heroic Leader（[AOD] p.1, p.10，Stage 67）：本 TP 该阵营已用掉的选项（每 TP 三选一）。
   * 进入下一 TP / Ready step 时清除。可选键，按需写入。
   */
  heroicLeaderUsedThisTp?: Partial<Record<TeamId, HeroicLeaderOption>>;
  /**
   * Doctrine Warfare（[AOD] p.1–2, p.10，Stage 67）：每场战斗各 Doctrine 的 0CP 使用记录
   * （每项每场一次）。可选键，按需写入；整场保留。
   */
  doctrineWarfareUsed?: Partial<Record<TeamId, CombatDoctrineId[]>>;
  /**
   * Iron Halo（[AOD] p.1，Stage 67）：每场战斗一次的无视 Normal Dmg 记录。可选键，按需写入。
   */
  ironHaloUsed?: Partial<Record<TeamId, boolean>>;
  /**
   * Stage 68 §75：LEGIONARIES 数据卡专属能力的启用门。新对局（openPlay / mission 开局工厂）
   * 写入 true；旧状态、旧快照与冻结旧回放不含该键 ⇒ 所有被动能力不触发、动作不可用，
   * 保证旧状态/旧回放哈希不变（与 Stage 66 `equipment` 的可选键门控同口径）。
   */
  legionaryAbilities?: true;
  /**
   * IN THE EYES OF THE GODS（[LG] 数据卡，Stage 68 §75）：本 TP 该阵营 Aspiring Champion
   * 已用掉的一次「失能敌方后 +1 APL」。进入下一 TP / Ready step 时清除。可选键。
   */
  eyesOfTheGodsUsed?: Partial<Record<TeamId, true>>;
  /**
   * Siphon Life（[LG] 数据卡，Stage 68 §75）：本 TP 该阵营 Balefire Acolyte 已用掉的一次
   * 武器规则（Life Siphon / Fell Dagger）。进入下一 TP / Ready step 时清除。可选键。
   */
  siphonLifeUsedThisTp?: Partial<Record<TeamId, true>>;
  /**
   * UNLEASH DAEMON（[LG] 数据卡，Stage 68 §75）：每场一次记录（按干员 id；Anointed 唯一）。
   * 整场保留。可选键，按需写入。
   */
  unleashDaemonUsed?: Record<string, true>;
  /**
   * UNLEASH DAEMON 持续效果（[LG] 数据卡，Stage 68 §75）：使用后至战斗结束生效
   * （受伤 4+ −1、Daemonic Claw 获得 Ceaseless / Lethal 5+）。可选键，按需写入。
   */
  unleashDaemonActive?: Record<string, true>;
  /**
   * Infernal Pact（[LG] p.3, p.11）：每队每场一次的使用记录。
   * 可选键：只在某队首次使用后写入（覆盖本局所有阵营的 boolean key）；
   * 旧状态/旧快照不含该键 ⇒ 状态哈希不变。
   */
  infernalPactUsed?: Record<TeamId, boolean>;
  /**
   * 本 TP 各阵营「做过移动动作」的干员 id（仅该阵营本 TP 已用 quicksilver_speed 时条件写入）。
   * 可选键：旧状态/旧回放不含该键，状态哈希不变；每 TP Ready step 清零。
   */
  movedThisTp?: Record<TeamId, string[]>;
  /**
   * 战前装备选择（Stage 66 §72）：每队至多 4 项，id 见 `src/data/equipment.ts`。
   * 可选键：只有至少一方选择了装备时才写入；旧状态不含该键、哈希不变。
   */
  equipment?: Record<TeamId, string[]>;
  /**
   * 装备「每 TP 一次」效果的使用记录（Stage 66 §72：Purity Seals 等）；
   * 首次使用时写全队键，进入下一 TP 时清除。旧状态不含该键。
   */
  equipmentUsedThisTp?: Record<TeamId, string[]>;
  /** 任务给定的双方部署区（英寸坐标多边形）；deploy 只认这里。 */
  dropZones: Record<TeamId, Point[]>;
  operatives: Operative[];
  /** 已失能并移出棋盘的干员 id，按失能顺序累积（战报与任务计分用）。 */
  casualties: string[];
  objectives: ObjectiveState[];
  terrain: TerrainFeature[];
  /** Hatchway / breach point；没有 Close Quarters 地形的对局为空数组。 */
  accessPoints: AccessPointFeature[];
  /** Teleport pad；没有 Tomb World 地形的对局为空数组。传送需要恰好两个（[TW] p.5）。 */
  teleportPads: TeleportPadFeature[];
  /** 终局胜负；仅 phase === "game_end" 时非 null（§14）。 */
  result: BattleResult | null;
  vp: Record<TeamId, number>;
  /** VP 流水；开放对战与尚未接入的任务模式恒为空（§14）。 */
  vpLedger: VpEvent[];
  cp: Record<TeamId, number>;
  cpLedger: CpEvent[];
  rng: RngState;
}

/**
 * v4 的修订点：cost 从单个数字变成对象。
 * 没有 cp 字段，重掷与战略诡计在类型层无处安放。
 */
export interface ActionCost {
  ap: number;
  cp?: number;
}

/** 伤害来源类别（战报统计用；不写入 GameState，不改变状态哈希）。 */
export type DamageKind = "shoot" | "fight" | "devastating" | "breach" | "hot";

/**
 * 一次实际扣除伤口的记录（`amount` 为实际扣除数，`rawAmount` 为规则名义伤害）。
 * 由可选 `DamageObserver` 在动作 apply 期间回调，供战报统计双方伤害输出；
 * 不强制记录、不改变任何纯函数状态与回放哈希（N2）。
 */
export interface DamageEvent {
  kind: DamageKind;
  sourceOperativeId: string;
  sourceTeam: TeamId;
  targetOperativeId: string;
  targetTeam: TeamId;
  amount: number;
  rawAmount: number;
  weaponId?: string;
}

export type DamageObserver = (event: DamageEvent) => void;

/**
 * v4 在 Action 签名里引用了 Context 却没定义它。此处补上：
 * 动作需要、但不属于对局状态的东西——规则参数，以及可选的伤害观察者（战报统计用）。
 */
export interface Context {
  readonly params: RuleParams;
  readonly damageObserver?: DamageObserver;
}

/**
 * 动作中途做不完时返回它。引擎据此**丢弃新状态、保留旧状态**，
 * AP 与 CP 自然没扣——这就是「动作无法完成则回滚」的代码形态（v4 §3.1）。
 */
export interface ActionAborted {
  readonly aborted: true;
  readonly reason: string;
}

export interface Action {
  readonly id: string;
  readonly kind: ActionKind;
  readonly actorId: string;
  readonly cost: ActionCost;
  /**
   * 可序列化的动作参数（M7，v4 §4.7「重放动作序列能完全复原整局」）。
   * 由各动作工厂填写；commit 把它随 ReplayStep 写入回放日志，
   * 重放时用 actionSpec.ts 的 actionFromSpec 重建等价 Action。
   * 手工拼的闭包动作没有 spec，因此不能进入可重放日志。
   */
  readonly spec?: ActionSpec;
  /** 仅在 cost.cp 存在时必填：扣 CP 的理由，进 cpLedger 用。 */
  readonly cpReason?: CpReason;
  /**
   * 该动作同时包含/视为的其他动作种类（如移动动作中嵌入 Operate Hatch，[TW] p.3）。
   * 引擎闸门会逐一检查「同一动作一次激活只能做一次」，payCost 会一并记入 actionsUsed。
   */
  readonly includesActions?: readonly ActionKind[];
  /**
   * 动态成本（可选）：按当前状态计算实际成本，优先于静态 cost。
   * 用于「符合条件则少花 AP」类规则（如 Breach 减费，[TW] p.4）；
   * 引擎在闸门、扣费与回放步中统一使用解析后的成本。
   */
  effectiveCost?: (state: GameState, params: RuleParams) => ActionCost;
  canExecute(state: GameState, ctx: Context): boolean;
  apply(state: GameState, ctx: Context): GameState | ActionAborted;
}

/**
 * 可序列化的动作参数（M7）：重建动作所需的全部非状态输入。
 * 与 ActionKind 一一对应；`"unique"`（数据卡专属动作）自 Stage 21（§25）起携带
 * `abilityId` 与可选目标参数，重建时由 `uniqueAction` + 能力注册表还原。
 * 坐标用 Point 字面量，参数对象按 kind 区分，可无歧义 JSON 往返。
 */
export type ActionSpec =
  | ApprovedOpsActionSpec
  | {
      id: string;
      kind: "reposition" | "dash" | "fall_back" | "charge";
      actorId: string;
      to: Point;
      /** 仅移动动作可带：Teleport pad 传送（[TW] p.5）。 */
      teleport?: true;
      /** 仅 Reposition / Dash 可带：途中 Operate Hatch（[TW] p.3）。 */
      hatch?: { accessPointId: string; waypoint: Point };
    }
  | {
      /**
       * DEVASTATING ONSLAUGHT 免费受限 Charge（[LG] p.2，Stage 69 §77）：targetId 为本次所选目标，
       * 落点必须在其 control range 内；非传送移动硬上限 2″。
       */
      id: string;
      kind: "onslaught_charge";
      actorId: string;
      targetId: string;
      to: Point;
      teleport?: true;
    }
  | { id: string; kind: "finish_move" | "deploy"; actorId: string; to: Point }
  | {
      id: string;
      kind: "shoot";
      actorId: string;
      targetId: string;
      weaponId?: string;
      secondaryTargetIds?: string[];
      /**
       * MALIGNANT AURA（[LG] p.8）Shoot 变体：仅当作为该 ploy 变体使用时写 `true`；
       * 旧动作缺省不写该键。
       */
      malignantAura?: true;
      /** AUSPEX（[AOD] p.8）：Shoot 选目标时使用装备（每 TP 一次）；旧动作缺省不写该键。 */
      auspex?: true;
    }
  | {
      id: string;
      kind: "fight";
      actorId: string;
      targetId: string;
      weaponId?: string;
      defenderWeaponId?: string;
      /** Shock Assault（[AOD] p.7）：Charge 后同激活 Fight 的可选火拼 ploy 变体。 */
      shockAssault?: true;
    }
  | { id: string; kind: "operate_hatch" | "breach"; actorId: string; accessPointId: string }
  | { id: string; kind: "initiate_transmission"; actorId: string; objectiveId: string }
  | {
      id: string;
      kind: "hatchway_fight";
      actorId: string;
      accessPointId: string;
      targetId: string;
      weaponId?: string;
      defenderWeaponId?: string;
    }
  | {
      id: string;
      kind: "on_guard_interrupt";
      actorId: string;
      variant: "shoot" | "fight" | "hatchway_fight";
      targetId: string;
      accessPointId?: string;
      weaponId?: string;
      secondaryTargetIds?: string[];
      defenderWeaponId?: string;
    }
  | {
      id: string;
      kind: "spend_cp";
      actorId: string;
      cpCost: number;
      diceCount: number;
      reason: SpendCpReason;
    }
  | { id: string; kind: "activate"; actorId: string; order: Order }
  | {
      id: string;
      kind: "choose_drop_zone";
      actorId: string;
      edge: "top" | "bottom" | "left" | "right";
    }
  | { id: string; kind: "choose_initiative"; actorId: string; chosenTeam: TeamId }
  | {
      id: string;
      kind: "strategic_gambit";
      actorId: string;
      ployId: string;
      /** COMBAT DOCTRINE：选择的 Doctrine（仅 combat_doctrine 可用）。 */
      doctrine?: CombatDoctrineId;
      /** ADAPTIVE TACTICS：被替换的副战规与替代者（仅 adaptive_tactics 可用）。 */
      tacticFrom?: string;
      tacticTo?: string;
    }
  | {
      id: string;
      kind: "firefight_ploy";
      actorId: string;
      ployId: string;
      /** Sickening Captivation 等需要目标的 firefight ploy；旧动作缺省不写该键。 */
      targetId?: string;
      /** Unending Bloodshed：选择一枚尚未结算的 normal / critical success 反击。 */
      success?: "normal" | "critical";
      /** ADJUST DOCTRINE：改选后的 COMBAT DOCTRINE（仅 adjust_doctrine 可用）。 */
      doctrine?: CombatDoctrineId;
    }
  | {
      /**
       * Heroic Leader（[AOD] p.1, p.10，Stage 67）：Space Marine Captain 每次 TP 一次，
       * 在激活友方 AOD 干员时使用 Combat Doctrine strategy ploy（正常付 CP）。
       */
      id: string;
      kind: "heroic_leader_combat_doctrine";
      actorId: string;
      doctrine: CombatDoctrineId;
    }
  | {
      /**
       * Infernal Pact（[LG] p.3, p.11）：激活开始时把友方 LEGIONARY WARRIOR 的
       * Marks of Chaos 关键词改为 `mark`；0AP/0CP，每队每场一次。
       */
      id: string;
      kind: "infernal_pact";
      actorId: string;
      mark: string;
    }
  | {
      /**
       * 数据卡专属动作（M9 打磨 §25）：`abilityId` 指向一份注册的数据卡能力定义；
       * 目标参数按该定义的 `target` 种类携带（操员 id / 落点 / 无）。
       */
      id: string;
      kind: "unique";
      actorId: string;
      abilityId: string;
      targetId?: string;
      to?: Point;
    }
  | {
      id: string;
      kind: "command_re_roll";
      actorId: string;
      /** 重掷攻击骰池还是防御骰池（按窗口可行动方与窗口类型判定归属阵营）。 */
      pool: "attack" | "defence";
      /** 骰池下标（0 起）。 */
      dieIndex: number;
    }
  | {
      id: string;
      kind:
        | "guard"
        | "end_activation"
        | "counteract"
        | "skip_guard"
        | "skip_unending_bloodshed"
        | "pass_command_reroll"
        | "skip_wrath_of_vengeance"
        | "use_tilting_shields"
        | "decline_tilting_shields"
        | "optics"
        | "unleash_daemon"
        | "skip_counteract"
        | "skip_devastating_onslaught"
        | "pass_gambit"
        | "start_deployment"
        | "roll_initiative";
      actorId: string;
    };

export interface ReplayStep {
  seq: number;
  /** 部署与侦察阶段的动作也要记，不能只记 TP 内的（v4 §4.7）。 */
  phase: Phase;
  actorId: string;
  actionId: string;
  actionKind: ActionKind;
  cost: ActionCost;
  /** 本次结算消耗了几个随机数。 */
  rngDraws: number;
  /**
   * 动作参数（M7）。由 commit 从 Action.spec 写入；缺了它该步无法重建（重放会被拒）。
   * 兼容旧快照/手工测试步骤，故为可选；完整引擎对局产生的每一步都带它。
   */
  action?: ActionSpec;
}

/** 效用评分的分数项权重（v4 §4.5）。 */
export type Weights = Record<string, number>;

export interface ReplayLog {
  seed: string;
  /** 跨版本拒绝重放（N6）。 */
  edition: string;
  steps: ReplayStep[];
  /** 按 TP 序号存 LLM 返回的权重；无 LLM 时为 {}。缺了它 N2 在 LLM 层失效（v4 §4.5）。 */
  llmWeights: Record<number, Weights>;
}
