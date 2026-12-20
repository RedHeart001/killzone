import type {
  MissionActionRuntime,
  MissionReadyStepEffect,
  MissionRuntimeRules,
  MissionVpConditionKind,
  ObjectiveState,
  Point,
  TerrainFeature,
  TeamId,
} from "../engine/types";
import type { RuleParams } from "../engine/params";

/**
 * 任务包数据模型（M9：数据扩充的另一半，§24）。
 *
 * 与 TeamDefinition（§20）对称：**任务包由数据描述，引擎不内置任何具体任务**。
 * 加一个任务包 = 提供一份通过 `validateMissionDefinition` 校验的 `MissionDefinition`
 * 并用 `createMissionGame` 开局，不改引擎代码。
 *
 * 纪律：
 * - 本文件只有 schema 与完整性校验，**不引入任何规则取值**；
 * - 本地免费 PDF（[KA] / [TW]）只有地形页、没有任务图 / objective / VP 计分 / 部署区坐标
 *   （§12），因此**不内置任何真实任务数据**；测试使用合成任务包验证数据驱动路径；
 * - 任务定义只在开局时翻译成既有 `GameState` 字段（`mode: "mission"`、`dropZones`、
 *   `objectives`、`terrain`），**GameState 不新增字段** ⇒ 旧回放与状态哈希不变（§24）。
 */

export interface MissionObjectiveDef {
  id: string;
  kind: "primary" | "secondary";
  /** 控制区多边形（英寸坐标，至少 3 点）。 */
  zone: readonly Point[];
  /** 规则出处（如 "[XX] p.1"，人工转译时必须给出）。 */
  source?: string;
}

export interface MissionDropZoneDef {
  /** 该部署区所属的阵营槽位（"alpha" | "beta"，对应 Roster 的阵营位）。 */
  slot: TeamId;
  /** 部署区多边形（英寸坐标，至少 3 点）。 */
  polygon: readonly Point[];
}

/** 任务地形：沿用引擎既有 TerrainFeature 形状（Blocking/Heavy/Accessible/...）。 */
export interface MissionTerrainDef extends TerrainFeature {}

export type MissionVpConditionDef =
  | { kind: "controls_any_transmitting" }
  | { kind: "controls_more_transmitting_than_enemy" };

export interface MissionVpRuleDef {
  id: string;
  condition: MissionVpConditionDef;
  /** 满足条件时结算的 VP（正整数）。 */
  vp: number;
  /** 规则出处（官方 PDF 页码）。 */
  source: string;
}

export interface MissionActionDef {
  id: string;
  name: string;
  /** AP 费用（官方卡面，如 Hivestorm 1AP）。 */
  ap: number;
  /** 禁止执行的 TP 列表（空数组 = 无 TP 限制）。 */
  forbiddenTurningPoints: readonly number[];
  /** 处于敌方 control range 内时不能执行。 */
  forbiddenInEnemyControlRange: boolean;
  /** 动作效果（当前登记 Hivestorm 的 transmitting 效果，由 initiate_transmission 动作写入）。 */
  effect: "objective_transmitting_until_next_tp";
  source: string;
}

export type MissionTurningPointRuleDef =
  | {
      tp: number;
      kind: "move_stat_modifier";
      deltaIn: number;
      duration: "until_end_of_tp";
      source: string;
    }
  | {
      tp: number;
      kind: "support_distance_modifier";
      deltaIn: number;
      nonCumulativeWith: readonly string[];
      source: string;
    }
  | { tp: number; kind: "no_extra_rule"; source: string }
  | {
      tp: number;
      kind: "ready_step_damage";
      dice: "D3+1";
      condition: "no_intervening_heavy_terrain_to_massif_ballistus_edge";
      source: string;
    }
  | {
      tp: number;
      kind: "shockwave_token";
      condition: "no_intervening_light_or_heavy_terrain_to_massif_ballistus_edge";
      blocksActivationUntilFriendlyWithoutTokenExpended: boolean;
      removedWhenOperativeWithTokenExpended: boolean;
      source: string;
    }
  | {
      tp: number;
      kind: "dash_stumble";
      dice: "D6";
      onRoll: number;
      maxMoveIn: number;
      source: string;
    };

export interface MissionSetupRuleDef {
  kind: "random_massif_ballistus_edge";
  when: "set_up_the_battle";
  pool: "neutral_killzone_edge";
  source: string;
}

