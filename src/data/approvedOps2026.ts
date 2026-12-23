/**
 * Approved Ops 2026 — static secondary-source catalogue / 二手规则数据目录.
 *
 * 来源与可信度 (provenance):
 * - 规则主来源: Wahapedia "Approved Ops 2026" (community-maintained secondary source):
 *   https://wahapedia.ru/kill-team3/the-rules/approved-ops-2026
 * - 文本转录: GitHub xDavidLeon/killteamjson PR #19, ops_2026.json at ref
 *   f962872198122ac077e8de3e25758a39bf6180f0 (local copy:
 *   data/sources/ops_2026.community.json). This is a community transcription,
 *   NOT an official Games Workshop release. RULES, every op and every action
 *   below carry sourceStatus "secondary-unverified" and official: false; none of
 *   this is an official certification. Re-check against official cards/errata
 *   before using it for arbitration.
 * - The Kill Op is not in the community ops_2026.json card array. Its wording and
 *   5–14 threshold table were transcribed from the Wahapedia page above and are
 *   secondary-source data only (the page's table header was run together; rows
 *   were restored by manual cross-check, so the official card pack is still needed).
 *
 * 重要未确认假设 (important unconfirmed assumptions; engine wiring follows these):
 * - Primary Op end-of-battle bonus: ceil(final regular VP earned on the chosen
 *   primary-op track / 2). It is applied after that track's grade is established
 *   and sits outside the per-track 6VP cap. Not confirmed by an official source.
 * - Transmission: contrary to the review note, no per-turning-point (TP) per-track
 *   2VP cap is applied. Keep only the source VP wording.
 * - Kill Op grade thresholds are secondary-source data only (see KILL_THRESHOLDS).
 * - implemented: true means "available to the current engine path", not "rules
 *   officially verified". All Crit Ops plus the universal Kill Op are implemented.
 *   Of the Tac Ops, only Security (3) and Seek & Destroy
 *   (Targeted for Elimination, Trophies) are implemented. Blood Rites is data-only:
 *   the transcription mixes "Ceremony" markers (placement/Blood Ritual) with
 *   "Ritual" markers (victory points), and that wording is unresolved.
 *
 * This is a data-only module: no engine state, scoring or validation logic here.
 */

export const RULES = {
  version: "approved-ops-2026-secondary-v1",
  sourceStatus: "secondary-unverified",
  official: false,
} as const;

export type ApprovedOpsSourceStatus = "secondary-unverified";
export type ApprovedOpCategory = "crit" | "kill" | "tac";
export type TacOpArchetype = "Infiltration" | "Recon" | "Security" | "Seek & Destroy";

export interface ApprovedOpDefinition {
  readonly id: string;
  readonly title: string;
  readonly category: ApprovedOpCategory;
  /** Tac Ops only; labels are exactly as in the source transcription. */
  readonly archetype?: TacOpArchetype;
  /** Distilled secondary-source rules text; not authoritative official text. */
  readonly summary: string;
  /** Whether this op is wired into the current engine path (not an official claim). */
  readonly implemented: boolean;
  readonly actionIds: readonly string[];
  readonly sourceUrl: string;
  readonly sourceStatus: ApprovedOpsSourceStatus;
  readonly official: false;
}

export interface ApprovedActionDefinition {
  readonly id: string;
  readonly title: string;
  /** Effect text from the secondary-source transcription. */
  readonly summary: string;
  /** Performance restriction text from the secondary-source transcription. */
  readonly criteria: string;
  /** Whether this action is available to the current engine path. */
  readonly implemented: boolean;
  readonly sourceUrl: string;
  readonly sourceStatus: ApprovedOpsSourceStatus;
  readonly official: false;
}

/** Primary secondary-rules URL used by every definition in this module. */
export const APPROVED_OPS_2026_SOURCE_URL =
  "https://wahapedia.ru/kill-team3/the-rules/approved-ops-2026";

