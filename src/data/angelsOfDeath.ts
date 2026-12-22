import type { ChapterTacticId } from "../engine/chapterTactics";
import type { Weapon, WeaponRule } from "../engine/types";

/**
 * Angels of Death 队伍的结构化数据（[AOD] p.1–8、p.11–14，2026-12 官方在线规则 PDF）。
 *
 * 只收录官方 PDF 印出的取值：
 * - 数据卡（[AOD] p.1–3）：APL / MOVE / SAVE / WOUNDS、关键词、武器档案、能力名；
 * - 编成（[AOD] p.4, p.12）：1 名 Leader 池（ASSAULT INTERCESSOR SERGEANT / INTERCESSOR SERGEANT /
 *   SPACE MARINE CAPTAIN）+ 5 名（ASSAULT INTERCESSOR GRENADIER / ASSAULT INTERCESSOR WARRIOR /
 *   ELIMINATOR SNIPER / HEAVY INTERCESSOR GUNNER / INTERCESSOR GUNNER / INTERCESSOR WARRIOR）；
 *   除 WARRIOR 外每种限 1；
 * - 勘误（[AOD] p.9–10，ERRATA AUGUST '26）：HEAVY INTERCESSOR GUNNER Move 改为 5"、补 Bolt pistol、
 *   DUELLER / RESOLUTE / SHARPSHOOTER / SIEGE SPECIALIST / SPACE MARINE CAPTAIN Heroic Leader 文案、
 *   删除「ELIMINATOR SNIPER 与 HEAVY INTERCESSOR GUNNER 不能同时编入」的限制；
 * - 无阵营选项系统（operativeChoice = null）：本队无需每名干员选 Mark。
 *
 * 规则原文见 rules-notes §45/§48/§49/§50/§73，不在代码中复述。
 * Astartes（重复 Shoot/Fight，Stage 42）、Chapter Tactics 8 项（Stage 43–45）、
 * SIEGE SPECIALIST 后半（Stage 49 §54）、8 条 ploy（Stage 60–65）与 Faction Equipment 4 项
 * （Stage 66 + §72A）均已接入；数据卡专属能力 7 项（Stage 67 §73：`AOD_ABILITY_RULES`）亦已接入。
 */

export type AngelOfDeathRole =
  | "assault_intercessor_sergeant"
  | "intercessor_sergeant"
  | "space_marine_captain"
  | "assault_intercessor_grenadier"
  | "assault_intercessor_warrior"
  | "eliminator_sniper"
  | "heavy_intercessor_gunner"
  | "intercessor_gunner"
  | "intercessor_warrior";

function ranged(
  id: string,
  name: string,
  atk: number,
  hit: number,
  dmgNormal: number,
  dmgCrit: number,
  rangeIn: number | null,
  rules: WeaponRule[],
): Weapon {
  return { id, name, kind: "ranged", atk, hit, dmgNormal, dmgCrit, rangeIn, rules };
}

function melee(
  id: string,
  name: string,
  atk: number,
  hit: number,
  dmgNormal: number,
  dmgCrit: number,
  rules: WeaponRule[],
): Weapon {
  return { id, name, kind: "melee", atk, hit, dmgNormal, dmgCrit, rangeIn: null, rules };
}

/**
 * 数据卡上出现的全部武器档案（NAME / ATK / HIT / DMG / WR 五栏，[AOD] p.1–3）。
 * 多档案武器（Plasma pistol / Bolt sniper rifle / Stalker bolt rifle / Heavy bolter /
 * Auxiliary grenade launcher）每个档案各占一个 Weapon，编成时由同一个选项一起带入。
 */