/**
 * 任务包的结构化规则数据（官方文本可核对部分）。
 * 可由引擎消费的字段经 `missionRulesToRuntime` 翻译进 `GameState.missionRules`；
 * 其余元数据/未接引擎的项留在数据层并在 rules-notes 里显式列缺口（§32/§37）。
 */
export interface MissionRulesDef {
  /** 从第几个 TP 的结束开始结算 VP（"At the end of each turning point after the first" ⇒ 2）。 */
  vpFromTp: number;
  vpRules: readonly MissionVpRuleDef[];
  missionActions?: readonly MissionActionDef[];
  turningPointRules?: readonly MissionTurningPointRuleDef[];
  setupRules?: readonly MissionSetupRuleDef[];
  /** 战斗在几个 TP 后结束（"The battle ends after four turning points have been completed" ⇒ 4）。 */
  battleEndsAfterTp?: number;
  /** 规则出处（官方 PDF 页码）。 */
  source: string;
  note?: string;
}

export interface MissionDefinition {
  id: string;
  name: string;
  /**
   * 部署区：必须恰好覆盖 alpha 与 beta 两个槽位（各一个多边形）。
   * 任务对局不走 `choose_drop_zone`（[LR] p.1：部署区由任务给定）。
   */
  dropZones: readonly MissionDropZoneDef[];
  objectives: readonly MissionObjectiveDef[];
  terrain: readonly MissionTerrainDef[];
  /** 结构化任务规则（可选；Hivestorm 官方规则见 `data/missions/hivestorm.ts`）。 */
  rules?: MissionRulesDef;
  /** 规则出处（整个任务包的官方页码；本地免费 PDF 无任务数据，合成测试包用 "synthetic"）。 */
  source: string;
  /** 说明/缺口注记（可选，写进 rules-notes 时对齐）。 */
  note?: string;
}

export type MissionRegistry = Readonly<Record<string, MissionDefinition>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPoint(value: unknown): value is Point {
  if (!isRecord(value)) return false;
  const { x, y } = value as { x?: unknown; y?: unknown };
  return typeof x === "number" && Number.isFinite(x) && typeof y === "number" && Number.isFinite(y);
}

function pointListErrors(list: unknown, where: string, minPoints: number): string[] {
  if (!Array.isArray(list)) return [`${where} 应为坐标数组`];
  if (list.length < minPoints) return [`${where} 至少需要 ${minPoints} 个点，收到 ${list.length}`];
  const errors: string[] = [];
  list.forEach((p, index) => {
    if (!isPoint(p)) errors.push(`${where}[${index}] 应为有限数值坐标 {x, y}`);
  });
  return errors;
}

const TERRAIN_KIND_SET = new Set([
  "blocking",
  "heavy",
  "light",
  "accessible",
  "ceiling",
  "vantage",
  "exposed",
  "insignificant",
]);

const MISSION_VP_CONDITION_KINDS: readonly MissionVpConditionKind[] = [
  "controls_any_transmitting",
  "controls_more_transmitting_than_enemy",
];
const MISSION_ACTION_EFFECTS = ["objective_transmitting_until_next_tp"] as const;
const TURNING_POINT_RULE_KINDS = [
  "move_stat_modifier",
  "support_distance_modifier",
  "no_extra_rule",
  "ready_step_damage",
  "shockwave_token",
  "dash_stumble",
] as const;
const SETUP_RULE_KINDS = ["random_massif_ballistus_edge"] as const;

function isNonEmptyText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function checkSource(value: unknown, where: string, errors: string[]): void {
  if (!isNonEmptyText(value)) errors.push(`${where} 缺少 source（规则出处）`);
}

