import type { MissionRulesDef } from "../mission";

/**
 * 官方任务包规则数据：Hivestorm Launch Event Mission — The Great Gun Fires。
 *
 * 来源：Warhammer Community 官方 PDF
 * `killteam_missionpacks_hivestorm_eng_07.10.24.pdf`（07/10/2024，共 2 页；
 * 本地副本在 gitignored 的 `data/sources/official/missions/`）。
 *
 * 纪律（§32）：
 * - 每条取值都标注 PDF 页序（p.2）与章节；p.1 只声明「使用 Team Core Book 的
 *   game sequence 与 Transmission crit op」；
 * - 该免费 2 页 PDF **不含**任务地图 / objective marker 数量与坐标 / 部署区多边形 /
 *   Transmission crit op / game sequence（后两者在付费 Team Core Book）——因此这里只登记
 *   规则数据，不编造坐标，也不放进生产 `MISSION_REGISTRY`；
 * - 可结算部分经 `missionRulesToRuntime` 进入 `GameState.missionRules`：VP、每 TP 规则、
 *   setup rule 与 mission action（§33–§37）；未接引擎的项（SUPPORT 距离 +3"）仍在
 *   rules-notes 显式列缺口。
 */

export const HIVESTORM_GREAT_GUN_FIRES_ID = "hivestorm_the_great_gun_fires" as const;

export const HIVESTORM_GREAT_GUN_FIRES_SOURCE =
  "[HG] p.2 The Great Gun Fires（Hivestorm Launch Event Mission，07/10/2024）" as const;

const HG_VICTORY_POINTS = "[HG] p.2 VICTORY POINTS";
const HG_MISSION_ACTION = "[HG] p.2 MISSION ACTION · INITIATE TRANSMISSION";
const HG_MISSION_RULES = "[HG] p.2 MISSION RULES";

export const HIVESTORM_GREAT_GUN_FIRES_RULES: MissionRulesDef = {
  source: HIVESTORM_GREAT_GUN_FIRES_SOURCE,
  note:
    "[HG] p.1 声明本任务使用 Team Core Book 的 game sequence 与 Transmission crit op；" +
    "免费 2 页 PDF 只有规则正文（p.2），没有任务地图、objective marker 数量/坐标与部署区多边形，" +
    "也没有 crit op / game sequence 规则，所以只登记可核对数据、不编造地图坐标。",
  vpFromTp: 2, // "At the end of each turning point after the first"
  battleEndsAfterTp: 4, // "The battle ends after four turning points have been completed."
  vpRules: [
    {
      id: "any_transmitting_objective",
      condition: { kind: "controls_any_transmitting" },
      vp: 1,
      source: `${HG_VICTORY_POINTS}：「If friendly operatives control any transmitting objective markers, you score 1VP.」`,
    },
    {
      id: "more_transmitting_objectives_than_enemy",
      condition: { kind: "controls_more_transmitting_than_enemy" },
      vp: 1,
      source:
        `${HG_VICTORY_POINTS}：「If friendly operatives control more transmitting objective markers ` +
        `than enemy operatives do, you score 1VP.」`,
    },
  ],
  setupRules: [
    {
      kind: "random_massif_ballistus_edge",
      when: "set_up_the_battle",
      pool: "neutral_killzone_edge",
      source:
        `${HG_MISSION_RULES} · Facing the Firing：「In the Set up the Battle step, randomly determine ` +
        `one neutral killzone edge to also be the Massif Ballistus killzone edge.」`,
    },
  ],
  turningPointRules: [
    {
      tp: 1,
      kind: "move_stat_modifier",
      deltaIn: 1,
      duration: "until_end_of_tp",
      source:
        `${HG_MISSION_RULES} · Turning Point 1: Hymnals of Firing：「Add 1" to the Move stat of ` +
        `operatives until the end of the turning point.」`,
    },
    {
      tp: 1,
      kind: "support_distance_modifier",
      deltaIn: 3,
      nonCumulativeWith: ["comms_device"],
      source:
        `${HG_MISSION_RULES} · Turning Point 1: Hymnals of Firing：「Add 3" to the distance requirements ` +
        `of SUPPORT rules until the end of the turning point (e.g. 'select one friendly operative within 6"' ` +
        `would be 9" instead). This is not cumulative with the Comms Device universal equipment.」`,
    },
    {
      tp: 2,
      kind: "no_extra_rule",
      source: `${HG_MISSION_RULES} · Turning Point 2: Calm Before：「No additional rules.」`,
    },
    {
      tp: 3,
      kind: "ready_step_damage",
      dice: "D3+1",
      condition: "no_intervening_heavy_terrain_to_massif_ballistus_edge",
      source:
        `${HG_MISSION_RULES} · Turning Point 3: Devastating Report：「In the Ready step of the Strategy ` +
        `phase, inflict D3+1 damage on each operative that doesn't have intervening Heavy terrain within ` +
        `its control range between it and the Massif Ballistus killzone edge (roll separately for each).」`,
    },
    {
      tp: 3,
      kind: "shockwave_token",
      condition: "no_intervening_light_or_heavy_terrain_to_massif_ballistus_edge",
      blocksActivationUntilFriendlyWithoutTokenExpended: true,
      removedWhenOperativeWithTokenExpended: true,
      source:
        `${HG_MISSION_RULES} · Turning Point 3: Devastating Report：「Then, each operative that doesn't ` +
        `have intervening Light or Heavy terrain within its control range between it and the Massif ` +
        `Ballistus killzone edge gains one Shockwave token. Friendly operatives with a Shockwave token ` +
        `cannot be activated or perform actions until each friendly operative without a Shockwave token ` +
        `is expended. Whenever an operative with a Shockwave token is expended, remove that token.」`,
    },
    {
      tp: 4,
      kind: "move_stat_modifier",
      deltaIn: -2,
      duration: "until_end_of_tp",
      source:
        `${HG_MISSION_RULES} · Turning Point 4: Aftershock：「Subtract 2" from the Move stat of operatives.」`,
    },
    {
      tp: 4,
      kind: "dash_stumble",
      dice: "D6",
      onRoll: 1,
      maxMoveIn: 1,
      source:
        `${HG_MISSION_RULES} · Turning Point 4: Aftershock：「Whenever an operative performs the Dash ` +
        `action, roll one D6: on a 1, they stumble and can only move up to 1" during that action.」`,
    },
  ],
  missionActions: [
    {
      id: "initiate_transmission",
      name: "INITIATE TRANSMISSION",
      ap: 1,
      forbiddenTurningPoints: [1],
      forbiddenInEnemyControlRange: true,
      effect: "objective_transmitting_until_next_tp",
      source:
        `${HG_MISSION_ACTION}：「One objective marker the active operative controls is transmitting until ` +
        `the start of the next turning point. An operative cannot perform this action during the first ` +
        `turning point, or while within control range of an enemy operative.」`,
    },
  ],
};

export default HIVESTORM_GREAT_GUN_FIRES_RULES;
