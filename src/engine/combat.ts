import { baseGap } from "../geometry";
import { countAssistingOperatives } from "./assist";
import { approvedOpsOnKill } from "./approvedOps";
import {
  camoCloakDoublesStealthyCoverSave,
  camoCloakIgnoresSaturate,
  hasLegionaryAbility,
  ironHaloAvailable,
  markIronHaloUsed,
  pruneOpticsEffects,
} from "./abilities";
import { applyPuritySealsToAttackPool, equipmentUsedThisTp, teamHasEquipment } from "./equipment";
import {
  applyAplPenalty,
  applyStun,
  coverProfile,
  findOperative,
  inControlRange,
  inCover,
  isInjured,
  isObscured,
  isVisible,
} from "./engine";
import type { RuleParams } from "./params";
import {
  aodIndomitusRetain,
  bloodForBloodGodFirstStrike,
  doctrineAppliesToFight,
  doctrineAppliesToShoot,
  fickleFatesDefenceRetain,
  ignoresInjuredStats,
  implacableDefenceMods,
  quicksilverMoved,
  quicksilverWorsensMeleeHit,
  teamUsedStrategyPloy,
} from "./ploys";
import { markAttackWeapon, markOfChaos } from "./marks";
import { preRoll, resolve } from "./rng";
import type {
  DamageKind,
  DamageObserver,
  GameState,
  Operative,
  PendingFightRollWindow,
  PendingRollWindowState,
  PendingShootRollWindow,
  PendingTiltingShieldsState,
  PendingUnendingBloodshedState,
  RollWindowAttackPool,
  RollWindowDefencePool,
  RollWindowDie,
  RollWindowPendingTarget,
  TeamId,
  Weapon,
} from "./types";
import {
  tacticGrantsDueller,
  tacticGrantsRending,
  tacticGrantsSaturate,
  tacticGrantsSharpshooter,
  tacticHardyCritOnFive,
  tacticIgnoresAplChanges,
  tacticStealthyCoverSave,
} from "./chapterTactics";
import {
  accurateRetainCount,
  effectiveHitStat,
  effectiveLethalThreshold,
  hasRule,
  rangeRuleOf,
  ruleSum,
  rulesOfType,
} from "./weapons";

/**
 * 射击与近战结算（[LR] p.2–3；[UL] p.3 修订）。
 *
 * 引擎的骰子全部来自确定性 RNG：调用方传入 DiceRoller，本模块不自己取随机数。
 * apply 用的 roller 由 stateDiceRoller 提供，每次掷骰直接推进 state.rng.drawn，
 * 因此 ReplayStep.rngDraws 能精确记录一次动作消耗了几颗骰子（N2）。
 *
 * 约定：resolve* 函数会修改传入的 state——调用前必须先 cloneState（actions.ts 已这样做）。
 * 规则原文留出的玩家选择（重掷哪颗、防御骰怎么分配、Fight 的 Strike/Block 选择等）
 * 由引擎取固定确定性策略，详见 rules-notes §7.4。
 */

export type DiceRoller = (count: number) => number[];

export function stateDiceRoller(state: GameState): DiceRoller {
  return (count: number) => {
    if (count <= 0) return [];
    const { roll, next } = preRoll(state.rng, count);
    state.rng = next;
    return resolve(state.rng.seed, roll);
  };
}

function ensureRoll(values: number[], expected: number): number[] {
  if (values.length !== expected) {
    throw new Error(`骰子数量不符：期望 ${expected} 颗，实际 ${values.length} 颗`);
  }
  for (const v of values) {
    if (!Number.isInteger(v) || v < 1 || v > 6) throw new RangeError(`骰点非法：${v}`);
  }
  return values;
}

/**
 * FICKLE FATES（[LG] p.7, p.11）第一段：友方 LEGIONARY 射击 ready 敌方时，
 * 本次攻击骰视为拥有 Balanced；若武器原本已有 Balanced，则视为拥有 Relentless。
 * 只返回给 rollAttackDice 使用的临时副本，不改武器数据、不改状态。
 */
function fickleFatesAttackWeapon(
  state: GameState,
  attacker: Operative,
  target: Operative,
  weapon: Weapon,
): Weapon {
  if (weapon.kind !== "ranged") return weapon;
  if (!attacker.keywords.includes("LEGIONARY")) return weapon;
  if (target.team === attacker.team || target.activationState !== "ready") return weapon;
  if (!teamUsedStrategyPloy(state, attacker.team, "fickle_fates")) return weapon;
  if (hasRule(weapon, "balanced")) {
    if (hasRule(weapon, "relentless")) return weapon;
    return { ...weapon, rules: [...weapon.rules, { type: "relentless" }] };
  }
  return { ...weapon, rules: [...weapon.rules, { type: "balanced" }] };
}

/** 武器若尚无 Balanced 则追加 Balanced（临时副本；不改武器数据）。 */
function withBalancedRule(weapon: Weapon): Weapon {
  if (hasRule(weapon, "balanced")) return weapon;
  return { ...weapon, rules: [...weapon.rules, { type: "balanced" }] };
}

/** COMBAT DOCTRINE（[AOD] p.6，Stage 64 §70）：射击时按距离给予 Balanced（Devastator >6″ / Tactical ≤6″）。 */
function aodDoctrineShootWeapon(
  state: GameState,
  attacker: Operative,
  target: Operative,
  weapon: Weapon,
): Weapon {
  if (weapon.kind !== "ranged") return weapon;
  if (!doctrineAppliesToShoot(state, attacker, baseGap(attacker, target))) return weapon;
  return withBalancedRule(weapon);
}

/** COMBAT DOCTRINE Assault：AOD 干员 fighting 或 retaliating 时近战武器获 Balanced。 */
function aodDoctrineFightWeapon(state: GameState, op: Operative, weapon: Weapon): Weapon {
  if (weapon.kind !== "melee") return weapon;
  if (!doctrineAppliesToFight(state, op)) return weapon;
  return withBalancedRule(weapon);
}

/** BLOOD FOR THE BLOOD GOD（[LG] p.6, p.11）第二段：友方 LEGIONARY KHORNE 近战武器两值 Dmg +1（上限 7）。 */
function fightWeaponDamage(
  state: GameState,
  operative: Operative,
  weapon: Weapon,
): { dmgNormal: number; dmgCrit: number } {
  const base = { dmgNormal: weapon.dmgNormal, dmgCrit: weapon.dmgCrit };
  if (weapon.kind !== "melee") return base;
  if (!operative.keywords.includes("LEGIONARY") || !operative.keywords.includes("KHORNE")) return base;
  if (!teamUsedStrategyPloy(state, operative.team, "blood_for_the_blood_god")) return base;
  return {
    dmgNormal: Math.min(7, weapon.dmgNormal + 1),
    dmgCrit: Math.min(7, weapon.dmgCrit + 1),
  };
}

// ---------------------------------------------------------------------------
// 攻击骰
// ---------------------------------------------------------------------------

export type AttackDieState = "normal" | "critical" | "fail";

export interface AttackDiceResult {
  /** 生效 Hit 值（含 Injured 修正）。 */
  hitStat: number;
  /** 最终 normal / critical 成功数（已计入 Accurate、重掷、Rending、Punishing、Severe）。 */
  normals: number;
  criticals: number;
  fails: number;
  /** 实际掷出的骰面（含重掷，按时间顺序）；不含 Accurate 直接保留的骰子。 */
  rolledValues: number[];
  /** Accurate 直接保留为 normal success 的骰子数。 */
  accurateNormals: number;
  /** Rending 转化的 critical 数。 */
  rendingCrits: number;
  /** Punishing 保留的 normal 数。 */
  punishingNormals: number;
  /** Severe 转化的 critical 数。 */
  severeCrits: number;
  /** 目标被遮蔽（本结果已按 Obscured 弃 1 成功并把 critical 降为 normal）。仅触发时写入。 */
  obscured?: true;
}

/**
 * 单颗攻击骰的定性（[LR] p.2）：
 * 1 恒为失败；6 恒为成功且 critical；≥ Hit 为成功；≥ Lethal x+ 为 critical。
 */
export function classifyAttackDie(value: number, hit: number, lethal: number | null): AttackDieState {
  if (value === 1) return "fail";
  if (value === 6) return "critical";
  if (value < hit) return "fail";
  if (lethal !== null && value >= lethal) return "critical";
  return "normal";
}

/**
 * SHARPSHOOTER 带来的额外 Accurate 1，与武器自带 Accurate 合并（[AOD] p.5）：
 * [LR] p.3「多个 Accurate x 可视为 Accurate 2」——无自带 Accurate 时保留 1 颗；
 * 已有 Accurate 时按 2 与自带取较好者（自带 Accurate 3 不因叠加变差）。
 */
export function effectiveAccurateRetain(op: Operative, weapon: Weapon): number {
  const base = accurateRetainCount(weapon);
  if (!tacticGrantsSharpshooter(op, weapon)) return base;
  return base === 0 ? 1 : Math.max(base, 2);
}

export interface AttackPoolBundle {
  attack: AttackDiceResult;
  pool: RollWindowAttackPool;
}

/** 由「已掷出的骰子 + 规则自动重掷后的骰面」重算最终攻击骰结果（不掷骰）。 */
export function attackResultFromPool(
  op: Operative,
  weapon: Weapon,
  pool: RollWindowAttackPool,
): AttackDiceResult {
  const obscured = pool.obscured === true;
  const critBlocked = obscured || pool.noCritConversion === true;
  let normals = pool.accurate;
  let criticals = 0;
  let fails = 0;
  const rolledNormalIndices: number[] = [];
  pool.dice.forEach((d, i) => {
    if (d.state === "critical") {
      // Obscured：全部 critical 按 normal 保留（且不能改为 critical）。
      if (obscured) normals++;
      else criticals++;
    } else if (d.state === "normal") {
      normals++;
      if (!obscured) rolledNormalIndices.push(i);
    } else fails++;
  });

  let rendingCrits = 0;
  // TILTING SHIELDS / Obscured：结果 <6 不能保留为 critical，Rending / Severe 及 Chapter Tactic 转化全部停用。
  // Chapter Tactic AGGRESSIVE：近战武器视为带 Rending（[AOD] p.4）。
  if (
    !critBlocked &&
    (hasRule(weapon, "rending") || tacticGrantsRending(op, weapon)) &&
    criticals > 0 &&
    rolledNormalIndices.length > 0
  ) {
    normals--;
    criticals++;
    rendingCrits = 1;
  }

  let punishingNormals = 0;
  // Punishing 把 fail 保留为 normal（不是 <6 转 critical）；Obscured 下无 critical 可依，故不触发。
  if (!obscured && hasRule(weapon, "punishing") && criticals > 0 && fails > 0) {
    fails--;
    normals++;
    punishingNormals = 1;
  }

  let severeCrits = 0;
  // Chapter Tactic SHARPSHOOTER：bolt 远程武器视为带 Severe（[AOD] p.5、p.10 勘误）。
  if (
    !critBlocked &&
    (hasRule(weapon, "severe") || tacticGrantsSharpshooter(op, weapon)) &&
    criticals === 0 &&
    normals > 0
  ) {
    normals--;
    criticals++;
    severeCrits = 1;
  }

  // Obscured（[LR] p.2–3）：攻击方必须舍弃 1 个成功（任意成功；固定策略优先normal——此时已全按 normal 计）。
  if (obscured) normals = Math.max(0, normals - 1);

  return {
    hitStat: pool.hitStat,
    normals,
    criticals,
    fails,
    rolledValues: [...pool.rolledValues],
    accurateNormals: pool.accurate,
    rendingCrits,
    punishingNormals,
    severeCrits,
    ...(obscured ? { obscured: true as const } : {}),
  };
}

export interface AttackRollFlags {
  /** TILTING SHIELDS：本池结果 <6 不能保留为 critical（Lethal/Rending/Severe 停用，6 仍为 critical）。 */
  noCritConversion?: boolean;
  /** Obscured：弃 1 个成功、全部 critical 按 normal 保留且不能改为 critical。 */
  obscured?: boolean;
}

export interface AttackRollPreparation {
  hitStat: number;
  lethal: number | null;
  accurate: number;
  toRoll: number;
}

/** 计算一次攻击骰掷骰的属性（Hit / Lethal / Accurate 与待掷枚数），不消耗随机数。 */
export function prepareAttackRoll(
  op: Operative,
  weapon: Weapon,
  params: RuleParams,
  extraHitWorsen = 0,
  extraHitImprove = 0,
  state?: GameState,
): AttackRollPreparation {
  const hitStat = effectiveHitStat(op, weapon, params, extraHitWorsen, extraHitImprove, state);
  const lethal = effectiveLethalThreshold(weapon, params);
  // Chapter Tactic SHARPSHOOTER 会给 bolt 远程武器额外 Accurate 1（合并口径见 effectiveAccurateRetain）。
  const accurate = Math.min(weapon.atk, effectiveAccurateRetain(op, weapon));
  const toRoll = Math.max(0, weapon.atk - accurate);
  return { hitStat, lethal, accurate, toRoll };
}

/** 掷初始攻击骰（不分类、不自动重掷）；供 TILTING SHIELDS 在重掷前暂停的路径使用。 */
export function rollInitialAttackDice(prep: AttackRollPreparation, roller: DiceRoller): number[] {
  return prep.toRoll > 0 ? ensureRoll(roller(prep.toRoll), prep.toRoll) : [];
}

/**
 * 从已掷初始骰面完成攻击骰结算：分类 → 规则自动重掷（Relentless / Ceaseless / Balanced）→ 结果。
 * 不消耗初始骰子的随机数（初始骰已由 rollInitialAttackDice 消耗）；自动重掷仍走 roller。
 */
export function completeAttackRoll(
  op: Operative,
  weapon: Weapon,
  prep: AttackRollPreparation,
  initial: readonly number[],
  roller: DiceRoller,
  flags: AttackRollFlags = {},
): AttackPoolBundle {
  const obscured = flags.obscured === true;
  const noCritConversion = flags.noCritConversion === true;
  const critBlocked = obscured || noCritConversion;
  const effectiveLethal = critBlocked ? null : prep.lethal;
  const values = ensureRoll([...initial], prep.toRoll);
  const rolled: RollWindowDie[] = values.map((value) => ({
    value,
    state: classifyAttackDie(value, prep.hitStat, effectiveLethal),
    rerolled: false,
  }));
  const rolledValues = values.slice();

  const rerollIndices = (indices: number[]): void => {
    const todo = indices.filter((i) => !rolled[i]!.rerolled);
    if (todo.length === 0) return;
    const fresh = ensureRoll(roller(todo.length), todo.length);
    todo.forEach((idx, k) => {
      const value = fresh[k]!;
      rolled[idx] = {
        value,
        state: classifyAttackDie(value, prep.hitStat, effectiveLethal),
        rerolled: true,
      };
      rolledValues.push(value);
    });
  };

  if (hasRule(weapon, "relentless")) {
    rerollIndices(rolled.flatMap((d, i) => (d.state === "fail" ? [i] : [])));
  }
  if (hasRule(weapon, "ceaseless")) {
    const byFace = new Map<number, number[]>();
    rolled.forEach((d, i) => {
      if (d.state !== "fail" || d.rerolled) return;
      const arr = byFace.get(d.value) ?? [];
      arr.push(i);
      byFace.set(d.value, arr);
    });
    if (byFace.size > 0) {
      let bestFace = Infinity;
      let bestIndices: number[] = [];
      for (const [face, indices] of byFace) {
        if (indices.length > bestIndices.length || (indices.length === bestIndices.length && face < bestFace)) {
          bestFace = face;
          bestIndices = indices;
        }
      }
      rerollIndices(bestIndices);
    }
  }
  if (hasRule(weapon, "balanced")) {
    const idx = rolled.findIndex((d) => d.state === "fail" && !d.rerolled);
    if (idx >= 0) rerollIndices([idx]);
  }

  const pool: RollWindowAttackPool = {
    dice: rolled.map((d) => ({ ...d })),
    accurate: prep.accurate,
    hitStat: prep.hitStat,
    lethal: prep.lethal,
    rolledValues: [...rolledValues],
    ...(noCritConversion ? { noCritConversion: true as const } : {}),
    ...(obscured ? { obscured: true as const } : {}),
  };
  return { attack: attackResultFromPool(op, weapon, pool), pool };
}

