import {
  BOARD_EDGES,
  DEVASTATING_ONSLAUGHT_RANGE_IN,
  SHOCKWAVE_TOKEN,
  actionCostFor,
  approvedOpsTitle,
  actionSpecOf,
  availableTeamIds,
  chapterTacticsForTeam,
  coverInfo,
  defaultOperativeLabel,
  edgeDropZones,
  effectiveMoveFor,
  equipmentForTeamUI,
  equipmentName,
  maxEquipmentSelections,
  inCounteractWindow,
  inferTeamsFromState,
  isDevastatingOnslaughtTarget,
  legalActionsFor,
  llmIntentWindow,
  matchTeamsLabel,
  operativeApl,
  teamDefaultHasChapterVeteran,
  pendingTeam,
  ployDisplayNameForSide,
  rosterSummaryText,
  summarizeRoster,
  teamDisplayName,
  type Action,
  type ActionKind,
  type ActionSpec,
  type AiControl,
  type AiLlmRecord,
  type BoardEdge,
  type CoverGrade,
  type CoverInfo,
  type DeployPreview,
  type GameState,
  type KillzoneEdge,
  type MeasureResult,
  type MissionActionRuntime,
  type MissionRuntimeRules,
  type MissionVpConditionKind,
  type MissionVpRule,
  type MovePreview,
  type MovePreviewKind,
  type ObjectiveState,
  type Operative,
  type Point,
  type Roster,
  type RosterSummary,
  type RuleParams,
  type TeamId,
  type UiGameSession,
} from "./engineBridge";

/**
 * 纯视图模型（M6）：只消费 engineBridge 暴露的类型与只读查询，不直接 import 引擎/数据层。
 * 组件与 Canvas 渲染都只读这里算出的结构，所有交互最终都回到 store 的 `dispatch(action)`。
 */

export type BoardTool = "select" | "measure";

export const TEAM_COLORS: Record<string, string> = {
  alpha: "#3b82f6",
  beta: "#ef4444",
};

export function teamColor(team: TeamId): string {
  return TEAM_COLORS[team] ?? "#94a3b8";
}

export function teamLabel(team: TeamId | null | undefined): string {
  if (!team) return "—";
  if (team === "alpha") return "Alpha";
  if (team === "beta") return "Beta";
  return team;
}

/**
 * AI 单阵营接管面板的展示视图（Stage 34，§39）：只从引擎状态与当前接管设置派生，
 * 不在组件里硬编码阵营名或流程归属。
 */
export interface AiControlOptionVM {
  value: AiControl;
  label: string;
}

export interface AiTakeoverVM {
  control: AiControl;
  controlLabel: string;
  pendingTeam: TeamId | null;
  pendingLabel: string;
  /** 当前是否正轮到被 AI 接管的阵营（系统流程或人类回合为 false）。 */
  controlledTurn: boolean;
  statusText: string;
  options: AiControlOptionVM[];
}

export function buildAiTakeoverVM(state: GameState, control: AiControl): AiTakeoverVM {
  const valid = control === "off" || state.teams.includes(control) ? control : "off";
  const pending = pendingTeam(state);
  const controlLabel = valid === "off" ? "关闭" : teamLabel(valid);
  const pendingLabel = teamLabel(pending);
  let statusText: string;
  if (state.phase === "game_end") {
    statusText =
      valid === "off" ? "接管未开启；对局已结束。" : `AI 接管 ${controlLabel} · 对局已结束。`;
  } else if (valid === "off") {
    statusText = "接管未开启：推演一步 / 自动推演按当前行动方执行（双方都可能被 AI 操作）。";
  } else if (pending === null) {
    statusText = `AI 接管 ${controlLabel}：当前是系统流程动作（不属于任何阵营），可由任一方推进。`;
  } else if (pending === valid) {
    statusText = `AI 接管 ${controlLabel}：当前轮到 ${pendingLabel}，AI 可以推演其回合。`;
  } else {
    statusText = `AI 接管 ${controlLabel}：当前轮到 ${pendingLabel}（由你操作），AI 不会替 ${pendingLabel} 行动。`;
  }
  return {
    control: valid,
    controlLabel,
    pendingTeam: pending,
    pendingLabel,
    controlledTurn: valid !== "off" && pending === valid,
    statusText,
    options: [
      { value: "off", label: "关闭" },
      ...state.teams.map((team) => ({ value: team, label: teamLabel(team) })),
    ],
  };
}

export interface TeamPickerOptionVM {
  id: string;
  label: string;
}

export interface ChapterTacticOptionVM {
  id: string;
  label: string;
  text: string;
}

export interface ChapterTacticSideVM {
  /** 该侧所选队伍是否有 Chapter Tactics 可选（目前只有 Angels of Death）。 */
  enabled: boolean;
  primary: string;
  secondary: string;
  /** 该侧默认军表是否含 Chapter Veteran 干员（决定是否显示额外战规选择器）。 */
  veteranEnabled: boolean;
  /** Chapter Veteran 额外战规（"" = 未选）。 */
  veteran: string;
}

export interface ChapterTacticsVM {
  options: ChapterTacticOptionVM[];
  alpha: ChapterTacticSideVM;
  beta: ChapterTacticSideVM;
  /** 任一侧可选时给出当前选择摘要（提示点「新开一局」生效）；都不可选为 null。 */
  statusText: string | null;
}

export interface EquipmentOptionVM {
  id: string;
  name: string;
  text: string;
  source: string;
}

export interface EquipmentSideVM {
  enabled: boolean;
  selected: string[];
}

export interface EquipmentPickerVM {
  options: EquipmentOptionVM[];
  alpha: EquipmentSideVM;
  beta: EquipmentSideVM;
  maxSelections: number;
  /** 任一侧可选时给出当前选择摘要（提示点「新开一局」生效）；都不可选为 null。 */
  statusText: string | null;
}

export interface TeamPickerVM {
  alphaTeam: string;
  betaTeam: string;
  alphaLabel: string;
  betaLabel: string;
  teams: TeamPickerOptionVM[];
  /** 选中的队伍与当前对局实际队伍不一致（提示点「新开一局」生效）。 */
  pendingChange: boolean;
  /** 当前对局实际队伍（从状态里的干员关键词推断，只读）。 */
  currentMatchLabel: string;
  statusText: string;
  /** Chapter Tactics 选择器（Stage 43，§48）；只列出已接入引擎的选项。 */
  chapterTactics: ChapterTacticsVM;
  /** Faction Equipment 选择器（Stage 66 补齐）；只列出已接入引擎的选项。 */
  equipment: EquipmentPickerVM;
}

export interface TacticSlots {
  primary: string;
  secondary: string;
}

const EMPTY_TACTIC_SLOTS: TacticSlots = { primary: "", secondary: "" };

/**
 * 对阵队伍选择器 + Chapter Tactics 选择器的展示视图（Stage 41/43，§46/§48）：
 * 只从 `availableTeamIds()` / `chapterTacticsForTeam()`（数据层登记，经 engineBridge 转出）
 * 与当前会话干员数据派生，不硬编码队伍名与战规名。
 */
export function buildTeamPickerVM(
  state: GameState,
  alphaTeam: string,
  betaTeam: string,
  alphaTactics: TacticSlots = EMPTY_TACTIC_SLOTS,
  betaTactics: TacticSlots = EMPTY_TACTIC_SLOTS,
  alphaEquipment: readonly string[] = [],
  betaEquipment: readonly string[] = [],
  alphaVeteranTactic = "",
  betaVeteranTactic = "",
): TeamPickerVM {
  const allowed = availableTeamIds();
  const safeAlpha = allowed.includes(alphaTeam) ? alphaTeam : allowed[0] ?? "legionaries";
  const safeBeta = allowed.includes(betaTeam) ? betaTeam : allowed[0] ?? "legionaries";
  const current = inferTeamsFromState(state);
  const alphaLabel = teamDisplayName(safeAlpha);
  const betaLabel = teamDisplayName(safeBeta);
  const currentMatchLabel = matchTeamsLabel(current.alphaTeam, current.betaTeam);
  const pendingChange = safeAlpha !== current.alphaTeam || safeBeta !== current.betaTeam;
  const statusText = pendingChange
    ? `已选 ${alphaLabel} vs ${betaLabel}：点「新开一局」后生效（当前对局仍是 ${currentMatchLabel}）。`
    : `当前对局：${currentMatchLabel}（点「新开一局」按当前选择重开）。`;
  const alphaDefs = chapterTacticsForTeam(safeAlpha);
  const betaDefs = chapterTacticsForTeam(safeBeta);
  const seen = new Set<string>();
  const options: ChapterTacticOptionVM[] = [];
  for (const def of [...alphaDefs, ...betaDefs]) {
    if (!def.implemented || seen.has(def.id)) continue;
    seen.add(def.id);
    options.push({ id: def.id, label: def.name, text: def.text });
  }
  const labelFor = (id: string): string =>
    id === "" ? "未选" : (options.find((o) => o.id === id)?.label ?? id);
  const alphaEnabled = alphaDefs.length > 0;
  const betaEnabled = betaDefs.length > 0;
  // Chapter Veteran（[AOD] p.1–2，Stage 67 §73）：只有默认军表含该能力干员的一侧可另选一项战规。
  const alphaVeteranEnabled = teamDefaultHasChapterVeteran(safeAlpha, "alpha");
  const betaVeteranEnabled = teamDefaultHasChapterVeteran(safeBeta, "beta");
  const alphaVeteran = alphaVeteranEnabled ? alphaVeteranTactic : "";
  const betaVeteran = betaVeteranEnabled ? betaVeteranTactic : "";
  const chapterTacticsStatus =
    alphaEnabled || betaEnabled
      ? [
          alphaEnabled
            ? `Alpha 主 ${labelFor(alphaTactics.primary)} · 副 ${labelFor(alphaTactics.secondary)}${
                alphaVeteranEnabled ? ` · Veteran ${labelFor(alphaVeteran)}` : ""
              }`
            : "Alpha 无可选",
          betaEnabled
            ? `Beta 主 ${labelFor(betaTactics.primary)} · 副 ${labelFor(betaTactics.secondary)}${
                betaVeteranEnabled ? ` · Veteran ${labelFor(betaVeteran)}` : ""
              }`
            : "Beta 无可选",
        ].join("；") + "（点「新开一局」后生效）"
      : null;

  // Faction Equipment（Stage 66 补齐）：只列出已接入的选项；未装备该阵营则不可选。
  const alphaEquipDefs = equipmentForTeamUI(safeAlpha).filter((e) => e.implemented);
  const betaEquipDefs = equipmentForTeamUI(safeBeta).filter((e) => e.implemented);
  const eqSeen = new Set<string>();
  const equipmentOptions: EquipmentOptionVM[] = [];
  for (const def of [...alphaEquipDefs, ...betaEquipDefs]) {
    if (eqSeen.has(def.id)) continue;
    eqSeen.add(def.id);
    equipmentOptions.push({ id: def.id, name: def.name, text: def.text, source: def.source });
  }
  const alphaEquipIds = new Set(alphaEquipDefs.map((e) => e.id));
  const betaEquipIds = new Set(betaEquipDefs.map((e) => e.id));
  const selectedAlphaEquip = alphaEquipment.filter((id) => alphaEquipIds.has(id));
  const selectedBetaEquip = betaEquipment.filter((id) => betaEquipIds.has(id));
  const equipmentEnabledAlpha = alphaEquipDefs.length > 0;
  const equipmentEnabledBeta = betaEquipDefs.length > 0;
  const equipLabelFor = (ids: readonly string[]): string =>
    ids.length === 0 ? "未选" : ids.map((id) => equipmentName(id)).join("、");
  const equipmentStatus =
    equipmentEnabledAlpha || equipmentEnabledBeta
      ? [
          `Alpha：${equipmentEnabledAlpha ? equipLabelFor(selectedAlphaEquip) : "无可选"}`,
          `Beta：${equipmentEnabledBeta ? equipLabelFor(selectedBetaEquip) : "无可选"}`,
          `至多 ${maxEquipmentSelections()} 项（点「新开一局」后生效）`,
        ].join("；")
      : null;
  return {
    alphaTeam: safeAlpha,
    betaTeam: safeBeta,
    alphaLabel,
    betaLabel,
    teams: allowed.map((id) => ({ id, label: teamDisplayName(id) })),
    pendingChange,
    currentMatchLabel,
    statusText,
    chapterTactics: {
      options,
      alpha: {
        enabled: alphaEnabled,
        primary: alphaTactics.primary,
        secondary: alphaTactics.secondary,
        veteranEnabled: alphaVeteranEnabled,
        veteran: alphaVeteran,
      },
      beta: {
        enabled: betaEnabled,
        primary: betaTactics.primary,
        secondary: betaTactics.secondary,
        veteranEnabled: betaVeteranEnabled,
        veteran: betaVeteran,
      },
      statusText: chapterTacticsStatus,
    },
    equipment: {
      options: equipmentOptions,
      alpha: { enabled: equipmentEnabledAlpha, selected: selectedAlphaEquip },
      beta: { enabled: equipmentEnabledBeta, selected: selectedBetaEquip },
      maxSelections: maxEquipmentSelections(),
      statusText: equipmentStatus,
    },
  };
}

