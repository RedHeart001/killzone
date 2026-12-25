import { baseGap, pointInPolygon, visibilityRatio, type Obstacle } from "../geometry";
import { accessPointWalls } from "../engine/access";
import { countAssistingOperatives } from "../engine/assist";
import {
  eliminationCoverProfile,
  eliminationIsVisible,
  eliminationPathClear,
  eliminationPlacementValid,
} from "../engine/eliminationArena";
import {
  camoCloakDoublesStealthyCoverSave,
  camoCloakIgnoresSaturate,
} from "../engine/abilities";
import type { RuleParams } from "../engine/params";
import {
  tacticGrantsDueller,
  tacticGrantsRending,
  tacticGrantsSaturate,
  tacticGrantsSharpshooter,
  tacticHardyCritOnFive,
  tacticIgnoresAplChanges,
  tacticReducesFallBackAp,
  tacticStealthyCoverSave,
} from "../engine/chapterTactics";
import type { Action, ActionKind, EliminationArenaState, Point, TeamId, Weapon, Weights } from "../engine/types";
import {
  accurateRetainCount,
  effectiveLethalThreshold,
  hasRule,
  limitedUsesOf,
  ruleSum,
} from "../engine/weapons";
import type { EnemyView, Observation, OperativeView } from "./observation";

/**
 * 效用评分（M4，v4 §4.5）。
 *
 * 只接收 Observation，不接触 GameState、不调用 rng、不 apply 动作：
 * - 伤害/击杀：按骰面概率算期望值（命中、暴击、重掷、Piercing、Brutal、
 *   Devastating、Hot、Stun），再用期望防御骰近似减伤；
 * - objective：任务模式有 objectives 时按「靠近/进入 objective 区」的几何推进评分；
 *   开放对战没有 objectives，该项恒为 0（不臆造任务计分规则，§12/§16）；
 * - 暴露风险：落点/站位被敌方远程武器够到并命中的期望伤害（按当前伤口归一）；
 * - 位置：进入射程/control range 与获得掩体的收益；
 * - APL 利用效率：动作 AP / 生效 APL（小权重，避免浪费 AP，但不足以驱动无意义移动）；
 * - CP 保留价值：选择 initiative 时的 CP 收益 × 权重；spend_cp 候选当前不枚举。
 *
 * 权重可由 LLM 在 TP 开场覆盖（M5）；无 LLM 时使用 DEFAULT_WEIGHTS（N1）。
 */

export interface ScoreBreakdown {
  total: number;
  damage: number;
  kill: number;
  stun: number;
  objective: number;
  position: number;
  exposure: number;
  apl: number;
  cp: number;
  guard: number;
  counteraction: number;
  waste: number;
}

export const DEFAULT_WEIGHTS: Weights = {
  damage: 1.0,
  kill: 1.5,
  stun: 0.15,
  objective: 1.2,
  position: 0.5,
  exposure: 0.8,
  apl_efficiency: 0.1,
  cp_conserve: 0.25,
  guard: 0.1,
  counteraction: 0.2,
  waste: 0.05,
};

export function mergeWeights(override?: Weights): Weights {
  const out: Weights = { ...DEFAULT_WEIGHTS };
  if (!override) return out;
  for (const [key, value] of Object.entries(override)) {
    if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
  }
  return out;
}

