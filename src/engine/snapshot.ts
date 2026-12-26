import { checkActionSpec, specMatchesStepMeta } from "./actionSpec";
import { auditState } from "./audit";
import { validateApprovedOpsSnapshot } from "./approvedOpsSnapshot";
import { canonicalize, hashJson, stateHash } from "./canonical";
import { validateEliminationArena } from "./eliminationArena";
import { campaignContextError } from "../data/expeditionRules";
import { EXPEDITION_NODES } from "../data/expedition";
import { CHAPTER_TACTIC_IDS, isChapterTacticId } from "./chapterTactics";
import { KT3_PARAMS, type RuleParams } from "./params";
import {
  ACTION_KINDS,
  CP_REASONS,
  VP_REASONS,
  type ActionKind,
  type ActionSpec,
  type GameState,
  type ReplayLog,
  type ReplayStep,
  type Weights,
} from "./types";

/**
 * 对局快照 / 中断恢复（M3 验收：「中断重开能恢复」）。
 *
 * 快照是纯工程载体，不是官方规则内容：
 * - 内容 = `GameState` + 回放日志 `ReplayLog`（v4 §3.2 / §4.7）+ 指纹；
 * - 不含时间戳等非确定字段，同一状态 + 同一回放导出必得同一字符串；
 * - `GameState` 内的 `Set`（`actionsUsed` / `repeatExceptions` / `statuses`）按
 *   `{"#set": [...]}` 编码（与 `canonicalize` 同一记号），导入时解码回 `Set`；
 * - 外层有 `format` / `version` / `edition`：跨版本（N6）与未知版本明确拒绝；
 * - `stateHash` / `replayHash` 保护载荷不被篡改/损坏；导入还要通过结构校验、
 *   回放与状态一致性（edition、seed、累计 rngDraws）以及 `auditState`（CP/VP 台账、终局结果）。
 */

export const SNAPSHOT_FORMAT = "killzone-local/session";
export const SNAPSHOT_VERSION = 1;

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SnapshotError";
  }
}

export interface RestoredSession {
  state: GameState;
  replay: ReplayLog;
  stateHash: string;
}

const MODES = ["open_play", "mission", "approved_ops"] as const;
const PHASES = ["setup", "deploy", "turning_point", "game_end"] as const;
const SUB_PHASES = ["strategy", "firefight"] as const;
const STRATEGY_STEPS = ["roll", "decide", "gambits", "primary", "sequence"] as const;
const ORDERS = ["engage", "conceal"] as const;
const ACTIVATION_STATES = ["ready", "expended"] as const;
const WEAPON_KINDS = ["ranged", "melee"] as const;
const WEAPON_RULE_TYPES = [
  "accurate",
  "balanced",
  "blast",
  "brutal",
  "ceaseless",
  "devastating",
  "heavy",
  "hot",
  "lethal",
  "limited",
  "piercing",
  "piercing_crits",
  "punishing",
  "relentless",
  "rending",
  "saturate",
  "seek",
  "seek_light",
  "severe",
  "shock",
  "silent",
  "stun",
  "torrent",
  "psychic",
  // Siphon Life（[LG] 数据卡，Stage 68 §75）：Life Siphon / Fell Dagger 的回复武器规则。
  "siphon_life",
] as const;
const MOVE_ACTION_KINDS = ["reposition", "dash", "fall_back", "charge"] as const;
const OBJECTIVE_KINDS = ["primary", "secondary"] as const;
const TERRAIN_KINDS = [
  "blocking",
  "heavy",
  "light",
  "accessible",
  "ceiling",
  "vantage",
  "exposed",
  "insignificant",
] as const;
const KILLZONE_EDGES = ["top", "bottom", "left", "right"] as const;
const ACCESS_POINT_KINDS = ["hatchway", "breach"] as const;
const ACCESS_POINT_STATUSES = ["closed", "open"] as const;
const PENDING_MOVE_KINDS = ["dash", "reposition"] as const;
const BATTLE_OUTCOMES = ["win", "draw"] as const;
const BATTLE_BASES = ["vp_comparison", "elimination"] as const;
const MISSION_VP_CONDITIONS = [
  "controls_any_transmitting",
  "controls_more_transmitting_than_enemy",
] as const;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SHA256_HEX = /^[0-9a-f]{64}$/;

// ---------------------------------------------------------------------------
// 基础校验助手
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Set) &&
    !(value instanceof Map)
  );
}

function recordAt(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) throw new SnapshotError(`快照字段 ${path} 应为对象`);
  return value;
}

function arrayAt(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new SnapshotError(`快照字段 ${path} 应为数组`);
  return value;
}

function stringAt(value: unknown, path: string): string {
  if (typeof value !== "string") throw new SnapshotError(`快照字段 ${path} 应为字符串`);
  return value;
}

function nonEmptyStringAt(value: unknown, path: string): string {
  const text = stringAt(value, path);
  if (text.trim() === "") throw new SnapshotError(`快照字段 ${path} 不能为空字符串`);
  return text;
}

function booleanAt(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") throw new SnapshotError(`快照字段 ${path} 应为布尔值`);
  return value;
}

function numberAt(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new SnapshotError(`快照字段 ${path} 应为有限数值`);
  }
  return value;
}

function integerAt(value: unknown, path: string, min?: number, max?: number): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new SnapshotError(`快照字段 ${path} 应为整数（收到 ${String(value)}）`);
  }
  if (min !== undefined && value < min) {
    throw new SnapshotError(`快照字段 ${path}=${value} 不能小于 ${min}`);
  }
  if (max !== undefined && value > max) {
    throw new SnapshotError(`快照字段 ${path}=${value} 不能大于 ${max}`);
  }
  return value;
}

function oneOfAt<T extends string>(value: unknown, allowed: readonly T[], path: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new SnapshotError(`快照字段 ${path} 取值非法：${String(value)}`);
  }
  return value as T;
}

function optionalOneOfAt<T extends string>(value: unknown, allowed: readonly T[], path: string): T | null {
  if (value === null) return null;
  return oneOfAt(value, allowed, path);
}

function stringArrayAt(value: unknown, path: string): string[] {
  const array = arrayAt(value, path);
  array.forEach((item, index) => stringAt(item, `${path}[${index}]`));
  return array as string[];
}

function stringSetAt(value: unknown, path: string): Set<string> {
  if (!(value instanceof Set)) {
    throw new SnapshotError(`快照字段 ${path} 应为 Set（须经 #set 编码/解码）`);
  }
  for (const item of value) {
    if (typeof item !== "string") throw new SnapshotError(`快照字段 ${path} 的集合元素应为字符串`);
  }
  return value as Set<string>;
}

function actionKindSetAt(value: unknown, path: string): Set<ActionKind> {
  if (!(value instanceof Set)) {
    throw new SnapshotError(`快照字段 ${path} 应为 Set（须经 #set 编码/解码）`);
  }
  for (const item of value) {
    if (typeof item !== "string" || !(ACTION_KINDS as readonly string[]).includes(item)) {
      throw new SnapshotError(`快照字段 ${path} 含未知动作类型 ${String(item)}`);
    }
  }
  return value as Set<ActionKind>;
}

function nullableTeamAt(value: unknown, teams: readonly string[], path: string): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || !teams.includes(value)) {
    throw new SnapshotError(`快照字段 ${path} 应为 null 或本局阵营（收到 ${String(value)}）`);
  }
  return value;
}

function validateAttackDiceAt(value: unknown, path: string): void {
  const dice = recordAt(value, path);
  numberAt(dice.hitStat, `${path}.hitStat`);
  for (const key of [
    "normals",
    "criticals",
    "fails",
    "accurateNormals",
    "rendingCrits",
    "punishingNormals",
    "severeCrits",
  ] as const) {
    integerAt(dice[key], `${path}.${key}`, 0);
  }
  const rolled = arrayAt(dice.rolledValues, `${path}.rolledValues`);
  rolled.forEach((die, index) => integerAt(die, `${path}.rolledValues[${index}]`, 1, 6));
}

const ROLL_WINDOW_DIE_STATES = ["normal", "critical", "fail"] as const;

function validateRollWindowDiceListAt(value: unknown, path: string): void {
  const list = arrayAt(value, path);
  list.forEach((raw, index) => {
    const diePath = `${path}[${index}]`;
    const die = recordAt(raw, diePath);
    integerAt(die.value, `${diePath}.value`, 1, 6);
    oneOfAt(die.state, ROLL_WINDOW_DIE_STATES, `${diePath}.state`);
    booleanAt(die.rerolled, `${diePath}.rerolled`);
    if (die.converted !== undefined) booleanAt(die.converted, `${diePath}.converted`);
  });
}

function validateRollWindowAttackPoolAt(value: unknown, path: string): void {
  const pool = recordAt(value, path);
  validateRollWindowDiceListAt(pool.dice, `${path}.dice`);
  integerAt(pool.accurate, `${path}.accurate`, 0);
  numberAt(pool.hitStat, `${path}.hitStat`);
  if (pool.lethal !== null) integerAt(pool.lethal, `${path}.lethal`, 1);
  if (pool.noCritConversion !== undefined) booleanAt(pool.noCritConversion, `${path}.noCritConversion`);
  if (pool.obscured !== undefined) booleanAt(pool.obscured, `${path}.obscured`);
  const rolled = arrayAt(pool.rolledValues, `${path}.rolledValues`);
  rolled.forEach((die, index) => integerAt(die, `${path}.rolledValues[${index}]`, 1, 6));
}

function validateRollWindowDefencePoolAt(value: unknown, path: string): void {
  const pool = recordAt(value, path);
  validateRollWindowDiceListAt(pool.dice, `${path}.dice`);
  integerAt(pool.coverNormals, `${path}.coverNormals`, 0);
  integerAt(pool.coverCriticals, `${path}.coverCriticals`, 0);
}

function teamOfRaw(operatives: readonly unknown[], id: string): string | undefined {
  const rawOp = operatives.find((o) => isRecord(o) && o.id === id);
  return isRecord(rawOp) && typeof rawOp.team === "string" ? rawOp.team : undefined;
}

function teamKeysRecordAt(value: unknown, teams: readonly string[], path: string): Record<string, unknown> {
  const record = recordAt(value, path);
  for (const team of teams) {
    if (!(team in record)) throw new SnapshotError(`快照字段 ${path} 缺少阵营 ${team}`);
  }
  for (const key of Object.keys(record)) {
    if (!teams.includes(key)) throw new SnapshotError(`快照字段 ${path} 含未知阵营 ${key}`);
  }
  return record;
}

function pointAt(value: unknown, path: string): void {
  const point = recordAt(value, path);
  numberAt(point.x, `${path}.x`);
  numberAt(point.y, `${path}.y`);
}

function pointsAt(value: unknown, path: string, minLength: number): void {
  const points = arrayAt(value, path);
  if (points.length < minLength) {
    throw new SnapshotError(`快照字段 ${path} 至少需要 ${minLength} 个点`);
  }
  points.forEach((point, index) => pointAt(point, `${path}[${index}]`));
}