export interface RosterSideVM {
  /** 待用自定义军表摘要（null = 使用该侧默认军表）。 */
  customSummary: RosterSummary | null;
  /** 待用军表文案（自定义摘要或「默认军表」）。 */
  pendingText: string;
  /** 自定义军表与当前对局队伍不一致（提示点「新开一局」生效）。 */
  pendingChange: boolean;
  /** 当前会话保存了该侧军表定义（快照恢复的会话没有，不能导出）。 */
  canExport: boolean;
  /** 当前会话军表摘要文案（可导出时为文件依据；否则 null）。 */
  sessionText: string | null;
}

export interface RosterPickerVM {
  alpha: RosterSideVM;
  beta: RosterSideVM;
  statusText: string;
}

function rosterFingerprint(roster: Roster<string>): string {
  return JSON.stringify({
    team: roster.team,
    name: roster.name,
    points: roster.points,
    chapterTactics: roster.chapterTactics ?? null,
    operatives: roster.operatives.map((op) => ({
      id: op.id,
      role: op.role,
      loadout: op.loadout,
      mark: op.mark ?? null,
    })),
  });
}

function buildRosterSideVM(
  side: "alpha" | "beta",
  custom: Roster<string> | null,
  session: UiGameSession,
): RosterSideVM {
  const summary = custom ? summarizeRoster(custom) : null;
  const sessionRoster = session.rosters?.[side] ?? null;
  const pendingText = summary ? rosterSummaryText(summary) : "默认军表";
  const pendingChange =
    custom !== null &&
    (sessionRoster === null || rosterFingerprint(custom) !== rosterFingerprint(sessionRoster));
  return {
    customSummary: summary,
    pendingText,
    pendingChange,
    canExport: sessionRoster !== null,
    sessionText: sessionRoster ? rosterSummaryText(summarizeRoster(sessionRoster)) : null,
  };
}

/**
 * 军表导入 / 导出区的展示视图（Stage 50，§55）：
 * 只从会话军表定义（`session.rosters`，不写入 GameState/快照）与界面待用军表派生；
 * 不硬编码任何军表内容，点数只展示 `.ros` 声明值（未声明写「点数未声明」）。
 */
export function buildRosterPickerVM(
  session: UiGameSession,
  alphaCustomRoster: Roster<string> | null,
  betaCustomRoster: Roster<string> | null,
): RosterPickerVM {
  const alpha = buildRosterSideVM("alpha", alphaCustomRoster, session);
  const beta = buildRosterSideVM("beta", betaCustomRoster, session);
  const pending = [alpha.pendingChange ? "Alpha" : null, beta.pendingChange ? "Beta" : null].filter(
    (v): v is string => v !== null,
  );
  const statusText =
    pending.length > 0
      ? `待用军表已选（${pending.join(" / ")}）：点「新开一局」后生效；导入/导出只支持 Legionaries 军表。`
      : "可导入 .ros / .rosz 军表作为下一局双方阵容（点「新开一局」生效）；导出当前会话军表为 .ros / .rosz。";
  return { alpha, beta, statusText };
}

export interface AiLlmInputs {
  enabled: boolean;
  pendingTp: number | null;
  last: AiLlmRecord | null;
  recordedTps: readonly number[];
}

export interface AiLlmVM {
  enabled: boolean;
  pending: boolean;
  pendingTp: number | null;
  inWindow: boolean;
  currentTp: number;
  currentTpRecorded: boolean;
  canRequest: boolean;
  statusText: string;
  lastText: string | null;
  weightsText: string;
}

function llmReasonLabel(reason: string | null): string {
  switch (reason) {
    case "unavailable":
      return "无可用 LLM 提供商";
    case "timeout":
      return "调用超时";
    case "cancelled":
      return "请求已被调用方取消";
    case "provider_error":
      return "提供商/网络错误";
    case "empty":
      return "LLM 返回空串";
    case "invalid_json":
      return "LLM 输出不是合法 JSON";
    case "invalid_schema":
      return "LLM 输出不符合 schema";
    default:
      return reason ?? "未知原因";
  }
}

/**
 * LLM 战术意图接管面板的展示视图（Stage 35，§40）：只从引擎状态与控制器字段派生，
 * 不硬编码规则数值；`canRequest` 与 `prepareLlmIntentRequest` 同窗口（TP 开场且未记录）。
 */
export function buildAiLlmVM(state: GameState, inputs: AiLlmInputs): AiLlmVM {
  const inWindow = llmIntentWindow(state);
  const currentTp = state.tp;
  const currentTpRecorded = inputs.recordedTps.includes(currentTp);
  const pending = inputs.pendingTp !== null;
  const finished = state.phase === "game_end";
  const canRequest =
    inputs.enabled && !pending && !finished && inWindow && !currentTpRecorded;
  let statusText: string;
  if (finished) {
    statusText = inputs.enabled
      ? "LLM 意图接管已开启 · 对局已结束。"
      : "LLM 意图接管未开启；对局已结束。";
  } else if (!inputs.enabled) {
    statusText = "LLM 意图接管未开启：AI 推演使用内置默认权重（不发网络请求）。";
  } else if (inputs.pendingTp !== null) {
    statusText = `正在请求服务端 LLM 战术意图（TP ${inputs.pendingTp}）…`;
  } else if (inputs.last !== null) {
    const last = inputs.last;
    const prefix = last.tp === currentTp ? `TP ${last.tp}` : `最近一次（TP ${last.tp}）`;
    if (last.ok && last.intent !== null) {
      statusText = `${prefix} · ${teamLabel(last.perspective)}：LLM 意图「${last.intent}」已生效（来源：${last.provider ?? "未知"}）。`;
    } else {
      const source = last.llmUsed ? "已调用服务端配置" : "无可用提供商，未发网络请求";
      statusText = `${prefix} · ${teamLabel(last.perspective)}：回退默认权重（${llmReasonLabel(last.reason)}；${source}）。`;
    }
  } else if (inWindow && !currentTpRecorded) {
    statusText =
      "LLM 意图接管已开启：点击「请求 LLM 意图」或直接推演，按已保存配置为当前 TP 取一次意图；无配置或失败时按 N1 退回默认权重。";
  } else if (currentTpRecorded) {
    statusText = `TP ${currentTp} 已记录 LLM 意图权重；AI 推演按该权重执行。`;
  } else {
    statusText =
      "LLM 意图接管已开启：每个 TP 开场（Strategy 掷骰前）自动按已保存配置请求一次意图；当前回合沿用已记录/默认权重。";
  }
  let lastText: string | null = null;
  if (inputs.last !== null) {
    const last = inputs.last;
    if (last.ok && last.intent !== null) {
      lastText = `最近意图（TP ${last.tp} · ${teamLabel(last.perspective)}）：${last.intent} · 来源 ${last.provider ?? "未知"} · 尝试 ${last.attempts} 次 · fallback=false`;
    } else {
      lastText = `最近意图（TP ${last.tp} · ${teamLabel(last.perspective)}）：回退默认权重 · 原因 ${llmReasonLabel(last.reason)}${last.error ? `（${last.error}）` : ""} · fallback=true`;
    }
  }
  const sortedTps = [...new Set(inputs.recordedTps)].sort((a, b) => a - b);
  const weightsText =
    sortedTps.length === 0
      ? "尚无记录的 LLM 权重"
      : `已记录 LLM 权重：TP ${sortedTps.join(", ")}（ReplayLog.llmWeights）`;
  return {
    enabled: inputs.enabled,
    pending,
    pendingTp: inputs.pendingTp,
    inWindow,
    currentTp,
    currentTpRecorded,
    canRequest,
    statusText,
    lastText,
    weightsText,
  };
}

export function operativeLabel(id: string): string {
  return defaultOperativeLabel(id);
}

export function orderLabel(order: "engage" | "conceal" | null): string {
  if (order === "engage") return "Engage（交战）";
  if (order === "conceal") return "Conceal（隐蔽）";
  return "未指定";
}

export function activationStateLabel(op: Operative): string {
  if (!op.deployed) return "未部署";
  if (op.woundsCurrent <= 0) return "失能";
  return op.activationState === "ready" ? "Ready（未激活）" : "Expended（已激活）";
}

export function edgeLabel(edge: BoardEdge): string {
  switch (edge) {
    case "top":
      return "上边";
    case "bottom":
      return "下边";
    case "left":
      return "左边";
    case "right":
      return "右边";
  }
}

export function edgeLabelEn(edge: BoardEdge): string {
  switch (edge) {
    case "top":
      return "top";
    case "bottom":
      return "bottom";
    case "left":
      return "left";
    case "right":
      return "right";
  }
}

export const MOVE_KIND_LABELS: Record<MovePreviewKind, string> = {
  reposition: "移动 Reposition",
  dash: "冲刺 Dash",
  fall_back: "后撤 Fall Back",
  charge: "冲锋 Charge",
  finish_move: "完成剩余移动",
  onslaught_charge: "冲锋（Devastating Onslaught）",
};

export const MOVE_KIND_COLORS: Record<MovePreviewKind, string> = {
  reposition: "#22d3ee",
  dash: "#a78bfa",
  fall_back: "#fb923c",
  charge: "#f472b6",
  finish_move: "#fde047",
  onslaught_charge: "#f472b6",
};

export const COVER_COLORS: Record<CoverGrade, string> = {
  none: "#22c55e",
  light: "#f59e0b",
  heavy: "#ef4444",
};