function weightOf(weights: Weights, key: string): number {
  const value = weights[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function emptyScore(): ScoreBreakdown {
  return {
    total: 0,
    damage: 0,
    kill: 0,
    stun: 0,
    objective: 0,
    position: 0,
    exposure: 0,
    apl: 0,
    cp: 0,
    guard: 0,
    counteraction: 0,
    waste: 0,
  };
}

export function finalizeScore(score: ScoreBreakdown, weights: Weights): ScoreBreakdown {
  const total =
    score.damage * weightOf(weights, "damage") +
    score.kill * weightOf(weights, "kill") +
    score.stun * weightOf(weights, "stun") +
    score.objective * weightOf(weights, "objective") +
    score.position * weightOf(weights, "position") +
    score.exposure * weightOf(weights, "exposure") +
    score.apl * weightOf(weights, "apl_efficiency") +
    score.cp * weightOf(weights, "cp_conserve") +
    score.guard * weightOf(weights, "guard") +
    score.counteraction * weightOf(weights, "counteraction") +
    score.waste * weightOf(weights, "waste");
  return { ...score, total };
}

export interface CombatantView {
  id: string;
  team: TeamId;
  position: Point;
  baseRadius: number;
  save: number;
  woundsMax: number;
  woundsCurrent: number;
  weapons: Weapon[];
  statuses: string[];
  weaponUses?: Record<string, number>;
  cannotRetaliate?: boolean;
  /** Chapter Tactics（Stage 46，§51）：OperationView/EnemyView 都带（公开信息）；缺省视为未选。 */
  chapterTactics?: string[];
  /** 数据卡关键词（公开信息；Stage 49 §54：与引擎共用 assist 阻挡判定，Butcher 用）。 */
  keywords?: string[];
  /** 无视 Injured 属性变化（IMPLACABLE / AND THEY SHALL KNOW NO FEAR；Stage 62 §68）。 */
  ignoresInjured?: boolean;
  /** 是否已部署（AI 视角字段；Stage 49 §54：未部署不能 assist）。 */
  deployed?: boolean;
  /** 本次激活已执行动作（仅己方视图有；用于 SHARPSHOOTER 的「未做移动」条件）。 */
  actionsUsed?: ActionKind[];
}

/** 含 Chapter Tactic 的生效 Accurate 保留数（与 combat.ts effectiveAccurateRetain 同口径）。 */
function effectiveAccurateRetainView(op: CombatantView, weapon: Weapon): number {
  const base = accurateRetainCount(weapon);
  if (!tacticGrantsSharpshooter(op, weapon)) return base;
  return base === 0 ? 1 : Math.max(base, 2);
}

export interface AttackExpectation {
  normals: number;
  criticals: number;
  fails: number;
  hotSelfDamage: number;
  pAtLeastOneCrit: number;
}

export interface DefenceExpectation {
  normals: number;
  criticals: number;
}

export interface ShootExpectation {
  toTarget: number;
  toSelf: number;
  killChance: number;
  inCover: boolean;
  stunChance: number;
}

export interface FightExpectation {
  toTarget: number;
  toSelf: number;
  killChance: number;
}

function isInjuredView(v: CombatantView): boolean {
  if (v.ignoresInjured === true) return false;
  return v.woundsCurrent < v.woundsMax / 2;
}

function effectiveHitView(
  v: CombatantView,
  weapon: Weapon,
  params: RuleParams,
  extraWorsen: number,
  hitImprove = 0,
): number {
  return (
    weapon.hit + (isInjuredView(v) ? params.injured.hitPenalty : 0) + extraWorsen - hitImprove
  );
}

function dieProbabilities(hit: number, lethal: number | null): { normal: number; crit: number; fail: number } {
  let normal = 0;
  let crit = 0;
  let fail = 0;
  for (let face = 1; face <= 6; face++) {
    if (face === 1) fail++;
    else if (face === 6) crit++;
    else if (face < hit) fail++;
    else if (lethal !== null && face >= lethal) crit++;
    else normal++;
  }
  return { normal: normal / 6, crit: crit / 6, fail: fail / 6 };
}

function rerollEffect(
  p: { normal: number; crit: number; fail: number },
  fraction: number,
): { normal: number; crit: number; fail: number } {
  const f = Math.max(0, Math.min(1, fraction));
  return {
    normal: p.normal + f * p.fail * p.normal,
    crit: p.crit + f * p.fail * p.crit,
    fail: p.fail * (1 - f + f * p.fail),
  };
}

/** 攻击骰期望（含 Accurate/Relentless/Ceaseless/Balanced/Rending/Punishing/Severe/Hot/Stun）。 */
export function attackExpectation(
  attacker: CombatantView,
  weapon: Weapon,
  params: RuleParams,
  extraWorsen = 0,
  hitImprove = 0,
): AttackExpectation {
  const hit = effectiveHitView(attacker, weapon, params, extraWorsen, hitImprove);
  const lethal = effectiveLethalThreshold(weapon, params);
  // Chapter Tactic SHARPSHOOTER（[AOD] p.5）：bolt 远程且本次激活未移动 ⇒ Accurate 1 + Severe。
  const accurate = Math.min(weapon.atk, effectiveAccurateRetainView(attacker, weapon));
  const toRoll = Math.max(0, weapon.atk - accurate);
  const rending = hasRule(weapon, "rending") || tacticGrantsRending(attacker, weapon);
  const sharpshooter = tacticGrantsSharpshooter(attacker, weapon);
  const severe = hasRule(weapon, "severe") || sharpshooter;
  let probs = dieProbabilities(hit, lethal);

  if (hasRule(weapon, "relentless")) probs = rerollEffect(probs, 1);
  if (hasRule(weapon, "ceaseless")) {
    // 重掷出现次数最多的失败面；按该面的单骰概率作为重掷比例近似。
    let bestFaceProb = 0;
    for (let face = 1; face <= 6; face++) {
      let isFail = false;
      if (face === 1) isFail = true;
      else if (face === 6) isFail = false;
      else if (face < hit) isFail = true;
      else if (lethal !== null && face >= lethal) isFail = false;
      if (isFail) bestFaceProb = Math.max(bestFaceProb, 1 / 6);
    }
    probs = rerollEffect(probs, bestFaceProb);
  }
  if (hasRule(weapon, "balanced") && toRoll > 0) probs = rerollEffect(probs, 1 / toRoll);

  const rolledNormals = toRoll * probs.normal;
  let normals = accurate + rolledNormals;
  let criticals = toRoll * probs.crit;
  let fails = toRoll * probs.fail;
  const pAtLeastOneCrit = toRoll > 0 ? 1 - Math.pow(1 - probs.crit, toRoll) : 0;

  // Rending 只能转化「掷出的」normal，不能转化 Accurate 直接保留的骰子（与 combat.ts 一致）。
  if (rending && criticals > 0 && rolledNormals > 0) {
    const move = Math.min(1, rolledNormals) * pAtLeastOneCrit;
    normals -= move;
    criticals += move;
  }
  if (hasRule(weapon, "punishing") && criticals > 0 && fails > 0) {
    const move = Math.min(1, fails) * pAtLeastOneCrit;
    fails -= move;
    normals += move;
  }
  // Severe：没有掷出 critical 时（概率 pNoCrit）把 1 个 normal 转为 critical。
  // 期望值模型里 criticals 是小数，旧写法 `criticals === 0` 几乎永不成立；改为按「无 crit 概率」加权
  // （与 SHARPSHOOTER 赋予的 Severe、武器自带 Severe 同口径；Stage 46，§51）。
  if (severe && normals > 0) {
    const pNoCrit = toRoll > 0 ? Math.pow(1 - probs.crit, toRoll) : 1;
    const move = Math.min(1, normals) * pNoCrit;
    normals -= move;
    criticals += move;
  }

  let hotSelfDamage = 0;
  if (hasRule(weapon, "hot")) {
    for (let face = 1; face <= 6; face++) {
      if (face < hit) hotSelfDamage += (face * 2) / 6;
    }
  }

  return { normals, criticals, fails, hotSelfDamage, pAtLeastOneCrit };
}

export function defenceExpectation(
  target: CombatantView,
  weapon: Weapon,
  params: RuleParams,
  inCover: boolean,
  attackerCriticals: number,
  attacker?: CombatantView,
): DefenceExpectation {
  const piercing = ruleSum(weapon, "piercing");
  const piercingCrits = ruleSum(weapon, "piercing_crits");
  const reduction = Math.max(0, piercing + (attackerCriticals > 1e-9 ? piercingCrits : 0));
  const pool = Math.max(0, params.defenceDiceCount - reduction);
  // Chapter Tactic SIEGE SPECIALIST（[AOD] p.5）：远程武器视为带 Saturate。
  // CAMO CLOAK（[AOD] p.3，Stage 67）：射击带该能力的干员时忽略 Saturate。
  const saturate =
    (hasRule(weapon, "saturate") || (attacker !== undefined && tacticGrantsSaturate(attacker, weapon))) &&
    !camoCloakIgnoresSaturate(target);
  const brutal = hasRule(weapon, "brutal");
  const hardy = tacticHardyCritOnFive(target);
  const stealthy = tacticStealthyCoverSave(target);
  let coverNormals = 0;
  let coverCriticals = 0;
  let toRoll = pool;
  if (pool > 0 && inCover && !saturate) {
    if (stealthy) {
      // STEALTHY（[AOD] p.5）：保留 1 枚 cover save 为 critical success（与 combat.ts 同口径）。
      coverCriticals = 1;
      toRoll = pool - 1;
      // CAMO CLOAK + STEALTHY：同时可保留 1 枚 normal cover save（Brutal 下 normal 无用；池不足 2 枚不保留）。
      if (camoCloakDoublesStealthyCoverSave(target) && !brutal && pool >= 2) {
        coverNormals = 1;
        toRoll = pool - 2;
      }
    } else if (!brutal) {
      coverNormals = 1;
      toRoll = pool - 1;
    }
  }
  // HARDY（[AOD] p.5）：防御骰 5+ 即为 critical（1 仍失败）。
  const maxNormalFace = hardy ? 4 : 5;
  let pNormal = 0;
  for (let face = 2; face <= maxNormalFace; face++) {
    if (face >= target.save) pNormal += 1 / 6;
  }
  const pCrit = hardy ? 2 / 6 : 1 / 6;
  return {
    normals: coverNormals + toRoll * pNormal,
    criticals: coverCriticals + toRoll * pCrit,
  };
}

/** 用期望骰数近似防御分配（优先挡 critical，其次 normal；Brutal 下 normal 不能挡）。 */
export function expectedAllocatedDamage(
  attackNormals: number,
  attackCriticals: number,
  defenceNormals: number,
  defenceCriticals: number,
  dmgNormal: number,
  dmgCrit: number,
  brutal: boolean,
): number {
  let an = Math.max(0, attackNormals);
  let ac = Math.max(0, attackCriticals);
  let dn = Math.max(0, defenceNormals);
  let dc = Math.max(0, defenceCriticals);

  // 期望骰数下的贪心分配（与 combat.ts allocateDefence 的口径一致）：
  // critical 防御骰先挡 critical，再挡 normal；非 Brutal 时两枚 normal 可挡一枚 critical
  // （仅当这样比挡两枚 normal 更划算）。
  const blockedCrit = Math.min(ac, dc);
  ac -= blockedCrit;
  dc -= blockedCrit;
  const blockedNormalByCrit = Math.min(an, dc);
  an -= blockedNormalByCrit;
  dc -= blockedNormalByCrit;
  if (!brutal) {
    let availableNormals = dn;
    if (dmgCrit > dmgNormal * 2) {
      const blockedCritByNormals = Math.min(ac, availableNormals / 2);
      ac -= blockedCritByNormals;
      availableNormals -= blockedCritByNormals * 2;
    }
    const blockedNormal = Math.min(an, availableNormals);
    an -= blockedNormal;
  }
  return an * dmgNormal + ac * dmgCrit;
}

const wallsCache = new WeakMap<Observation, { heavy: Obstacle[]; light: Obstacle[] }>();

/**
 * 掩体墙（Stage 47，§52 与 engine.coverProfile 同口径）：
 * heavy = blocking/heavy 地形 + access point 墙；light = light 地形。
 * 可见性只用 heavy/access point（与引擎 blockingWalls 的既有近似一致）。
 */
function coverWallsOf(obs: Observation): { heavy: Obstacle[]; light: Obstacle[] } {
  const cached = wallsCache.get(obs);
  if (cached) return cached;
  const heavy: Obstacle[] = [];
  const light: Obstacle[] = [];
  for (const t of obs.terrain) {
    const bucket =
      t.kind === "blocking" || t.kind === "heavy" ? heavy : t.kind === "light" ? light : null;
    if (!bucket) continue;
    for (let i = 0; i < t.outline.length; i++) {
      bucket.push({ kind: "wall", a: t.outline[i]!, b: t.outline[(i + 1) % t.outline.length]! });
    }
  }
  for (const ap of obs.accessPoints) {
    for (const seg of accessPointWalls(ap)) heavy.push({ kind: "wall", a: seg.a, b: seg.b });
  }
  const out = { heavy, light };
  wallsCache.set(obs, out);
  return out;
}

function wallsOf(obs: Observation): Obstacle[] {
  return coverWallsOf(obs).heavy;
}

function visibleBetween(obs: Observation, from: Point, target: { position: Point; baseRadius: number }): boolean {
  const arena = obs.eliminationRules?.version === 1 ? obs.eliminationArena : undefined;
  if (arena) return eliminationIsVisible(arena, { position: from }, target);
  return visibilityRatio(from, target, wallsOf(obs)) > 0;
}

export function inCoverAt(
  obs: Observation,
  from: Point,
  target: { position: Point; baseRadius: number },
  fromRadius = 0,
): boolean {
  if (baseGap({ position: from, baseRadius: fromRadius }, target) <= obs.params.coverExemptIn) return false;
  const arena = obs.eliminationRules?.version === 1 ? obs.eliminationArena : undefined;
  if (arena) {
    return eliminationCoverProfile(arena, { position: from, baseRadius: fromRadius }, target, obs.params).inCover;
  }
  const { heavy, light } = coverWallsOf(obs);
  if (heavy.length > 0 && visibilityRatio(from, target, heavy) < 1) return true;
  return light.length > 0 && visibilityRatio(from, target, light) < 1;
}

export function inControlRangeAt(
  obs: Observation,
  a: { position: Point; baseRadius: number },
  b: { position: Point; baseRadius: number },
): boolean {
  if (baseGap(a, b) > obs.params.controlRangeIn) return false;
  const arena = obs.eliminationRules?.version === 1 ? obs.eliminationArena : undefined;
  if (arena) {
    return eliminationIsVisible(arena, a, b) || eliminationIsVisible(arena, b, a);
  }
  return (
    visibilityRatio(a.position, b, wallsOf(obs)) > 0 ||
    visibilityRatio(b.position, a, wallsOf(obs)) > 0
  );
}

function weaponReaches(
  obs: Observation,
  attackerPos: Point,
  target: { position: Point; baseRadius: number },
  weapon: Weapon,
  attackerRadius = 0,
): boolean {
  if (weapon.kind !== "ranged") return false;
  if (
    weapon.rangeIn !== null &&
    baseGap({ position: attackerPos, baseRadius: attackerRadius }, target) > weapon.rangeIn
  ) {
    return false;
  }
  return visibleBetween(obs, attackerPos, target);
}

export function expectedShootDamage(
  obs: Observation,
  attacker: CombatantView,
  target: CombatantView,
  weapon: Weapon,
  opts: { hitWorsen?: number; attackerPosition?: Point } = {},
): ShootExpectation {
  const attackerPosition = opts.attackerPosition ?? attacker.position;
  const inCover = inCoverAt(obs, attackerPosition, target, attacker.baseRadius);
  const attack = attackExpectation(attacker, weapon, obs.params, opts.hitWorsen ?? 0);
  const defence = defenceExpectation(target, weapon, obs.params, inCover, attack.criticals, attacker);
  const diceDamage = expectedAllocatedDamage(
    attack.normals,
    attack.criticals,
    defence.normals,
    defence.criticals,
    weapon.dmgNormal,
    weapon.dmgCrit,
    hasRule(weapon, "brutal"),
  );
  const devastating = ruleSum(weapon, "devastating") * attack.criticals;
  const toTarget = diceDamage + devastating;
  const killChance = target.woundsCurrent <= 0 ? 1 : Math.max(0, Math.min(1, toTarget / target.woundsCurrent));
  const stunChance = hasRule(weapon, "stun") ? attack.pAtLeastOneCrit : 0;
  return {
    toTarget,
    toSelf: attack.hotSelfDamage,
    killChance,
    inCover,
    stunChance,
  };
}

interface DicePool {
  normals: number;
  criticals: number;
}

/**
 * 用「连续期望骰数」模拟 engine/combat.ts resolveFight 的确定性策略
 * （先击杀 → 否则挡掉对方下一手的致命骰 → 否则用最高伤害骰 Strike；含 Devastating/Shock）。
 * 每次行动消耗 min(1, 剩余期望骰数) 并等比例结算伤害/格挡，避免把每颗骰同时算作
 * 「既打击又格挡」导致对称对拼期望伤害被全部抵消。这是评分用近似，不追求精确概率分布。
 */
interface ExpectedFightTactics {
  attackerDueller: boolean;
  defenderDueller: boolean;
  attackerResolute: boolean;
  defenderResolute: boolean;
}

function simulateExpectedFight(
  attackerWounds: number,
  defenderWounds: number,
  attackerDice: DicePool,
  defenderDice: DicePool,
  attackerWeapon: Weapon,
  defenderWeapon: Weapon,
  tactics: ExpectedFightTactics = {
    attackerDueller: false,
    defenderDueller: false,
    attackerResolute: false,
    defenderResolute: false,
  },
): { toTarget: number; toSelf: number; killChance: number } {
  let aN = Math.max(0, attackerDice.normals);
  let aC = Math.max(0, attackerDice.criticals);
  let dN = Math.max(0, defenderDice.normals);
  let dC = Math.max(0, defenderDice.criticals);
  let aHp = attackerWounds;
  let dHp = defenderWounds;

  const devToDefender = Math.min(dHp, ruleSum(attackerWeapon, "devastating") * aC);
  dHp -= devToDefender;
  const devToAttacker = Math.min(aHp, ruleSum(defenderWeapon, "devastating") * dC);
  aHp -= devToAttacker;
  let toTarget = devToDefender;
  let toSelf = devToAttacker;

  const shockUsed = { attacker: false, defender: false };
  let attackerTurn = true;
  for (let steps = 0; steps < 64; steps++) {
    if (aHp <= 0 || dHp <= 0) break;
    if (aN + aC + dN + dC <= 1e-9) break;
    const selfN = attackerTurn ? aN : dN;
    const selfC = attackerTurn ? aC : dC;
    if (selfN + selfC <= 1e-9) {
      attackerTurn = !attackerTurn;
      continue;
    }
    const oppN = attackerTurn ? dN : aN;
    const oppC = attackerTurn ? dC : aC;
    const selfHp = attackerTurn ? aHp : dHp;
    const oppHp = attackerTurn ? dHp : aHp;
    const selfWeapon = attackerTurn ? attackerWeapon : defenderWeapon;
    const oppWeapon = attackerTurn ? defenderWeapon : attackerWeapon;
    const oppBrutal = hasRule(oppWeapon, "brutal");
    // Chapter Tactics（与 combat.ts resolveFight 同口径）：DUELLER 用 normal 挡 critical；RESOLUTE 免疫 Shock。
    const selfDueller = attackerTurn ? tactics.attackerDueller : tactics.defenderDueller;
    const oppResolute = attackerTurn ? tactics.defenderResolute : tactics.attackerResolute;

    // 1. 直接击倒（与 resolveFight 一致：先看 normal 再看 critical）
    if (selfN > 1e-9 && selfWeapon.dmgNormal >= oppHp) {
      const take = Math.min(1, selfN);
      if (attackerTurn) aN -= take;
      else dN -= take;
      const dealt = Math.min(oppHp, take * selfWeapon.dmgNormal);
      if (attackerTurn) {
        dHp -= dealt;
        toTarget += dealt;
      } else {
        aHp -= dealt;
        toSelf += dealt;
      }
      attackerTurn = !attackerTurn;
      continue;
    }
    if (selfC > 1e-9 && selfWeapon.dmgCrit >= oppHp) {
      const take = Math.min(1, selfC);
      if (attackerTurn) aC -= take;
      else dC -= take;
      const dealt = Math.min(oppHp, take * selfWeapon.dmgCrit);
      if (attackerTurn) {
        dHp -= dealt;
        toTarget += dealt;
      } else {
        aHp -= dealt;
        toSelf += dealt;
      }
      if (hasRule(selfWeapon, "shock") && !shockUsed[attackerTurn ? "attacker" : "defender"] && !oppResolute) {
        shockUsed[attackerTurn ? "attacker" : "defender"] = true;
        if (oppN > 1e-9) {
          const discard = Math.min(1, oppN);
          if (attackerTurn) dN -= discard;
          else aN -= discard;
        } else if (oppC > 1e-9) {
          const discard = Math.min(1, oppC);
          if (attackerTurn) dC -= discard;
          else aC -= discard;
        }
      }
      attackerTurn = !attackerTurn;
      continue;
    }

    // 2. 挡掉对方下一手的致命骰（DUELLER：normal 可 1 挡 1 挡 critical，敌方 Brutal 时无效）
    const killerCrit = oppC > 1e-9 && oppWeapon.dmgCrit >= selfHp;
    const killerNormal = oppN > 1e-9 && oppWeapon.dmgNormal >= selfHp;
    let blockTarget: "normal" | "critical" | null = null;
    if (killerCrit && (selfC > 1e-9 || (selfDueller && selfN > 1e-9 && !oppBrutal))) blockTarget = "critical";
    else if (killerNormal && (selfC > 1e-9 || (selfN > 1e-9 && !oppBrutal))) blockTarget = "normal";
    if (blockTarget !== null) {
      const useCrit = !(selfN > 1e-9 && !oppBrutal && (blockTarget === "normal" || selfDueller));
      const selfAvail = useCrit ? selfC : selfN;
      const oppAvail = blockTarget === "critical" ? oppC : oppN;
      const take = Math.min(1, selfAvail, oppAvail);
      if (useCrit) {
        if (attackerTurn) aC -= take;
        else dC -= take;
      } else if (attackerTurn) {
        aN -= take;
      } else {
        dN -= take;
      }
      if (blockTarget === "critical") {
        if (attackerTurn) dC -= take;
        else aC -= take;
      } else if (attackerTurn) {
        dN -= take;
      } else {
        aN -= take;
      }
      attackerTurn = !attackerTurn;
      continue;
    }

    // 3. 默认用最高伤害骰 Strike
    const useCrit = selfC > 1e-9;
    const take = Math.min(1, useCrit ? selfC : selfN);
    if (useCrit) {
      if (attackerTurn) aC -= take;
      else dC -= take;
    } else if (attackerTurn) {
      aN -= take;
    } else {
      dN -= take;
    }
    const rawDamage = take * (useCrit ? selfWeapon.dmgCrit : selfWeapon.dmgNormal);
    const dealt = Math.min(oppHp, rawDamage);
    if (attackerTurn) {
      dHp -= dealt;
      toTarget += dealt;
    } else {
      aHp -= dealt;
      toSelf += dealt;
    }
    if (useCrit && hasRule(selfWeapon, "shock") && !shockUsed[attackerTurn ? "attacker" : "defender"] && !oppResolute) {
      shockUsed[attackerTurn ? "attacker" : "defender"] = true;
      if (oppN > 1e-9) {
        const discard = Math.min(1, oppN);
        if (attackerTurn) dN -= discard;
        else aN -= discard;
      } else if (oppC > 1e-9) {
        const discard = Math.min(1, oppC);
        if (attackerTurn) dC -= discard;
        else aC -= discard;
      }
    }
    attackerTurn = !attackerTurn;
  }

  const killChance =
    defenderWounds <= 0 ? 1 : Math.max(0, Math.min(1, toTarget / defenderWounds));
  return { toTarget, toSelf, killChance };
}

export function expectedFightDamage(
  obs: Observation,
  attacker: CombatantView,
  defender: CombatantView,
  attackerWeapon: Weapon,
  defenderWeapon: Weapon,
): FightExpectation {
  // Fight assist（Stage 49 §54；与 combat.ts resolveFight 同口径）：
  // 双方各自统计；助手在对方 control range 内且不在其他敌方控制范围内；对手有阻挡规则则为 0。
  const all: CombatantView[] = [...obs.myOperatives, ...obs.enemyOperatives];
  const inControl = (a: CombatantView, b: CombatantView) => inControlRangeAt(obs, a, b);
  const attackerAssists = countAssistingOperatives(all, attacker, defender, inControl);
  const defenderAssists = countAssistingOperatives(all, defender, attacker, inControl);
  const aAtk = attackExpectation(attacker, attackerWeapon, obs.params, 0, attackerAssists);
  const dAtk = defender.cannotRetaliate
    ? { normals: 0, criticals: 0, fails: 0, hotSelfDamage: 0, pAtLeastOneCrit: 0 }
    : attackExpectation(defender, defenderWeapon, obs.params, 0, defenderAssists);
  return simulateExpectedFight(
    Math.max(0, attacker.woundsCurrent),
    Math.max(0, defender.woundsCurrent),
    { normals: aAtk.normals, criticals: aAtk.criticals },
    { normals: dAtk.normals, criticals: dAtk.criticals },
    attackerWeapon,
    defenderWeapon,
    {
      attackerDueller: tacticGrantsDueller(attacker),
      defenderDueller: tacticGrantsDueller(defender),
      attackerResolute: tacticIgnoresAplChanges(attacker),
      defenderResolute: tacticIgnoresAplChanges(defender),
    },
  );
}

/**
 * 敌方对某站位/干员的期望伤害暴露（按目标当前伤口归一，0..约 1）。
 * 用 `enemyOrderBelief` 的 P(engage) 缩放：Conceal order 不能 Shoot（[LR] p.1），
 * 只能按概率计威胁（信念由 `updateOrderBelief` 用公开历史更新，§27）。
 */
export function threatAt(obs: Observation, target: CombatantView, position: Point): number {
  const at: CombatantView = { ...target, position };
  let threat = 0;
  for (const enemy of obs.enemyOperatives) {
    if (!enemy.deployed || enemy.woundsCurrent <= 0) continue;
    let best = 0;
    for (const weapon of enemy.weapons) {
      if (!weaponReaches(obs, enemy.position, { position, baseRadius: target.baseRadius }, weapon, enemy.baseRadius)) {
        continue;
      }
      const exp = expectedShootDamage(obs, enemy, at, weapon);
      best = Math.max(best, exp.toTarget);
    }
    const engageChance = obs.enemyOrderBelief[enemy.id]?.engage ?? 0.5;
    threat += (best * engageChance) / Math.max(1, target.woundsCurrent);
  }
  return threat;
}

export function readinessAt(obs: Observation, actor: CombatantView, position: Point): number {
  const at = { position, baseRadius: actor.baseRadius };
  let ranged = 0;
  let melee = 0;
  for (const enemy of obs.enemyOperatives) {
    if (!enemy.deployed || enemy.woundsCurrent <= 0) continue;
    if (enemy.weapons.some((w) => weaponReaches(obs, position, enemy, w, actor.baseRadius))) ranged = 1;
    if (inControlRangeAt(obs, at, enemy)) melee = 0.5;
  }
  return ranged + melee;
}

export function coverAt(obs: Observation, actor: CombatantView, position: Point): number {
  const base = { position, baseRadius: actor.baseRadius };
  let covered = 0;
  for (const enemy of obs.enemyOperatives) {
    if (!enemy.deployed || enemy.woundsCurrent <= 0) continue;
    if (inCoverAt(obs, enemy.position, base, enemy.baseRadius)) covered = 1;
  }
  return covered;
}

export function objectiveScoreAt(obs: Observation, position: Point): number {
  if (obs.objectives.length === 0) return 0;
  const diag = Math.hypot(obs.params.board.widthIn, obs.params.board.depthIn) || 1;
  let total = 0;
  for (const obj of obs.objectives) {
    if (obj.zone.length >= 3 && pointInPolygon(position, obj.zone)) {
      total += 1;
      continue;
    }
    const cx = obj.zone.reduce((s, p) => s + p.x, 0) / Math.max(1, obj.zone.length);
    const cy = obj.zone.reduce((s, p) => s + p.y, 0) / Math.max(1, obj.zone.length);
    const d = Math.hypot(position.x - cx, position.y - cy);
    total += Math.max(0, 1 - d / diag);
  }
  return total;
}

function findMy(obs: Observation, id: string): OperativeView | undefined {
  return obs.myOperatives.find((o) => o.id === id);
}

function findEnemy(obs: Observation, id: string): EnemyView | undefined {
  return obs.enemyOperatives.find((o) => o.id === id);
}

function inAnyEnemyControlRange(obs: Observation, actor: CombatantView): boolean {
  return obs.enemyOperatives.some(
    (enemy) => enemy.deployed && enemy.woundsCurrent > 0 && inControlRangeAt(obs, actor, enemy),
  );
}

function effectiveAplOf(op: OperativeView): number {
  // Chapter Tactic RESOLUTE（[AOD] p.4）：忽略 APL 属性的改动（与引擎 effectiveApl 同口径）。
  if (op.chapterTactics.includes("resolute")) return Math.max(0, op.aplBase);
  const bonus = op.aplBonusThisActivation ?? 0;
  const penalty = op.aplPenalties.reduce((sum, p) => sum + p.amount, 0);
  return Math.max(0, op.aplBase + bonus - (op.statuses.includes("stunned") ? 1 : 0) - penalty);
}

function weaponById(op: { weapons: Weapon[] }, id: string | undefined, kind: Weapon["kind"]): Weapon | undefined {
  if (id !== undefined) {
    const w = op.weapons.find((x) => x.id === id && x.kind === kind);
    if (w) return w;
  }
  return op.weapons.find((x) => x.kind === kind);
}

function usableRangedWeapon(op: CombatantView, weapon: Weapon): boolean {
  if (weapon.kind !== "ranged") return false;
  const limit = limitedUsesOf(weapon);
  if (limit <= 0) return true;
  return (op.weaponUses?.[weapon.id] ?? 0) < limit;
}

function usableMeleeWeapon(op: CombatantView, weapon: Weapon): boolean {
  if (weapon.kind !== "melee") return false;
  const limit = limitedUsesOf(weapon);
  if (limit <= 0) return true;
  return (op.weaponUses?.[weapon.id] ?? 0) < limit;
}

export function bestImmediateDamage(obs: Observation, op: OperativeView): number {
  const enemies = obs.enemyOperatives.filter((e) => e.deployed && e.woundsCurrent > 0);
  let best = 0;
  for (const enemy of enemies) {
    for (const weapon of op.weapons) {
      if (weapon.kind !== "ranged" || !usableRangedWeapon(op, weapon)) continue;
      if (!weaponReaches(obs, op.position, enemy, weapon, op.baseRadius)) continue;
      const exp = expectedShootDamage(obs, op, enemy, weapon);
      best = Math.max(best, exp.toTarget - exp.toSelf * 0.5);
    }
    if (inControlRangeAt(obs, op, enemy)) {
      for (const aw of op.weapons) {
        if (!usableMeleeWeapon(op, aw)) continue;
        for (const dw of enemy.weapons) {
          if (dw.kind !== "melee") continue;
          const exp = expectedFightDamage(obs, op, enemy, aw, dw);
          best = Math.max(best, exp.toTarget - exp.toSelf * 0.5);
        }
      }
    }
  }
  return best;
}

function apCostOf(action: Action, op: OperativeView | undefined): number {
  // effectiveCost 需要 GameState，Observation 层不能调用；只用静态 AP。
  // Chapter Tactic MOBILE（[AOD] p.5）：Fall Back 少花 1AP（与引擎 fallBack.effectiveCost 同口径）。
  if (op && action.kind === "fall_back" && tacticReducesFallBackAp(op)) {
    return Math.max(0, action.cost.ap - 1);
  }
  return action.cost.ap;
}

function currentThreat(obs: Observation, op: OperativeView): number {
  return threatAt(obs, op, op.position);
}

function pointOfSpec(action: Action): Point | undefined {
  if (action.spec && "to" in action.spec) return action.spec.to;
  return undefined;
}

function addAplEfficiency(score: ScoreBreakdown, action: Action, op: OperativeView | undefined): void {
  if (!op) return;
  const apl = effectiveAplOf(op);
  if (apl <= 0) return;
  const ap = apCostOf(action, op);
  if (ap > 0) score.apl += Math.min(1, ap / apl);
}

interface ArenaNavField {
  step: number;
  nx: number;
  ny: number;
  /** 每个合法网格点到最近可攻击点（能看见且在射程/交战范围内）的合法路径长度，单位英寸。 */
  dist: Float64Array;
}

const arenaNavCache = new WeakMap<Observation, Map<string, ArenaNavField | null>>();

/**
 * 仅全灭实心场使用：在合法站位网格上从「可攻击点」反向做 Dijkstra（边权为实际步长）。
 * 效用评分据此奖励缩短合法绕障路径的移动，避免障碍后的即时评分都退化为 0 而原地 Guard。
 * 网格连接逐边调用 eliminationPathClear，目标点逐点调用 readinessAt；不读状态、不用随机数。
 */
function arenaNavFieldOf(obs: Observation, arena: EliminationArenaState, actor: OperativeView): ArenaNavField | null {
  let perObs = arenaNavCache.get(obs);
  if (!perObs) {
    perObs = new Map();
    arenaNavCache.set(obs, perObs);
  }
  const cached = perObs.get(actor.id);
  if (cached !== undefined) return cached;
  let field: ArenaNavField | null = null;
  const step = 0.5;
  const nx = Math.floor(arena.widthIn / step) + 1;
  const ny = Math.floor(arena.depthIn / step) + 1;
  const total = nx * ny;
  const valid = new Uint8Array(total);
  const dist = new Float64Array(total).fill(Infinity);
  const points: Point[] = new Array(total);
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const idx = iy * nx + ix;
      const p = { x: ix * step, y: iy * step };
      points[idx] = p;
      valid[idx] = eliminationPlacementValid(arena, p, actor.baseRadius) ? 1 : 0;
    }
  }
  // 小根堆（网格规模很小，避免依赖库；比较值严格，平局保持确定性）。
  const heapNodes: number[] = [];
  const push = (node: number, d: number): void => {
    let i = heapNodes.length;
    heapNodes.push(node);
    dist[node] = d;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (dist[heapNodes[parent]!]! <= d) break;
      heapNodes[i] = heapNodes[parent]!;
      i = parent;
    }
    heapNodes[i] = node;
  };
  const pop = (): number | undefined => {
    if (heapNodes.length === 0) return undefined;
    const top = heapNodes[0]!;
    const last = heapNodes.pop()!;
    if (heapNodes.length > 0) {
      let i = 0;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        if (l >= heapNodes.length) break;
        let c = l;
        if (r < heapNodes.length && dist[heapNodes[r]!]! < dist[heapNodes[l]!]!) c = r;
        if (dist[heapNodes[c]!]! >= dist[last]) break;
        heapNodes[i] = heapNodes[c]!;
        i = c;
      }
      heapNodes[i] = last;
    }
    return top;
  };
  for (let idx = 0; idx < total; idx++) {
    if (!valid[idx]) continue;
    if (readinessAt(obs, actor, points[idx]!) <= 0) continue;
    dist[idx] = 0;
    push(idx, 0);
  }
  if (heapNodes.length > 0) {
    const offsets: Array<[number, number, number]> = [
      [1, 0, step], [-1, 0, step], [0, 1, step], [0, -1, step],
      [1, 1, step * Math.SQRT2], [1, -1, step * Math.SQRT2], [-1, 1, step * Math.SQRT2], [-1, -1, step * Math.SQRT2],
    ];
    while (heapNodes.length > 0) {
      const idx = pop()!;
      const d = dist[idx]!;
      const ix = idx % nx;
      const iy = (idx - ix) / nx;
      for (const [dx, dy, length] of offsets) {
        const jx = ix + dx;
        const jy = iy + dy;
        if (jx < 0 || jx >= nx || jy < 0 || jy >= ny) continue;
        const j = jy * nx + jx;
        if (!valid[j]) continue;
        const nd = d + length;
        if (nd >= dist[j]!) continue;
        if (!eliminationPathClear(arena, points[idx]!, points[j]!, actor.baseRadius)) continue;
        push(j, nd);
      }
    }
    field = { step, nx, ny, dist };
  }
  perObs.set(actor.id, field);
  return field;
}