function validateMissionRules(rules: unknown, missionId: string): string[] {
  const errors: string[] = [];
  const where = `任务 ${missionId} 的 rules`;
  if (!isRecord(rules)) return [`${where} 应为对象`];
  checkSource(rules.source, where, errors);
  if (!isPositiveInteger(rules.vpFromTp)) {
    errors.push(`${where}.vpFromTp 应为正整数（收到 ${String(rules.vpFromTp)}）`);
  }
  if (rules.battleEndsAfterTp !== undefined && !isPositiveInteger(rules.battleEndsAfterTp)) {
    errors.push(`${where}.battleEndsAfterTp 应为正整数（收到 ${String(rules.battleEndsAfterTp)}）`);
  }
  if (rules.note !== undefined && typeof rules.note !== "string") {
    errors.push(`${where}.note 应为字符串`);
  }

  if (!Array.isArray(rules.vpRules)) {
    errors.push(`${where}.vpRules 应为数组`);
  } else {
    const seenIds = new Set<string>();
    rules.vpRules.forEach((rule, index) => {
      const rulePath = `${where}.vpRules[${index}]`;
      if (!isRecord(rule)) {
        errors.push(`${rulePath} 不是对象`);
        return;
      }
      if (!isNonEmptyText(rule.id)) errors.push(`${rulePath} 缺少 id`);
      else if (seenIds.has(rule.id)) errors.push(`${rulePath} 的 id 重复：${rule.id}`);
      else seenIds.add(rule.id);
      const condition = isRecord(rule.condition) ? rule.condition.kind : undefined;
      if (
        typeof condition !== "string" ||
        !(MISSION_VP_CONDITION_KINDS as readonly string[]).includes(condition)
      ) {
        errors.push(`${rulePath}.condition.kind 非法：${String(condition)}`);
      }
      if (!isPositiveInteger(rule.vp)) {
        errors.push(`${rulePath}.vp 应为正整数（收到 ${String(rule.vp)}）`);
      }
      checkSource(rule.source, rulePath, errors);
    });
  }

  if (rules.missionActions !== undefined) {
    if (!Array.isArray(rules.missionActions)) {
      errors.push(`${where}.missionActions 应为数组`);
    } else {
      const seenIds = new Set<string>();
      rules.missionActions.forEach((action, index) => {
        const actionPath = `${where}.missionActions[${index}]`;
        if (!isRecord(action)) {
          errors.push(`${actionPath} 不是对象`);
          return;
        }
        if (!isNonEmptyText(action.id)) errors.push(`${actionPath} 缺少 id`);
        else if (seenIds.has(action.id)) errors.push(`${actionPath} 的 id 重复：${action.id}`);
        else seenIds.add(action.id);
        if (!isNonEmptyText(action.name)) errors.push(`${actionPath} 缺少 name`);
        if (!isNonNegativeInteger(action.ap)) {
          errors.push(`${actionPath}.ap 应为非负整数（收到 ${String(action.ap)}）`);
        }
        if (!Array.isArray(action.forbiddenTurningPoints)) {
          errors.push(`${actionPath}.forbiddenTurningPoints 应为数组`);
        } else {
          action.forbiddenTurningPoints.forEach((tp, tpIndex) => {
            if (!isPositiveInteger(tp)) {
              errors.push(`${actionPath}.forbiddenTurningPoints[${tpIndex}] 应为正整数`);
            }
          });
        }
        if (typeof action.forbiddenInEnemyControlRange !== "boolean") {
          errors.push(`${actionPath}.forbiddenInEnemyControlRange 应为布尔值`);
        }
        if (
          typeof action.effect !== "string" ||
          !(MISSION_ACTION_EFFECTS as readonly string[]).includes(action.effect)
        ) {
          errors.push(`${actionPath}.effect 非法：${String(action.effect)}`);
        }
        checkSource(action.source, actionPath, errors);
      });
    }
  }

  if (rules.turningPointRules !== undefined) {
    if (!Array.isArray(rules.turningPointRules)) {
      errors.push(`${where}.turningPointRules 应为数组`);
    } else {
      rules.turningPointRules.forEach((rule, index) => {
        const rulePath = `${where}.turningPointRules[${index}]`;
        if (!isRecord(rule)) {
          errors.push(`${rulePath} 不是对象`);
          return;
        }
        if (!isPositiveInteger(rule.tp)) {
          errors.push(`${rulePath}.tp 应为正整数（收到 ${String(rule.tp)}）`);
        }
        if (
          typeof rule.kind !== "string" ||
          !(TURNING_POINT_RULE_KINDS as readonly string[]).includes(rule.kind)
        ) {
          errors.push(`${rulePath}.kind 非法：${String(rule.kind)}`);
          return;
        }
        checkSource(rule.source, rulePath, errors);
        switch (rule.kind) {
          case "move_stat_modifier":
            if (typeof rule.deltaIn !== "number" || !Number.isFinite(rule.deltaIn)) {
              errors.push(`${rulePath}.deltaIn 应为有限数值`);
            }
            if (rule.duration !== "until_end_of_tp") {
              errors.push(`${rulePath}.duration 非法：${String(rule.duration)}`);
            }
            break;
          case "support_distance_modifier":
            if (typeof rule.deltaIn !== "number" || !Number.isFinite(rule.deltaIn)) {
              errors.push(`${rulePath}.deltaIn 应为有限数值`);
            }
            if (
              !Array.isArray(rule.nonCumulativeWith) ||
              !rule.nonCumulativeWith.every((item) => isNonEmptyText(item))
            ) {
              errors.push(`${rulePath}.nonCumulativeWith 应为非空字符串数组`);
            }
            break;
          case "no_extra_rule":
            break;
          case "ready_step_damage":
            if (rule.dice !== "D3+1") errors.push(`${rulePath}.dice 非法：${String(rule.dice)}`);
            if (rule.condition !== "no_intervening_heavy_terrain_to_massif_ballistus_edge") {
              errors.push(`${rulePath}.condition 非法：${String(rule.condition)}`);
            }
            break;
          case "shockwave_token":
            if (rule.condition !== "no_intervening_light_or_heavy_terrain_to_massif_ballistus_edge") {
              errors.push(`${rulePath}.condition 非法：${String(rule.condition)}`);
            }
            if (typeof rule.blocksActivationUntilFriendlyWithoutTokenExpended !== "boolean") {
              errors.push(`${rulePath}.blocksActivationUntilFriendlyWithoutTokenExpended 应为布尔值`);
            }
            if (typeof rule.removedWhenOperativeWithTokenExpended !== "boolean") {
              errors.push(`${rulePath}.removedWhenOperativeWithTokenExpended 应为布尔值`);
            }
            break;
          case "dash_stumble":
            if (rule.dice !== "D6") errors.push(`${rulePath}.dice 非法：${String(rule.dice)}`);
            if (!isPositiveInteger(rule.onRoll)) errors.push(`${rulePath}.onRoll 应为正整数`);
            if (typeof rule.maxMoveIn !== "number" || !Number.isFinite(rule.maxMoveIn) || rule.maxMoveIn < 0) {
              errors.push(`${rulePath}.maxMoveIn 应为非负有限数值`);
            }
            break;
        }
      });
    }
  }

  if (rules.setupRules !== undefined) {
    if (!Array.isArray(rules.setupRules)) {
      errors.push(`${where}.setupRules 应为数组`);
    } else {
      rules.setupRules.forEach((rule, index) => {
        const rulePath = `${where}.setupRules[${index}]`;
        if (!isRecord(rule)) {
          errors.push(`${rulePath} 不是对象`);
          return;
        }
        if (
          typeof rule.kind !== "string" ||
          !(SETUP_RULE_KINDS as readonly string[]).includes(rule.kind)
        ) {
          errors.push(`${rulePath}.kind 非法：${String(rule.kind)}`);
        }
        if (rule.when !== "set_up_the_battle") {
          errors.push(`${rulePath}.when 非法：${String(rule.when)}`);
        }
        if (rule.pool !== "neutral_killzone_edge") {
          errors.push(`${rulePath}.pool 非法：${String(rule.pool)}`);
        }
        checkSource(rule.source, rulePath, errors);
      });
    }
  }

  return errors;
}

