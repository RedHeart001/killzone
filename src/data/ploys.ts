import type { TeamPloy } from "./team";

/**
 * Legionaries 的 Strategy / Firefight ploys（[LG] p.6–8，勘误 [LG] p.11）。
 *
 * 只收录官方 PDF 印出的 ploy 名称、费用、时机与原文；未接入引擎的效果在
 * `implemented` / `effects` 中显式标注，不在界面或引擎里伪造效果。
 * 引擎不 import 数据层：效果判定按 ploy id（如 `fickle_fates`）读取状态。
 */
export const LEGIONARY_PLOYS: readonly TeamPloy[] = [
  {
    id: "blood_for_the_blood_god",
    name: "BLOOD FOR THE BLOOD GOD",
    kind: "strategy",
    faction: "legionaries",
    cpCost: 1,
    phase: "strategy",
    text: [
      "Whenever a friendly LEGIONARY operative (excluding KHORNE) is fighting, the first time you strike during that sequence, inflict 1 additional damage (to a maximum of 7).",
      "Add 1 to both Dmg stats of friendly LEGIONARY KHORNE operatives' melee weapons (to a maximum of 7).",
    ].join("\n"),
    source: "[LG] p.6, p.11",
    implemented: true,
    effects: [
      "non_khorne_first_strike_dmg_plus_1_cap_7",
      "khorne_melee_dmg_plus_1_cap_7",
    ],
  },
  {
    id: "implacable",
    name: "IMPLACABLE",
    kind: "strategy",
    faction: "legionaries",
    cpCost: 1,
    phase: "strategy",
    text: [
      "Whenever an operative is shooting a friendly LEGIONARY operative, weapons with the Piercing 1 weapon rule have the Piercing Crits 1 weapon rule instead.",
      "You can ignore any changes to the stats of friendly LEGIONARY NURGLE operatives from being injured (including their weapons' stats).",
    ].join("\n"),
    source: "[LG] p.6, p.11",
    implemented: true,
    effects: ["piercing_1_to_piercing_crits_1_vs_legionary", "nurgle_ignore_injured"],
  },
  {
    id: "quicksilver_speed",
    name: "QUICKSILVER SPEED",
    kind: "strategy",
    faction: "legionaries",
    cpCost: 1,
    phase: "strategy",
    text: [
      "Whenever a friendly LEGIONARY operative that performed an action in which it moved during this turning point is fighting or retaliating, worsen the Hit stat of the enemy operative's melee weapons by 1.",
      "Whenever an operative is shooting a friendly LEGIONARY SLAANESH operative more than 6\" from it that performed an action in which it moved during this turning point, worsen the Hit stat of the enemy operative's weapons by 1.",
      "In all cases for this ploy, this isn't cumulative with being injured.",
    ].join("\n"),
    source: "[LG] p.7, p.11",
    implemented: true,
    effects: ["moved_friendly_worsen_enemy_melee_hit", "moved_slaanesh_far_worsen_enemy_shoot_hit"],
  },
  {
    id: "fickle_fates",
    name: "FICKLE FATES",
    kind: "strategy",
    faction: "legionaries",
    cpCost: 1,
    phase: "strategy",
    text: [
      "Whenever a friendly LEGIONARY operative is shooting a ready enemy operative, that friendly operative's ranged weapons have the Balanced weapon rule; if the weapon already has that weapon rule (e.g. reaper chaincannon), it has the Relentless weapon rule.",
      "Whenever an operative is shooting a ready friendly LEGIONARY TZEENTCH operative, in the Roll Defence Dice step, if you retain any critical successes, you can retain one of your fails as a normal success instead of discarding it.",
    ].join("\n"),
    source: "[LG] p.7, p.11",
    implemented: true,
    effects: [
      "grant_balanced_or_relentless_vs_ready",
      "tzeentch_retain_fail_as_normal_on_crit",
    ],
  },
  {
    id: "unending_bloodshed",
    name: "UNENDING BLOODSHED",
    kind: "firefight",
    faction: "legionaries",
    cpCost: 1,
    phase: "firefight:incapacitated_while_fighting",
    text: "Use this firefight ploy when a friendly LEGIONARY KHORNE operative is incapacitated while fighting or retaliating. You can strike the enemy operative in that sequence with one of your unresolved successes before it's removed from the killzone.",
    source: "[LG] p.7",
    implemented: true,
    effects: ["khorne_incapacitated_fight_strike_before_removal"],
  },
  {
    id: "mutability_and_change",
    name: "MUTABILITY AND CHANGE",
    kind: "firefight",
    faction: "legionaries",
    cpCost: 1,
    phase: "firefight:activated",
    text: [
      "Use this firefight ploy when a friendly LEGIONARY TZEENTCH operative is activated. Until the end of that operative's activation, add 1 to its APL stat, but it cannot perform the same action more than once during that activation.",
      "If it's a WARRIOR operative, that operative's Marks of Chaos keyword cannot be changed during this turning point (see Infernal Pact additional rule).",
    ].join("\n"),
    source: "[LG] p.7, p.11",
    implemented: true,
    effects: [
      "tzeentch_apl_plus_1_no_repeat",
      // Stage 57（§62）：WARRIOR 的 Marks of Chaos 关键词在本 TP 内不能改变（Infernal Pact 附加规则）。
      "warrior_marks_of_chaos_lock_this_tp",
    ],
  },
  {
    id: "malignant_aura",
    name: "MALIGNANT AURA",
    kind: "firefight",
    faction: "legionaries",
    cpCost: 1,
    phase: "firefight:shoot_target",
    text: "Use this firefight ploy when a friendly LEGIONARY NURGLE operative is performing the Shoot action, when you select a valid target. Until the end of that action, whenever that friendly operative is shooting an enemy operative within 3\" of it (i.e. including secondary targets, if any), that friendly operative's ranged weapons have the Piercing 1 weapon rule.",
    source: "[LG] p.8",
    implemented: true,
    effects: ["nurgle_shoot_within_3_piercing_1"],
  },
  {
    id: "sickening_captivation",
    name: "SICKENING CAPTIVATION",
    kind: "firefight",
    faction: "legionaries",
    cpCost: 1,
    phase: "firefight:activation",
    text: "Use this firefight ploy during a friendly LEGIONARY SLAANESH operative's activation, before or after it performs an action. Select one enemy operative visible to and within 4\" of that friendly operative. Until the end of that enemy operative's next activation, subtract 1 from its APL stat.",
    source: "[LG] p.8",
    implemented: true,
    effects: ["slaanesh_enemy_visible_within_4_apl_minus_1"],
  },
];

