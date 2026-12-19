import { cloneState, findOperative } from "./engine";
import type { Action, ActionSpec, Context, GameState, Point } from "./types";

/**
 * 数据卡专属动作 `unique` 的通用工厂与注册表（M9 打磨，§25）。
 *
 * 背景：`ActionKind` 里一直有 `"unique"`，但本地官方 PDF 没有任何数据卡专属动作
 * 的规则数值（只写了名称与简介，[LG] p.1–3），所以引擎此前**没有** `unique` 的动作
 * 工厂，`ActionSpec` 也不覆盖它 ⇒ 一旦真的用了 `unique`，回放/快照就无法重建。
 *
 * 本模块只提供**形状与重建机制**，不含任何规则取值：
 * - `UniqueAbilityDefinition` 由数据层（未来的队伍/任务包数据）提供，写明 AP 费用、
 *   是否需要目标、以及一个纯函数效果；
 * - `uniqueAction` 构造 `Action` 与可序列化的 `ActionSpec`（`abilityId` + 可选目标/落点），
 *   重放时 `actionFromSpec(spec, params, { uniqueAbilities })` 调回同一个定义重建动作；
 * - **生产注册表 `UNIQUE_ABILITY_REGISTRY` 为空**：没有真实数据就不提供任何能力，
 *   重放含 `unique` 步骤的日志时若未传入注册表，会给出明确拒绝原因（N6 口径）。
 *
 * 费用：本阶段只支持 AP 费用。CP 费用的数据卡能力需要新的 `CpReason` 取值（会牵动
 * `CP_REASONS` 与 CP 台账审计），等有真实数据时再一并加入，避免先编一个理由。
 */

export type UniqueAbilityTarget = "none" | "operative" | "point";

export interface UniqueActionArgs {
  /** 目标干员 id（`target === "operative"` 时必填）。 */
  targetId?: string;
  /** 落点（`target === "point"` 时必填）。 */
  to?: Point;
}

/** 归一化后的参数（缺省为空串/原点），传给定义的 canExecute / apply。 */
export interface UniqueActionArgsResolved {
  targetId: string;
  to: Point;
}

/**
 * 一条数据卡专属能力的定义。
 * `apply` 收到的是引擎已经克隆好的新状态（可原地修改并返回）；返回 `{ aborted: true }`
 * 时引擎丢弃新状态、不扣 AP（与其它动作同一口径）。
 */
export interface UniqueAbilityDefinition {
  id: string;
  name: string;
  /** 玩法内 AP 费用（数据卡给出；本模块不校验其数值合理性）。 */
  apCost: number;
  /** 目标种类：none = 无目标；operative = 需 targetId；point = 需落点。 */
  target: UniqueAbilityTarget;
  /** 该能力能否在此局面使用（结构/前置条件；不含 APL 与激活闸门，那些引擎管）。 */
  canExecute?: (state: GameState, ctx: Context, args: UniqueActionArgsResolved) => boolean;
  /** 效果（作用在已克隆的 next 上）。 */
  apply: (
    next: GameState,
    ctx: Context,
    args: UniqueActionArgsResolved,
  ) => GameState | { aborted: true; reason: string };
  /** 规则出处（如 "[LG] p.2"；合成数据写 synthetic）。 */
  source: string;
}

export type UniqueAbilityRegistry = Readonly<Record<string, UniqueAbilityDefinition>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const TARGETS: readonly UniqueAbilityTarget[] = ["none", "operative", "point"];

/** 校验一条能力定义的形状（不核对官方规则数值）。返回错误清单。 */
export function validateUniqueAbilityDefinition(def: UniqueAbilityDefinition): string[] {
  const errors: string[] = [];
  if (!isRecord(def)) return ["能力定义应为对象"];
  const id = typeof def.id === "string" ? def.id.trim() : "";
  if (!id) errors.push("能力 id 不能为空");
  if (typeof def.name !== "string" || def.name.trim() === "") errors.push(`能力 ${id || "(无 id)"} 缺少 name`);
  if (typeof def.source !== "string" || def.source.trim() === "") {
    errors.push(`能力 ${id || "(无 id)"} 缺少 source（规则出处；合成数据写 synthetic）`);
  }
  if (!Number.isInteger(def.apCost) || def.apCost < 0) {
    errors.push(`能力 ${id} 的 apCost 必须是非负整数，收到 ${String(def.apCost)}`);
  }
  if (!TARGETS.includes(def.target)) {
    errors.push(`能力 ${id} 的 target 非法：${String(def.target)}（允许 ${TARGETS.join(" / ")}）`);
  }
  if (typeof def.apply !== "function") errors.push(`能力 ${id} 缺少 apply 函数`);
  if (def.canExecute !== undefined && typeof def.canExecute !== "function") {
    errors.push(`能力 ${id} 的 canExecute 应为函数或省略`);
  }
  return errors;
}

