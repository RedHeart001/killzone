import type { GameState } from "../engine/types";

/**
 * 阵营装备选项（Faction Equipment）数据登记。
 *
 * 来源：`[AOD] p.7–8` 的 FACTION EQUIPMENT 四项（含 p.10 勘误「Tilting Shields 在对手掷攻击骰后、
 * 重掷前」）。只登记官方印出的名称、原文、来源与接入状态；未接入效果在 `implemented` 显式标注，
 * 不在界面/引擎伪造效果。每队战前至多选择 4 项装备（KT3 装备规则常用上限；本项目口径）。
 */
export interface EquipmentOption {
  id: string;
  name: string;
  faction: "angels_of_death";
  text: string;
  source: string;
  implemented: boolean;
  effects: string[];
  /** 未接入时说明原因 / 依赖的规则缺口（诚实标注）。 */
  unimplementedReason?: string;
}

export const ANGEL_OF_DEATH_EQUIPMENT: readonly EquipmentOption[] = [
  {
    id: "purity_seals",
    name: "PURITY SEALS",
    faction: "angels_of_death",
    text: "Once per turning point, when a friendly ANGEL OF DEATH operative is shooting, fighting or retaliating, if you roll two or more fails, you can discard one of them to retain another as a normal success instead.",
    source: "[AOD] p.7",
    implemented: true,
    effects: ["attack_fails_ge_2_retain_one_fail_as_normal_once_per_tp"],
  },
  {
    id: "chapter_reliquaries",
    name: "CHAPTER RELIQUARIES",
    faction: "angels_of_death",
    text: "You can use the Wrath of Vengeance firefight ploy for 0CP if the specified friendly operative has any Engage order.",
    source: "[AOD] p.8",
    implemented: true,
    effects: ["wrath_of_vengeance_0cp_if_engage_order"],
  },
  {
    id: "auspex",
    name: "AUSPEX",
    faction: "angels_of_death",
    text: "Once per turning point, when a friendly ANGEL OF DEATH operative performs the Shoot action and you're selecting a valid target, you can use this rule. If you do, until the end of the activation/counteraction, enemy operatives within 8\" of that friendly operative cannot be obscured.",
    source: "[AOD] p.8",
    implemented: false,
    effects: [],
    unimplementedReason: "引擎当前没有 Obscured（遮蔽/遮挡）判定与持续到激活/反制结束的临时效果状态（地形模型仅 2D 轮廓，无 Obscuring 规则族）",
  },
  {
    id: "tilting_shields",
    name: "TILTING SHIELDS",
    faction: "angels_of_death",
    text: "Once per turning point, when a friendly ANGEL OF DEATH operative is fighting or retaliating, after your opponent rolls their attack dice, but before re-rolls, you can use this rule. If you do, your opponent cannot retain attack dice results of less than 6 as critical successes during that sequence (e.g. as a result of the Lethal, Rending or Severe weapon rules).",
    source: "[AOD] p.8, p.10",
    implemented: false,
    effects: [],
    unimplementedReason: "需要「对手掷出攻击骰后、任何自动重掷/Command Re-roll 之前」的独立响应窗口（当前掷骰窗口在自动重掷之后才打开），并需在本序列禁止 Lethal/Rending/Severe 的 <6 转 critical",
  },
];

/** 每队可携带的装备选项上限（本项目口径：至多 4 项，不可重复）。 */
export const MAX_EQUIPMENT_SELECTIONS = 4;

/** 某队伍可用的装备选项（目前仅 Angels of Death 有 Faction Equipment）。 */
export function equipmentForTeam(teamId: string): readonly EquipmentOption[] {
  return teamId === "angels_of_death" ? ANGEL_OF_DEATH_EQUIPMENT : [];
}

/** 校验并规范化某队伍的装备选择：未知/重复/超过 4 项均报错。 */
export function normalizeEquipmentForTeam(teamId: string, ids: readonly string[]): string[] {
  const available = equipmentForTeam(teamId);
  const out: string[] = [];
  for (const raw of ids) {
    const id = String(raw).trim();
    if (id === "") continue;
    if (!available.some((option) => option.id === id)) {
      throw new Error(`队伍 ${teamId} 没有装备选项：${String(raw)}`);
    }
    if (out.includes(id)) throw new Error(`装备选项重复：${id}`);
    out.push(id);
  }
  if (out.length > MAX_EQUIPMENT_SELECTIONS) {
    throw new Error(`每队最多选择 ${MAX_EQUIPMENT_SELECTIONS} 项装备（当前 ${out.length} 项）`);
  }
  return out;
}

/** 该阵营的装备选择（无选择时返回空数组）。 */
export function equipmentOfTeam(state: GameState, team: string): readonly string[] {
  return state.equipment?.[team] ?? [];
}