export const AOD_WEAPONS: Record<string, Weapon> = {
  // [AOD] p.1 Space Marine Captain
  plasma_pistol_standard: ranged("plasma_pistol_standard", "Plasma pistol (standard)", 4, 3, 3, 5, 8, [
    { type: "piercing", x: 1 },
  ]),
  plasma_pistol_supercharge: ranged("plasma_pistol_supercharge", "Plasma pistol (supercharge)", 4, 3, 4, 5, 8, [
    { type: "hot" },
    { type: "lethal", x: 5 },
    { type: "piercing", x: 1 },
  ]),
  power_fist: melee("power_fist", "Power fist", 5, 3, 5, 7, [{ type: "brutal" }]),

  // [AOD] p.1 Assault Intercessor Sergeant
  hand_flamer: ranged("hand_flamer", "Hand flamer", 4, 2, 3, 3, 6, [
    { type: "saturate" },
    { type: "torrent", x: 1 },
  ]),
  heavy_bolt_pistol: ranged("heavy_bolt_pistol", "Heavy bolt pistol", 4, 3, 3, 4, 8, [
    { type: "piercing_crits", x: 1 },
  ]),
  chainsword: melee("chainsword", "Chainsword", 5, 3, 4, 5, []),
  power_weapon: melee("power_weapon", "Power weapon", 5, 3, 4, 6, [{ type: "lethal", x: 5 }]),
  thunder_hammer: melee("thunder_hammer", "Thunder hammer", 5, 4, 5, 6, [
    { type: "shock" },
    { type: "stun" },
  ]),

  // [AOD] p.1 Intercessor Sergeant
  auto_bolt_rifle: ranged("auto_bolt_rifle", "Auto bolt rifle", 4, 3, 3, 4, null, [
    { type: "torrent", x: 1 },
  ]),
  bolt_rifle: ranged("bolt_rifle", "Bolt rifle", 4, 3, 3, 4, null, [{ type: "piercing_crits", x: 1 }]),
  stalker_bolt_rifle_heavy: ranged("stalker_bolt_rifle_heavy", "Stalker bolt rifle (heavy)", 4, 3, 3, 5, null, [
    { type: "heavy", only: ["dash"] },
    { type: "lethal", x: 5 },
    { type: "piercing_crits", x: 1 },
  ]),
  stalker_bolt_rifle_mobile: ranged("stalker_bolt_rifle_mobile", "Stalker bolt rifle (mobile)", 4, 3, 3, 4, null, []),
  fists: melee("fists", "Fists", 4, 3, 3, 4, []),

  // [AOD] p.2 Assault Intercessor Grenadier / Warrior / Heavy Intercessor Gunner
  // [AOD] p.10 勘误：HEAVY INTERCESSOR GUNNER 新增 Bolt pistol 武器档案
  bolt_pistol: ranged("bolt_pistol", "Bolt pistol", 4, 3, 3, 4, 8, []),
  heavy_bolter_focused: ranged("heavy_bolter_focused", "Heavy bolter (focused)", 5, 3, 4, 5, null, [
    { type: "piercing_crits", x: 1 },
  ]),
  heavy_bolter_sweeping: ranged("heavy_bolter_sweeping", "Heavy bolter (sweeping)", 4, 3, 4, 5, null, [
    { type: "piercing_crits", x: 1 },
    { type: "torrent", x: 1 },
  ]),

  // [AOD] p.3 Intercessor Gunner / Intercessor Warrior / Eliminator Sniper
  auxiliary_grenade_launcher_frag: ranged(
    "auxiliary_grenade_launcher_frag",
    "Auxiliary grenade launcher (frag)",
    4,
    3,
    2,
    4,
    null,
    [{ type: "blast", x: 2 }],
  ),
  auxiliary_grenade_launcher_krak: ranged(
    "auxiliary_grenade_launcher_krak",
    "Auxiliary grenade launcher (krak)",
    4,
    3,
    4,
    5,
    null,
    [{ type: "piercing", x: 1 }],
  ),
  bolt_sniper_rifle_executioner: ranged(
    "bolt_sniper_rifle_executioner",
    "Bolt sniper rifle (executioner)",
    4,
    2,
    3,
    4,
    null,
    [
      { type: "heavy", only: ["dash"] },
      { type: "saturate" },
      // [AOD] p.3 数据卡印「Seek Light」：Stage 47（§52）起用独立的 seek_light 规则（只忽略 Light 掩体）。
      { type: "seek_light" },
      { type: "silent" },
    ],
  ),
  bolt_sniper_rifle_hyperfrag: ranged(
    "bolt_sniper_rifle_hyperfrag",
    "Bolt sniper rifle (hyperfrag)",
    4,
    2,
    2,
    4,
    null,
    [
      { type: "blast", x: 1 },
      { type: "heavy", only: ["dash"] },
      { type: "silent" },
    ],
  ),
  bolt_sniper_rifle_mortis: ranged(
    "bolt_sniper_rifle_mortis",
    "Bolt sniper rifle (mortis)",
    4,
    2,
    3,
    3,
    null,
    [
      { type: "devastating", x: 3 },
      { type: "heavy", only: ["dash"] },
      { type: "piercing", x: 1 },
      { type: "silent" },
    ],
  ),
};

