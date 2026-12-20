import {
  BOARD_EDGES,
  actionCostFor,
  actionSpecOf,
  coverInfo,
  defaultOperativeLabel,
  edgeDropZones,
  effectiveMoveFor,
  inCounteractWindow,
  legalActionsFor,
  operativeApl,
  type Action,
  type ActionKind,
  type ActionSpec,
  type BoardEdge,
  type CoverGrade,
  type CoverInfo,
  type DeployPreview,
  type GameState,
  type MeasureResult,
  type MovePreview,
  type MovePreviewKind,
  type Operative,
  type Point,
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
};

export const MOVE_KIND_COLORS: Record<MovePreviewKind, string> = {
  reposition: "#22d3ee",
  dash: "#a78bfa",
  fall_back: "#fb923c",
  charge: "#f472b6",
  finish_move: "#fde047",
};

export const COVER_COLORS: Record<CoverGrade, string> = {
  none: "#22c55e",
  light: "#f59e0b",
  heavy: "#ef4444",
};

const MOVE_KINDS: readonly ActionKind[] = ["reposition", "dash", "fall_back", "charge", "finish_move"];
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
export function describeAction(action: Action, state: GameState, params: RuleParams): string {
  const spec = actionSpecOf(action);
  const actor = actorDisplay(state, action.actorId);
  if (!spec) return `${actor} · ${action.kind}`;
  switch (spec.kind) {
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
    case "finish_move":
      return `完成剩余移动 ${actor} → ${pointText(spec.to)}${moveDistanceText(findOp(state, action.actorId), spec.to)}`;
    case "deploy":
      return `部署 ${actor} → ${pointText(spec.to)}（Conceal）`;
    case "shoot":
      return `射击：${actor} → ${targetDisplay(state, spec.targetId)}（${weaponName(state, action.actorId, spec.weaponId)}）`;
    case "fight":
      return `近战：${actor} → ${targetDisplay(state, spec.targetId)}（${weaponName(
        state,
        action.actorId,
        spec.weaponId,
      )} vs ${targetWeaponName(state, spec.targetId, spec.defenderWeaponId)}）`;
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
    case "strategic_gambit":
      return `${teamLabel(action.actorId)} 使用战略诡计 ${spec.ployId}`;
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
        subtitle = `战略诡计轮次：${teamLabel(state.activeTeam)} 行动。本地缺少战略诡计数据，只能 Pass（连续两次 Pass 进入火拼阶段）。`;
      }
    } else {
      title = `第 ${state.tp} / ${params.turningPoints} TP · 火拼阶段`;
      if (state.guardWindow !== null) {
        subtitle = `Guard 打断窗口：${teamLabel(state.guardWindow)} 可让 on guard 干员免费射击/近战，或跳过窗口继续敌方激活。`;
      } else if (state.pendingMove !== null) {
        const remaining = Math.max(0, state.pendingMove.allowanceIn - state.pendingMove.movedIn);
        subtitle = `${operativeLabel(state.pendingMove.actorId)} 剩余移动 ${remaining.toFixed(2)}″：在棋盘上选落点完成剩余移动。`;
      } else if (state.counteracting && state.activeOperativeId) {
        subtitle = `反制中：${operativeLabel(state.activeOperativeId)} 可做一个免费 1AP 动作（移动最多 ${params.counteract.moveCapIn}″），或取消反制。`;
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
    subtitle = `VP ${vpText}（胜负口径：${result?.basis ?? "vp_comparison"}；无任务开放对战不结算任务 VP）。`;
  }

  const notes: string[] = [];
  if (state.phase === "deploy" || state.phase === "turning_point") {
    notes.push(
      "第 3 版没有独立 scout 阶段：部署即带 Conceal order；v4 的「侦察先后手/移动范围」映射为部署选边、部署区高亮与 Strategy 的先手选择。",
    );
  }
  if (state.phase === "turning_point" && state.subPhase === "strategy" && state.strategyStep === "gambits") {
    notes.push("本地免费 PDF 未提供战略诡计（ploy）数据：只开放 Pass，不编造 ploy 效果；CP 计数条仍然常驻。");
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
): ActionBarVM {
  const focusActorId = state.guardWindow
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
    flowHint = "本地无战略诡计数据：只能 Pass。连续双方 Pass 后进入火拼阶段。";
  } else if (state.phase === "turning_point" && state.subPhase === "strategy" && state.strategyStep === "decide") {
    flowHint = `TP1 双方各 +${params.firstStrategyPhaseCp}CP；之后先手 +${params.laterStrategyPhaseCp.withInitiative}CP、后手 +${params.laterStrategyPhaseCp.withoutInitiative}CP。`;
  }
  addSection("flow", "流程动作", flowHint);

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
  const moveOptions = legalActions.filter(
    (a) => (focusActorId === null || a.actorId === focusActorId) && MOVE_KINDS.includes(a.kind),
  );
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
  if (spec.kind === "shoot" || spec.kind === "fight" || spec.kind === "hatchway_fight" || spec.kind === "on_guard_interrupt") {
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
    spec.kind === "deploy"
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

  // 焦点干员（guard 窗口优先选有打断动作的 guard 干员；否则当前激活干员或选中的干员）
  let focusActorId: string | null = null;
  if (state.guardWindow !== null) {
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
        finish_move: state.pendingMove
          ? Math.max(0, state.pendingMove.allowanceIn - state.pendingMove.movedIn)
          : 0,
      };
      const seenTargets = new Set<string>();
      for (const action of moveActions) {
        const kind = action.kind as MovePreviewKind;
        const spec = actionSpecOf(action);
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