const MOVE_KINDS: readonly ActionKind[] = [
  "reposition",
  "dash",
  "fall_back",
  "charge",
  "finish_move",
  "onslaught_charge",
];
const FLOW_KINDS: readonly ActionKind[] = [
  "start_deployment",
  "choose_drop_zone",
  "roll_initiative",
  "choose_initiative",
  "pass_gambit",
];
const ATTACK_KINDS: readonly ActionKind[] = ["shoot", "fight", "hatchway_fight"];
const GUARD_WINDOW_KINDS: readonly ActionKind[] = ["on_guard_interrupt"];

function findOp(state: GameState, id: string | null | undefined): Operative | undefined {
  if (!id) return undefined;
  return state.operatives.find((o) => o.id === id);
}

function weaponName(state: GameState, opId: string, weaponId: string | undefined): string {
  if (!weaponId) return "默认武器";
  const op = findOp(state, opId);
  return op?.weapons.find((w) => w.id === weaponId)?.name ?? weaponId;
}

function targetWeaponName(state: GameState, targetId: string, weaponId: string | undefined): string {
  if (!weaponId) return "默认近战";
  const target = findOp(state, targetId);
  return target?.weapons.find((w) => w.id === weaponId)?.name ?? weaponId;
}

function actorDisplay(state: GameState, actorId: string): string {
  const op = findOp(state, actorId);
  if (op) return operativeLabel(op.id);
  if (state.teams.includes(actorId)) return teamLabel(actorId);
  return actorId;
}

function targetDisplay(state: GameState, targetId: string): string {
  const op = findOp(state, targetId);
  return op ? operativeLabel(op.id) : targetId;
}

function pointText(p: Point): string {
  return `(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`;
}

function moveDistanceText(op: Operative | undefined, to: Point | undefined): string {
  if (!op || !to) return "";
  const d = Math.hypot(to.x - op.position.x, to.y - op.position.y);
  return ` · ${d.toFixed(1)}″`;
}

/** 动作的中文可读标签（只读 ActionSpec，不执行动作）。 */
function rollWindowTurnDice(window: NonNullable<GameState["pendingRollWindow"]>): {
  team: TeamId;
  pool: "attack" | "defence";
  dice: { value: number; state: "normal" | "critical" | "fail"; rerolled: boolean }[];
} | null {
  if (window.kind === "shoot_attack") {
    return { team: window.attackerTeam, pool: "attack", dice: window.attackPool.dice };
  }
  if (window.kind === "shoot_defence") {
    return { team: window.defenderTeam, pool: "defence", dice: window.defencePool.dice };
  }
  if (window.turn === window.attackerTeam) {
    return { team: window.turn, pool: "attack", dice: window.attackerPool.dice };
  }
  if (window.turn === window.defenderTeam) {
    return { team: window.turn, pool: "attack", dice: window.defenderPool.dice };
  }
  return null;
}

function rollWindowDiceSummary(window: NonNullable<GameState["pendingRollWindow"]>): string {
  const entry = rollWindowTurnDice(window);
  if (!entry) return "";
  const stateLabel = (s: "normal" | "critical" | "fail"): string =>
    s === "fail" ? "失败" : s === "critical" ? "critical" : "normal";
  const parts = entry.dice.map(
    (d, i) => `#${i + 1}=${d.value}(${stateLabel(d.state)}${d.rerolled ? "·已重掷" : ""})`,
  );
  return `${entry.pool === "defence" ? "防御骰" : "攻击骰"}：${parts.join(" ") || "无可重掷骰子"}`;
}

function doctrineLabel(doctrine: string): string {
  if (doctrine === "devastator") return "Devastator Doctrine";
  if (doctrine === "tactical") return "Tactical Doctrine";
  if (doctrine === "assault") return "Assault Doctrine";
  return doctrine;
}

export function describeAction(action: Action, state: GameState, params: RuleParams): string {
  const spec = actionSpecOf(action);
  const actor = actorDisplay(state, action.actorId);
  if (!spec) return `${actor} · ${action.kind}`;
  switch (spec.kind) {
    case "approved_ops": {
      const op = spec.op;
      const who = spec.actorId === "system" ? "系统" : actor;
      const maybeNames = (spec.operativeIds ?? []).map((id) => operativeLabel(id)).join("、");
      switch (op) {
        // 选择本身是秘密信息：行动按钮在公开前只显示通用文案，不能泄露卡名。
        case "setup_choose_tac": return `${who} 秘密选择 Tac Op（公开前不显示卡名）`;
        case "setup_roll": return "掷骰决定部署选边先手（2D6）";
        case "setup_decide": return `让 ${teamLabel(spec.chosenTeam)} 赢得部署选边先手`;
        case "setup_drop_zone": return `${who} 选择部署区边：${edgeLabel(spec.edge ?? "top")}`;
        case "tp_roll": return "掷先手骰（2D6，掷出平点可继续使用卡牌）";
        case "tp_initiative_card":
          return spec.card === "reroll"
            ? `${who} 使用 Re-roll 卡重掷先手骰`
            : `${who} 使用先手修正卡（${(spec.delta ?? 0) > 0 ? "+" : ""}${spec.delta ?? 0}）`;
        case "tp_initiative_pass": return `${who} 放弃使用先手卡（Pass）`;
        case "tp_decide": return `${who} 选择 ${teamLabel(spec.chosenTeam)} 获得本 TP 先手`;
        case "primary_choose": return `${who} 秘密选择 Primary 计分轨（终局公开）`;
        case "sequence_choose": return `${who} 为目标 ${spec.objectiveId} 分配 Sequence Code ${spec.code}`;
        case "gambit_use": return `${who} 使用 Tac Op 战略诡计：${approvedOpsTitle(spec.tacOpId)}（回应者另选）`;
        case "gambit_resolve": return `${who} 为 ${approvedOpsTitle(state.approvedOps?.pendingGambit?.kind === "seekers" ? "OP-TAC-2026-SECURITY-01" : "OP-TAC-2026-SEEKANDDESTROY-01")} 选定：${maybeNames}`;
        case "gambit_pass": return `${who} 跳过 Tac Op 战略诡计`;
        case "secure": return `${actor} 执行 Secure（目标 ${spec.objectiveId}）`;
        case "loot": return `${actor} 执行 Loot（目标 ${spec.objectiveId}）`;
        case "transmit": return `${actor} 执行 Initiate Transmission（目标 ${spec.objectiveId}）`;
        case "convert": return `${actor} 执行 Convert Data-Spirit（目标 ${spec.objectiveId}）`;
        case "desecrate": return `${actor} 执行 Desecrate（目标 ${spec.objectiveId}）`;
        case "extract_key": return `${actor} 执行 Extract Key（目标 ${spec.objectiveId}）`;
        case "direct_signal": return `${actor} 执行 Direct Signal（目标 ${spec.objectiveId}）`;
        case "input_code": return `${actor} 执行 Input Code（目标 ${spec.objectiveId}，转移至 ${spec.destinationId}）`;
        case "claim_trophy": return `${actor} 执行 Claim Trophy（${spec.trophyId}）`;
        default: return `${who} · Approved Ops ${op}`;
      }
    }
    case "start_deployment":
      return "开始部署（掷部署先手）";
    case "choose_drop_zone":
      return `选择部署区：${edgeLabel(spec.edge)}（${edgeLabelEn(spec.edge)}，对边归对手）`;
    case "roll_initiative":
      return "掷先手骰（Strategy phase）";
    case "choose_initiative":
      return `让 ${teamLabel(spec.chosenTeam)} 获得本 TP 先手（先后手选择）`;
    case "pass_gambit":
      return `${teamLabel(action.actorId)} 跳过战略诡计（Pass）`;
    case "activate":
      return `激活 ${actor} · 选定 ${orderLabel(spec.order)}`;
    case "reposition":
      return `移动 ${actor} → ${pointText(spec.to)}${moveDistanceText(findOp(state, action.actorId), spec.to)}`;
    case "dash":
      return `冲刺 ${actor} → ${pointText(spec.to)}${moveDistanceText(findOp(state, action.actorId), spec.to)}`;
    case "fall_back":
      return `后撤 ${actor} → ${pointText(spec.to)}${moveDistanceText(findOp(state, action.actorId), spec.to)}`;
    case "charge":
      return `冲锋 ${actor} → ${pointText(spec.to)}${moveDistanceText(findOp(state, action.actorId), spec.to)}`;
    case "onslaught_charge":
      return `Devastating Onslaught 冲锋：${actor} → 目标 ${targetDisplay(state, spec.targetId)} → ${pointText(spec.to)}${moveDistanceText(findOp(state, action.actorId), spec.to)}（免费 0AP · 最多 ${DEVASTATING_ONSLAUGHT_RANGE_IN}″ · 须停在所选目标 control range 内）`;
    case "skip_devastating_onslaught":
      return `放弃 Devastating Onslaught（${teamLabel(action.actorId)}，免费）`;
    case "finish_move":
      return `完成剩余移动 ${actor} → ${pointText(spec.to)}${moveDistanceText(findOp(state, action.actorId), spec.to)}`;
    case "deploy":
      return `部署 ${actor} → ${pointText(spec.to)}（Conceal）`;
    case "shoot": {
      const aura =
        spec.malignantAura === true
          ? ` · ${ployDisplayNameForSide(state, findOp(state, action.actorId)?.team ?? action.actorId, "malignant_aura")}`
          : "";
      const auspex = spec.auspex === true ? " · AUSPEX" : "";
      return `射击：${actor} → ${targetDisplay(state, spec.targetId)}（${weaponName(state, action.actorId, spec.weaponId)}）${aura}${auspex}`;
    }
    case "fight": {
      const shock =
        spec.shockAssault === true
          ? ` · ${ployDisplayNameForSide(state, findOp(state, action.actorId)?.team ?? action.actorId, "shock_assault")}`
          : "";
      return `近战：${actor} → ${targetDisplay(state, spec.targetId)}（${weaponName(
        state,
        action.actorId,
        spec.weaponId,
      )} vs ${targetWeaponName(state, spec.targetId, spec.defenderWeaponId)}）${shock}`;
    }
    case "guard":
      return `警戒 Guard：${actor}（进入 on guard）`;
    case "operate_hatch":
      return `操作舱门：${actor} · ${spec.accessPointId}`;
    case "breach":
      return `破门：${actor} · ${spec.accessPointId}`;
    case "initiate_transmission":
      return `发起传输：${actor} → ${spec.objectiveId}`;
    case "hatchway_fight":
      return `舱门近战：${actor} → ${targetDisplay(state, spec.targetId)}（${weaponName(
        state,
        action.actorId,
        spec.weaponId,
      )}）`;
    case "on_guard_interrupt": {
      const variant =
        spec.variant === "shoot" ? "射击" : spec.variant === "fight" ? "近战" : "舱门近战";
      const weapon =
        spec.variant === "shoot" || spec.variant === "fight" || spec.variant === "hatchway_fight"
          ? `（${weaponName(state, action.actorId, spec.weaponId)}）`
          : "";
      return `Guard 打断 · ${variant}：${actor} → ${targetDisplay(state, spec.targetId)}${weapon}`;
    }
    case "skip_guard":
      return `${teamLabel(action.actorId)} 跳过 Guard 打断窗口`;
    case "skip_unending_bloodshed":
      return `${teamLabel(action.actorId)} 放弃 Unending Bloodshed 失能前反击`;
    case "command_re_roll": {
      const window = state.pendingRollWindow;
      const dice = window ? rollWindowTurnDice(window)?.dice : undefined;
      const die = dice?.[spec.dieIndex];
      const label = spec.pool === "defence" ? "防御骰" : "攻击骰";
      const dieText = die
        ? `（当前 ${die.value} · ${die.state === "fail" ? "失败" : die.state === "critical" ? "critical" : "normal"}）`
        : "";
      return `${teamLabel(action.actorId)} 使用 Command Re-roll：重掷${label} #${spec.dieIndex + 1}${dieText}`;
    }
    case "pass_command_reroll":
      return `${teamLabel(action.actorId)} 放弃 Command Re-roll（结束本次掷骰响应）`;
    case "skip_wrath_of_vengeance":
      return `${teamLabel(action.actorId)} 放弃 Wrath of Vengeance 额外动作`;
    case "use_tilting_shields":
      return `${teamLabel(action.actorId)} 使用 TILTING SHIELDS（对手本序列攻击骰结果 <6 不能为 critical）`;
    case "decline_tilting_shields":
      return `${teamLabel(action.actorId)} 放弃 TILTING SHIELDS 响应`;
    case "counteract":
      return `反制：${actor}（免费 1AP 动作）`;
    case "skip_counteract":
      return state.counteracting
        ? `取消反制：${teamLabel(action.actorId)}`
        : `${teamLabel(action.actorId)} 跳过反制窗口`;
    case "end_activation":
      return `结束 ${actor} 的激活`;
    case "spend_cp":
      return `${actor} 花费 ${spec.cpCost}CP（${spec.reason}）`;
    case "strategic_gambit": {
      const detail =
        spec.doctrine !== undefined
          ? `（选择 ${doctrineLabel(spec.doctrine)}）`
          : spec.tacticFrom !== undefined && spec.tacticTo !== undefined
            ? `（副 Chapter Tactic：${spec.tacticFrom.toUpperCase()} → ${spec.tacticTo.toUpperCase()}）`
            : "";
      return `${teamLabel(action.actorId)} 使用战略诡计：${ployDisplayNameForSide(state, action.actorId, spec.ployId)}${detail}`;
    }
    case "firefight_ploy": {
      const target = spec.targetId !== undefined ? `（目标：${targetDisplay(state, spec.targetId)}）` : "";
      const success =
        spec.ployId === "unending_bloodshed" && spec.success !== undefined
          ? `（用 ${spec.success} success 反击）`
          : "";
      const doctrine =
        spec.ployId === "adjust_doctrine" && spec.doctrine !== undefined
          ? `（改选为 ${doctrineLabel(spec.doctrine)}）`
          : "";
      const wrath =
        spec.ployId === "wrath_of_vengeance" ? "（获得一个额外免费 1AP 动作，须与首个动作不同）" : "";
      return `${teamLabel(action.actorId)} 使用火拼诡计：${ployDisplayNameForSide(state, action.actorId, spec.ployId)}${target}${success}${doctrine}${wrath}`;
    }
    case "infernal_pact":
      return `${actor} 使用 Infernal Pact：Mark → ${spec.mark}`;
    case "optics":
      return `${actor} 使用 OPTICS（至其下次激活开始前，射击时敌方不能被遮蔽）`;
    case "unleash_daemon":
      return `${actor} 释放恶魔（至战斗结束：受伤 4+ −1；Daemonic Claw 获得 Ceaseless / Lethal 5+）`;
    case "heroic_leader_combat_doctrine":
      return `${teamLabel(action.actorId)} 以 Heroic Leader 使用 Combat Doctrine（选择 ${doctrineLabel(spec.doctrine)}）`;
  }
  void params;
  return `${actor} · ${action.kind}`;
}