export interface AodWeaponOption {
  id: string;
  name: string;
  weaponIds: string[];
}

/**
 * 数据卡装备选项：选项名对应编成列表（[AOD] p.4、p.12）里的选择名。
 * `weaponIds` 指向 `AOD_WEAPONS` 的全部档案（多档案武器一次带入多件）。
 */
export const AOD_WEAPON_OPTIONS: Record<string, AodWeaponOption> = {
  plasma_pistol: {
    id: "plasma_pistol",
    name: "Plasma pistol",
    weaponIds: ["plasma_pistol_standard", "plasma_pistol_supercharge"],
  },
  hand_flamer: { id: "hand_flamer", name: "Hand flamer", weaponIds: ["hand_flamer"] },
  heavy_bolt_pistol: { id: "heavy_bolt_pistol", name: "Heavy bolt pistol", weaponIds: ["heavy_bolt_pistol"] },
  chainsword: { id: "chainsword", name: "Chainsword", weaponIds: ["chainsword"] },
  power_fist: { id: "power_fist", name: "Power fist", weaponIds: ["power_fist"] },
  power_weapon: { id: "power_weapon", name: "Power weapon", weaponIds: ["power_weapon"] },
  thunder_hammer: { id: "thunder_hammer", name: "Thunder hammer", weaponIds: ["thunder_hammer"] },
  auto_bolt_rifle: { id: "auto_bolt_rifle", name: "Auto bolt rifle", weaponIds: ["auto_bolt_rifle"] },
  bolt_rifle: { id: "bolt_rifle", name: "Bolt rifle", weaponIds: ["bolt_rifle"] },
  stalker_bolt_rifle: {
    id: "stalker_bolt_rifle",
    name: "Stalker bolt rifle",
    weaponIds: ["stalker_bolt_rifle_heavy", "stalker_bolt_rifle_mobile"],
  },
  fists: { id: "fists", name: "Fists", weaponIds: ["fists"] },
  bolt_pistol: { id: "bolt_pistol", name: "Bolt pistol", weaponIds: ["bolt_pistol"] },
  heavy_bolter: {
    id: "heavy_bolter",
    name: "Heavy bolter",
    weaponIds: ["heavy_bolter_focused", "heavy_bolter_sweeping"],
  },
  auxiliary_grenade_launcher: {
    id: "auxiliary_grenade_launcher",
    name: "Auxiliary grenade launcher",
    weaponIds: ["auxiliary_grenade_launcher_frag", "auxiliary_grenade_launcher_krak"],
  },
  bolt_sniper_rifle: {
    id: "bolt_sniper_rifle",
    name: "Bolt sniper rifle",
    weaponIds: [
      "bolt_sniper_rifle_executioner",
      "bolt_sniper_rifle_hyperfrag",
      "bolt_sniper_rifle_mortis",
    ],
  },
};

