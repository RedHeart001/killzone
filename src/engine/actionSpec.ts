import {
  breach,
  charge,
  chooseDropZone,
  chooseInitiative,
  commandReRoll,
  counteract,
  dash,
  declineTiltingShields,
  deploy,
  endActivation,
  fallBack,
  fight,
  finishMove,
  firefightPloy,
  guard,
  hatchwayFight,
  infernalPact,
  initiateTransmission,
  onGuardInterrupt,
  onslaughtCharge,
  operateHatch,
  passCommandReroll,
  passGambit,
  reposition,
  rollInitiative,
  setOrder,
  shoot,
  skipCounteract,
  skipDevastatingOnslaught,
  skipGuard,
  skipUnendingBloodshed,
  skipWrathOfVengeance,
  spendCp,
  startDeployment,
  heroicLeaderCombatDoctrine,
  opticsAction,
  unleashDaemon,
  strategicGambit,
  useTiltingShields,
} from "./actions";
import { approvedOpsAction, checkApprovedOpsActionSpec } from "./approvedOps";
import { CHAPTER_TACTIC_IDS, isChapterTacticId } from "./chapterTactics";
import { BOARD_EDGES, type BoardEdge } from "./dropZone";
import { MARK_OF_CHAOS_KEYWORDS } from "./marks";
import type { RuleParams } from "./params";
import { getUniqueAbility, uniqueAction, type UniqueAbilityRegistry } from "./unique";
import { COMBAT_DOCTRINE_IDS } from "./types";
import type { Action, ActionKind, ActionSpec, Point, SpendCpReason } from "./types";

/** 回放/动作参数相关错误（replay 层抛出，与 SnapshotError 区分）。 */
export class ReplayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReplayError";
  }
}

/**
 * 动作参数的运行时校验与重建（M7，v4 §4.7）。
 *
 * ReplayStep 里保存的是可序列化的 `ActionSpec`（不是闭包 Action），
 * 因此既能从 JSON 读回，也能在重放时重建出与录制时等价的动作：
 * - 校验（checkActionSpec）只做形状检查，错误信息带字段路径；
 * - 重建（actionFromSpec）调用 actions.ts 里同一套动作工厂，保证重放与实战走同一入口；
 * - 跨版本（N6）在 replay/snapshot 层检查，不在本文件。
 *
 * `unique`（数据卡专属动作）自 Stage 21（§25）起纳入覆盖：spec 携带 `abilityId`
 * 与可选目标参数，重建时由 `uniqueAction` + 传入的能力注册表还原；不传注册表则明确拒绝。
 */

const SPEC_KINDS = [
  "reposition",
  "dash",
  "fall_back",
  "charge",
  "onslaught_charge",
  "finish_move",
  "deploy",
  "shoot",
  "fight",
  "operate_hatch",
  "breach",
  "initiate_transmission",
  "hatchway_fight",
  "on_guard_interrupt",
  "spend_cp",
  "activate",
  "choose_drop_zone",
  "choose_initiative",
  "strategic_gambit",
  "firefight_ploy",
  "infernal_pact",
  "guard",
  "end_activation",
  "counteract",
  "skip_guard",
  "skip_unending_bloodshed",
  "command_re_roll",
  "pass_command_reroll",
  "skip_wrath_of_vengeance",
  "use_tilting_shields",
  "decline_tilting_shields",
  "optics",
  "unleash_daemon",
  "heroic_leader_combat_doctrine",
  "skip_counteract",
  "skip_devastating_onslaught",
  "pass_gambit",
  "start_deployment",
  "roll_initiative",
  "unique",
] as const;

type SpecKind = (typeof SPEC_KINDS)[number];

const SPEND_CP_REASONS: readonly SpendCpReason[] = [
  "strategic_gambit",
  "firefight_ploy",
  "command_re_roll",
  "mission_action",
];
const ON_GUARD_VARIANTS = ["shoot", "fight", "hatchway_fight"] as const;
const ORDERS = ["engage", "conceal"] as const;

export type ActionSpecCheck = { ok: true; spec: ActionSpec } | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

class SpecChecker {
  error: string | null = null;

  fail(message: string): void {
    if (this.error === null) this.error = message;
  }