export function actionCostText(action: Action, state: GameState, params: RuleParams): string {
  const cost = actionCostFor(action, state, params);
  const parts: string[] = [];
  if (cost.ap > 0) parts.push(`${cost.ap}AP`);
  if (cost.cp && cost.cp > 0) parts.push(`${cost.cp}CP`);
  return parts.length > 0 ? parts.join(" + ") : "免费";
}

// ---------------------------------------------------------------------------
// 阶段指示器 / 比分条
// ---------------------------------------------------------------------------

export interface PhaseStepVM {
  key: string;
  label: string;
  active: boolean;
  done: boolean;
}

export interface PhaseIndicatorVM {
  phase: GameState["phase"];
  title: string;
  subtitle: string;
  activeTeam: TeamId | null;
  steps: PhaseStepVM[];
  notes: string[];
}

export function buildPhaseIndicator(state: GameState, params: RuleParams): PhaseIndicatorVM {
  const stepsDef: { key: string; label: string }[] = [
    { key: "setup", label: "准备" },
    { key: "deploy", label: "部署 / 侦察映射" },
  ];
  for (let n = 1; n <= params.turningPoints; n++) {
    stepsDef.push({ key: `tp${n}`, label: `第 ${n} TP` });
  }
  stepsDef.push({ key: "game_end", label: "终局" });

  let activeIndex = 0;
  if (state.phase === "deploy") activeIndex = 1;
  else if (state.phase === "turning_point") activeIndex = 2 + Math.max(0, state.tp - 1);
  else if (state.phase === "game_end") activeIndex = 2 + params.turningPoints;

  const steps: PhaseStepVM[] = stepsDef.map((s, index) => ({
    ...s,
    active: index === activeIndex,
    done: index < activeIndex,
  }));

  let title: string;
  let subtitle: string;

  if (state.phase === "setup") {
    title = "准备阶段";
    subtitle = "尚未开局：点击「开始部署」决定部署先手并进入部署阶段。";
  } else if (state.phase === "deploy") {
    if (Object.keys(state.dropZones).length === 0) {
      title = "部署阶段 · 选择部署区";
      subtitle = `部署先手：${teamLabel(state.initiative)}。选择一条棋盘边作为己方部署区（对边归对手）。这也是旧版「侦察先后手」在第 3 版的映射之一。`;
    } else {
      const active = state.activeTeam;
      const deployedByTeam = state.operatives.filter((o) => o.team === active && o.deployed).length;
      const teamSize = state.operatives.filter((o) => o.team === active).length;
      const batchSize = Math.max(
        1,
        Math.ceil((teamSize * params.deployFraction.numerator) / params.deployFraction.denominator),
      );
      const batchTotal = Math.max(1, Math.ceil(teamSize / batchSize));
      const batchIndex = Math.min(batchTotal, Math.floor(deployedByTeam / batchSize) + 1);
      title = "部署阶段 · 逐模型落位";
      subtitle = `当前行动方：${teamLabel(active)}（第 ${batchIndex}/${batchTotal} 批）。在己方部署区拖放/点击落子，实时显示能否放置。`;
    }
  } else if (state.phase === "turning_point") {
    if (state.subPhase === "strategy") {
      title = `第 ${state.tp} / ${params.turningPoints} TP · 策略阶段`;
      if (state.strategyStep === "roll") {
        subtitle = "掷先手骰：双方各 1D6 决定本 TP 由谁决定先手归属。";
      } else if (state.strategyStep === "decide") {
        subtitle = `先手选择（侦察映射）：${teamLabel(state.initiativeDecider)} 决定本 TP 先手归属；随后按 TP 发放 CP 并翻回 ready。`;
      } else {
        subtitle = `战略诡计轮次：${teamLabel(state.activeTeam)} 行动。可使用战略诡计（Strategy ploy）或 Pass（连续两次 Pass 进入火拼阶段）。`;
      }
    } else {
      title = `第 ${state.tp} / ${params.turningPoints} TP · 火拼阶段`;
      if (state.pendingDevastatingOnslaught !== undefined) {
        const pending = state.pendingDevastatingOnslaught;
        subtitle = `Devastating Onslaught：${operativeLabel(pending.operativeId)} 可选择一个 ${DEVASTATING_ONSLAUGHT_RANGE_IN}″ 内敌方目标，执行免费 Charge（最多 ${DEVASTATING_ONSLAUGHT_RANGE_IN}″，必须停在所选目标 control range 内；Conceal 可改为 Engage），或放弃。`;
      } else if (state.pendingTiltingShields !== undefined) {
        const window = state.pendingTiltingShields;
        subtitle = `TILTING SHIELDS 响应窗口：${teamLabel(window.turn)} 可在对手掷出攻击骰后、重掷前使用（每 TP 一次，0CP），使对手本序列攻击骰结果 <6 不能保留为 critical success，或放弃。`;
      } else if (state.pendingRollWindow !== undefined) {
        const window = state.pendingRollWindow;
        subtitle = `掷骰响应窗口（Command Re-roll）：${teamLabel(window.turn)} 可支付 ${params.ployCostCp}CP 重掷其一枚己方骰子（每枚骰只能重掷一次），或放弃。${rollWindowDiceSummary(window)}`;
      } else if (state.pendingWrathOfVengeance !== undefined) {
        const pending = state.pendingWrathOfVengeance;
        subtitle = `Wrath of Vengeance 响应窗口：${operativeLabel(pending.operativeId)} 已完成反制首个动作（${pending.firstActionKind}），${teamLabel(pending.team)} 可支付 1CP 获得一个额外免费 1AP 动作（须与首个动作不同），或放弃。`;
      } else if (state.pendingUnendingBloodshed !== undefined) {
        const pending = state.pendingUnendingBloodshed;
        const isAttacker = pending.operativeId === pending.attackerId;
        const normals = isAttacker ? pending.attackerNormals : pending.defenderNormals;
        const criticals = isAttacker ? pending.attackerCriticals : pending.defenderCriticals;
        subtitle = `Unending Bloodshed 响应窗口：${operativeLabel(pending.operativeId)} 已失能但尚未移出战场，${teamLabel(pending.team)} 可用 1CP 选择一枚未结算成功反击（normal ${normals} / critical ${criticals}），或放弃。`;
      } else if (state.guardWindow !== null) {
        subtitle = `Guard 打断窗口：${teamLabel(state.guardWindow)} 可让 on guard 干员免费射击/近战，或跳过窗口继续敌方激活。`;
      } else if (state.pendingMove !== null) {
        const remaining = Math.max(0, state.pendingMove.allowanceIn - state.pendingMove.movedIn);
        subtitle = `${operativeLabel(state.pendingMove.actorId)} 剩余移动 ${remaining.toFixed(2)}″：在棋盘上选落点完成剩余移动。`;
      } else if (state.counteracting && state.activeOperativeId) {
        subtitle = state.wrathExtraAction
          ? `反制额外动作（Wrath of Vengeance）：${operativeLabel(state.activeOperativeId)} 可做一个额外的免费 1AP 动作（须与首个动作 ${state.wrathExtraAction.firstActionKind} 不同；移动最多 ${params.counteract.moveCapIn}″）。`
          : `反制中：${operativeLabel(state.activeOperativeId)} 可做一个免费 1AP 动作（移动最多 ${params.counteract.moveCapIn}″），或取消反制。`;
      } else if (state.activeOperativeId) {
        const op = findOp(state, state.activeOperativeId);
        const apl = op ? operativeApl(op).remaining : 0;
        subtitle = `${operativeLabel(state.activeOperativeId)} 激活中（${orderLabel(op?.order ?? null)} · 剩 ${apl} APL）。行动方：${teamLabel(state.activeTeam)}。`;
      } else if (inCounteractWindow(state)) {
        subtitle = `反制窗口：${teamLabel(state.activeTeam)} 已无 ready 干员，可选一名已 expended 的 Engage 干员反制，或跳过。`;
      } else {
        subtitle = `当前行动方：${teamLabel(state.activeTeam)}。选择一枚 ready 干员并指定 Order 开始激活；本 TP 剩余未激活见右侧序列提示。`;
      }
    }
  } else {
    const result = state.result;
    if (result && result.outcome === "win") {
      title = `终局 · ${teamLabel(result.winner)} 获胜`;
    } else {
      title = "终局 · 平局";
    }
    const vpText = state.teams.map((t) => `${teamLabel(t)} ${state.vp[t] ?? 0}`).join(" · ");
    const vpBasis =
      state.mode === "mission" && state.missionRules
        ? "任务模式按任务规则结算任务 VP"
        : "无任务开放对战不结算任务 VP";
    subtitle = `VP ${vpText}（胜负口径：${result?.basis ?? "vp_comparison"}；${vpBasis}）。`;
  }

  const notes: string[] = [];
  if (state.phase === "deploy" || state.phase === "turning_point") {
    notes.push(
      "第 3 版没有独立 scout 阶段：部署即带 Conceal order；v4 的「侦察先后手/移动范围」映射为部署选边、部署区高亮与 Strategy 的先手选择。",
    );
  }
  if (state.phase === "turning_point" && state.subPhase === "strategy" && state.strategyStep === "gambits") {
    notes.push(
      "已登记队伍的 Strategy / Firefight ploy 可在动作面板使用（未接入效果者显式标注，不伪造 ploy 效果）；CP 计数条仍然常驻。",
    );
  }
  if (state.phase === "game_end") {
    notes.push("点击「新开一局」或输入新种子可重开；同种子同动作序列可复现（N2）。");
  }

  return { phase: state.phase, title, subtitle, activeTeam: state.activeTeam, steps, notes };
}