/**
 * 校验一份任务定义的内部自洽（不核对官方规则数值）。
 * 返回错误清单；空数组 = 定义自洽。
 */
export function validateMissionDefinition(mission: MissionDefinition): string[] {
  const errors: string[] = [];
  if (!isRecord(mission)) return ["任务定义应为对象"];
  const id = typeof mission.id === "string" ? mission.id.trim() : "";
  if (!id) errors.push("任务 id 不能为空");
  if (typeof mission.name !== "string" || mission.name.trim() === "") {
    errors.push(`任务 ${id || "(无 id)"} 缺少 name`);
  }
  if (typeof mission.source !== "string" || mission.source.trim() === "") {
    errors.push(`任务 ${id || "(无 id)"} 缺少 source（规则出处；合成数据写 synthetic）`);
  }

  const zones = Array.isArray(mission.dropZones) ? mission.dropZones : null;
  if (zones === null) {
    errors.push(`任务 ${id} 的 dropZones 应为数组`);
  } else {
    const slots = new Set<string>();
    zones.forEach((zone, index) => {
      const where = `任务 ${id} 部署区[${index}]`;
      if (!isRecord(zone)) {
        errors.push(`${where} 不是对象`);
        return;
      }
      const slot = typeof zone.slot === "string" ? zone.slot.trim() : "";
      if (!slot) errors.push(`${where} 缺少 slot`);
      else if (slots.has(slot)) errors.push(`${where} 的 slot 重复：${slot}`);
      else slots.add(slot);
      errors.push(...pointListErrors(zone.polygon, `${where}.polygon`, 3));
    });
    for (const required of ["alpha", "beta"]) {
      if (!slots.has(required)) errors.push(`任务 ${id} 缺少 ${required} 的部署区`);
    }
    for (const slot of slots) {
      if (slot !== "alpha" && slot !== "beta") {
        errors.push(`任务 ${id} 的部署区 slot 非法：${slot}（当前对局固定 alpha / beta 两方）`);
      }
    }
  }

  const objectives = Array.isArray(mission.objectives) ? mission.objectives : null;
  if (objectives === null) {
    errors.push(`任务 ${id} 的 objectives 应为数组（可为空）`);
  } else {
    const seenIds = new Set<string>();
    objectives.forEach((objective, index) => {
      const where = `任务 ${id} 目标[${index}]`;
      if (!isRecord(objective)) {
        errors.push(`${where} 不是对象`);
        return;
      }
      const oid = typeof objective.id === "string" ? objective.id.trim() : "";
      if (!oid) errors.push(`${where} 缺少 id`);
      else if (seenIds.has(oid)) errors.push(`${where} 的 id 重复：${oid}`);
      else seenIds.add(oid);
      if (objective.kind !== "primary" && objective.kind !== "secondary") {
        errors.push(`${where} 的 kind 非法：${String(objective.kind)}`);
      }
      errors.push(...pointListErrors(objective.zone, `${where}.zone`, 3));
    });
  }

  const terrain = Array.isArray(mission.terrain) ? mission.terrain : null;
  if (terrain === null) {
    errors.push(`任务 ${id} 的 terrain 应为数组（可为空）`);
  } else {
    const seenTerrain = new Set<string>();
    terrain.forEach((feature, index) => {
      const where = `任务 ${id} 地形[${index}]`;
      if (!isRecord(feature)) {
        errors.push(`${where} 不是对象`);
        return;
      }
      const fid = typeof feature.id === "string" ? feature.id.trim() : "";
      if (!fid) errors.push(`${where} 缺少 id`);
      else if (seenTerrain.has(fid)) errors.push(`${where} 的 id 重复：${fid}`);
      else seenTerrain.add(fid);
      if (typeof feature.kind !== "string" || !TERRAIN_KIND_SET.has(feature.kind)) {
        errors.push(`${where} 的 kind 非法：${String(feature.kind)}`);
      }
      errors.push(...pointListErrors(feature.outline, `${where}.outline`, 3));
    });
  }

  if (mission.rules !== undefined) {
    errors.push(...validateMissionRules(mission.rules, id || "(无 id)"));
  }

  return errors;
}

