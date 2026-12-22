/**
 * 引擎需要的规则参数。
 *
 * 取值来源：Warhammer Community 官方免费 PDF，逐条见 rules-notes.md 与下方引用。
 * 主要依据是 Lite Rules（[LR]，3 页）与 Core Rules: Update Log（[UL]，9 页）。
 * **不属于**这里的：每枚干员的 MOVE / APL / SAVE / WOUNDS——那些是数据卡属性，
 * 挂在 Operative 上（rules-notes §0 第 2 条）。
 */
export interface RuleParams {
  /** 规则版本戳：第 3 版 + 官方更新批次号。 */
  edition: string;

  /** 一局几个 Turning Point。[LR] p.1「A battle includes four turning points (unless specified otherwise)」 */
  turningPoints: number;
  /** 棋盘尺寸（英寸）。[LR] p.1「a killzone – 30" x 22" game board」 */
  board: { widthIn: number; depthIn: number };
  /** 部署区：距己方 killzone 边多宽。[LR] p.1「drop zone is within 3" of their killzone edge」 */
  dropZoneDepthIn: number;
  /** 每次部署放多少（占全队比例，向上取整）。[LR] p.1「one third of their kill team (rounding up)」 */
  deployFraction: { numerator: number; denominator: number };

  /** Control range：可见且该距离以内，且相互成立。[LR] p.2 */
  controlRangeIn: number;
  /** 小于该距离不可能有掩体。[LR] p.2「it cannot be in cover while within 2" of the other operative」 */
  coverExemptIn: number;
  /** 重型地形若位于任一干员该距离以内，则该部分地形不算 intervening（不造成 Obscured）。[LR] p.2 */
  obscuredExemptIn: number;
  /** 掩体等级阈值——第 3 版是 Light / Heavy 两级，判定口径见 rules-notes §5。 */
  cover: {
    lightRatio: number;
    heavyRatio: number;
  };

  /** 开局 CP。[LR] p.1「Players start the battle with 2CP each」 */
  startCp: number;
  /** 首个 Strategy phase 双方各获得的 CP。[LR] p.1 */
  firstStrategyPhaseCp: number;
  /** 之后每个 Strategy phase：有先手者 / 无先手者。[LR] p.1 */
  laterStrategyPhaseCp: { withInitiative: number; withoutInitiative: number };
  /** Ploy 通用费用。[LR] p.1「Ploys cost 1CP each」 */
  ployCostCp: number;

  /** 各通用动作的 AP 费用。[LR] p.1 的动作卡右上角 */
  apCost: {
    reposition: number;
    dash: number;
    fallBack: number;
    charge: number;
    shoot: number;
    fight: number;
    /** Guard（Close Quarters 通用动作，1AP；[TW] p.7）。 */
    guard: number;
    /** Operate Hatch（Close Quarters 通用动作，1AP；[TW] p.3）。 */
    operateHatch: number;
    /** Hatchway Fight（Close Quarters 通用动作，1AP，视为 Fight；[TW] p.7）。 */
    hatchwayFight: number;
    /** Breach（Close Quarters 任务动作，基础 2AP；[TW] p.4）。 */
    breach: number;
  };
  /**
   * Breach 减费与效果取值（[TW] p.4）：
   * 符合条件少花 discountAp（最低 minAp）；另一侧每名干员各掷 1D6，≥ effectOn 时
   * APL −aplPenalty 直到其下次激活结束，并受 ceil(骰点 / 2) 伤害。
   */
  breach: {
    discountAp: number;
    minAp: number;
    effectOn: number;
    aplPenalty: number;
  };
  /**
   * Teleport pad（[TW] p.5，Killzone: Tomb World）：
   * - fromTp：从第几个 TP 的「开始」起可传送（原文 from the start of the second turning point）；
   * - clearanceIn：equipment terrain 不能设在其多少英寸内（装备布置系统尚未实现，仅存参数）。
   */
  teleportPad: {
    fromTp: number;
    clearanceIn: number;
  };
  /** Hatchway Fight 选敌距离：access point 另一侧 2" 内（[TW] p.7）。 */
  hatchwayFightRangeIn: number;
  /**
   * Killzone: Tomb World / Close Quarters 的 Condensed Environment（[TW] p.7）：
   * 带 Blast、Torrent 和/或 x" Devastating 的武器同时获得 Lethal 5+。普通对局为 false。
   */
  condensedEnvironment: boolean;
  /** Dash 的移动上限（与 Move 取小）。[LR] p.1「cannot move more than 3" or climb」 */
  dashCapIn: number;
  /** Charge 在 Move 之外多走的距离。[LR] p.1「can move an additional 2"」 */
  chargeBonusIn: number;
  /** Counteract 免费动作的 AP 上限与移动上限。[LR] p.1；[UL] p.3 排除 Guard */
  counteract: { apCap: number; moveCapIn: number };