// ---------------------------------------------------------------------------
// 解码：把 canonicalize 写出的 {"#set": [...]} 还原为 Set
// ---------------------------------------------------------------------------

function decodeValue(value: unknown, path: string): unknown {
  if (Array.isArray(value)) {
    return value.map((item, index) => decodeValue(item, `${path}[${index}]`));
  }
  if (isRecord(value)) {
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === "#set") {
      const items = value["#set"];
      if (!Array.isArray(items)) throw new SnapshotError(`快照字段 ${path}.#set 应为数组`);
      return new Set(items.map((item, index) => decodeValue(item, `${path}.#set[${index}]`)));
    }
    const out: Record<string, unknown> = {};
    for (const key of keys) {
      if (FORBIDDEN_KEYS.has(key)) throw new SnapshotError(`快照字段 ${path} 含非法键名 ${key}`);
      out[key] = decodeValue(value[key], `${path}.${key}`);
    }
    return out;
  }
  return value;
}

// ---------------------------------------------------------------------------
// 状态结构校验
// ---------------------------------------------------------------------------

function validateWeapon(raw: unknown, path: string): void {
  const weapon = recordAt(raw, path);
  nonEmptyStringAt(weapon.id, `${path}.id`);
  stringAt(weapon.name, `${path}.name`);
  oneOfAt(weapon.kind, WEAPON_KINDS, `${path}.kind`);
  numberAt(weapon.atk, `${path}.atk`);
  numberAt(weapon.hit, `${path}.hit`);
  numberAt(weapon.dmgNormal, `${path}.dmgNormal`);
  numberAt(weapon.dmgCrit, `${path}.dmgCrit`);
  if (weapon.rangeIn !== null) numberAt(weapon.rangeIn, `${path}.rangeIn`);
  const rules = arrayAt(weapon.rules, `${path}.rules`);
  rules.forEach((rawRule, index) => {
    const rulePath = `${path}.rules[${index}]`;
    const rule = recordAt(rawRule, rulePath);
    oneOfAt(rule.type, WEAPON_RULE_TYPES, `${rulePath}.type`);
    for (const [key, value] of Object.entries(rule)) {
      if (key === "type") continue;
      if (key === "only") {
        const only = arrayAt(value, `${rulePath}.only`);
        only.forEach((move, moveIndex) =>
          oneOfAt(move, MOVE_ACTION_KINDS, `${rulePath}.only[${moveIndex}]`),
        );
      } else if (typeof value === "number") {
        numberAt(value, `${rulePath}.${key}`);
      } else if (typeof value !== "boolean" && typeof value !== "string") {
        throw new SnapshotError(`快照字段 ${rulePath}.${key} 类型非法`);
      }
    }
  });
}

function validateOperative(raw: unknown, path: string, teams: readonly string[]): string {
  const op = recordAt(raw, path);
  const id = nonEmptyStringAt(op.id, `${path}.id`);
  const team = stringAt(op.team, `${path}.team`);
  if (!teams.includes(team)) throw new SnapshotError(`快照字段 ${path}.team 不是本局阵营：${team}`);
  booleanAt(op.deployed, `${path}.deployed`);
  pointAt(op.position, `${path}.position`);
  const baseRadius = numberAt(op.baseRadius, `${path}.baseRadius`);
  if (baseRadius <= 0) throw new SnapshotError(`快照字段 ${path}.baseRadius 必须大于 0`);
  const weapons = arrayAt(op.weapons, `${path}.weapons`);
  weapons.forEach((weapon, index) => validateWeapon(weapon, `${path}.weapons[${index}]`));
  stringArrayAt(op.weaponsUsed, `${path}.weaponsUsed`);
  const weaponUses = recordAt(op.weaponUses, `${path}.weaponUses`);
  for (const [key, value] of Object.entries(weaponUses)) {
    if (key.trim() === "") throw new SnapshotError(`快照字段 ${path}.weaponUses 含空武器 id`);
    integerAt(value, `${path}.weaponUses.${key}`, 0);
  }
  const moveIn = numberAt(op.moveIn, `${path}.moveIn`);
  if (moveIn < 0) throw new SnapshotError(`快照字段 ${path}.moveIn 不能为负`);
  integerAt(op.aplBase, `${path}.aplBase`, 0);
  numberAt(op.save, `${path}.save`);
  const woundsMax = numberAt(op.woundsMax, `${path}.woundsMax`);
  if (woundsMax <= 0) throw new SnapshotError(`快照字段 ${path}.woundsMax 必须大于 0`);
  const woundsCurrent = numberAt(op.woundsCurrent, `${path}.woundsCurrent`);
  if (woundsCurrent < 0 || woundsCurrent > woundsMax) {
    throw new SnapshotError(`快照字段 ${path}.woundsCurrent=${woundsCurrent} 超出 0..${woundsMax}`);
  }
  const aplSpent = numberAt(op.aplSpent, `${path}.aplSpent`);
  if (aplSpent < 0) throw new SnapshotError(`快照字段 ${path}.aplSpent 不能为负`);
  actionKindSetAt(op.actionsUsed, `${path}.actionsUsed`);
  actionKindSetAt(op.repeatExceptions, `${path}.repeatExceptions`);
  oneOfAt(op.activationState, ACTIVATION_STATES, `${path}.activationState`);
  booleanAt(op.activationStarted, `${path}.activationStarted`);
  optionalOneOfAt(op.order, ORDERS, `${path}.order`);
  stringSetAt(op.statuses, `${path}.statuses`);
  integerAt(op.stunTurns, `${path}.stunTurns`, 0);
  for (const key of [
    "counteractedThisTp",
    "counteractAnyOrder",
    "breachAtReducedCost",
    "teleportedThisActivation",
    "onGuard",
    "cannotCounteractThisTp",
    "cannotRetaliate",
  ] as const) {
    booleanAt(op[key], `${path}.${key}`);
  }
  stringArrayAt(op.keywords, `${path}.keywords`);
  if ("astartes" in op && op.astartes !== undefined) {
    const astartes = recordAt(op.astartes, `${path}.astartes`);
    if (astartes.repeat !== "shoot_fight_max2") {
      throw new SnapshotError(`快照字段 ${path}.astartes.repeat 非法：${String(astartes.repeat)}`);
    }
    booleanAt(astartes.shootBoltRequired, `${path}.astartes.shootBoltRequired`);
    stringArrayAt(astartes.bothShootExtraApWeapons, `${path}.astartes.bothShootExtraApWeapons`);
  }
  if ("astartesRepeatUsed" in op && op.astartesRepeatUsed !== undefined) {
    const used = recordAt(op.astartesRepeatUsed, `${path}.astartesRepeatUsed`);
    integerAt(used.shoot, `${path}.astartesRepeatUsed.shoot`, 0, 2);
    integerAt(used.fight, `${path}.astartesRepeatUsed.fight`, 0, 2);
    if ("firstShootWeaponId" in used && used.firstShootWeaponId !== undefined) {
      nonEmptyStringAt(used.firstShootWeaponId, `${path}.astartesRepeatUsed.firstShootWeaponId`);
    }
  }
  if ("chapterTactics" in op && op.chapterTactics !== undefined) {
    const list = stringArrayAt(op.chapterTactics, `${path}.chapterTactics`);
    const seenTactics = new Set<string>();
    list.forEach((id, index) => {
      if (!isChapterTacticId(id)) {
        throw new SnapshotError(`快照字段 ${path}.chapterTactics[${index}] 非法：${id}`);
      }
      if (seenTactics.has(id)) {
        throw new SnapshotError(`快照字段 ${path}.chapterTactics 重复：${id}`);
      }
      seenTactics.add(id);
    });
  }
  if ("aplBonusThisActivation" in op && op.aplBonusThisActivation !== undefined) {
    integerAt(op.aplBonusThisActivation, `${path}.aplBonusThisActivation`, 1);
  }
  // IN THE EYES OF THE GODS（Stage 68 §75，可选键）：+1 APL 直到本 TP 结束。
  if ("aplBonusThisTp" in op && op.aplBonusThisTp !== undefined) {
    integerAt(op.aplBonusThisTp, `${path}.aplBonusThisTp`, 1);
  }
  if ("repeatLockedThisActivation" in op && op.repeatLockedThisActivation !== undefined) {
    booleanAt(op.repeatLockedThisActivation, `${path}.repeatLockedThisActivation`);
  }
  if ("marksLockedThisTp" in op && op.marksLockedThisTp !== undefined) {
    booleanAt(op.marksLockedThisTp, `${path}.marksLockedThisTp`);
  }
  const aplPenalties = arrayAt(op.aplPenalties, `${path}.aplPenalties`);
  aplPenalties.forEach((rawPenalty, index) => {
    const penaltyPath = `${path}.aplPenalties[${index}]`;
    const penalty = recordAt(rawPenalty, penaltyPath);
    const amount = numberAt(penalty.amount, `${penaltyPath}.amount`);
    if (amount <= 0) throw new SnapshotError(`快照字段 ${penaltyPath}.amount 必须大于 0`);
    integerAt(penalty.activationsRemaining, `${penaltyPath}.activationsRemaining`, 0);
  });
  return id;
}

function validateObjective(raw: unknown, path: string, teams: readonly string[]): void {
  const objective = recordAt(raw, path);
  nonEmptyStringAt(objective.id, `${path}.id`);
  oneOfAt(objective.kind, OBJECTIVE_KINDS, `${path}.kind`);
  pointsAt(objective.zone, `${path}.zone`, 3);
  nullableTeamAt(objective.controller, teams, `${path}.controller`);
  const controlled = recordAt(objective.controlledTps, `${path}.controlledTps`);
  for (const [key, value] of Object.entries(controlled)) {
    if (!teams.includes(key)) throw new SnapshotError(`快照字段 ${path}.controlledTps 含未知阵营 ${key}`);
    integerAt(value, `${path}.controlledTps.${key}`, 0);
  }
  if ("transmitting" in objective && objective.transmitting !== undefined) {
    booleanAt(objective.transmitting, `${path}.transmitting`);
  }
}