/**
 * 掷攻击骰并结算所有「掷骰阶段」武器规则，同时返回可序列化的骰池（供 Command Re-roll 窗口使用）。
 *
 * 固定策略（见 rules-notes §7.4）：
 * - Accurate x：保留 min(x, Atk) 颗为 normal success（不掷）；多重 Accurate 按 LR 视为 Accurate 2；
 * - Relentless → Ceaseless → Balanced 依次重掷尚未重掷的失败骰（每颗骰最多重掷一次，[UL] p.7）；
 * - Rending：有 critical 时把一颗**掷出的** normal 改成 critical
 *   （Accurate 直接保留的骰子不能再被 Rending 转化，[UL] p.7）；
 * - Punishing：有 critical 时把一颗失败骰保留为 normal success；
 * - Severe：没有 critical 时把一颗 normal 改成 critical（Devastating / Piercing Crits
 *   照常生效，Punishing / Rending 不因此触发，[LR] p.3；[UL] p.3）。
 * - 目标被遮蔽（Obscured）时：所有 critical 按 normal 保留、不能转 critical，并弃 1 个成功（[LR] p.2–3）；
 * - TILTING SHIELDS 响应时：结果 <6 不能保留为 critical（Lethal/Rending/Severe 停用）。
 */
export function rollAttackDiceWithPool(
  op: Operative,
  weapon: Weapon,
  params: RuleParams,
  roller: DiceRoller,
  extraHitWorsen = 0,
  extraHitImprove = 0,
  state?: GameState,
  flags: AttackRollFlags = {},
): AttackPoolBundle {
  const prep = prepareAttackRoll(op, weapon, params, extraHitWorsen, extraHitImprove, state);
  const initial = rollInitialAttackDice(prep, roller);
  return completeAttackRoll(op, weapon, prep, initial, roller, flags);
}

/** 攻击骰池最终确定（CR 窗口关闭/一次性结算时）：先结算 Purity Seals，再重算结果。 */
function finalizeAttackPool(
  state: GameState,
  op: Operative,
  weapon: Weapon,
  pool: RollWindowAttackPool,
): AttackDiceResult {
  applyPuritySealsToAttackPool(state, op, pool);
  return attackResultFromPool(op, weapon, pool);
}

export function rollAttackDice(
  op: Operative,
  weapon: Weapon,
  params: RuleParams,
  roller: DiceRoller,
  extraHitWorsen = 0,
  extraHitImprove = 0,
  state?: GameState,
): AttackDiceResult {
  return rollAttackDiceWithPool(op, weapon, params, roller, extraHitWorsen, extraHitImprove, state).attack;
}

// ---------------------------------------------------------------------------
// 防御骰与分配（Shoot 步骤 4–5）
// ---------------------------------------------------------------------------

export interface DefenceDiceResult {
  normals: number;
  criticals: number;
  /** 其中由 cover 直接保留、未掷骰的 normal success 数（0 或 1；STEALTHY 改保留为 critical 时为 0）。 */
  coverNormals: number;
  /** 最终失败骰数（不含被 Fickle Fates 保留为 normal success 的骰子）。 */
  fails: number;
  /** 实际掷出的骰面（不含 cover 直接保留的骰子）。 */
  rolls: number[];
}

export interface DefenceModifiers {
  inCover: boolean;
  saturate: boolean;
  /** 攻击方武器带 Brutal：防守方的 normal success 不能用于格挡，因此不自动保留 cover save。 */
  brutal?: boolean;
  piercing: number;
  piercingCrits: number;
  attackerCriticals: number;
}

/**
 * 防守方防御骰。[LR] p.2 第 4 步：
 * 3 枚 D6；≥ Save 为成功，6 为 critical，1 为失败。
 * 有 cover 时可以直接保留一枚防御骰为 normal success（固定策略：总是保留，少掷一颗；
 * 但武器带 Brutal 时 normal success 派不上用场，改为全部掷出，见 rules-notes §7.4）；
 * Saturate 时不能保留。Piercing x 少收 x 枚；Piercing Crits x 只在攻击方保有 critical 时少收 x 枚。
 *
 * Chapter Tactic STEALTHY（[AOD] p.5）：能保留 cover save 时，固定策略取「保留一枚为 critical success」
 * （instead of normal；critical 可挡 normal 或 critical，且敌方 Brutal 下仍有效），其余骰照常掷。
 * 引擎未建模 Vantage 的改进掩体（「不与 Vantage 叠加」无交互位，见 rules-notes §50.4）。
 *
 * FICKLE FATES 第二段（[LG] p.7）：传入 state 时，若目标是本 TP 已使用该 ploy 阵营的
 * ready LEGIONARY TZEENTCH 干员，且保有 critical success 与至少一枚 fail，
 * 固定策略把一枚 fail 保留为 normal success（fails -1、normals +1；不改变 rolls/coverNormals）。
 */
function classifyDefenceDie(
  value: number,
  save: number,
  hardyCritOnFive: boolean,
): RollWindowDie["state"] {
  if (value === 1) return "fail";
  if (value === 6 || (hardyCritOnFive && value >= 5)) return "critical";
  if (value >= save) return "normal";
  return "fail";
}

/** 由防御骰池重算防御骰结果（保留阶段含 Fickle Fates 转换；不掷骰）。 */
export function defenceResultFromPool(
  target: Operative,
  pool: RollWindowDefencePool,
  state?: GameState,
): DefenceDiceResult {
  const hardyCritOnFive = tacticHardyCritOnFive(target);
  let normals = pool.coverNormals;
  let criticals = pool.coverCriticals;
  let fails = 0;
  for (const die of pool.dice) {
    const st =
      die.converted === true
        ? die.state
        : classifyDefenceDie(die.value, target.save, hardyCritOnFive);
    if (st === "critical") criticals++;
    else if (st === "normal") normals++;
    else fails++;
  }
  // INDOMITUS（[AOD] p.6，Strategy ploy，Stage 63 §69）：掷出 2+ 枚 fail 时，弃 1 枚 fail
  // 并把另 1 枚保留为 normal success（保留阶段，重掷之后结算；按既有「can」自动口径）。
  if (state && fails >= 2 && aodIndomitusRetain(state, target)) {
    fails -= 1;
    normals += 1;
  }
  // FICKLE FATES 第二段发生在保留阶段（重掷之后）：保有 critical 与 fail 时，把一枚 fail 保留为 normal。
  if (state && fails > 0 && criticals > 0 && fickleFatesDefenceRetain(state, target)) {
    normals++;
    fails--;
  }
  return {
    normals,
    criticals,
    coverNormals: pool.coverNormals,
    fails,
    rolls: pool.dice.map((d) => d.value),
  };
}

export interface DefencePoolBundle {
  defence: DefenceDiceResult;
  pool: RollWindowDefencePool;
}

export function rollDefenceDiceWithPool(
  target: Operative,
  params: RuleParams,
  mods: DefenceModifiers,
  roller: DiceRoller,
  state?: GameState,
): DefencePoolBundle {
  const reduction = Math.max(0, mods.piercing + (mods.attackerCriticals > 0 ? mods.piercingCrits : 0));
  const poolCount = Math.max(0, params.defenceDiceCount - reduction);
  let coverNormals = 0;
  let coverCriticals = 0;
  let toRoll = poolCount;
  if (poolCount > 0 && mods.inCover && !mods.saturate) {
    if (tacticStealthyCoverSave(target)) {
      coverCriticals = 1;
      toRoll = poolCount - 1;
      // CAMO CLOAK（[AOD] p.3，Stage 67）：同时选了 STEALTHY 时可两项都用——额外保留 1 枚 normal cover save。
      // 固定策略：Brutal 下 normal 不能格挡，不保留；骰池不足 2 枚时只保留 critical。
      if (camoCloakDoublesStealthyCoverSave(target) && !mods.brutal && poolCount >= 2) {
        coverNormals = 1;
        toRoll = poolCount - 2;
      }
    } else if (!mods.brutal) {
      coverNormals = 1;
      toRoll = poolCount - 1;
    }
  }
  const rolls = toRoll > 0 ? ensureRoll(roller(toRoll), toRoll) : [];
  const hardyCritOnFive = tacticHardyCritOnFive(target);
  const dice: RollWindowDie[] = rolls.map((value) => ({
    value,
    state: classifyDefenceDie(value, target.save, hardyCritOnFive),
    rerolled: false,
  }));
  const pool: RollWindowDefencePool = { dice, coverNormals, coverCriticals };
  return { defence: defenceResultFromPool(target, pool, state), pool };
}

export function rollDefenceDice(
  target: Operative,
  params: RuleParams,
  mods: DefenceModifiers,
  roller: DiceRoller,
  state?: GameState,
): DefenceDiceResult {
  return rollDefenceDiceWithPool(target, params, mods, roller, state).defence;
}

export interface DefenceAllocation {
  blockedNormals: number;
  blockedCriticals: number;
  unblockedNormals: number;
  unblockedCriticals: number;
  /** 未被挡住的攻击骰造成的总伤害。 */
  damage: number;
}

interface AllocationState {
  damage: number;
  unNormals: number;
  unCrits: number;
}

function betterAllocation(a: AllocationState, b: AllocationState): boolean {
  if (a.damage !== b.damage) return a.damage < b.damage;
  if (a.unCrits !== b.unCrits) return a.unCrits < b.unCrits;
  return a.unNormals < b.unNormals;
}

/**
 * 防守方分配成功防御骰去挡攻击骰（[LR] p.2 第 5 步）：
 * normal 挡 normal；两枚 normal 挡一枚 critical；critical 挡 normal 或 critical。
 * Brutal：防守方只能用 critical 挡（[LR] p.3），normal 防御骰全部作废。
 *
 * 采用小规模 DP 求「总伤害最小」的确定性最优分配（骰子数量很小）。
 */
export function allocateDefence(
  attackNormals: number,
  attackCriticals: number,
  defenceNormals: number,
  defenceCriticals: number,
  opts: { dmgNormal: number; dmgCrit: number; brutal: boolean },
): DefenceAllocation {
  const memo = new Map<string, AllocationState>();
  const solve = (an: number, ac: number, dn: number, dc: number): AllocationState => {
    if (an <= 0 && ac <= 0) return { damage: 0, unNormals: 0, unCrits: 0 };
    const key = `${an},${ac},${dn},${dc}`;
    const cached = memo.get(key);
    if (cached) return cached;

    let best: AllocationState = {
      damage: Math.max(0, an) * opts.dmgNormal + Math.max(0, ac) * opts.dmgCrit,
      unNormals: Math.max(0, an),
      unCrits: Math.max(0, ac),
    };
    const consider = (next: AllocationState): void => {
      if (betterAllocation(next, best)) best = next;
    };

    if (dc > 0) {
      if (ac > 0) consider(solve(an, ac - 1, dn, dc - 1));
      if (an > 0) consider(solve(an - 1, ac, dn, dc - 1));
    }
    if (dn > 0 && !opts.brutal) {
      if (an > 0) consider(solve(an - 1, ac, dn - 1, dc));
      if (ac > 0 && dn >= 2) consider(solve(an, ac - 1, dn - 2, dc));
    }
    memo.set(key, best);
    return best;
  };

  const res = solve(attackNormals, attackCriticals, defenceNormals, defenceCriticals);
  return {
    blockedNormals: attackNormals - res.unNormals,
    blockedCriticals: attackCriticals - res.unCrits,
    unblockedNormals: res.unNormals,
    unblockedCriticals: res.unCrits,
    damage: res.damage,
  };
}

// ---------------------------------------------------------------------------
// 伤害、失能、目标判定
// ---------------------------------------------------------------------------

export interface Incapacitated {
  id: string;
  team: string;
}

/** 扣除伤口（不超过当前值）。返回实际扣掉的伤口数。 */
export function applyDamage(state: GameState, opId: string, amount: number): number {
  if (amount <= 0) return 0;
  const op = findOperative(state, opId);
  if (!op) return 0;
  const before = op.woundsCurrent;
  op.woundsCurrent = Math.max(0, before - amount);
  return before - op.woundsCurrent;
}

/**
 * 扣伤并可选地通知伤害观察者（战报统计用）。observer 缺省时行为与 applyDamage 完全一致。
 * 只记录实际扣除 > 0 的伤口；失能移除发生在此之前，故目标队伍仍可从 state 读取。
 */
/**
 * Stage 68 §75：击杀触发的 LEGIONARIES 数据卡能力（中央钩子，任何伤害来源共用；目标刚扣到 0 伤
 * 且尚未被 removeIncapacitated 移除时调用，双方位姿仍可读）。
 * - IN THE EYES OF THE GODS（Aspiring Champion，每 TP 一次）：+1 APL 直到本 TP 结束（任何来源）。
 * - HORRIFYING DISMEMBERMENT（Shrivetalon，仅 fighting/retaliating 即 kind==="fight"）：
 *   选另一名「可见且距 Shrivetalon 或被失能者 3″ 内」的敌方干员 APL −1（到其下次激活结束）。
 *   固定策略：候选按 id 升序取第一个；无候选则不触发。
 */