/** 组装并校验注册表：拒绝空 id、重复 id 与定义错误。 */
export function buildUniqueAbilityRegistry(
  definitions: readonly UniqueAbilityDefinition[],
): UniqueAbilityRegistry {
  const registry: Record<string, UniqueAbilityDefinition> = {};
  const errors: string[] = [];
  for (const def of definitions) {
    const checked = validateUniqueAbilityDefinition(def);
    if (checked.length > 0) {
      errors.push(`${def && typeof def.id === "string" ? def.id : "(无 id)"}: ${checked.join("；")}`);
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(registry, def.id)) {
      errors.push(`能力 id 重复：${def.id}`);
      continue;
    }
    registry[def.id] = def;
  }
  if (errors.length > 0) {
    throw new Error(`数据卡能力注册表不合法：\n- ${errors.join("\n- ")}`);
  }
  return Object.freeze(registry);
}

/** 从注册表取能力定义；只查自有属性，避免原型键命中。 */
export function getUniqueAbility(
  abilityId: string,
  registry: UniqueAbilityRegistry,
): UniqueAbilityDefinition | null {
  if (!Object.prototype.hasOwnProperty.call(registry, abilityId)) return null;
  return registry[abilityId] ?? null;
}

/** 生产注册表：本地官方 PDF 没有可用的数据卡专属动作数值（§12），因此为空。 */
export const UNIQUE_ABILITY_REGISTRY: UniqueAbilityRegistry = buildUniqueAbilityRegistry([]);

function normalizeArgs(args: UniqueActionArgs): UniqueActionArgsResolved {
  return {
    targetId: args.targetId ?? "",
    to: args.to ? { x: args.to.x, y: args.to.y } : { x: 0, y: 0 },
  };
}

/**
 * 构造一个数据卡专属动作（`kind: "unique"`）。
 * `abilityId` 必须在传入的注册表里存在；目标参数按定义的 `target` 种类做结构校验。
 * 局面合法性仍由引擎闸门（APL / 每次激活一次 / 是否在激活中）+ 定义的 canExecute 判定。
 */
export function uniqueAction(
  actorId: string,
  abilityId: string,
  args: UniqueActionArgs,
  registry: UniqueAbilityRegistry,
  id = `unique:${actorId}:${abilityId}`,
): Action {
  const definition = getUniqueAbility(abilityId, registry);
  if (!definition) {
    throw new Error(`未注册的数据卡能力 ${abilityId}（注册表内：${Object.keys(registry).join(", ") || "空"}）`);
  }
  if (definition.target === "operative") {
    if (typeof args.targetId !== "string" || args.targetId.trim() === "") {
      throw new Error(`能力 ${abilityId} 需要目标干员（targetId）`);
    }
  }
  if (definition.target === "point") {
    if (!args.to || !Number.isFinite(args.to.x) || !Number.isFinite(args.to.y)) {
      throw new Error(`能力 ${abilityId} 需要落点（to = {x, y}）`);
    }
  }
  const spec: ActionSpec = {
    id,
    kind: "unique",
    actorId,
    abilityId,
    ...(args.targetId !== undefined ? { targetId: args.targetId } : {}),
    ...(args.to !== undefined ? { to: { x: args.to.x, y: args.to.y } } : {}),
  };
  const normalized = normalizeArgs(args);
  return {
    id,
    kind: "unique",
    actorId,
    cost: { ap: definition.apCost },
    spec,
    canExecute(state, ctx) {
      const op = findOperative(state, actorId);
      if (!op || !op.deployed || op.woundsCurrent <= 0) return false;
      if (definition.target === "operative") {
        const target = findOperative(state, normalized.targetId);
        if (!target || !target.deployed || target.woundsCurrent <= 0) return false;
      }
      return definition.canExecute ? definition.canExecute(state, ctx, normalized) : true;
    },
    apply(state, ctx) {
      const next = cloneState(state);
      const result = definition.apply(next, ctx, normalized);
      if (isRecord(result) && (result as { aborted?: unknown }).aborted === true) {
        return { aborted: true, reason: String((result as { reason?: unknown }).reason ?? "效果未能完成") };
      }
      return result as GameState;
    },
  };
}

/** 供重放/快照层判断一条 spec 是否需要 unique 注册表。 */
export function uniqueAbilityIdOfSpec(spec: ActionSpec): string | null {
  return spec.kind === "unique" ? spec.abilityId : null;
}