  nonEmptyString(value: unknown, path: string): string {
    if (typeof value !== "string" || value.trim() === "") {
      this.fail(`${path} 应为非空字符串（收到 ${String(value)}）`);
      return "";
    }
    return value;
  }

  optionalNonEmptyString(value: unknown, path: string): string | undefined {
    if (value === undefined) return undefined;
    return this.nonEmptyString(value, path);
  }

  finiteNumber(value: unknown, path: string): number {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      this.fail(`${path} 应为有限数值（收到 ${String(value)}）`);
      return 0;
    }
    return value;
  }

  integer(value: unknown, path: string, min = 0): number {
    if (typeof value !== "number" || !Number.isInteger(value)) {
      this.fail(`${path} 应为整数（收到 ${String(value)}）`);
      return 0;
    }
    if (value < min) {
      this.fail(`${path} 不能小于 ${min}（收到 ${value}）`);
      return min;
    }
    return value;
  }

  oneOf<T extends string>(value: unknown, allowed: readonly T[], path: string): T | undefined {
    if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
      this.fail(`${path} 取值非法：${String(value)}（允许 ${allowed.join(" / ")}）`);
      return undefined;
    }
    return value as T;
  }

  point(value: unknown, path: string): Point {
    if (!isRecord(value)) {
      this.fail(`${path} 应为坐标对象 {x, y}`);
      return { x: 0, y: 0 };
    }
    return {
      x: this.finiteNumber(value.x, `${path}.x`),
      y: this.finiteNumber(value.y, `${path}.y`),
    };
  }

  optionalStringArray(value: unknown, path: string): string[] | undefined {
    if (value === undefined) return undefined;
    if (!Array.isArray(value)) {
      this.fail(`${path} 应为字符串数组`);
      return undefined;
    }
    const out: string[] = [];
    value.forEach((item, index) => out.push(this.nonEmptyString(item, `${path}[${index}]`)));
    return out;
  }

  optionalHatch(
    value: unknown,
    path: string,
  ): { accessPointId: string; waypoint: Point } | undefined {
    if (value === undefined) return undefined;
    if (!isRecord(value)) {
      this.fail(`${path} 应为对象 {accessPointId, waypoint}`);
      return undefined;
    }
    return {
      accessPointId: this.nonEmptyString(value.accessPointId, `${path}.accessPointId`),
      waypoint: this.point(value.waypoint, `${path}.waypoint`),
    };
  }
}

/**
 * 校验来自 JSON / 快照的 ActionSpec 形状。
 * 不做局面合法性检查（那是 commit/引擎闸门的事）。
 */
