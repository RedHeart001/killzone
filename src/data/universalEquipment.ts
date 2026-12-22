import type { Weapon } from "../engine/types";

/**
 * Universal Equipment（通用装备）中与数据卡能力直接相关的武器档案。
 *
 * 来源：`[UE] p.2 EXPLOSIVE GRENADES`（universal-equipment 官方 PDF，gitignored
 * `data/sources/official/`；本地解析文本 `data/parsed/universal-equipment.txt`）：
 * - Frag grenade：ATK 4 / HIT 4+ / DMG 2/4 / Range 6"、Blast 2"、Saturate；
 * - Krak grenade：ATK 4 / HIT 4+ / DMG 4/5 / Range 6"、Piercing 1、Saturate。
 *
 * 通用装备的整队战前选择/次数台账（每次选择 2 枚、整队合计有限次数）尚未建模；
 * 本模块只服务 GRENADIER（[AOD] p.2）：「This operative can use frag and krak grenades ...
 * Doing so doesn't count towards any limited uses you have ... Whenever it's doing so, improve
 * the Hit stat of that weapon by 1.」因此在军表转换时把两枚手雷以 HIT 3+（4+ 改善 1）加入该干员武器表。
 */
export const UNIVERSAL_GRENADE_WEAPONS: readonly Weapon[] = [
  {
    id: "frag_grenade",
    name: "Frag grenade",
    kind: "ranged",
    atk: 4,
    hit: 4,
    dmgNormal: 2,
    dmgCrit: 4,
    rangeIn: 6,
    rules: [{ type: "blast", x: 2 }, { type: "saturate" }],
  },
  {
    id: "krak_grenade",
    name: "Krak grenade",
    kind: "ranged",
    atk: 4,
    hit: 4,
    dmgNormal: 4,
    dmgCrit: 5,
    rangeIn: 6,
    rules: [{ type: "piercing", x: 1 }, { type: "saturate" }],
  },
];

/**
 * GRENADIER（[AOD] p.2，Stage 67 §73）可用的手雷武器副本：
 * Hit stat 改善 1（4+ → 3+），其余数值按通用装备印刷值。每次调用返回新对象，避免共享可变状态。
 */
export function grenadierGrenadeWeapons(): Weapon[] {
  return UNIVERSAL_GRENADE_WEAPONS.map((weapon) => ({
    ...weapon,
    hit: weapon.hit - 1,
    rules: weapon.rules.map((rule) => ({ ...rule })),
  }));
}