function handleKillTriggers(
  state: GameState,
  killerId: string,
  victimId: string,
  kind: DamageKind,
): void {
  // Approved Ops 的 Kill Op / 目标类 Tac Op 也要看见击杀，独立于 Legionaries 数据卡开关。
  if (state.approvedOps) approvedOpsOnKill(state, killerId, victimId);
  // Stage 68 §75 门控：旧状态/冻结回放不含 `legionaryAbilities` 键 ⇒ 能力不触发（哈希不变）。
  if (state.legionaryAbilities !== true) return;
  const killer = findOperative(state, killerId);
  if (!killer || killer.woundsCurrent <= 0) return;
  if (
    hasLegionaryAbility(killer, "in_the_eyes_of_the_gods") &&
    !state.eyesOfTheGodsUsed?.[killer.team]
  ) {
    state.eyesOfTheGodsUsed = { ...(state.eyesOfTheGodsUsed ?? {}), [killer.team]: true };
    killer.aplBonusThisTp = (killer.aplBonusThisTp ?? 0) + 1;
  }
  if (kind !== "fight" || !hasLegionaryAbility(killer, "horrifying_dismemberment")) return;
  const victim = findOperative(state, victimId);
  if (!victim) return;
  const candidate = state.operatives
    .filter(
      (o) =>
        o.id !== victimId &&
        o.team !== killer.team &&
        o.deployed &&
        o.woundsCurrent > 0 &&
        (baseGap(killer, o) <= 3 || baseGap(victim, o) <= 3) &&
        (isVisible(state, killer, o) || isVisible(state, victim, o)),
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
  if (candidate) applyAplPenalty(state, candidate.id, 1);
}

function recordDamage(
  state: GameState,
  observer: DamageObserver | undefined,
  source: { operativeId: string; team: TeamId },
  targetId: string,
  rawAmount: number,
  kind: DamageKind,
  weaponId?: string,
): number {
  const target = findOperative(state, targetId);
  const actual = applyDamage(state, targetId, rawAmount);
  if (actual > 0 && target) {
    // 目标刚被击倒：先触发击杀类能力，再通知观察者（战报统计）。
    if (target.woundsCurrent === 0) handleKillTriggers(state, source.operativeId, targetId, kind);
    if (observer) {
      observer({
        kind,
        sourceOperativeId: source.operativeId,
        sourceTeam: source.team,
        targetOperativeId: targetId,
        targetTeam: target.team,
        amount: actual,
        rawAmount,
        ...(weaponId !== undefined ? { weaponId } : {}),
      });
    }
  }
  return actual;
}

/**
 * UNLEASH DAEMON（[LG] 数据卡，Stage 68 §75）：对已「释放恶魔」的 ANOINTED，
 * Normal / Critical Dmg ≥4 的伤害 −1。NURGLE 口径：单枚攻击骰的伤害合计至多 −1，
 * 因此 Disgusting Vigour 已把该枚骰伤害 −1 时不再叠加。
 */
function unleashDaemonReduceDamage(
  state: GameState,
  targetId: string,
  damage: number,
  vigourReduced: boolean,
): number {
  if (damage < 4 || state.legionaryAbilities !== true) return damage;
  const target = findOperative(state, targetId);
  if (!target || !state.unleashDaemonActive?.[target.id]) return damage;
  if (target.keywords.some((k) => k.toUpperCase() === "NURGLE") && vigourReduced) return damage;
  return damage - 1;
}

/**
 * UNLEASH DAEMON：释放恶魔的 ANOINTED 的 Daemonic Claw 获得 Ceaseless 与 Lethal 5+
 * （掷骰阶段的骰池武器使用；结果/伤害武器不受影响）。
 */
function withDaemonClawRules(state: GameState, op: Operative, weapon: Weapon): Weapon {
  if (state.legionaryAbilities !== true || !state.unleashDaemonActive?.[op.id]) return weapon;
  if (!hasLegionaryAbility(op, "unleash_daemon") || weapon.id !== "daemonic_claw") return weapon;
  const rules = [...weapon.rules];
  if (!rules.some((r) => r.type === "ceaseless")) rules.push({ type: "ceaseless" });
  if (!rules.some((r) => r.type === "lethal")) rules.push({ type: "lethal", x: 5 });
  return { ...weapon, rules };
}

/** KT3 D3 = ceil(D6 / 2)。 */
function rollD3(roller: DiceRoller): number {
  const [roll] = roller(1);
  return Math.ceil(roll! / 2);
}

/**
 * SOUL GORGE（[LG] 数据卡 p.2 + Update 1.0，Stage 68 §75）：Fight 序列完全结束后结算。
 * Chosen 未失能，且在该序列中失能了一名敌方干员（其打击所致——对对手的全部伤害都来自
 * 对手的战斗打击，故「对手在失能名单中」即 Chosen 击杀）或造成过 Critical Dmg
 * （Update 1.0）时，回复至多 D3+1 点已损失伤口（固定策略：按掷点尽量回满）。
 */
function maybeSoulGorge(
  state: GameState,
  suspension: FightSuspension,
  dead: readonly Incapacitated[],
  roller: DiceRoller,
): void {
  if (state.legionaryAbilities !== true) return;
  for (const side of ["attacker", "defender"] as const) {
    const selfId = side === "attacker" ? suspension.attackerId : suspension.defenderId;
    const oppId = side === "attacker" ? suspension.defenderId : suspension.attackerId;
    const self = findOperative(state, selfId);
    if (!self || self.woundsCurrent <= 0) continue;
    if (!hasLegionaryAbility(self, "soul_gorge")) continue;
    const killedOpponent = dead.some((d) => d.id === oppId);
    const inflictedCriticalDmg = suspension.log.some(
      (entry) => entry.actor === side && entry.action === "strike" && entry.die === "critical",
    );
    if (!killedOpponent && !inflictedCriticalDmg) continue;
    const missing = self.woundsMax - self.woundsCurrent;
    if (missing <= 0) continue;
    const heal = Math.min(missing, rollD3(roller) + 1);
    self.woundsCurrent = Math.min(self.woundsMax, self.woundsCurrent + heal);
  }
}

/**
 * SIPHON LIFE（[LG] 数据卡，Stage 68 §75）：能力按 BALEFIRE ACOLYTE 关键词推导并限定
 * Life Siphon / Fell Dagger 两件武器（与 BUTCHER 的关键词推导同口径；不写数据武器档案，
 * 冻结旧回放的武器哈希不变）。旧状态不含 `legionaryAbilities` 键时不生效。
 */
function isSiphonLifeWeapon(state: GameState, op: Operative, weapon: Weapon): boolean {
  return (
    state.legionaryAbilities === true &&
    hasLegionaryAbility(op, "siphon_life") &&
    (weapon.id === "life_siphon" || weapon.id === "fell_dagger")
  );
}

/**
 * SIPHON LIFE（[LG] 数据卡，Stage 68 §75）目标选择（固定策略）：
 * 可见且 6″ 内、伤口未满的友方 LEGIONARY（含 Balefire Acolyte 自己），缺得最多者优先，
 * 并列取 id 最小；无候选返回 null。
 */
function siphonLifeTarget(state: GameState, actor: Operative): Operative | null {
  let best: Operative | null = null;
  for (const o of state.operatives) {
    if (o.team !== actor.team || !o.deployed) continue;
    if (o.woundsCurrent <= 0 || o.woundsCurrent >= o.woundsMax) continue;
    if (!o.keywords.some((k) => k.toUpperCase() === "LEGIONARY")) continue;
    if (baseGap(actor, o) > 6 || !isVisible(state, actor, o)) continue;
    const missing = o.woundsMax - o.woundsCurrent;
    const bestMissing = best ? best.woundsMax - best.woundsCurrent : -1;
    if (!best || missing > bestMissing || (missing === bestMissing && o.id < best.id)) best = o;
  }
  return best;
}

/**
 * SIPHON LIFE 结算（固定策略）：本 TP 未用、且本次 Resolve Attack Dice 步骤中至少 1 枚攻击骰
 * 造成伤害、且存在候选目标时才使用（避免无意义消耗每 TP 一次）。normal 骰各回 1 伤口，
 * critical 骰各回 D3 伤口（逐骰掷 D3）。
 */
function maybeSiphonLifeHeal(
  state: GameState,
  actor: Operative,
  weapon: Weapon,
  roller: DiceRoller,
  dice: { normal: number; critical: number },
): void {
  // Stage 68 §75 门控：旧状态/冻结回放不含 `legionaryAbilities` 键 ⇒ 不触发（哈希不变）。
  if (state.legionaryAbilities !== true) return;
  if (dice.normal + dice.critical <= 0) return;
  if (!isSiphonLifeWeapon(state, actor, weapon)) return;
  if (state.siphonLifeUsedThisTp?.[actor.team]) return;
  const target = siphonLifeTarget(state, actor);
  if (!target) return;
  state.siphonLifeUsedThisTp = { ...(state.siphonLifeUsedThisTp ?? {}), [actor.team]: true };
  let heal = dice.normal;
  for (let i = 0; i < dice.critical; i++) heal += rollD3(roller);
  target.woundsCurrent = Math.min(target.woundsMax, target.woundsCurrent + heal);
}

/**
 * IRON HALO（[AOD] p.1，Stage 67 §73）：若目标本场尚未用过 Iron Halo 且有至少 1 枚未挡住的
 * normal 攻击骰，则无视其中一枚的 Normal Dmg（伤害减去该武器 dmgNormal），并记录已用。
 * 返回新伤害与是否触发。
 */
function applyIronHaloToShootDamage(
  state: GameState,
  target: Operative,
  damage: number,
  unblockedNormals: number,
  dmgNormal: number,
): { damage: number; ignored: boolean } {
  if (unblockedNormals <= 0 || !ironHaloAvailable(state, target)) {
    return { damage, ignored: false };
  }
  markIronHaloUsed(state, target.team);
  return { damage: Math.max(0, damage - dmgNormal), ignored: true };
}

/** 扣除伤口并把失能者移出 operatives、记入 casualties。返回本次新失能名单。 */
export function removeIncapacitated(state: GameState): Incapacitated[] {
  const dead = state.operatives.filter((o) => o.woundsCurrent <= 0);
  if (dead.length === 0) return [];
  state.operatives = state.operatives.filter((o) => o.woundsCurrent > 0);
  // 失能者的 OPTICS 持续效果一并清除（避免残留到快照/后续激活）。
  pruneOpticsEffects(state, new Set(state.operatives.map((o) => o.id)));
  state.casualties = [...state.casualties, ...dead.map((o) => o.id)];
  return dead.map((o) => ({ id: o.id, team: o.team }));
}

/**
 * 合法目标（[LR] p.2「VALID TARGET」）：
 * - Engage：可见即可；Conceal：可见且不在 cover；
 * - Seek：选择 Conceal 目标时忽略 cover（但掩体保护仍在，[LR] p.3）；
 * - Seek Light（Stage 47，§52）：只忽略 Light 地形提供的掩体——掩体全部来自 Light 来源时可选中；
 *   仍有 Heavy/Blocking 来源掩体时不能选中（同样不取消 cover save）；
 * - Range x：基座间距 ≤ x；
 * - Shoot 步骤 2 的选择限制：目标 control range 内不能有攻击方的其他友方干员。
 * 攻击方自身处于敌方 control range 内不能 Shoot，由动作的 canExecute 单独判。
 */
export function isValidShootTarget(
  state: GameState,
  attacker: Operative,
  target: Operative,
  weapon: Weapon,
  params: RuleParams,
): boolean {
  if (weapon.kind !== "ranged") return false;
  if (target.team === attacker.team) return false;
  if (!attacker.deployed || !target.deployed) return false;
  if (target.woundsCurrent <= 0 || attacker.woundsCurrent <= 0) return false;
  if (weapon.rangeIn !== null && baseGap(attacker, target) > weapon.rangeIn) return false;
  if (!isVisible(state, attacker, target)) return false;
  if (target.order === "conceal") {
    const cover = coverProfile(state, attacker, target, params);
    if (cover.inCover) {
      const ignoresAllCover = hasRule(weapon, "seek");
      const ignoresLightOnly = hasRule(weapon, "seek_light") && !cover.heavy;
      if (!ignoresAllCover && !ignoresLightOnly) return false;
    }
  }
  const friendlyNearTarget = state.operatives.some(
    (o) =>
      o.team === attacker.team &&
      o.id !== attacker.id &&
      o.id !== target.id &&
      o.deployed &&
      o.woundsCurrent > 0 &&
      inControlRange(state, o, target, params.controlRangeIn),
  );
  return !friendlyNearTarget;
}

/**
 * Blast x 的次要目标（[LR] p.3）：其他干员中，对攻击方可见且距主目标 ≤ x 的所有人。
 * 「次要目标不是选出来的」（[UL] p.6），所以不因 Conceal 或目标选择类规则失效；
 * 按原文 "other operatives" 包含友方，但排除攻击者自身（见 rules-notes §7.4）。
 */
export function blastSecondaryTargets(
  state: GameState,
  attacker: Operative,
  primary: Operative,
  weapon: Weapon,
  params: RuleParams,
): Operative[] {
  const x = rangeRuleOf(weapon, "blast");
  if (x === null) return [];
  return state.operatives.filter(
    (o) =>
      o.id !== primary.id &&
      o.id !== attacker.id &&
      o.deployed &&
      o.woundsCurrent > 0 &&
      baseGap(primary, o) <= x &&
      isVisible(state, attacker, o),
  );
}

/**
 * Torrent x 的次要目标合法性（[LR] p.3；[UL] p.3 修订）：
 * 必须是「其他合法目标」、距主目标 ≤ x、且不在友方干员 control range 内。
 * isValidShootTarget 已包含敌方、可见、Conceal/cover、Range 与「目标 control range 内无友方」。
 */
export function isValidTorrentSecondary(
  state: GameState,
  attacker: Operative,
  primary: Operative,
  candidate: Operative,
  weapon: Weapon,
  params: RuleParams,
): boolean {
  const x = rangeRuleOf(weapon, "torrent");
  if (x === null) return false;
  if (candidate.id === primary.id || candidate.id === attacker.id) return false;
  if (baseGap(primary, candidate) > x) return false;
  if (!isValidShootTarget(state, attacker, candidate, weapon, params)) return false;
  const friendlyNearCandidate = state.operatives.some(
    (o) =>
      o.team === attacker.team &&
      o.id !== attacker.id &&
      o.deployed &&
      o.woundsCurrent > 0 &&
      inControlRange(state, o, candidate, params.controlRangeIn),
  );
  return !friendlyNearCandidate;
}

function applyDevastating(
  state: GameState,
  userId: string,
  targetId: string,
  weapon: Weapon,
  criticals: number,
  observer?: DamageObserver,
): { toTarget: number; toOthers: Record<string, number> } {
  const toOthers: Record<string, number> = {};
  const rules = rulesOfType(weapon, "devastating");
  if (rules.length === 0 || criticals <= 0) return { toTarget: 0, toOthers };
  const user = findOperative(state, userId);
  const target = findOperative(state, targetId);
  if (!user || !target) return { toTarget: 0, toOthers };

  const perCrit = rules.reduce((sum, r) => sum + r.x, 0);
  const amount = perCrit * criticals;
  const source = { operativeId: userId, team: user.team };
  // UNLEASH DAEMON（[LG] 数据卡，Stage 68 §75）：Devastating 伤害同样对已释放恶魔的 ANOINTED −1。
  const reducedAmount = unleashDaemonReduceDamage(state, targetId, amount, false);
  recordDamage(state, observer, source, targetId, reducedAmount, "devastating", weapon.id);

  const distances = rules
    .map((r) => r.distanceIn)
    .filter((d): d is number => d !== undefined && d !== null);
  if (distances.length > 0) {
    const distance = Math.max(...distances);
    for (const other of [...state.operatives]) {
      if (other.id === targetId || other.id === userId) continue;
      if (other.woundsCurrent <= 0) continue;
      if (baseGap(target, other) <= distance && isVisible(state, user, other)) {
        const otherDamage = unleashDaemonReduceDamage(state, other.id, amount, false);
        recordDamage(state, observer, source, other.id, otherDamage, "devastating", weapon.id);
        toOthers[other.id] = (toOthers[other.id] ?? 0) + otherDamage;
      }
    }
  }
  return { toTarget: amount, toOthers };
}

// ---------------------------------------------------------------------------
// Shoot 结算
// ---------------------------------------------------------------------------

/** NURGLE Disgusting Vigour（[LG] p.5）：单枚 Normal Dmg ≥3 的 1D6 结果。 */
export interface DisgustingVigourRoll {
  roll: number;
  reduced: boolean;
}

/** 一次 Shoot 序列中 Disgusting Vigour 的全部掷骰记录（仅在触发时写入结果）。 */
export interface DisgustingVigourRecord {
  rolls: DisgustingVigourRoll[];
  reduced: number;
}

/** 目标是否为 LEGIONARY NURGLE，且本次 Normal Dmg ≥3（需触发 Disgusting Vigour）。 */
export function disgustingVigourApplies(target: Operative, normalDamage: number): boolean {
  return normalDamage >= 3 && markOfChaos(target) === "NURGLE";
}

export interface ShootSequenceResult {
  attackerId: string;
  targetId: string;
  weaponId: string;
  inCover: boolean;
  attack: AttackDiceResult;
  defence: DefenceDiceResult | null;
  devastatingToTarget: number;
  devastatingToOthers: Record<string, number>;
  /** 本次序列是否给目标挂上了 Stun。 */
  stunnedTarget: boolean;
  blocked: { normals: number; criticals: number };
  unblocked: { normals: number; criticals: number };
  damageFromAttackDice: number;
  /** Devastating 对目标的伤害 + 未被挡住的攻击骰伤害（名义值）。 */
  totalDamageToTarget: number;
  /** NURGLE Disgusting Vigour 逐枚 Normal Dmg 掷骰；仅触发时存在。 */
  disgustingVigour?: DisgustingVigourRecord;
  /** MALIGNANT AURA 对本次序列目标实际施加 Piercing 1 时写 true；否则不写键。 */
  malignantAura?: true;
  /** 目标被遮蔽（Obscured）时写 true；否则不写键。 */
  obscured?: true;
  /** IRON HALO（[AOD] p.1）无视了一枚 normal 攻击骰伤害时写 true；否则不写键。 */
  ironHalo?: true;
  incapacitated: Incapacitated[];
}

/**
 * QUICKSILVER SPEED 第二段（[LG] p.7, p.11）：移动过的友方 LEGIONARY SLAANESH 干员
 * 被 6" 外敌方干员射击时，敌方武器 Hit 变差 1；不与 Injured 叠加。
 */
function quicksilverShootWorsen(
  state: GameState,
  attacker: Operative,
  target: Operative,
): number {
  if (!target.keywords.includes("LEGIONARY") || !target.keywords.includes("SLAANESH")) return 0;
  if (!quicksilverMoved(state, target)) return 0;
  if (baseGap(attacker, target) <= 6) return 0;
  if (isInjured(attacker) && !ignoresInjuredStats(state, attacker)) return 0;
  return 1;
}

export interface ShootSequenceOptions {
  /** Blast 次要目标沿用主目标的掩体结论（[UL] p.6）。 */
  coverOverride?: boolean;
  /** 本动作内 Hit stat 变差（Point-blank shot +1，[TW] p.7；Injured 之外的额外修正）。 */
  hitWorsen?: number;
  /** MALIGNANT AURA（[LG] p.8）：本序列目标距攻击方 `baseGap <= 3"` 时临时获得 Piercing 1。 */
  malignantAura?: boolean;
  /** Blast 次要目标沿用主目标的 Obscured 结论（[UL] p.6：次要目标 in cover and obscured if primary was）。 */
  obscuredOverride?: boolean;
}

/**
 * 结算对一个目标的一次完整 Shoot 序列（攻击骰 → Devastating/Stun → 防御骰 → 分配 → 伤害）。[LR] p.2 六步。
 * 不含 Hot（Hot 是整次动作结束后只掷一次，由 resolveShoot 负责）。
 * 调用前必须已通过合法性检查且 state 已克隆。
 */
export function resolveShootSequence(
  state: GameState,
  attackerId: string,
  targetId: string,
  weapon: Weapon,
  params: RuleParams,
  roller: DiceRoller,
  opts: ShootSequenceOptions = {},
  observer?: DamageObserver,
): ShootSequenceResult {
  const attacker = findOperative(state, attackerId);
  const target = findOperative(state, targetId);
  if (!attacker || !target) throw new Error("resolveShootSequence：攻击方或目标不存在");

  const cover = opts.coverOverride ?? inCover(state, attacker, target, params);
  // MALIGNANT AURA（[LG] p.8, Stage 58 §63）：逐个目标判断，只有距攻击方 baseGap ≤ 3" 的
  // 敌方目标（含 Blast/Torrent 次要目标）在本序列获得 Piercing 1。追加临时武器规则副本，
  // 让 Implacable 等既有防御修正按同一武器规则口径处理（Piercing 1 → Piercing Crits 1）。
  const auraApplied =
    opts.malignantAura === true &&
    weapon.kind === "ranged" &&
    target.team !== attacker.team &&
    baseGap(attacker, target) <= 3;
  const auraWeapon: Weapon = auraApplied
    ? { ...weapon, rules: [...weapon.rules, { type: "piercing", x: 1 }] }
    : weapon;
  const attackWeapon = markAttackWeapon(
    attacker,
    aodDoctrineShootWeapon(
      state,
      attacker,
      target,
      fickleFatesAttackWeapon(state, attacker, target, auraWeapon),
    ),
    target,
  );
  // QUICKSILVER SPEED 第二段：移动过的友方 LEGIONARY SLAANESH 被 6" 外射击时，敌方武器 Hit 变差 1；
  // 不与 Injured 叠加（攻击方已 Injured 则不再额外变差）。
  const hitWorsen = (opts.hitWorsen ?? 0) + quicksilverShootWorsen(state, attacker, target);
  // Obscured（[LR] p.2–3）：目标被遮蔽时弃 1 个成功、全部 critical 按 normal 保留且不能改为 critical；
  // Blast 次要目标沿用主目标结论（opts.obscuredOverride）。AUSPEX 生效时由 isObscured 直接判否。
  const obscured = opts.obscuredOverride ?? isObscured(state, attacker, target, params);
  const attackBundle = rollAttackDiceWithPool(attacker, attackWeapon, params, roller, hitWorsen, 0, state, {
    ...(obscured ? { obscured: true } : {}),
  });
  const attack = finalizeAttackPool(state, attacker, attackWeapon, attackBundle.pool);

  const dev = applyDevastating(state, attackerId, targetId, auraWeapon, attack.criticals, observer);

  let stunnedTarget = false;
  if (hasRule(auraWeapon, "stun") && attack.criticals > 0) {
    stunnedTarget = applyStun(state, targetId);
  }

  let defence: DefenceDiceResult | null = null;
  let blocked = { normals: 0, criticals: 0 };
  let unblocked = { normals: 0, criticals: 0 };
  let damageFromAttackDice = 0;
  let vigour: DisgustingVigourRecord | undefined;
  let ironHaloIgnored = false;

  const stillAlive = findOperative(state, targetId);
  if (stillAlive && stillAlive.woundsCurrent > 0) {
    const defenceMods = implacableDefenceMods(state, attacker, target, auraWeapon);
    defence = rollDefenceDice(
      stillAlive,
      params,
      {
        inCover: cover,
        // Chapter Tactic SIEGE SPECIALIST：远程武器视为带 Saturate（[AOD] p.5）。
        // CAMO CLOAK（[AOD] p.3，Stage 67）：射击带该能力的干员时忽略 Saturate。
        saturate:
          (hasRule(auraWeapon, "saturate") || tacticGrantsSaturate(attacker, auraWeapon)) &&
          !camoCloakIgnoresSaturate(stillAlive),
        brutal: hasRule(auraWeapon, "brutal"),
        piercing: defenceMods.piercing,
        piercingCrits: defenceMods.piercingCrits,
        attackerCriticals: attack.criticals,
      },
      roller,
      state,
    );
    const alloc = allocateDefence(attack.normals, attack.criticals, defence.normals, defence.criticals, {
      dmgNormal: auraWeapon.dmgNormal,
      dmgCrit: auraWeapon.dmgCrit,
      brutal: hasRule(auraWeapon, "brutal"),
    });
    blocked = { normals: alloc.blockedNormals, criticals: alloc.blockedCriticals };
    unblocked = { normals: alloc.unblockedNormals, criticals: alloc.unblockedCriticals };
    damageFromAttackDice = alloc.damage;
    // IRON HALO（[AOD] p.1，Stage 67）：第一枚造成 Normal Dmg 的攻击骰伤害被无视（每场一次，自动口径）。
    const halo = applyIronHaloToShootDamage(
      state,
      stillAlive,
      damageFromAttackDice,
      alloc.unblockedNormals,
      auraWeapon.dmgNormal,
    );
    if (halo.ignored) {
      damageFromAttackDice = halo.damage;
      ironHaloIgnored = true;
    }
    // NURGLE Disgusting Vigour（[LG] p.5）：每枚未挡住的 Normal Dmg ≥3 的命中各掷 1D6，5+ 该枚伤害 −1。
    // 一次射击序列内的全部未挡住 normal 命中同时结算，因此即使目标会因此失能，也为每枚 normal 命中掷骰；
    // critical 伤害不受影响（Devastating / Hot / Breach 也不是 Normal Dmg，不触发）。
    if (
      disgustingVigourApplies(stillAlive, weapon.dmgNormal) &&
      alloc.unblockedNormals > 0
    ) {
      const rolls: DisgustingVigourRoll[] = [];
      let damage = damageFromAttackDice;
      for (let i = 0; i < alloc.unblockedNormals; i++) {
        const [roll] = ensureRoll(roller(1), 1);
        const reduced = roll! >= 5;
        if (reduced) damage -= 1;
        rolls.push({ roll: roll!, reduced });
      }
      damageFromAttackDice = Math.max(0, damage);
      vigour = { rolls, reduced: rolls.filter((r) => r.reduced).length };
    }
    // UNLEASH DAEMON（[LG] 数据卡，Stage 68 §75）：目标为已释放恶魔的 ANOINTED 时 Dmg ≥4 −1
    // （多骰 Vigour 与 Daemon 的 NURGLE 合计口径按整段近似，见 rules-notes §75）。
    damageFromAttackDice = unleashDaemonReduceDamage(
      state,
      targetId,
      damageFromAttackDice,
      (vigour?.reduced ?? 0) > 0,
    );
    recordDamage(
      state,
      observer,
      { operativeId: attackerId, team: attacker.team },
      targetId,
      damageFromAttackDice,
      "shoot",
      weapon.id,
    );
    // SIPHON LIFE（[LG] 数据卡，Stage 68 §75）：Acolyte 以 Life Siphon 射击时，每枚造成伤害
    // 的攻击骰使一名可见且 6″ 内的友方 LEGIONARY 回复 1 伤口（critical 回 D3，逐骰掷 D3）。
    maybeSiphonLifeHeal(state, attacker, weapon, roller, {
      normal: unblocked.normals,
      critical: unblocked.criticals,
    });
  }

  const incapacitated = removeIncapacitated(state);
  return {
    attackerId,
    targetId,
    weaponId: weapon.id,
    inCover: cover,
    attack,
    defence,
    devastatingToTarget: dev.toTarget,
    devastatingToOthers: dev.toOthers,
    stunnedTarget,
    blocked,
    unblocked,
    damageFromAttackDice,
    totalDamageToTarget: dev.toTarget + damageFromAttackDice,
    ...(vigour ? { disgustingVigour: vigour } : {}),
    ...(auraApplied ? { malignantAura: true as const } : {}),
    ...(obscured ? { obscured: true as const } : {}),
    ...(ironHaloIgnored ? { ironHalo: true as const } : {}),
    incapacitated,
  };
}

export interface ShootResolutionOptions {
  /** Torrent x 的次要目标 id（由攻击方选择；顺序即结算顺序）。Blast 次要目标自动产生。 */
  secondaryTargetIds?: string[];
  /** 本动作内 Hit stat 变差（Point-blank shot +1，[TW] p.7）。同样作用于 Hot 判定的生效 Hit。 */
  hitWorsen?: number;
  /** MALIGNANT AURA（[LG] p.8）：对主目标与每个次要目标分别按其与攻击方距离判定 Piercing 1。 */
  malignantAura?: boolean;
}

export interface ShootResolution {
  attackerId: string;
  primary: ShootSequenceResult;
  secondary: ShootSequenceResult[];
  /** Hot 只在整次动作结束后掷一颗 D6（即使 Blast/Torrent 打了多个目标）。 */
  hot: { roll: number; hitStat: number; damage: number } | null;
  incapacitated: Incapacitated[];
}

/**
 * 结算整次 Shoot 动作（主目标 + Blast/Torrent 次要目标 + 一次性 Hot）。
 * 调用前必须已通过合法性检查且 state 已克隆。
 */
export function resolveShoot(
  state: GameState,
  attackerId: string,
  targetId: string,
  weapon: Weapon,
  params: RuleParams,
  roller: DiceRoller,
  opts: ShootResolutionOptions = {},
  observer?: DamageObserver,
): ShootResolution {
  const attacker = findOperative(state, attackerId);
  const primary = findOperative(state, targetId);
  if (!attacker || !primary) throw new Error("resolveShoot：攻击方或主目标不存在");

  const primaryCover = inCover(state, attacker, primary, params);
  const primaryObscured = isObscured(state, attacker, primary, params);
  const blastTargets = blastSecondaryTargets(state, attacker, primary, weapon, params).map((o) => o.id);
  const torrentTargets = opts.secondaryTargetIds ?? [];
  if (torrentTargets.length > 0 && rangeRuleOf(weapon, "torrent") === null) {
    throw new Error("resolveShoot：只有带 Torrent 的武器可以传入次要目标");
  }
  const seen = new Set<string>([targetId, attackerId]);
  const secondaries: { id: string; coverOverride?: boolean; obscuredOverride?: boolean }[] = [];
  for (const id of blastTargets) {
    if (seen.has(id)) continue;
    seen.add(id);
    // Blast 次要目标沿用主目标的 cover / obscured 结论
    secondaries.push({ id, coverOverride: primaryCover, obscuredOverride: primaryObscured });
  }
  for (const id of torrentTargets) {
    if (seen.has(id)) continue;
    seen.add(id);
    secondaries.push({ id });
  }

  const hitWorsen = opts.hitWorsen ?? 0;
  const hotQuicksilverWorsen = quicksilverShootWorsen(state, attacker, primary);
  const malignantAura = opts.malignantAura === true;
  const primaryResult = resolveShootSequence(
    state,
    attackerId,
    targetId,
    weapon,
    params,
    roller,
    {
      coverOverride: primaryCover,
      obscuredOverride: primaryObscured,
      hitWorsen,
      ...(malignantAura ? { malignantAura: true } : {}),
    },
    observer,
  );
  const incapacitated: Incapacitated[] = [...primaryResult.incapacitated];
  const secondaryResults: ShootSequenceResult[] = [];
  for (const sec of secondaries) {
    const current = findOperative(state, sec.id);
    if (!current || current.woundsCurrent <= 0) continue;
    const seq = resolveShootSequence(
      state,
      attackerId,
      sec.id,
      weapon,
      params,
      roller,
      {
        ...(sec.coverOverride !== undefined ? { coverOverride: sec.coverOverride } : {}),
        ...(sec.obscuredOverride !== undefined ? { obscuredOverride: sec.obscuredOverride } : {}),
        hitWorsen,
        ...(malignantAura ? { malignantAura: true } : {}),
      },
      observer,
    );
    secondaryResults.push(seq);
    incapacitated.push(...seq.incapacitated);
  }

  let hot: ShootResolution["hot"] = null;
  if (hasRule(weapon, "hot")) {
    const attackerNow = findOperative(state, attackerId);
    if (attackerNow) {
      const [roll] = ensureRoll(roller(1), 1);
      const hitStat = effectiveHitStat(
        attackerNow,
        weapon,
        params,
        hitWorsen + hotQuicksilverWorsen,
        0,
        state,
      );
      let damage = 0;
      if (roll! < hitStat) {
        damage = roll! * 2;
        recordDamage(
          state,
          observer,
          { operativeId: attackerId, team: attackerNow.team },
          attackerId,
          damage,
          "hot",
          weapon.id,
        );
      }
      hot = { roll: roll!, hitStat, damage };
      incapacitated.push(...removeIncapacitated(state));
    }
  }

  return { attackerId, primary: primaryResult, secondary: secondaryResults, hot, incapacitated };
}

// ---------------------------------------------------------------------------
// 掷骰后响应窗口（Command Re-roll，[LR] p.1；Stage 61 §66）
// ---------------------------------------------------------------------------

/** 实际 Shoot/Fight 动作传入的收尾元数据（窗口关闭后据此补做原动作收尾）。 */
export interface ShootActionMeta {
  actionKind: "shoot" | "on_guard_interrupt";
  actorId: string;
  actorTeam: TeamId;
  counteracting: boolean;
  interruptedOperativeId?: string;
  interruptedTeam?: TeamId;
}

export interface FightActionMeta {
  actionKind: "fight" | "hatchway_fight" | "on_guard_interrupt";
  actorId: string;
  actorTeam: TeamId;
  counteracting: boolean;
  interruptedOperativeId?: string;
  interruptedTeam?: TeamId;
}

interface ShootRollPlan extends ShootActionMeta {
  attackerTeam: TeamId;
  defenderTeam: TeamId;
  attackerId: string;
  weaponId: string;
  hitWorsen: number;
  malignantAura: boolean;
  hotWorsen: number;
}

/** 该窗口内某一方可重掷的骰池（Shoot 仅一方；Fight 双方各有攻击骰池）。 */
export function rollWindowDiceFor(
  window: PendingRollWindowState,
  team: TeamId,
  pool: "attack" | "defence",
): RollWindowDie[] | null {
  if (window.kind === "shoot_attack") {
    return pool === "attack" && team === window.attackerTeam ? window.attackPool.dice : null;
  }
  if (window.kind === "shoot_defence") {
    return pool === "defence" && team === window.defenderTeam ? window.defencePool.dice : null;
  }
  if (pool !== "attack") return null;
  if (team === window.attackerTeam) return window.attackerPool.dice;
  if (team === window.defenderTeam) return window.defenderPool.dice;
  return null;
}

interface RollWindowCandidate {
  team: TeamId;
  dice: RollWindowDie[];
}

function rollWindowCandidates(window: PendingRollWindowState): RollWindowCandidate[] {
  if (window.kind === "shoot_attack") {
    return [{ team: window.attackerTeam, dice: window.attackPool.dice }];
  }
  if (window.kind === "shoot_defence") {
    return [{ team: window.defenderTeam, dice: window.defencePool.dice }];
  }
  return [
    { team: window.attackerTeam, dice: window.attackerPool.dice },
    { team: window.defenderTeam, dice: window.defenderPool.dice },
  ];
}

/**
 * 本窗口当前仍有资格行动（CP 足够且自有骰池至少有一颗未重掷骰子）的阵营。
 * 约定：调用时 `state.cp` 必须已经是本次响应扣费后的值——command_re_roll.apply 会在
 * 继续结算前先从克隆状态扣除 CP（payCost 之后会用同一结果覆盖并写台账，不重复扣），
 * 这样窗口关闭后的继续结算（可能为下一目标/防御骰再次开窗）看到的是真实剩余 CP。
 */
export function eligibleRollWindowTeams(
  state: GameState,
  window: PendingRollWindowState,
  params: RuleParams,
): TeamId[] {
  if (window.kind === "shoot_defence") {
    const team = window.defenderTeam;
    if ((state.cp[team] ?? 0) < params.ployCostCp) return [];
    const canReroll = window.defencePool.dice.some((d) => !d.rerolled && d.converted !== true);
    return canReroll || transhumanAvailable(state, window, team) ? [team] : [];
  }
  return rollWindowCandidates(window)
    .filter((entry) => entry.dice.some((d) => !d.rerolled && d.converted !== true))
    .filter((entry) => (state.cp[entry.team] ?? 0) >= params.ployCostCp)
    .map((entry) => entry.team);
}

/**
 * TRANSHUMAN PHYSIOLOGY（[AOD] p.7）：防御骰窗口中防守方为 AOD 干员、本 TP 未用该 ploy，
 * 且本次防御结果至少有 1 枚 normal success（含掩体自动保留的 normal，口径见 rules-notes §69）时可用。
 */
function transhumanAvailable(
  state: GameState,
  window: PendingShootRollWindow & { kind: "shoot_defence" },
  team: TeamId,
): boolean {
  const target = findOperative(state, window.targetId);
  if (!target || !target.keywords.includes("ANGEL OF DEATH")) return false;
  if ((state.firefightPloysUsed?.[team] ?? []).includes("transhuman_physiology")) return false;
  const pool = window.defencePool;
  return pool.coverNormals > 0 || pool.dice.some((d) => d.state === "normal" && d.converted !== true);
}

/** 防御骰响应窗口是否需要打开：Command Re-roll（有未重掷骰子）或 TRANSHUMAN PHYSIOLOGY 可用。 */
export function shootDefenceWindowCanOpen(
  state: GameState,
  params: RuleParams,
  target: Operative,
  pool: RollWindowDefencePool,
): boolean {
  if ((state.cp[target.team] ?? 0) < params.ployCostCp) return false;
  if (pool.dice.some((d) => !d.rerolled && d.converted !== true)) return true;
  if (!target.keywords.includes("ANGEL OF DEATH")) return false;
  if ((state.firefightPloysUsed?.[target.team] ?? []).includes("transhuman_physiology")) return false;
  return pool.coverNormals > 0 || pool.dice.some((d) => d.state === "normal" && d.converted !== true);
}

/** TRANSHUMAN PHYSIOLOGY（[AOD] p.7）：把 1 枚 normal success retain 为 critical success。 */
export function applyTranshumanDefenceConversion(state: GameState): boolean {
  const window = state.pendingRollWindow;
  if (!window || window.kind !== "shoot_defence") return false;
  const pool = window.defencePool;
  if (pool.coverNormals > 0) {
    pool.coverNormals -= 1;
    pool.coverCriticals += 1;
    return true;
  }
  const die = pool.dice.find((d) => d.state === "normal" && d.converted !== true);
  if (!die) return false;
  die.state = "critical";
  die.converted = true;
  return true;
}

export interface RollWindowTurnDecision {
  close: boolean;
  turn?: TeamId;
  passed?: TeamId[];
}

/** 某方使用 Command Re-roll 重掷后：清空连续 pass，Fight 优先把行动权交给另一方。 */
export function rollWindowAfterReroll(
  state: GameState,
  window: PendingRollWindowState,
  params: RuleParams,
  actorTeam: TeamId,
): RollWindowTurnDecision {
  const eligible = eligibleRollWindowTeams(state, window, params);
  if (eligible.length === 0) return { close: true };
  if (window.kind === "fight_attack") {
    const other = eligible.find((t) => t !== actorTeam);
    if (other !== undefined) return { close: false, turn: other, passed: [] };
  }
  const next = eligible.includes(actorTeam) ? actorTeam : eligible[0]!;
  return { close: false, turn: next, passed: [] };
}

/** 某方 pass 后：若所有仍有资格的阵营都已连续 pass 则关闭；否则轮到下一个未 pass 的合格阵营。 */
export function rollWindowAfterPass(
  state: GameState,
  window: PendingRollWindowState,
  params: RuleParams,
  actorTeam: TeamId,
): RollWindowTurnDecision {
  const eligible = eligibleRollWindowTeams(state, window, params);
  if (eligible.length === 0) return { close: true };
  const passed = Array.from(new Set([...window.passed, actorTeam]));
  const remaining = eligible.filter((t) => !passed.includes(t));
  if (remaining.length === 0) return { close: true };
  return { close: false, turn: remaining[0]!, passed };
}

function canOpenRollWindow(
  state: GameState,
  params: RuleParams,
  entries: { team: TeamId; dice: RollWindowDie[] }[],
  onlyIfTurn?: TeamId,
): boolean {
  return entries.some(
    (entry) =>
      (onlyIfTurn === undefined || entry.team === onlyIfTurn) &&
      (state.cp[entry.team] ?? 0) >= params.ployCostCp &&
      entry.dice.some((d) => !d.rerolled && d.converted !== true),
  );
}

/** 在已克隆的 state 上执行一次 Command Re-roll 的掷骰（1D6）并更新骰池；不扣 CP（payCost 负责）。 */
export function applyRollWindowReroll(state: GameState, pool: "attack" | "defence", dieIndex: number): void {
  const window = state.pendingRollWindow;
  if (!window) throw new Error("applyRollWindowReroll：没有掷骰窗口");
  const dice = rollWindowDiceFor(window, window.turn, pool);
  if (!dice || dieIndex < 0 || dieIndex >= dice.length) {
    throw new Error("applyRollWindowReroll：骰子下标非法");
  }
  const roller = stateDiceRoller(state);
  const [value] = ensureRoll(roller(1), 1);
  const die = dice[dieIndex]!;
  if (die.converted === true) throw new Error("applyRollWindowReroll：已保留的骰子不能再重掷");
  let attackPool: RollWindowAttackPool | null = null;
  if (window.kind === "shoot_defence") {
    const target = findOperative(state, window.targetId);
    die.state = classifyDefenceDie(value!, target?.save ?? 7, target ? tacticHardyCritOnFive(target) : false);
  } else if (window.kind === "shoot_attack") {
    attackPool = window.attackPool;
  } else {
    attackPool = window.turn === window.attackerTeam ? window.attackerPool : window.defenderPool;
  }
  if (attackPool) {
    const critBlocked = attackPool.obscured === true || attackPool.noCritConversion === true;
    die.state = classifyAttackDie(value!, attackPool.hitStat, critBlocked ? null : attackPool.lethal);
    attackPool.rolledValues = [...attackPool.rolledValues, value!];
  }
  die.value = value!;
  die.rerolled = true;
}

function shootEffectiveWeapons(
  state: GameState,
  attacker: Operative,
  target: Operative,
  baseWeapon: Weapon,
  malignantAura: boolean,
): { auraWeapon: Weapon; attackWeapon: Weapon } {
  const auraApplied =
    malignantAura &&
    baseWeapon.kind === "ranged" &&
    target.team !== attacker.team &&
    baseGap(attacker, target) <= 3;
  const auraWeapon: Weapon = auraApplied
    ? { ...baseWeapon, rules: [...baseWeapon.rules, { type: "piercing", x: 1 }] }
    : baseWeapon;
  const attackWeapon = markAttackWeapon(
    attacker,
    aodDoctrineShootWeapon(
      state,
      attacker,
      target,
      fickleFatesAttackWeapon(state, attacker, target, auraWeapon),
    ),
    target,
  );
  return { auraWeapon, attackWeapon };
}

function shootSequencePlanFromWindow(window: PendingShootRollWindow): ShootRollPlan {
  return {
    actionKind: window.actionKind,
    actorId: window.actorId,
    actorTeam: window.actorTeam,
    counteracting: window.counteracting,
    ...(window.interruptedOperativeId !== undefined
      ? { interruptedOperativeId: window.interruptedOperativeId }
      : {}),
    ...(window.interruptedTeam !== undefined ? { interruptedTeam: window.interruptedTeam } : {}),
    attackerTeam: window.attackerTeam,
    defenderTeam: window.defenderTeam,
    attackerId: window.attackerId,
    weaponId: window.weaponId,
    hitWorsen: window.hitWorsen,
    malignantAura: window.malignantAura,
    hotWorsen: window.hotWorsen,
  };
}

function shootWindowMeta(plan: ShootRollPlan): ShootActionMeta {
  return {
    actionKind: plan.actionKind,
    actorId: plan.actorId,
    actorTeam: plan.actorTeam,
    counteracting: plan.counteracting,
    ...(plan.interruptedOperativeId !== undefined
      ? { interruptedOperativeId: plan.interruptedOperativeId }
      : {}),
    ...(plan.interruptedTeam !== undefined ? { interruptedTeam: plan.interruptedTeam } : {}),
  };
}

function finishShootHot(
  state: GameState,
  plan: ShootRollPlan,
  params: RuleParams,
  roller: DiceRoller,
  observer?: DamageObserver,
): void {
  const attackerNow = findOperative(state, plan.attackerId);
  const baseWeapon = attackerNow?.weapons.find((w) => w.id === plan.weaponId);
  if (!attackerNow || !baseWeapon || !hasRule(baseWeapon, "hot")) return;
  const [roll] = ensureRoll(roller(1), 1);
  const hitStat = effectiveHitStat(attackerNow, baseWeapon, params, plan.hotWorsen, 0, state);
  if (roll! < hitStat) {
    const damage = roll! * 2;
    recordDamage(
      state,
      observer,
      { operativeId: plan.attackerId, team: attackerNow.team },
      plan.attackerId,
      damage,
      "hot",
      baseWeapon.id,
    );
  }
  removeIncapacitated(state);
}

function finishShootDefenceStage(
  state: GameState,
  plan: ShootRollPlan,
  current: RollWindowPendingTarget,
  remaining: RollWindowPendingTarget[],
  inCover: boolean,
  attackResult: AttackDiceResult,
  defence: DefenceDiceResult,
  params: RuleParams,
  roller: DiceRoller,
  observer?: DamageObserver,
): void {
  const attacker = findOperative(state, plan.attackerId);
  const target = findOperative(state, current.targetId);
  if (!attacker || !target) throw new Error("resolveShoot：攻击方或目标不存在");
  const baseWeapon = attacker.weapons.find((w) => w.id === plan.weaponId);
  if (!baseWeapon) throw new Error("resolveShoot：找不到武器");
  const { auraWeapon } = shootEffectiveWeapons(state, attacker, target, baseWeapon, plan.malignantAura);
  void inCover;
  const alloc = allocateDefence(attackResult.normals, attackResult.criticals, defence.normals, defence.criticals, {
    dmgNormal: auraWeapon.dmgNormal,
    dmgCrit: auraWeapon.dmgCrit,
    brutal: hasRule(auraWeapon, "brutal"),
  });
  let damageFromAttackDice = alloc.damage;
  // IRON HALO（[AOD] p.1，Stage 67）：第一枚造成 Normal Dmg 的攻击骰伤害被无视（每场一次，自动口径）。
  const halo = applyIronHaloToShootDamage(
    state,
    target,
    damageFromAttackDice,
    alloc.unblockedNormals,
    auraWeapon.dmgNormal,
  );
  if (halo.ignored) damageFromAttackDice = halo.damage;
  let vigourReducedCount = 0;
  if (disgustingVigourApplies(target, baseWeapon.dmgNormal) && alloc.unblockedNormals > 0) {
    let damage = damageFromAttackDice;
    for (let i = 0; i < alloc.unblockedNormals; i++) {
      const [roll] = ensureRoll(roller(1), 1);
      if (roll! >= 5) {
        damage -= 1;
        vigourReducedCount += 1;
      }
    }
    damageFromAttackDice = Math.max(0, damage);
  }
  // UNLEASH DAEMON（[LG] 数据卡，Stage 68 §75）：目标为已释放恶魔的 ANOINTED 时 Dmg ≥4 −1。
  damageFromAttackDice = unleashDaemonReduceDamage(
    state,
    target.id,
    damageFromAttackDice,
    vigourReducedCount > 0,
  );
  recordDamage(
    state,
    observer,
    { operativeId: attacker.id, team: attacker.team },
    target.id,
    damageFromAttackDice,
    "shoot",
    baseWeapon.id,
  );
  // SIPHON LIFE（[LG] 数据卡，Stage 68 §75）：与 resolveShootSequence 同口径。
  maybeSiphonLifeHeal(state, attacker, baseWeapon, roller, {
    normal: alloc.unblockedNormals,
    critical: alloc.unblockedCriticals,
  });
  removeIncapacitated(state);
  continueShootAfterSequence(state, plan, remaining, params, roller, observer);
}

function finishShootAttackStage(
  state: GameState,
  plan: ShootRollPlan,
  current: RollWindowPendingTarget,
  remaining: RollWindowPendingTarget[],
  inCover: boolean,
  obscured: boolean,
  attackResult: AttackDiceResult,
  params: RuleParams,
  roller: DiceRoller,
  observer?: DamageObserver,
): void {
  const attacker = findOperative(state, plan.attackerId);
  const target = findOperative(state, current.targetId);
  if (!attacker || !target) throw new Error("resolveShoot：攻击方或目标不存在");
  const baseWeapon = attacker.weapons.find((w) => w.id === plan.weaponId);
  if (!baseWeapon) throw new Error("resolveShoot：找不到武器");
  const { auraWeapon } = shootEffectiveWeapons(state, attacker, target, baseWeapon, plan.malignantAura);
  applyDevastating(state, attacker.id, target.id, auraWeapon, attackResult.criticals, observer);
  if (hasRule(auraWeapon, "stun") && attackResult.criticals > 0) applyStun(state, target.id);
  const stillAlive = findOperative(state, current.targetId);
  if (!stillAlive || stillAlive.woundsCurrent <= 0) {
    removeIncapacitated(state);
    continueShootAfterSequence(state, plan, remaining, params, roller, observer);
    return;
  }
  const defenceMods = implacableDefenceMods(state, attacker, stillAlive, auraWeapon);
  const bundle = rollDefenceDiceWithPool(
    stillAlive,
    params,
    {
      inCover,
      // CAMO CLOAK（[AOD] p.3，Stage 67）：射击带该能力的干员时忽略 Saturate。
      saturate:
        (hasRule(auraWeapon, "saturate") || tacticGrantsSaturate(attacker, auraWeapon)) &&
        !camoCloakIgnoresSaturate(stillAlive),
      brutal: hasRule(auraWeapon, "brutal"),
      piercing: defenceMods.piercing,
      piercingCrits: defenceMods.piercingCrits,
      attackerCriticals: attackResult.criticals,
    },
    roller,
    state,
  );
  if (shootDefenceWindowCanOpen(state, params, stillAlive, bundle.pool)) {
    state.pendingRollWindow = {
      kind: "shoot_defence",
      ...shootWindowMeta(plan),
      attackerTeam: plan.attackerTeam,
      defenderTeam: plan.defenderTeam,
      turn: stillAlive.team,
      passed: [],
      attackerId: plan.attackerId,
      targetId: current.targetId,
      weaponId: plan.weaponId,
      inCover,
      obscured,
      hitWorsen: plan.hitWorsen,
      malignantAura: plan.malignantAura,
      remainingTargets: remaining,
      hotWorsen: plan.hotWorsen,
      attackResult,
      defencePool: bundle.pool,
    };
    return;
  }
  finishShootDefenceStage(
    state,
    plan,
    current,
    remaining,
    inCover,
    attackResult,
    bundle.defence,
    params,
    roller,
    observer,
  );
}

function startShootSequence(
  state: GameState,
  plan: ShootRollPlan,
  current: RollWindowPendingTarget,
  remaining: RollWindowPendingTarget[],
  params: RuleParams,
  roller: DiceRoller,
  observer?: DamageObserver,
): void {
  const attacker = findOperative(state, plan.attackerId);
  const target = findOperative(state, current.targetId);
  if (!attacker || !target) throw new Error("resolveShoot：攻击方或目标不存在");
  const baseWeapon = attacker.weapons.find((w) => w.id === plan.weaponId);
  if (!baseWeapon) throw new Error("resolveShoot：找不到武器");
  const seqCover = current.coverOverride ?? inCover(state, attacker, target, params);
  const seqObscured = current.obscuredOverride ?? isObscured(state, attacker, target, params);
  const { attackWeapon } = shootEffectiveWeapons(state, attacker, target, baseWeapon, plan.malignantAura);
  const seqHitWorsen = plan.hitWorsen + quicksilverShootWorsen(state, attacker, target);
  const { attack, pool } = rollAttackDiceWithPool(
    attacker,
    attackWeapon,
    params,
    roller,
    seqHitWorsen,
    0,
    state,
    { ...(seqObscured ? { obscured: true } : {}) },
  );
  if (
    canOpenRollWindow(
      state,
      params,
      [{ team: attacker.team, dice: pool.dice }],
      attacker.team,
    )
  ) {
    state.pendingRollWindow = {
      kind: "shoot_attack",
      ...shootWindowMeta(plan),
      attackerTeam: plan.attackerTeam,
      defenderTeam: plan.defenderTeam,
      turn: attacker.team,
      passed: [],
      attackerId: plan.attackerId,
      targetId: current.targetId,
      weaponId: plan.weaponId,
      inCover: seqCover,
      obscured: seqObscured,
      hitWorsen: plan.hitWorsen,
      malignantAura: plan.malignantAura,
      remainingTargets: remaining,
      hotWorsen: plan.hotWorsen,
      attackPool: pool,
    };
    return;
  }
  const finalAttack = finalizeAttackPool(state, attacker, attackWeapon, pool);
  finishShootAttackStage(
    state,
    plan,
    current,
    remaining,
    seqCover,
    seqObscured,
    finalAttack,
    params,
    roller,
    observer,
  );
}

function continueShootAfterSequence(
  state: GameState,
  plan: ShootRollPlan,
  remaining: RollWindowPendingTarget[],
  params: RuleParams,
  roller: DiceRoller,
  observer?: DamageObserver,
): void {
  if (remaining.length > 0) {
    startShootSequenceFromQueue(state, plan, remaining, params, roller, observer);
    return;
  }
  finishShootHot(state, plan, params, roller, observer);
}

function startShootSequenceFromQueue(
  state: GameState,
  plan: ShootRollPlan,
  queue: RollWindowPendingTarget[],
  params: RuleParams,
  roller: DiceRoller,
  observer?: DamageObserver,
): void {
  let rest = queue;
  while (rest.length > 0) {
    const current = rest[0]!;
    const target = findOperative(state, current.targetId);
    if (!target || target.woundsCurrent <= 0) {
      rest = rest.slice(1);
      continue;
    }
    startShootSequence(state, plan, current, rest.slice(1), params, roller, observer);
    return;
  }
  finishShootHot(state, plan, params, roller, observer);
}

/** Shoot 实际动作入口：带 Command Re-roll 掷骰窗口（可能暂停）的完整 Shoot 结算。 */
export function resolveShootWithRollWindows(
  state: GameState,
  attackerId: string,
  targetId: string,
  weapon: Weapon,
  params: RuleParams,
  roller: DiceRoller,
  opts: ShootResolutionOptions & { meta: ShootActionMeta },
  observer?: DamageObserver,
): void {
  const attacker = findOperative(state, attackerId);
  const primary = findOperative(state, targetId);
  if (!attacker || !primary) throw new Error("resolveShoot：攻击方或主目标不存在");
  if (
    opts.secondaryTargetIds !== undefined &&
    opts.secondaryTargetIds.length > 0 &&
    rangeRuleOf(weapon, "torrent") === null
  ) {
    throw new Error("resolveShoot：只有带 Torrent 的武器可以传入次要目标");
  }
  const primaryCover = inCover(state, attacker, primary, params);
  const primaryObscured = isObscured(state, attacker, primary, params);
  const blastTargets = blastSecondaryTargets(state, attacker, primary, weapon, params).map((o) => o.id);
  const torrentTargets = opts.secondaryTargetIds ?? [];
  const seen = new Set<string>([targetId, attackerId]);
  const secondaries: RollWindowPendingTarget[] = [];
  for (const id of blastTargets) {
    if (seen.has(id)) continue;
    seen.add(id);
    secondaries.push({ targetId: id, coverOverride: primaryCover, obscuredOverride: primaryObscured });
  }
  for (const id of torrentTargets) {
    if (seen.has(id)) continue;
    seen.add(id);
    secondaries.push({ targetId: id });
  }
  const hitWorsen = opts.hitWorsen ?? 0;
  const plan: ShootRollPlan = {
    ...opts.meta,
    attackerTeam: attacker.team,
    defenderTeam: primary.team,
    attackerId,
    weaponId: weapon.id,
    hitWorsen,
    malignantAura: opts.malignantAura === true,
    hotWorsen: hitWorsen + quicksilverShootWorsen(state, attacker, primary),
  };
  startShootSequenceFromQueue(
    state,
    plan,
    [{ targetId, coverOverride: primaryCover, obscuredOverride: primaryObscured }, ...secondaries],
    params,
    roller,
    observer,
  );
}

function resumeShootAttack(
  state: GameState,
  window: PendingShootRollWindow & { kind: "shoot_attack" },
  params: RuleParams,
  roller: DiceRoller,
  observer?: DamageObserver,
): void {
  const plan = shootSequencePlanFromWindow(window);
  const attacker = findOperative(state, window.attackerId);
  const target = findOperative(state, window.targetId);
  if (!attacker || !target) throw new Error("resolveShoot：攻击方或目标不存在");
  const baseWeapon = attacker.weapons.find((w) => w.id === window.weaponId);
  if (!baseWeapon) throw new Error("resolveShoot：找不到武器");
  const { attackWeapon } = shootEffectiveWeapons(state, attacker, target, baseWeapon, window.malignantAura);
  const attackResult = finalizeAttackPool(state, attacker, attackWeapon, window.attackPool);
  const current: RollWindowPendingTarget = { targetId: window.targetId, coverOverride: window.inCover };
  finishShootAttackStage(
    state,
    plan,
    current,
    window.remainingTargets,
    window.inCover,
    window.obscured,
    attackResult,
    params,
    roller,
    observer,
  );
}

function resumeShootDefence(
  state: GameState,
  window: PendingShootRollWindow & { kind: "shoot_defence" },
  params: RuleParams,
  roller: DiceRoller,
  observer?: DamageObserver,
): void {
  const plan = shootSequencePlanFromWindow(window);
  const target = findOperative(state, window.targetId);
  if (!target) throw new Error("resolveShoot：目标不存在");
  const defence = defenceResultFromPool(target, window.defencePool, state);
  const current: RollWindowPendingTarget = { targetId: window.targetId, coverOverride: window.inCover };
  finishShootDefenceStage(
    state,
    plan,
    current,
    window.remainingTargets,
    window.inCover,
    window.attackResult,
    defence,
    params,
    roller,
    observer,
  );
}

/** 窗口关闭后继续原结算（调用方已删除 state.pendingRollWindow）。 */
export function resumeRollWindow(
  state: GameState,
  window: PendingRollWindowState,
  params: RuleParams,
  observer?: DamageObserver,
): void {
  const roller = stateDiceRoller(state);
  if (window.kind === "shoot_attack") {
    resumeShootAttack(state, window, params, roller, observer);
    return;
  }
  if (window.kind === "shoot_defence") {
    resumeShootDefence(state, window, params, roller, observer);
    return;
  }
  resumeFightAttack(state, window, params, roller, observer);
}

// ---------------------------------------------------------------------------
// Fight 结算
// ---------------------------------------------------------------------------

export type FightActor = "attacker" | "defender";

export type FightStepLog =
  | {
      actor: FightActor;
      action: "strike";
      die: "normal" | "critical";
      damage: number;
      shockDiscard?: "normal" | "critical";
      /** NURGLE Disgusting Vigour：仅 normal 命中触发时存在。 */
      disgustingVigour?: DisgustingVigourRoll;
      /** IRON HALO（[AOD] p.1）：本次 normal strike 的伤害被无视时写 true。 */
      ironHaloIgnored?: true;
    }
  | {
      actor: FightActor;
      action: "block";
      die: "normal" | "critical";
      blocked: "normal" | "critical";
    };

export interface FightResult {
  attackerId: string;
  defenderId: string;
  attackerWeaponId: string;
  defenderWeaponId: string;
  attackerAttack: AttackDiceResult;
  defenderAttack: AttackDiceResult;
  devastatingToAttacker: number;
  devastatingToDefender: number;
  devastatingToOthers: Record<string, number>;
  stunnedAttacker: boolean;
  stunnedDefender: boolean;
  log: FightStepLog[];
  damageToAttacker: number;
  damageToDefender: number;
  incapacitated: Incapacitated[];
}

export interface FightResolutionOptions {
  defenderCannotRetaliate?: boolean;
  /** SHOCK ASSAULT（[AOD] p.7）：本序列攻击方近战武器获得 Shock，首次 strike +1 伤害（上限 7）。 */
  shockAssault?: boolean;
  /** 原动作是否在反制中（掷骰窗口延后收尾用）。 */
  counteracting?: boolean;
  /** 实际 Fight 动作开启失能前响应；直接结算的旧调用缺省保持一次性完成。 */
  pauseForUnendingBloodshed?: boolean;
  actionKind?: PendingUnendingBloodshedState["actionKind"];
  actorId?: string;
  actorTeam?: TeamId;
  interruptedOperativeId?: string;
  interruptedTeam?: TeamId;
}

type FightSuspension = Omit<
  PendingUnendingBloodshedState,
  "operativeId" | "enemyId" | "team"
>;

function suspensionSuccesses(pending: FightSuspension, operativeId: string): {
  normal: number;
  critical: number;
} {
  return operativeId === pending.attackerId
    ? { normal: pending.attackerNormals, critical: pending.attackerCriticals }
    : { normal: pending.defenderNormals, critical: pending.defenderCriticals };
}

/** 若当前有失能的 KHORNE 可响应则打开窗口；双方同时失能时按 attacker → defender 依次响应。 */
function openUnendingBloodshedResponse(
  state: GameState,
  suspension: FightSuspension,
  excludeOperativeId?: string,
): boolean {
  for (const operativeId of [suspension.attackerId, suspension.defenderId]) {
    if (operativeId === excludeOperativeId) continue;
    const op = findOperative(state, operativeId);
    if (!op || op.woundsCurrent > 0) continue;
    if (!op.keywords.includes("LEGIONARY") || !op.keywords.includes("KHORNE")) continue;
    if ((state.firefightPloysUsed?.[op.team] ?? []).includes("unending_bloodshed")) continue;
    if ((state.cp[op.team] ?? 0) < 1) continue;
    const successes = suspensionSuccesses(suspension, operativeId);
    if (successes.normal + successes.critical === 0) continue;
    const enemyId = operativeId === suspension.attackerId ? suspension.defenderId : suspension.attackerId;
    state.pendingUnendingBloodshed = {
      ...suspension,
      operativeId,
      enemyId,
      team: op.team,
    };
    return true;
  }
  return false;
}

function fightResultFromSuspension(
  pending: FightSuspension,
  incapacitated: Incapacitated[],
): FightResult {
  return {
    attackerId: pending.attackerId,
    defenderId: pending.defenderId,
    attackerWeaponId: pending.attackerWeaponId,
    defenderWeaponId: pending.defenderWeaponId,
    attackerAttack: pending.attackerAttack,
    defenderAttack: pending.defenderAttack,
    devastatingToAttacker: pending.devastatingToAttacker,
    devastatingToDefender: pending.devastatingToDefender,
    devastatingToOthers: pending.devastatingToOthers,
    stunnedAttacker: pending.stunnedAttacker,
    stunnedDefender: pending.stunnedDefender,
    log: pending.log,
    damageToAttacker: pending.damageToAttacker,
    damageToDefender: pending.damageToDefender,
    incapacitated,
  };
}

/**
 * 解决失能前响应。`success` 缺省表示放弃；否则用所选未结算成功做一次 Strike。
 * 若双方同时失能且另一方也可响应，会保留下一个窗口；全部响应结束后才统一移除失能者。
 */
export function settleUnendingBloodshed(
  state: GameState,
  success: "normal" | "critical" | undefined,
  observer?: DamageObserver,
): FightResult {
  const pending = state.pendingUnendingBloodshed;
  if (!pending) throw new Error("当前没有 Unending Bloodshed 响应窗口");
  const suspension: FightSuspension = { ...pending };
  const attackerTurn = pending.operativeId === pending.attackerId;
  const available = suspensionSuccesses(suspension, pending.operativeId);
  if (success !== undefined && available[success] <= 0) {
    throw new Error(`${pending.operativeId} 没有未结算的 ${success} success`);
  }

  if (success !== undefined) {
    if (attackerTurn) {
      if (success === "normal") suspension.attackerNormals--;
      else suspension.attackerCriticals--;
    } else if (success === "normal") suspension.defenderNormals--;
    else suspension.defenderCriticals--;

    const self = findOperative(state, pending.operativeId);
    const enemy = findOperative(state, pending.enemyId);
    const weaponId = attackerTurn ? pending.attackerWeaponId : pending.defenderWeaponId;
    const weapon = self?.weapons.find((w) => w.id === weaponId);
    if (!self || !enemy || !weapon) throw new Error("Unending Bloodshed 找不到干员或近战武器");

    let shockDiscard: "normal" | "critical" | undefined;
    const shockKey = attackerTurn ? "shockUsedAttacker" : "shockUsedDefender";
    if (success === "critical" && hasRule(weapon, "shock") && !suspension[shockKey]) {
      suspension[shockKey] = true;
      if (attackerTurn) {
        if (suspension.defenderNormals > 0) {
          suspension.defenderNormals--;
          shockDiscard = "normal";
        } else if (suspension.defenderCriticals > 0) {
          suspension.defenderCriticals--;
          shockDiscard = "critical";
        }
      } else if (suspension.attackerNormals > 0) {
        suspension.attackerNormals--;
        shockDiscard = "normal";
      } else if (suspension.attackerCriticals > 0) {
        suspension.attackerCriticals--;
        shockDiscard = "critical";
      }
    }

    const baseDamage = fightWeaponDamage(state, self, weapon);
    let damage = success === "critical" ? baseDamage.dmgCrit : baseDamage.dmgNormal;
    let vigourRoll: DisgustingVigourRoll | undefined;
    let ironHaloIgnored = false;
    // IRON HALO（[AOD] p.1，Stage 67）：normal strike 的 Normal Dmg 被无视（每场一次，自动口径）。
    if (success === "normal" && ironHaloAvailable(state, enemy)) {
      markIronHaloUsed(state, enemy.team);
      damage = 0;
      ironHaloIgnored = true;
    } else if (success === "normal" && disgustingVigourApplies(enemy, damage)) {
      const [roll] = ensureRoll(stateDiceRoller(state)(1), 1);
      const reduced = roll! >= 5;
      if (reduced) damage -= 1;
      vigourRoll = { roll: roll!, reduced };
    }
    // UNLEASH DAEMON（[LG] 数据卡，Stage 68 §75）：受伤方为已释放恶魔的 ANOINTED 时 Dmg ≥4 −1。
    damage = unleashDaemonReduceDamage(state, enemy.id, damage, vigourRoll?.reduced === true);
    recordDamage(
      state,
      observer,
      { operativeId: self.id, team: self.team },
      enemy.id,
      damage,
      "fight",
      weapon.id,
    );
    if (attackerTurn) suspension.damageToDefender += damage;
    else suspension.damageToAttacker += damage;
    suspension.log = [
      ...suspension.log,
      {
        actor: attackerTurn ? "attacker" : "defender",
        action: "strike",
        die: success,
        damage,
        ...(shockDiscard ? { shockDiscard } : {}),
        ...(vigourRoll ? { disgustingVigour: vigourRoll } : {}),
        ...(ironHaloIgnored ? { ironHaloIgnored: true as const } : {}),
      },
    ];
  }

  delete state.pendingUnendingBloodshed;
  // 当前失能者的窗口已消费（使用或放弃），不能因为 CP/已用记录在 apply 后才落账而再次打开。
  if (openUnendingBloodshedResponse(state, suspension, pending.operativeId)) {
    return fightResultFromSuspension(suspension, []);
  }
  const dead = removeIncapacitated(state);
  maybeSoulGorge(state, suspension, dead, stateDiceRoller(state));
  return fightResultFromSuspension(suspension, dead);
}

/**
 * 结算一次 Fight 序列（攻击方 + 反击方）。[LR] p.2 四步；[UL] p.3「一方失能动作立即结束」。
 *
 * 交替处理攻击骰的固定策略（双方相同，见 rules-notes §7.4）：
 * 1. 能用一颗骰直接击倒对方 → Strike（normal 够用则优先用 normal）；
 * 2. 否则如果对方下一手有一颗能击倒自己的骰，且自己能挡掉它 → Block 那颗骰；
 * 3. 否则 Strike 手中伤害最高的一颗骰（critical 优先）。
 * Brutal 限制对手只能用 critical success 去挡（[LR] p.3）。
 *
 * 本文件把 Fight 拆成「掷骰」与「从最终攻击骰继续结算」两段：
 * - 旧调用 resolveFight 保持一次性结算；
 * - 实际 Fight 动作走 resolveFightWithRollWindows（Stage 61 §66/§67），可在掷骰后暂停打开
 *   Command Re-roll 窗口，窗口关闭后由 resolveFightFromAttackDice 继续。
 */
function resolveFightFromAttackDice(
  state: GameState,
  attackerId: string,
  defenderId: string,
  attackerWeapon: Weapon,
  defenderWeapon: Weapon,
  params: RuleParams,
  roller: DiceRoller,
  attackerAttack: AttackDiceResult,
  defenderAttack: AttackDiceResult,
  opts: FightResolutionOptions = {},
  observer?: DamageObserver,
): FightResult {
  const attacker = findOperative(state, attackerId);
  const defender = findOperative(state, defenderId);
  if (!attacker || !defender) throw new Error("resolveFight：攻击方或目标不存在");
  const attackerDamage = fightWeaponDamage(state, attacker, attackerWeapon);
  const defenderDamage = fightWeaponDamage(state, defender, defenderWeapon);
  // SHOCK ASSAULT（[AOD] p.7）：本序列攻击方近战武器临时获得 Shock（不重复追加）。
  const attackerFightWeapon =
    opts.shockAssault === true && !hasRule(attackerWeapon, "shock")
      ? { ...attackerWeapon, rules: [...attackerWeapon.rules, { type: "shock" as const }] }
      : attackerWeapon;
  // BLOOD FOR THE BLOOD GOD 第一段（[LG] p.6, p.11）：友方非 KHORNE LEGIONARY 作为攻击方
  // （fighting，不含 retaliating）时，本次序列首次 strike +1 伤害（上限 7）；Block 不消耗该标记。
  let firstStrikePending =
    attackerWeapon.kind === "melee" && bloodForBloodGodFirstStrike(state, attacker);
  // SHOCK ASSAULT：攻击方首次实际 strike 前有效；Block/未 strike 不消耗，加伤与上面同口径封顶 7。
  let shockAssaultPending = opts.shockAssault === true;
  const boostFirstStrikeDamage = (d: { dmgNormal: number; dmgCrit: number }) => ({
    dmgNormal: Math.min(7, d.dmgNormal + 1),
    dmgCrit: Math.min(7, d.dmgCrit + 1),
  });
  void params;

  const log: FightStepLog[] = [];

  // Devastating 在保有 critical 时立即生效（双方骰子同一步骤保留，均结算）
  const devFromAttacker = applyDevastating(
    state,
    attackerId,
    defenderId,
    attackerWeapon,
    attackerAttack.criticals,
    observer,
  );
  const devFromDefender = applyDevastating(
    state,
    defenderId,
    attackerId,
    defenderWeapon,
    defenderAttack.criticals,
    observer,
  );
  const devastatingToOthers: Record<string, number> = {};
  for (const src of [devFromAttacker.toOthers, devFromDefender.toOthers]) {
    for (const [id, amount] of Object.entries(src)) {
      devastatingToOthers[id] = (devastatingToOthers[id] ?? 0) + amount;
    }
  }

  // Stun：保有 critical 时对对手生效
  let stunnedDefender = false;
  let stunnedAttacker = false;
  if (defenderAttack.criticals > 0) stunnedAttacker = applyStun(state, attackerId);
  if (attackerAttack.criticals > 0) stunnedDefender = applyStun(state, defenderId);

  let damageToAttacker = devFromDefender.toTarget;
  let damageToDefender = devFromAttacker.toTarget;

  let an = attackerAttack.normals;
  let ac = attackerAttack.criticals;
  let dn = defenderAttack.normals;
  let dc = defenderAttack.criticals;
  // VICIOUS REFLEXES（[LG] 数据卡，Stage 68 §75）：Shrivetalon 反击（retaliating，即本引擎
  // 的防守方）时由防守方先结算第一枚攻击骰（交替顺序从防守方开始）。
  let turn: FightActor =
    state.legionaryAbilities === true && hasLegionaryAbility(defender, "vicious_reflexes")
      ? "defender"
      : "attacker";
  const shockUsed = { attacker: false, defender: false };
  const wounds = (id: string): number => findOperative(state, id)!.woundsCurrent;

  while (wounds(attackerId) > 0 && wounds(defenderId) > 0 && an + ac + dn + dc > 0) {
    const attackerTurn: boolean = turn === "attacker";
    const selfN = attackerTurn ? an : dn;
    const selfC = attackerTurn ? ac : dc;
    if (selfN + selfC === 0) {
      turn = attackerTurn ? "defender" : "attacker";
      continue;
    }
    const oppN = attackerTurn ? dn : an;
    const oppC = attackerTurn ? dc : ac;
    const selfId = attackerTurn ? attackerId : defenderId;
    const oppId = attackerTurn ? defenderId : attackerId;
    const selfWeapon = attackerTurn ? attackerFightWeapon : defenderWeapon;
    const oppWeapon = attackerTurn ? defenderWeapon : attackerFightWeapon;
    const pendingAttackerDamage =
      firstStrikePending || shockAssaultPending
        ? boostFirstStrikeDamage(attackerDamage)
        : attackerDamage;
    const selfDamage = attackerTurn ? pendingAttackerDamage : defenderDamage;
    const oppDamage = attackerTurn ? defenderDamage : pendingAttackerDamage;
    const selfHp = wounds(selfId);
    const oppHp = wounds(oppId);
    const selfOp = findOperative(state, selfId)!;
    const oppOp = findOperative(state, oppId)!;
    const oppBrutal = hasRule(oppWeapon, "brutal");
    const selfDueller = tacticGrantsDueller(attackerTurn ? attacker : defender);
    const oppResolute = tacticIgnoresAplChanges(attackerTurn ? defender : attacker);

    type FightChoice =
      | { action: "strike"; die: "normal" | "critical" }
      | { action: "block"; die: "normal" | "critical"; target: "normal" | "critical" };
    let choice: FightChoice | null = null;

    // 1. 直接击倒。面对 NURGLE Disgusting Vigour（[LG] p.5），Normal Dmg ≥3 可能被 −1，
    // 因此只有减伤后的下限仍足以击倒时才把 normal 骰当作「直接击倒」。
    const guaranteedOppNormalDamage = disgustingVigourApplies(oppOp, selfDamage.dmgNormal)
      ? selfDamage.dmgNormal - 1
      : selfDamage.dmgNormal;
    if (selfN > 0 && guaranteedOppNormalDamage >= oppHp) {
      choice = { action: "strike", die: "normal" };
    } else if (selfC > 0 && selfDamage.dmgCrit >= oppHp) {
      choice = { action: "strike", die: "critical" };
    }

    // 2. 挡住对方下一手的致命骰；对方 normal 骰打我方的 NURGLE 干员时同样按减伤下限判断是否致命。
    if (!choice && oppN + oppC > 0) {
      const killerCrit = oppC > 0 && oppDamage.dmgCrit >= selfHp;
      const guaranteedSelfNormalDamage = disgustingVigourApplies(selfOp, oppDamage.dmgNormal)
        ? oppDamage.dmgNormal - 1
        : oppDamage.dmgNormal;
      const killerNormal = oppN > 0 && guaranteedSelfNormalDamage >= selfHp;
      const canBlockTarget = (target: "normal" | "critical"): boolean => {
        // DUELLER（[AOD] p.4）：normal success 可以 1 挡 1 挡掉 critical（敌方武器带 Brutal 时无效）。
        if (target === "critical") return selfC > 0 || (selfDueller && selfN > 0 && !oppBrutal);
        return selfC > 0 || (selfN > 0 && !oppBrutal);
      };
      let target: "normal" | "critical" | null = null;
      if (killerCrit && canBlockTarget("critical")) target = "critical";
      else if (killerNormal && canBlockTarget("normal")) target = "normal";
      if (target) {
        // 能用 normal 挡时优先用 normal（挡 critical 只在 DUELLER 且敌方无 Brutal 时可用）。
        const blockDie: "normal" | "critical" =
          selfN > 0 && !oppBrutal && (target === "normal" || selfDueller) ? "normal" : "critical";
        choice = { action: "block", die: blockDie, target };
      }
    }

    // 3. 默认用最高伤害骰 Strike
    if (!choice) {
      choice = selfC > 0 ? { action: "strike", die: "critical" } : { action: "strike", die: "normal" };
    }

    if (choice.action === "strike") {
      if (choice.die === "critical") {
        if (attackerTurn) ac--;
        else dc--;
      } else {
        if (attackerTurn) an--;
        else dn--;
      }

      let shockDiscard: "normal" | "critical" | undefined;
      // RESOLUTE（[AOD] p.4）：不受敌方 Shock 武器规则影响 ⇒ 不弃对方骰。
      if (choice.die === "critical" && hasRule(selfWeapon, "shock") && !shockUsed[turn] && !oppResolute) {
        shockUsed[turn] = true;
        if (oppN > 0) {
          if (attackerTurn) dn--;
          else an--;
          shockDiscard = "normal";
        } else if (oppC > 0) {
          if (attackerTurn) dc--;
          else ac--;
          shockDiscard = "critical";
        }
      }

      let dmg = choice.die === "critical" ? selfDamage.dmgCrit : selfDamage.dmgNormal;
      let vigourRoll: DisgustingVigourRoll | undefined;
      let ironHaloIgnored = false;
      // IRON HALO（[AOD] p.1，Stage 67）：normal strike 的 Normal Dmg 被无视（每场一次，自动口径）。
      if (choice.die === "normal" && ironHaloAvailable(state, oppOp)) {
        markIronHaloUsed(state, oppOp.team);
        dmg = 0;
        ironHaloIgnored = true;
      } else if (choice.die === "normal" && disgustingVigourApplies(oppOp, dmg)) {
        // NURGLE Disgusting Vigour（[LG] p.5）：仅对 normal strike 且 Normal Dmg ≥3 逐次掷 1D6，5+ 该次伤害 −1。
        const [roll] = ensureRoll(roller(1), 1);
        const reduced = roll! >= 5;
        if (reduced) dmg -= 1;
        vigourRoll = { roll: roll!, reduced };
      }
      if (attackerTurn) {
        firstStrikePending = false;
        shockAssaultPending = false;
      }
      // UNLEASH DAEMON（[LG] 数据卡，Stage 68 §75）：受伤方为已释放恶魔的 ANOINTED 时
      // Dmg ≥4 −1（NURGLE 与 Vigour 合计至多 −1）。
      dmg = unleashDaemonReduceDamage(state, oppId, dmg, vigourRoll?.reduced === true);
      recordDamage(
        state,
        observer,
        { operativeId: selfId, team: attackerTurn ? attacker.team : defender.team },
        oppId,
        dmg,
        "fight",
        selfWeapon.id,
      );
      // SIPHON LIFE（[LG] 数据卡，Stage 68 §75）：Acolyte 以 Life Siphon / Fell Dagger 造成伤害时，
      // 每枚造成伤害的攻击骰使一名可见且 6″ 内的友方 LEGIONARY 回复 1 伤口（critical 回 D3）。
      if (dmg > 0 && isSiphonLifeWeapon(state, selfOp, selfWeapon)) {
        maybeSiphonLifeHeal(state, selfOp, selfWeapon, roller, {
          normal: choice.die === "normal" ? 1 : 0,
          critical: choice.die === "critical" ? 1 : 0,
        });
      }
      if (attackerTurn) damageToDefender += dmg;
      else damageToAttacker += dmg;
      log.push({
        actor: turn,
        action: "strike",
        die: choice.die,
        damage: dmg,
        ...(shockDiscard ? { shockDiscard } : {}),
        ...(vigourRoll ? { disgustingVigour: vigourRoll } : {}),
        ...(ironHaloIgnored ? { ironHaloIgnored: true as const } : {}),
      });
    } else {
      if (choice.die === "critical") {
        if (attackerTurn) ac--;
        else dc--;
      } else {
        if (attackerTurn) an--;
        else dn--;
      }
      if (choice.target === "critical") {
        if (attackerTurn) dc--;
        else ac--;
      } else {
        if (attackerTurn) dn--;
        else an--;
      }
      log.push({ actor: turn, action: "block", die: choice.die, blocked: choice.target });
    }

    turn = attackerTurn ? "defender" : "attacker";
  }

  const suspension: FightSuspension = {
    actionKind: opts.actionKind ?? "fight",
    actorId: opts.actorId ?? attackerId,
    actorTeam: opts.actorTeam ?? attacker.team,
    attackerId,
    defenderId,
    attackerWeaponId: attackerWeapon.id,
    defenderWeaponId: defenderWeapon.id,
    attackerAttack,
    defenderAttack,
    attackerNormals: an,
    attackerCriticals: ac,
    defenderNormals: dn,
    defenderCriticals: dc,
    shockUsedAttacker: shockUsed.attacker,
    shockUsedDefender: shockUsed.defender,
    devastatingToAttacker: devFromDefender.toTarget,
    devastatingToDefender: devFromAttacker.toTarget,
    devastatingToOthers,
    stunnedAttacker,
    stunnedDefender,
    log,
    damageToAttacker,
    damageToDefender,
    ...(opts.interruptedOperativeId !== undefined
      ? { interruptedOperativeId: opts.interruptedOperativeId }
      : {}),
    ...(opts.interruptedTeam !== undefined ? { interruptedTeam: opts.interruptedTeam } : {}),
  };
  if (opts.pauseForUnendingBloodshed && openUnendingBloodshedResponse(state, suspension)) {
    return fightResultFromSuspension(suspension, []);
  }
  const dead = removeIncapacitated(state);
  maybeSoulGorge(state, suspension, dead, roller);
  return fightResultFromSuspension(suspension, dead);
}


interface FightRollPools {
  attackerPool: RollWindowAttackPool;
  defenderPool: RollWindowAttackPool;
  attackerAttack: AttackDiceResult;
  defenderAttack: AttackDiceResult;
}

interface PreparedFightRolls {
  attacker: Operative;
  defender: Operative;
  attackerFightWeapon: Weapon;
  attackerRollWeapon: Weapon;
  defenderRollWeapon: Weapon;
  attackerHitWorsen: number;
  defenderHitWorsen: number;
  attackerAssists: number;
  defenderAssists: number;
}

/** 计算 Fight 双方骰池修正（Marks、Doctrine、Shock Assault、Assist、Injured、Quicksilver），不掷骰。 */
function prepareFightRolls(
  state: GameState,
  attackerId: string,
  defenderId: string,
  attackerWeapon: Weapon,
  defenderWeapon: Weapon,
  params: RuleParams,
  opts: FightResolutionOptions,
): PreparedFightRolls {
  const attacker = findOperative(state, attackerId);
  const defender = findOperative(state, defenderId);
  if (!attacker || !defender) throw new Error("resolveFight：攻击方或目标不存在");
  const attackerFightWeapon =
    opts.shockAssault === true && !hasRule(attackerWeapon, "shock")
      ? { ...attackerWeapon, rules: [...attackerWeapon.rules, { type: "shock" as const }] }
      : attackerWeapon;
  // Fight assist（Stage 49 §54；[W-CR] Core Rules › Fight › 3. Roll Attack Dice）：
  // 双方各自统计；Hit 每名助手改善 1（规则原文线性叠加，不设上限）。
  const attackerAssists = countAssistingOperatives(
    state.operatives,
    attacker,
    defender,
    (a, b) => inControlRange(state, a, b, params.controlRangeIn),
  );
  const defenderAssists = countAssistingOperatives(
    state.operatives,
    defender,
    attacker,
    (a, b) => inControlRange(state, a, b, params.controlRangeIn),
  );
  // QUICKSILVER SPEED 第一段：移动过的友方 LEGIONARY 参与近战时，敌方近战武器 Hit 变差 1；
  // 不与 Injured 叠加（被变差一方已 Injured 则不再额外变差）。
  const attackerInjured = isInjured(attacker) && !ignoresInjuredStats(state, attacker);
  const defenderInjured = isInjured(defender) && !ignoresInjuredStats(state, defender);
  const attackerHitWorsen =
    quicksilverWorsensMeleeHit(state, defender, attackerWeapon) && !attackerInjured ? 1 : 0;
  const defenderHitWorsen =
    quicksilverWorsensMeleeHit(state, attacker, defenderWeapon) && !defenderInjured ? 1 : 0;
  const attackerRollWeapon = withDaemonClawRules(
    state,
    attacker,
    markAttackWeapon(attacker, aodDoctrineFightWeapon(state, attacker, attackerFightWeapon), defender),
  );
  const defenderRollWeapon = withDaemonClawRules(
    state,
    defender,
    markAttackWeapon(defender, aodDoctrineFightWeapon(state, defender, defenderWeapon), attacker),
  );
  return {
    attacker,
    defender,
    attackerFightWeapon,
    attackerRollWeapon,
    defenderRollWeapon,
    attackerHitWorsen,
    defenderHitWorsen,
    attackerAssists,
    defenderAssists,
  };
}

/** 掷 Fight 双方攻击骰（顺序：攻击方→防守方；不能 retaliate 的一方不掷骰）。 */
function rollFightPools(
  state: GameState,
  attackerId: string,
  defenderId: string,
  attackerWeapon: Weapon,
  defenderWeapon: Weapon,
  params: RuleParams,
  roller: DiceRoller,
  opts: FightResolutionOptions,
): FightRollPools {
  const prepared = prepareFightRolls(
    state,
    attackerId,
    defenderId,
    attackerWeapon,
    defenderWeapon,
    params,
    opts,
  );
  const { attacker, defender, attackerRollWeapon, defenderRollWeapon } = prepared;
  const attackerBundle = rollAttackDiceWithPool(
    attacker,
    attackerRollWeapon,
    params,
    roller,
    prepared.attackerHitWorsen,
    prepared.attackerAssists,
    state,
  );
  // Point-blank shot 之后到被打断敌方激活结束前不能 retaliate（[TW] p.7）：
  // 防守方不掷攻击骰、不参与 Strike/Block（规则未给出更多细则，口径见 rules-notes §12）。
  if (opts.defenderCannotRetaliate) {
    const hitStat = effectiveHitStat(
      defender,
      defenderWeapon,
      params,
      prepared.defenderHitWorsen,
      prepared.defenderAssists,
      state,
    );
    const defenderPool: RollWindowAttackPool = {
      dice: [],
      accurate: 0,
      hitStat,
      lethal: effectiveLethalThreshold(defenderWeapon, params),
      rolledValues: [],
    };
    return {
      attackerPool: attackerBundle.pool,
      defenderPool,
      attackerAttack: attackerBundle.attack,
      defenderAttack: attackResultFromPool(defender, defenderRollWeapon, defenderPool),
    };
  }
  const defenderBundle = rollAttackDiceWithPool(
    defender,
    defenderRollWeapon,
    params,
    roller,
    prepared.defenderHitWorsen,
    prepared.defenderAssists,
    state,
  );
  return {
    attackerPool: attackerBundle.pool,
    defenderPool: defenderBundle.pool,
    attackerAttack: attackerBundle.attack,
    defenderAttack: defenderBundle.attack,
  };
}

/**
 * TILTING SHIELDS（[AOD] p.8, p.10）响应资格：
 * 友方 ANGEL OF DEATH 干员 fighting（攻击方）或 retaliating（防守方）时，在对手掷出攻击骰后、
 * 重掷前可使用；该阵营须已装备、本 TP 未用，且对手确实会掷攻击骰（不能 retaliate 时不触发）。
 * 返回顺序：攻击方阵营优先，其次防守方阵营（双方均 AOD 时依次响应）。
 */
export function tiltingShieldsEligibleTeams(
  state: GameState,
  attacker: Operative,
  defender: Operative,
  attackerWeapon: Weapon,
  defenderWeapon: Weapon,
  defenderCannotRetaliate: boolean,
): TeamId[] {
  if (defenderCannotRetaliate) return [];
  const out: TeamId[] = [];
  if (
    defenderWeapon.atk > 0 &&
    attacker.keywords.includes("ANGEL OF DEATH") &&
    teamHasEquipment(state, attacker.team, "tilting_shields") &&
    !equipmentUsedThisTp(state, attacker.team, "tilting_shields")
  ) {
    out.push(attacker.team);
  }
  if (
    attackerWeapon.atk > 0 &&
    defender.keywords.includes("ANGEL OF DEATH") &&
    teamHasEquipment(state, defender.team, "tilting_shields") &&
    !equipmentUsedThisTp(state, defender.team, "tilting_shields")
  ) {
    if (!out.includes(defender.team)) out.push(defender.team);
  }
  return out;
}

/**
 * Fight 攻击骰最终确定（CR 窗口关闭或一次性结算）：结算 PURITY SEALS 后按既有口径
 * 重算双方攻击骰结果（含 Shock Assault 临时 Shock 与 Marks 武器修正）。
 */
function finalizeFightAttackResults(
  state: GameState,
  attacker: Operative,
  defender: Operative,
  attackerWeapon: Weapon,
  defenderWeapon: Weapon,
  opts: FightResolutionOptions,
  pools: FightRollPools,
): { attackerAttack: AttackDiceResult; defenderAttack: AttackDiceResult } {
  const attackerFightWeapon =
    opts.shockAssault === true && !hasRule(attackerWeapon, "shock")
      ? { ...attackerWeapon, rules: [...attackerWeapon.rules, { type: "shock" as const }] }
      : attackerWeapon;
  applyPuritySealsToAttackPool(state, attacker, pools.attackerPool);
  if (!opts.defenderCannotRetaliate) {
    applyPuritySealsToAttackPool(state, defender, pools.defenderPool);
  }
  const attackerMarkWeapon = markAttackWeapon(attacker, attackerFightWeapon, defender);
  const defenderMarkWeapon = markAttackWeapon(defender, defenderWeapon, attacker);
  return {
    attackerAttack: attackResultFromPool(attacker, attackerMarkWeapon, pools.attackerPool),
    defenderAttack: attackResultFromPool(defender, defenderMarkWeapon, pools.defenderPool),
  };
}

export function resolveFight(
  state: GameState,
  attackerId: string,
  defenderId: string,
  attackerWeapon: Weapon,
  defenderWeapon: Weapon,
  params: RuleParams,
  roller: DiceRoller,
  opts: FightResolutionOptions = {},
  observer?: DamageObserver,
): FightResult {
  const pools = rollFightPools(
    state,
    attackerId,
    defenderId,
    attackerWeapon,
    defenderWeapon,
    params,
    roller,
    opts,
  );
  const attacker = findOperative(state, attackerId);
  const defender = findOperative(state, defenderId);
  if (!attacker || !defender) throw new Error("resolveFight：攻击方或目标不存在");
  const results = finalizeFightAttackResults(
    state,
    attacker,
    defender,
    attackerWeapon,
    defenderWeapon,
    opts,
    pools,
  );
  return resolveFightFromAttackDice(
    state,
    attackerId,
    defenderId,
    attackerWeapon,
    defenderWeapon,
    params,
    roller,
    results.attackerAttack,
    results.defenderAttack,
    opts,
    observer,
  );
}

/** 掷骰窗口可打开时写入 pendingRollWindow（Fight 从 initiative 起手）。 */
function maybeOpenFightRollWindow(
  state: GameState,
  params: RuleParams,
  attacker: Operative,
  defender: Operative,
  attackerId: string,
  defenderId: string,
  attackerWeapon: Weapon,
  defenderWeapon: Weapon,
  opts: FightResolutionOptions,
  pools: FightRollPools,
): boolean {
  const entries = [
    { team: attacker.team, dice: pools.attackerPool.dice },
    { team: defender.team, dice: pools.defenderPool.dice },
  ];
  if (
    state.phase !== "turning_point" ||
    state.subPhase !== "firefight" ||
    !canOpenRollWindow(state, params, entries)
  ) {
    return false;
  }
  const eligible = entries
    .filter(
      (e) =>
        (state.cp[e.team] ?? 0) >= params.ployCostCp && e.dice.some((d) => !d.rerolled),
    )
    .map((e) => e.team);
  const initiative = state.initiative;
  const turn = initiative !== null && eligible.includes(initiative) ? initiative : eligible[0]!;
  state.pendingRollWindow = {
    kind: "fight_attack",
    actionKind: opts.actionKind ?? "fight",
    actorId: opts.actorId ?? attackerId,
    actorTeam: opts.actorTeam ?? attacker.team,
    counteracting: opts.counteracting === true,
    attackerTeam: attacker.team,
    defenderTeam: defender.team,
    turn,
    passed: [],
    ...(opts.interruptedOperativeId !== undefined
      ? { interruptedOperativeId: opts.interruptedOperativeId }
      : {}),
    ...(opts.interruptedTeam !== undefined ? { interruptedTeam: opts.interruptedTeam } : {}),
    attackerId,
    defenderId,
    attackerWeaponId: attackerWeapon.id,
    defenderWeaponId: defenderWeapon.id,
    shockAssault: opts.shockAssault === true,
    defenderCannotRetaliate: opts.defenderCannotRetaliate === true,
    attackerPool: pools.attackerPool,
    defenderPool: pools.defenderPool,
  };
  return true;
}

/**
 * Fight 实际动作入口：带 TILTING SHIELDS 响应窗口与 Command Re-roll 掷骰窗口。
 * 返回 null 表示停在窗口（继续结算由 resumeFightAfterTiltingShields / resumeFightAttack 完成）。
 *
 * TILTING SHIELDS（[AOD] p.8, p.10）：若 AOD 方满足条件，先掷出双方**初始**攻击骰并暂停
 * （在自动重掷与 Command Re-roll 之前）；窗口关闭后再自动重掷并进入后续窗口/结算。
 * 未装备或已用时不改变原有单次掷骰顺序与随机数消耗（旧回放/旧测试口径不变）。
 */
export function resolveFightWithRollWindows(
  state: GameState,
  attackerId: string,
  defenderId: string,
  attackerWeapon: Weapon,
  defenderWeapon: Weapon,
  params: RuleParams,
  roller: DiceRoller,
  opts: FightResolutionOptions = {},
  observer?: DamageObserver,
): FightResult | null {
  const attacker = findOperative(state, attackerId);
  const defender = findOperative(state, defenderId);
  if (!attacker || !defender) throw new Error("resolveFight：攻击方或目标不存在");
  const tiltingTeams =
    state.phase === "turning_point" && state.subPhase === "firefight"
      ? tiltingShieldsEligibleTeams(
          state,
          attacker,
          defender,
          attackerWeapon,
          defenderWeapon,
          opts.defenderCannotRetaliate === true,
        )
      : [];
  if (tiltingTeams.length > 0) {
    const prepared = prepareFightRolls(
      state,
      attackerId,
      defenderId,
      attackerWeapon,
      defenderWeapon,
      params,
      opts,
    );
    const attackerPrep = prepareAttackRoll(
      attacker,
      prepared.attackerRollWeapon,
      params,
      prepared.attackerHitWorsen,
      prepared.attackerAssists,
      state,
    );
    const attackerInitial = rollInitialAttackDice(attackerPrep, roller);
    let defenderInitial: number[] = [];
    if (!opts.defenderCannotRetaliate) {
      const defenderPrep = prepareAttackRoll(
        defender,
        prepared.defenderRollWeapon,
        params,
        prepared.defenderHitWorsen,
        prepared.defenderAssists,
        state,
      );
      defenderInitial = rollInitialAttackDice(defenderPrep, roller);
    }
    state.pendingTiltingShields = {
      actionKind: opts.actionKind ?? "fight",
      actorId: opts.actorId ?? attackerId,
      actorTeam: opts.actorTeam ?? attacker.team,
      counteracting: opts.counteracting === true,
      ...(opts.interruptedOperativeId !== undefined
        ? { interruptedOperativeId: opts.interruptedOperativeId }
        : {}),
      ...(opts.interruptedTeam !== undefined ? { interruptedTeam: opts.interruptedTeam } : {}),
      attackerTeam: attacker.team,
      defenderTeam: defender.team,
      attackerId,
      defenderId,
      attackerWeaponId: attackerWeapon.id,
      defenderWeaponId: defenderWeapon.id,
      shockAssault: opts.shockAssault === true,
      defenderCannotRetaliate: opts.defenderCannotRetaliate === true,
      attackerInitial,
      defenderInitial,
      eligibleTeams: tiltingTeams,
      resolvedTeams: [],
      blockedAttackTeams: [],
      turn: tiltingTeams[0]!,
    };
    return null;
  }
  const pools = rollFightPools(
    state,
    attackerId,
    defenderId,
    attackerWeapon,
    defenderWeapon,
    params,
    roller,
    opts,
  );
  if (
    maybeOpenFightRollWindow(
      state,
      params,
      attacker,
      defender,
      attackerId,
      defenderId,
      attackerWeapon,
      defenderWeapon,
      opts,
      pools,
    )
  ) {
    return null;
  }
  const results = finalizeFightAttackResults(
    state,
    attacker,
    defender,
    attackerWeapon,
    defenderWeapon,
    opts,
    pools,
  );
  return resolveFightFromAttackDice(
    state,
    attackerId,
    defenderId,
    attackerWeapon,
    defenderWeapon,
    params,
    roller,
    results.attackerAttack,
    results.defenderAttack,
    opts,
    observer,
  );
}

/**
 * TILTING SHIELDS 窗口全部关闭后继续原 Fight 结算：
 * 从窗口保存的初始骰面出发完成自动重掷（已使用方的对手骰池标记 noCritConversion），
 * 再按原口径打开 Command Re-roll 窗口或直接进入 Strike/Block 结算。
 */
export function resumeFightAfterTiltingShields(
  state: GameState,
  window: PendingTiltingShieldsState,
  params: RuleParams,
  observer?: DamageObserver,
): void {
  const attacker = findOperative(state, window.attackerId);
  const defender = findOperative(state, window.defenderId);
  if (!attacker || !defender) throw new Error("resolveFight：攻击方或目标不存在");
  const attackerWeapon = attacker.weapons.find((w) => w.id === window.attackerWeaponId);
  const defenderWeapon = defender.weapons.find((w) => w.id === window.defenderWeaponId);
  if (!attackerWeapon || !defenderWeapon) throw new Error("resolveFight：找不到近战武器");
  const opts: FightResolutionOptions = {
    defenderCannotRetaliate: window.defenderCannotRetaliate,
    shockAssault: window.shockAssault,
    pauseForUnendingBloodshed: true,
    actionKind: window.actionKind,
    actorId: window.actorId,
    actorTeam: window.actorTeam,
    counteracting: window.counteracting,
    ...(window.interruptedOperativeId !== undefined
      ? { interruptedOperativeId: window.interruptedOperativeId }
      : {}),
    ...(window.interruptedTeam !== undefined ? { interruptedTeam: window.interruptedTeam } : {}),
  };
  const prepared = prepareFightRolls(
    state,
    window.attackerId,
    window.defenderId,
    attackerWeapon,
    defenderWeapon,
    params,
    opts,
  );
  const roller = stateDiceRoller(state);
  const attackerPrep = prepareAttackRoll(
    attacker,
    prepared.attackerRollWeapon,
    params,
    prepared.attackerHitWorsen,
    prepared.attackerAssists,
    state,
  );
  const attackerBundle = completeAttackRoll(
    attacker,
    prepared.attackerRollWeapon,
    attackerPrep,
    window.attackerInitial,
    roller,
    window.blockedAttackTeams.includes(attacker.team) ? { noCritConversion: true } : {},
  );
  let defenderBundle: AttackPoolBundle;
  if (window.defenderCannotRetaliate) {
    const hitStat = effectiveHitStat(
      defender,
      defenderWeapon,
      params,
      prepared.defenderHitWorsen,
      prepared.defenderAssists,
      state,
    );
    const defenderPool: RollWindowAttackPool = {
      dice: [],
      accurate: 0,
      hitStat,
      lethal: effectiveLethalThreshold(defenderWeapon, params),
      rolledValues: [],
    };
    defenderBundle = {
      pool: defenderPool,
      attack: attackResultFromPool(defender, prepared.defenderRollWeapon, defenderPool),
    };
  } else {
    const defenderPrep = prepareAttackRoll(
      defender,
      prepared.defenderRollWeapon,
      params,
      prepared.defenderHitWorsen,
      prepared.defenderAssists,
      state,
    );
    defenderBundle = completeAttackRoll(
      defender,
      prepared.defenderRollWeapon,
      defenderPrep,
      window.defenderInitial,
      roller,
      window.blockedAttackTeams.includes(defender.team) ? { noCritConversion: true } : {},
    );
  }
  const pools: FightRollPools = {
    attackerPool: attackerBundle.pool,
    defenderPool: defenderBundle.pool,
    attackerAttack: attackerBundle.attack,
    defenderAttack: defenderBundle.attack,
  };
  if (
    maybeOpenFightRollWindow(
      state,
      params,
      attacker,
      defender,
      window.attackerId,
      window.defenderId,
      attackerWeapon,
      defenderWeapon,
      opts,
      pools,
    )
  ) {
    return;
  }
  const results = finalizeFightAttackResults(
    state,
    attacker,
    defender,
    attackerWeapon,
    defenderWeapon,
    opts,
    pools,
  );
  resolveFightFromAttackDice(
    state,
    window.attackerId,
    window.defenderId,
    attackerWeapon,
    defenderWeapon,
    params,
    roller,
    results.attackerAttack,
    results.defenderAttack,
    opts,
    observer,
  );
}

function resumeFightAttack(
  state: GameState,
  window: PendingFightRollWindow,
  params: RuleParams,
  roller: DiceRoller,
  observer?: DamageObserver,
): void {
  const attacker = findOperative(state, window.attackerId);
  const defender = findOperative(state, window.defenderId);
  if (!attacker || !defender) throw new Error("resolveFight：攻击方或目标不存在");
  const attackerWeapon = attacker.weapons.find((w) => w.id === window.attackerWeaponId);
  const defenderWeapon = defender.weapons.find((w) => w.id === window.defenderWeaponId);
  if (!attackerWeapon || !defenderWeapon) throw new Error("resolveFight：找不到近战武器");
  const attackerFightWeapon =
    window.shockAssault && !hasRule(attackerWeapon, "shock")
      ? { ...attackerWeapon, rules: [...attackerWeapon.rules, { type: "shock" as const }] }
      : attackerWeapon;
  const attackerMarkWeapon = markAttackWeapon(attacker, attackerFightWeapon, defender);
  const defenderMarkWeapon = markAttackWeapon(defender, defenderWeapon, attacker);
  applyPuritySealsToAttackPool(state, attacker, window.attackerPool);
  if (!window.defenderCannotRetaliate) {
    applyPuritySealsToAttackPool(state, defender, window.defenderPool);
  }
  const attackerAttack = attackResultFromPool(attacker, attackerMarkWeapon, window.attackerPool);
  const defenderAttack = attackResultFromPool(defender, defenderMarkWeapon, window.defenderPool);
  resolveFightFromAttackDice(
    state,
    window.attackerId,
    window.defenderId,
    attackerWeapon,
    defenderWeapon,
    params,
    roller,
    attackerAttack,
    defenderAttack,
    {
      defenderCannotRetaliate: window.defenderCannotRetaliate,
      shockAssault: window.shockAssault,
      pauseForUnendingBloodshed: true,
      actionKind: window.actionKind,
      actorId: window.actorId,
      actorTeam: window.actorTeam,
      counteracting: window.counteracting,
      ...(window.interruptedOperativeId !== undefined
        ? { interruptedOperativeId: window.interruptedOperativeId }
        : {}),
      ...(window.interruptedTeam !== undefined ? { interruptedTeam: window.interruptedTeam } : {}),
    },
    observer,
  );
}