export function checkActionSpec(raw: unknown): ActionSpecCheck {
  if (!isRecord(raw)) return { ok: false, error: "动作参数应为对象" };
  if (raw.kind === "approved_ops") return checkApprovedOpsActionSpec(raw);
  const c = new SpecChecker();
  const kind = c.oneOf(raw.kind, SPEC_KINDS, "action.kind") as SpecKind | undefined;
  const id = c.nonEmptyString(raw.id, "action.id");
  const actorId = c.nonEmptyString(raw.actorId, "action.actorId");
  if (kind === undefined) return { ok: false, error: c.error ?? "动作参数 kind 非法" };

  let spec: Record<string, unknown> = { id, kind, actorId };

  switch (kind) {
    case "reposition":
    case "dash": {
      const to = c.point(raw.to, "action.to");
      const teleport = raw.teleport === undefined ? undefined : raw.teleport;
      if (teleport !== undefined && teleport !== true) {
        c.fail("action.teleport 只能缺省或为 true");
      }
      const hatch = c.optionalHatch(raw.hatch, "action.hatch");
      if (teleport === true && hatch !== undefined) {
        c.fail("action 不能同时带 teleport 与 hatch");
      }
      spec = {
        ...spec,
        to,
        ...(teleport === true ? { teleport: true } : {}),
        ...(hatch !== undefined ? { hatch } : {}),
      };
      break;
    }
    case "fall_back":
    case "charge": {
      const to = c.point(raw.to, "action.to");
      const teleport = raw.teleport === undefined ? undefined : raw.teleport;
      if (teleport !== undefined && teleport !== true) {
        c.fail("action.teleport 只能缺省或为 true");
      }
      if (raw.hatch !== undefined) c.fail(`action.${kind} 不支持 hatch`);
      spec = { ...spec, to, ...(teleport === true ? { teleport: true } : {}) };
      break;
    }
    case "onslaught_charge": {
      const allowed = new Set(["id", "kind", "actorId", "targetId", "to", "teleport"]);
      for (const key of Object.keys(raw)) {
        if (!allowed.has(key)) c.fail(`action.onslaught_charge 含未知字段 ${key}`);
      }
      const targetId = c.nonEmptyString(raw.targetId, "action.targetId");
      const to = c.point(raw.to, "action.to");
      const teleport = raw.teleport === undefined ? undefined : raw.teleport;
      if (teleport !== undefined && teleport !== true) {
        c.fail("action.teleport 只能缺省或为 true");
      }
      spec = {
        ...spec,
        targetId,
        to,
        ...(teleport === true ? { teleport: true } : {}),
      };
      break;
    }
    case "skip_devastating_onslaught": {
      for (const key of Object.keys(raw)) {
        if (key !== "id" && key !== "kind" && key !== "actorId") {
          c.fail(`action.skip_devastating_onslaught 只允许带 { id, kind, actorId }（含多余字段 ${key}）`);
        }
      }
      break;
    }
    case "finish_move":
    case "deploy": {
      spec = { ...spec, to: c.point(raw.to, "action.to") };
      break;
    }
    case "shoot": {
      const targetId = c.nonEmptyString(raw.targetId, "action.targetId");
      const weaponId = c.optionalNonEmptyString(raw.weaponId, "action.weaponId");
      const secondaryTargetIds = c.optionalStringArray(
        raw.secondaryTargetIds,
        "action.secondaryTargetIds",
      );
      const malignantAura = raw.malignantAura === undefined ? undefined : raw.malignantAura;
      if (malignantAura !== undefined && malignantAura !== true) {
        c.fail("action.malignantAura 只能缺省或为 true");
      }
      const auspex = raw.auspex === undefined ? undefined : raw.auspex;
      if (auspex !== undefined && auspex !== true) {
        c.fail("action.auspex 只能缺省或为 true");
      }
      spec = {
        ...spec,
        targetId,
        ...(weaponId !== undefined ? { weaponId } : {}),
        ...(secondaryTargetIds !== undefined && secondaryTargetIds.length > 0
          ? { secondaryTargetIds }
          : {}),
        ...(malignantAura === true ? { malignantAura: true } : {}),
        ...(auspex === true ? { auspex: true } : {}),
      };
      break;
    }
    case "fight": {
      const targetId = c.nonEmptyString(raw.targetId, "action.targetId");
      const weaponId = c.optionalNonEmptyString(raw.weaponId, "action.weaponId");
      const defenderWeaponId = c.optionalNonEmptyString(
        raw.defenderWeaponId,
        "action.defenderWeaponId",
      );
      const shockAssault = raw.shockAssault === undefined ? undefined : raw.shockAssault;
      if (shockAssault !== undefined && shockAssault !== true) {
        c.fail("action.shockAssault 只能缺省或为 true");
      }
      spec = {
        ...spec,
        targetId,
        ...(weaponId !== undefined ? { weaponId } : {}),
        ...(defenderWeaponId !== undefined ? { defenderWeaponId } : {}),
        ...(shockAssault === true ? { shockAssault: true } : {}),
      };
      break;
    }
    case "operate_hatch":
    case "breach": {
      spec = { ...spec, accessPointId: c.nonEmptyString(raw.accessPointId, "action.accessPointId") };
      break;
    }
    case "initiate_transmission": {
      spec = { ...spec, objectiveId: c.nonEmptyString(raw.objectiveId, "action.objectiveId") };
      break;
    }
    case "hatchway_fight": {
      const accessPointId = c.nonEmptyString(raw.accessPointId, "action.accessPointId");
      const targetId = c.nonEmptyString(raw.targetId, "action.targetId");
      const weaponId = c.optionalNonEmptyString(raw.weaponId, "action.weaponId");
      const defenderWeaponId = c.optionalNonEmptyString(
        raw.defenderWeaponId,
        "action.defenderWeaponId",
      );
      spec = {
        ...spec,
        accessPointId,
        targetId,
        ...(weaponId !== undefined ? { weaponId } : {}),
        ...(defenderWeaponId !== undefined ? { defenderWeaponId } : {}),
      };
      break;
    }
    case "on_guard_interrupt": {
      const variant = c.oneOf(raw.variant, ON_GUARD_VARIANTS, "action.variant");
      const targetId = c.nonEmptyString(raw.targetId, "action.targetId");
      const accessPointId = c.optionalNonEmptyString(raw.accessPointId, "action.accessPointId");
      if (variant === "hatchway_fight" && accessPointId === undefined) {
        c.fail("action: hatchway_fight 变体必须带 accessPointId");
      }
      const weaponId = c.optionalNonEmptyString(raw.weaponId, "action.weaponId");
      const secondaryTargetIds = c.optionalStringArray(
        raw.secondaryTargetIds,
        "action.secondaryTargetIds",
      );
      if (secondaryTargetIds !== undefined && variant !== "shoot") {
        c.fail("action.secondaryTargetIds 仅 shoot 变体可用");
      }
      const defenderWeaponId = c.optionalNonEmptyString(
        raw.defenderWeaponId,
        "action.defenderWeaponId",
      );
      spec = {
        ...spec,
        variant: variant ?? "shoot",
        targetId,
        ...(accessPointId !== undefined ? { accessPointId } : {}),
        ...(weaponId !== undefined ? { weaponId } : {}),
        ...(secondaryTargetIds !== undefined && secondaryTargetIds.length > 0
          ? { secondaryTargetIds }
          : {}),
        ...(defenderWeaponId !== undefined ? { defenderWeaponId } : {}),
      };
      break;
    }
    case "spend_cp": {
      const cpCost = c.integer(raw.cpCost, "action.cpCost", 0);
      const diceCount = c.integer(raw.diceCount, "action.diceCount", 0);
      const reason = c.oneOf(raw.reason, SPEND_CP_REASONS, "action.reason");
      spec = { ...spec, cpCost, diceCount, reason: reason ?? "firefight_ploy" };
      break;
    }
    case "activate": {
      const order = c.oneOf(raw.order, ORDERS, "action.order");
      spec = { ...spec, order: order ?? "conceal" };
      break;
    }
    case "choose_drop_zone": {
      const edge = c.oneOf(raw.edge, BOARD_EDGES, "action.edge");
      spec = { ...spec, edge: edge ?? "top" };
      break;
    }
    case "choose_initiative": {
      spec = { ...spec, chosenTeam: c.nonEmptyString(raw.chosenTeam, "action.chosenTeam") };
      break;
    }
    case "strategic_gambit": {
      const ployId = c.nonEmptyString(raw.ployId, "action.ployId");
      const doctrine =
        raw.doctrine === undefined
          ? undefined
          : c.oneOf(raw.doctrine, COMBAT_DOCTRINE_IDS, "action.doctrine");
      const tacticFrom = c.optionalNonEmptyString(raw.tacticFrom, "action.tacticFrom");
      const tacticTo = c.optionalNonEmptyString(raw.tacticTo, "action.tacticTo");
      if (doctrine !== undefined && ployId !== "combat_doctrine") {
        c.fail("action.doctrine 仅 combat_doctrine 可用");
      }
      if ((tacticFrom !== undefined || tacticTo !== undefined) && ployId !== "adaptive_tactics") {
        c.fail("action.tacticFrom / action.tacticTo 仅 adaptive_tactics 可用");
      }
      if (ployId === "adaptive_tactics") {
        if (tacticFrom === undefined || tacticTo === undefined) {
          c.fail("adaptive_tactics 需要同时提供 action.tacticFrom 与 action.tacticTo");
        } else {
          if (!isChapterTacticId(tacticFrom)) {
            c.fail(`action.tacticFrom 非法 Chapter Tactic：${String(tacticFrom)}`);
          }
          if (!isChapterTacticId(tacticTo)) {
            c.fail(`action.tacticTo 非法 Chapter Tactic：${String(tacticTo)}`);
          }
          if (tacticFrom === tacticTo) {
            c.fail("action.tacticFrom 与 action.tacticTo 不能相同");
          }
          if (!CHAPTER_TACTIC_IDS.includes(tacticFrom as never)) {
            c.fail(`action.tacticFrom 非法 Chapter Tactic：${String(tacticFrom)}`);
          }
        }
      }
      spec = {
        ...spec,
        ployId,
        ...(doctrine !== undefined ? { doctrine } : {}),
        ...(tacticFrom !== undefined ? { tacticFrom } : {}),
        ...(tacticTo !== undefined ? { tacticTo } : {}),
      };
      break;
    }
    case "firefight_ploy": {
      const ployId = c.nonEmptyString(raw.ployId, "action.ployId");
      const targetId = c.optionalNonEmptyString(raw.targetId, "action.targetId");
      const success =
        raw.success === undefined
          ? undefined
          : c.oneOf(raw.success, ["normal", "critical"] as const, "action.success");
      if (success !== undefined && ployId !== "unending_bloodshed") {
        c.fail("action.success 仅 unending_bloodshed 可用");
      }
      const doctrine =
        raw.doctrine === undefined
          ? undefined
          : c.oneOf(raw.doctrine, COMBAT_DOCTRINE_IDS, "action.doctrine");
      if (doctrine !== undefined && ployId !== "adjust_doctrine") {
        c.fail("action.doctrine 仅 adjust_doctrine 可用");
      }
      spec = {
        ...spec,
        ployId,
        ...(targetId !== undefined ? { targetId } : {}),
        ...(success !== undefined ? { success } : {}),
        ...(doctrine !== undefined ? { doctrine } : {}),
      };
      break;
    }
    case "infernal_pact": {
      const mark = c.oneOf(raw.mark, MARK_OF_CHAOS_KEYWORDS, "action.mark");
      spec = { ...spec, mark: mark ?? "KHORNE" };
      break;
    }
    case "unique": {
      const abilityId = c.nonEmptyString(raw.abilityId, "action.abilityId");
      const targetId = c.optionalNonEmptyString(raw.targetId, "action.targetId");
      const hasTo = raw.to !== undefined;
      const to = hasTo ? c.point(raw.to, "action.to") : undefined;
      spec = {
        ...spec,
        abilityId,
        ...(targetId !== undefined ? { targetId } : {}),
        ...(to !== undefined ? { to } : {}),
      };
      break;
    }
    case "command_re_roll": {
      const pool = c.oneOf(raw.pool, ["attack", "defence"] as const, "action.pool");
      const dieIndex = c.integer(raw.dieIndex, "action.dieIndex", 0);
      spec = { ...spec, pool: pool ?? "attack", dieIndex };
      break;
    }
    case "heroic_leader_combat_doctrine": {
      const doctrine = c.oneOf(raw.doctrine, COMBAT_DOCTRINE_IDS, "action.doctrine");
      spec = { ...spec, doctrine: doctrine ?? "devastator" };
      break;
    }
    case "optics":
    case "unleash_daemon":
    case "guard":
    case "end_activation":
    case "counteract":
    case "skip_guard":
    case "skip_unending_bloodshed":
    case "pass_command_reroll":
    case "skip_wrath_of_vengeance":
    case "use_tilting_shields":
    case "decline_tilting_shields":
    case "skip_counteract":
    case "pass_gambit":
    case "start_deployment":
    case "roll_initiative": {
      break;
    }
  }

  if (c.error !== null) return { ok: false, error: c.error };
  return { ok: true, spec: spec as unknown as ActionSpec };
}

