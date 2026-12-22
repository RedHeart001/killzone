import { describe, expect, it } from "vitest";
import {
  DEFAULT_GAME_SEED,
  defaultAlphaRoster,
  defaultBetaRoster,
  defaultOperativeLabel,
} from "../src/data/defaultRosters";
import { assertValidRoster } from "../src/data/roster";
import { reposition } from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { KT3_PARAMS } from "../src/engine/params";
import { createReplay, replayGame } from "../src/engine/replay";
import type { GameState, Point, Weapon } from "../src/engine/types";
import {
  actionCostFor,
  actionSpecOf,
  applyAction,
  coverInfo,
  createUiGame,
  edgeDropZones,
  edgeForPoint,
  inCounteractWindow,
  legalActionsFor,
  measureColor,
  measureLine,
  operativeApl,
  pointOnBoard,
  previewDeploy,
  previewMove,
  type Action,
  type DeployPreview,
  type MeasureResult,
} from "../src/ui/engineBridge";
import {
  actionSpec,
  boardClick,
  clearDeployPreview,
  clearMeasure,
  clearMovePreview,
  commitDeployPreview,
  commitMovePreview,
  createInitialUiState,
  dispatchAction,
  isCounteractWindowOpen,
  measureAt,
  previewDeployAt,
  previewMoveAt,
  resetGame,
  selectOperative,
  selectTarget,
  selectView,
  setActiveTool,
  setMoveMode,
  setSeedDraft,
  type UiState,
} from "../src/ui/gameController";
import {
  BOARD_MARGIN_PX,
  canvasToWorld,
  computeBoardLayout,
  renderBoard,
  worldToCanvas,
} from "../src/ui/renderBoard";
import {
  COVER_COLORS,
  MOVE_KIND_COLORS,
  MOVE_KIND_LABELS,
  actionTargetId,
  buildActionBar,
  buildActivationQueue,
  buildBoardHighlights,
  buildOperativeCards,
  buildPhaseIndicator,
  buildScoreBar,
  findMoveTargetAtPoint,
  findOperativeAtPoint,
  type GameView,
} from "../src/ui/viewModel";
import {
  TEST_BOLTGUN,
  TEST_CHAINSWORD,
  makeDeployedState,
  makeState,
  terrain,
} from "./fixtures";
import { BOTTOM_POINTS, TOP_POINTS } from "./openPlayScript";

// ---------------------------------------------------------------------------
// 测试辅助
// ---------------------------------------------------------------------------

function customUi(state: GameState, base?: UiState): UiState {
  const fallback = base ?? createInitialUiState(state.rng.seed || "custom-state");
  return {
    ...fallback,
    session: {
      state,
      replay: createReplay(state.rng.seed, state.edition),
      params: KT3_PARAMS,
      seed: state.rng.seed,
    },
    error: null,
    notice: null,
  };
}

const BASE_DEPLOYED = makeDeployedState();

function deployedWith(
  positions: Record<string, Point>,
  over: Partial<GameState> = {},
): GameState {
  return makeDeployedState({
    operatives: BASE_DEPLOYED.operatives.map((o) =>
      positions[o.id] ? { ...o, position: { ...positions[o.id]! } } : { ...o },
    ),
    ...over,
  });
}

function textsOf(view: GameView): string[] {
  return view.phase.steps.map((s) => s.label);
}

// ---------------------------------------------------------------------------
// 1. 桥接层与默认开局
// ---------------------------------------------------------------------------

describe("M6 桥接层与默认开局", () => {
  it("默认双方 Legionaries 军表合法、id 跨队唯一、默认开局可复现（N2）", () => {
    const alpha = defaultAlphaRoster();
    const beta = defaultBetaRoster();
    expect(() => assertValidRoster(alpha)).not.toThrow();
    expect(() => assertValidRoster(beta)).not.toThrow();
    const ids = [...alpha.operatives, ...beta.operatives].map((o) => o.id);
    expect(new Set(ids).size).toBe(12);
    expect(ids.filter((id) => id.startsWith("a-"))).toHaveLength(6);
    expect(ids.filter((id) => id.startsWith("b-"))).toHaveLength(6);
    expect(alpha.points).toBeNull();
    expect(beta.points).toBeNull();
    expect(ids.every((id) => defaultOperativeLabel(id) !== id)).toBe(true);
    expect(defaultOperativeLabel("unknown-op")).toBe("unknown-op");

    const a = createUiGame();
    expect(a.seed).toBe(DEFAULT_GAME_SEED);
    expect(a.state.rng.seed).toBe(DEFAULT_GAME_SEED);
    expect(a.state.phase).toBe("setup");
    expect(a.state.mode).toBe("open_play");
    expect(a.state.teams).toEqual(["alpha", "beta"]);
    expect(a.state.cp).toEqual({ alpha: 2, beta: 2 });
    expect(a.state.vp).toEqual({ alpha: 0, beta: 0 });
    expect(a.state.operatives.map((o) => o.id)).toEqual(ids);
    expect(a.replay).toEqual({ seed: DEFAULT_GAME_SEED, edition: KT3_PARAMS.edition, steps: [], llmWeights: {} });

    const b = createUiGame({ seed: DEFAULT_GAME_SEED });
    expect(stateHash(a.state)).toBe(stateHash(b.state));
    const trimmed = createUiGame({ seed: "  spaced-seed  " });
    expect(trimmed.seed).toBe("spaced-seed");
    expect(trimmed.state.rng.seed).toBe("spaced-seed");
    expect(() => createUiGame({ seed: "   " })).toThrow(/种子/);
  });

  it("applyAction 失败时原样返回状态与回放（不扣成本、不改哈希）；成功才追加回放步", () => {
    const ui = createInitialUiState("m6-bridge-apply");
    const beforeHash = stateHash(ui.session.state);
    const illegal = reposition("a-lead", { x: 15, y: 10 }, KT3_PARAMS);
    const result = applyAction(ui.session.state, ui.session.replay, illegal, ui.session.params);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("illegal");
    expect(result.detail).toBeTruthy();
    expect(result.state).toBe(ui.session.state);
    expect(result.replay).toBe(ui.session.replay);
    expect(stateHash(ui.session.state)).toBe(beforeHash);
    expect(ui.session.state.operatives.find((o) => o.id === "a-lead")!.aplSpent).toBe(0);
    expect(ui.session.state.rng.drawn).toBe(0);

    const legal = legalActionsFor(ui.session.state, ui.session.params)[0]!;
    expect(legal.kind).toBe("start_deployment");
    const ok = applyAction(ui.session.state, ui.session.replay, legal, ui.session.params);
    expect(ok.ok).toBe(true);
    expect(ok.state).not.toBe(ui.session.state);
    expect(ok.state.phase).toBe("deploy");
    expect(ok.replay).not.toBe(ui.session.replay);
    expect(ok.replay.steps).toHaveLength(1);
    expect(ok.replay.steps[0]!.actionKind).toBe("start_deployment");
    expect(ok.replay.steps[0]!.action).toEqual(legal.spec);
    // 原回放未被可变修改
    expect(ui.session.replay.steps).toHaveLength(0);
  });

  it("dispatchAction 是唯一写入口：非法动作不改状态、不扣成本，并记录 error 日志", () => {
    const ui = createInitialUiState("m6-dispatch-illegal");
    const rejected = dispatchAction(ui, reposition("a-lead", { x: 15, y: 10 }, KT3_PARAMS));
    expect(rejected.session.state).toBe(ui.session.state);
    expect(rejected.session.replay).toBe(ui.session.replay);
    expect(rejected.session.state.operatives.find((o) => o.id === "a-lead")!.aplSpent).toBe(0);
    expect(rejected.error).toBeTruthy();
    expect(rejected.notice).toBeNull();
    expect(rejected.log).toHaveLength(ui.log.length + 1);
    const last = rejected.log[rejected.log.length - 1]!;
    expect(last.kind).toBe("error");
    expect(last.text).toContain("动作被拒绝");
    // 正常 UI 状态日志只有一条 info
    expect(ui.log).toHaveLength(1);
    expect(ui.error).toBeNull();

    // 伪造动作（没有 spec、actorId 也不存在）也不能让控制器抛异常
    const bogus = {
      id: "ui:bogus",
      kind: "reposition",
      actorId: "ghost",
      cost: { ap: 1 },
      canExecute: () => false,
      apply: () => {
        throw new Error("不应被执行");
      },
    } as unknown as Action;
    const rejectedBogus = dispatchAction(ui, bogus);
    expect(rejectedBogus.session.state).toBe(ui.session.state);
    expect(rejectedBogus.error).toBeTruthy();
    expect(rejectedBogus.log.at(-1)?.kind).toBe("error");
  });

  it("重开：空种子拒绝并保留错误，新种子生成可复现的 setup 局面", () => {
    const ui = createInitialUiState("m6-seed-a");
    const editing = setSeedDraft(ui, "   ");
    expect(editing.seedDraft).toBe("   ");
    const bad = resetGame(editing);
    expect(bad.session).toBe(ui.session);
    expect(bad.error).toContain("随机种子不能为空");
    expect(bad.seedDraft).toBe("   ");

    const resetB = resetGame(editing, "m6-seed-b");
    expect(resetB.session.state.rng.seed).toBe("m6-seed-b");
    expect(resetB.session.state.phase).toBe("setup");
    expect(resetB.session.replay.steps).toHaveLength(0);
    expect(resetB.error).toBeNull();
    expect(resetB.seedDraft).toBe("m6-seed-b");
    expect(resetB.log[0]!.text).toContain("m6-seed-b");

    const resetB2 = resetGame(createInitialUiState("m6-seed-a"), "  m6-seed-b  ");
    expect(stateHash(resetB2.session.state)).toBe(stateHash(resetB.session.state));
    expect(resetB2.seedDraft).toBe("m6-seed-b");

    // 使用当前草稿
    const viaDraft = resetGame(setSeedDraft(ui, "m6-seed-draft"));
    expect(viaDraft.session.state.rng.seed).toBe("m6-seed-draft");
  });
});

// ---------------------------------------------------------------------------
// 2. 视图模型
// ---------------------------------------------------------------------------