function validateMissionRuntimeRules(raw: unknown): void {
  const path = "state.missionRules";
  const rules = recordAt(raw, path);
  integerAt(rules.vpFromTp, `${path}.vpFromTp`, 1);
  const vpRules = arrayAt(rules.vpRules, `${path}.vpRules`);
  const seenIds = new Set<string>();
  vpRules.forEach((rawRule, index) => {
    const rulePath = `${path}.vpRules[${index}]`;
    const rule = recordAt(rawRule, rulePath);
    const id = nonEmptyStringAt(rule.id, `${rulePath}.id`);
    if (seenIds.has(id)) throw new SnapshotError(`快照字段 ${rulePath} 的 id 重复：${id}`);
    seenIds.add(id);
    oneOfAt(rule.condition, MISSION_VP_CONDITIONS, `${rulePath}.condition`);
    integerAt(rule.vp, `${rulePath}.vp`, 1);
  });
  if ("moveStatModifiers" in rules && rules.moveStatModifiers !== undefined) {
    const modifiers = arrayAt(rules.moveStatModifiers, `${path}.moveStatModifiers`);
    modifiers.forEach((rawModifier, index) => {
      const modifierPath = `${path}.moveStatModifiers[${index}]`;
      const modifier = recordAt(rawModifier, modifierPath);
      integerAt(modifier.tp, `${modifierPath}.tp`, 1);
      numberAt(modifier.deltaIn, `${modifierPath}.deltaIn`);
    });
  }
  if ("dashStumble" in rules && rules.dashStumble !== undefined) {
    const stumbles = arrayAt(rules.dashStumble, `${path}.dashStumble`);
    stumbles.forEach((rawStumble, index) => {
      const stumblePath = `${path}.dashStumble[${index}]`;
      const stumble = recordAt(rawStumble, stumblePath);
      integerAt(stumble.tp, `${stumblePath}.tp`, 1);
      integerAt(stumble.onRoll, `${stumblePath}.onRoll`, 1, 6);
      const maxMoveIn = numberAt(stumble.maxMoveIn, `${stumblePath}.maxMoveIn`);
      if (maxMoveIn < 0) throw new SnapshotError(`快照字段 ${stumblePath}.maxMoveIn 不能为负`);
    });
  }
  if ("randomMassifBallistusEdge" in rules && rules.randomMassifBallistusEdge !== undefined) {
    booleanAt(rules.randomMassifBallistusEdge, `${path}.randomMassifBallistusEdge`);
  }
  if ("readyStepEffects" in rules && rules.readyStepEffects !== undefined) {
    const effects = arrayAt(rules.readyStepEffects, `${path}.readyStepEffects`);
    effects.forEach((rawEffect, index) => {
      const effectPath = `${path}.readyStepEffects[${index}]`;
      const effect = recordAt(rawEffect, effectPath);
      integerAt(effect.tp, `${effectPath}.tp`, 1);
      if ("heavyDamageDice" in effect && effect.heavyDamageDice !== undefined) {
        oneOfAt(effect.heavyDamageDice, ["D3+1"] as const, `${effectPath}.heavyDamageDice`);
      }
      if ("shockwaveToken" in effect && effect.shockwaveToken !== undefined) {
        booleanAt(effect.shockwaveToken, `${effectPath}.shockwaveToken`);
      }
    });
  }
  if ("missionActions" in rules && rules.missionActions !== undefined) {
    const actions = arrayAt(rules.missionActions, `${path}.missionActions`);
    const seenActionIds = new Set<string>();
    actions.forEach((rawAction, index) => {
      const actionPath = `${path}.missionActions[${index}]`;
      const action = recordAt(rawAction, actionPath);
      const id = nonEmptyStringAt(action.id, `${actionPath}.id`);
      if (seenActionIds.has(id)) throw new SnapshotError(`快照字段 ${actionPath} 的 id 重复：${id}`);
      seenActionIds.add(id);
      integerAt(action.ap, `${actionPath}.ap`, 0);
      const forbidden = arrayAt(action.forbiddenTurningPoints, `${actionPath}.forbiddenTurningPoints`);
      forbidden.forEach((rawTp, tpIndex) =>
        integerAt(rawTp, `${actionPath}.forbiddenTurningPoints[${tpIndex}]`, 1),
      );
      booleanAt(action.forbiddenInEnemyControlRange, `${actionPath}.forbiddenInEnemyControlRange`);
      oneOfAt(
        action.effect,
        ["objective_transmitting_until_next_tp"] as const,
        `${actionPath}.effect`,
      );
    });
  }
}

function validateTerrain(raw: unknown, path: string): void {
  const terrain = recordAt(raw, path);
  nonEmptyStringAt(terrain.id, `${path}.id`);
  oneOfAt(terrain.kind, TERRAIN_KINDS, `${path}.kind`);
  pointsAt(terrain.outline, `${path}.outline`, 3);
}

function validateAccessPoint(raw: unknown, path: string): void {
  const access = recordAt(raw, path);
  nonEmptyStringAt(access.id, `${path}.id`);
  oneOfAt(access.kind, ACCESS_POINT_KINDS, `${path}.kind`);
  const segment = recordAt(access.accessPoint, `${path}.accessPoint`);
  pointAt(segment.a, `${path}.accessPoint.a`);
  pointAt(segment.b, `${path}.accessPoint.b`);
  oneOfAt(access.status, ACCESS_POINT_STATUSES, `${path}.status`);
  if ("sideWalls" in access && access.sideWalls !== undefined) {
    const walls = arrayAt(access.sideWalls, `${path}.sideWalls`);
    walls.forEach((rawWall, index) => {
      const wallPath = `${path}.sideWalls[${index}]`;
      const wall = recordAt(rawWall, wallPath);
      pointAt(wall.a, `${wallPath}.a`);
      pointAt(wall.b, `${wallPath}.b`);
    });
  }
}

function validateTeleportPad(raw: unknown, path: string): void {
  const pad = recordAt(raw, path);
  nonEmptyStringAt(pad.id, `${path}.id`);
  pointAt(pad.position, `${path}.position`);
  const radiusIn = numberAt(pad.radiusIn, `${path}.radiusIn`);
  if (radiusIn <= 0) throw new SnapshotError(`快照字段 ${path}.radiusIn 必须大于 0`);
}

function validateBattleResultShape(raw: unknown, path: string, teams: readonly string[]): void {
  const result = recordAt(raw, path);
  const outcome = oneOfAt(result.outcome, BATTLE_OUTCOMES, `${path}.outcome`);
  const winner = nullableTeamAt(result.winner, teams, `${path}.winner`);
  if (outcome === "draw" && winner !== null) {
    throw new SnapshotError(`快照字段 ${path}: 平局时 winner 应为 null`);
  }
  if (outcome === "win" && winner === null) {
    throw new SnapshotError(`快照字段 ${path}: 胜负结果必须给出 winner`);
  }
  const vp = teamKeysRecordAt(result.vp, teams, `${path}.vp`);
  for (const team of teams) integerAt(vp[team], `${path}.vp.${team}`, 0);
  integerAt(result.tp, `${path}.tp`, 1);
  const basis = oneOfAt(result.basis, BATTLE_BASES, `${path}.basis`);
  if (basis === "elimination") {
    if (result.eliminationRuleVersion !== 1) {
      throw new SnapshotError(
        `快照字段 ${path}.eliminationRuleVersion 不受支持：${String(result.eliminationRuleVersion)}（当前仅支持 1）`,
      );
    }
  } else if ("eliminationRuleVersion" in result && result.eliminationRuleVersion !== undefined) {
    throw new SnapshotError(`快照字段 ${path}.eliminationRuleVersion 仅可用于全灭决斗结果`);
  }
}