/** The nine Crit Ops, in card/source order 01 through 09. */
export const CRIT_OPS: readonly ApprovedOpDefinition[] = [
  {
    id: "OP-CRIT-2026-01",
    title: "Secure",
    category: "crit",
    summary: "At the end of each turning point after the first, score 1VP if any objective markers are secured by your kill team, and 1VP if your kill team has secured more objective markers than your opponent.",
    implemented: true,
    actionIds: ["ACTION-CRIT-2026-SECURE"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-CRIT-2026-02",
    title: "Loot",
    category: "crit",
    summary: "Whenever a friendly operative performs the Loot action, score 1VP (maximum 2VP per turning point).",
    implemented: true,
    actionIds: ["ACTION-CRIT-2026-LOOT"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-CRIT-2026-03",
    title: "Transmission",
    category: "crit",
    summary: "At the end of each turning point after the first, score 1VP if friendly operatives control any transmitting objective markers, and 1VP if friendly operatives control more transmitting objective markers than enemy operatives.",
    implemented: true,
    actionIds: ["ACTION-CRIT-2026-INITIATE-TRANSMISSION"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-CRIT-2026-04",
    title: "Align Data-Spirits",
    category: "crit",
    summary: "In the Ready step of each turning point after the first, each objective marker controlled by friendly operatives becomes aligned to your kill team for that turning point. At the end of each turning point after the first, score 1VP for each objective marker aligned to your kill team; you cannot score more than 2VP from this op per turning point.",
    implemented: true,
    actionIds: ["ACTION-CRIT-2026-CONVERT-DATA-SPIRIT"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-CRIT-2026-05",
    title: "Sacred Ground",
    category: "crit",
    summary: "At the end of each turning point after the first, each objective marker friendly operatives control that is not consecrated becomes consecrated by friendly operatives. At the end of each turning point, after consecrating objective markers, score 1VP for each objective marker friendly operatives control that is consecrated by friendly operatives. Whenever a friendly operative performs the Desecrate action, score 1VP.",
    implemented: true,
    actionIds: ["ACTION-CRIT-2026-DESECRATE"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-CRIT-2026-06",
    title: "Key Extraction",
    category: "crit",
    summary: "At the end of each turning point after the first, if friendly operatives control more objective markers than enemy operatives, score 1VP. Whenever a friendly operative performs the Extract Key action, score 1VP. At the end of the battle, if friendly operatives contest your Key mission marker (or your opponent's objective marker if friendly operatives did not perform the Extract Key action), score 1VP; if they control it, score 2VP instead.",
    implemented: true,
    actionIds: ["ACTION-CRIT-2026-EXTRACT-KEY"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-CRIT-2026-07",
    title: "Signal Pulse",
    category: "crit",
    summary: "Whenever a friendly operative performs the Direct Signal action, score 1VP if friendly operatives control 2 objective markers, or 2VP instead if friendly operatives control 3 objective markers. At the end of each turning point after the first, if friendly operatives control any activated objective markers, score 1VP.",
    implemented: true,
    actionIds: ["ACTION-CRIT-2026-DIRECT-SIGNAL"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-CRIT-2026-08",
    title: "Unlock Archeotech",
    category: "crit",
    summary: "Each player's objective marker starts the battle with that player's Unlock token. At the end of each turning point after the first, if friendly operatives control more objective markers than enemy operatives, score 1VP. The first time a friendly operative performs the Input Code action during the battle, score 1VP if you assign your Unlock token to the centre objective marker, or 2VP if you assign it to your opponent's objective marker. At the end of the battle, if friendly operatives control an objective marker with your Unlock token, score 2VP if it is the centre objective marker, or 3VP if it is your opponent's objective marker.",
    implemented: true,
    actionIds: ["ACTION-CRIT-2026-INPUT-CODE"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-CRIT-2026-09",
    title: "Sequence Code",
    category: "crit",
    summary: "In the Ready step of each turning point after the first, starting with the player with initiative, the players each assign one Code number to their objective marker, then the player with initiative assigns one to the centre objective. Each Code number must be between 1 and 6, and a player cannot assign a Code number that has already been assigned this turning point. At the end of each turning point, remove each Code number from objective markers friendly operatives control and set it aside into your Code Sequence; then remove Code numbers from objective markers (if any). At the end of the battle, remove any duplicated numbers in your Code Sequence and arrange them from lowest to highest, then score VP equal to the length of the highest continuous straight of numbers remaining (for example, 1, 6, 4, 5, 5 scores 3VP).",
    implemented: true,
    actionIds: [],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
];

/**
 * The single universal Kill Op for Approved Ops 2026. It has no mission action
 * and uses the secondary-source threshold table below. Implemented in the
 * current engine path; this does not claim official verification.
 */
export const KILL_OP: ApprovedOpDefinition = {
  id: "OP-KILL-2026-01",
  title: "Kill Op",
  category: "kill",
  summary:
    "You start without a kill grade. As enemy operatives are incapacitated, your kill grade goes up until it reaches 5 (use KILL_THRESHOLDS, with the row for the starting number of enemy operatives). Whenever you move to a new kill grade, score 1VP. At the end of the battle, if your kill grade is higher than your opponent's, score 1VP.",
  implemented: true,
  actionIds: [],
  sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
  sourceStatus: RULES.sourceStatus,
  official: RULES.official,
};

/** The twelve Tac Ops in the exact order of the source transcription (four archetypes, three each). */
export const TAC_OPS: readonly ApprovedOpDefinition[] = [
  {
    id: "OP-TAC-2026-INFILTRATION-01",
    title: "Sabotage",
    category: "tac",
    archetype: "Infiltration",
    summary: "Reveal: the first time a friendly operative performs the Sabotage action. At the end of each turning point, each of your Sabotage mission markers controlled by enemy operatives is disabled until friendly operatives control it. At the end of each turning point after the first, after determining disabled Sabotage markers, score 1VP for each of your Sabotage mission markers that is not disabled.",
    implemented: false,
    actionIds: ["ACTION-TAC-2026-SABOTAGE"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-TAC-2026-INFILTRATION-02",
    title: "Place Devices",
    category: "tac",
    archetype: "Infiltration",
    summary: "Reveal: the first time a friendly operative performs the Place Device action. Operatives can perform the Pick Up Marker action on your Device mission markers; whenever an operative does so, that mission marker is destroyed (remove it from the battle). At the end of each turning point after the first, score 1VP for each of your Device mission markers that is in the killzone and within 4\" of an enemy operative that contests an objective marker. It cannot be the same enemy operative for both Device mission markers.",
    implemented: false,
    actionIds: ["ACTION-TAC-2026-PLACE-DEVICE"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-TAC-2026-INFILTRATION-03",
    title: "Intercept Enemy Plans",
    category: "tac",
    archetype: "Infiltration",
    summary: "Reveal: the first time a friendly operative performs the Intercept Enemy Plans action. At the end of each turning point, remove your Plan mission markers (including those being carried); for each one that friendly operatives control when you do, score 1VP.",
    implemented: false,
    actionIds: ["ACTION-TAC-2026-INTERCEPT-ENEMY-PLANS"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-TAC-2026-RECON-01",
    title: "Scout Ahead",
    category: "tac",
    archetype: "Recon",
    summary: "Reveal: when you first use this Strategic Gambit. As a Strategic Gambit in each turning point after the first, select three friendly operatives (you cannot select operatives that are ignored for the kill op); your opponent then selects two of those operatives to be your scouts for the turning point (if there are only one or two friendly operatives that are not incapacitated, they automatically become your scouts). At the end of each turning point after the first, if both of your scouts are wholly within your opponent's territory, not within control range of enemy operatives, and not within 6\" of each other, score 1VP. Also at the end of each turning point after the first, for each of your scouts that is within 4\" of your opponent's drop zone, not within control range of enemy operatives, and not within 6\" of the other scout, score 1VP. You cannot score more than 2VP from this op per turning point.",
    implemented: false,
    actionIds: [],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-TAC-2026-RECON-02",
    title: "Flare Signal",
    category: "tac",
    archetype: "Recon",
    summary: "Reveal: when you first use this Strategic Gambit. As a Strategic Gambit in each turning point after the first, place two of your Flare Site mission markers wholly within your opponent's territory, more than 2\" from the centreline and neutral killzone edges, and more than 3\" from your other Flare Site markers. Whenever one of your Flare Site mission markers is fired, score 1VP; you cannot score more than 2VP from this op per turning point.",
    implemented: false,
    actionIds: ["ACTION-TAC-2026-FLARE"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-TAC-2026-RECON-03",
    title: "Scan Enemy Position",
    category: "tac",
    archetype: "Recon",
    summary: "Reveal: the first time a friendly operative performs the Scan Enemies action. At the end of each turning point after the first, you can remove any of your Scanner mission markers friendly operatives control. If the total number of Scan points on those mission markers was 6 or more, score 1VP; if the total was 8 or more, score 2VP instead.",
    implemented: false,
    actionIds: ["ACTION-TAC-2026-SCAN-ENEMIES"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-TAC-2026-SECURITY-01",
    title: "Seekers",
    category: "tac",
    archetype: "Security",
    summary: "Reveal: when you first use this Strategic Gambit. As a Strategic Gambit in each turning point after the first, select three friendly operatives (you cannot select operatives that are ignored for the kill op); your opponent then selects two of those operatives to be your seekers for the turning point (if there are only one or two friendly operatives that are not incapacitated, they automatically become your seekers). At the end of each turning point, for each objective marker contested by one or more friendly seeker operatives that are not within control range of enemy operatives, score 1VP. Each seeker must contest a different objective to score 2VP from this op.",
    implemented: true,
    actionIds: [],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-TAC-2026-SECURITY-02",
    title: "Secure Perimeter",
    category: "tac",
    archetype: "Security",
    summary: "Reveal: as a Strategic Gambit in the second turning point. At the end of each turning point after the first, if no enemy operatives are wholly within your territory, score 1VP. At the end of each turning point after the first, if the total APL stat of friendly operatives within 1\" of the centreline is greater than that of enemy operatives, score 1VP.",
    implemented: true,
    actionIds: [],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-TAC-2026-SECURITY-03",
    title: "Ritual",
    category: "tac",
    archetype: "Security",
    summary: "Reveal: when you first use this Strategic Gambit. As a Strategic Gambit in the second turning point, place your Ritual Site mission marker in the killzone; it must be placed wholly within your opponent's territory and cannot be within 5\" of a neutral killzone edge. Whenever determining control of your Ritual Site marker, ignore friendly operatives within control range of enemy operatives (your opponent determines control normally). At the end of each turning point after the first, if friendly operatives control your Ritual Site mission marker, score 1VP; if this is true and no enemy operatives contest that marker, score an additional 1VP.",
    implemented: true,
    actionIds: [],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-TAC-2026-SEEKANDDESTROY-01",
    title: "Targeted for Elimination",
    category: "tac",
    archetype: "Seek & Destroy",
    summary: "Reveal: when you first use this Strategic Gambit. As a Strategic Gambit in each turning point after the first, select three enemy operatives (you cannot select operatives that are ignored for the kill op); your opponent then selects two of those operatives to be your targets for the turning point (if there are only one or two enemy operatives that are not incapacitated, they automatically become your targets). Whenever a friendly operative incapacitates one of your targets for this turning point, score 1VP.",
    implemented: true,
    actionIds: [],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-TAC-2026-SEEKANDDESTROY-02",
    title: "Blood Rites",
    category: "tac",
    archetype: "Seek & Destroy",
    summary: "Reveal: when you first use this Strategic Gambit. As a Strategic Gambit in the second turning point, place your three Ceremony mission markers in the killzone; they cannot be placed within 4\" of each other. Whenever an enemy operative that is not ignored for the kill op is incapacitated, select one of your Ceremony mission markers within 3\" of it that is not blooded to become blooded. At the end of the battle, for each of your Ritual mission markers that is blooded, score 1VP; for each of those markers that is also anointed, score an additional 1VP. Data only: the transcription mixes Ceremony (placement) and Ritual (scoring) for the same markers; the intended wording is unresolved.",
    implemented: false,
    actionIds: ["ACTION-TAC-2026-BLOOD-RITUAL"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "OP-TAC-2026-SEEKANDDESTROY-03",
    title: "Trophies",
    category: "tac",
    archetype: "Seek & Destroy",
    summary: "Reveal: the first time you place a Trophy marker. Up to six times per battle, whenever any enemy operative that is not ignored for the kill op is incapacitated, you can use this rule; if you do, before it is removed from the killzone, place one of your Trophy mission markers within its control range. Whenever a friendly operative performs the Claim Trophy action, score 1VP. You cannot score more than 2VP from this op per turning point.",
    implemented: true,
    actionIds: ["ACTION-TAC-2026-CLAIM-TROPHY"],
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
];

/** All 22 definitions: Crit Ops in 01–09 order, then the Kill Op, then Tac Ops in source order. */
export const OPERATIONS: readonly ApprovedOpDefinition[] = [
  ...CRIT_OPS,
  KILL_OP,
  ...TAC_OPS,
];

/**
 * All 15 mission actions from the source transcription, in source sequence order
 * (eight Crit Op actions followed by seven Tac Op actions). summary carries the
 * effect text; criteria carries the "An operative cannot perform this action..."
 * restrictions. Only the action IDs wired into the current engine path are
 * marked implemented: eight Crit actions plus Claim Trophy.
 */
export const ACTION_DEFINITIONS: readonly ApprovedActionDefinition[] = [
  {
    id: "ACTION-CRIT-2026-SECURE",
    title: "Secure",
    summary: "One objective marker the active operative controls is secured by your kill team until the enemy kill team secures that objective marker.",
    criteria: "An operative cannot perform this action during the first turning point, or while within control range of an enemy operative.",
    implemented: true,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-CRIT-2026-LOOT",
    title: "Loot",
    summary: "One objective marker the active operative controls is looted.",
    criteria: "An operative cannot perform this action during the first turning point, while within control range of an enemy operative, or if that objective marker has already been looted during this turning point.",
    implemented: true,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-CRIT-2026-INITIATE-TRANSMISSION",
    title: "Initiate Transmission",
    summary: "One objective marker the active operative controls is transmitting until the start of the next turning point.",
    criteria: "An operative cannot perform this action during the first turning point, or while within control range of an enemy operative.",
    implemented: true,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-CRIT-2026-CONVERT-DATA-SPIRIT",
    title: "Convert Data-Spirit",
    summary: "One objective marker the active operative controls which is aligned to your opponent is no longer aligned. Alternatively, one objective marker the active operative controls which is not aligned becomes aligned to your kill team for that turning point.",
    criteria: "An operative cannot perform this action during the first turning point, or while within control range of an enemy operative.",
    implemented: true,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-CRIT-2026-DESECRATE",
    title: "Desecrate",
    summary: "One objective marker the active operative controls that is consecrated by enemy operatives is no longer consecrated.",
    criteria: "An operative cannot perform this action during the first turning point, if an enemy operative contests that marker, or while within control range of an enemy operative.",
    implemented: true,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-CRIT-2026-EXTRACT-KEY",
    title: "Extract Key",
    summary: "If the active operative controls your opponent's objective marker, it's now carrying your Key mission marker. Friendly operatives can perform the Pick Up Marker action upon your Key mission marker for the remainder of the battle. Whenever an operative is carrying your Key mission marker, it cannot perform the Dash action or be removed and set up again more than 6\" away.",
    criteria: "An operative cannot perform this action during the first turning point, while within control range of an enemy operative, or if a friendly operative has already performed this action during the battle.",
    implemented: true,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-CRIT-2026-DIRECT-SIGNAL",
    title: "Direct Signal",
    summary: "One objective marker the active operative controls is activated for this turning point.",
    criteria: "An operative cannot perform this action during the first turning point, while within control range of an enemy operative, if a friendly operative has performed this action during this turning point, or if that objective marker is activated.",
    implemented: true,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-CRIT-2026-INPUT-CODE",
    title: "Input Code",
    summary: "If the active operative controls your objective marker, remove your Unlock token from it and assign it to either the centre objective marker or your opponent's objective marker.",
    criteria: "An operative cannot perform this action during the first turning point, or while within control range of an enemy operative.",
    implemented: true,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-TAC-2026-SABOTAGE",
    title: "Sabotage",
    summary: "Place one of your Sabotage mission markers within the active operative's control range, wholly within your opponent's territory, and within 1\" of Heavy terrain. It cannot be the same terrain feature that's within 1\" of another of your Sabotage mission markers, or in the same room if it's in a killzone that uses the close quarters rules (e.g. Killzone: Tomb World).",
    criteria: "An operative cannot perform this action during the first turning point, while within control range of an enemy operative, or if friendly operatives have already performed this action twice.",
    implemented: false,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-TAC-2026-PLACE-DEVICE",
    title: "Place Device",
    summary: "Place one of your Device mission markers within the active operative's control range.",
    criteria: "An operative cannot perform this action during the first turning point, while within control range of an enemy operative, or if there are already two of your Device mission markers in the killzone or being carried.",
    implemented: false,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-TAC-2026-INTERCEPT-ENEMY-PLANS",
    title: "Intercept Enemy Plans",
    summary: "Select one enemy operative that's a valid target for and within 3\" of the active operative. That enemy operative is intercepted until the end of the turning point and the active operative is now carrying one of your Plan mission markers.",
    criteria: "An operative cannot perform this action during the first turning point, while within control range of an enemy operative, if it's already carrying a marker, if friendly operatives have already performed this action twice during the turning point, or if the selected enemy operative is already intercepted.",
    implemented: false,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-TAC-2026-FLARE",
    title: "Flare",
    summary: "One of your Flare Site mission markers the active operative contests is fired.",
    criteria: "An operative cannot perform this action while within control range of an enemy operative, or if that marker has already been fired during the battle.",
    implemented: false,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-TAC-2026-SCAN-ENEMIES",
    title: "Scan Enemies",
    summary: "Place one of your Scanner mission markers within the active operative's control range. That marker gains a number of Scan points equal to the total unmodified APL stat of enemy operatives within 4\" of it.",
    criteria: "An operative cannot perform this action during the first turning point, while within control range of an enemy operative, while within 6\" of another of your Scanner mission markers, or if friendly operatives have already performed this action twice during this turning point.",
    implemented: false,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-TAC-2026-BLOOD-RITUAL",
    title: "Blood Ritual",
    summary: "One of your blooded Ceremony mission markers the active operative contests also becomes anointed.",
    criteria: "An operative cannot perform this action within control range of an enemy operative.",
    implemented: false,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
  {
    id: "ACTION-TAC-2026-CLAIM-TROPHY",
    title: "Claim Trophy",
    summary: "Remove one of your Trophy markers the active operative controls.",
    criteria: "An operative cannot perform this action during the first turning point or while within control range of an enemy operative.",
    implemented: true,
    sourceUrl: APPROVED_OPS_2026_SOURCE_URL,
    sourceStatus: RULES.sourceStatus,
    official: RULES.official,
  },
];

/** A row of five kill-grade thresholds: enemy operatives incapacitated to reach grades 1 through 5. */
export type KillThresholdRow = readonly [number, number, number, number, number];

/** Supported starting enemy operative counts for the Kill Op table. */
export type StartingEnemyCount = 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

/**
 * Kill Op threshold rows keyed by the starting number of enemy operatives.
 * Transcribed from the secondary Wahapedia table; unverified against official
 * cards. Each tuple is [grade 1, grade 2, grade 3, grade 4, grade 5].
 */
export const KILL_THRESHOLDS: Readonly<Record<StartingEnemyCount, KillThresholdRow>> = {
  5: [1, 2, 3, 4, 5],
  6: [1, 2, 3, 5, 6],
  7: [1, 3, 4, 6, 7],
  8: [2, 3, 5, 6, 8],
  9: [2, 4, 5, 7, 9],
  10: [2, 4, 6, 8, 10],
  11: [2, 4, 7, 9, 11],
  12: [2, 5, 7, 10, 12],
  13: [3, 5, 8, 10, 13],
  14: [3, 6, 8, 11, 14],
};

/**
 * Return the threshold row for a starting enemy count of 5–14, else null.
 * Fractional, non-finite, below-range and above-range inputs all return null.
 */
export function killThresholdsFor(startingEnemyCount: number): KillThresholdRow | null {
  if (!Number.isInteger(startingEnemyCount)) return null;
  if (startingEnemyCount < 5 || startingEnemyCount > 14) return null;
  return KILL_THRESHOLDS[startingEnemyCount as StartingEnemyCount] ?? null;
}

const OPERATIONS_BY_ID: ReadonlyMap<string, ApprovedOpDefinition> = new Map(
  OPERATIONS.map((op): [string, ApprovedOpDefinition] => [op.id, op]),
);
const ACTIONS_BY_ID: ReadonlyMap<string, ApprovedActionDefinition> = new Map(
  ACTION_DEFINITIONS.map((action): [string, ApprovedActionDefinition] => [action.id, action]),
);

/** Exact operation ID lookup; returns null (not undefined) when absent. */
export function getApprovedOp(id: string): ApprovedOpDefinition | null {
  return OPERATIONS_BY_ID.get(id) ?? null;
}

/** Exact action ID lookup; returns null (not undefined) when absent. */
export function getActionDef(id: string): ApprovedActionDefinition | null {
  return ACTIONS_BY_ID.get(id) ?? null;
}