/**
 * 把任务定义的结构化规则翻译成 `GameState.missionRules` 的运行时子集（深拷贝）。
 * 只保留引擎当前判定/结算用到的字段（VP、Move、Dash、随机边、Ready step、任务动作）；
 * 其余规则元数据（name/source/turningPointRules 原文等）留在数据层。
 */
export function missionRulesToRuntime(rules: MissionRulesDef): MissionRuntimeRules {
  const moveStatModifiers = (rules.turningPointRules ?? [])
    .filter(
      (rule): rule is Extract<MissionTurningPointRuleDef, { kind: "move_stat_modifier" }> =>
        rule.kind === "move_stat_modifier",
    )
    .map((rule) => ({ tp: rule.tp, deltaIn: rule.deltaIn }));
  const dashStumble = (rules.turningPointRules ?? [])
    .filter(
      (rule): rule is Extract<MissionTurningPointRuleDef, { kind: "dash_stumble" }> =>
        rule.kind === "dash_stumble",
    )
    .map((rule) => ({ tp: rule.tp, onRoll: rule.onRoll, maxMoveIn: rule.maxMoveIn }));
  const randomMassifBallistusEdge = (rules.setupRules ?? []).some(
    (rule) => rule.kind === "random_massif_ballistus_edge",
  );
  const readyByTp = new Map<number, MissionReadyStepEffect>();
  for (const rule of rules.turningPointRules ?? []) {
    if (rule.kind === "ready_step_damage") {
      const effect = readyByTp.get(rule.tp) ?? { tp: rule.tp };
      readyByTp.set(rule.tp, { ...effect, heavyDamageDice: rule.dice });
    } else if (rule.kind === "shockwave_token") {
      const effect = readyByTp.get(rule.tp) ?? { tp: rule.tp };
      readyByTp.set(rule.tp, { ...effect, shockwaveToken: true });
    }
  }
  const readyStepEffects = [...readyByTp.values()].sort((a, b) => a.tp - b.tp);
  const missionActions: MissionActionRuntime[] = (rules.missionActions ?? []).map((action) => ({
    id: action.id,
    ap: action.ap,
    forbiddenTurningPoints: [...action.forbiddenTurningPoints],
    forbiddenInEnemyControlRange: action.forbiddenInEnemyControlRange,
    effect: action.effect,
  }));
  return {
    vpFromTp: rules.vpFromTp,
    vpRules: rules.vpRules.map((rule) => ({
      id: rule.id,
      condition: rule.condition.kind,
      vp: rule.vp,
    })),
    ...(moveStatModifiers.length > 0 ? { moveStatModifiers } : {}),
    ...(dashStumble.length > 0 ? { dashStumble } : {}),
    ...(randomMassifBallistusEdge ? { randomMassifBallistusEdge: true } : {}),
    ...(readyStepEffects.length > 0 ? { readyStepEffects } : {}),
    ...(missionActions.length > 0 ? { missionActions } : {}),
  };
}