function validateState(raw: unknown, expectedEdition: string): GameState {
  const state = recordAt(raw, "state");
  const edition = nonEmptyStringAt(state.edition, "state.edition");
  if (edition !== expectedEdition) {
    throw new SnapshotError(
      `快照版本不符：快照状态版本是 ${edition}，当前引擎是 ${expectedEdition}。拒绝恢复（N6）。`,
    );
  }
  const mode = oneOfAt(state.mode, MODES, "state.mode");
  if ("missionRules" in state && state.missionRules !== undefined) {
    if (mode !== "mission") {
      throw new SnapshotError("快照字段 state.missionRules 只允许出现在 mission 模式对局");
    }
    validateMissionRuntimeRules(state.missionRules);
  }
  if ("eliminationRules" in state && state.eliminationRules !== undefined) {
    if (mode !== "open_play") {
      throw new SnapshotError("快照字段 state.eliminationRules 只允许出现在 open_play 对局");
    }
    const rules = recordAt(state.eliminationRules, "state.eliminationRules");
    if (rules.version !== 1) {
      throw new SnapshotError(
        `不支持的全灭规则版本：${String(rules.version)}（当前仅支持 1），拒绝恢复`,
      );
    }
    if (Object.keys(rules).some((key) => key !== "version")) {
      throw new SnapshotError("快照字段 state.eliminationRules 含未知字段，拒绝恢复");
    }
    const arenaError = validateEliminationArena(state.eliminationArena);
    if (arenaError) {
      throw new SnapshotError("全灭决斗快照的决斗场无效：" + arenaError);
    }
  } else if ("eliminationArena" in state && state.eliminationArena !== undefined) {
    throw new SnapshotError("快照字段 state.eliminationArena 仅可用于有 eliminationRules 的全灭决斗");
  }
  if ("campaign" in state && state.campaign !== undefined) {
    if (mode !== "open_play" || state.eliminationRules === undefined) {
      throw new SnapshotError("快照字段 state.campaign 仅可用于远征全灭决斗");
    }
    const rawCampaign = state.campaign as Record<string, unknown>;
    const frozenRoles = rawCampaign.roles && typeof rawCampaign.roles === "object" && !Array.isArray(rawCampaign.roles) ? rawCampaign.roles as Record<string, unknown> : {};
    const alphaOps = Array.isArray(state.operatives)
      ? state.operatives.filter((op): op is Record<string, unknown> => !!op && typeof op === "object" && !Array.isArray(op) && (op as Record<string, unknown>).team === "alpha").map((op) => String(op.id ?? ""))
      : [];
    const casualtyIds = Array.isArray(state.casualties) ? state.casualties.filter((id): id is string => typeof id === "string") : [];
    // 已失能干员会离开 operatives 但仍保留在 casualties；用两者核对原始整队冻结来源。
    if (alphaOps.some((id) => !Object.prototype.hasOwnProperty.call(frozenRoles, id)) || Object.keys(frozenRoles).some((id) => !alphaOps.includes(id) && !casualtyIds.includes(id))) {
      throw new SnapshotError("快照远征干员名单与冻结职责配置不一致");
    }
    const campaignError = campaignContextError(state.campaign);
    if (campaignError) throw new SnapshotError("快照远征来源无效：" + campaignError);
    const source = state.campaign as { nodeId: string };
    if (!EXPEDITION_NODES[source.nodeId as keyof typeof EXPEDITION_NODES]?.battle) throw new SnapshotError("快照远征节点不存在或并非战斗节点，拒绝恢复");
  }
  if ("massifBallistusEdge" in state && state.massifBallistusEdge !== undefined) {
    if (mode !== "mission") {
      throw new SnapshotError("快照字段 state.massifBallistusEdge 只允许出现在 mission 模式对局");
    }
    oneOfAt(state.massifBallistusEdge, KILLZONE_EDGES, "state.massifBallistusEdge");
  }
  const teams = stringArrayAt(state.teams, "state.teams");
  if (teams.length < 2) throw new SnapshotError("快照字段 state.teams 至少需要 2 个阵营");
  if (new Set(teams).size !== teams.length) throw new SnapshotError("快照字段 state.teams 含重复阵营");

  const phase = oneOfAt(state.phase, PHASES, "state.phase");
  const tp = integerAt(state.tp, "state.tp", 0);
  if ((phase === "setup" || phase === "deploy") && tp !== 0) {
    throw new SnapshotError(`快照字段 state.tp=${tp} 与 phase=${phase} 不符（应为 0）`);
  }
  if ((phase === "turning_point" || phase === "game_end") && tp < 1) {
    throw new SnapshotError(`快照字段 state.tp=${tp} 与 phase=${phase} 不符（应 ≥ 1）`);
  }
  const subPhase = optionalOneOfAt(state.subPhase, SUB_PHASES, "state.subPhase");
  if (phase === "turning_point" && subPhase === null) {
    throw new SnapshotError("快照字段 state.subPhase 在 turning_point 阶段不能为空");
  }
  if (phase !== "turning_point" && subPhase !== null) {
    throw new SnapshotError(`快照字段 state.subPhase 在 phase=${phase} 时应为 null`);
  }
  const strategyStep = optionalOneOfAt(state.strategyStep, STRATEGY_STEPS, "state.strategyStep");
  if (subPhase === "strategy" && strategyStep === null) {
    throw new SnapshotError("快照字段 state.strategyStep 在 strategy 子阶段不能为空");
  }
  if (subPhase !== "strategy" && strategyStep !== null) {
    throw new SnapshotError("快照字段 state.strategyStep 仅在 strategy 子阶段非空");
  }

  const initiative = nullableTeamAt(state.initiative, teams, "state.initiative");
  if (phase === "setup" && initiative !== null) {
    throw new SnapshotError("快照字段 state.initiative 在 setup 阶段应为 null");
  }
  const activeTeam = nullableTeamAt(state.activeTeam, teams, "state.activeTeam");
  if (phase === "setup" && activeTeam !== null) {
    throw new SnapshotError("快照字段 state.activeTeam 在 setup 阶段应为 null");
  }
  const initiativeDecider = nullableTeamAt(state.initiativeDecider, teams, "state.initiativeDecider");
  if (strategyStep === "decide" && initiativeDecider === null) {
    throw new SnapshotError("快照字段 state.initiativeDecider 在 decide 步骤不能为空");
  }
  if (strategyStep !== "decide" && initiativeDecider !== null) {
    throw new SnapshotError("快照字段 state.initiativeDecider 仅在 decide 步骤非空");
  }

  const activeOperativeId =
    state.activeOperativeId === null
      ? null
      : nonEmptyStringAt(state.activeOperativeId, "state.activeOperativeId");
  const counteracting = booleanAt(state.counteracting, "state.counteracting");
  if (counteracting && activeOperativeId === null) {
    throw new SnapshotError("快照字段 state.counteracting=true 但 activeOperativeId 为空");
  }
  const rawPending = state.pendingMove;
  let pendingActorId: string | null = null;
  if (rawPending !== null) {
    const pending = recordAt(rawPending, "state.pendingMove");
    pendingActorId = nonEmptyStringAt(pending.actorId, "state.pendingMove.actorId");
    oneOfAt(pending.kind, PENDING_MOVE_KINDS, "state.pendingMove.kind");
    const allowanceIn = numberAt(pending.allowanceIn, "state.pendingMove.allowanceIn");
    if (allowanceIn < 0) throw new SnapshotError("快照字段 state.pendingMove.allowanceIn 不能为负");
    const movedIn = numberAt(pending.movedIn, "state.pendingMove.movedIn");
    if (movedIn < 0) throw new SnapshotError("快照字段 state.pendingMove.movedIn 不能为负");
  }
  const guardWindow = nullableTeamAt(state.guardWindow, teams, "state.guardWindow");
  const guardInterruptUsed = booleanAt(state.guardInterruptUsed, "state.guardInterruptUsed");

  const gambitPassed = teamKeysRecordAt(state.gambitPassed, teams, "state.gambitPassed");
  for (const team of teams) booleanAt(gambitPassed[team], `state.gambitPassed.${team}`);
  const gambitsUsed = teamKeysRecordAt(state.gambitsUsed, teams, "state.gambitsUsed");
  for (const team of teams) stringArrayAt(gambitsUsed[team], `state.gambitsUsed.${team}`);
  // 可选键：旧状态不含该键；存在时必须覆盖本局所有阵营且值为字符串数组。
  if (state.firefightPloysUsed !== undefined) {
    const firefightPloysUsed = teamKeysRecordAt(
      state.firefightPloysUsed,
      teams,
      "state.firefightPloysUsed",
    );
    for (const team of teams) {
      stringArrayAt(firefightPloysUsed[team], `state.firefightPloysUsed.${team}`);
    }
  }
  if (state.equipment !== undefined) {
    const path = "state.equipment";
    const record = teamKeysRecordAt(state.equipment, teams, path);
    for (const team of teams) {
      const list = stringArrayAt(record[team], `${path}.${team}`);
      if (list.length > 4) throw new SnapshotError(`快照字段 ${path}.${team} 最多 4 项装备`);
      if (new Set(list).size !== list.length) {
        throw new SnapshotError(`快照字段 ${path}.${team} 含重复装备`);
      }
      for (const id of list) {
        if (id.trim() === "") throw new SnapshotError(`快照字段 ${path}.${team} 含空装备 id`);
      }
    }
  }
  if (state.equipmentUsedThisTp !== undefined) {
    const path = "state.equipmentUsedThisTp";
    const record = teamKeysRecordAt(state.equipmentUsedThisTp, teams, path);
    for (const team of teams) {
      stringArrayAt(record[team], `${path}.${team}`);
    }
  }
  if (state.combatDoctrine !== undefined) {
    const path = "state.combatDoctrine";
    const record = recordAt(state.combatDoctrine, path);
    for (const [team, value] of Object.entries(record)) {
      if (!teams.includes(team)) throw new SnapshotError(`快照字段 ${path} 含未知阵营 ${team}`);
      oneOfAt(value, ["devastator", "tactical", "assault"] as const, `${path}.${team}`);
    }
  }
  if (state.adaptiveTactics !== undefined) {
    const path = "state.adaptiveTactics";
    const record = recordAt(state.adaptiveTactics, path);
    for (const [team, value] of Object.entries(record)) {
      if (!teams.includes(team)) throw new SnapshotError(`快照字段 ${path} 含未知阵营 ${team}`);
      const swap = recordAt(value, `${path}.${team}`);
      const from = nonEmptyStringAt(swap.from, `${path}.${team}.from`);
      const to = nonEmptyStringAt(swap.to, `${path}.${team}.to`);
      if (!(CHAPTER_TACTIC_IDS as readonly string[]).includes(from)) {
        throw new SnapshotError(`快照字段 ${path}.${team}.from 非法 Chapter Tactic：${from}`);
      }
      if (!(CHAPTER_TACTIC_IDS as readonly string[]).includes(to)) {
        throw new SnapshotError(`快照字段 ${path}.${team}.to 非法 Chapter Tactic：${to}`);
      }
      if (from === to) throw new SnapshotError(`快照字段 ${path}.${team} 的 from 与 to 不能相同`);
    }
  }
  if (state.movedThisTp !== undefined) {
    const movedThisTp = teamKeysRecordAt(state.movedThisTp, teams, "state.movedThisTp");
    for (const team of teams) {
      stringArrayAt(movedThisTp[team], `state.movedThisTp.${team}`);
    }
  }
  // 可选键：旧状态不含该键；存在时必须覆盖本局所有阵营且值为 boolean。
  if (state.infernalPactUsed !== undefined) {
    const infernalPactUsed = teamKeysRecordAt(
      state.infernalPactUsed,
      teams,
      "state.infernalPactUsed",
    );
    for (const team of teams) {
      booleanAt(infernalPactUsed[team], `state.infernalPactUsed.${team}`);
    }
  }

  const dropZones = recordAt(state.dropZones, "state.dropZones");
  for (const [team, zone] of Object.entries(dropZones)) {
    if (!teams.includes(team)) throw new SnapshotError(`快照字段 state.dropZones 含未知阵营 ${team}`);
    pointsAt(zone, `state.dropZones.${team}`, 3);
  }

  const operativesRaw = arrayAt(state.operatives, "state.operatives");
  const operativeIds = new Set<string>();
  operativesRaw.forEach((rawOp, index) => {
    const id = validateOperative(rawOp, `state.operatives[${index}]`, teams);
    if (operativeIds.has(id)) throw new SnapshotError(`快照字段 state.operatives 含重复干员 id：${id}`);
    operativeIds.add(id);
  });
  if (activeOperativeId !== null && !operativeIds.has(activeOperativeId)) {
    throw new SnapshotError(`快照字段 state.activeOperativeId 引用了不存在的干员 ${activeOperativeId}`);
  }
  if (pendingActorId !== null && !operativeIds.has(pendingActorId)) {
    throw new SnapshotError(`快照字段 state.pendingMove.actorId 引用了不存在的干员 ${pendingActorId}`);
  }
  if (state.pendingUnendingBloodshed !== undefined) {
    const path = "state.pendingUnendingBloodshed";
    const pending = recordAt(state.pendingUnendingBloodshed, path);
    oneOfAt(
      pending.actionKind,
      ["fight", "hatchway_fight", "on_guard_interrupt"] as const,
      `${path}.actionKind`,
    );
    const actorId = nonEmptyStringAt(pending.actorId, `${path}.actorId`);
    const actorTeam = oneOfAt(pending.actorTeam, teams, `${path}.actorTeam`);
    const attackerId = nonEmptyStringAt(pending.attackerId, `${path}.attackerId`);
    const defenderId = nonEmptyStringAt(pending.defenderId, `${path}.defenderId`);
    const operativeId = nonEmptyStringAt(pending.operativeId, `${path}.operativeId`);
    const enemyId = nonEmptyStringAt(pending.enemyId, `${path}.enemyId`);
    const team = oneOfAt(pending.team, teams, `${path}.team`);
    const attackerWeaponId = nonEmptyStringAt(pending.attackerWeaponId, `${path}.attackerWeaponId`);
    const defenderWeaponId = nonEmptyStringAt(pending.defenderWeaponId, `${path}.defenderWeaponId`);
    for (const id of [actorId, attackerId, defenderId, operativeId, enemyId]) {
      if (!operativeIds.has(id)) throw new SnapshotError(`快照字段 ${path} 引用了不存在的干员 ${id}`);
    }
    if (operativeId !== attackerId && operativeId !== defenderId) {
      throw new SnapshotError(`快照字段 ${path}.operativeId 必须是攻击方或防守方`);
    }
    if (enemyId !== (operativeId === attackerId ? defenderId : attackerId)) {
      throw new SnapshotError(`快照字段 ${path}.enemyId 与 operativeId 不对应`);
    }
    const operative = operativesRaw.find(
      (raw) => isRecord(raw) && raw.id === operativeId,
    ) as Record<string, unknown> | undefined;
    if (!operative || operative.team !== team) {
      throw new SnapshotError(`快照字段 ${path}.team 与失能干员阵营不一致`);
    }
    if (numberAt(operative.woundsCurrent, `${path} operative.woundsCurrent`) > 0) {
      throw new SnapshotError(`快照字段 ${path} 等待响应的干员必须已失能`);
    }
    validateAttackDiceAt(pending.attackerAttack, `${path}.attackerAttack`);
    validateAttackDiceAt(pending.defenderAttack, `${path}.defenderAttack`);
    for (const key of [
      "attackerNormals",
      "attackerCriticals",
      "defenderNormals",
      "defenderCriticals",
    ] as const) {
      integerAt(pending[key], `${path}.${key}`, 0);
    }
    const shockUsedAttacker = booleanAt(pending.shockUsedAttacker, `${path}.shockUsedAttacker`);
    const shockUsedDefender = booleanAt(pending.shockUsedDefender, `${path}.shockUsedDefender`);
    void shockUsedAttacker;
    void shockUsedDefender;
    numberAt(pending.devastatingToAttacker, `${path}.devastatingToAttacker`);
    numberAt(pending.devastatingToDefender, `${path}.devastatingToDefender`);
    const devastatingToOthers = recordAt(pending.devastatingToOthers, `${path}.devastatingToOthers`);
    for (const [id, amount] of Object.entries(devastatingToOthers)) {
      if (!operativeIds.has(id)) {
        throw new SnapshotError(`快照字段 ${path}.devastatingToOthers 含未知干员 ${id}`);
      }
      numberAt(amount, `${path}.devastatingToOthers.${id}`);
    }
    booleanAt(pending.stunnedAttacker, `${path}.stunnedAttacker`);
    booleanAt(pending.stunnedDefender, `${path}.stunnedDefender`);
    numberAt(pending.damageToAttacker, `${path}.damageToAttacker`);
    numberAt(pending.damageToDefender, `${path}.damageToDefender`);
    const fightLog = arrayAt(pending.log, `${path}.log`);
    fightLog.forEach((rawEntry, index) => {
      const entryPath = `${path}.log[${index}]`;
      const entry = recordAt(rawEntry, entryPath);
      oneOfAt(entry.actor, ["attacker", "defender"] as const, `${entryPath}.actor`);
      const action = oneOfAt(entry.action, ["strike", "block"] as const, `${entryPath}.action`);
      oneOfAt(entry.die, ["normal", "critical"] as const, `${entryPath}.die`);
      if (action === "strike") {
        integerAt(entry.damage, `${entryPath}.damage`, 0);
        if (entry.shockDiscard !== undefined) {
          oneOfAt(entry.shockDiscard, ["normal", "critical"] as const, `${entryPath}.shockDiscard`);
        }
        if (entry.disgustingVigour !== undefined) {
          const vigour = recordAt(entry.disgustingVigour, `${entryPath}.disgustingVigour`);
          integerAt(vigour.roll, `${entryPath}.disgustingVigour.roll`, 1, 6);
          booleanAt(vigour.reduced, `${entryPath}.disgustingVigour.reduced`);
        }
      } else {
        oneOfAt(entry.blocked, ["normal", "critical"] as const, `${entryPath}.blocked`);
      }
    });
    if (pending.interruptedOperativeId !== undefined) {
      const interruptedId = nonEmptyStringAt(
        pending.interruptedOperativeId,
        `${path}.interruptedOperativeId`,
      );
      if (!operativeIds.has(interruptedId)) {
        throw new SnapshotError(`快照字段 ${path}.interruptedOperativeId 引用了不存在的干员 ${interruptedId}`);
      }
      oneOfAt(pending.interruptedTeam, teams, `${path}.interruptedTeam`);
    } else if (pending.interruptedTeam !== undefined) {
      throw new SnapshotError(`快照字段 ${path}.interruptedTeam 缺少 interruptedOperativeId`);
    }
    if (phase !== "turning_point" || subPhase !== "firefight") {
      throw new SnapshotError(`快照字段 ${path} 仅在 firefight 子阶段允许`);
    }
    if (
      rawPending !== null ||
      guardWindow !== null ||
      state.pendingRollWindow !== undefined ||
      state.pendingTiltingShields !== undefined ||
      state.pendingDevastatingOnslaught !== undefined
    ) {
      throw new SnapshotError(
        `快照字段 ${path} 存在时不能同时有 pendingMove、guardWindow、pendingRollWindow、pendingTiltingShields 或 pendingDevastatingOnslaught`,
      );
    }
    void actorTeam;
  }

  // DEVASTATING ONSLAUGHT 响应窗口（[LG] p.2，Stage 69 §77，可选键）
  if (state.pendingDevastatingOnslaught !== undefined) {
    const path = "state.pendingDevastatingOnslaught";
    const pending = recordAt(state.pendingDevastatingOnslaught, path);
    const team = oneOfAt(pending.team, teams, `${path}.team`);
    const lastActorTeam = oneOfAt(pending.lastActorTeam, teams, `${path}.lastActorTeam`);
    if (team === lastActorTeam) {
      throw new SnapshotError(`快照字段 ${path}.team 不能与 lastActorTeam 相同`);
    }
    const operativeId = nonEmptyStringAt(pending.operativeId, `${path}.operativeId`);
    if (!operativeIds.has(operativeId)) {
      throw new SnapshotError(`快照字段 ${path}.operativeId 引用了不存在的干员 ${operativeId}`);
    }
    const rawOp = operativesRaw.find((o) => isRecord(o) && o.id === operativeId);
    if (!isRecord(rawOp) || rawOp.team !== team) {
      throw new SnapshotError(`快照字段 ${path}.team 与干员 ${operativeId} 的阵营不一致`);
    }
    if (!Array.isArray(rawOp.keywords) || !(rawOp.keywords as unknown[]).includes("BUTCHER")) {
      throw new SnapshotError(`快照字段 ${path} 的干员必须是 BUTCHER`);
    }
    if (state.legionaryAbilities !== true) {
      throw new SnapshotError(`快照字段 ${path} 存在时必须启用 state.legionaryAbilities`);
    }
    if (phase !== "turning_point" || subPhase !== "firefight") {
      throw new SnapshotError(`快照字段 ${path} 仅在 firefight 子阶段允许`);
    }
    if (activeTeam !== team) {
      throw new SnapshotError(`快照字段 ${path} 存在时 state.activeTeam 必须等于响应方 ${team}`);
    }
    if (state.activeOperativeId !== null || state.counteracting) {
      throw new SnapshotError(`快照字段 ${path} 存在时不能仍有激活中的干员或处于反制状态`);
    }
    if (rawOp.deployed !== true || numberAt(rawOp.woundsCurrent, `${path} operative.woundsCurrent`) <= 0) {
      throw new SnapshotError(`快照字段 ${path} 的 BUTCHER 必须已部署且存活`);
    }
    if (
      rawPending !== null ||
      guardWindow !== null ||
      state.pendingRollWindow !== undefined ||
      state.pendingTiltingShields !== undefined ||
      state.pendingWrathOfVengeance !== undefined ||
      state.wrathExtraAction !== undefined ||
      state.pendingUnendingBloodshed !== undefined
    ) {
      throw new SnapshotError(
        `快照字段 ${path} 不能与其他响应窗口、pendingMove 或 guardWindow 同时存在`,
      );
    }
  }

  if (state.pendingWrathOfVengeance !== undefined || state.wrathExtraAction !== undefined) {
    if (state.pendingWrathOfVengeance !== undefined && state.wrathExtraAction !== undefined) {
      throw new SnapshotError("快照字段 pendingWrathOfVengeance 与 wrathExtraAction 不能同时存在");
    }
    const path =
      state.pendingWrathOfVengeance !== undefined
        ? "state.pendingWrathOfVengeance"
        : "state.wrathExtraAction";
    const raw = state.pendingWrathOfVengeance ?? state.wrathExtraAction;
    const record = recordAt(raw, path);
    const team = oneOfAt(record.team, teams, `${path}.team`);
    const operativeId = nonEmptyStringAt(record.operativeId, `${path}.operativeId`);
    if (!operativeIds.has(operativeId)) {
      throw new SnapshotError(`快照字段 ${path}.operativeId 引用了不存在的干员 ${operativeId}`);
    }
    const rawOp = operativesRaw.find((o) => isRecord(o) && o.id === operativeId);
    if (!isRecord(rawOp) || rawOp.team !== team) {
      throw new SnapshotError(`快照字段 ${path}.team 与干员 ${operativeId} 的阵营不一致`);
    }
    if (
      !Array.isArray(rawOp.keywords) ||
      !(rawOp.keywords as unknown[]).includes("ANGEL OF DEATH")
    ) {
      throw new SnapshotError(`快照字段 ${path} 的干员必须是 ANGEL OF DEATH`);
    }
    nonEmptyStringAt(record.firstActionKind, `${path}.firstActionKind`);
    if (!state.counteracting || state.activeOperativeId !== operativeId) {
      throw new SnapshotError(`快照字段 ${path} 只在对应干员反制期间允许`);
    }
    if (
      state.pendingRollWindow !== undefined ||
      state.pendingUnendingBloodshed !== undefined ||
      state.pendingTiltingShields !== undefined ||
      state.pendingDevastatingOnslaught !== undefined
    ) {
      throw new SnapshotError(
        `快照字段 ${path} 不能与掷骰窗口、失能响应窗口、TILTING SHIELDS 或 DEVASTATING ONSLAUGHT 窗口同时存在`,
      );
    }
  }
  if (state.pendingRollWindow !== undefined) {
    const path = "state.pendingRollWindow";
    const pending = recordAt(state.pendingRollWindow, path);
    const kind = oneOfAt(
      pending.kind,
      ["shoot_attack", "shoot_defence", "fight_attack"] as const,
      `${path}.kind`,
    );
    const actionKind = oneOfAt(
      pending.actionKind,
      ["shoot", "on_guard_interrupt", "fight", "hatchway_fight"] as const,
      `${path}.actionKind`,
    );
    if (kind === "fight_attack") {
      if (actionKind !== "fight" && actionKind !== "hatchway_fight" && actionKind !== "on_guard_interrupt") {
        throw new SnapshotError(`快照字段 ${path}.actionKind=${actionKind} 与 fight_attack 窗口不符`);
      }
    } else if (actionKind !== "shoot" && actionKind !== "on_guard_interrupt") {
      throw new SnapshotError(`快照字段 ${path}.actionKind=${actionKind} 与 shoot 窗口不符`);
    }
    const teamOf = (id: string): string | undefined => {
      const rawOp = operativesRaw.find((raw) => isRecord(raw) && raw.id === id);
      return isRecord(rawOp) && typeof rawOp.team === "string" ? rawOp.team : undefined;
    };
    const actorId = nonEmptyStringAt(pending.actorId, `${path}.actorId`);
    if (!operativeIds.has(actorId)) throw new SnapshotError(`快照字段 ${path}.actorId 引用了不存在的干员 ${actorId}`);
    const actorTeam = oneOfAt(pending.actorTeam, teams, `${path}.actorTeam`);
    if (teamOf(actorId) !== actorTeam) throw new SnapshotError(`快照字段 ${path}.actorTeam 与行动者阵营不一致`);
    booleanAt(pending.counteracting, `${path}.counteracting`);
    const attackerTeam = oneOfAt(pending.attackerTeam, teams, `${path}.attackerTeam`);
    const defenderTeam = oneOfAt(pending.defenderTeam, teams, `${path}.defenderTeam`);
    const turn = oneOfAt(pending.turn, teams, `${path}.turn`);
    const passed = stringArrayAt(pending.passed, `${path}.passed`);
    for (const team of passed) {
      if (!teams.includes(team)) throw new SnapshotError(`快照字段 ${path}.passed 含未知阵营 ${team}`);
    }
    const attackerId = nonEmptyStringAt(pending.attackerId, `${path}.attackerId`);
    if (!operativeIds.has(attackerId)) {
      throw new SnapshotError(`快照字段 ${path}.attackerId 引用了不存在的干员 ${attackerId}`);
    }
    if (teamOf(attackerId) !== attackerTeam) {
      throw new SnapshotError(`快照字段 ${path}.attackerTeam 与攻击方阵营不一致`);
    }
    if (pending.interruptedOperativeId !== undefined) {
      const interruptedId = nonEmptyStringAt(
        pending.interruptedOperativeId,
        `${path}.interruptedOperativeId`,
      );
      if (!operativeIds.has(interruptedId)) {
        throw new SnapshotError(`快照字段 ${path}.interruptedOperativeId 引用了不存在的干员 ${interruptedId}`);
      }
      oneOfAt(pending.interruptedTeam, teams, `${path}.interruptedTeam`);
    } else if (pending.interruptedTeam !== undefined) {
      throw new SnapshotError(`快照字段 ${path}.interruptedTeam 缺少 interruptedOperativeId`);
    }

    if (kind === "fight_attack") {
      const defenderId = nonEmptyStringAt(pending.defenderId, `${path}.defenderId`);
      if (!operativeIds.has(defenderId)) {
        throw new SnapshotError(`快照字段 ${path}.defenderId 引用了不存在的干员 ${defenderId}`);
      }
      if (teamOf(defenderId) !== defenderTeam) {
        throw new SnapshotError(`快照字段 ${path}.defenderTeam 与防守方阵营不一致`);
      }
      if (turn !== attackerTeam && turn !== defenderTeam) {
        throw new SnapshotError(`快照字段 ${path}.turn 应为攻击方或防守方阵营`);
      }
      nonEmptyStringAt(pending.attackerWeaponId, `${path}.attackerWeaponId`);
      nonEmptyStringAt(pending.defenderWeaponId, `${path}.defenderWeaponId`);
      booleanAt(pending.shockAssault, `${path}.shockAssault`);
      booleanAt(pending.defenderCannotRetaliate, `${path}.defenderCannotRetaliate`);
      validateRollWindowAttackPoolAt(pending.attackerPool, `${path}.attackerPool`);
      validateRollWindowAttackPoolAt(pending.defenderPool, `${path}.defenderPool`);
    } else {
      const targetId = nonEmptyStringAt(pending.targetId, `${path}.targetId`);
      if (!operativeIds.has(targetId)) {
        throw new SnapshotError(`快照字段 ${path}.targetId 引用了不存在的干员 ${targetId}`);
      }
      if (teamOf(targetId) !== defenderTeam) {
        throw new SnapshotError(`快照字段 ${path}.defenderTeam 与目标阵营不一致`);
      }
      if (kind === "shoot_attack" && turn !== attackerTeam) {
        throw new SnapshotError(`快照字段 ${path}.turn 应为攻击骰所有者 ${attackerTeam}`);
      }
      if (kind === "shoot_defence" && turn !== defenderTeam) {
        throw new SnapshotError(`快照字段 ${path}.turn 应为防御骰所有者 ${defenderTeam}`);
      }
      nonEmptyStringAt(pending.weaponId, `${path}.weaponId`);
      booleanAt(pending.inCover, `${path}.inCover`);
      booleanAt(pending.obscured, `${path}.obscured`);
      numberAt(pending.hitWorsen, `${path}.hitWorsen`);
      booleanAt(pending.malignantAura, `${path}.malignantAura`);
      numberAt(pending.hotWorsen, `${path}.hotWorsen`);
      const remaining = arrayAt(pending.remainingTargets, `${path}.remainingTargets`);
      remaining.forEach((rawItem, index) => {
        const itemPath = `${path}.remainingTargets[${index}]`;
        const item = recordAt(rawItem, itemPath);
        const targetId2 = nonEmptyStringAt(item.targetId, `${itemPath}.targetId`);
        if (!operativeIds.has(targetId2)) {
          throw new SnapshotError(`快照字段 ${itemPath}.targetId 引用了不存在的干员 ${targetId2}`);
        }
        if (item.coverOverride !== undefined) booleanAt(item.coverOverride, `${itemPath}.coverOverride`);
        if (item.obscuredOverride !== undefined) booleanAt(item.obscuredOverride, `${itemPath}.obscuredOverride`);
      });
      if (kind === "shoot_attack") {
        validateRollWindowAttackPoolAt(pending.attackPool, `${path}.attackPool`);
      } else {
        validateAttackDiceAt(pending.attackResult, `${path}.attackResult`);
        validateRollWindowDefencePoolAt(pending.defencePool, `${path}.defencePool`);
      }
    }
    if (phase !== "turning_point" || subPhase !== "firefight") {
      throw new SnapshotError(`快照字段 ${path} 仅在 firefight 子阶段允许`);
    }
    if (
      rawPending !== null ||
      guardWindow !== null ||
      state.pendingTiltingShields !== undefined ||
      state.pendingDevastatingOnslaught !== undefined
    ) {
      throw new SnapshotError(
        `快照字段 ${path} 存在时不能同时有 pendingMove、guardWindow、pendingTiltingShields 或 pendingDevastatingOnslaught`,
      );
    }
  }

  // AUSPEX 持续效果（Stage 66 补齐，可选键）
  if (state.auspexEffect !== undefined) {
    const path = "state.auspexEffect";
    const record = recordAt(state.auspexEffect, path);
    const team = oneOfAt(record.team, teams, `${path}.team`);
    const operativeId = nonEmptyStringAt(record.operativeId, `${path}.operativeId`);
    if (!operativeIds.has(operativeId)) {
      throw new SnapshotError(`快照字段 ${path}.operativeId 引用了不存在的干员 ${operativeId}`);
    }
    const rawOp = operativesRaw.find((o) => isRecord(o) && o.id === operativeId);
    if (!isRecord(rawOp) || rawOp.team !== team) {
      throw new SnapshotError(`快照字段 ${path}.team 与干员 ${operativeId} 的阵营不一致`);
    }
    if (
      !Array.isArray(rawOp.keywords) ||
      !(rawOp.keywords as unknown[]).includes("ANGEL OF DEATH")
    ) {
      throw new SnapshotError(`快照字段 ${path} 的干员必须是 ANGEL OF DEATH`);
    }
  }

  // OPTICS 持续效果（[AOD] p.3，Stage 67，可选键）
  if (state.opticsEffects !== undefined) {
    const path = "state.opticsEffects";
    const list = arrayAt(state.opticsEffects, path);
    if (list.length === 0) throw new SnapshotError(`快照字段 ${path} 不能为空数组`);
    const seenOps = new Set<string>();
    list.forEach((rawEffect, index) => {
      const itemPath = `${path}[${index}]`;
      const effect = recordAt(rawEffect, itemPath);
      const team = oneOfAt(effect.team, teams, `${itemPath}.team`);
      const operativeId = nonEmptyStringAt(effect.operativeId, `${itemPath}.operativeId`);
      if (!operativeIds.has(operativeId)) {
        throw new SnapshotError(`快照字段 ${itemPath}.operativeId 引用了不存在的干员 ${operativeId}`);
      }
      if (teamOfRaw(operativesRaw, operativeId) !== team) {
        throw new SnapshotError(`快照字段 ${itemPath}.team 与干员 ${operativeId} 的阵营不一致`);
      }
      if (seenOps.has(operativeId)) {
        throw new SnapshotError(`快照字段 ${path} 含重复干员 ${operativeId}`);
      }
      seenOps.add(operativeId);
    });
  }
  // HEROIC LEADER 本 TP 使用记录（Stage 67，可选键）
  if (state.heroicLeaderUsedThisTp !== undefined) {
    const path = "state.heroicLeaderUsedThisTp";
    const record = recordAt(state.heroicLeaderUsedThisTp, path);
    for (const [team, value] of Object.entries(record)) {
      if (!teams.includes(team)) throw new SnapshotError(`快照字段 ${path} 含未知阵营 ${team}`);
      oneOfAt(
        value,
        ["firefight_ploy", "combat_doctrine", "adjust_doctrine"] as const,
        `${path}.${team}`,
      );
    }
  }
  // DOCTRINE WARFARE 每场战斗使用记录（Stage 67，可选键）
  if (state.doctrineWarfareUsed !== undefined) {
    const path = "state.doctrineWarfareUsed";
    const record = recordAt(state.doctrineWarfareUsed, path);
    for (const [team, value] of Object.entries(record)) {
      if (!teams.includes(team)) throw new SnapshotError(`快照字段 ${path} 含未知阵营 ${team}`);
      const list = stringArrayAt(value, `${path}.${team}`);
      const seen = new Set<string>();
      for (const doctrine of list) {
        oneOfAt(doctrine, ["devastator", "tactical", "assault"] as const, `${path}.${team}`);
        if (seen.has(doctrine)) {
          throw new SnapshotError(`快照字段 ${path}.${team} 含重复 Doctrine：${doctrine}`);
        }
        seen.add(doctrine);
      }
    }
  }
  // IRON HALO 每场战斗使用记录（Stage 67，可选键）
  if (state.ironHaloUsed !== undefined) {
    const path = "state.ironHaloUsed";
    const record = recordAt(state.ironHaloUsed, path);
    for (const [team, value] of Object.entries(record)) {
      if (!teams.includes(team)) throw new SnapshotError(`快照字段 ${path} 含未知阵营 ${team}`);
      booleanAt(value, `${path}.${team}`);
    }
  }

  // Stage 68 §75：LEGIONARIES 数据卡能力启用门（可选键，仅新对局以 true 写入）
  if (state.legionaryAbilities !== undefined && state.legionaryAbilities !== true) {
    throw new SnapshotError(`快照字段 state.legionaryAbilities 只能为 true`);
  }

  // IN THE EYES OF THE GODS 本 TP 使用记录（Stage 68 §75，可选键）
  if (state.eyesOfTheGodsUsed !== undefined) {
    const path = "state.eyesOfTheGodsUsed";
    const record = recordAt(state.eyesOfTheGodsUsed, path);
    for (const [team, value] of Object.entries(record)) {
      if (!teams.includes(team)) throw new SnapshotError(`快照字段 ${path} 含未知阵营 ${team}`);
      booleanAt(value, `${path}.${team}`);
    }
  }

  // SIPHON LIFE 本 TP 使用记录（Stage 68 §75，可选键）
  if (state.siphonLifeUsedThisTp !== undefined) {
    const path = "state.siphonLifeUsedThisTp";
    const record = recordAt(state.siphonLifeUsedThisTp, path);
    for (const [team, value] of Object.entries(record)) {
      if (!teams.includes(team)) throw new SnapshotError(`快照字段 ${path} 含未知阵营 ${team}`);
      booleanAt(value, `${path}.${team}`);
    }
  }

  // UNLEASH DAEMON 使用记录与持续效果（Stage 68 §75，可选键；按干员 id）
  for (const key of ["unleashDaemonUsed", "unleashDaemonActive"] as const) {
    if (state[key] === undefined) continue;
    const path = `state.${key}`;
    const record = recordAt(state[key], path);
    if (Object.keys(record).length === 0) {
      throw new SnapshotError(`快照字段 ${path} 不能为空对象`);
    }
    for (const [operativeId, value] of Object.entries(record)) {
      if (!operativeIds.has(operativeId)) {
        throw new SnapshotError(`快照字段 ${path} 引用了不存在的干员 ${operativeId}`);
      }
      booleanAt(value, `${path}.${operativeId}`);
    }
  }

  // TILTING SHIELDS 响应窗口（Stage 66 补齐，可选键）
  if (state.pendingTiltingShields !== undefined) {
    const path = "state.pendingTiltingShields";
    const pending = recordAt(state.pendingTiltingShields, path);
    const actionKind = oneOfAt(
      pending.actionKind,
      ["fight", "hatchway_fight", "on_guard_interrupt"] as const,
      `${path}.actionKind`,
    );
    void actionKind;
    const actorId = nonEmptyStringAt(pending.actorId, `${path}.actorId`);
    if (!operativeIds.has(actorId)) {
      throw new SnapshotError(`快照字段 ${path}.actorId 引用了不存在的干员 ${actorId}`);
    }
    const actorTeam = oneOfAt(pending.actorTeam, teams, `${path}.actorTeam`);
    if (teamOfRaw(operativesRaw, actorId) !== actorTeam) {
      throw new SnapshotError(`快照字段 ${path}.actorTeam 与行动者阵营不一致`);
    }
    booleanAt(pending.counteracting, `${path}.counteracting`);
    if (pending.interruptedOperativeId !== undefined) {
      const interruptedId = nonEmptyStringAt(
        pending.interruptedOperativeId,
        `${path}.interruptedOperativeId`,
      );
      if (!operativeIds.has(interruptedId)) {
        throw new SnapshotError(`快照字段 ${path}.interruptedOperativeId 引用了不存在的干员 ${interruptedId}`);
      }
      oneOfAt(pending.interruptedTeam, teams, `${path}.interruptedTeam`);
    } else if (pending.interruptedTeam !== undefined) {
      throw new SnapshotError(`快照字段 ${path}.interruptedTeam 缺少 interruptedOperativeId`);
    }
    const attackerTeam = oneOfAt(pending.attackerTeam, teams, `${path}.attackerTeam`);
    const defenderTeam = oneOfAt(pending.defenderTeam, teams, `${path}.defenderTeam`);
    const attackerId = nonEmptyStringAt(pending.attackerId, `${path}.attackerId`);
    const defenderId = nonEmptyStringAt(pending.defenderId, `${path}.defenderId`);
    for (const id of [attackerId, defenderId]) {
      if (!operativeIds.has(id)) throw new SnapshotError(`快照字段 ${path} 引用了不存在的干员 ${id}`);
    }
    if (teamOfRaw(operativesRaw, attackerId) !== attackerTeam) {
      throw new SnapshotError(`快照字段 ${path}.attackerTeam 与攻击方阵营不一致`);
    }
    if (teamOfRaw(operativesRaw, defenderId) !== defenderTeam) {
      throw new SnapshotError(`快照字段 ${path}.defenderTeam 与防守方阵营不一致`);
    }
    nonEmptyStringAt(pending.attackerWeaponId, `${path}.attackerWeaponId`);
    nonEmptyStringAt(pending.defenderWeaponId, `${path}.defenderWeaponId`);
    booleanAt(pending.shockAssault, `${path}.shockAssault`);
    booleanAt(pending.defenderCannotRetaliate, `${path}.defenderCannotRetaliate`);
    for (const key of ["attackerInitial", "defenderInitial"] as const) {
      const list = arrayAt(pending[key], `${path}.${key}`);
      list.forEach((die, index) => integerAt(die, `${path}.${key}[${index}]`, 1, 6));
    }
    for (const key of ["eligibleTeams", "resolvedTeams", "blockedAttackTeams"] as const) {
      const list = stringArrayAt(pending[key], `${path}.${key}`);
      for (const team of list) {
        if (!teams.includes(team)) throw new SnapshotError(`快照字段 ${path}.${key} 含未知阵营 ${team}`);
      }
    }
    const eligibleTeams = stringArrayAt(pending.eligibleTeams, `${path}.eligibleTeams`);
    if (eligibleTeams.length === 0) {
      throw new SnapshotError(`快照字段 ${path}.eligibleTeams 不能为空`);
    }
    if (new Set(eligibleTeams).size !== eligibleTeams.length) {
      throw new SnapshotError(`快照字段 ${path}.eligibleTeams 含重复阵营`);
    }
    const resolvedTeams = stringArrayAt(pending.resolvedTeams, `${path}.resolvedTeams`);
    const turn = oneOfAt(pending.turn, teams, `${path}.turn`);
    if (!eligibleTeams.includes(turn)) {
      throw new SnapshotError(`快照字段 ${path}.turn 必须属于 eligibleTeams`);
    }
    if (resolvedTeams.includes(turn)) {
      throw new SnapshotError(`快照字段 ${path}.turn 不能是已决定的阵营`);
    }
    if (phase !== "turning_point" || subPhase !== "firefight") {
      throw new SnapshotError(`快照字段 ${path} 仅在 firefight 子阶段允许`);
    }
    if (
      rawPending !== null ||
      guardWindow !== null ||
      state.pendingRollWindow !== undefined ||
      state.pendingUnendingBloodshed !== undefined ||
      state.pendingWrathOfVengeance !== undefined ||
      state.wrathExtraAction !== undefined ||
      state.pendingDevastatingOnslaught !== undefined
    ) {
      throw new SnapshotError(
        `快照字段 ${path} 不能与其他响应窗口、pendingMove 或 guardWindow 同时存在`,
      );
    }
  }

  // 阶段边界不变量
  if (phase !== "turning_point" && activeOperativeId !== null) {
    throw new SnapshotError(`快照字段 state.activeOperativeId 在 phase=${phase} 时应为 null`);
  }
  if (phase !== "turning_point" && counteracting) {
    throw new SnapshotError(`快照字段 state.counteracting 在 phase=${phase} 时应为 false`);
  }
  if (phase !== "turning_point" && rawPending !== null) {
    throw new SnapshotError(`快照字段 state.pendingMove 在 phase=${phase} 时应为 null`);
  }
  if (phase !== "turning_point" && guardWindow !== null) {
    throw new SnapshotError(`快照字段 state.guardWindow 在 phase=${phase} 时应为 null`);
  }
  if (phase === "game_end") {
    if (activeTeam !== null) throw new SnapshotError("快照字段 state.activeTeam 在 game_end 时应为 null");
    if (guardInterruptUsed) throw new SnapshotError("快照字段 state.guardInterruptUsed 在 game_end 时应为 false");
  }
  if (subPhase !== "firefight") {
    if (activeOperativeId !== null) {
      throw new SnapshotError("快照字段 state.activeOperativeId 仅在 firefight 子阶段非空");
    }
    if (counteracting) throw new SnapshotError("快照字段 state.counteracting 仅在 firefight 子阶段可为 true");
    if (guardWindow !== null) throw new SnapshotError("快照字段 state.guardWindow 仅在 firefight 子阶段非空");
  }

  stringArrayAt(state.casualties, "state.casualties");
  const objectives = arrayAt(state.objectives, "state.objectives");
  objectives.forEach((objective, index) => validateObjective(objective, `state.objectives[${index}]`, teams));
  if (mode === "approved_ops") {
    if (state.approvedOps === undefined) throw new SnapshotError("快照字段 state.approvedOps 缺失");
    const operativeTeams = new Map<string, string>();
    for (const rawOp of operativesRaw) { const op = rawOp as Record<string, unknown>; operativeTeams.set(op.id as string, op.team as string); }
    const objectiveIds = new Set((objectives as unknown[]).map((raw) => (raw as Record<string, unknown>).id as string));
    try {
      validateApprovedOpsSnapshot(state.approvedOps, state, { teams, operativeTeams, objectiveIds, phase, tp, vp: state.vp as Record<string, unknown> });
    } catch (error) {
      throw new SnapshotError(error instanceof Error ? error.message : String(error));
    }
  } else if ("approvedOps" in state && state.approvedOps !== undefined) {
    throw new SnapshotError("快照字段 state.approvedOps 只能出现在 approved_ops 模式对局");
  }
  const terrain = arrayAt(state.terrain, "state.terrain");
  terrain.forEach((feature, index) => validateTerrain(feature, `state.terrain[${index}]`));
  const accessPoints = arrayAt(state.accessPoints, "state.accessPoints");
  accessPoints.forEach((access, index) => validateAccessPoint(access, `state.accessPoints[${index}]`));
  const teleportPads = arrayAt(state.teleportPads, "state.teleportPads");
  teleportPads.forEach((pad, index) => validateTeleportPad(pad, `state.teleportPads[${index}]`));

  if (state.result === null) {
    if (phase === "game_end") {
      throw new SnapshotError('快照字段 state.result 在 phase === "game_end" 时不能为 null');
    }
  } else {
    if (phase !== "game_end") {
      throw new SnapshotError(`快照字段 state.result 在 phase=${phase} 时应为 null`);
    }
    validateBattleResultShape(state.result, "state.result", teams);
  }

  const vp = teamKeysRecordAt(state.vp, teams, "state.vp");
  for (const team of teams) integerAt(vp[team], `state.vp.${team}`, 0);
  const vpLedger = arrayAt(state.vpLedger, "state.vpLedger");
  vpLedger.forEach((rawEvent, index) => {
    const path = `state.vpLedger[${index}]`;
    const event = recordAt(rawEvent, path);
    integerAt(event.tp, `${path}.tp`, 1);
    const eventTeam = stringAt(event.team, `${path}.team`);
    if (!teams.includes(eventTeam)) throw new SnapshotError(`快照字段 ${path}.team 不是本局阵营：${eventTeam}`);
    integerAt(event.delta, `${path}.delta`);
    oneOfAt(event.reason, VP_REASONS, `${path}.reason`);
  });

  const cp = teamKeysRecordAt(state.cp, teams, "state.cp");
  for (const team of teams) integerAt(cp[team], `state.cp.${team}`);
  const cpLedger = arrayAt(state.cpLedger, "state.cpLedger");
  cpLedger.forEach((rawEvent, index) => {
    const path = `state.cpLedger[${index}]`;
    const event = recordAt(rawEvent, path);
    integerAt(event.tp, `${path}.tp`);
    const eventTeam = stringAt(event.team, `${path}.team`);
    if (!teams.includes(eventTeam)) throw new SnapshotError(`快照字段 ${path}.team 不是本局阵营：${eventTeam}`);
    integerAt(event.delta, `${path}.delta`);
    oneOfAt(event.reason, CP_REASONS, `${path}.reason`);
  });

  const rng = recordAt(state.rng, "state.rng");
  nonEmptyStringAt(rng.seed, "state.rng.seed");
  integerAt(rng.drawn, "state.rng.drawn", 0);

  return state as unknown as GameState;
}