export interface TeamScoreVM {
  team: TeamId;
  label: string;
  color: string;
  vp: number;
  cp: number;
  readyCount: number;
  undeployedCount: number;
  hasInitiative: boolean;
  isActive: boolean;
  isDecider: boolean;
}

export interface ScoreBarVM {
  teams: TeamScoreVM[];
  tp: number;
  turningPoints: number;
  remainingTps: number;
}

export function buildScoreBar(state: GameState, params: RuleParams): ScoreBarVM {
  const teams: TeamScoreVM[] = state.teams.map((team) => ({
    team,
    label: teamLabel(team),
    color: teamColor(team),
    vp: state.vp[team] ?? 0,
    cp: state.cp[team] ?? 0,
    readyCount: state.operatives.filter(
      (o) => o.team === team && o.deployed && o.activationState === "ready" && o.woundsCurrent > 0,
    ).length,
    undeployedCount: state.operatives.filter((o) => o.team === team && !o.deployed).length,
    hasInitiative: state.initiative === team,
    isActive: state.activeTeam === team,
    isDecider: state.initiativeDecider === team,
  }));
  const remainingTps =
    state.phase === "turning_point" || state.phase === "game_end"
      ? Math.max(0, params.turningPoints - state.tp + (state.phase === "turning_point" ? 1 : 0))
      : params.turningPoints;
  return { teams, tp: state.tp, turningPoints: params.turningPoints, remainingTps };
}

// ---------------------------------------------------------------------------
// 任务状态与任务运行时规则展示（M9 Stage 33，§38）
//
// 全部展示数值由 `GameState` / `missionRules` / 参数派生（不在组件里硬编码规则值）；
// 仅当 `mode === "mission"` 且存在 `missionRules` 时 `buildMissionView` 才返回非 null，
// 开放对战与不带 rules 的旧任务保持原有界面路径。
// ---------------------------------------------------------------------------

export function statusLabel(status: string): string {
  switch (status) {
    case "stunned":
      return "Stunned（眩晕）";
    case SHOCKWAVE_TOKEN:
      return "Shockwave token（冲击波标记）";
    default:
      return status;
  }
}

export function statusDescription(status: string): string {
  switch (status) {
    case SHOCKWAVE_TOKEN:
      return "Shockwave token：己方仍有未 expended 且不持有该 token 的干员时，带 token 的干员不能激活或执行动作；带 token 的干员 expended 时移除该 token。";
    case "stunned":
      return "Stunned：生效 APL −1（下限 0），持续到目标的下一次激活结束；若在其自身激活中施加，则本次与下一次激活都受影响。";
    default:
      return statusLabel(status);
  }
}

export function objectiveKindLabel(kind: ObjectiveState["kind"]): string {
  return kind === "primary" ? "主要 Objective" : "次要 Objective";
}

export function objectiveControllerLabel(controller: TeamId | null): string {
  return controller ? `${teamLabel(controller)} 控制` : "未被控制";
}

export function objectiveControlledTpsText(
  controlledTps: Record<string, number>,
  teams: readonly TeamId[],
): string {
  return teams.map((team) => `${teamLabel(team)} ${controlledTps[team] ?? 0}`).join(" · ");
}

/** 棋盘目标标签：本地化控制方，并标注 transmitting（缺省视为 false）。 */
export function objectiveBoardLabel(
  objective: Pick<ObjectiveState, "id" | "controller" | "transmitting">,
): string {
  const parts = [`目标 ${objective.id}`];
  if (objective.controller) parts.push(teamLabel(objective.controller));
  if (objective.transmitting) parts.push("传输中");
  return parts.join(" · ");
}

export function missionVpConditionLabel(condition: MissionVpConditionKind): string {
  switch (condition) {
    case "controls_any_transmitting":
      return "控制至少 1 个 transmitting objective marker";
    case "controls_more_transmitting_than_enemy":
      return "控制的 transmitting objective marker 数严格多于敌方";
  }
}

export function missionVpRuleText(rule: MissionVpRule): string {
  return `${missionVpConditionLabel(rule.condition)} → +${rule.vp}VP`;
}

export function missionVpFromTpText(vpFromTp: number): string {
  return `TP${vpFromTp} 起每个 TP 结束时按下列条件结算 VP（更早的 TP 结束不结算）`;
}

export function missionScoringStatusText(state: GameState, vpFromTp: number): string {
  if (state.phase === "game_end") return "对局已结束：任务 VP 已按任务规则结算";
  if (state.phase !== "turning_point") return "尚未进入 Turning Point：暂不结算任务 VP";
  return state.tp >= vpFromTp
    ? `当前 TP${state.tp}：本 TP 结束时会结算任务 VP`
    : `当前 TP${state.tp}：本 TP 结束不结算任务 VP（从 TP${vpFromTp} 起结算）`;
}

export type MissionTpRulesSource = Pick<
  MissionRuntimeRules,
  "moveStatModifiers" | "dashStumble" | "readyStepEffects"
>;

function signedInches(deltaIn: number): string {
  if (deltaIn > 0) return `+${deltaIn}″`;
  if (deltaIn < 0) return `−${Math.abs(deltaIn)}″`;
  return "±0″";
}

export function missionTpRuleLines(rules: MissionTpRulesSource, tp: number): string[] {
  const lines: string[] = [];
  for (const modifier of rules.moveStatModifiers ?? []) {
    if (modifier.tp === tp) {
      lines.push(`Move 属性 ${signedInches(modifier.deltaIn)}（本 TP 内）`);
    }
  }
  for (const stumble of rules.dashStumble ?? []) {
    if (stumble.tp === tp) {
      lines.push(`Dash 失误：掷骰出 ${stumble.onRoll} 则本次移动上限 ${stumble.maxMoveIn}″`);
    }
  }
  for (const effect of rules.readyStepEffects ?? []) {
    if (effect.tp !== tp) continue;
    if (effect.heavyDamageDice) {
      lines.push(
        `Ready step：与 Massif Ballistus 边之间在 control range 内无 Heavy 地形的干员受 ${effect.heavyDamageDice} 伤害（分别掷骰）`,
      );
    }
    if (effect.shockwaveToken) {
      lines.push(
        "Ready step：与 Massif Ballistus 边之间在 control range 内无 Light/Heavy 地形的干员获得 Shockwave token",
      );
    }
  }
  return lines;
}

export interface MissionTpRuleLineVM {
  tp: number;
  lines: string[];
}

/** 汇总每 TP 有实际规则文本的条目（按 TP 升序；无规则的 TP 不列出）。 */
export function missionTpRuleSchedule(rules: MissionTpRulesSource): MissionTpRuleLineVM[] {
  const tps = new Set<number>();
  for (const modifier of rules.moveStatModifiers ?? []) tps.add(modifier.tp);
  for (const stumble of rules.dashStumble ?? []) tps.add(stumble.tp);
  for (const effect of rules.readyStepEffects ?? []) tps.add(effect.tp);
  return [...tps]
    .sort((a, b) => a - b)
    .map((tp) => ({ tp, lines: missionTpRuleLines(rules, tp) }))
    .filter((row) => row.lines.length > 0);
}

export function massifBallistusEdgeText(
  required: boolean,
  edge: KillzoneEdge | null | undefined,
): string | null {
  if (!edge && !required) return null;
  if (!edge) return "Massif Ballistus 边：尚未确定（随机中立边）";
  return `Massif Ballistus 边：${edgeLabel(edge)}（${edgeLabelEn(edge)}）`;
}

const MISSION_ACTION_LABELS: Record<string, string> = {
  initiate_transmission: "发起传输 INITIATE TRANSMISSION",
};

export function missionActionLabel(id: string): string {
  return MISSION_ACTION_LABELS[id] ?? id;
}

export function missionActionEffectText(effect: MissionActionRuntime["effect"]): string {
  switch (effect) {
    case "objective_transmitting_until_next_tp":
      return "目标 objective 进入 transmitting，直到下个 TP 开始";
  }
}

export function missionActionConstraintTexts(action: MissionActionRuntime): string[] {
  const out: string[] = [];
  if (action.forbiddenTurningPoints.length > 0) {
    out.push(`TP${action.forbiddenTurningPoints.join("、TP")} 不可执行`);
  }
  if (action.forbiddenInEnemyControlRange) out.push("不可在敌方 control range 内执行");
  return out;
}

export interface MissionActionVM {
  id: string;
  label: string;
  ap: number;
  costText: string;
  constraints: string[];
  effectText: string;
}

export function buildMissionActionVM(action: MissionActionRuntime): MissionActionVM {
  return {
    id: action.id,
    label: missionActionLabel(action.id),
    ap: action.ap,
    costText: `${action.ap}AP`,
    constraints: missionActionConstraintTexts(action),
    effectText: missionActionEffectText(action.effect),
  };
}

export interface MissionObjectiveVM {
  id: string;
  kind: ObjectiveState["kind"];
  kindLabel: string;
  controller: TeamId | null;
  controllerLabel: string;
  controlledTps: Record<string, number>;
  controlledTpsText: string;
  transmitting: boolean;
  boardLabel: string;
}

export interface MissionVpRuleVM {
  id: string;
  condition: MissionVpConditionKind;
  conditionLabel: string;
  vp: number;
  text: string;
}

export interface MissionShockwaveOperativeVM {
  id: string;
  label: string;
  team: TeamId;
  teamLabel: string;
}