export interface AodDatasheet {
  role: AngelOfDeathRole;
  /** 数据卡名（[AOD] p.1–3）。 */
  name: string;
  apl: number;
  moveIn: number;
  save: number;
  wounds: number;
  /**
   * 基座直径（mm，数据卡右下角印刷；[AOD] p.1–3）：
   * 40mm = Space Marine Captain / Heavy Intercessor Gunner / Eliminator Sniper，其余 32mm。
   */
  baseMm: number;
  /** 数据卡底部关键词原文（大写）。 */
  keywords: string[];
  /** 数据卡专属规则 / 专属动作的标识（原文见 rules-notes §45，未接入引擎）。 */
  abilities: string[];
  /** 编成列表允许的装备选项组合（[AOD] p.4、p.12）；每组是若干选项 id。 */
  allowedLoadouts: string[][];
  leader: boolean;
  /** 除 WARRIOR 外每种只能编入一次（[AOD] p.12）。 */
  unique: boolean;
  source: string;
}

const LEADER_MELEE = ["chainsword", "power_fist", "power_weapon", "thunder_hammer"];
const SERGEANT_RIFLES = ["auto_bolt_rifle", "bolt_rifle", "stalker_bolt_rifle"];
const GUNNER_RIFLES = ["auto_bolt_rifle", "bolt_rifle", "stalker_bolt_rifle"];

/** 9 张 Angels of Death 数据卡与编成选项（[AOD] p.1–4、p.10、p.12）。 */
export const AOD_DATASHEETS: Record<AngelOfDeathRole, AodDatasheet> = {
  assault_intercessor_sergeant: {
    role: "assault_intercessor_sergeant",
    baseMm: 32,
    name: "Assault Intercessor Sergeant",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 15,
    keywords: ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "LEADER", "ASSAULT INTERCESSOR", "SERGEANT"],
    abilities: ["doctrine_warfare", "chapter_veteran"],
    allowedLoadouts: [
      ...["hand_flamer", "heavy_bolt_pistol"].flatMap((pistol) =>
        LEADER_MELEE.map((meleeId) => [pistol, meleeId]),
      ),
      ["plasma_pistol", "chainsword"],
    ],
    leader: true,
    unique: true,
    source: "[AOD] p.1, p.4, p.10, p.12",
  },
  intercessor_sergeant: {
    role: "intercessor_sergeant",
    baseMm: 32,
    name: "Intercessor Sergeant",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 15,
    keywords: ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "LEADER", "INTERCESSOR", "SERGEANT"],
    abilities: ["doctrine_warfare", "chapter_veteran"],
    allowedLoadouts: [
      ...SERGEANT_RIFLES.flatMap((rifle) =>
        ["chainsword", "fists", "power_fist", "power_weapon", "thunder_hammer"].map((meleeId) => [
          rifle,
          meleeId,
        ]),
      ),
    ],
    leader: true,
    unique: true,
    source: "[AOD] p.1, p.2, p.4, p.10, p.12",
  },
  space_marine_captain: {
    role: "space_marine_captain",
    baseMm: 40,
    name: "Space Marine Captain",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 15,
    keywords: ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "LEADER", "SPACE MARINE CAPTAIN"],
    abilities: ["heroic_leader", "iron_halo"],
    allowedLoadouts: [["plasma_pistol", "power_fist"]],
    leader: true,
    unique: true,
    source: "[AOD] p.1, p.4, p.10, p.12",
  },
  assault_intercessor_grenadier: {
    role: "assault_intercessor_grenadier",
    baseMm: 32,
    name: "Assault Intercessor Grenadier",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 14,
    keywords: ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "ASSAULT INTERCESSOR", "GRENADIER"],
    abilities: ["grenadier"],
    allowedLoadouts: [["heavy_bolt_pistol", "chainsword"]],
    leader: false,
    unique: true,
    source: "[AOD] p.2, p.4, p.12",
  },
  assault_intercessor_warrior: {
    role: "assault_intercessor_warrior",
    baseMm: 32,
    name: "Assault Intercessor Warrior",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 14,
    keywords: ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "ASSAULT INTERCESSOR", "WARRIOR"],
    abilities: [],
    allowedLoadouts: [["heavy_bolt_pistol", "chainsword"]],
    leader: false,
    unique: false,
    source: "[AOD] p.2, p.4, p.12",
  },
  eliminator_sniper: {
    role: "eliminator_sniper",
    baseMm: 40,
    name: "Eliminator Sniper",
    apl: 3,
    moveIn: 7,
    save: 3,
    wounds: 12,
    keywords: ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "ELIMINATOR", "SNIPER"],
    abilities: ["camo_cloak", "optics"],
    allowedLoadouts: [["bolt_pistol", "bolt_sniper_rifle", "fists"]],
    leader: false,
    unique: true,
    source: "[AOD] p.3, p.4, p.12",
  },
  heavy_intercessor_gunner: {
    role: "heavy_intercessor_gunner",
    baseMm: 40,
    name: "Heavy Intercessor Gunner",
    apl: 3,
    moveIn: 5,
    save: 3,
    wounds: 18,
    keywords: ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "HEAVY INTERCESSOR", "GUNNER"],
    abilities: [],
    allowedLoadouts: [["bolt_pistol", "heavy_bolter", "fists"]],
    leader: false,
    unique: true,
    source: "[AOD] p.2, p.4, p.10, p.12",
  },
  intercessor_gunner: {
    role: "intercessor_gunner",
    baseMm: 32,
    name: "Intercessor Gunner",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 14,
    keywords: ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "INTERCESSOR", "GUNNER"],
    abilities: [],
    allowedLoadouts: GUNNER_RIFLES.map((rifle) => [
      "bolt_pistol",
      "auxiliary_grenade_launcher",
      rifle,
      "fists",
    ]),
    leader: false,
    unique: true,
    source: "[AOD] p.3, p.4, p.12",
  },
  intercessor_warrior: {
    role: "intercessor_warrior",
    baseMm: 32,
    name: "Intercessor Warrior",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 14,
    keywords: ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "INTERCESSOR", "WARRIOR"],
    abilities: [],
    allowedLoadouts: GUNNER_RIFLES.map((rifle) => [rifle, "fists"]),
    leader: false,
    unique: false,
    source: "[AOD] p.3, p.4, p.12",
  },
};