export interface ActionFromSpecOptions {
  /**
   * 数据卡专属动作（`unique`）的能力注册表（§25）。
   * 不传时按生产空注册表处理 ⇒ 含 `unique` 的日志会被明确拒绝（不静默跳过）。
   */
  uniqueAbilities?: UniqueAbilityRegistry;
}

/**
 * 从 ActionSpec 重建可提交动作（调用同一套动作工厂）。
 * 调用前应已通过 checkActionSpec；未通过则抛 ReplayError。
 */
export function actionFromSpec(
  raw: unknown,
  params: RuleParams,
  options: ActionFromSpecOptions = {},
): Action {
  const checked = checkActionSpec(raw);
  if (!checked.ok) throw new ReplayError(`动作参数非法：${checked.error}`);
  const spec = checked.spec;
  if (spec.kind === "approved_ops") return approvedOpsAction(spec, params);
  switch (spec.kind) {
    case "reposition": {
      const opts = {
        ...(spec.teleport ? { teleport: true } : {}),
        ...(spec.hatch ? { hatch: spec.hatch } : {}),
      };
      return reposition(spec.actorId, spec.to, params, spec.id, opts);
    }
    case "dash": {
      const opts = {
        ...(spec.teleport ? { teleport: true } : {}),
        ...(spec.hatch ? { hatch: spec.hatch } : {}),
      };
      return dash(spec.actorId, spec.to, params, spec.id, opts);
    }
    case "fall_back":
      return fallBack(spec.actorId, spec.to, params, spec.id, spec.teleport ? { teleport: true } : {});
    case "charge":
      return charge(spec.actorId, spec.to, params, spec.id, spec.teleport ? { teleport: true } : {});
    case "onslaught_charge":
      return onslaughtCharge(spec.actorId, spec.targetId, spec.to, params, spec.id, {
        ...(spec.teleport ? { teleport: true } : {}),
      });
    case "skip_devastating_onslaught":
      return skipDevastatingOnslaught(spec.actorId, spec.id);
    case "finish_move":
      return finishMove(spec.actorId, spec.to, spec.id);
    case "deploy":
      return deploy(spec.actorId, spec.to, spec.id);
    case "shoot":
      return shoot(spec.actorId, spec.targetId, params, spec.id, {
        ...(spec.weaponId !== undefined ? { weaponId: spec.weaponId } : {}),
        ...(spec.secondaryTargetIds !== undefined
          ? { secondaryTargetIds: spec.secondaryTargetIds }
          : {}),
        ...(spec.malignantAura === true ? { malignantAura: true } : {}),
        ...(spec.auspex === true ? { auspex: true } : {}),
      });
    case "fight":
      return fight(spec.actorId, spec.targetId, params, spec.id, {
        ...(spec.weaponId !== undefined ? { weaponId: spec.weaponId } : {}),
        ...(spec.defenderWeaponId !== undefined ? { defenderWeaponId: spec.defenderWeaponId } : {}),
        ...(spec.shockAssault === true ? { shockAssault: true } : {}),
      });
    case "operate_hatch":
      return operateHatch(spec.actorId, spec.accessPointId, params, spec.id);
    case "breach":
      return breach(spec.actorId, spec.accessPointId, params, spec.id);
    case "initiate_transmission":
      return initiateTransmission(spec.actorId, spec.objectiveId, params, spec.id);
    case "hatchway_fight":
      return hatchwayFight(spec.actorId, spec.accessPointId, spec.targetId, params, spec.id, {
        ...(spec.weaponId !== undefined ? { weaponId: spec.weaponId } : {}),
        ...(spec.defenderWeaponId !== undefined ? { defenderWeaponId: spec.defenderWeaponId } : {}),
      });
    case "on_guard_interrupt":
      return onGuardInterrupt(
        spec.actorId,
        {
          kind: spec.variant,
          targetId: spec.targetId,
          ...(spec.accessPointId !== undefined ? { accessPointId: spec.accessPointId } : {}),
          ...(spec.weaponId !== undefined ? { weaponId: spec.weaponId } : {}),
          ...(spec.secondaryTargetIds !== undefined
            ? { secondaryTargetIds: spec.secondaryTargetIds }
            : {}),
          ...(spec.defenderWeaponId !== undefined
            ? { defenderWeaponId: spec.defenderWeaponId }
            : {}),
        },
        params,
        spec.id,
      );
    case "spend_cp":
      return spendCp(spec.actorId, params, spec.cpCost, spec.diceCount, spec.reason, spec.id);
    case "activate":
      return setOrder(spec.actorId, spec.order, spec.id);
    case "choose_drop_zone":
      return chooseDropZone(spec.actorId, spec.edge as BoardEdge, params, spec.id);
    case "choose_initiative":
      return chooseInitiative(spec.actorId, spec.chosenTeam, params, spec.id);
    case "strategic_gambit":
      return strategicGambit(spec.actorId, spec.ployId, params, {
        id: spec.id,
        ...(spec.doctrine !== undefined ? { doctrine: spec.doctrine } : {}),
        ...(spec.tacticFrom !== undefined ? { tacticFrom: spec.tacticFrom } : {}),
        ...(spec.tacticTo !== undefined ? { tacticTo: spec.tacticTo } : {}),
      });
    case "firefight_ploy":
      return firefightPloy(
        spec.actorId,
        spec.ployId,
        params,
        spec.id,
        {
          ...(spec.targetId !== undefined ? { targetId: spec.targetId } : {}),
          ...(spec.success !== undefined ? { success: spec.success } : {}),
          ...(spec.doctrine !== undefined ? { doctrine: spec.doctrine } : {}),
        },
      );
    case "infernal_pact":
      return infernalPact(spec.actorId, spec.mark, spec.id);
    case "guard":
      return guard(spec.actorId, params, spec.id);
    case "end_activation":
      return endActivation(spec.actorId, spec.id);
    case "counteract":
      return counteract(spec.actorId, spec.id);
    case "skip_guard":
      return skipGuard(spec.actorId, spec.id);
    case "skip_unending_bloodshed":
      return skipUnendingBloodshed(spec.actorId, spec.id);
    case "command_re_roll":
      return commandReRoll(spec.actorId, params, spec.pool, spec.dieIndex, spec.id);
    case "pass_command_reroll":
      return passCommandReroll(spec.actorId, spec.id);
    case "skip_wrath_of_vengeance":
      return skipWrathOfVengeance(spec.actorId, spec.id);
    case "optics":
      return opticsAction(spec.actorId, spec.id);
    case "unleash_daemon":
      return unleashDaemon(spec.actorId, spec.id);
    case "heroic_leader_combat_doctrine":
      return heroicLeaderCombatDoctrine(spec.actorId, spec.doctrine, params, spec.id);
    case "use_tilting_shields":
      return useTiltingShields(spec.actorId, spec.id);
    case "decline_tilting_shields":
      return declineTiltingShields(spec.actorId, spec.id);
    case "skip_counteract":
      return skipCounteract(spec.actorId, spec.id);
    case "pass_gambit":
      return passGambit(spec.actorId, spec.id);
    case "start_deployment":
      return startDeployment(params, spec.id);
    case "roll_initiative":
      return rollInitiative(spec.id);
    case "unique": {
      const registry = options.uniqueAbilities;
      if (!registry) {
        throw new ReplayError(
          `数据卡专属动作 ${spec.abilityId} 需要能力注册表才能重建；` +
            `当前未提供（生产注册表为空，本地官方 PDF 无数据卡专属动作数值，§12/§25）`,
        );
      }
      const definition = getUniqueAbility(spec.abilityId, registry);
      if (!definition) {
        throw new ReplayError(
          `未注册的数据卡能力 ${spec.abilityId}（注册表内：${Object.keys(registry).join(", ") || "空"}）`,
        );
      }
      if (definition.target === "operative" && spec.targetId === undefined) {
        throw new ReplayError(`数据卡能力 ${spec.abilityId} 需要目标干员（targetId 缺失）`);
      }
      if (definition.target === "point" && spec.to === undefined) {
        throw new ReplayError(`数据卡能力 ${spec.abilityId} 需要落点（to 缺失）`);
      }
      return uniqueAction(
        spec.actorId,
        spec.abilityId,
        {
          ...(spec.targetId !== undefined ? { targetId: spec.targetId } : {}),
          ...(spec.to !== undefined ? { to: spec.to } : {}),
        },
        registry,
        spec.id,
      );
    }
  }
}

/** 与步骤元数据比对，防止 action 载荷与步骤头（actionId/kind/actorId）被拆开篡改。 */
export function specMatchesStepMeta(
  spec: ActionSpec,
  meta: { actionId: string; actionKind: ActionKind; actorId: string },
): string | null {
  if (spec.id !== meta.actionId) {
    return `动作参数 id=${spec.id} 与步骤 actionId=${meta.actionId} 不符`;
  }
  if (spec.kind !== meta.actionKind) {
    return `动作参数 kind=${spec.kind} 与步骤 actionKind=${meta.actionKind} 不符`;
  }
  if (spec.actorId !== meta.actorId) {
    return `动作参数 actorId=${spec.actorId} 与步骤 actorId=${meta.actorId} 不符`;
  }
  return null;
}