/** 到最近可攻击网格点的路径估计（含候选点到该网格点的欧氏接入距离）；不可达为 Infinity。 */
function arenaNavDistance(field: ArenaNavField, p: Point): number {
  const ix = Math.round(p.x / field.step);
  const iy = Math.round(p.y / field.step);
  let best = Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = ix + dx;
      const y = iy + dy;
      if (x < 0 || x >= field.nx || y < 0 || y >= field.ny) continue;
      const d = field.dist[y * field.nx + x]!;
      if (!Number.isFinite(d)) continue;
      best = Math.min(best, d + Math.hypot(p.x - x * field.step, p.y - y * field.step));
    }
  }
  return best;
}

/** arena-only 导航潜力：只奖励「当前与目的地都还不能攻击，且合法路径确实缩短」的移动。 */
function arenaNavigationAdvance(obs: Observation, actor: OperativeView, to: Point, beforeReady: number, afterReady: number): number {
  const arena = obs.eliminationRules?.version === 1 ? obs.eliminationArena : undefined;
  if (!arena || beforeReady > 0 || afterReady > 0) return 0;
  const field = arenaNavFieldOf(obs, arena, actor);
  if (!field) return 0;
  const before = arenaNavDistance(field, actor.position);
  const after = arenaNavDistance(field, to);
  if (!Number.isFinite(before) || !Number.isFinite(after)) return 0;
  const advance = before - after;
  // 每次合法移动最多奖励 1.5 个 position 单位（DEFAULT_WEIGHTS.position=0.5 → 0.75），
  // 足够越过 Guard 的 0.10 与失去掩体的惩罚，但不会盖过真实攻击/击杀收益。
  return advance > 0.05 ? Math.min(1.5, advance * 0.75) : 0;
}