export interface MissionMassifEdgeVM {
  required: boolean;
  edge: KillzoneEdge | null;
  text: string;
}

export interface MissionViewVM {
  objectives: MissionObjectiveVM[];
  vpFromTp: number;
  vpFromTpText: string;
  scoringStatusText: string;
  vpRules: MissionVpRuleVM[];
  currentTp: number;
  currentTpLines: string[];
  tpSchedule: MissionTpRuleLineVM[];
  massifEdge: MissionMassifEdgeVM | null;
  actions: MissionActionVM[];
  shockwaveTokenRequired: boolean;
  shockwaveOperatives: MissionShockwaveOperativeVM[];
}

/**
 * 任务面板视图模型：仅 `mode === "mission"` 且任务带运行时规则时返回非 null；
 * 开放对战与不带 rules 的旧任务返回 null（界面不渲染任务面板）。
 */
export function buildMissionView(state: GameState): MissionViewVM | null {
  if (state.mode !== "mission" || !state.missionRules) return null;
  const rules = state.missionRules;
  const teams = state.teams;
  const objectives: MissionObjectiveVM[] = state.objectives.map((objective) => {
    const controlledTps: Record<string, number> = {};
    for (const team of teams) controlledTps[team] = objective.controlledTps[team] ?? 0;
    return {
      id: objective.id,
      kind: objective.kind,
      kindLabel: objectiveKindLabel(objective.kind),
      controller: objective.controller,
      controllerLabel: objectiveControllerLabel(objective.controller),
      controlledTps,
      controlledTpsText: objectiveControlledTpsText(controlledTps, teams),
      transmitting: objective.transmitting === true,
      boardLabel: objectiveBoardLabel(objective),
    };
  });
  const vpRules: MissionVpRuleVM[] = rules.vpRules.map((rule) => ({
    id: rule.id,
    condition: rule.condition,
    conditionLabel: missionVpConditionLabel(rule.condition),
    vp: rule.vp,
    text: missionVpRuleText(rule),
  }));
  const massifRequired = rules.randomMassifBallistusEdge === true;
  const massifText = massifBallistusEdgeText(massifRequired, state.massifBallistusEdge);
  const shockwaveOperatives: MissionShockwaveOperativeVM[] = state.operatives
    .filter((op) => op.statuses.has(SHOCKWAVE_TOKEN))
    .map((op) => ({
      id: op.id,
      label: operativeLabel(op.id),
      team: op.team,
      teamLabel: teamLabel(op.team),
    }));
  return {
    objectives,
    vpFromTp: rules.vpFromTp,
    vpFromTpText: missionVpFromTpText(rules.vpFromTp),
    scoringStatusText: missionScoringStatusText(state, rules.vpFromTp),
    vpRules,
    currentTp: state.tp,
    currentTpLines: state.tp > 0 ? missionTpRuleLines(rules, state.tp) : [],
    tpSchedule: missionTpRuleSchedule(rules),
    massifEdge: massifText
      ? { required: massifRequired, edge: state.massifBallistusEdge ?? null, text: massifText }
      : null,
    actions: (rules.missionActions ?? []).map(buildMissionActionVM),
    shockwaveTokenRequired: (rules.readyStepEffects ?? []).some((effect) => effect.shockwaveToken === true),
    shockwaveOperatives,
  };
}

// ---------------------------------------------------------------------------
// 干员卡片 / 激活序列
// ---------------------------------------------------------------------------

export interface WeaponVM {
  id: string;
  name: string;
  kind: "ranged" | "melee";
  rangeIn: number | null;
  atk: number;
  hit: number;
  dmgNormal: number;
  dmgCrit: number;
}

export interface OperativeCardVM {
  id: string;
  label: string;
  team: TeamId;
  teamLabel: string;
  color: string;
  deployed: boolean;
  alive: boolean;
  injured: boolean;
  woundsCurrent: number;
  woundsMax: number;
  order: "engage" | "conceal" | null;
  orderLabel: string;
  activationState: "ready" | "expended";
  activationLabel: string;
  aplBase: number;
  aplEffective: number;
  aplRemaining: number;
  aplSpent: number;
  isActive: boolean;
  isCounteracting: boolean;
  onGuard: boolean;
  statuses: string[];
  position: Point;
  baseRadius: number;
  weapons: WeaponVM[];
  hasOrderAction: boolean;
}

export function buildOperativeCards(
  state: GameState,
  legalActions: Action[],
): OperativeCardVM[] {
  const orderActors = new Set(
    legalActions.filter((a) => a.kind === "activate").map((a) => a.actorId),
  );
  const cards: OperativeCardVM[] = [];
  for (const team of state.teams) {
    for (const op of state.operatives.filter((o) => o.team === team)) {
      const apl = operativeApl(op);
      const alive = op.woundsCurrent > 0;
      cards.push({
        id: op.id,
        label: operativeLabel(op.id),
        team,
        teamLabel: teamLabel(team),
        color: teamColor(team),
        deployed: op.deployed,
        alive,
        injured: alive && op.woundsCurrent < op.woundsMax / 2,
        woundsCurrent: op.woundsCurrent,
        woundsMax: op.woundsMax,
        order: op.order,
        orderLabel: orderLabel(op.order),
        activationState: op.activationState,
        activationLabel: activationStateLabel(op),
        aplBase: op.aplBase,
        aplEffective: apl.effective,
        aplRemaining: apl.remaining,
        aplSpent: op.aplSpent,
        isActive: state.activeOperativeId === op.id,
        isCounteracting: state.counteracting && state.activeOperativeId === op.id,
        onGuard: op.onGuard,
        statuses: [...op.statuses],
        position: { ...op.position },
        baseRadius: op.baseRadius,
        weapons: op.weapons.map((w) => ({
          id: w.id,
          name: w.name,
          kind: w.kind,
          rangeIn: w.rangeIn,
          atk: w.atk,
          hit: w.hit,
          dmgNormal: w.dmgNormal,
          dmgCrit: w.dmgCrit,
        })),
        hasOrderAction: orderActors.has(op.id),
      });
    }
  }
  return cards;
}

export interface ActivationQueueTeamVM {
  team: TeamId;
  label: string;
  color: string;
  ready: { id: string; label: string; isActive: boolean }[];
  expended: { id: string; label: string }[];
}

export interface ActivationQueueVM {
  active: boolean;
  tp: number;
  teams: ActivationQueueTeamVM[];
  totalReady: number;
}

export function buildActivationQueue(state: GameState): ActivationQueueVM {
  const teams: ActivationQueueTeamVM[] = state.teams.map((team) => {
    const ops = state.operatives.filter(
      (o) => o.team === team && o.deployed && o.woundsCurrent > 0,
    );
    return {
      team,
      label: teamLabel(team),
      color: teamColor(team),
      ready: ops
        .filter((o) => o.activationState === "ready")
        .map((o) => ({
          id: o.id,
          label: operativeLabel(o.id),
          isActive: state.activeOperativeId === o.id,
        })),
      expended: ops
        .filter((o) => o.activationState === "expended")
        .map((o) => ({ id: o.id, label: operativeLabel(o.id) })),
    };
  });
  return {
    active: state.phase === "turning_point",
    tp: state.tp,
    teams,
    totalReady: teams.reduce((sum, t) => sum + t.ready.length, 0),
  };
}

// ---------------------------------------------------------------------------
// 合法动作面板
// ---------------------------------------------------------------------------

export interface ActionOptionVM {
  key: string;
  action: Action;
  kind: ActionKind;
  label: string;
  costText: string;
  group: string;
  actorId: string;
}

export interface ActionSectionVM {
  id: string;
  title: string;
  hint?: string;
  options: ActionOptionVM[];
}

export interface MoveModeVM {
  kind: MovePreviewKind;
  label: string;
  ap: number;
  count: number;
  maxIn: number;
  selected: boolean;
  color: string;
}

export interface ActionBarVM {
  sections: ActionSectionVM[];
  moveModes: MoveModeVM[];
  focusActorId: string | null;
}