describe("M6 视图模型：阶段指示器、比分条、激活序列、动作面板与目标高亮", () => {
  it("初始 setup 视图：阶段步骤、VP/CP 条、干员卡与唯一合法动作", () => {
    const ui = createInitialUiState("m6-view-setup");
    const view = selectView(ui);
    expect(textsOf(view)).toEqual([
      "准备",
      "部署 / 侦察映射",
      "第 1 TP",
      "第 2 TP",
      "第 3 TP",
      "第 4 TP",
      "终局",
    ]);
    expect(view.phase.steps.findIndex((s) => s.active)).toBe(0);
    expect(view.phase.steps[0]!.done).toBe(false);
    expect(view.phase.title).toContain("准备阶段");
    expect(view.phase.subtitle).toContain("开始部署");
    expect(view.phase.notes).toEqual([]);

    expect(view.score.tp).toBe(0);
    expect(view.score.turningPoints).toBe(KT3_PARAMS.turningPoints);
    expect(view.score.remainingTps).toBe(4);
    const alpha = view.score.teams.find((t) => t.team === "alpha")!;
    const beta = view.score.teams.find((t) => t.team === "beta")!;
    expect(alpha).toMatchObject({ label: "Alpha", vp: 0, cp: 2, readyCount: 0, undeployedCount: 6 });
    expect(beta).toMatchObject({ label: "Beta", vp: 0, cp: 2, readyCount: 0, undeployedCount: 6 });

    expect(view.operatives).toHaveLength(12);
    for (const card of view.operatives) {
      expect(card.deployed).toBe(false);
      expect(card.alive).toBe(true);
      expect(card.order).toBeNull();
      expect(card.aplBase).toBe(3);
      expect(card.aplEffective).toBe(3);
      expect(card.aplRemaining).toBe(3);
      expect(card.aplSpent).toBe(0);
      expect(card.woundsCurrent).toBe(card.woundsMax);
      expect(card.activationLabel).toBe("未部署");
      expect(card.label).toBe(defaultOperativeLabel(card.id));
      expect(card.hasOrderAction).toBe(false);
    }

    expect(view.activationQueue.active).toBe(false);
    expect(view.activationQueue.totalReady).toBe(0);
    expect(view.legalActions.map((a) => a.kind)).toEqual(["start_deployment"]);
    expect(view.actionBar.sections.map((s) => s.id)).toEqual(["flow"]);
    expect(view.actionBar.sections[0]!.options[0]).toMatchObject({
      kind: "start_deployment",
      costText: "免费",
    });
    expect(view.canInteractWithBoard).toBe(false);
    expect(view.highlights.dropZones).toEqual([]);
    expect(view.highlights.edgeOptions).toEqual([]);
  });

  it("干员卡：APL 余额、激活状态、Order、伤口、状态列表与 Injured 标记", () => {
    const state = deployedWith(
      { a1: { x: 4, y: 2 }, a2: { x: 12, y: 2 }, b1: { x: 20, y: 20 }, b2: { x: 26, y: 20 } },
      {
        operatives: BASE_DEPLOYED.operatives.map((o) => {
          if (o.id === "a1") {
            return {
              ...o,
              deployed: true,
              order: "engage",
              activationStarted: true,
              aplSpent: 1,
              woundsCurrent: 6,
              statuses: new Set(["stun"]),
              onGuard: true,
            };
          }
          if (o.id === "b1") {
            return { ...o, deployed: true, order: "conceal", activationState: "expended", woundsCurrent: 0 };
          }
          return { ...o, deployed: true };
        }),
      },
    );
    const legal = legalActionsFor(state, KT3_PARAMS);
    const cards = buildOperativeCards(state, legal);
    const a1 = cards.find((c) => c.id === "a1")!;
    expect(a1).toMatchObject({
      deployed: true,
      alive: true,
      injured: true, // 6 < 14/2
      woundsCurrent: 6,
      woundsMax: 14,
      order: "engage",
      orderLabel: "Engage（交战）",
      activationState: "ready",
      activationLabel: "Ready（未激活）",
      aplSpent: 1,
      aplRemaining: 2,
      aplEffective: 3,
      aplBase: 3,
      isActive: true,
      onGuard: true,
    });
    expect(a1.statuses).toEqual(["stun"]);
    expect(Array.isArray(a1.statuses)).toBe(true);
    expect(a1.hasOrderAction).toBe(false); // 激活已开始

    const b1 = cards.find((c) => c.id === "b1")!;
    expect(b1.alive).toBe(false);
    expect(b1.activationLabel).toBe("失能");
    expect(b1.orderLabel).toBe("Conceal（隐蔽）");

    const a2 = cards.find((c) => c.id === "a2")!;
    expect(a2.hasOrderAction).toBe(false); // 不是当前行动方
    expect(a2.aplRemaining).toBe(3);

    const stateForOrder = makeDeployedState({
      activeOperativeId: null,
      activeTeam: "alpha",
      operatives: BASE_DEPLOYED.operatives.map((o) => ({ ...o, deployed: true, activationStarted: false })),
    });
    const orderCards = buildOperativeCards(stateForOrder, legalActionsFor(stateForOrder, KT3_PARAMS));
    expect(orderCards.filter((c) => c.hasOrderAction).map((c) => c.id)).toEqual(["a1", "a2"]);
    expect(orderCards.find((c) => c.id === "b1")!.hasOrderAction).toBe(false);

    // 敌方 activate 动作不能出现在 alpha 的卡片上
    expect(orderCards.find((c) => c.id === "a2")!.isActive).toBe(false);
    expect(operativeApl(state.operatives.find((o) => o.id === "a1")!)).toEqual({ effective: 3, remaining: 2 });
  });

  it("部署阶段视图：选边提示、部署区多边形高亮、逐模型批次与侦察口径说明", () => {
    let ui = createInitialUiState("m6-view-deploy");
    ui = dispatchAction(ui, selectView(ui).legalActions[0]!);
    let view = selectView(ui);
    expect(view.phase.steps.findIndex((s) => s.active)).toBe(1);
    expect(view.phase.title).toContain("选择部署区");
    expect(view.phase.subtitle).toContain("侦察先后手");
    expect(view.phase.notes.join("")).toContain("第 3 版没有独立 scout 阶段");
    expect(view.canInteractWithBoard).toBe(true);
    expect(view.highlights.edgeOptions.map((o) => o.edge)).toEqual(["top", "bottom", "left", "right"]);
    expect(view.highlights.edgeOptions.every((o) => o.action?.kind === "choose_drop_zone")).toBe(true);
    expect(view.highlights.dropZones).toEqual([]);
    expect(view.actionBar.sections.find((s) => s.id === "flow")?.hint).toContain("点击棋盘上的边");

    ui = boardClick(ui, { x: 15, y: 1 });
    view = selectView(ui);
    expect(view.phase.title).toContain("逐模型落位");
    expect(view.phase.subtitle).toContain("第 1/3 批");
    expect(view.phase.notes.join("")).toContain("scout");
    expect(view.highlights.dropZones).toHaveLength(2);
    const active = view.highlights.dropZones.find((z) => z.active)!;
    const ini = ui.session.state.initiative!;
    expect(active.team).toBe(ini);
    expect(active.polygon).toEqual(edgeDropZones(KT3_PARAMS).top);
    expect(view.highlights.edgeOptions).toEqual([]);
    expect(view.highlights.deploy.opId).not.toBeNull();
    expect(view.highlights.deploy.opLabel).toBeTruthy();
    expect(view.highlights.deploy.points.length).toBeGreaterThan(0);
    expect(view.highlights.deploy.points.every((p) => p.action.kind === "deploy")).toBe(true);
    // 部署阶段没有流程动作，只能拖放/点击落子
    expect(view.actionBar.sections.find((s) => s.id === "flow")).toBeUndefined();
    // 未部署干员的 Apl 与状态
    expect(view.operatives.filter((o) => o.deployed)).toHaveLength(0);
  });

  it("火拼阶段视图：激活序列提示、目标掩体颜色、移动范围环与移动方式按钮", () => {
    const state = makeDeployedState();
    const ui = customUi(state);
    const view = selectView(ui);
    expect(view.activationQueue.active).toBe(true);
    expect(view.activationQueue.totalReady).toBe(4);
    expect(view.activationQueue.teams.find((t) => t.team === "alpha")).toMatchObject({
      ready: [{ id: "a1", label: "a1", isActive: true }, { id: "a2", label: "a2", isActive: false }],
      expended: [],
    });
    expect(view.activationQueue.teams.find((t) => t.team === "beta")!.ready.map((r) => r.id)).toEqual([
      "b1",
      "b2",
    ]);
    expect(view.score.teams.find((t) => t.team === "alpha")!.readyCount).toBe(2);
    expect(view.phase.subtitle).toContain("激活中");
    expect(view.phase.subtitle).toContain("Engage");
    expect(view.phase.subtitle).toContain("剩 3 APL");

    expect(view.highlights.focusActorId).toBe("a1");
    // 目标高亮：b1 被 Boltgun 合法射击，开阔地无掩体（绿色）
    const target = view.highlights.targets.find((t) => t.targetId === "b1")!;
    expect(target).toBeDefined();
    expect(target.kinds).toContain("shoot");
    expect(target.weapons).toContain("Boltgun");
    expect(target.cover).toMatchObject({ visible: true, inCover: false, grade: "none", label: "无掩体" });
    expect(target.color).toBe(COVER_COLORS.none);
    expect(target.actionCount).toBeGreaterThan(0);
    const attackSection = view.actionBar.sections.find((s) => s.id === "attack")!;
    expect(attackSection.options.length).toBeGreaterThan(0);
    expect(attackSection.options[0]!.label).toContain("射击");
    expect(actionTargetId(attackSection.options[0]!.action)).toBe("b1");
    expect(view.actionBar.sections.find((s) => s.id === "end")!.options[0]!.kind).toBe("end_activation");

    // 移动范围环：Reposition 6"、Dash 3"，颜色与图例一致
    const repositionRing = view.highlights.moveRings.find((r) => r.kind === "reposition")!;
    const dashRing = view.highlights.moveRings.find((r) => r.kind === "dash")!;
    expect(repositionRing).toMatchObject({ radiusIn: 6, color: MOVE_KIND_COLORS.reposition });
    expect(dashRing).toMatchObject({ radiusIn: 3, color: MOVE_KIND_COLORS.dash });
    expect(view.highlights.moveTargets.length).toBeGreaterThan(0);
    expect(view.highlights.moveTargets.every((t) => t.action.kind === t.kind)).toBe(true);
    const uniqueReposition = view.highlights.moveTargets.find(
      (t) =>
        t.kind === "reposition" &&
        !view.highlights.moveTargets.some(
          (o) =>
            o !== t &&
            Math.hypot(o.point.x - t.point.x, o.point.y - t.point.y) < 1e-6,
        ),
    );
    expect(uniqueReposition).toBeDefined();
    expect(findMoveTargetAtPoint(view, uniqueReposition!.point)?.key).toBe(uniqueReposition!.key);
    expect(findMoveTargetAtPoint(view, { x: 0, y: 22 }, 0.2)).toBeNull();

    // 移动方式按钮（由合法动作派生）
    const moveModes = view.actionBar.moveModes;
    const repositionMode = moveModes.find((m) => m.kind === "reposition")!;
    const dashMode = moveModes.find((m) => m.kind === "dash")!;
    expect(repositionMode).toMatchObject({ ap: 1, maxIn: 6, selected: false, label: MOVE_KIND_LABELS.reposition });
    expect(dashMode).toMatchObject({ ap: 1, maxIn: 3, selected: false, label: MOVE_KIND_LABELS.dash });
    expect(repositionMode.count).toBeGreaterThan(0);

    // 选中目标/干员后的视图字段
    const picking = selectTarget(ui, "b1");
    const pickingView = selectView(picking);
    expect(pickingView.selectedTargetId).toBe("b1");
    expect(pickingView.selectedTarget?.targetId).toBe("b1");
    expect(selectView(selectTarget(picking, "b1")).selectedTargetId).toBeNull();
    const selected = selectOperative(ui, "a2");
    expect(selectView(selected).selectedOperative?.id).toBe("a2");
    expect(selectView(selected).selectedOperativeId).toBe("a2");
    // 当前激活中的 a1 仍是焦点
    expect(selectView(selected).highlights.focusActorId).toBe("a1");
  });

  it("阶段指示器覆盖 TP2 与终局，gambit 阶段注明可使用战略诡计或 Pass", () => {
    const tp2 = makeDeployedState({
      tp: 2,
      subPhase: "strategy",
      strategyStep: "gambits",
      activeOperativeId: null,
      activeTeam: "alpha",
      initiative: "beta",
      initiativeDecider: null,
    });
    const p2 = buildPhaseIndicator(tp2, KT3_PARAMS);
    expect(p2.steps.findIndex((s) => s.active)).toBe(3); // tp2 是第 4 个步骤（下标 3）
    expect(p2.steps[3]).toMatchObject({ key: "tp2", active: true, done: false });
    expect(p2.steps[2]).toMatchObject({ key: "tp1", done: true, active: false });
    expect(p2.title).toContain("第 2 / 4 TP");
    expect(p2.subtitle).toContain("战略诡计");
    expect(p2.notes.join("")).toContain("Strategy / Firefight ploy");
    expect(p2.notes.join("")).toContain("scout");

    const tp2Queue = buildActivationQueue(tp2);
    expect(tp2Queue.active).toBe(true);
    expect(tp2Queue.totalReady).toBe(4);

    const endState = makeDeployedState({
      phase: "game_end",
      tp: 4,
      subPhase: null,
      strategyStep: null,
      activeOperativeId: null,
      activeTeam: null,
      result: { outcome: "draw", winner: null, vp: { alpha: 0, beta: 0 }, tp: 4, basis: "vp_comparison" },
    });
    const pe = buildPhaseIndicator(endState, KT3_PARAMS);
    expect(pe.steps.findIndex((s) => s.active)).toBe(6);
    expect(pe.steps.filter((s) => s.done)).toHaveLength(6);
    expect(pe.title).toContain("终局");
    expect(pe.title).toContain("平局");
    expect(pe.subtitle).toContain("vp_comparison");
    expect(pe.notes.join("")).toContain("同种子");
    expect(buildActivationQueue(endState).active).toBe(false);

    const score = buildScoreBar(tp2, KT3_PARAMS);
    expect(score.remainingTps).toBe(3);
    expect(score.teams.find((t) => t.team === "beta")!.hasInitiative).toBe(true);
    expect(score.teams.find((t) => t.team === "alpha")!.isActive).toBe(true);
  });

  it("反制窗口与 Guard 打断窗口：动作分组、焦点与提示", () => {
    const counterState = makeDeployedState({
      activeOperativeId: null,
      activeTeam: "alpha",
      counteracting: false,
      operatives: BASE_DEPLOYED.operatives.map((o) => {
        if (o.team === "alpha") {
          return { ...o, deployed: true, order: "engage", activationState: "expended", activationStarted: false };
        }
        return { ...o, deployed: true, order: "conceal", activationState: "ready", activationStarted: false };
      }),
    });
    expect(inCounteractWindow(counterState)).toBe(true);
    const cui = customUi(counterState);
    expect(isCounteractWindowOpen(cui)).toBe(true);
    const cview = selectView(cui);
    expect(cview.phase.subtitle).toContain("反制窗口");
    const counteractSection = cview.actionBar.sections.find((s) => s.id === "counteract")!;
    expect(counteractSection.options.map((o) => o.kind).sort()).toEqual(
      ["counteract", "counteract", "skip_counteract"].sort(),
    );
    expect(cview.legalActions.some((a) => a.kind === "counteract" && a.actorId === "a1")).toBe(true);
    expect(cview.selectedTarget).toBeNull();

    // 跳过反制窗口后交给对方激活
    const skip = cview.legalActions.find((a) => a.kind === "skip_counteract")!;
    const afterSkip = dispatchAction(cui, skip);
    expect(afterSkip.error).toBeNull();
    expect(afterSkip.session.state.activeTeam).toBe("beta");
    expect(selectView(afterSkip).phase.subtitle ?? afterSkip.notice).toBeTruthy();
    expect(isCounteractWindowOpen(afterSkip)).toBe(false);
    expect(afterSkip.log.at(-1)?.text ?? afterSkip.log.some((e) => e.text.includes("反制"))).toBeTruthy();

    const guardState = makeDeployedState({
      guardWindow: "beta",
      guardInterruptUsed: false,
      operatives: BASE_DEPLOYED.operatives.map((o) =>
        o.id === "b1" ? { ...o, onGuard: true, order: "engage" } : o,
      ),
    });
    const gui = customUi(guardState);
    const gview = selectView(gui);
    expect(gview.phase.subtitle).toContain("Guard 打断窗口");
    const guardSection = gview.actionBar.sections.find((s) => s.id === "guard_window")!;
    expect(guardSection.options.some((o) => o.kind === "skip_guard")).toBe(true);
    expect(guardSection.options.some((o) => o.kind === "on_guard_interrupt")).toBe(true);
    expect(gview.actionBar.sections.some((s) => s.id === "flow")).toBe(false);
    expect(gview.highlights.focusActorId).toBe("b1");
    expect(gview.legalActions.some((a) => a.kind === "skip_guard" && a.actorId === "beta")).toBe(true);
    const skipGuard = gview.legalActions.find((a) => a.kind === "skip_guard")!;
    const afterGuard = dispatchAction(gui, skipGuard);
    expect(afterGuard.error).toBeNull();
    expect(afterGuard.session.state.guardWindow).toBeNull();
  });

  it("buildBoardHighlights 汇总部署区/选边/目标/部署点；命中测试与动作目标 id", () => {
    const state = makeDeployedState();
    const legal = legalActionsFor(state, KT3_PARAMS);
    const highlights = buildBoardHighlights(state, KT3_PARAMS, legal, null, null, null);
    expect(highlights.dropZones).toHaveLength(2);
    expect(highlights.dropZones.find((z) => z.team === "alpha")!.active).toBe(true);
    expect(highlights.edgeOptions).toEqual([]);
    expect(highlights.deploy.opId).toBeNull();
    expect(highlights.deploy.points).toEqual([]);
    expect(highlights.focusActorId).toBe("a1");
    expect(highlights.targets.map((t) => t.targetId)).toEqual(["b1", "b2"]);
    const shoot = legal.find((a) => a.kind === "shoot")!;
    expect(actionTargetId(shoot)).toBe("b1");
    expect(actionTargetId(legal.find((a) => a.kind === "reposition")!)).toBeNull();

    const view = selectView(customUi(state));
    expect(findOperativeAtPoint(view, { x: 20, y: 20 })?.id).toBe("b1");
    expect(findOperativeAtPoint(view, { x: 21.2, y: 20 })?.id).toBe("b1");
    expect(findOperativeAtPoint(view, { x: 21.4, y: 20 })).toBeNull();
    expect(findOperativeAtPoint(view, { x: 4, y: 2 })?.id).toBe("a1");

    // 选边阶段：edgeOptions 由合法 choose_drop_zone 构造
    let ui = createInitialUiState("m6-highlights-edge");
    ui = dispatchAction(ui, selectView(ui).legalActions[0]!);
    const edgeView = selectView(ui);
    expect(edgeView.highlights.edgeOptions).toHaveLength(4);
    expect(edgeView.highlights.edgeOptions.map((o) => o.edge)).toEqual(["top", "bottom", "left", "right"]);
    expect(edgeView.highlights.deploy.opId).toBeNull();
  });

  it("buildActionBar 按选中干员过滤 Order 选项；攻击动作面板按选中目标可用 actionTargetId 过滤", () => {
    const orderState = makeDeployedState({
      activeOperativeId: null,
      activeTeam: "alpha",
      operatives: BASE_DEPLOYED.operatives.map((o) => ({ ...o, deployed: true, activationStarted: false })),
    });
    const legal = legalActionsFor(orderState, KT3_PARAMS);
    const all = buildActionBar(orderState, KT3_PARAMS, legal, null, null);
    const orderSection = all.sections.find((s) => s.id === "order")!;
    expect(new Set(orderSection.options.map((o) => o.actorId))).toEqual(new Set(["a1", "a2"]));
    expect(orderSection.options.every((o) => o.kind === "activate")).toBe(true);
    const filtered = buildActionBar(orderState, KT3_PARAMS, legal, "a2", null);
    expect(filtered.sections.find((s) => s.id === "order")!.options.every((o) => o.actorId === "a2")).toBe(true);
    // 选中非 ready 干员时回退为全部 ready 干员，避免无按钮可用
    const fallback = buildActionBar(orderState, KT3_PARAMS, legal, "b1", null);
    expect(fallback.sections.find((s) => s.id === "order")!.options.length).toBe(orderSection.options.length);

    // 只用合法动作里的 targetId 过滤攻击面板（与 ActionPanel 相同的纯数据规则）
    const attackView = selectView(customUi(makeDeployedState()));
    const attackSection = attackView.actionBar.sections.find((s) => s.id === "attack")!;
    expect(attackSection.options.filter((o) => actionTargetId(o.action) === "b1")).toHaveLength(1);
    expect(attackSection.options.filter((o) => actionTargetId(o.action) === "b2")).toHaveLength(1);
    expect(attackSection.options).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// 3. 部署与移动预览（只读、实时合法性）
// ---------------------------------------------------------------------------

describe("M6 部署落点预览：实时合法性、原因与只读性", () => {
  it("选边前不可部署；选边后任意点构造正式 deploy Action 并给出合法/非法原因", () => {
    let ui = createInitialUiState("m6-preview-deploy");
    ui = dispatchAction(ui, selectView(ui).legalActions[0]!);
    const state = ui.session.state;
    const ini = state.initiative!;
    expect(state.phase).toBe("deploy");
    expect(state.activeTeam).toBe(ini);
    const op = state.operatives.find((o) => o.team === ini && !o.deployed)!;

    // 还没选部署区：闸门放行，但 canExecute 不通过且提示先选边
    expect(previewDeploy(state, op.id, { x: 15, y: 2 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      action: null,
      reason: "尚未选择部署区",
    });
    // 不存在的干员与非法坐标
    expect(previewDeploy(state, "ghost", { x: 15, y: 2 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "找不到干员 ghost",
    });
    const nan = previewDeploy(state, op.id, { x: Number.NaN, y: 2 }, KT3_PARAMS);
    expect(nan).toMatchObject({ legal: false, reason: "落点坐标非法" });

    // 用控制器选上边
    const chosen = boardClick(ui, { x: 15, y: 1 });
    expect(chosen.error).toBeNull();
    expect(edgeForPoint({ x: 15, y: 1 }, KT3_PARAMS)).toBe("top");
    expect(edgeForPoint({ x: 1, y: 11 }, KT3_PARAMS)).toBe("left");
    expect(edgeForPoint({ x: 29, y: 11 }, KT3_PARAMS)).toBe("right");
    expect(edgeForPoint({ x: 15, y: 21 }, KT3_PARAMS)).toBe("bottom");
    expect(edgeForPoint({ x: 15, y: 11 }, KT3_PARAMS)).toBeNull();
    expect(edgeForPoint({ x: -1, y: 1 }, KT3_PARAMS)).toBeNull();
    expect(pointOnBoard({ x: 0, y: 0 }, KT3_PARAMS)).toBe(true);
    expect(pointOnBoard({ x: 30, y: 22 }, KT3_PARAMS)).toBe(true);
    expect(pointOnBoard({ x: 30.01, y: 22 }, KT3_PARAMS)).toBe(false);

    const s = chosen.session.state;
    expect(Object.keys(s.dropZones).sort()).toEqual(["alpha", "beta"]);
    expect(s.dropZones[ini]).toEqual(edgeDropZones(KT3_PARAMS).top);
    const other = ini === "alpha" ? "beta" : "alpha";
    expect(s.dropZones[other]).toEqual(edgeDropZones(KT3_PARAMS).bottom);

    const activeOp = s.operatives.find((o) => o.team === ini && !o.deployed)!;
    // 合法点（四舍五入到两位）
    const good = previewDeploy(s, activeOp.id, { x: 3.236, y: 2.004 }, KT3_PARAMS);
    expect(good.legal).toBe(true);
    expect(good.reason).toBeNull();
    expect(good.point).toEqual({ x: 3.24, y: 2 });
    expect(good.action?.kind).toBe("deploy");
    expect(actionSpecOf(good.action!)).toMatchObject({
      kind: "deploy",
      actorId: activeOp.id,
      to: { x: 3.24, y: 2 },
    });
    expect(actionCostFor(good.action!, s, KT3_PARAMS)).toEqual({ ap: 0 });

    // 各类非法原因
    expect(previewDeploy(s, activeOp.id, { x: 35, y: 2 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      action: null,
      reason: "落点超出棋盘范围",
    });
    expect(previewDeploy(s, activeOp.id, { x: 29.5, y: 2 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "基座超出棋盘边界",
    });
    expect(previewDeploy(s, activeOp.id, { x: 15, y: 6 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "基座必须完全位于己方部署区内",
    });
    // 部署区边缘：基座圆心 y=2 时基座底边 y=3 贴边合法
    expect(previewDeploy(s, activeOp.id, { x: 15, y: 2 }, KT3_PARAMS).legal).toBe(true);
    // 选错阵营（非当前行动方）→ 闸门拒绝
    const wrongTeamOp = s.operatives.find((o) => o.team !== ini)!;
    const wrong = previewDeploy(s, wrongTeamOp.id, { x: 15, y: 2 }, KT3_PARAMS);
    expect(wrong.legal).toBe(false);
    expect(wrong.reason).toContain("现在轮到");

    // 预览只读：原 state/replay 未变
    expect(s.phase).toBe("deploy");
    expect(s.operatives.filter((o) => o.deployed)).toHaveLength(0);
    expect(chosen.session.replay.steps).toHaveLength(2); // start_deployment + choose_drop_zone

    // 部署一枚后同点重叠被拒
    const placed = commitDeployPreview(previewDeployAt(chosen, { x: 5, y: 2 }, activeOp.id));
    expect(placed.error).toBeNull();
    expect(placed.session.state.operatives.find((o) => o.id === activeOp.id)).toMatchObject({
      deployed: true,
      position: { x: 5, y: 2 },
    });
    const op2 = placed.session.state.operatives.find((o) => o.team === ini && !o.deployed)!;
    expect(placed.session.state.activeTeam).toBe(ini);
    expect(previewDeploy(placed.session.state, op2.id, { x: 5, y: 2 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "与其他干员基座重叠",
    });
  });

  it("控制器部署预览/提交：非法提交不写状态并报原因；清空/无预览行为", () => {
    let ui = createInitialUiState("m6-preview-deploy-controller");
    ui = dispatchAction(ui, selectView(ui).legalActions[0]!);
    ui = boardClick(ui, { x: 15, y: 1 });
    const opId = selectView(ui).highlights.deploy.opId!;
    expect(clearDeployPreview({ ...ui, deployPreview: null })).toEqual({ ...ui, deployPreview: null });
    expect(commitDeployPreview(ui)).toMatchObject({ error: "当前没有部署落点预览" });
    expect(clearDeployPreview(ui).deployPreview).toBeNull();

    const bad = previewDeployAt(ui, { x: 15, y: 10 }, opId);
    expect(bad.deployPreview).toMatchObject({ legal: false, point: { x: 15, y: 10 } });
    expect(bad.selectedOperativeId).toBe(opId);
    const rejected = commitDeployPreview(bad);
    expect(rejected.session.state).toBe(ui.session.state);
    expect(rejected.session.replay).toBe(ui.session.replay);
    expect(rejected.error).toBe(bad.deployPreview?.reason);
    expect(rejected.notice).toBeNull();
    expect(rejected.log.at(-1)?.kind).toBe("error");

    const good = previewDeployAt(ui, { x: 7.5, y: 2 }, opId);
    expect(good.deployPreview?.legal).toBe(true);
    const committed = commitDeployPreview(good);
    expect(committed.error).toBeNull();
    expect(committed.deployPreview).toBeNull();
    expect(committed.selectedOperativeId).toBeNull();
    expect(committed.session.replay.steps).toHaveLength(3); // start_deployment + choose_drop_zone + deploy
    expect(committed.session.state.operatives.find((o) => o.id === opId)).toMatchObject({
      deployed: true,
      order: "conceal",
      position: { x: 7.5, y: 2 },
    });
    expect(committed.log.some((e) => e.kind === "action" && e.text.includes("部署"))).toBe(true);

    // boardClick：中心空白 → 不可部署并报原因；合法点 → 直接部署
    const replayBefore = committed.session.replay.steps.length;
    const badClick = boardClick(committed, { x: 15, y: 10 });
    expect(badClick.session.state).toBe(committed.session.state);
    expect(badClick.error).toBe(badClick.deployPreview?.reason);
    expect(badClick.session.replay.steps).toHaveLength(replayBefore);
    const goodClick = boardClick(committed, { x: 12, y: 2 });
    expect(goodClick.error).toBeNull();
    expect(goodClick.session.replay.steps).toHaveLength(replayBefore + 1);
    expect(goodClick.session.state.operatives.filter((o) => o.team === ui.session.state.initiative && o.deployed)).toHaveLength(2);
  });
});

describe("M6 移动落点预览：与引擎同一套 ActivationGate / canExecute", () => {
  it("Reposition / Dash：合法落点、超距、出界、重叠与非法输入", () => {
    const state = makeDeployedState(); // a1 (4,2) 激活中 Engage，a2 (12,2)
    const legal = previewMove(state, "a1", "reposition", { x: 8, y: 2 }, KT3_PARAMS);
    expect(legal).toMatchObject({ kind: "reposition", legal: true, reason: null, point: { x: 8, y: 2 } });
    expect(legal.action?.kind).toBe("reposition");
    expect(actionSpecOf(legal.action!)).toMatchObject({
      kind: "reposition",
      actorId: "a1",
      to: { x: 8, y: 2 },
      id: "ui:reposition:a1:8.00,2.00",
    });
    expect(previewMove(state, "a1", "reposition", { x: 4, y: 10 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      action: null,
      reason: "超过移动距离上限 6.00″",
    });
    expect(previewMove(state, "a1", "reposition", { x: -1, y: 2 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "基座超出棋盘边界",
    });
    expect(previewMove(state, "a1", "reposition", { x: 12, y: 2 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "与其他干员基座重叠",
    });
    const dash = previewMove(state, "a1", "dash", { x: 6.5, y: 2 }, KT3_PARAMS);
    expect(dash).toMatchObject({ kind: "dash", legal: true });
    expect(dash.action?.kind).toBe("dash");
    expect(previewMove(state, "a1", "dash", { x: 8, y: 2 }, KT3_PARAMS)).toMatchObject({
      kind: "dash",
      legal: false,
      reason: "超过冲刺距离上限 3.00″",
    });
    expect(previewMove(state, "missing", "reposition", { x: 4, y: 2 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "找不到干员 missing",
    });
    expect(previewMove(state, "a1", "reposition", { x: Number.NaN, y: 2 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "落点坐标非法",
    });
  });

  it("Fall Back / Charge：敌方 control range 起止条件与 Conceal 限制", () => {
    const near = deployedWith({
      a1: { x: 10, y: 10 },
      a2: { x: 25, y: 2 },
      b1: { x: 11, y: 10 },
      b2: { x: 26, y: 20 },
    });
    // 在敌方 control range 内可以 Fall Back 到范围外（2AP，但预览不扣费）
    const fallBack = previewMove(near, "a1", "fall_back", { x: 6, y: 10 }, KT3_PARAMS);
    expect(fallBack.legal).toBe(true);
    expect(fallBack.action?.kind).toBe("fall_back");
    expect(actionCostFor(fallBack.action!, near, KT3_PARAMS)).toEqual({ ap: 2 });
    // 不在敌方 control range 内不能 Fall Back
    expect(previewMove(makeDeployedState(), "a1", "fall_back", { x: 4, y: 6 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "Fall Back 必须从敌方 control range 内开始",
    });
    // 在敌方 control range 内不能 Reposition / Dash
    expect(previewMove(near, "a1", "reposition", { x: 6, y: 10 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "移动不能从敌方 control range 内开始",
    });
    // 可以在 control range 内结束 Fall Back？不能——必须停在范围外
    expect(previewMove(near, "a1", "fall_back", { x: 10.5, y: 10 }, KT3_PARAMS).legal).toBe(false);

    const chargeSetup = deployedWith({
      a1: { x: 10, y: 10 },
      a2: { x: 25, y: 2 },
      b1: { x: 16, y: 10 },
      b2: { x: 26, y: 20 },
    });
    // Charge 需停在敌方 control range 内（且不重叠）
    const charge = previewMove(chargeSetup, "a1", "charge", { x: 13.5, y: 10 }, KT3_PARAMS);
    expect(charge.legal).toBe(true);
    expect(charge.action?.kind).toBe("charge");
    expect(actionCostFor(charge.action!, chargeSetup, KT3_PARAMS)).toEqual({ ap: 1 });
    expect(previewMove(chargeSetup, "a1", "charge", { x: 12.5, y: 10 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "Charge 必须停在某名敌方的 control range 内",
    });
    expect(previewMove(chargeSetup, "a1", "charge", { x: 20, y: 10 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "超过冲锋距离上限 8.00″",
    });
    // Conceal 不能 Charge
    const concealState = makeDeployedState({
      operatives: chargeSetup.operatives.map((o) =>
        o.id === "a1" ? { ...o, order: "conceal" } : o,
      ),
    });
    expect(previewMove(concealState, "a1", "charge", { x: 13.5, y: 10 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "Conceal order 不能 Charge",
    });
  });

  it("finish_move（pendingMove 剩余距离）与反制 2\" 移动上限", () => {
    const pending = makeDeployedState({
      pendingMove: { actorId: "a1", kind: "dash", allowanceIn: 3, movedIn: 1 },
      activeOperativeId: "a1",
    });
    const ok = previewMove(pending, "a1", "finish_move", { x: 5.5, y: 2 }, KT3_PARAMS);
    expect(ok.legal).toBe(true);
    expect(ok.action?.kind).toBe("finish_move");
    expect(actionSpecOf(ok.action!)).toMatchObject({ kind: "finish_move", to: { x: 5.5, y: 2 } });
    expect(previewMove(pending, "a1", "finish_move", { x: 8, y: 2 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "剩余移动距离不足（剩 2.00″）",
    });
    // 只有 pendingMove 的干员才能 finish_move
    expect(previewMove(makeDeployedState(), "a1", "finish_move", { x: 4, y: 2 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "a1 没有待完成的剩余移动",
    });
    // 原地完成剩余移动合法（面板中的「原地完成剩余移动」按钮）
    expect(previewMove(pending, "a1", "finish_move", { x: 4, y: 2 }, KT3_PARAMS).legal).toBe(true);

    const counteracting = makeDeployedState({
      counteracting: true,
      activeOperativeId: "a1",
      operatives: BASE_DEPLOYED.operatives.map((o) =>
        o.id === "a1"
          ? { ...o, activationState: "expended", order: "engage", activationStarted: false }
          : o,
      ),
    });
    const twoInch = previewMove(counteracting, "a1", "reposition", { x: 6, y: 2 }, KT3_PARAMS);
    expect(twoInch.legal).toBe(true);
    expect(previewMove(counteracting, "a1", "reposition", { x: 7, y: 2 }, KT3_PARAMS)).toMatchObject({
      legal: false,
      reason: "超过移动距离上限 2.00″",
    });
    // 反制只能做 1AP 动作：Fall Back 是 2AP → 闸门直接拒绝
    const fbGate = previewMove(counteracting, "a1", "fall_back", { x: 5, y: 2 }, KT3_PARAMS);
    expect(fbGate.legal).toBe(false);
    expect(fbGate.reason).toContain("反制只能做 1AP 动作");
  });

  it("控制器移动模式：setMoveMode / previewMoveAt / commitMovePreview 与非法提交回滚", () => {
    const ui = customUi(makeDeployedState());
    expect(previewMoveAt(ui, { x: 8, y: 2 })).toBe(ui); // 未进入移动模式时保持不变

    const inMode = setMoveMode(ui, "reposition");
    expect(inMode.moveMode).toBe("reposition");
    expect(inMode.activeTool).toBe("select");
    const view = selectView(inMode);
    expect(view.moveMode).toBe("reposition");
    expect(view.actionBar.moveModes.find((m) => m.kind === "reposition")!.selected).toBe(true);
    expect(view.moveMode).toBe("reposition");

    const bad = previewMoveAt(inMode, { x: 11, y: 2 });
    expect(bad.movePreview?.legal).toBe(false);
    const rejected = commitMovePreview(bad);
    expect(rejected.session.state).toBe(inMode.session.state);
    expect(rejected.session.replay).toBe(inMode.session.replay);
    expect(rejected.error).toBe(bad.movePreview?.reason);
    expect(rejected.session.state.operatives.find((o) => o.id === "a1")!.position).toEqual({ x: 4, y: 2 });
    expect(rejected.session.state.operatives.find((o) => o.id === "a1")!.aplSpent).toBe(0);

    const good = previewMoveAt(inMode, { x: 8, y: 2 });
    expect(good.movePreview?.legal).toBe(true);
    expect(good.movePreview?.action?.kind).toBe("reposition");
    const moved = commitMovePreview(good);
    expect(moved.error).toBeNull();
    expect(moved.session.state.operatives.find((o) => o.id === "a1")).toMatchObject({
      position: { x: 8, y: 2 },
      aplSpent: 1,
    });
    expect(moved.session.replay.steps.map((s) => s.actionKind)).toEqual(["reposition"]);
    expect(moved.moveMode).toBeNull();
    expect(moved.movePreview).toBeNull();
    expect(moved.notice).toBeNull();
    expect(moved.log.some((e) => e.kind === "action" && e.text.includes("移动 a1"))).toBe(true);
    // 提交后视图里 APL 余额下降
    const afterView = selectView(moved);
    expect(afterView.operatives.find((o) => o.id === "a1")).toMatchObject({
      aplSpent: 1,
      aplRemaining: 2,
      position: { x: 8, y: 2 },
    });
    // 同一激活不能再移动第二次（动作限次已写入 actionsUsed）
    const again = setMoveMode(moved, "reposition");
    const second = previewMoveAt(again, { x: 10, y: 2 });
    expect(second.movePreview?.legal).toBe(false);
    expect(second.movePreview?.reason).toContain("本次激活已做过 reposition");

    expect(commitMovePreview(ui)).toMatchObject({ error: "当前没有移动落点预览" });
    expect(clearMovePreview({ ...ui, movePreview: null }).movePreview).toBeNull();
    const withPreview = previewMoveAt(inMode, { x: 6, y: 2 });
    expect(clearMovePreview(withPreview).movePreview).toBeNull();
    expect(setMoveMode(inMode, "reposition").moveMode).toBeNull(); // 再点一次取消
  });
});

// ---------------------------------------------------------------------------
// 4. 测距线 / 视线 / 掩体
// ---------------------------------------------------------------------------

describe("M6 测距工具：拖线距离与射程/视线颜色判定", () => {
  it("自由测距（灰蓝）、射程与视线满足（绿）、仅满足其一（黄）、都不满足（红）", () => {
    const base = makeDeployedState();
    const free = measureLine(base, { x: 0, y: 0 }, { x: 3, y: 4 });
    expect(free).toMatchObject({
      verdict: "neutral",
      fromOperativeId: null,
      toOperativeId: null,
      attackerId: null,
      targetId: null,
      rangeOk: null,
      losOk: null,
      cover: null,
      gapIn: null,
      label: "5.00″",
    });
    expect(free.distanceIn).toBeCloseTo(5, 9);
    expect(free.color).toBe(measureColor("neutral"));
    expect(free.color).toBe("#9fb3c8");
    expect(free.statusText).toContain("仅测距");
    expect(free.weapons).toEqual([]);

    // 起点靠近 a1（4,2）、终点靠近 b1（20,20）→ 吸附到基座圆心
    const ok = measureLine(base, { x: 4.2, y: 2.1 }, { x: 19.8, y: 20.2 });
    expect(ok.fromOperativeId).toBe("a1");
    expect(ok.toOperativeId).toBe("b1");
    expect(ok.from).toEqual({ x: 4, y: 2 });
    expect(ok.to).toEqual({ x: 20, y: 20 });
    expect(ok.rangeOk).toBe(true);
    expect(ok.losOk).toBe(true);
    expect(ok.verdict).toBe("ok");
    expect(ok.color).toBe(measureColor("ok"));
    expect(ok.color).toBe("#2ecc71");
    const dist = Math.hypot(16, 18);
    expect(ok.distanceIn).toBeCloseTo(dist, 9);
    expect(ok.gapIn).toBeCloseTo(dist - 2, 9);
    expect(ok.label).toBe(`${dist.toFixed(2)}″`);
    expect(ok.cover).toBe("none");
    expect(ok.weapons).toEqual([
      { weaponId: "boltgun", name: "Boltgun", rangeIn: null, inRange: true },
    ]);
    expect(ok.statusText).toContain("射程：满足（Boltgun）");
    expect(ok.statusText).toContain("视线：通");
    expect(ok.statusText).toContain("掩体：无");
    expect(ok.statusText).toContain("基座间距");

    // 显式 attackerId：即使起点是自由点也强制吸附到该干员并以其为判定者
    const forced = measureLine(base, { x: 0, y: 0 }, { x: 20, y: 20 }, { attackerId: "a1" });
    expect(forced.attackerId).toBe("a1");
    expect(forced.from).toEqual({ x: 4, y: 2 });
    expect(forced.to).toEqual({ x: 20, y: 20 });
    expect(forced.verdict).toBe("ok");
    // 无效 attackerId 退回起点吸附
    const ignored = measureLine(base, { x: 4, y: 2 }, { x: 20, y: 20 }, { attackerId: "ghost" });
    expect(ignored.attackerId).toBe("a1");

    // 短射程武器：射程不足但视线通畅 → 黄色 partial
    const shortGun: Weapon = { ...TEST_BOLTGUN, id: "short_gun", name: "Short gun", rangeIn: 6 };
    const shortState = makeDeployedState({
      operatives: base.operatives.map((o) =>
        o.id === "a1" ? { ...o, weapons: [shortGun, TEST_CHAINSWORD] } : o,
      ),
    });
    const partial = measureLine(shortState, { x: 4, y: 2 }, { x: 20, y: 20 });
    expect(partial.rangeOk).toBe(false);
    expect(partial.losOk).toBe(true);
    expect(partial.verdict).toBe("partial");
    expect(partial.color).toBe("#f1c40f");
    expect(partial.weapons).toEqual([
      { weaponId: "short_gun", name: "Short gun", rangeIn: 6, inRange: false },
    ]);
    expect(partial.statusText).toContain("射程：不足");

    // 完全阻挡（Blocking 地形包围目标）＋短射程 → 红色 fail
    const blocking = terrain("block-box", "blocking", [
      { x: 19, y: 19 },
      { x: 22, y: 19 },
      { x: 22, y: 22 },
      { x: 19, y: 22 },
    ]);
    const blockedShort = makeDeployedState({
      terrain: [blocking],
      operatives: shortState.operatives,
    });
    const fail = measureLine(blockedShort, { x: 4, y: 2 }, { x: 20, y: 20 });
    expect(fail.rangeOk).toBe(false);
    expect(fail.losOk).toBe(false);
    expect(fail.verdict).toBe("fail");
    expect(fail.color).toBe("#e74c3c");
    expect(fail.cover).toBe("heavy");
    expect(fail.statusText).toContain("视线：阻挡");
    expect(fail.statusText).toContain("掩体：重");

    // 同一阻挡地形 + 无射程限制武器：射程满足、视线阻挡 → 黄色 partial
    const blockedUnlimited = makeDeployedState({ terrain: [blocking] });
    const blockedPartial = measureLine(blockedUnlimited, { x: 4, y: 2 }, { x: 20, y: 20 });
    expect(blockedPartial.rangeOk).toBe(true);
    expect(blockedPartial.losOk).toBe(false);
    expect(blockedPartial.verdict).toBe("partial");
    expect(blockedPartial.cover).toBe("heavy");

    // 没有远程武器：无远程武器提示，射程判为不满足
    const meleeOnly = makeDeployedState({
      operatives: base.operatives.map((o) =>
        o.id === "a1" ? { ...o, weapons: [TEST_CHAINSWORD] } : o,
      ),
    });
    const noGun = measureLine(meleeOnly, { x: 4, y: 2 }, { x: 20, y: 20 });
    expect(noGun.weapons).toEqual([]);
    expect(noGun.rangeOk).toBe(false);
    expect(noGun.losOk).toBe(true);
    expect(noGun.verdict).toBe("partial");
    expect(noGun.statusText).toContain("无远程武器");
  });

  it("轻掩体：Heavy 地形挡住部分基座圆周（不挡视线），测距线仍为绿色并显示轻掩体", () => {
    const base = makeDeployedState();
    const shooter = { x: 4, y: 2 };
    const target = { x: 20, y: 20 };
    const dx = target.x - shooter.x;
    const dy = target.y - shooter.y;
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    // 垂直于瞄准线、贴在目标基座前方约 1.05" 的薄 Heavy 墙
    const cx = target.x - ux * 1.05;
    const cy = target.y - uy * 1.05;
    const vx = -uy;
    const vy = ux;
    const half = 0.5;
    const thick = 0.03;
    const wall = terrain("light-wall", "heavy", [
      { x: cx - vx * half - ux * thick, y: cy - vy * half - uy * thick },
      { x: cx + vx * half - ux * thick, y: cy + vy * half - uy * thick },
      { x: cx + vx * half + ux * thick, y: cy + vy * half + uy * thick },
      { x: cx - vx * half + ux * thick, y: cy - vy * half + uy * thick },
    ]);
    const state = makeDeployedState({ terrain: [wall] });
    const info = coverInfo(state, "a1", "b1", KT3_PARAMS);
    expect(info).not.toBeNull();
    expect(info).toMatchObject({
      visible: true,
      inCover: true,
      grade: "light",
      label: "轻掩体",
    });
    expect(coverInfo(state, "a1", "ghost", KT3_PARAMS)).toBeNull();

    const measured = measureLine(state, { x: 4, y: 2 }, { x: 20, y: 20 });
    expect(measured.losOk).toBe(true);
    expect(measured.rangeOk).toBe(true);
    expect(measured.verdict).toBe("ok");
    expect(measured.cover).toBe("light");
    expect(measured.statusText).toContain("掩体：轻");
    expect(base.terrain).toEqual([]);
  });

  it("控制器测距工具：setActiveTool('measure') / measureAt / clearMeasure 与棋盘点击被忽略", () => {
    const baseUi = createInitialUiState("m6-measure-ui");
    const state = makeDeployedState({
      mode: "open_play",
      rng: { seed: "m6-measure-ui", drawn: 0 },
    });
    let ui = customUi(state, baseUi);
    const measuring = setActiveTool(ui, "measure");
    expect(measuring.activeTool).toBe("measure");
    expect(measuring.notice).toContain("测距");
    expect(setActiveTool(measuring, "measure")).toBe(measuring);
    expect("canInteractWithBoard" in measuring).toBe(false);
    const view0 = selectView(measuring);
    expect(view0.canInteractWithBoard).toBe(true);
    expect(view0.activeTool).toBe("measure");
    expect(view0.measure).toBeNull();

    // 测距模式下点击棋盘不触发选择/动作
    expect(boardClick(measuring, { x: 20, y: 20 })).toBe(measuring);

    ui = measureAt(measuring, { x: 4.2, y: 2.1 }, { x: 19.8, y: 20.2 });
    expect(ui.measureResult?.attackerId).toBe("a1");
    expect(ui.measureResult?.targetId).toBe("b1");
    expect(ui.measureResult?.verdict).toBe("ok");
    const view1 = selectView(ui);
    expect(view1.measure).toEqual(ui.measureResult);
    expect(view1.measure?.label).toBe(ui.measureResult?.label);

    ui = measureAt(ui, { x: 0, y: 0 }, { x: 3, y: 4 });
    expect(ui.measureResult?.verdict).toBe("neutral");
    expect(ui.measureResult?.label).toBe("5.00″");

    ui = clearMeasure(ui);
    expect(ui.measureResult).toBeNull();
    expect(clearMeasure(ui)).toBe(ui);
    expect(selectView(ui).measure).toBeNull();

    // 切回选择工具清空测距
    const backToSelect = setActiveTool(measureAt(ui, { x: 0, y: 0 }, { x: 3, y: 4 }), "select");
    expect(backToSelect.activeTool).toBe("select");
    expect(backToSelect.measureResult).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 5. 完整一局（只通过界面控制器与视图模型驱动）
// ---------------------------------------------------------------------------

describe("M6 验收：仅通过界面控制器完成一整局（setup → deploy → TP1–4 → game_end）", () => {
  it("在界面上点完整局：部署区高亮、逐模型部署、Strategy、Firefight、终局与回放校验", () => {
    let ui = createInitialUiState("m6-full-game");
    const initial = ui.session.state;
    let view = selectView(ui);

    // ---- setup：通过动作面板的「流程动作」开始部署 ----
    expect(view.phase.title).toContain("准备阶段");
    expect(view.actionBar.sections.find((s) => s.id === "flow")?.options.map((o) => o.kind)).toEqual([
      "start_deployment",
    ]);
    const startOption = view.actionBar.sections
      .find((s) => s.id === "flow")!
      .options.find((o) => o.kind === "start_deployment")!;
    ui = dispatchAction(ui, startOption.action);
    expect(ui.error).toBeNull();
    view = selectView(ui);
    expect(ui.session.state.phase).toBe("deploy");
    expect(view.phase.steps.findIndex((s) => s.active)).toBe(1);
    expect(view.phase.title).toContain("选择部署区");
    expect(view.highlights.edgeOptions).toHaveLength(4);

    // ---- deploy：点棋盘上边的部署带选边 → top 归 initiative，bottom 归对手 ----
    ui = boardClick(ui, { x: 15, y: 1 });
    expect(ui.error).toBeNull();
    const ini = ui.session.state.initiative!;
    const other = ini === "alpha" ? "beta" : "alpha";
    expect(ui.session.state.dropZones[ini]).toEqual(edgeDropZones(KT3_PARAMS).top);
    expect(ui.session.state.dropZones[other]).toEqual(edgeDropZones(KT3_PARAMS).bottom);
    view = selectView(ui);
    expect(view.highlights.dropZones.find((z) => z.team === ini)!.active).toBe(true);
    expect(view.highlights.dropZones.find((z) => z.team === other)!.active).toBe(false);
    expect(view.phase.title).toContain("逐模型落位");

    let deployedCount = 0;
    let checkedInvalidDeploy = false;
    while (ui.session.state.phase === "deploy") {
      const s = ui.session.state;
      const team = s.activeTeam!;
      const zone = s.dropZones[team]!;
      const isTop = Math.max(...zone.map((p) => p.y)) <= KT3_PARAMS.dropZoneDepthIn + 1e-9;
      const points = isTop ? TOP_POINTS : BOTTOM_POINTS;
      const teamDeployed = s.operatives.filter((o) => o.team === team && o.deployed).length;
      const op = s.operatives.find((o) => o.team === team && !o.deployed)!;
      const pt = points[teamDeployed]!;
      expect(op).toBeDefined();

      if (!checkedInvalidDeploy) {
        checkedInvalidDeploy = true;
        // 非法落点预览与提交：不改状态、不扣成本、有 error 与日志
        const badUi = previewDeployAt(ui, { x: 15, y: 10 }, op.id);
        expect(badUi.deployPreview?.legal).toBe(false);
        const rejected = commitDeployPreview(badUi);
        expect(rejected.session.state).toBe(ui.session.state);
        expect(rejected.session.replay).toBe(ui.session.replay);
        expect(rejected.error).toBe(badUi.deployPreview?.reason);
        expect(rejected.log.at(-1)?.kind).toBe("error");
        const badClick = boardClick(ui, { x: 15, y: 10 });
        expect(badClick.session.state).toBe(ui.session.state);
        expect(badClick.error).toBeTruthy();
      }

      const stepsBefore = ui.session.replay.steps.length;
      if (deployedCount % 3 === 1) {
        // boardClick 路径（点击落点即部署）
        const before = ui.session.state;
        ui = boardClick(ui, pt);
        expect(ui.error).toBeNull();
        expect(ui.session.state).not.toBe(before);
      } else {
        // 拖动预览→提交路径
        const previewed = previewDeployAt(ui, pt, op.id);
        expect(previewed.deployPreview?.legal, `部署 ${op.id} → (${pt.x},${pt.y})`).toBe(true);
        expect(previewed.deployPreview?.action?.kind).toBe("deploy");
        expect(ui.session.replay.steps).toBe(ui.session.replay.steps); // 预览只读
        expect(ui.session.replay.steps.length).toBe(stepsBefore);
        ui = commitDeployPreview(previewed);
        expect(ui.error).toBeNull();
      }
      expect(ui.session.replay.steps.length).toBe(stepsBefore + 1);
      const placed = ui.session.state.operatives.find((o) => o.id === op.id)!;
      expect(placed).toMatchObject({ deployed: true, order: "conceal", position: pt });
      expect(placed.activationState).toBe("ready");
      deployedCount += 1;
      view = selectView(ui);
    }
    expect(deployedCount).toBe(12);
    expect(ui.session.state.phase).toBe("turning_point");
    expect(ui.session.state.tp).toBe(1);
    expect(ui.session.state.subPhase).toBe("strategy");
    expect(ui.session.state.strategyStep).toBe("roll");
    view = selectView(ui);
    expect(view.phase.title).toContain("第 1 / 4 TP");
    expect(view.phase.subtitle).toContain("掷先手骰");

    // ---- TP1–TP4：Strategy → Firefight 循环，直到 game_end ----
    let tpEnteredFirefight = 0;
    let movedOnce = false;
    let guard = 0;
    while (ui.session.state.phase !== "game_end") {
      guard += 1;
      if (guard > 5000) throw new Error("整局脚本循环失控");
      const s = ui.session.state;
      view = selectView(ui);
      if (s.phase !== "turning_point") throw new Error(`意外阶段 ${s.phase}`);
      expect(view.phase.steps.find((st) => st.active)?.key).toBe(`tp${s.tp}`);

      if (s.subPhase === "strategy") {
        if (s.strategyStep === "roll") {
          const option = view.actionBar.sections
            .find((sec) => sec.id === "flow")!
            .options.find((o) => o.kind === "roll_initiative");
          expect(option).toBeDefined();
          ui = dispatchAction(ui, option!.action);
          expect(ui.error).toBeNull();
        } else if (s.strategyStep === "decide") {
          const decider = s.initiativeDecider!;
          const cpBefore = { ...s.cp };
          const option = view.actionBar.sections
            .find((sec) => sec.id === "flow")!
            .options.find((o) => {
              const spec = actionSpecOf(o.action);
              return spec?.kind === "choose_initiative" && spec.chosenTeam === decider;
            });
          expect(option).toBeDefined();
          ui = dispatchAction(ui, option!.action);
          expect(ui.error).toBeNull();
          const after = ui.session.state;
          for (const team of ["alpha", "beta"]) {
            const expectedGain =
              s.tp === 1
                ? KT3_PARAMS.firstStrategyPhaseCp
                : team === decider
                  ? KT3_PARAMS.laterStrategyPhaseCp.withInitiative
                  : KT3_PARAMS.laterStrategyPhaseCp.withoutInitiative;
            expect(after.cp[team]).toBe((cpBefore[team] ?? 0) + expectedGain);
          }
          const v2 = selectView(ui);
          for (const team of ["alpha", "beta"]) {
            const scoreTeam = v2.score.teams.find((t) => t.team === team)!;
            expect(scoreTeam.cp).toBe(after.cp[team]);
            expect(scoreTeam.vp).toBe(0);
            expect(scoreTeam.hasInitiative).toBe(after.initiative === team);
          }
          expect(v2.phase.subtitle).toContain("战略诡计");
          expect(v2.phase.notes.join("")).toContain("Strategy / Firefight ploy");
          expect(v2.actionBar.sections.find((sec) => sec.id === "flow")?.hint).toContain(
            "连续双方 Pass",
          );
        } else if (s.strategyStep === "gambits") {
          const option = view.actionBar.sections
            .find((sec) => sec.id === "flow")!
            .options.find((o) => o.kind === "pass_gambit");
          expect(option).toBeDefined();
          const before = s;
          ui = dispatchAction(ui, option!.action);
          expect(ui.error).toBeNull();
          const after = ui.session.state;
          if (after.subPhase === "firefight") {
            expect(after.strategyStep).toBeNull();
            expect(after.activeTeam).toBe(after.initiative);
            tpEnteredFirefight += 1;
            const v2 = selectView(ui);
            expect(v2.phase.title).toContain("火拼阶段");
            expect(v2.phase.subtitle).toContain("当前行动方");
            expect(v2.phase.notes.join("")).toContain("scout");
            expect(v2.activationQueue.active).toBe(true);
            expect(v2.activationQueue.totalReady).toBe(12);
            expect(v2.activationQueue.teams.find((t) => t.team === "alpha")!.ready).toHaveLength(6);
            expect(v2.activationQueue.teams.find((t) => t.team === "beta")!.ready).toHaveLength(6);
          } else {
            expect(after.activeTeam).not.toBe(before.activeTeam);
          }
        } else {
          throw new Error(`未知 strategyStep: ${String(s.strategyStep)}`);
        }
        continue;
      }

      // Firefight
      expect(s.subPhase).toBe("firefight");
      if (s.activeOperativeId === null) {
        const activateOptions = view.actionBar.sections.find((sec) => sec.id === "order")?.options ?? [];
        if (activateOptions.length === 0) {
          // 反制窗口（理论上等量交替不会触发，作为界面可达路径兜底）
          const skip = view.legalActions.find((a) => a.kind === "skip_counteract");
          expect(skip, "既无激活动作也无反制跳过动作").toBeDefined();
          ui = dispatchAction(ui, skip!);
          expect(ui.error).toBeNull();
          continue;
        }
        const team = s.activeTeam!;
        const readyTeamOps = view.operatives.filter(
          (o) => o.team === team && o.deployed && o.alive && o.activationState === "ready",
        );
        expect(readyTeamOps.length).toBeGreaterThan(0);
        const queueTeam = view.activationQueue.teams.find((t) => t.team === team)!;
        expect(queueTeam.ready.map((r) => r.id)).toEqual(readyTeamOps.map((o) => o.id));
        expect(view.activationQueue.totalReady).toBe(
          view.activationQueue.teams.reduce((sum, t) => sum + t.ready.length, 0),
        );

        const targetOp = readyTeamOps[0]!;
        const wantedOrder: "engage" | "conceal" =
          s.tp === 1 && !movedOnce ? "engage" : "conceal";
        const chosenOption =
          activateOptions.find((o) => {
            const spec = actionSpecOf(o.action);
            return spec?.kind === "activate" && spec.actorId === targetOp.id && spec.order === wantedOrder;
          }) ??
          activateOptions.find((o) => {
            const spec = actionSpecOf(o.action);
            return spec?.kind === "activate" && spec.actorId === targetOp.id;
          });
        expect(chosenOption, `找不到 ${targetOp.id} 的 Order 动作`).toBeDefined();
        const stepsBefore = ui.session.replay.steps.length;
        ui = dispatchAction(ui, chosenOption!.action);
        expect(ui.error).toBeNull();
        expect(ui.session.replay.steps.length).toBe(stepsBefore + 1);
        expect(ui.session.state.activeOperativeId).toBe(targetOp.id);
        view = selectView(ui);
        const startedCard = view.operatives.find((o) => o.id === targetOp.id)!;
        const chosenSpec = actionSpecOf(chosenOption!.action);
        expect(chosenSpec?.kind).toBe("activate");
        expect(startedCard.isActive).toBe(true);
        expect(startedCard.order).toBe(chosenSpec?.kind === "activate" ? chosenSpec.order : null);
        expect(startedCard.activationState).toBe("ready");
        expect(startedCard.aplSpent).toBe(0);
        expect(startedCard.aplRemaining).toBe(startedCard.aplEffective);
        expect(view.highlights.focusActorId).toBe(targetOp.id);
        expect(view.actionBar.focusActorId).toBe(targetOp.id);
        expect(
          view.activationQueue.teams.find((t) => t.team === team)!.ready.find((r) => r.id === targetOp.id)!
            .isActive,
        ).toBe(true);
        expect(view.phase.subtitle).toContain("激活中");
        expect(view.actionBar.moveModes.length).toBeGreaterThan(0);

        if (!movedOnce) {
          // 第一次激活演示移动预览与提交（走拖动落点相同路径）
          const pos = startedCard.position;
          const zone = ui.session.state.dropZones[team]!;
          const isTop = Math.max(...zone.map((p) => p.y)) <= KT3_PARAMS.dropZoneDepthIn + 1e-9;
          const dest = { x: pos.x, y: pos.y + (isTop ? 4 : -4) };
          // 8" 超出所有默认干员的移动上限（含 SLAANESH Unnatural Agility 的 6+1=7"，[LG] p.5）。
          const far = { x: pos.x, y: pos.y + (isTop ? 8 : -8) };

          const withMode = setMoveMode(ui, "reposition");
          const modeView = selectView(withMode);
          expect(modeView.moveMode).toBe("reposition");
          expect(modeView.actionBar.moveModes.find((m) => m.kind === "reposition")!.selected).toBe(true);
          expect(modeView.moveMode).toBe("reposition");
          expect(modeView.highlights.moveTargets.some((t) => t.kind === "reposition")).toBe(true);

          const badMove = previewMoveAt(withMode, far);
          expect(badMove.movePreview?.legal).toBe(false);
          expect(badMove.movePreview?.reason).toContain("距离上限");
          const badCommit = commitMovePreview(badMove);
          expect(badCommit.session.state).toBe(ui.session.state);
          expect(badCommit.error).toBe(badMove.movePreview?.reason);

          const goodMove = previewMoveAt(withMode, dest);
          expect(goodMove.movePreview?.legal, `移动 ${targetOp.id} → (${dest.x},${dest.y}): ${goodMove.movePreview?.reason}`).toBe(true);
          expect(goodMove.movePreview?.action?.kind).toBe("reposition");
          const moveStepsBefore = ui.session.replay.steps.length;
          const movedUi = commitMovePreview(goodMove);
          expect(movedUi.error).toBeNull();
          expect(movedUi.session.replay.steps.length).toBe(moveStepsBefore + 1);
          const movedOp = movedUi.session.state.operatives.find((o) => o.id === targetOp.id)!;
          expect(movedOp.position.x).toBeCloseTo(dest.x, 5);
          expect(movedOp.position.y).toBeCloseTo(dest.y, 5);
          expect(movedOp.aplSpent).toBe(KT3_PARAMS.apCost.reposition);
          expect(movedOp.actionsUsed.has("reposition")).toBe(true);
          ui = movedUi;
          movedOnce = true;
          view = selectView(ui);
          const cardAfterMove = view.operatives.find((o) => o.id === targetOp.id)!;
          expect(cardAfterMove.aplRemaining).toBe(cardAfterMove.aplEffective - 1);
          expect(cardAfterMove.position).toEqual(movedOp.position);
          expect(view.phase.subtitle).toContain("剩");
        }
        continue;
      }

      // 结束当前激活
      const endAction = view.legalActions.find((a) => a.kind === "end_activation");
      expect(endAction).toBeDefined();
      const activeId = ui.session.state.activeOperativeId!;
      const stepsBefore = ui.session.replay.steps.length;
      ui = dispatchAction(ui, endAction!);
      expect(ui.error).toBeNull();
      expect(ui.session.replay.steps.length).toBe(stepsBefore + 1);
      expect(ui.session.state.activeOperativeId).toBeNull();
      expect(ui.session.state.operatives.find((o) => o.id === activeId)!.activationState).toBe("expended");
      if (ui.session.state.phase === "turning_point" && ui.session.state.subPhase === "firefight") {
        const vAfter = selectView(ui);
        expect(vAfter.operatives.find((o) => o.id === activeId)!.activationLabel).toBe("Expended（已激活）");
      }
    }

    // ---- 终局与回放 ----
    expect(tpEnteredFirefight).toBe(4);
    expect(movedOnce).toBe(true);
    expect(guard).toBeGreaterThan(100);
    const finalState = ui.session.state;
    expect(finalState.phase).toBe("game_end");
    expect(finalState.tp).toBe(4);
    expect(finalState.result).toEqual({
      outcome: "draw",
      winner: null,
      vp: { alpha: 0, beta: 0 },
      tp: 4,
      basis: "vp_comparison",
    });
    expect(finalState.vp).toEqual({ alpha: 0, beta: 0 });

    view = selectView(ui);
    expect(view.phase.title).toContain("终局");
    expect(view.phase.title).toContain("平局");
    expect(view.phase.subtitle).toContain("VP");
    expect(view.phase.steps.at(-1)).toMatchObject({ key: "game_end", active: true, done: false });
    expect(view.phase.steps.filter((s) => s.done)).toHaveLength(6);
    expect(view.phase.notes.join("")).toContain("同种子");
    expect(view.score.tp).toBe(4);
    expect(view.score.remainingTps).toBe(0);
    expect(view.score.teams.map((t) => t.vp)).toEqual([0, 0]);
    expect(view.legalActions).toEqual([]);
    expect(view.actionBar.sections).toEqual([]);
    expect(view.canInteractWithBoard).toBe(false);
    expect(view.activationQueue.active).toBe(false);
    expect(view.phase.subtitle).toContain("vp_comparison");
    expect(ui.error).toBeNull();

    // 日志：每个成功动作一条 action 记录，且无 error（非法操作都没写回主状态）
    expect(ui.log.filter((e) => e.kind === "action")).toHaveLength(ui.session.replay.steps.length);
    expect(ui.log.some((e) => e.kind === "info" && e.text.includes("终局"))).toBe(true);
    expect(ui.log.some((e) => e.kind === "error")).toBe(false);

    // 整局回放逐步校验（M7 replayGame）：同种子 + 同动作序列 → 同终局
    const replayed = replayGame(initial, ui.session.replay, ui.session.params);
    expect(replayed.steps).toHaveLength(ui.session.replay.steps.length);
    expect(stateHash(replayed.state)).toBe(stateHash(finalState));
    expect(replayed.state).toEqual(finalState);
    expect(ui.session.replay.steps.every((step) => step.action !== undefined)).toBe(true);
    expect(ui.session.replay.steps.filter((s) => s.actionKind === "deploy")).toHaveLength(12);
    expect(ui.session.replay.steps.filter((s) => s.actionKind === "choose_initiative")).toHaveLength(4);
    expect(ui.session.replay.steps.filter((s) => s.actionKind === "reposition")).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// 6. Canvas 渲染（布局换算 + 分层绘制）
// ---------------------------------------------------------------------------

interface MockCtx {
  ctx: CanvasRenderingContext2D;
  calls: { method: string; args: unknown[] }[];
  writes: { prop: string; value: unknown }[];
}

function makeMockCtx(): MockCtx {
  const calls: { method: string; args: unknown[] }[] = [];
  const writes: { prop: string; value: unknown }[] = [];
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(_t, prop) {
      if (prop === "measureText") {
        return (text: string) => ({ width: String(text).length * 6 });
      }
      if (prop === "canvas") return {};
      if (typeof prop === "symbol") return undefined;
      return (...args: unknown[]) => {
        calls.push({ method: String(prop), args });
      };
    },
    set(_t, prop, value) {
      writes.push({ prop: String(prop), value });
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, writes };
}

describe("M6 Canvas 2D 渲染：英寸坐标换算与分层绘制", () => {
  it("computeBoardLayout / worldToCanvas / canvasToWorld：英寸与像素互为逆变换", () => {
    const layout = computeBoardLayout(900, KT3_PARAMS);
    expect(layout.cssWidth).toBe(900);
    expect(layout.margin).toBe(BOARD_MARGIN_PX);
    expect(layout.scale).toBeCloseTo((900 - 36) / 30, 12);
    expect(layout.boardWidthPx).toBeCloseTo(864, 9);
    expect(layout.boardHeightPx).toBeCloseTo(22 * layout.scale, 9);
    expect(layout.cssHeight).toBe(Math.ceil(layout.boardHeightPx + 36));
    expect(worldToCanvas(layout, { x: 0, y: 0 })).toEqual({ x: 18, y: 18 });
    const topRight = worldToCanvas(layout, { x: 30, y: 22 });
    expect(topRight.x).toBeCloseTo(18 + 864, 9);
    expect(topRight.y).toBeCloseTo(18 + layout.boardHeightPx, 9);
    const back = canvasToWorld(layout, topRight.x, topRight.y);
    expect(back.x).toBeCloseTo(30, 9);
    expect(back.y).toBeCloseTo(22, 9);
    expect(canvasToWorld(layout, 18, 18)).toEqual({ x: 0, y: 0 });

    // 小屏收窄到最小 240，仍保持纵横比与边距
    const narrow = computeBoardLayout(100, KT3_PARAMS);
    expect(narrow.cssWidth).toBe(240);
    expect(narrow.scale).toBeCloseTo((240 - 36) / 30, 12);
    expect(narrow.cssHeight).toBe(Math.ceil(narrow.boardHeightPx + 36));
    // 自定义 margin
    const custom = computeBoardLayout(600, KT3_PARAMS, 10);
    expect(custom.margin).toBe(10);
    expect(custom.scale).toBeCloseTo((600 - 20) / 30, 12);
    // 任意点往返
    for (const p of [{ x: 3.5, y: 2 }, { x: 15, y: 11 }, { x: 28, y: 20.5 }]) {
      const px = worldToCanvas(layout, p);
      const w = canvasToWorld(layout, px.x, px.y);
      expect(w.x).toBeCloseTo(p.x, 9);
      expect(w.y).toBeCloseTo(p.y, 9);
    }
  });

  it("renderBoard 绘制格子、部署区、干员棋子、伤口/Order 徽标与名字", () => {
    const ui = customUi(makeDeployedState());
    const view = selectView(ui);
    const layout = computeBoardLayout(900, KT3_PARAMS);
    const mock = makeMockCtx();
    renderBoard({ ctx: mock.ctx, view, layout });
    const methods = new Set(mock.calls.map((c) => c.method));
    for (const expected of ["fillRect", "strokeRect", "beginPath", "arc", "fill", "stroke", "fillText", "strokeText", "save", "restore"]) {
      expect(methods.has(expected), `未调用 ${expected}`).toBe(true);
    }
    const fillTexts = mock.calls
      .filter((c) => c.method === "fillText")
      .map((c) => String(c.args[0]));
    // 干员名字
    expect(fillTexts).toContain("a1");
    expect(fillTexts).toContain("b1");
    // 5" 坐标刻度与 1" 网格：fillRect 覆盖整块棋盘底色
    expect(mock.writes.some((w) => w.prop === "fillStyle" && w.value === "#0a101d")).toBe(true);
    // 目标掩体标签与部署区标签
    expect(fillTexts.some((t) => t.includes("b1 · 无掩体"))).toBe(true);
    expect(fillTexts.some((t) => t.includes("Alpha 部署区"))).toBe(true);

    // 空棋盘（setup）也能安全绘制
    const setupUi = createInitialUiState("m6-render-setup");
    const setupMock = makeMockCtx();
    renderBoard({ ctx: setupMock.ctx, view: selectView(setupUi), layout });
    expect(setupMock.calls.some((c) => c.method === "fillRect")).toBe(true);
  });

  it("renderBoard 绘制测距线（颜色/数值）、部署预览（合法绿/非法红原因）与移动预览", () => {
    const layout = computeBoardLayout(900, KT3_PARAMS);

    // 测距线（中性灰蓝）与 5.00″ 标签
    const measured = measureAt(
      customUi(makeDeployedState()),
      { x: 0, y: 0 },
      { x: 3, y: 4 },
    );
    const measureMock = makeMockCtx();
    renderBoard({ ctx: measureMock.ctx, view: selectView(measured), layout });
    const measureTexts = measureMock.calls
      .filter((c) => c.method === "fillText")
      .map((c) => String(c.args[0]));
    expect(measureTexts).toContain("5.00″");
    expect(measureTexts.some((t) => t.includes("仅测距"))).toBe(true);
    expect(measureMock.writes.some((w) => w.prop === "strokeStyle" && w.value === "#9fb3c8")).toBe(true);

    // 部署预览：合法点绿色 + 可放置；非法点红色 + 原因
    let deployUi = createInitialUiState("m6-render-deploy");
    deployUi = dispatchAction(deployUi, selectView(deployUi).legalActions[0]!);
    deployUi = boardClick(deployUi, { x: 15, y: 1 });
    const opId = selectView(deployUi).highlights.deploy.opId!;
    const legalDeploy = previewDeployAt(deployUi, { x: 3, y: 2 }, opId);
    const legalMock = makeMockCtx();
    renderBoard({ ctx: legalMock.ctx, view: selectView(legalDeploy), layout });
    const legalTexts = legalMock.calls.filter((c) => c.method === "fillText").map((c) => String(c.args[0]));
    expect(legalTexts).toContain("可放置");
    expect(legalMock.writes.some((w) => w.prop === "strokeStyle" && w.value === "#22c55e")).toBe(true);

    const illegalDeploy = previewDeployAt(deployUi, { x: 15, y: 10 }, opId);
    const illegalMock = makeMockCtx();
    renderBoard({ ctx: illegalMock.ctx, view: selectView(illegalDeploy), layout });
    const illegalTexts = illegalMock.calls.filter((c) => c.method === "fillText").map((c) => String(c.args[0]));
    expect(illegalTexts).toContain("基座必须完全位于己方部署区内");
    expect(illegalMock.writes.some((w) => w.prop === "strokeStyle" && w.value === "#ef4444")).toBe(true);

    // 移动预览：合法可移动
    const moveUi = previewMoveAt(setMoveMode(customUi(makeDeployedState()), "reposition"), { x: 8, y: 2 });
    const moveMock = makeMockCtx();
    renderBoard({ ctx: moveMock.ctx, view: selectView(moveUi), layout });
    const moveTexts = moveMock.calls.filter((c) => c.method === "fillText").map((c) => String(c.args[0]));
    expect(moveTexts).toContain("可移动");
    expect(moveTexts.some((t) => t.includes("4.00″"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 7. 其它语义辅助（动作 spec 暴露、可交互判断）
// ---------------------------------------------------------------------------

describe("M6 控制器辅助与边界", () => {
  it("selectOperative 重选切换；未知 id 不改变状态；动作 spec 只读暴露", () => {
    const ui = customUi(makeDeployedState());
    expect(selectOperative(ui, "ghost")).toBe(ui);
    const sel = selectOperative(ui, "a2");
    expect(sel.selectedOperativeId).toBe("a2");
    expect(selectOperative(sel, "a2").selectedOperativeId).toBeNull();
    expect(selectOperative(ui, null).selectedOperativeId).toBeNull();
    const spec = actionSpec(selectView(ui).legalActions[0]!);
    expect(spec?.kind).toBeDefined();
    expect(spec?.actorId).toBe("a1");
  });

  it("setup 以外的非交互阶段（strategy 等）canInteractWithBoard 为假；measure 工具时为真", () => {
    const strategyState = makeDeployedState({
      subPhase: "strategy",
      strategyStep: "roll",
      activeOperativeId: null,
      activeTeam: null,
    });
    const ui = customUi(strategyState);
    expect(selectView(ui).canInteractWithBoard).toBe(false);
    expect(selectView(setActiveTool(ui, "measure")).canInteractWithBoard).toBe(true);
    // boardClick 在 strategy 阶段什么都不做
    expect(boardClick(ui, { x: 15, y: 11 })).toBe(ui);
    // 非有限坐标直接忽略
    expect(boardClick(ui, { x: Number.NaN, y: 1 })).toBe(ui);
  });

  it("在受控火拼局面中通过 Action 面板的射击动作 dispatch 成功（Action 单入口）", () => {
    const ui = customUi(makeDeployedState());
    const view = selectView(ui);
    const shoot = view.legalActions.find((a) => a.kind === "shoot")!;
    expect(shoot).toBeDefined();
    expect(actionSpecOf(shoot)).toMatchObject({ kind: "shoot", actorId: "a1", targetId: "b1" });
    const after = dispatchAction(ui, shoot);
    expect(after.error).toBeNull();
    expect(after.session.state).not.toBe(ui.session.state);
    expect(after.session.replay.steps).toHaveLength(1);
    expect(after.session.replay.steps[0]!.actionKind).toBe("shoot");
    expect(after.session.state.rng.drawn).toBeGreaterThanOrEqual(ui.session.state.rng.drawn);
    expect(after.session.state.operatives.find((o) => o.id === "a1")!.aplSpent).toBe(KT3_PARAMS.apCost.shoot);
    expect(after.session.state.operatives.find((o) => o.id === "b1")!.woundsCurrent).toBeLessThanOrEqual(14);
    expect(after.log.some((e) => e.kind === "action" && e.text.includes("射击"))).toBe(true);
    // 攻击后状态仍能 replayGame（动作 spec 完整）
    const replayed = replayGame(ui.session.state, after.session.replay, KT3_PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(after.session.state));
  });
});
