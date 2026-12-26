/** 原创远征成长规则：只放大有效干员的有限数值；不修改官方数据表，不用于自由决斗。 */
export const EXPEDITION_RULES_VERSION = 1 as const;
export const EXPEDITION_CHAPTER_ID = "silent-compartment" as const;
export type AstartesArmorClass = "tacticus" | "phobos" | "gravis";
export interface ExpeditionRank { rank: number; threshold: number; title: string; note: string; bonus: { wounds: number; weaponAttack: number; weaponHit: number } }
/** 军阶名与晋升表是本地远征成长层，不是《圣典》数值。 */
export const EXPEDITION_RANKS: readonly ExpeditionRank[] = [
  { rank: 1, threshold: 0, title: "战斗修士", note: "完成初次觉醒，熟悉战术编成。", bonus: { wounds: 0, weaponAttack: 0, weaponHit: 0 } },
  { rank: 2, threshold: 60, title: "老兵修士", note: "首次出征归来；最大生命上限 +1，解锁突击仲裁者岗位。", bonus: { wounds: 1, weaponAttack: 0, weaponHit: 0 } },
  { rank: 3, threshold: 150, title: "战术军士", note: "在舱段深处站稳脚跟；主武器命中 +1，解锁歼灭者狙击手岗位。", bonus: { wounds: 1, weaponAttack: 0, weaponHit: 1 } },
  { rank: 4, threshold: 280, title: "资深军士", note: "带队穿越死寂甲板；最大生命上限再 +1，解锁专家枪手岗位。", bonus: { wounds: 2, weaponAttack: 0, weaponHit: 1 } },
  { rank: 5, threshold: 360, title: "连长", note: "以血与荣誉证明指挥资格；主武器攻击 +1，解锁连长与手枪近战组合。", bonus: { wounds: 2, weaponAttack: 1, weaponHit: 1 } },
];
export const ARMOR_NAMES: Record<AstartesArmorClass, string> = { tacticus: "战术甲（Tacticus）", phobos: "潜行甲（Phobos）", gravis: "重型甲（Gravis）" };
export const PAINT_NAMES: Record<string, string> = { ultramarine: "蔚蓝与金色", blood_angel: "深红与金色", raven: "黑曜与银白", salamander: "翠绿与暗金" };
export const ROLE_TIER: Record<string, number> = {
  intercessor_warrior: 1, intercessor_sergeant: 1,
  assault_intercessor_warrior: 2, assault_intercessor_grenadier: 2, assault_intercessor_sergeant: 2, eliminator_sniper: 3,
  intercessor_gunner: 4, heavy_intercessor_gunner: 4, space_marine_captain: 5,
};
/** 甲型由职责固定，不提供全职责任意穿甲。 */
export const ROLE_ARMOR: Record<string, AstartesArmorClass> = {
  intercessor_warrior: "tacticus", intercessor_sergeant: "tacticus", intercessor_gunner: "tacticus",
  assault_intercessor_warrior: "tacticus", assault_intercessor_grenadier: "tacticus", assault_intercessor_sergeant: "tacticus", space_marine_captain: "tacticus",
  eliminator_sniper: "phobos", heavy_intercessor_gunner: "gravis",
};
export function rankAtXp(xp: number): ExpeditionRank {
  if (!Number.isFinite(xp) || xp < 0) return EXPEDITION_RANKS[0];
  return [...EXPEDITION_RANKS].reverse().find((r) => xp >= r.threshold) ?? EXPEDITION_RANKS[0];
}
export function rankDef(rank: number): ExpeditionRank { return EXPEDITION_RANKS.find((r) => r.rank === rank) ?? EXPEDITION_RANKS[0]; }
export function roleUnlockedAt(role: string, rank: number): boolean { return (ROLE_TIER[role] ?? 99) <= rank; }
export function validRankBonus(rank: number, bonus: { wounds: number; weaponAttack: number; weaponHit: number }): boolean {
  const expected = rankDef(rank).bonus;
  return Number.isInteger(bonus.wounds) && Number.isInteger(bonus.weaponAttack) && Number.isInteger(bonus.weaponHit) && bonus.wounds === expected.wounds && bonus.weaponAttack === expected.weaponAttack && bonus.weaponHit === expected.weaponHit;
}
export function isArmorClass(value: unknown): value is AstartesArmorClass { return value === "tacticus" || value === "phobos" || value === "gravis"; }
export function paintKey(value: string): string { return Object.prototype.hasOwnProperty.call(PAINT_NAMES, value) ? value : "ultramarine"; }
export function campaignContextError(value: unknown, alpha?: readonly { id: string; role: string }[]): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "远征战斗来源必须是对象";
  const c = value as Record<string, unknown>;
  const keys = ["version","chapterId","nodeId","battleId","rank","bonus","roles","armor","paint"];
  if (Object.keys(c).some((k) => !keys.includes(k)) || keys.some((k) => !(k in c))) return "远征战斗来源字段不完整或含未知字段";
  if (c.version !== 1 || c.chapterId !== EXPEDITION_CHAPTER_ID) return "远征战斗来源版本或章节不受支持";
  if (typeof c.nodeId !== "string" || !c.nodeId.trim() || typeof c.battleId !== "string" || !c.battleId.trim()) return "远征节点或战斗编号无效";
  if (typeof c.rank !== "number" || !Number.isInteger(c.rank) || c.rank < 1 || c.rank > EXPEDITION_RANKS.length) return "远征军阶无效";
  if (!c.bonus || typeof c.bonus !== "object" || Array.isArray(c.bonus)) return "远征加值无效";
  const b = c.bonus as Record<string, unknown>;
  if (Object.keys(b).length !== 3 || typeof b.wounds !== "number" || typeof b.weaponAttack !== "number" || typeof b.weaponHit !== "number" || !validRankBonus(c.rank, b as {wounds:number;weaponAttack:number;weaponHit:number})) return "远征加值超出该军阶的有限额度";
  if (!c.armor || typeof c.armor !== "object" || Array.isArray(c.armor)) return "远征动力甲配置无效";
  const armor = c.armor as Record<string, unknown>;
  if (Object.keys(armor).some((id) => !isArmorClass(armor[id]))) return "远征动力甲型号无效";
  if (!c.roles || typeof c.roles !== "object" || Array.isArray(c.roles)) return "远征职责配置无效";
  const roles = c.roles as Record<string, unknown>;
  if (Object.keys(roles).length !== Object.keys(armor).length || Object.keys(roles).some((id) => !Object.prototype.hasOwnProperty.call(armor, id) || typeof roles[id] !== "string" || !Object.prototype.hasOwnProperty.call(ROLE_ARMOR, roles[id] as string))) return "远征职责与动力甲配置必须一一对应";
  if (Object.keys(roles).some((id) => armor[id] !== ROLE_ARMOR[roles[id] as string])) return "动力甲型号与该职责不匹配";
  if (Object.keys(roles).some((id) => !roleUnlockedAt(roles[id] as string, c.rank as number))) return "远征职责超出此军阶的合法编成";
  if (alpha) {
    if (Object.keys(armor).length !== alpha.length || alpha.some((op) => !(op.id in armor))) return "远征动力甲配置必须逐一对应我方干员";
    for (const op of alpha) {
      if (!roleUnlockedAt(op.role, c.rank) || armor[op.id] !== ROLE_ARMOR[op.role]) return "远征动力甲或职责超出此军阶的合法编成";
    }
  }
  if (typeof c.paint !== "string" || !Object.prototype.hasOwnProperty.call(PAINT_NAMES, c.paint)) return "远征涂装无效";
  return null;
}