// ---------------------------------------------------------------------------
// 回放日志校验
// ---------------------------------------------------------------------------

function validateReplay(raw: unknown): ReplayLog {
  const replay = recordAt(raw, "replay");
  const seed = nonEmptyStringAt(replay.seed, "replay.seed");
  const edition = nonEmptyStringAt(replay.edition, "replay.edition");
  const stepsRaw = arrayAt(replay.steps, "replay.steps");
  const steps: ReplayStep[] = stepsRaw.map((rawStep, index) => {
    const path = `replay.steps[${index}]`;
    const step = recordAt(rawStep, path);
    const seq = integerAt(step.seq, `${path}.seq`, 0);
    if (seq !== index) {
      throw new SnapshotError(`快照字段 ${path}.seq=${seq} 应为 ${index}（步骤须连续编号）`);
    }
    const phase = oneOfAt(step.phase, PHASES, `${path}.phase`);
    const actorId = nonEmptyStringAt(step.actorId, `${path}.actorId`);
    const actionId = nonEmptyStringAt(step.actionId, `${path}.actionId`);
    const actionKind = oneOfAt(step.actionKind, ACTION_KINDS, `${path}.actionKind`);
    const rawCost = recordAt(step.cost, `${path}.cost`);
    const ap = numberAt(rawCost.ap, `${path}.cost.ap`);
    if (ap < 0) throw new SnapshotError(`快照字段 ${path}.cost.ap 不能为负`);
    const cost: { ap: number; cp?: number } = { ap };
    if ("cp" in rawCost && rawCost.cp !== undefined) {
      const cp = numberAt(rawCost.cp, `${path}.cost.cp`);
      if (cp < 0) throw new SnapshotError(`快照字段 ${path}.cost.cp 不能为负`);
      cost.cp = cp;
    }
    const rngDraws = integerAt(step.rngDraws, `${path}.rngDraws`, 0);
    let action: ActionSpec | undefined;
    if ("action" in step && step.action !== undefined && step.action !== null) {
      const checked = checkActionSpec(step.action);
      if (!checked.ok) throw new SnapshotError(`快照字段 ${path}.action 非法：${checked.error}`);
      const metaError = specMatchesStepMeta(checked.spec, { actionId, actionKind, actorId });
      if (metaError !== null) throw new SnapshotError(`快照字段 ${path}.action 与步骤头不符：${metaError}`);
      action = checked.spec;
    }
    return { seq, phase, actorId, actionId, actionKind, cost, rngDraws, ...(action ? { action } : {}) };
  });

  const rawWeights = recordAt(replay.llmWeights, "replay.llmWeights");
  const llmWeights: Record<number, Weights> = {};
  for (const [key, rawWeightsForTp] of Object.entries(rawWeights)) {
    if (!/^(0|[1-9]\d*)$/.test(key)) {
      throw new SnapshotError(`快照字段 replay.llmWeights 的键 ${key} 应为 TP 序号`);
    }
    const weightsPath = `replay.llmWeights.${key}`;
    const weightsRecord = recordAt(rawWeightsForTp, weightsPath);
    const weights: Weights = {};
    for (const [name, rawValue] of Object.entries(weightsRecord)) {
      weights[name] = numberAt(rawValue, `${weightsPath}.${name}`);
    }
    llmWeights[Number(key)] = weights;
  }

  return { seed, edition, steps, llmWeights };
}