  /** 防御骰枚数。[LR] p.2 第 4 步「Defender rolls defence dice – three D6」 */
  defenceDiceCount: number;
  /** Injured（剩余伤口 < 起始的一半）时的惩罚。[LR] p.2 */
  injured: { movePenaltyIn: number; hitPenalty: number };

  /** 布进部署区时，基座边缘到区界的最小距离。第 3 版要求「完全位于」区内，即 0。[LR] p.1 */
  deployEdgeBufferIn: number;
}

/**
 * 第 3 版实测参数。默认全部来自上面的引用；
 * 只有 cover.lightRatio / heavyRatio 是例外——Lite Rules 给的是「有/无掩体 + 一枚白送防御骰」，
 * 并没有可见比例阈值，那两个数是**把规则口径映射到采样实现所需的工程阈值**，
 * 待 M2 用真实地形场景校准。此处显式标注，不当作规则事实。
 */
export const KT3_PARAMS: RuleParams = {
  edition: "kt3-ulog-2026-11",
  turningPoints: 4,
  board: { widthIn: 30, depthIn: 22 },
  dropZoneDepthIn: 3,
  deployFraction: { numerator: 1, denominator: 3 },
  controlRangeIn: 1,
  coverExemptIn: 2,
  obscuredExemptIn: 1,
  cover: { lightRatio: 0.75, heavyRatio: 0.5 },
  startCp: 2,
  firstStrategyPhaseCp: 1,
  laterStrategyPhaseCp: { withInitiative: 1, withoutInitiative: 2 },
  ployCostCp: 1,
  apCost: {
    reposition: 1,
    dash: 1,
    fallBack: 2,
    charge: 1,
    shoot: 1,
    fight: 1,
    guard: 1,
    operateHatch: 1,
    hatchwayFight: 1,
    breach: 2,
  },
  breach: {
    discountAp: 1,
    minAp: 1,
    effectOn: 4,
    aplPenalty: 1,
  },
  teleportPad: {
    fromTp: 2,
    clearanceIn: 2,
  },
  hatchwayFightRangeIn: 2,
  condensedEnvironment: false,
  dashCapIn: 3,
  chargeBonusIn: 2,
  counteract: { apCap: 1, moveCapIn: 2 },
  defenceDiceCount: 3,
  injured: { movePenaltyIn: 2, hitPenalty: 1 },
  deployEdgeBufferIn: 0,
};

/** Killzone: Tomb World / Close Quarters 对局参数：仅打开 Condensed Environment（[TW] p.7）。 */
export const KT3_TOMB_WORLD_PARAMS: RuleParams = { ...KT3_PARAMS, condensedEnvironment: true };

/** 旧名字保留给测试夹具引用。 */
export const TEST_PARAMS = KT3_PARAMS;

/** M0 未完成时，参数文件里的每个取值都还是 null。引擎拒绝在这种状态下开局。 */
export function assertComplete(p: Partial<RuleParams> & { cover?: Partial<RuleParams["cover"]> }): asserts p is RuleParams {
  const missing: string[] = [];
  const req: (keyof RuleParams)[] = [
    "edition",
    "turningPoints",
    "board",
    "dropZoneDepthIn",
    "deployFraction",
    "controlRangeIn",
    "coverExemptIn",
    "obscuredExemptIn",
    "cover",
    "startCp",
    "firstStrategyPhaseCp",
    "laterStrategyPhaseCp",
    "ployCostCp",
    "apCost",
    "breach",
    "teleportPad",
    "hatchwayFightRangeIn",
    "condensedEnvironment",
    "dashCapIn",
    "chargeBonusIn",
    "counteract",
    "defenceDiceCount",
    "injured",
    "deployEdgeBufferIn",
  ];
  for (const k of req) if (p[k] === null || p[k] === undefined) missing.push(k);
  if (p.cover) {
    if (p.cover.lightRatio === null || p.cover.lightRatio === undefined) missing.push("cover.lightRatio");
    if (p.cover.heavyRatio === null || p.cover.heavyRatio === undefined) missing.push("cover.heavyRatio");
  }
  if (missing.length > 0) {
    throw new Error(
      `规则参数未填全，缺 ${missing.join(", ")}。取值必须来自官方 PDF 并在 rules-notes.md 标页码，` +
        `不得凭记忆或按第 2 版假设填写。`,
    );
  }
}