export function buildActionBar(
  state: GameState,
  params: RuleParams,
  legalActions: Action[],
  selectedOperativeId: string | null,
  moveMode: MovePreviewKind | null,
  selectedTargetId: string | null = null,
): ActionBarVM {
  const focusActorId = state.pendingDevastatingOnslaught
    ? state.pendingDevastatingOnslaught.operativeId
    : state.pendingTiltingShields
    ? state.pendingTiltingShields.actorId
    : state.pendingRollWindow
    ? state.pendingRollWindow.actorId
    : state.pendingWrathOfVengeance
    ? state.pendingWrathOfVengeance.operativeId
    : state.wrathExtraAction
    ? state.wrathExtraAction.operativeId
    : state.pendingUnendingBloodshed
    ? state.pendingUnendingBloodshed.operativeId
    : state.guardWindow
    ? (state.operatives.find(
        (o) => o.team === state.guardWindow && legalActions.some((a) => a.kind === "on_guard_interrupt" && a.actorId === o.id),
      )?.id ??
      state.operatives.find((o) => o.team === state.guardWindow && o.onGuard)?.id ??
      null)
    : (state.activeOperativeId ?? selectedOperativeId);

  const optionOf = (action: Action, index: number, overrides: Partial<ActionOptionVM> = {}): ActionOptionVM => ({
    key: `${action.id}#${index}`,
    action,
    kind: action.kind,
    label: describeAction(action, state, params),
    costText: actionCostText(action, state, params),
    group: "other",
    actorId: action.actorId,
    ...overrides,
  });

  const byGroup: Record<string, ActionOptionVM[]> = {};
  const push = (group: string, option: ActionOptionVM) => {
    (byGroup[group] ??= []).push(option);
  };

  legalActions.forEach((action, index) => {
    if (MOVE_KINDS.includes(action.kind)) {
      if (action.kind === "finish_move") {
        const op = findOp(state, action.actorId);
        const spec = actionSpecOf(action);
        if (op && spec && spec.kind === "finish_move" && Math.hypot(spec.to.x - op.position.x, spec.to.y - op.position.y) < 0.011) {
          push("move", optionOf(action, index, { group: "move", label: `原地完成剩余移动：${operativeLabel(op.id)}（放弃剩余距离）` }));
        }
      }
      return;
    }
    if (action.kind === "activate") {
      push("order", optionOf(action, index, { group: "order" }));
      return;
    }
    if (action.kind === "skip_devastating_onslaught") {
      push("onslaught", optionOf(action, index, { group: "onslaught" }));
      return;
    }
    if (
      action.kind === "strategic_gambit" ||
      action.kind === "heroic_leader_combat_doctrine" ||
      action.kind === "unleash_daemon" ||
      action.kind === "firefight_ploy" ||
      action.kind === "skip_unending_bloodshed" ||
      action.kind === "skip_wrath_of_vengeance" ||
      action.kind === "use_tilting_shields" ||
      action.kind === "decline_tilting_shields" ||
      action.kind === "command_re_roll" ||
      action.kind === "pass_command_reroll"
    ) {
      push("ploy", optionOf(action, index, { group: "ploy" }));
      return;
    }
    if (action.kind === "approved_ops") {
      push("approved_ops", optionOf(action, index, { group: "approved_ops" }));
      return;
    }
    if (FLOW_KINDS.includes(action.kind)) {
      push("flow", optionOf(action, index, { group: "flow" }));
      return;
    }
    if (action.kind === "counteract" || action.kind === "skip_counteract") {
      push("counteract", optionOf(action, index, { group: "counteract" }));
      return;
    }
    if (GUARD_WINDOW_KINDS.includes(action.kind) || action.kind === "skip_guard") {
      push("guard_window", optionOf(action, index, { group: "guard_window" }));
      return;
    }
    if (ATTACK_KINDS.includes(action.kind)) {
      push("attack", optionOf(action, index, { group: "attack" }));
      return;
    }
    if (action.kind === "end_activation") {
      push("end", optionOf(action, index, { group: "end" }));
      return;
    }
    push("common", optionOf(action, index, { group: "common" }));
  });

  // 指定 Order 时：若选中干员有可激活动作，只列它的；否则列出所有 ready 干员的（避免选到 expended 后无按钮可用）。
  const orderOptions = byGroup.order ?? [];
  const selectedOrder = orderOptions.filter((o) => o.actorId === selectedOperativeId);
  if (orderOptions.length > 0) {
    byGroup.order = selectedOperativeId && selectedOrder.length > 0 ? selectedOrder : orderOptions;
  }

  const sections: ActionSectionVM[] = [];
  const addSection = (id: string, title: string, hint?: string) => {
    const options = byGroup[id] ?? [];
    if (options.length === 0) return;
    sections.push({ id, title, ...(hint ? { hint } : {}), options });
  };

  let flowHint: string | undefined;
  if (state.phase === "deploy" && Object.keys(state.dropZones).length === 0) {
    flowHint = "点击棋盘上的边或下面的按钮选择部署边；对边自动归对手。";
  } else if (state.phase === "turning_point" && state.subPhase === "strategy" && state.strategyStep === "gambits") {
    flowHint = `Pass 后轮到对方；连续双方 Pass 后进入火拼阶段。战略诡计见「使用 Ploy」区（消耗 ${params.ployCostCp}CP）。`;
  } else if (state.phase === "turning_point" && state.subPhase === "strategy" && state.strategyStep === "decide") {
    flowHint = `TP1 双方各 +${params.firstStrategyPhaseCp}CP；之后先手 +${params.laterStrategyPhaseCp.withInitiative}CP、后手 +${params.laterStrategyPhaseCp.withoutInitiative}CP。`;
  }
  if (state.pendingDevastatingOnslaught !== undefined) {
    addSection(
      "onslaught",
      "Devastating Onslaught",
      `免费 Charge（0AP）：先点选 ${DEVASTATING_ONSLAUGHT_RANGE_IN}″ 内的合格敌方目标，再点落点（最多 ${DEVASTATING_ONSLAUGHT_RANGE_IN}″，必须停在所选目标 control range 内；Conceal 可改为 Engage），或放弃。`,
    );
  }
  addSection("flow", "流程动作", flowHint);
  addSection(
    "approved_ops",
    "Approved Ops 规则动作",
    state.mode === "approved_ops"
      ? "只列出引擎当前合法且已实现的候选；先手卡、Tac Op、Crit 行动与反制窗口均包含在内。部署在棋盘上点选落点即可。"
      : undefined,
  );

  let ployHint: string | undefined;
  if (state.phase === "turning_point" && state.subPhase === "strategy" && state.strategyStep === "gambits") {
    ployHint = `Strategy ploy：消耗 ${params.ployCostCp}CP，每个战略诡计每 TP 限一次。`;
  } else if (state.pendingTiltingShields !== undefined) {
    ployHint = `TILTING SHIELDS 响应：0CP 使用（每 TP 一次），使对手本序列攻击骰结果 <6 不能保留为 critical success（Lethal / Rending / Severe 停用），或放弃。`;
  } else if (state.pendingRollWindow !== undefined) {
    ployHint = `掷骰响应：支付 ${params.ployCostCp}CP 的 Command Re-roll 重掷自己的一枚骰子（每枚骰只能重掷一次；不受每 TP 一次限制），或放弃。${rollWindowDiceSummary(state.pendingRollWindow)}`;
  } else if (state.pendingWrathOfVengeance !== undefined) {
    ployHint = `反制响应：用 ${params.ployCostCp}CP 的 Wrath of Vengeance 获得一个额外免费 1AP 动作（须与首个动作不同），或放弃；每 TP 每方一次。`;
  } else if (state.pendingUnendingBloodshed !== undefined) {
    ployHint = `失能前响应：用 ${params.ployCostCp}CP 的 Unending Bloodshed 选择一枚未结算成功反击，或放弃；响应结束后才移除失能者。`;
  } else if (state.phase === "turning_point" && state.subPhase === "firefight") {
    ployHint = `Firefight ploy：消耗 ${params.ployCostCp}CP，除 Command Re-roll 外每种每 TP 限一次。`;
  }
  addSection("ploy", "使用 Ploy", ployHint);

  addSection(
    "order",
    "指定 Order 并激活",
    state.activeOperativeId === null
      ? "每枚 ready 干员激活时先选 Engage 或 Conceal；未选中的干员可点击卡片切换。"
      : undefined,
  );
  addSection(
    "counteract",
    "反制窗口",
    state.counteracting
      ? "反制进行中：可做一个免费 1AP 动作，或取消反制。"
      : "反制是免费 1AP 动作；也可跳过本轮反制。",
  );
  addSection(
    "guard_window",
    "Guard 打断",
    state.guardWindow !== null
      ? "可让 on guard 干员免费打断，或跳过窗口让敌方继续激活；每次敌方激活限一次。"
      : "每个敌方激活限一次；打断后该干员不再 on guard 且本 TP 不能反制。",
  );
  addSection("attack", "攻击目标", "只列出引擎判定合法的目标与武器组合；目标掩体状态见棋盘高亮。");
  addSection("common", "通用动作");
  addSection("move", "剩余移动");
  addSection("end", "结束激活");

  // 移动方式（点选/拖动落点）；目的地标记在棋盘上直接可点。
  const moveOptions = legalActions.filter((a) => {
    if (focusActorId !== null && a.actorId !== focusActorId) return false;
    if (!MOVE_KINDS.includes(a.kind)) return false;
    if (a.kind === "onslaught_charge") {
      const spec = actionSpecOf(a);
      return (
        selectedTargetId !== null &&
        spec?.kind === "onslaught_charge" &&
        spec.targetId === selectedTargetId
      );
    }
    return true;
  });
  const moveModes: MoveModeVM[] = [];
  const op = findOp(state, focusActorId);
  if (op && moveOptions.length > 0) {
    const move = effectiveMoveFor(op, params, state);
    const counterCap = state.counteracting ? params.counteract.moveCapIn : Number.POSITIVE_INFINITY;
    for (const kind of MOVE_KINDS as MovePreviewKind[]) {
      const actions = moveOptions.filter((a) => a.kind === kind);
      if (actions.length === 0) continue;
      let maxIn = 0;
      if (kind === "finish_move") {
        maxIn = state.pendingMove
          ? Math.max(0, state.pendingMove.allowanceIn - state.pendingMove.movedIn)
          : 0;
      } else if (kind === "onslaught_charge") {
        maxIn = DEVASTATING_ONSLAUGHT_RANGE_IN;
      } else if (kind === "dash") {
        maxIn = Math.min(move, params.dashCapIn, counterCap);
      } else if (kind === "charge") {
        maxIn = Math.min(move + params.chargeBonusIn, counterCap);
      } else {
        maxIn = Math.min(kind === "fall_back" ? move : move, counterCap);
      }
      let ap = 0;
      try {
        ap = actionCostFor(actions[0]!, state, params).ap;
      } catch {
        ap = 0;
      }
      moveModes.push({
        kind,
        label: MOVE_KIND_LABELS[kind],
        ap,
        count: actions.length,
        maxIn,
        selected: moveMode === kind,
        color: MOVE_KIND_COLORS[kind],
      });
    }
  }

  return { sections, moveModes, focusActorId };
}

// ---------------------------------------------------------------------------
// 棋盘高亮 / 测距
// ---------------------------------------------------------------------------

export interface DropZoneHighlightVM {
  team: TeamId;
  label: string;
  color: string;
  polygon: Point[];
  active: boolean;
}

export interface EdgeOptionVM {
  edge: BoardEdge;
  label: string;
  polygon: Point[];
  action: Action | null;
  color: string;
}

export interface DeployPointVM {
  point: Point;
  baseRadius: number;
  action: Action;
}

export interface MoveRangeRingVM {
  kind: MovePreviewKind;
  label: string;
  radiusIn: number;
  color: string;
}

export interface MoveTargetVM {
  key: string;
  point: Point;
  kind: MovePreviewKind;
  baseRadius: number;
  action: Action;
  color: string;
}

export interface TargetVM {
  targetId: string;
  label: string;
  position: Point;
  baseRadius: number;
  kinds: ActionKind[];
  weapons: string[];
  cover: CoverInfo | null;
  color: string;
  actionCount: number;
}

export interface BoardHighlightsVM {
  dropZones: DropZoneHighlightVM[];
  edgeOptions: EdgeOptionVM[];
  deploy: {
    opId: string | null;
    opLabel: string | null;
    baseRadius: number;
    points: DeployPointVM[];
  };
  moveRings: MoveRangeRingVM[];
  moveTargets: MoveTargetVM[];
  targets: TargetVM[];
  focusActorId: string | null;
}

function specTargetId(spec: ActionSpec | undefined): string | null {
  if (!spec) return null;
  if (
    spec.kind === "shoot" ||
    spec.kind === "fight" ||
    spec.kind === "hatchway_fight" ||
    spec.kind === "on_guard_interrupt" ||
    spec.kind === "onslaught_charge"
  ) {
    return spec.targetId;
  }
  return null;
}

/** 动作的攻击目标 id（供界面按选中目标过滤与高亮）。 */
export function actionTargetId(action: Action): string | null {
  return specTargetId(actionSpecOf(action));
}

function specPoint(spec: ActionSpec | undefined): Point | null {
  if (!spec) return null;
  if (
    spec.kind === "reposition" ||
    spec.kind === "dash" ||
    spec.kind === "fall_back" ||
    spec.kind === "charge" ||
    spec.kind === "finish_move" ||
    spec.kind === "deploy" ||
    spec.kind === "onslaught_charge"
  ) {
    return spec.to;
  }
  return null;
}