function checkReplayAgainstState(state: GameState, replay: ReplayLog, expectedEdition: string): void {
  if (replay.edition !== expectedEdition) {
    throw new SnapshotError(
      `快照版本不符：回放版本是 ${replay.edition}，当前引擎是 ${expectedEdition}。拒绝恢复（N6）。`,
    );
  }
  if (replay.edition !== state.edition) {
    throw new SnapshotError(`快照不一致：回放版本 ${replay.edition} 与对局版本 ${state.edition} 不同`);
  }
  if (replay.seed !== state.rng.seed) {
    throw new SnapshotError(`快照不一致：回放种子 ${replay.seed} 与对局种子 ${state.rng.seed} 不同`);
  }
  const totalDraws = replay.steps.reduce((sum, step) => sum + step.rngDraws, 0);
  if (totalDraws !== state.rng.drawn) {
    throw new SnapshotError(
      `快照不一致：回放记录消耗随机数 ${totalDraws} 个，但对局状态已消耗 ${state.rng.drawn} 个`,
    );
  }
}

function checkReplayMetadata(replay: ReplayLog, expectedEdition: string): void {
  for (let index = 0; index < replay.steps.length; index++) {
    const step = replay.steps[index]!;
    if (step.action === undefined) {
      throw new SnapshotError(
        `快照字段 replay.steps[${index}].action 缺失：M7 起每一步都必须带可重建的动作参数`,
      );
    }
  }
  if (replay.edition !== expectedEdition) {
    throw new SnapshotError(`快照版本不符：回放版本是 ${replay.edition}，当前引擎是 ${expectedEdition}。`);
  }
}

