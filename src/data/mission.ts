import type { ObjectiveState, Point, TerrainFeature, TeamId } from "../engine/types";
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
  "accessible",
  "ceiling",
  "vantage",
  "exposed",
  "insignificant",
]);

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

  return errors;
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
 * 仅做形状搬运：不判定任务控制、不结算 VP（任务计分规则仍缺数据，§12/§14）。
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