/**
 * Angels of Death 的 Strategy / Firefight ploys（[AOD] p.6–7）。
 *
 * 只收录官方 PDF 印出的名称、费用、时机与原文；未接入引擎的效果在
 * `implemented` / `effects` 中显式标注（Stage 60 仅接入 Shock Assault 的 Fight 变体）。
 */
export const ANGEL_OF_DEATH_PLOYS: readonly TeamPloy[] = [
  {
    id: "combat_doctrine",
    name: "COMBAT DOCTRINE",
    kind: "strategy",
    faction: "angels_of_death",
    cpCost: 1,
    phase: "strategy",
    text: [
      "Select one COMBAT DOCTRINE from those presented below. Whenever a friendly ANGEL OF DEATH operative is X, its weapons have the Balanced weapon rule. X is the COMBAT DOCTRINE you selected.",
      "• Devastator Doctrine: Shooting an operative more than 6\" from it.",
      "• Tactical Doctrine: Shooting an operative within 6\" of it.",
      "• Assault Doctrine: Fighting or retaliating.",
    ].join("\n"),
    source: "[AOD] p.6",
    implemented: true,
    effects: ["balanced_vs_far_6", "balanced_vs_near_6", "balanced_fighting_retaliating"],
  },
  {
    id: "and_they_shall_know_no_fear",
    name: "AND THEY SHALL KNOW NO FEAR",
    kind: "strategy",
    faction: "angels_of_death",
    cpCost: 1,
    phase: "strategy",
    text: "You can ignore any changes to the stats of friendly ANGEL OF DEATH operatives from being injured (including their weapons' stats).",
    source: "[AOD] p.6",
    implemented: true,
    effects: ["aod_ignore_injured_stat_changes"],
  },
  {
    id: "adaptive_tactics",
    name: "ADAPTIVE TACTICS",
    kind: "strategy",
    faction: "angels_of_death",
    cpCost: 1,
    phase: "strategy",
    text: "Change your secondary CHAPTER TACTIC. Note this ploy only lasts until the end of the turning point, at which point your original secondary CHAPTER TACTIC returns.",
    source: "[AOD] p.6",
    implemented: true,
    effects: ["temporary_swap_secondary_chapter_tactic"],
  },
  {
    id: "indomitus",
    name: "INDOMITUS",
    kind: "strategy",
    faction: "angels_of_death",
    cpCost: 1,
    phase: "strategy",
    text: "Whenever an operative is shooting a friendly ANGEL OF DEATH operative, if you roll two or more fails, you can discard one of them to retain another as a normal success instead.",
    source: "[AOD] p.6",
    implemented: true,
    effects: ["defence_fails_ge_2_retain_one_fail_as_normal"],
  },
  {
    id: "adjust_doctrine",
    name: "ADJUST DOCTRINE",
    kind: "firefight",
    faction: "angels_of_death",
    cpCost: 1,
    phase: "firefight:activation",
    text: "Use this firefight ploy during a friendly ANGEL OF DEATH operative's activation, before or after it performs an action. If you've used the Combat Doctrine strategy ploy during this turning point, change the COMBAT DOCTRINE you selected.",
    source: "[AOD] p.6",
    implemented: true,
    effects: ["change_combat_doctrine"],
  },
  {
    id: "transhuman_physiology",
    name: "TRANSHUMAN PHYSIOLOGY",
    kind: "firefight",
    faction: "angels_of_death",
    cpCost: 1,
    phase: "firefight:defence_roll",
    text: "Use this firefight ploy when an operative is shooting a friendly ANGEL OF DEATH operative, in the Roll Defence Dice step. You can retain one of your normal successes as a critical success instead.",
    source: "[AOD] p.7",
    implemented: true,
    effects: ["defence_convert_one_normal_to_critical"],
  },
  {
    id: "shock_assault",
    name: "SHOCK ASSAULT",
    kind: "firefight",
    faction: "angels_of_death",
    cpCost: 1,
    phase: "firefight:fight_after_charge",
    text: [
      "Use this firefight ploy when a friendly ANGEL OF DEATH operative is performing the Fight action during an activation in which it performed the Charge action, at the start of the Resolve Attack Dice step. Until the end of that action:",
      "• Its melee weapon has the Shock weapon rule.",
      "• The first time you strike during that sequence, inflict 1 additional damage (to a maximum of 7).",
    ].join("\n"),
    source: "[AOD] p.7",
    implemented: true,
    effects: ["charged_activation_fight_shock_and_first_strike_plus_1_cap_7"],
  },
  {
    id: "wrath_of_vengeance",
    name: "WRATH OF VENGEANCE",
    kind: "firefight",
    faction: "angels_of_death",
    cpCost: 1,
    phase: "firefight:counteracting",
    text: "Use this firefight ploy when a friendly ANGEL OF DEATH operative is counteracting. It can perform an additional 1AP action for free during that counteraction, but both actions must be different.",
    source: "[AOD] p.7",
    implemented: true,
    effects: ["counteract_extra_free_1ap_action_different_kind"],
  },
];


/**
 * 通用 Firefight ploy：Command Re-roll（[LR] p.1，Stage 61 §66）。
 * 所有队伍可用、不受「每 TP 每种一次」限制（不写入 firefightPloysUsed，仅按次扣 1CP）。
 * 不挂在任何队伍的 ploys 列表上；界面/测试按 id 读取本条数据。
 */
export const COMMAND_RE_ROLL: TeamPloy = {
  id: "command_re_roll",
  name: "COMMAND RE-ROLL",
  kind: "firefight",
  faction: "universal",
  cpCost: 1,
  phase: "firefight:roll",
  text: "Use this firefight ploy when you are rolling your attack or defence dice. You can re-roll one of your dice.",
  source: "[LR] p.1",
  implemented: true,
  effects: ["reroll_one_own_attack_or_defence_die"],
};

/** 所有通用 ploy（不隶属任何队伍定义；目前仅 Command Re-roll）。 */
export const UNIVERSAL_PLOYS: readonly TeamPloy[] = [COMMAND_RE_ROLL];