// ---------------------------------------------------------------------------
// 导出 / 导入
// ---------------------------------------------------------------------------

/**
 * 导出会话快照（确定性 JSON）。要求：
 * - 回放与对局版本（N6）、种子、累计随机数消耗一致；
 * - 对局状态通过结构校验与 `auditState`（CP/VP 台账、终局结果）。
 */
export function exportSnapshot(
  state: GameState,
  replay: ReplayLog,
  params: RuleParams = KT3_PARAMS,
): string {
  if (replay.edition !== state.edition) {
    throw new SnapshotError(
      `回放版本 ${replay.edition} 与对局状态版本 ${state.edition} 不一致，拒绝导出快照（N6）`,
    );
  }
  const checkedState = validateState(state, state.edition);
  const checkedReplay = validateReplay(replay);
  checkReplayAgainstState(checkedState, checkedReplay, state.edition);
  checkReplayMetadata(checkedReplay, state.edition);
  const audit = auditState(checkedState, params);
  if (!audit.ok) {
    throw new SnapshotError(`对局状态台账/胜负校验失败，拒绝导出快照：${audit.errors.join("；")}`);
  }
  const payload = {
    format: SNAPSHOT_FORMAT,
    version: SNAPSHOT_VERSION,
    edition: checkedState.edition,
    stateHash: stateHash(checkedState),
    replayHash: hashJson(checkedReplay),
    state: canonicalize(checkedState),
    replay: canonicalize(checkedReplay),
  };
  return JSON.stringify(canonicalize(payload), null, 2);
}