function scoreMovelike(
  obs: Observation,
  action: Action,
  actor: OperativeView,
  score: ScoreBreakdown,
): void {
  const teleport = action.spec && "teleport" in action.spec && action.spec.teleport === true;
  if (teleport) {
    // Observation 不重放传送计划；给一个小的机动性收益，避免永远不传送。
    score.position += 0.2;
    addAplEfficiency(score, action, actor);
    return;
  }
  const to = pointOfSpec(action);
  if (!to) return;
  const beforeObj = objectiveScoreAt(obs, actor.position);
  const afterObj = objectiveScoreAt(obs, to);
  const beforePos = readinessAt(obs, actor, actor.position) * 0.6 + coverAt(obs, actor, actor.position) * 0.4;
  const afterPos = readinessAt(obs, actor, to) * 0.6 + coverAt(obs, actor, to) * 0.4;
  const beforeThreat = threatAt(obs, actor, actor.position);
  const afterThreat = threatAt(obs, actor, to);
  score.objective += afterObj - beforeObj;
  score.position += afterPos - beforePos;
  score.exposure += -(afterThreat - beforeThreat);
  if (score.objective <= 1e-9 && score.position <= 1e-9) score.waste -= 1;
  // arena 有实心障碍：只有当上述即时评分没有正收益时，才用合法路径潜力打破局部僵局。
  if (score.objective <= 1e-9 && score.position <= 1e-9 && obs.eliminationRules?.version === 1) {
    const readinessBefore = readinessAt(obs, actor, actor.position);
    const readinessAfter = readinessAt(obs, actor, to);
    const advance = arenaNavigationAdvance(obs, actor, to, readinessBefore, readinessAfter);
    if (advance > 0) {
      score.position += advance;
      score.waste += 1; // 撤销“无位置收益”的 waste 惩罚；路径前进本身就是有效益的移动。
    }
  }
  addAplEfficiency(score, action, actor);
}