/** 组装并校验任务注册表：拒绝空 id、重复 id 与定义错误。 */
export function buildMissionRegistry(missions: readonly MissionDefinition[]): MissionRegistry {
  const registry: Record<string, MissionDefinition> = {};
  const errors: string[] = [];
  for (const mission of missions) {
    const checked = validateMissionDefinition(mission);
    if (checked.length > 0) {
      errors.push(`${mission && typeof mission.id === "string" ? mission.id : "(无 id)"}: ${checked.join("；")}`);
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(registry, mission.id)) {
      errors.push(`任务 id 重复：${mission.id}`);
      continue;
    }
    registry[mission.id] = mission;
  }
  if (errors.length > 0) {
    throw new Error(`任务注册表不合法：\n- ${errors.join("\n- ")}`);
  }
  return Object.freeze(registry);
}

/** 从任务注册表取任务定义；只查自有属性，避免原型键命中。 */
export function getMissionDefinition(
  missionId: string,
  registry: MissionRegistry,
): MissionDefinition | null {
  if (!Object.prototype.hasOwnProperty.call(registry, missionId)) return null;
  return registry[missionId] ?? null;
}

/** 生产注册表：本地官方 PDF 无任务数据（§12），因此为空；绝不编造任务。 */
export const MISSION_REGISTRY: MissionRegistry = buildMissionRegistry([]);

/** 任务定义转成引擎状态字段所需的纯数据（不复制 GameState，由调用方装配）。 */
export interface MissionSetupData {
  /** 双方部署区（任务给定，不走 choose_drop_zone）。 */
  dropZones: Record<TeamId, Point[]>;
  objectives: ObjectiveState[];
  terrain: TerrainFeature[];
}

/**
 * 把任务定义翻译成引擎状态字段（深拷贝，避免任务定义被状态修改污染）。
 * 仅做形状搬运：任务控制判定与 VP 结算由引擎在动作/TP 边界按 missionRules 处理（§37）。
 */
export function missionToSetupData(mission: MissionDefinition): MissionSetupData {
  const dropZones: Record<TeamId, Point[]> = {};
  for (const zone of mission.dropZones) {
    dropZones[zone.slot] = zone.polygon.map((p) => ({ x: p.x, y: p.y }));
  }
  return {
    dropZones,
    objectives: mission.objectives.map((o) => ({
      id: o.id,
      kind: o.kind,
      zone: o.zone.map((p) => ({ x: p.x, y: p.y })),
      controller: null,
      controlledTps: {},
    })),
    terrain: mission.terrain.map((t) => ({
      id: t.id,
      kind: t.kind,
      outline: t.outline.map((p) => ({ x: p.x, y: p.y })),
    })),
  };
}

/**
 * 部署区是否在棋盘内（基座可完全放置的粗略检查）：所有顶点都在棋盘矩形内。
 * 返回失败原因或 null（通过）。只是数据自检，不替代引擎落点校验。
 */
export function checkMissionDropZonesOnBoard(
  mission: MissionDefinition,
  params: RuleParams,
): string | null {
  for (const zone of mission.dropZones) {
    for (const p of zone.polygon) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.x > params.board.widthIn || p.y < 0 || p.y > params.board.depthIn) {
        return `任务 ${mission.id} 的 ${zone.slot} 部署区顶点 (${String(p.x)}, ${String(p.y)}) 超出 ${params.board.widthIn}″ × ${params.board.depthIn}″ 棋盘`;
      }
    }
  }
  return null;
}