/**
 * 导入会话快照并恢复对局。拒绝：
 * - 非法 JSON、结构不符、未知 format/version；
 * - 跨版本（edition 不等于 `expectedEdition`，N6）；
 * - 未重新计算指纹的篡改（`stateHash` / `replayHash` 不符）；
 * - 解码后的结构/类型不合法、回放日志不合法或与状态不一致；
 * - 台账/终局结果审计失败（`auditState`）。
 */
export function importSnapshot(
  raw: string,
  expectedEdition: string,
  params: RuleParams = KT3_PARAMS,
): RestoredSession {
  if (typeof raw !== "string") throw new SnapshotError("快照内容应为字符串");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new SnapshotError(`快照不是合法 JSON：${error instanceof Error ? error.message : String(error)}`);
  }
  const envelope = recordAt(parsed, "快照");
  if (envelope.format !== SNAPSHOT_FORMAT) {
    throw new SnapshotError(`快照格式标识不符：${String(envelope.format)}（应为 ${SNAPSHOT_FORMAT}）`);
  }
  if (envelope.version !== SNAPSHOT_VERSION) {
    throw new SnapshotError(`快照版本不受支持：${String(envelope.version)}（当前只支持 ${SNAPSHOT_VERSION}），拒绝恢复`);
  }
  const edition = nonEmptyStringAt(envelope.edition, "edition");
  if (edition !== expectedEdition) {
    throw new SnapshotError(
      `快照版本不符：快照是 ${edition}，当前引擎是 ${expectedEdition}。拒绝恢复（N6）。`,
    );
  }
  const declaredStateHash = nonEmptyStringAt(envelope.stateHash, "stateHash");
  if (!SHA256_HEX.test(declaredStateHash)) {
    throw new SnapshotError("快照字段 stateHash 应为 64 位小写十六进制 SHA-256");
  }
  const declaredReplayHash = nonEmptyStringAt(envelope.replayHash, "replayHash");
  if (!SHA256_HEX.test(declaredReplayHash)) {
    throw new SnapshotError("快照字段 replayHash 应为 64 位小写十六进制 SHA-256");
  }
  if (!("state" in envelope)) throw new SnapshotError("快照字段 state 缺失");
  if (!("replay" in envelope)) throw new SnapshotError("快照字段 replay 缺失");

  if (hashJson(envelope.state) !== declaredStateHash) {
    throw new SnapshotError("快照状态哈希不符：state 内容被篡改或损坏，拒绝恢复");
  }
  if (hashJson(envelope.replay) !== declaredReplayHash) {
    throw new SnapshotError("快照回放哈希不符：replay 内容被篡改或损坏，拒绝恢复");
  }

  const decodedState = decodeValue(envelope.state, "state");
  const state = validateState(decodedState, expectedEdition);
  const decodedReplay = decodeValue(envelope.replay, "replay");
  const replay = validateReplay(decodedReplay);

  // 解码后再次核对指纹，确保 Set 编解码与字段规整没有改变内容
  if (stateHash(state) !== declaredStateHash) {
    throw new SnapshotError("快照状态哈希不符：解码后状态指纹与声明不一致，拒绝恢复");
  }
  if (hashJson(replay) !== declaredReplayHash) {
    throw new SnapshotError("快照回放哈希不符：解码后回放指纹与声明不一致，拒绝恢复");
  }

  checkReplayAgainstState(state, replay, expectedEdition);
  checkReplayMetadata(replay, expectedEdition);
  const audit = auditState(state, params);
  if (!audit.ok) {
    throw new SnapshotError(`快照内容校验失败：${audit.errors.join("；")}`);
  }
  return { state, replay, stateHash: declaredStateHash };
}