export function scoreAction(obs: Observation, action: Action, weightsOverride?: Weights): ScoreBreakdown {
  const weights = mergeWeights(weightsOverride);
  const score = emptyScore();
  const actor = findMy(obs, action.actorId);

  switch (action.kind) {
    case "shoot": {
      if (!actor || !action.spec || action.spec.kind !== "shoot") break;
      const target = findEnemy(obs, action.spec.targetId);
      if (!target) break;
      const weapon = weaponById(actor, action.spec.weaponId, "ranged");
      if (!weapon) break;
      const exp = expectedShootDamage(obs, actor, target, weapon);
      // Hot 自伤计入净伤害期望；Stun 通过压低目标 APL 贡献少量价值。
      score.damage += exp.toTarget - exp.toSelf * 0.5;
      score.kill += exp.killChance;
      score.stun += exp.stunChance;
      score.exposure -= currentThreat(obs, actor) * 0.15;
      addAplEfficiency(score, action, actor);
      break;
    }
    case "on_guard_interrupt": {
      if (!action.spec || action.spec.kind !== "on_guard_interrupt") break;
      if (!actor) break;
      const target = findEnemy(obs, action.spec.targetId);
      if (!target) break;
      if (action.spec.variant === "shoot") {
        const weapon = weaponById(actor, action.spec.weaponId, "ranged");
        if (!weapon) break;
        const pointBlank = inAnyEnemyControlRange(obs, actor);
        const exp = expectedShootDamage(obs, actor, target, weapon, { hitWorsen: pointBlank ? 1 : 0 });
        score.damage += exp.toTarget - exp.toSelf * 0.5;
        score.kill += exp.killChance;
        score.stun += exp.stunChance;
      } else {
        const aw = weaponById(actor, action.spec.weaponId, "melee");
        const dw = weaponById(target, action.spec.defenderWeaponId, "melee");
        if (!aw || !dw) break;
        const exp = expectedFightDamage(obs, actor, target, aw, dw);
        score.damage += exp.toTarget - exp.toSelf * 0.5;
        score.kill += exp.killChance;
      }
      break;
    }
    case "fight":
    case "hatchway_fight": {
      if (!actor || !action.spec || (action.spec.kind !== "fight" && action.spec.kind !== "hatchway_fight")) break;
      const target = findEnemy(obs, action.spec.targetId);
      if (!target) break;
      const aw = weaponById(actor, action.spec.weaponId, "melee");
      const dw = weaponById(target, action.spec.defenderWeaponId, "melee");
      if (!aw || !dw) break;
      const exp = expectedFightDamage(obs, actor, target, aw, dw);
      score.damage += exp.toTarget - exp.toSelf * 0.5;
      score.kill += exp.killChance;
      score.exposure -= currentThreat(obs, actor) * 0.1;
      addAplEfficiency(score, action, actor);
      break;
    }
    case "reposition":
    case "dash":
    case "fall_back":
    case "charge":
    case "onslaught_charge":
    case "finish_move": {
      if (!actor) break;
      scoreMovelike(obs, action, actor, score);
      break;
    }
    case "guard": {
      if (!actor) break;
      const readyEnemies = obs.enemyOperatives.filter(
        (e) => e.deployed && e.woundsCurrent > 0 && e.activationState === "ready",
      ).length;
      const totalEnemies = Math.max(
        1,
        obs.enemyOperatives.filter((e) => e.deployed && e.woundsCurrent > 0).length,
      );
      score.guard += readyEnemies / totalEnemies;
      addAplEfficiency(score, action, actor);
      break;
    }
    case "counteract": {
      if (!actor) break;
      score.counteraction += 0.5 + bestImmediateDamage(obs, actor);
      break;
    }
    case "skip_counteract":
    case "skip_devastating_onslaught":
    case "skip_wrath_of_vengeance":
    case "use_tilting_shields":
    case "decline_tilting_shields":
    case "pass_command_reroll":
    case "command_re_roll":
    case "skip_guard":
    case "pass_gambit":
    case "roll_initiative":
    case "start_deployment":
      break;
    case "activate": {
      // setOrder：根据当前站位能否够到敌人选择 Engage / Conceal。
      if (!actor || !action.spec || action.spec.kind !== "activate") break;
      const ready = readinessAt(obs, actor, actor.position);
      const hasSilent = actor.weapons.some((w) => w.kind === "ranged" && hasRule(w, "silent"));
      if (action.spec.order === "engage") {
        score.position += 0.4 + 0.8 * ready;
      } else {
        score.position += 0.6 + 0.2 * (1 - Math.min(1, ready)) + (hasSilent ? 0.1 : 0);
      }
      break;
    }
    case "choose_initiative": {
      if (!action.spec || action.spec.kind !== "choose_initiative") break;
      const gained =
        obs.tp === 1
          ? obs.params.firstStrategyPhaseCp
          : action.spec.chosenTeam === obs.perspective
            ? obs.params.laterStrategyPhaseCp.withInitiative
            : obs.params.laterStrategyPhaseCp.withoutInitiative;
      score.cp += Math.max(0, gained);
      break;
    }
    case "operate_hatch": {
      score.position += 0.2;
      break;
    }
    case "breach": {
      score.position += 0.3;
      break;
    }
    case "initiate_transmission": {
      if (!actor || !action.spec || action.spec.kind !== "initiate_transmission") break;
      const objectiveId = action.spec.objectiveId;
      const objective = obs.objectives.find((o) => o.id === objectiveId);
      if (!objective || objective.transmitting) break;
      score.objective += 1;
      addAplEfficiency(score, action, actor);
      break;
    }
    case "spend_cp":
    case "strategic_gambit":
    case "firefight_ploy":
    case "infernal_pact": {
      score.cp -= action.cost.cp ?? 0;
      break;
    }
    default:
      break;
  }

  return finalizeScore(score, weights);
}

