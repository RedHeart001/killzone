// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { endActivation } from "../src/engine/actions";
import { commit } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay } from "../src/engine/replay";
import type { GameState, Operative, Point, ReplayLog } from "../src/engine/types";
import { ActionPanel } from "../src/ui/ActionPanel";
import { legalActionsFor, previewMove } from "../src/ui/engineBridge";
import { createInitialUiState, selectView, type UiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";
import { describeAction } from "../src/ui/viewModel";
import { ctx, makeDeployedState } from "./fixtures";

/** Stage 69 UI 验收：BUTCHER 的 Devastating Onslaught 响应窗口（真实引擎 + 真实 store）。 */

const BUTCHER_KEYWORDS = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "BUTCHER"];
const START: Point = { x: 10, y: 11 };
const TARGET: Point = { x: 13.5, y: 11 };
const LEGAL_LANDING: Point = { x: 11.5, y: 11 };

function patch(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
}

function uiWithState(state: GameState, replay?: ReplayLog): UiState {
  const base = createInitialUiState("stage69-onslaught-ui");
  return {
    ...base,
    session: {
      state,
      replay: replay ?? createReplay(state.rng.seed, state.edition),
      params: KT3_PARAMS,
      seed: state.rng.seed,
    },
    error: null,
    notice: null,
  };
}

interface WindowOptions {
  butcherPos?: Point;
  targetPos?: Point;
  secondTargetPos?: Point;
  butcher?: Partial<Operative>;
  target?: Partial<Operative>;
  state?: Partial<GameState>;
}

/** 通过真实的 end_activation → advanceTurn 入口打开响应窗口，再挂到真实 UiState。 */
function onslaughtWindow(opts: WindowOptions = {}): { state: GameState; replay: ReplayLog; ui: UiState } {
  const base = makeDeployedState({
    legionaryAbilities: true,
    activeTeam: "beta",
    activeOperativeId: "b1",
    ...(opts.state ?? {}),
  });
  const initial = patch(base, {
    a1: {
      keywords: [...BUTCHER_KEYWORDS],
      position: { ...(opts.butcherPos ?? START) },
      activationStarted: false,
      ...(opts.butcher ?? {}),
    },
    b1: {
      position: { ...(opts.targetPos ?? TARGET) },
      order: "engage",
      activationStarted: true,
      ...(opts.target ?? {}),
    },
    b2: { position: { ...(opts.secondTargetPos ?? { x: 26, y: 20 }) } },
  });
  const result = commit(initial, endActivation("b1"), ctx);
  if (!result.ok || result.state.pendingDevastatingOnslaught === undefined) {
    throw new Error("应进入 Devastating Onslaught 窗口：" + (result.ok ? "窗口未打开" : result.detail));
  }
  const replay = appendStep(createReplay(initial.rng.seed, initial.edition), result.step);
  const ui = uiWithState(result.state, replay);
  return { state: result.state, replay, ui };
}

function load(ui: UiState): void {
  act(() => {
    useGameStore.setState(ui);
  });
}

function store(): ReturnType<typeof useGameStore.getState> {
  return useGameStore.getState();
}

function viewNow() {
  return selectView(useGameStore.getState());
}

function operativePosition(state: GameState, id: string): Point | undefined {
  return state.operatives.find((op) => op.id === id)?.position;
}

afterEach(() => {
  cleanup();
});