/** 阵营 Archetypes（[AOD] p.4、p.12）：仅记录，未参与编成校验。 */
export const AOD_ARCHETYPES = ["SECURITY", "SEEK & DESTROY"] as const;

/** 阵营规则标识（[AOD] p.4–8）：原文见 rules-notes §45，未接入引擎。 */
export const AOD_FACTION_RULES = ["astartes", "chapter_tactics"] as const;

/**
 * Chapter Tactics（[AOD] p.4–5；DUELLER / RESOLUTE / SHARPSHOOTER / SIEGE SPECIALIST 另见 p.10 勘误）。
 * 开局为队伍选主、副各一项（可只选一项），同一项不叠加。
 * `implemented` 标记是否已接入引擎（未接入项仅登记原文、界面不提供选择，见 rules-notes §48/§49）。
 */
export interface AodChapterTacticDef {
  id: ChapterTacticId;
  /** 官方名（数据卡原文大写）。 */
  name: string;
  /** 官方原文（p.4–5 正文；p.10 勘误改写的条目取勘误文本）。 */
  text: string;
  source: string;
  implemented: boolean;
}

export const AOD_CHAPTER_TACTICS: readonly AodChapterTacticDef[] = [
  {
    id: "aggressive",
    name: "AGGRESSIVE",
    text: "This operative's melee weapons have the Rending weapon rule.",
    source: "[AOD] p.4",
    implemented: true,
  },
  {
    id: "dueller",
    name: "DUELLER",
    text: "Whenever this operative is fighting or retaliating, each of your normal successes can block one unresolved critical success (unless the enemy operative's weapon has the Brutal weapon rule).",
    source: "[AOD] p.4, p.10",
    implemented: true,
  },
  {
    id: "resolute",
    name: "RESOLUTE",
    text: "You can ignore any changes to this operative's APL stat and it isn't affected by enemy operatives' Shock weapon rule.",
    source: "[AOD] p.4, p.10",
    implemented: true,
  },
  {
    id: "stealthy",
    name: "STEALTHY",
    text: "Whenever an operative is shooting this operative, if you can retain any cover saves, you can retain one additional cover save, or you can retain one cover save as a critical success instead. This isn't cumulative with improved cover saves from Vantage terrain.",
    source: "[AOD] p.5",
    implemented: true,
  },
  {
    id: "mobile",
    name: "MOBILE",
    text: "This operative can perform the Fall Back action for 1 less AP. This operative can perform the Charge action while within control range of an enemy operative, and can leave that operative's control range to do so (but then normal requirements for that move apply).",
    source: "[AOD] p.5",
    implemented: true,
  },
  {
    id: "hardy",
    name: "HARDY",
    text: "Whenever an operative is shooting this operative, defence dice results of 5+ are critical successes.",
    source: "[AOD] p.5, p.9",
    implemented: true,
  },
  {
    id: "sharpshooter",
    name: "SHARPSHOOTER",
    text: "Whenever this operative is shooting during an activation in which it hasn't performed the Charge, Fall Back or Reposition action, its bolt weapons have the Accurate 1 and Severe weapon rules.",
    source: "[AOD] p.5, p.10",
    implemented: true,
  },
  {
    id: "siege_specialist",
    name: "SIEGE SPECIALIST",
    text: "This operative's ranged weapons have the Saturate weapon rule. Whenever this operative is fighting or retaliating, enemy operatives cannot assist.",
    source: "[AOD] p.5, p.10",
    implemented: true,
  },
];