const KIND_PRIORITY: Record<ActionKind, number> = {
  approved_ops: 85,
  shoot: 100,
  fight: 98,
  hatchway_fight: 98,
  on_guard_interrupt: 96,
  counteract: 90,
  charge: 80,
  onslaught_charge: 80,
  finish_move: 75,
  reposition: 70,
  dash: 68,
  fall_back: 60,
  guard: 55,
  operate_hatch: 50,
  breach: 50,
  initiate_transmission: 72,
  activate: 45,
  choose_initiative: 44,
  end_activation: 20,
  pass_gambit: 10,
  skip_guard: 5,
  skip_unending_bloodshed: 5,
  skip_wrath_of_vengeance: 5,
  use_tilting_shields: 1,
  decline_tilting_shields: 5,
  pass_command_reroll: 5,
  skip_counteract: 5,
  skip_devastating_onslaught: 5,
  roll_initiative: 5,
  start_deployment: 5,
  choose_drop_zone: 5,
  deploy: 5,
  spend_cp: 1,
  command_re_roll: 1,
  strategic_gambit: 1,
  heroic_leader_combat_doctrine: 1,
  firefight_ploy: 1,
  infernal_pact: 1,
  unique: 1,
  optics: 6,
  unleash_daemon: 6,
};

export interface RankedAction {
  action: Action;
  score: ScoreBreakdown;
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 确定性排序：总分降序 → 同类动作优先级降序 → action id 升序。 */
export function rankActions(obs: Observation, actions: Action[], weights?: Weights): RankedAction[] {
  const ranked = actions.map((action) => ({
    action,
    score: scoreAction(obs, action, weights),
  }));
  ranked.sort(
    (a, b) =>
      b.score.total - a.score.total ||
      (KIND_PRIORITY[b.action.kind] ?? 0) - (KIND_PRIORITY[a.action.kind] ?? 0) ||
      compareIds(a.action.id, b.action.id),
  );
  return ranked;
}

/** 供测试/调试：某动作的效用明细。 */
export function explainAction(obs: Observation, action: Action, weights?: Weights): ScoreBreakdown {
  return scoreAction(obs, action, weights);
}