describe("Stage 69 Devastating Onslaught UI（jsdom）", () => {
  it("窗口视图：subtitle、焦点 Butcher、合格目标高亮与专属放弃按钮；无关普通攻击/移动按钮不出现", () => {
    const { ui } = onslaughtWindow();
    load(ui);
    const view = viewNow();
    const focusLabel = view.operatives.find((op) => op.id === "a1")?.label;
    expect(view.phase.subtitle).toBe(
      "Devastating Onslaught：" +
        focusLabel +
        " 可选择一个 2″ 内敌方目标，执行免费 Charge（最多 2″，必须停在所选目标 control range 内；Conceal 可改为 Engage），或放弃。",
    );
    expect(view.actionBar.focusActorId).toBe("a1");
    expect(view.highlights.focusActorId).toBe("a1");
    expect(view.highlights.targets.map((t) => t.targetId)).toEqual(["b1"]);
    const target = view.highlights.targets.find((t) => t.targetId === "b1");
    expect(target?.kinds).toContain("onslaught_charge");
    const initialKinds = new Set(view.legalActions.map((a) => a.kind));
    expect(initialKinds).toEqual(new Set(["skip_devastating_onslaught", "onslaught_charge"]));
    for (const action of view.legalActions) {
      if (action.kind !== "onslaught_charge") continue;
      expect(action.actorId).toBe("a1");
      expect(action.spec?.kind).toBe("onslaught_charge");
      expect(action.spec?.kind === "onslaught_charge" ? action.spec.targetId : null).toBe("b1");
    }
    expect(view.actionBar.moveModes).toEqual([]);
    expect(view.highlights.moveRings).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "onslaught_charge", radiusIn: 2 })]),
    );
    expect(view.highlights.moveTargets.length).toBeGreaterThan(0);
    for (const mt of view.highlights.moveTargets) {
      expect(mt.kind).toBe("onslaught_charge");
      expect(Math.hypot(mt.point.x - START.x, mt.point.y - START.y)).toBeLessThanOrEqual(2 + 1e-6);
      expect(Math.hypot(mt.point.x - TARGET.x, mt.point.y - TARGET.y)).toBeLessThanOrEqual(3 + 1e-6);
    }
    expect(view.actionBar.sections.filter((s) => s.options.length > 0).map((s) => s.id)).toEqual(["onslaught"]);

    render(<ActionPanel view={view} />);
    expect(screen.getByTestId("focus-actor").textContent).toBe("焦点：" + focusLabel);
    const skip = screen.getByTestId("action-skip_devastating_onslaught");
    expect(skip.textContent).toContain("放弃 Devastating Onslaught");
    expect(skip.getAttribute("title")).toContain("免费");
    const actionKinds = screen
      .getAllByRole("button")
      .map((button) => button.getAttribute("data-action-kind"))
      .filter((kind): kind is string => kind !== null);
    expect(actionKinds).toEqual(["skip_devastating_onslaught"]);
    expect(screen.queryByTestId("move-modes")).toBeNull();
    expect(screen.queryByTestId("target-filter")).toBeNull();
    for (const kind of ["fight", "shoot", "charge", "fall_back", "dash", "reposition", "end_activation", "skip_guard"]) {
      expect(screen.queryByTestId("action-" + kind)).toBeNull();
    }
    for (const kind of ["reposition", "dash", "fall_back", "charge", "finish_move"]) {
      expect(screen.queryByTestId("move-mode-" + kind)).toBeNull();
    }
  });

  it("点击合格目标自动进入 onslaught 模式（2″ 环与仅合法落点），再次点击同一目标取消并清空预览", () => {
    const { ui } = onslaughtWindow();
    load(ui);
    const before = viewNow();
    expect(before.moveMode).toBeNull();
    expect(before.highlights.moveRings).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "onslaught_charge", radiusIn: 2 })]),
    );

    act(() => {
      store().boardClick(TARGET);
    });
    let s = store();
    expect(s.selectedTargetId).toBe("b1");
    expect(s.moveMode).toBe("onslaught_charge");
    expect(s.error).toBeNull();
    expect(s.notice).toBeNull();
    let view = selectView(s);
    expect(view.selectedTargetId).toBe("b1");
    expect(view.moveMode).toBe("onslaught_charge");
    expect(view.movePreview).toBeNull();
    expect(view.highlights.targets.map((t) => t.targetId)).toEqual(["b1"]);
    expect(view.highlights.moveRings).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "onslaught_charge", radiusIn: 2 })]),
    );
    expect(view.highlights.moveTargets.length).toBeGreaterThan(0);
    for (const mt of view.highlights.moveTargets) {
      expect(mt.kind).toBe("onslaught_charge");
      expect(mt.action.kind).toBe("onslaught_charge");
      expect(Math.hypot(mt.point.x - START.x, mt.point.y - START.y)).toBeLessThanOrEqual(2 + 1e-6);
      expect(Math.hypot(mt.point.x - TARGET.x, mt.point.y - TARGET.y)).toBeLessThanOrEqual(3 + 1e-6);
    }

    act(() => {
      store().previewMoveAt(LEGAL_LANDING);
    });
    expect(store().movePreview?.legal).toBe(true);
    act(() => {
      store().boardClick(TARGET);
    });
    s = store();
    expect(s.selectedTargetId).toBeNull();
    expect(s.moveMode).toBeNull();
    expect(s.movePreview).toBeNull();
    expect(s.error).toBeNull();
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    expect(s.session.replay.steps.length).toBe(1);
  });

  it("点击合法落点由 boardClick 直接提交 onslaught_charge：移动、去窗口、清 UI 状态并写入回放", () => {
    const { ui } = onslaughtWindow();
    load(ui);
    act(() => {
      store().boardClick(TARGET);
    });
    act(() => {
      store().boardClick(LEGAL_LANDING);
    });
    const s = store();
    const a1 = s.session.state.operatives.find((op) => op.id === "a1");
    expect(a1?.position.x).toBeCloseTo(LEGAL_LANDING.x, 5);
    expect(a1?.position.y).toBeCloseTo(LEGAL_LANDING.y, 5);
    expect(a1?.order).toBe("engage");
    expect(s.session.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(s.moveMode).toBeNull();
    expect(s.selectedTargetId).toBeNull();
    expect(s.movePreview).toBeNull();
    expect(s.error).toBeNull();
    expect(s.session.replay.steps.length).toBe(2);
    const step = s.session.replay.steps[1];
    expect(step?.actionKind).toBe("onslaught_charge");
    expect(step?.actorId).toBe("a1");
    expect(step?.cost.ap).toBe(0);
    expect(step?.action).toMatchObject({ kind: "onslaught_charge", actorId: "a1", targetId: "b1" });
  });

  it("store 选择目标 → UI 移动模式按钮 → 预览合法落点 → commitMovePreview 提交", () => {
    const { ui } = onslaughtWindow();
    load(ui);
    act(() => {
      store().selectTarget("b1");
    });
    expect(store().selectedTargetId).toBe("b1");
    expect(store().moveMode).toBeNull();
    let view = viewNow();
    expect(view.actionBar.moveModes.find((m) => m.kind === "onslaught_charge")).toMatchObject({
      kind: "onslaught_charge",
      ap: 0,
      maxIn: 2,
    });
    const { rerender } = render(<ActionPanel view={view} />);
    const modeButton = screen.getByTestId("move-mode-onslaught_charge");
    expect(modeButton.textContent).toContain("0AP");
    expect(modeButton.textContent).toContain("≤2.00″");
    expect(screen.getByTestId("target-filter").textContent).toContain("取消目标");
    fireEvent.click(modeButton);
    expect(store().moveMode).toBe("onslaught_charge");
    expect(store().error).toBeNull();
    act(() => {
      rerender(<ActionPanel view={viewNow()} />);
    });
    const actionKindsInMode = screen
      .getAllByRole("button")
      .map((button) => button.getAttribute("data-action-kind"))
      .filter((kind): kind is string => kind !== null);
    expect(actionKindsInMode).toEqual(["skip_devastating_onslaught"]);
    expect(screen.getByTestId("move-mode-onslaught_charge").getAttribute("data-selected")).toBe("true");
    for (const kind of ["reposition", "dash", "fall_back", "charge", "finish_move"]) {
      expect(screen.queryByTestId("move-mode-" + kind)).toBeNull();
    }
    for (const kind of ["fight", "shoot", "charge", "fall_back", "dash", "reposition", "end_activation", "skip_guard"]) {
      expect(screen.queryByTestId("action-" + kind)).toBeNull();
    }

    act(() => {
      store().previewMoveAt(LEGAL_LANDING);
    });
    view = viewNow();
    expect(view.movePreview?.legal).toBe(true);
    expect(view.movePreview?.point).toEqual(LEGAL_LANDING);
    act(() => {
      rerender(<ActionPanel view={view} />);
    });
    expect(screen.getByTestId("move-mode-onslaught_charge").getAttribute("data-selected")).toBe("true");
    expect(screen.getByTestId("move-preview-status").textContent).toBe("可移动 (11.50″, 11.00″)");

    act(() => {
      store().commitMovePreview();
    });
    const s = store();
    expect(operativePosition(s.session.state, "a1")).toEqual(LEGAL_LANDING);
    expect(s.session.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(s.moveMode).toBeNull();
    expect(s.selectedTargetId).toBeNull();
    expect(s.movePreview).toBeNull();
    expect(s.error).toBeNull();
    expect(s.session.replay.steps.length).toBe(2);
    expect(s.session.replay.steps[1]?.actionKind).toBe("onslaught_charge");
  });

  it("预览拒绝：落点超过 2″（即使已在目标 control range 内）→ 明确的超距原因且不提交", () => {
    const { ui } = onslaughtWindow();
    load(ui);
    act(() => {
      store().boardClick(TARGET);
    });
    const beyond: Point = { x: 11.4, y: 12.6 };
    expect(Math.hypot(beyond.x - START.x, beyond.y - START.y)).toBeGreaterThan(2);
    expect(Math.hypot(beyond.x - TARGET.x, beyond.y - TARGET.y)).toBeLessThanOrEqual(3);
    act(() => {
      store().previewMoveAt(beyond);
    });
    let s = store();
    expect(s.movePreview?.legal).toBe(false);
    expect(s.movePreview?.reason).toBe("超过 Devastating Onslaught 的 2″ 上限");
    expect(viewNow().moveMode).toBe("onslaught_charge");
    render(<ActionPanel view={viewNow()} />);
    expect(screen.getByTestId("move-preview-status").textContent).toBe("超过 Devastating Onslaught 的 2″ 上限");
    act(() => {
      store().boardClick(beyond);
    });
    s = store();
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    expect(s.session.state.pendingDevastatingOnslaught).toBeDefined();
    expect(s.session.replay.steps.length).toBe(1);
    expect(s.moveMode).toBe("onslaught_charge");
  });

  it("预览拒绝：落点在 2″ 内但在所选目标 control range 之外 → 明确原因且不提交", () => {
    const { ui } = onslaughtWindow();
    load(ui);
    act(() => {
      store().boardClick(TARGET);
    });
    const outside: Point = { x: 10.5, y: 12.5 };
    expect(Math.hypot(outside.x - START.x, outside.y - START.y)).toBeLessThanOrEqual(2);
    expect(Math.hypot(outside.x - TARGET.x, outside.y - TARGET.y)).toBeGreaterThan(3);
    act(() => {
      store().previewMoveAt(outside);
    });
    const s = store();
    expect(s.movePreview?.legal).toBe(false);
    expect(s.movePreview?.reason).toBe("必须停在所选目标的 control range 内");
    render(<ActionPanel view={viewNow()} />);
    expect(screen.getByTestId("move-preview-status").textContent).toBe("必须停在所选目标的 control range 内");
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    expect(s.session.replay.steps.length).toBe(1);
  });

  it("Conceal：点击目标进入 onslaught 模式不误报普通 Charge，合法冲锋成功后改 Engage", () => {
    const { state, ui } = onslaughtWindow({ butcher: { order: "conceal" } });
    load(ui);
    act(() => {
      store().boardClick(TARGET);
    });
    let s = store();
    expect(s.moveMode).toBe("onslaught_charge");
    expect(s.selectedTargetId).toBe("b1");
    expect(s.error).toBeNull();
    expect(s.notice).toBeNull();
    const beyond: Point = { x: 11.4, y: 12.6 };
    const overPreview = previewMove(state, "a1", "onslaught_charge", beyond, KT3_PARAMS, "b1");
    expect(overPreview.legal).toBe(false);
    expect(overPreview.reason).toBe("超过 Devastating Onslaught 的 2″ 上限");
    act(() => {
      store().previewMoveAt(LEGAL_LANDING);
    });
    s = store();
    expect(s.movePreview?.legal).toBe(true);
    expect(s.error).toBeNull();
    act(() => {
      store().commitMovePreview();
    });
    s = store();
    const a1 = s.session.state.operatives.find((op) => op.id === "a1");
    expect(a1?.position).toEqual(LEGAL_LANDING);
    expect(a1?.order).toBe("engage");
    expect(s.session.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(s.error).toBeNull();
    expect(s.moveMode).toBeNull();
    expect(s.selectedTargetId).toBeNull();
    expect(s.session.replay.steps.length).toBe(2);
    expect(s.session.replay.steps[1]?.actionKind).toBe("onslaught_charge");
    expect(s.session.replay.steps[1]?.action).toMatchObject({ kind: "onslaught_charge", targetId: "b1" });
  });

  it("起点在敌方 control range 内：无合法冲锋候选，预览给出明确原因", () => {
    const { state } = onslaughtWindow({ targetPos: { x: 12.5, y: 11 } });
    const actions = legalActionsFor(state, KT3_PARAMS);
    expect(actions.map((a) => a.kind)).toEqual(["skip_devastating_onslaught"]);
    expect(actions.some((a) => a.kind === "onslaught_charge")).toBe(false);
    const preview = previewMove(state, "a1", "onslaught_charge", { x: 11, y: 12.73 }, KT3_PARAMS, "b1");
    expect(preview.legal).toBe(false);
    expect(preview.reason).toBe("不能从敌方 control range 内开始");
  });

  it("无合法落点时：store.setMoveMode('onslaught_charge') 不进入模式（需要时报错或忽略）", () => {
    const { ui } = onslaughtWindow({ targetPos: { x: 12.5, y: 11 } });
    load(ui);
    act(() => {
      store().selectTarget("b1");
    });
    expect(store().selectedTargetId).toBe("b1");
    expect(viewNow().actionBar.moveModes).toEqual([]);
    act(() => {
      store().setMoveMode("onslaught_charge");
    });
    const s = store();
    expect(legalActionsFor(s.session.state, KT3_PARAMS).filter((a) => a.kind === "onslaught_charge")).toHaveLength(0);
    expect(s.moveMode).toBeNull();
    expect(s.error).toBe("所选目标 b1 暂时没有合法的冲锋落点");
    expect(s.selectedTargetId).toBe("b1");
    expect(s.movePreview).toBeNull();
    expect(s.session.state.pendingDevastatingOnslaught).toBeDefined();
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    expect(s.session.replay.steps.length).toBe(1);
  });

  it("无合法落点时：点击合格目标会选中目标但报错且不进入 onslaught 模式", () => {
    const { ui } = onslaughtWindow({ targetPos: { x: 12.5, y: 11 } });
    load(ui);
    expect(viewNow().highlights.targets.map((t) => t.targetId)).toEqual(["b1"]);
    act(() => {
      store().boardClick({ x: 12.5, y: 11 });
    });
    const s = store();
    expect(legalActionsFor(s.session.state, KT3_PARAMS).filter((a) => a.kind === "onslaught_charge")).toHaveLength(0);
    expect(s.selectedTargetId).toBe("b1");
    expect(s.error).toBe("目标 b1 暂时没有合法的冲锋落点");
    expect(s.moveMode).toBeNull();
    expect(s.movePreview).toBeNull();
    expect(s.session.state.pendingDevastatingOnslaught).toBeDefined();
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    expect(s.session.replay.steps.length).toBe(1);
    expect(viewNow().actionBar.moveModes).toEqual([]);
  });

  it("切换目标：点击另一合格目标清旧预览并按新目标重算，随后对新目标合法落点提交", () => {
    const secondTarget: Point = { x: 10, y: 7.5 };
    const { ui } = onslaughtWindow({ secondTargetPos: secondTarget });
    load(ui);
    expect(viewNow().highlights.targets.map((t) => t.targetId)).toEqual(["b1", "b2"]);
    act(() => {
      store().boardClick(TARGET);
    });
    act(() => {
      store().previewMoveAt(LEGAL_LANDING);
    });
    let s = store();
    expect(s.selectedTargetId).toBe("b1");
    expect(s.movePreview?.legal).toBe(true);
    const stepsBefore = s.session.replay.steps.length;

    act(() => {
      store().boardClick(secondTarget);
    });
    s = store();
    expect(s.selectedTargetId).toBe("b2");
    expect(s.moveMode).toBe("onslaught_charge");
    expect(s.movePreview).toBeNull();
    expect(s.error).toBeNull();
    expect(s.session.replay.steps.length).toBe(stepsBefore);

    act(() => {
      store().previewMoveAt(LEGAL_LANDING);
    });
    s = store();
    expect(s.movePreview?.legal).toBe(false);
    expect(s.movePreview?.reason).toBe("必须停在所选目标的 control range 内");

    const newLanding: Point = { x: 10.2, y: 9.8 };
    act(() => {
      store().previewMoveAt(newLanding);
    });
    s = store();
    expect(s.movePreview?.legal).toBe(true);
    expect(s.movePreview?.point).toEqual(newLanding);
    const view = selectView(s);
    expect(view.highlights.moveTargets.length).toBeGreaterThan(0);
    for (const mt of view.highlights.moveTargets) {
      expect(mt.kind).toBe("onslaught_charge");
      expect(Math.hypot(mt.point.x - START.x, mt.point.y - START.y)).toBeLessThanOrEqual(2 + 1e-6);
      expect(Math.hypot(mt.point.x - secondTarget.x, mt.point.y - secondTarget.y)).toBeLessThanOrEqual(3 + 1e-6);
    }
    act(() => {
      store().commitMovePreview();
    });
    s = store();
    expect(operativePosition(s.session.state, "a1")).toEqual(newLanding);
    expect(s.session.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(s.moveMode).toBeNull();
    expect(s.selectedTargetId).toBeNull();
    expect(s.session.replay.steps.length).toBe(stepsBefore + 1);
    expect(s.session.replay.steps[s.session.replay.steps.length - 1]?.action).toMatchObject({
      kind: "onslaught_charge",
      actorId: "a1",
      targetId: "b2",
    });
  });

  it("ActionPanel 取消目标：清空目标、onslaught 模式与已有预览，不提交动作", () => {
    const { ui } = onslaughtWindow();
    load(ui);
    act(() => {
      store().boardClick(TARGET);
    });
    act(() => {
      store().previewMoveAt(LEGAL_LANDING);
    });
    render(<ActionPanel view={viewNow()} />);
    expect(screen.getByTestId("target-filter").textContent).toContain("已选 Devastating Onslaught 目标");
    fireEvent.click(screen.getByRole("button", { name: "取消目标" }));
    const s = store();
    expect(s.selectedTargetId).toBeNull();
    expect(s.moveMode).toBeNull();
    expect(s.movePreview).toBeNull();
    expect(s.error).toBeNull();
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    expect(s.session.replay.steps.length).toBe(1);
  });

  it("放弃按钮提交 skip_devastating_onslaught：关闭窗口、清空目标/模式/预览、不移动并写入回放", () => {
    const { ui } = onslaughtWindow();
    load(ui);
    act(() => {
      store().boardClick(TARGET);
    });
    act(() => {
      store().previewMoveAt(LEGAL_LANDING);
    });
    render(<ActionPanel view={viewNow()} />);
    fireEvent.click(screen.getByTestId("action-skip_devastating_onslaught"));
    const s = store();
    expect(s.session.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    expect(operativePosition(s.session.state, "b1")).toEqual(TARGET);
    expect(s.moveMode).toBeNull();
    expect(s.selectedTargetId).toBeNull();
    expect(s.movePreview).toBeNull();
    expect(s.error).toBeNull();
    expect(s.session.replay.steps.length).toBe(2);
    expect(s.session.replay.steps[1]?.actionKind).toBe("skip_devastating_onslaught");
    expect(s.session.replay.steps[1]?.cost.ap).toBe(0);
    expect(s.session.replay.steps[1]?.action).toMatchObject({ kind: "skip_devastating_onslaught", actorId: "alpha" });
  });

  it("teleport 候选：两个 pad 且传送后落在所选目标 control range 内时生成，并经 store.dispatch 合法提交落位", () => {
    const pads = [
      { id: "padA", position: { x: 10, y: 11 }, radiusIn: 2 },
      { id: "padB", position: { x: 14, y: 11 }, radiusIn: 2 },
    ];
    const targetPos: Point = { x: 13, y: 12.8 };
    const { state, ui } = onslaughtWindow({ targetPos, state: { tp: 2, teleportPads: pads } });
    const candidates = legalActionsFor(state, KT3_PARAMS).filter(
      (a) =>
        a.kind === "onslaught_charge" &&
        a.spec?.kind === "onslaught_charge" &&
        a.spec.teleport === true,
    );
    expect(candidates).toHaveLength(1);
    const teleport = candidates[0]!;
    expect(teleport.actorId).toBe("a1");
    expect(teleport.spec).toMatchObject({ kind: "onslaught_charge", actorId: "a1", targetId: "b1", teleport: true });

    load(ui);
    act(() => {
      store().boardClick(targetPos);
    });
    const selected = viewNow();
    expect(selected.selectedTargetId).toBe("b1");
    expect(selected.moveMode).toBe("onslaught_charge");
    expect(selected.actionBar.moveModes.some((m) => m.kind === "onslaught_charge")).toBe(true);
    const { rerender } = render(<ActionPanel view={selected} />);
    expect(screen.getByTestId("move-mode-onslaught_charge").textContent).toContain("0AP");
    act(() => {
      rerender(<ActionPanel view={viewNow()} />);
    });

    act(() => {
      store().dispatch(teleport);
    });
    const s = store();
    const a1 = s.session.state.operatives.find((op) => op.id === "a1");
    expect(a1?.position).toEqual({ x: 14, y: 11 });
    expect(a1?.teleportedThisActivation).toBe(true);
    expect(s.session.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(s.session.replay.steps.length).toBe(2);
    const step = s.session.replay.steps[1];
    expect(step?.actionKind).toBe("onslaught_charge");
    expect(step?.action).toMatchObject({ kind: "onslaught_charge", actorId: "a1", targetId: "b1", teleport: true });
    expect(s.moveMode).toBeNull();
    expect(s.selectedTargetId).toBeNull();
    expect(s.error).toBeNull();
  });

  it("窗口内点击干员卡（同卡或另一卡）：清空 onslaught 模式/目标/旧预览，不提交，也不渲染孤立模式或原始动作枚举", () => {
    const { ui } = onslaughtWindow();
    load(ui);
    act(() => {
      store().selectOperative("b2");
    });
    expect(store().selectedOperativeId).toBe("b2");
    act(() => {
      store().boardClick(TARGET);
    });
    expect(store().moveMode).toBe("onslaught_charge");
    expect(store().selectedTargetId).toBe("b1");
    expect(store().selectedOperativeId).toBe("b2");
    act(() => {
      store().previewMoveAt(LEGAL_LANDING);
    });
    expect(store().movePreview?.legal).toBe(true);
    const stepsBefore = store().session.replay.steps.length;

    act(() => {
      store().selectOperative("b2");
    });
    let s = store();
    expect(s.selectedOperativeId).toBe("b2");
    expect(s.selectedTargetId).toBeNull();
    expect(s.moveMode).toBeNull();
    expect(s.movePreview).toBeNull();
    expect(s.error).toBeNull();
    expect(s.session.replay.steps.length).toBe(stepsBefore);
    expect(s.session.state.pendingDevastatingOnslaught).toBeDefined();
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    const { rerender } = render(<ActionPanel view={viewNow()} />);
    expect(screen.queryByTestId("move-modes")).toBeNull();
    expect(screen.queryByTestId("move-preview-status")).toBeNull();
    expect(screen.queryByText(/onslaught_charge/)).toBeNull();
    expect(screen.getByTestId("action-skip_devastating_onslaught")).toBeTruthy();

    act(() => {
      store().boardClick(TARGET);
    });
    expect(store().moveMode).toBe("onslaught_charge");
    act(() => {
      store().previewMoveAt(LEGAL_LANDING);
    });
    act(() => {
      rerender(<ActionPanel view={viewNow()} />);
    });
    expect(screen.getByTestId("move-preview-status").textContent).toBe("可移动 (11.50″, 11.00″)");
    act(() => {
      store().selectOperative("a1");
    });
    s = store();
    expect(s.selectedOperativeId).toBe("a1");
    expect(s.selectedTargetId).toBeNull();
    expect(s.moveMode).toBeNull();
    expect(s.movePreview).toBeNull();
    expect(s.error).toBeNull();
    expect(s.session.replay.steps.length).toBe(stepsBefore);
    expect(s.session.state.pendingDevastatingOnslaught).toBeDefined();
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    act(() => {
      rerender(<ActionPanel view={viewNow()} />);
    });
    expect(screen.queryByTestId("move-modes")).toBeNull();
    expect(screen.queryByTestId("move-preview-status")).toBeNull();
    expect(screen.queryByTestId("target-filter")).toBeNull();
    expect(screen.queryByText(/onslaught_charge/)).toBeNull();
    expect(screen.getByTestId("action-skip_devastating_onslaught")).toBeTruthy();
    act(() => {
      store().boardClick(TARGET);
    });
    expect(store().moveMode).toBe("onslaught_charge");
    expect(store().selectedTargetId).toBe("b1");
    expect(store().error).toBeNull();
  });

  it("再次点击 onslaught 模式按钮或点击“取消移动模式”：退出模式并清目标/预览，不提交，之后可重新进入", () => {
    const { ui } = onslaughtWindow();
    load(ui);
    act(() => {
      store().boardClick(TARGET);
    });
    act(() => {
      store().previewMoveAt(LEGAL_LANDING);
    });
    const { rerender } = render(<ActionPanel view={viewNow()} />);
    expect(screen.getByTestId("move-mode-onslaught_charge").getAttribute("data-selected")).toBe("true");
    fireEvent.click(screen.getByTestId("move-mode-onslaught_charge"));
    let s = store();
    expect(s.moveMode).toBeNull();
    expect(s.selectedTargetId).toBeNull();
    expect(s.movePreview).toBeNull();
    expect(s.error).toBeNull();
    expect(s.session.replay.steps.length).toBe(1);
    expect(s.session.state.pendingDevastatingOnslaught).toBeDefined();
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    act(() => {
      rerender(<ActionPanel view={viewNow()} />);
    });
    expect(screen.queryByTestId("move-modes")).toBeNull();
    expect(screen.queryByTestId("move-preview-status")).toBeNull();
    expect(screen.queryByTestId("target-filter")).toBeNull();
    expect(screen.queryByText(/onslaught_charge/)).toBeNull();
    expect(screen.getByTestId("action-skip_devastating_onslaught")).toBeTruthy();

    act(() => {
      store().boardClick(TARGET);
    });
    act(() => {
      store().previewMoveAt(LEGAL_LANDING);
    });
    act(() => {
      rerender(<ActionPanel view={viewNow()} />);
    });
    expect(screen.getByTestId("move-mode-onslaught_charge").getAttribute("data-selected")).toBe("true");
    fireEvent.click(screen.getByTestId("move-mode-cancel"));
    s = store();
    expect(s.moveMode).toBeNull();
    expect(s.selectedTargetId).toBeNull();
    expect(s.movePreview).toBeNull();
    expect(s.error).toBeNull();
    expect(s.session.replay.steps.length).toBe(1);
    expect(s.session.state.pendingDevastatingOnslaught).toBeDefined();
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    act(() => {
      rerender(<ActionPanel view={viewNow()} />);
    });
    expect(screen.queryByTestId("move-modes")).toBeNull();
    expect(screen.queryByTestId("move-preview-status")).toBeNull();
    expect(screen.queryByTestId("target-filter")).toBeNull();
    expect(screen.queryByText(/onslaught_charge/)).toBeNull();
    expect(screen.getByTestId("action-skip_devastating_onslaught")).toBeTruthy();

    act(() => {
      store().boardClick(LEGAL_LANDING);
    });
    expect(operativePosition(store().session.state, "a1")).toEqual(START);
    expect(store().session.replay.steps.length).toBe(1);
    expect(store().session.state.pendingDevastatingOnslaught).toBeDefined();
    act(() => {
      store().boardClick(TARGET);
    });
    expect(store().moveMode).toBe("onslaught_charge");
    expect(store().selectedTargetId).toBe("b1");
    expect(store().error).toBeNull();
  });

  it("直接 selectTarget 切换目标：立即清掉旧落点预览；未为新目标重新预览时提交被拒绝且不误移动", () => {
    const secondTarget: Point = { x: 10, y: 7.5 };
    const { ui } = onslaughtWindow({ secondTargetPos: secondTarget });
    load(ui);
    act(() => {
      store().boardClick(TARGET);
    });
    act(() => {
      store().previewMoveAt(LEGAL_LANDING);
    });
    expect(store().movePreview?.legal).toBe(true);
    const stepsBefore = store().session.replay.steps.length;
    act(() => {
      store().selectTarget("b2");
    });
    let s = store();
    expect(s.selectedTargetId).toBe("b2");
    expect(s.moveMode).toBe("onslaught_charge");
    expect(s.movePreview).toBeNull();
    expect(s.error).toBeNull();
    expect(s.session.replay.steps.length).toBe(stepsBefore);
    act(() => {
      store().commitMovePreview();
    });
    s = store();
    expect(s.error).toBe("当前没有移动落点预览");
    expect(s.moveMode).toBe("onslaught_charge");
    expect(s.selectedTargetId).toBe("b2");
    expect(s.movePreview).toBeNull();
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    expect(s.session.replay.steps.length).toBe(stepsBefore);
    expect(s.session.state.pendingDevastatingOnslaught).toBeDefined();

    const newLanding: Point = { x: 10.2, y: 9.8 };
    act(() => {
      store().previewMoveAt(newLanding);
    });
    expect(store().movePreview?.legal).toBe(true);
    act(() => {
      store().commitMovePreview();
    });
    s = store();
    expect(operativePosition(s.session.state, "a1")).toEqual(newLanding);
    expect(s.session.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(s.session.replay.steps.length).toBe(stepsBefore + 1);
    expect(s.session.replay.steps[s.session.replay.steps.length - 1]?.action).toMatchObject({
      kind: "onslaught_charge",
      actorId: "a1",
      targetId: "b2",
    });
    expect(s.moveMode).toBeNull();
    expect(s.selectedTargetId).toBeNull();
    expect(s.error).toBeNull();
  });

  it("onslaught 模式的预览与提交以响应窗口的 Butcher 为 actor，不受 selectedOperativeId 指向其他干员影响", () => {
    const { ui } = onslaughtWindow();
    load(ui);
    act(() => {
      store().selectOperative("b2");
    });
    act(() => {
      store().boardClick(TARGET);
    });
    expect(store().selectedTargetId).toBe("b1");
    expect(store().selectedOperativeId).toBe("b2");
    expect(store().moveMode).toBe("onslaught_charge");
    act(() => {
      store().previewMoveAt(LEGAL_LANDING);
    });
    const preview = store().movePreview;
    expect(preview?.legal).toBe(true);
    expect(preview?.action?.actorId).toBe("a1");
    expect(preview?.action?.spec).toMatchObject({ kind: "onslaught_charge", actorId: "a1", targetId: "b1" });
    act(() => {
      store().commitMovePreview();
    });
    const s = store();
    expect(operativePosition(s.session.state, "a1")).toEqual(LEGAL_LANDING);
    expect(operativePosition(s.session.state, "b2")).toEqual({ x: 26, y: 20 });
    expect(s.session.replay.steps.length).toBe(2);
    expect(s.session.replay.steps[1]?.actorId).toBe("a1");
    expect(s.session.replay.steps[1]?.action).toMatchObject({ kind: "onslaught_charge", actorId: "a1", targetId: "b1" });
    expect(s.moveMode).toBeNull();
    expect(s.selectedTargetId).toBeNull();
    expect(s.error).toBeNull();
  });

  it("previewMove：无目标、非法目标、缺窗口时分别给出明确非法原因，不生成可执行动作", () => {
    const { state } = onslaughtWindow();
    const point: Point = { x: 11.5, y: 11 };
    const missingTarget = previewMove(state, "a1", "onslaught_charge", point, KT3_PARAMS, null);
    expect(missingTarget.legal).toBe(false);
    expect(missingTarget.action).toBeNull();
    expect(missingTarget.kind).toBe("onslaught_charge");
    expect(missingTarget.reason).toBe("请先选择一个 2″ 内的敌方目标");

    const invalidTarget = previewMove(state, "a1", "onslaught_charge", point, KT3_PARAMS, "b2");
    expect(invalidTarget.legal).toBe(false);
    expect(invalidTarget.action).toBeNull();
    expect(invalidTarget.kind).toBe("onslaught_charge");
    expect(invalidTarget.reason).toBe("所选目标必须是 Devastating Onslaught 的 2″ 内已部署且存活的敌方干员");

    const closedState: GameState = { ...state };
    delete closedState.pendingDevastatingOnslaught;
    const closed = previewMove(closedState, "a1", "onslaught_charge", point, KT3_PARAMS, "b1");
    expect(closed.legal).toBe(false);
    expect(closed.action).toBeNull();
    expect(closed.kind).toBe("onslaught_charge");
    expect(closed.reason).toBe("当前没有 Devastating Onslaught 响应窗口");
  });

  it("窗口内点击 Butcher 或空白不会产生非法动作；进入模式后误点被拒绝，随后仍可合法提交", () => {
    const { ui } = onslaughtWindow();
    load(ui);
    const blank: Point = { x: 9, y: 13 };
    act(() => {
      store().boardClick(blank);
    });
    let s = store();
    expect(s.error).toBeNull();
    expect(s.moveMode).toBeNull();
    expect(s.session.replay.steps.length).toBe(1);
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    expect(s.session.state.pendingDevastatingOnslaught).toBeDefined();

    act(() => {
      store().boardClick(START);
    });
    s = store();
    expect(s.error).toBeNull();
    expect(s.moveMode).toBeNull();
    expect(s.selectedTargetId).toBeNull();
    expect(s.session.replay.steps.length).toBe(1);
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    expect(s.session.state.pendingDevastatingOnslaught).toBeDefined();

    act(() => {
      store().boardClick(TARGET);
    });
    expect(store().moveMode).toBe("onslaught_charge");
    act(() => {
      store().boardClick(blank);
    });
    s = store();
    expect(s.moveMode).toBe("onslaught_charge");
    expect(s.error).not.toBeNull();
    expect(s.session.replay.steps.length).toBe(1);
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    expect(s.session.state.pendingDevastatingOnslaught).toBeDefined();

    act(() => {
      store().boardClick(START);
    });
    s = store();
    expect(s.moveMode).toBe("onslaught_charge");
    expect(s.error).not.toBeNull();
    expect(s.session.replay.steps.length).toBe(1);
    expect(operativePosition(s.session.state, "a1")).toEqual(START);
    expect(s.session.state.pendingDevastatingOnslaught).toBeDefined();

    act(() => {
      store().boardClick(LEGAL_LANDING);
    });
    s = store();
    expect(s.error).toBeNull();
    expect(operativePosition(s.session.state, "a1")).toEqual(LEGAL_LANDING);
    expect(s.session.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(s.session.replay.steps.length).toBe(2);
    expect(s.session.replay.steps[1]?.actionKind).toBe("onslaught_charge");
    expect(s.moveMode).toBeNull();
    expect(s.selectedTargetId).toBeNull();
  });

  it("MOBILE：可从敌方 control range 内开始冲锋（起点位于目标 3″ 内），真实预览并提交合法落点", () => {
    const targetPos: Point = { x: 12.5, y: 11 };
    const { state, ui } = onslaughtWindow({
      targetPos,
      butcher: { chapterTactics: ["mobile"] },
    });
    const candidates = legalActionsFor(state, KT3_PARAMS).filter((a) => a.kind === "onslaught_charge");
    expect(candidates.length).toBeGreaterThan(0);
    load(ui);
    act(() => {
      store().boardClick(targetPos);
    });
    expect(store().moveMode).toBe("onslaught_charge");
    expect(store().selectedTargetId).toBe("b1");
    expect(store().error).toBeNull();
    const landing: Point = { x: 11, y: 12.73 };
    act(() => {
      store().previewMoveAt(landing);
    });
    expect(store().movePreview?.legal).toBe(true);
    act(() => {
      store().commitMovePreview();
    });
    const s = store();
    const pos = operativePosition(s.session.state, "a1");
    expect(pos?.x).toBeCloseTo(landing.x, 5);
    expect(pos?.y).toBeCloseTo(landing.y, 5);
    expect(s.session.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(s.error).toBeNull();
    expect(s.session.replay.steps.length).toBe(2);
    expect(s.session.replay.steps[1]?.action).toMatchObject({
      kind: "onslaught_charge",
      actorId: "a1",
      targetId: "b1",
    });
    expect(s.moveMode).toBeNull();
    expect(s.selectedTargetId).toBeNull();
  });

  it("动作说明：onslaught_charge 标明目标/免费 0AP/最多 2″/须停目标 control range；skip 标明放弃", () => {
    const { state } = onslaughtWindow();
    const actions = legalActionsFor(state, KT3_PARAMS);
    const charge = actions.find((a) => a.kind === "onslaught_charge");
    const skip = actions.find((a) => a.kind === "skip_devastating_onslaught");
    expect(charge).toBeDefined();
    expect(skip).toBeDefined();
    const chargeText = describeAction(charge!, state, KT3_PARAMS);
    expect(chargeText).toContain("Devastating Onslaught 冲锋");
    expect(chargeText).toContain("免费 0AP");
    expect(chargeText).toContain("最多 2″");
    expect(chargeText).toContain("须停在所选目标 control range 内");
    expect(chargeText).toContain("b1");
    expect(describeAction(skip!, state, KT3_PARAMS)).toContain("放弃 Devastating Onslaught");
  });
});