/** 已接入引擎的 Chapter Tactic id（界面只提供这些选项）。 */
export const AOD_IMPLEMENTED_CHAPTER_TACTIC_IDS: readonly ChapterTacticId[] = AOD_CHAPTER_TACTICS.filter(
  (t) => t.implemented,
).map((t) => t.id);

/** 数据卡专属能力标识 → 原文名（[AOD] p.1–3）。 */
export const AOD_ABILITY_NAMES: Record<string, string> = {
  heroic_leader: "Heroic Leader",
  iron_halo: "Iron Halo",
  doctrine_warfare: "Doctrine Warfare",
  chapter_veteran: "Chapter Veteran",
  grenadier: "Grenadier",
  camo_cloak: "Camo Cloak",
  optics: "OPTICS",
};

export interface AodAbilityRule {
  id: string;
  name: string;
  /** [AOD] p.1–3 印刷原文（p.10 勘误版已并入）。 */
  text: string;
  source: string;
  implemented: boolean;
  effects: string[];
}

/**
 * Angels of Death 数据卡专属能力 7 项（[AOD] p.1–3；p.10 勘误更新 Heroic Leader / Doctrine Warfare）。
 * 原文由 `data/parsed/aod-pdfjs.txt` 与 p.10 勘误人工核对转录（本地 PDF 不入库）。
 * 引擎按数据卡关键词推导能力归属（`src/engine/abilities.ts`），不新增 `Operative.abilities` 状态键。
 */