export function buildBoardHighlights(
  state: GameState,
  params: RuleParams,
  legalActions: Action[],
  selectedOperativeId: string | null,
  moveMode: MovePreviewKind | null,
  selectedTargetId: string | null,
): BoardHighlightsVM {
  const dropZones: DropZoneHighlightVM[] = [];
  for (const team of state.teams) {
    const polygon = state.dropZones[team];
    if (!polygon) continue;
    dropZones.push({
      team,
      label: teamLabel(team),
      color: teamColor(team),
      polygon,
      active: state.activeTeam === team,
    });
  }

  const edgeOptions: EdgeOptionVM[] = [];
  if (
    state.phase === "deploy" &&
    Object.keys(state.dropZones).length === 0 &&
    legalActions.some((a) => a.kind === "choose_drop_zone")
  ) {
    const zones = edgeDropZones(params);
    for (const edge of BOARD_EDGES) {
      const action =
        legalActions.find((a) => {
          const spec = actionSpecOf(a);
          return spec?.kind === "choose_drop_zone" && spec.edge === edge;
        }) ?? null;
      if (!action) continue;
      edgeOptions.push({
        edge,
        label: `${edgeLabel(edge)}（${edgeLabelEn(edge)}）`,
        polygon: zones[edge],
        action,
        color: teamColor(action.actorId),
      });
    }
  }

  // 部署高亮：当前行动方选中的（或首个）未部署干员 + 引擎候选落点。
  let deployOp: Operative | null = null;
  if (state.phase === "deploy" && Object.keys(state.dropZones).length > 0 && state.activeTeam) {
    const activeTeam = state.activeTeam;
    const selected = findOp(state, selectedOperativeId);
    if (selected && selected.team === activeTeam && !selected.deployed) {
      deployOp = selected;
    } else {
      deployOp =
        state.operatives.find(
          (o) => o.team === activeTeam && !o.deployed && o.woundsCurrent > 0,
        ) ?? null;
    }
  }
  const deployPoints: DeployPointVM[] = [];
  if (deployOp) {
    for (const action of legalActions) {
      if (action.kind !== "deploy" || action.actorId !== deployOp.id) continue;
      const spec = actionSpecOf(action);
      if (spec?.kind !== "deploy") continue;
      deployPoints.push({ point: spec.to, baseRadius: deployOp.baseRadius, action });
    }
  }

  // 焦点干员（Devastating Onslaught 窗口优先取 BUTCHER；guard 窗口优先选有打断动作的 guard 干员；
  // 否则当前激活干员或选中的干员）
  let focusActorId: string | null = null;
  if (state.pendingDevastatingOnslaught !== undefined) {
    focusActorId = state.pendingDevastatingOnslaught.operativeId;
  } else if (state.guardWindow !== null) {
    const candidates = legalActions.filter((a) => a.kind === "on_guard_interrupt");
    if (selectedOperativeId && candidates.some((a) => a.actorId === selectedOperativeId)) {
      focusActorId = selectedOperativeId;
    } else if (candidates.length > 0) {
      focusActorId = candidates[0]!.actorId;
    } else {
      focusActorId = state.operatives.find((o) => o.team === state.guardWindow && o.onGuard)?.id ?? null;
    }
  } else {
    focusActorId = state.activeOperativeId ?? selectedOperativeId;
  }
  const focusOp = findOp(state, focusActorId);
  const onslaughtWindow = state.pendingDevastatingOnslaught;

  const moveRings: MoveRangeRingVM[] = [];
  const moveTargets: MoveTargetVM[] = [];
  const targets: TargetVM[] = [];
  if (focusOp) {
    const actorActions = legalActions.filter((a) => a.actorId === focusOp.id);
    const moveActions = actorActions.filter((a) => MOVE_KINDS.includes(a.kind));
    if (moveActions.length > 0) {
      const move = effectiveMoveFor(focusOp, params, state);
      const counterCap = state.counteracting ? params.counteract.moveCapIn : Number.POSITIVE_INFINITY;
      const radiusByKind: Record<MovePreviewKind, number> = {
        reposition: Math.min(move, counterCap),
        dash: Math.min(move, params.dashCapIn, counterCap),
        fall_back: Math.min(move, counterCap),
        charge: Math.min(move + params.chargeBonusIn, counterCap),
        onslaught_charge: DEVASTATING_ONSLAUGHT_RANGE_IN,
        finish_move: state.pendingMove
          ? Math.max(0, state.pendingMove.allowanceIn - state.pendingMove.movedIn)
          : 0,
      };
      const seenTargets = new Set<string>();
      for (const action of moveActions) {
        const kind = action.kind as MovePreviewKind;
        const spec = actionSpecOf(action);
        if (
          kind === "onslaught_charge" &&
          selectedTargetId !== null &&
          spec?.kind === "onslaught_charge" &&
          spec.targetId !== selectedTargetId
        ) {
          continue;
        }
        const point = specPoint(spec);
        if (!point) continue;
        const key = `${kind}:${point.x.toFixed(2)},${point.y.toFixed(2)}`;
        if (seenTargets.has(key)) continue;
        seenTargets.add(key);
        moveTargets.push({
          key,
          point,
          kind,
          baseRadius: focusOp.baseRadius,
          action,
          color: MOVE_KIND_COLORS[kind],
        });
      }
      for (const kind of MOVE_KINDS as MovePreviewKind[]) {
        if (!moveActions.some((a) => a.kind === kind)) continue;
        const radiusIn = radiusByKind[kind];
        if (!(radiusIn > 0)) continue;
        moveRings.push({
          kind,
          label: `${MOVE_KIND_LABELS[kind]} ${radiusIn.toFixed(2)}″`,
          radiusIn,
          color: MOVE_KIND_COLORS[kind],
        });
      }
    }

    const targetActions = actorActions.filter((a) => specTargetId(actionSpecOf(a)) !== null);
    const grouped = new Map<string, { kinds: Set<ActionKind>; weapons: string[]; count: number }>();
    for (const action of targetActions) {
      const spec = actionSpecOf(action);
      const targetId = specTargetId(spec);
      if (!targetId) continue;
      const entry = grouped.get(targetId) ?? { kinds: new Set<ActionKind>(), weapons: [], count: 0 };
      entry.kinds.add(action.kind);
      entry.count += 1;
      if (
        spec &&
        (spec.kind === "shoot" ||
          spec.kind === "fight" ||
          spec.kind === "hatchway_fight" ||
          spec.kind === "on_guard_interrupt")
      ) {
        const wid = "weaponId" in spec ? spec.weaponId : undefined;
        const wname = weaponName(state, focusOp.id, wid);
        if (!entry.weapons.includes(wname)) entry.weapons.push(wname);
      }
      grouped.set(targetId, entry);
    }
    if (onslaughtWindow !== undefined) {
      for (const op of state.operatives) {
        if (!isDevastatingOnslaughtTarget(focusOp, op)) continue;
        const entry = grouped.get(op.id) ?? { kinds: new Set<ActionKind>(), weapons: [], count: 0 };
        entry.kinds.add("onslaught_charge");
        if (!grouped.has(op.id)) grouped.set(op.id, entry);
      }
    }
    for (const [targetId, entry] of grouped) {
      const target = findOp(state, targetId);
      if (!target) continue;
      const cover = coverInfo(state, focusOp.id, targetId, params);
      targets.push({
        targetId,
        label: operativeLabel(targetId),
        position: { ...target.position },
        baseRadius: target.baseRadius,
        kinds: [...entry.kinds],
        weapons: entry.weapons,
        cover,
        color: cover ? COVER_COLORS[cover.grade] : "#38bdf8",
        actionCount: entry.count,
      });
    }
    targets.sort((a, b) => (a.targetId < b.targetId ? -1 : a.targetId > b.targetId ? 1 : 0));
  }

  return {
    dropZones,
    edgeOptions,
    deploy: {
      opId: deployOp?.id ?? null,
      opLabel: deployOp ? operativeLabel(deployOp.id) : null,
      baseRadius: deployOp?.baseRadius ?? 1,
      points: deployPoints,
    },
    moveRings,
    moveTargets,
    targets,
    focusActorId,
  };
}

// ---------------------------------------------------------------------------
// 总视图
// ---------------------------------------------------------------------------

export interface GameView {
  session: UiGameSession;
  selectedOperativeId: string | null;
  selectedTargetId: string | null;
  activeTool: BoardTool;
  moveMode: MovePreviewKind | null;
  legalActions: Action[];
  phase: PhaseIndicatorVM;
  score: ScoreBarVM;
  /** 任务规则与状态 VM；仅 mission 且带 missionRules 时非 null（开放对战/旧任务为 null）。 */
  mission: MissionViewVM | null;
  operatives: OperativeCardVM[];
  activationQueue: ActivationQueueVM;
  actionBar: ActionBarVM;
  highlights: BoardHighlightsVM;
  measure: MeasureResult | null;
  deployPreview: DeployPreview | null;
  movePreview: MovePreview | null;
  selectedOperative: OperativeCardVM | null;
  selectedTarget: TargetVM | null;
  canInteractWithBoard: boolean;
}

/** 命中测试：点落在哪枚已部署且存活干员的基座内（含额外容差英寸）。 */
export function findOperativeAtPoint(
  view: GameView,
  point: Point,
  extraIn = 0.25,
): OperativeCardVM | null {
  let best: OperativeCardVM | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const op of view.operatives) {
    if (!op.deployed || !op.alive) continue;
    const d = Math.hypot(op.position.x - point.x, op.position.y - point.y);
    if (d <= op.baseRadius + extraIn && d < bestDist) {
      best = op;
      bestDist = d;
    }
  }
  return best;
}

/** 命中测试：点落在哪个合法移动落点标记附近（用于直接点击落点）。 */
export function findMoveTargetAtPoint(
  view: GameView,
  point: Point,
  snapIn = 0.5,
): MoveTargetVM | null {
  let best: MoveTargetVM | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  let bestPreferred = false;
  for (const target of view.highlights.moveTargets) {
    const d = Math.hypot(target.point.x - point.x, target.point.y - point.y);
    if (d > snapIn) continue;
    const preferred = view.moveMode !== null && target.kind === view.moveMode;
    // 同一落点可能同时有多个移动方式：优先当前所选方式，其次取更近者。
    const better =
      best === null ||
      (preferred && !bestPreferred) ||
      (preferred === bestPreferred && d <= bestDist);
    if (better) {
      best = target;
      bestDist = d;
      bestPreferred = preferred;
    }
  }
  return best;
}

export interface GameViewInput {
  session: UiGameSession;
  selectedOperativeId: string | null;
  selectedTargetId: string | null;
  activeTool: BoardTool;
  moveMode: MovePreviewKind | null;
  measureResult: MeasureResult | null;
  deployPreview: DeployPreview | null;
  movePreview: MovePreview | null;
}

export function buildGameView(input: GameViewInput): GameView {
  const { session } = input;
  const state = session.state;
  const params = session.params;
  const legalActions = legalActionsFor(state, params);
  const operatives = buildOperativeCards(state, legalActions);
  const actionBar = buildActionBar(
    state,
    params,
    legalActions,
    input.selectedOperativeId,
    input.moveMode,
    input.selectedTargetId,
  );
  const highlights = buildBoardHighlights(
    state,
    params,
    legalActions,
    input.selectedOperativeId,
    input.moveMode,
    input.selectedTargetId,
  );
  const selectedOperative =
    operatives.find((o) => o.id === input.selectedOperativeId) ?? null;
  const selectedTarget =
    highlights.targets.find((t) => t.targetId === input.selectedTargetId) ?? null;

  const canInteractWithBoard =
    input.activeTool === "measure" ||
    state.phase === "deploy" ||
    (state.phase === "turning_point" && state.subPhase === "firefight");

  return {
    session,
    selectedOperativeId: input.selectedOperativeId,
    selectedTargetId: input.selectedTargetId,
    activeTool: input.activeTool,
    moveMode: input.moveMode,
    legalActions,
    phase: buildPhaseIndicator(state, params),
    score: buildScoreBar(state, params),
    mission: buildMissionView(state),
    operatives,
    activationQueue: buildActivationQueue(state),
    actionBar,
    highlights,
    measure: input.measureResult,
    deployPreview: input.deployPreview,
    movePreview: input.movePreview,
    selectedOperative,
    selectedTarget,
    canInteractWithBoard,
  };
}
