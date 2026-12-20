import type { Weapon } from "../engine/types";

/**
 * 通用队伍数据模型（M9：数据扩充基础）。
 *
 * 每个阵营 / kill team 用一份 TeamDefinition 描述其数据卡、武器档案、装备选项与
 * 编成约束；引擎只使用转换后的 Operative，不依赖任何具体队伍。新增一支队伍 =
 * 提供一份通过 validateTeamDefinition 校验的 TeamDefinition 并注册，不需要改引擎代码。
 *
 * 纪律：这里只有 schema 与完整性校验，不引入任何规则取值。官方取值仍只来自
 * 对应官方 PDF，并在 rules-notes.md 标页码。
 */

export interface TeamWeaponOption {
  id: string;
  name: string;
  weaponIds: string[];
}

export interface TeamDatasheet {
  role: string;
  name: string;
  /** 数据卡名的其他可接受写法（例如去掉队伍前缀的短名，用于 `.ros` 导入匹配）。 */
  aliases?: readonly string[];
  apl: number;
  moveIn: number;
  save: number;
  wounds: number;
  /**
   * 基座直径（mm；官方数据卡右下角印刷，Stage 48 §53）。
   * 缺省 = 未登记：`rosterToOperatives` 回落 1" 半径旧占位（合成测试队伍等）。
   */
  baseMm?: number;
  keywords: readonly string[];
  abilities: readonly string[];
  /** 允许的装备选项组合；每组由 TeamDefinition.weaponOptions 的 id 组成。 */
  allowedLoadouts: readonly (readonly string[])[];
  leader: boolean;
  /** true = 同队至多编入 1 名；false = 可重复编入（受 killTeamSize 限制）。 */
  unique: boolean;
  /** 不能选择的阵营选项 id（对应 operativeChoice.choices）；无阵营选项系统的队伍省略。 */
  forbiddenChoices?: readonly string[];
  /** 规则出处（如 "[LG] p.1, p.4, p.14"）。 */
  source?: string;
}

/**
 * 干员级阵营选项系统（Legionaries 为 Marks of Chaos）。
 * 有该系统的队伍要求每名干员从 choices 中选择恰好一个；无此系统的队伍为 null。
 */
export interface TeamChoiceSystem {
  /** 显示与报错用名称，例如 "Mark of Chaos"。 */
  name: string;
  choices: readonly string[];
}

export type PloyKind = "strategy" | "firefight";

/**
 * 队伍 ploy 数据（Strategy / Firefight，[LR] p.1）。与 TeamDefinition 放在一起，
 * 由 validateTeamDefinition 做形状与唯一性校验；具体规则原文与页码登记在数据层。
 */
export interface TeamPloy {
  id: string;
  /** 官方名（原文大写）。 */
  name: string;
  kind: PloyKind;
  /** 所属队伍 id（对应 TeamDefinition.id）。 */
  faction: string;
  /** 官方费用（CP，正整数）；引擎实际扣费走 RuleParams.ployCostCp。 */
  cpCost: number;
  /** 使用时机（如 "strategy" 或 "firefight:activated"）。 */
  phase: string;
  /** 官方原文（含勘误修订）；未实现部分不删改。 */
  text: string;
  /** 官方 PDF 页码与勘误出处。 */
  source: string;
  /** 是否至少有一项效果已接入引擎。 */
  implemented: boolean;
  /** 已接入引擎的效果标识（空数组 = 尚未接入；用于缺口追踪）。 */
  effects: readonly string[];
}

export interface TeamDefinition {
  id: string;
  name: string;
  /** 队伍别名（大小写/空白/标点不敏感），用于文档/导入匹配。 */
  aliases?: readonly string[];
  killTeamSize: number;
  /** 需要恰好多少名 leader=true 的干员（当前官方规则均为 1；0 = 不要求）。 */
  leaderCount: number;
  operativeChoice: TeamChoiceSystem | null;
  datasheets: Readonly<Record<string, TeamDatasheet>>;
  weapons: Readonly<Record<string, Weapon>>;
  weaponOptions: Readonly<Record<string, TeamWeaponOption>>;
  archetypes?: readonly string[];
  factionRules?: readonly string[];
  /** Strategy / Firefight ploys（可选；未登记 = 该队暂无 ploy 数据）。 */
  ploys?: readonly TeamPloy[];
  source?: string;
}

export type TeamRegistry = Readonly<Record<string, TeamDefinition>>;