export const AOD_ABILITY_RULES: readonly AodAbilityRule[] = [
  {
    id: "heroic_leader",
    name: "Heroic Leader",
    text: "Once per turning point, you can do one of the following: • Use a firefight ploy for 0CP if this is the specified ANGEL OF DEATH operative (excluding Command Re-roll). • Use the Combat Doctrine strategy ploy when you activate a friendly ANGEL OF DEATH operative if this operative is in the killzone and isn't within control range of enemy operatives (pay its CP cost as normal). Note that you cannot do so if you've already used that ploy during this turning point. • Use the Adjust Doctrine firefight ploy for 0CP if this operative is in the killzone and isn't within control range of enemy operatives.",
    source: "[AOD] p.1, p.10",
    implemented: true,
    effects: [
      "once_per_tp_one_of_three_options",
      "firefight_ploy_0cp_when_specified_operative",
      "combat_doctrine_at_activation_when_in_killzone_and_outside_enemy_control_range",
      "adjust_doctrine_0cp_when_in_killzone_and_outside_enemy_control_range",
    ],
  },
  {
    id: "iron_halo",
    name: "Iron Halo",
    text: "Once per battle, when an attack dice inflicts Normal Dmg on this operative, you can ignore that inflicted damage.",
    source: "[AOD] p.1",
    implemented: true,
    effects: ["once_per_battle_ignore_one_normal_dmg_attack_die"],
  },
  {
    id: "doctrine_warfare",
    name: "Doctrine Warfare",
    text: "You can do each of the following once per battle: • When you would use the Combat Doctrine strategy ploy and then select Assault, if this operative is in the killzone, it costs you 0CP (Assault Intercessor Sergeant). • When you would use the Combat Doctrine strategy ploy and then select Devastator, if this operative is in the killzone, it costs you 0CP (Intercessor Sergeant). • When you would use the Combat Doctrine strategy ploy and then select Tactical, if this operative is in the killzone, it costs you 0CP.",
    source: "[AOD] p.1–2, p.10",
    implemented: true,
    effects: [
      "combat_doctrine_assault_or_devastator_0cp_once_per_battle_if_in_killzone",
      "combat_doctrine_tactical_0cp_once_per_battle_if_in_killzone",
    ],
  },
  {
    id: "chapter_veteran",
    name: "Chapter Veteran",
    text: "At the end of the Select Operatives step, if this operative is selected for deployment, select one additional CHAPTER TACTIC for it to have for the battle. Unlike primary and secondary CHAPTER TACTICS, you don't have to select the same one for each battle in a campaign or tournament.",
    source: "[AOD] p.1–2",
    implemented: true,
    effects: ["additional_third_chapter_tactic_for_this_operative"],
  },
  {
    id: "grenadier",
    name: "Grenadier",
    text: "This operative can use frag and krak grenades (see universal equipment). Doing so doesn't count towards any limited uses you have (i.e. if you also select those grenades from equipment for other operatives). Whenever it's doing so, improve the Hit stat of that weapon by 1.",
    source: "[AOD] p.2",
    implemented: true,
    effects: ["frag_and_krak_grenades_with_hit_improved_by_1"],
  },
  {
    id: "camo_cloak",
    name: "Camo Cloak",
    text: "Whenever an operative is shooting this operative, ignore the Saturate weapon rule. This operative has the Stealthy CHAPTER TACTIC. If you selected that CHAPTER TACTIC, you can do both of its options (i.e. retain two cover saves – one normal and one critical success).",
    source: "[AOD] p.3",
    implemented: true,
    effects: [
      "ignore_saturate_when_shot",
      "has_stealthy_chapter_tactic",
      "double_stealthy_cover_saves_when_stealthy_selected",
    ],
  },
  {
    id: "optics",
    name: "OPTICS",
    text: "1AP. Until the start of this operative's next activation, whenever it's shooting, enemy operatives cannot be obscured. This operative cannot perform this action while within control range of an enemy operative.",
    source: "[AOD] p.3",
    implemented: true,
    effects: ["1ap_unique_action_cannot_shoot_obscured_until_next_activation"],
  },
];

/** 已接入引擎的数据卡能力 id 列表（界面/测试用）。 */
export const AOD_IMPLEMENTED_ABILITY_IDS: readonly string[] = AOD_ABILITY_RULES.filter(
  (rule) => rule.implemented,
).map((rule) => rule.id);