function normalizeLabel(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * 校验一份队伍定义的内部引用完整性与基本形状（不核对官方规则数值）。
 * 返回错误清单；空数组 = 定义自洽。用于新增队伍时尽早发现漏引用/拼写错误。
 */
export function validateTeamDefinition(team: TeamDefinition): string[] {
  const errors: string[] = [];
  if (!isRecord(team)) return ["队伍定义应为对象"];
  const id = typeof team.id === "string" ? team.id.trim() : "";
  if (!id) errors.push("队伍 id 不能为空");
  if (typeof team.name !== "string" || team.name.trim() === "") errors.push(`队伍 ${id || "(无 id)"} 缺少 name`);
  if (!Number.isInteger(team.killTeamSize) || team.killTeamSize <= 0) {
    errors.push(`队伍 ${id} 的 killTeamSize 必须为正整数，收到 ${String(team.killTeamSize)}`);
  }
  if (!Number.isInteger(team.leaderCount) || team.leaderCount < 0) {
    errors.push(`队伍 ${id} 的 leaderCount 必须为非负整数，收到 ${String(team.leaderCount)}`);
  } else if (Number.isInteger(team.killTeamSize) && team.leaderCount > team.killTeamSize) {
    errors.push(`队伍 ${id} 的 leaderCount=${team.leaderCount} 不能超过 killTeamSize=${team.killTeamSize}`);
  }

  if (team.operativeChoice !== null) {
    const choice = team.operativeChoice;
    if (!isRecord(choice)) {
      errors.push(`队伍 ${id} 的 operativeChoice 必须为对象或 null`);
    } else {
      if (typeof choice.name !== "string" || choice.name.trim() === "") {
        errors.push(`队伍 ${id} 的 operativeChoice.name 不能为空`);
      }
      if (!Array.isArray(choice.choices) || choice.choices.length === 0) {
        errors.push(`队伍 ${id} 的 operativeChoice.choices 必须是非空数组`);
      } else {
        const seen = new Set<string>();
        for (const item of choice.choices) {
          if (typeof item !== "string" || item.trim() === "") {
            errors.push(`队伍 ${id} 的 operativeChoice.choices 含空值`);
            continue;
          }
          if (seen.has(item)) errors.push(`队伍 ${id} 的 operativeChoice.choices 重复：${item}`);
          seen.add(item);
        }
      }
    }
  }
  const choiceSet = new Set<string>(
    team.operativeChoice && Array.isArray(team.operativeChoice.choices)
      ? team.operativeChoice.choices.filter((c): c is string => typeof c === "string")
      : [],
  );

  if (team.ploys !== undefined) {
    if (!Array.isArray(team.ploys)) {
      errors.push(`队伍 ${id} 的 ploys 必须为数组`);
    } else {
      const seen = new Set<string>();
      team.ploys.forEach((ploy, index) => {
        const where = `队伍 ${id} ploy[${index}]`;
        if (!isRecord(ploy)) {
          errors.push(`${where} 不是对象`);
          return;
        }
        const ployId = typeof ploy.id === "string" ? ploy.id.trim() : "";
        if (!ployId) errors.push(`${where} 缺少 id`);
        else if (seen.has(ployId)) errors.push(`${where} 的 ploy id 重复：${ployId}`);
        else seen.add(ployId);
        if (typeof ploy.name !== "string" || ploy.name.trim() === "") {
          errors.push(`${where} 缺少 name`);
        }
        if (ploy.kind !== "strategy" && ploy.kind !== "firefight") {
          errors.push(`${where} 的 kind 非法：${String(ploy.kind)}`);
        }
        if (typeof ploy.faction !== "string" || ploy.faction.trim() === "") {
          errors.push(`${where} 缺少 faction`);
        }
        if (!Number.isInteger(ploy.cpCost) || (ploy.cpCost as number) <= 0) {
          errors.push(`${where} 的 cpCost 必须为正整数，收到 ${String(ploy.cpCost)}`);
        }
        if (typeof ploy.phase !== "string" || ploy.phase.trim() === "") {
          errors.push(`${where} 缺少 phase`);
        }
        if (typeof ploy.text !== "string" || ploy.text.trim() === "") {
          errors.push(`${where} 缺少 text`);
        }
        if (typeof ploy.source !== "string" || ploy.source.trim() === "") {
          errors.push(`${where} 缺少 source`);
        }
        if (typeof ploy.implemented !== "boolean") {
          errors.push(`${where} 的 implemented 必须为布尔值`);
        }
        if (!Array.isArray(ploy.effects)) {
          errors.push(`${where} 的 effects 必须为数组`);
        } else {
          for (const effect of ploy.effects) {
            if (typeof effect !== "string" || effect.trim() === "") {
              errors.push(`${where} 的 effects 含空值`);
            }
          }
        }
      });
    }
  }

  if (!isRecord(team.weapons) || Object.keys(team.weapons).length === 0) {
    errors.push(`队伍 ${id} 至少需要 1 条武器档案`);
  } else {
    for (const [key, weapon] of Object.entries(team.weapons)) {
      const where = `队伍 ${id} 武器 ${key}`;
      if (!isRecord(weapon)) {
        errors.push(`${where} 不是对象`);
        continue;
      }
      if (weapon.id !== key) errors.push(`${where} 的 id=${String(weapon.id)} 与键不一致`);
      if (typeof weapon.name !== "string" || weapon.name.trim() === "") errors.push(`${where} 缺少 name`);
      if (weapon.kind !== "ranged" && weapon.kind !== "melee") {
        errors.push(`${where} 的 kind 非法：${String(weapon.kind)}`);
      }
      if (!Number.isInteger(weapon.atk) || (weapon.atk as number) <= 0) {
        errors.push(`${where} 的 atk 必须为正整数`);
      }
      if (!Number.isInteger(weapon.hit) || (weapon.hit as number) < 1 || (weapon.hit as number) > 6) {
        errors.push(`${where} 的 hit 必须为 1..6 的整数`);
      }
      if (!Number.isInteger(weapon.dmgNormal) || (weapon.dmgNormal as number) <= 0) {
        errors.push(`${where} 的 dmgNormal 必须为正整数`);
      }
      if (!Number.isInteger(weapon.dmgCrit) || (weapon.dmgCrit as number) <= 0) {
        errors.push(`${where} 的 dmgCrit 必须为正整数`);
      }
      if (weapon.rangeIn !== null && !isPositiveFinite(weapon.rangeIn)) {
        errors.push(`${where} 的 rangeIn 必须为正数或 null`);
      }
      if (weapon.kind === "melee" && weapon.rangeIn !== null) {
        errors.push(`${where} 是近战武器，rangeIn 必须为 null`);
      }
      if (!Array.isArray(weapon.rules)) errors.push(`${where} 的 rules 应为数组`);
    }
  }

  if (!isRecord(team.weaponOptions) || Object.keys(team.weaponOptions).length === 0) {
    errors.push(`队伍 ${id} 至少需要 1 个装备选项`);
  } else {
    for (const [key, option] of Object.entries(team.weaponOptions)) {
      const where = `队伍 ${id} 装备选项 ${key}`;
      if (!isRecord(option)) {
        errors.push(`${where} 不是对象`);
        continue;
      }
      if (option.id !== key) errors.push(`${where} 的 id=${String(option.id)} 与键不一致`);
      if (typeof option.name !== "string" || option.name.trim() === "") errors.push(`${where} 缺少 name`);
      if (!Array.isArray(option.weaponIds) || option.weaponIds.length === 0) {
        errors.push(`${where} 的 weaponIds 必须是非空数组`);
      } else {
        const seen = new Set<string>();
        for (const wid of option.weaponIds) {
          if (typeof wid !== "string" || wid.trim() === "") {
            errors.push(`${where} 的 weaponIds 含空值`);
            continue;
          }
          if (seen.has(wid)) errors.push(`${where} 的 weaponIds 重复：${wid}`);
          seen.add(wid);
          if (isRecord(team.weapons) && !(wid in team.weapons)) {
            errors.push(`${where} 引用了不存在的武器档案 ${wid}`);
          }
        }
      }
    }
  }

  if (!isRecord(team.datasheets) || Object.keys(team.datasheets).length === 0) {
    errors.push(`队伍 ${id} 至少需要 1 张数据卡`);
  } else {
    const labelOwners = new Map<string, string>();
    let leaderSheets = 0;
    const nonLeaderSheets = Object.values(team.datasheets).filter((ds) => isRecord(ds) && ds.leader === false);
    let hasRepeatableNonLeader = false;
    for (const [key, ds] of Object.entries(team.datasheets)) {
      const where = `队伍 ${id} 数据卡 ${key}`;
      if (!isRecord(ds)) {
        errors.push(`${where} 不是对象`);
        continue;
      }
      if (ds.role !== key) errors.push(`${where} 的 role=${String(ds.role)} 与键不一致`);
      if (typeof ds.name !== "string" || ds.name.trim() === "") errors.push(`${where} 缺少 name`);
      if (typeof ds.name === "string") {
        const labels = [ds.name, ...(Array.isArray(ds.aliases) ? ds.aliases : [])];
        for (const label of labels) {
          if (typeof label !== "string" || label.trim() === "") {
            errors.push(`${where} 含空别名`);
            continue;
          }
          const norm = normalizeLabel(label);
          const owner = labelOwners.get(norm);
          if (owner && owner !== key) {
            errors.push(`${where} 的名称/别名 "${label}" 与数据卡 ${owner} 冲突`);
          } else {
            labelOwners.set(norm, key);
          }
        }
      }
      if (!isPositiveFinite(ds.apl) || !Number.isInteger(ds.apl)) {
        errors.push(`${where} 的 apl 必须为正整数`);
      }
      if (!isPositiveFinite(ds.moveIn)) errors.push(`${where} 的 moveIn 必须为正数`);
      if (!Number.isInteger(ds.save) || (ds.save as number) < 1 || (ds.save as number) > 6) {
        errors.push(`${where} 的 save 必须为 1..6 的整数`);
      }
      if (!Number.isInteger(ds.wounds) || (ds.wounds as number) <= 0) {
        errors.push(`${where} 的 wounds 必须为正整数`);
      }
      if (ds.baseMm !== undefined && !isPositiveFinite(ds.baseMm)) {
        errors.push(`${where} 的 baseMm 必须为正数（基座直径 mm），收到 ${String(ds.baseMm)}`);
      }
      if (!Array.isArray(ds.keywords)) errors.push(`${where} 的 keywords 应为数组`);
      if (!Array.isArray(ds.abilities)) errors.push(`${where} 的 abilities 应为数组`);
      if (typeof ds.leader !== "boolean") errors.push(`${where} 的 leader 应为布尔值`);
      if (typeof ds.unique !== "boolean") errors.push(`${where} 的 unique 应为布尔值`);
      if (ds.leader === true) leaderSheets++;
      if (ds.leader === false && ds.unique === false) hasRepeatableNonLeader = true;
      if (!Array.isArray(ds.allowedLoadouts) || ds.allowedLoadouts.length === 0) {
        errors.push(`${where} 的 allowedLoadouts 必须是非空数组`);
      } else {
        for (let i = 0; i < ds.allowedLoadouts.length; i++) {
          const loadout = ds.allowedLoadouts[i];
          if (!Array.isArray(loadout) || loadout.length === 0) {
            errors.push(`${where} 的 allowedLoadouts[${i}] 必须是非空选项 id 数组`);
            continue;
          }
          const seen = new Set<string>();
          for (const optId of loadout) {
            if (typeof optId !== "string" || optId.trim() === "") {
              errors.push(`${where} 的 allowedLoadouts[${i}] 含空选项 id`);
              continue;
            }
            if (seen.has(optId)) errors.push(`${where} 的 allowedLoadouts[${i}] 重复选项 ${optId}`);
            seen.add(optId);
            if (isRecord(team.weaponOptions) && !(optId in team.weaponOptions)) {
              errors.push(`${where} 的 allowedLoadouts[${i}] 引用了不存在的装备选项 ${optId}`);
            }
          }
        }
      }
      if (Array.isArray(ds.forbiddenChoices)) {
        for (const forbidden of ds.forbiddenChoices) {
          if (typeof forbidden !== "string" || !choiceSet.has(forbidden)) {
            errors.push(`${where} 的 forbiddenChoices 引用了未知阵营选项 ${String(forbidden)}`);
          }
        }
      }
    }

    if (Number.isInteger(team.killTeamSize) && Number.isInteger(team.leaderCount)) {
      if (team.leaderCount > 0 && leaderSheets < team.leaderCount) {
        errors.push(`队伍 ${id} 需要 ${team.leaderCount} 名 Leader，但只有 ${leaderSheets} 张 leader 数据卡`);
      }
      const neededNonLeaders = team.killTeamSize - team.leaderCount;
      const distinctNonLeaders = nonLeaderSheets.filter((ds) => ds.unique === true).length;
      if (neededNonLeaders > 0 && !hasRepeatableNonLeader && distinctNonLeaders < neededNonLeaders) {
        errors.push(
          `队伍 ${id} 无法编满 ${team.killTeamSize} 人：需要 ${neededNonLeaders} 名非 Leader，` +
            `但只有 ${distinctNonLeaders} 张不重复的非 Leader 数据卡`,
        );
      }
    }
  }

  return errors;
}

/** 组装并校验注册表：拒绝空 id、重复 id 与自身的定义错误。 */
export function buildTeamRegistry(teams: readonly TeamDefinition[]): TeamRegistry {
  const registry: Record<string, TeamDefinition> = {};
  const errors: string[] = [];
  for (const team of teams) {
    const checked = validateTeamDefinition(team);
    if (checked.length > 0) {
      errors.push(`${team && typeof team.id === "string" ? team.id : "(无 id)"}: ${checked.join("；")}`);
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(registry, team.id)) {
      errors.push(`队伍 id 重复：${team.id}`);
      continue;
    }
    registry[team.id] = team;
  }
  if (errors.length > 0) {
    throw new Error(`队伍注册表不合法：\n- ${errors.join("\n- ")}`);
  }
  return Object.freeze(registry);
}

/** 从注册表取队伍定义；只查自有属性，避免 `constructor` / `__proto__` 等原型键命中。 */
export function getTeamDefinition(teamId: string, registry: TeamRegistry): TeamDefinition | null {
  if (!Object.prototype.hasOwnProperty.call(registry, teamId)) return null;
  return registry[teamId] ?? null;
}
