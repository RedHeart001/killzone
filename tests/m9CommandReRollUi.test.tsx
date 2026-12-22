// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { shoot } from "../src/engine/actions";
import { commit } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay } from "../src/engine/replay";
import type { GameState, ReplayLog } from "../src/engine/types";
import { ActionPanel } from "../src/ui/ActionPanel";
import { pendingTeam } from "../src/ui/engineBridge";
import { createInitialUiState, selectView, type UiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";
import { ctx, makeDeployedState } from "./fixtures";

/**
 * Stage 61（§66）UI：Shoot 掷骰窗口在动作面板显示 Command Re-roll 候选（每枚可重掷骰一枚按钮）
 * 与放弃按钮，阶段提示显示掷骰窗口与骰面；点击经统一 Action 入口扣 CP / 关闭窗口并继续结算。
 */

function windowedState(cp: { alpha: number; beta: number }): { state: GameState; replay: ReplayLog } {
  const initial = makeDeployedState({ cp });
  const res = commit(initial, shoot("a1", "b1", KT3_PARAMS), ctx);
  if (!res.ok) throw new Error(`shoot 应合法：${res.detail}`);
  if (res.state.pendingRollWindow?.kind !== "shoot_attack") {
    throw new Error("应停在 shoot_attack 窗口");
  }
  const replay = appendStep(createReplay(initial.rng.seed, initial.edition), res.step);
  return { state: res.state, replay };
}

function uiWithState(state: GameState, replay?: ReplayLog): UiState {
  const base = createInitialUiState("stage61-cr-ui");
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

afterEach(() => {
  cleanup();
});

describe("Stage 61 Command Re-roll UI（jsdom，§66）", () => {
  it("攻击骰窗口：显示每枚可重掷骰的 Command Re-roll 按钮（1CP）与放弃按钮，阶段提示为掷骰响应窗口", () => {
    const { state } = windowedState({ alpha: 2, beta: 0 });
    const window = state.pendingRollWindow;
    if (!window || window.kind !== "shoot_attack") throw new Error("unreachable");
    const rerollable = window.attackPool.dice.filter((d) => !d.rerolled).length;
    const ui = uiWithState(state);
    act(() => {
      useGameStore.setState(ui);
    });
    const view = selectView(ui);
    expect(pendingTeam(state)).toBe("alpha");
    expect([...new Set(view.legalActions.map((a) => a.kind))].sort()).toEqual([
      "command_re_roll",
      "pass_command_reroll",
    ]);
    expect(view.phase.subtitle).toContain("掷骰响应窗口");
    expect(view.phase.subtitle).toContain("Command Re-roll");
    expect(view.phase.subtitle).toContain("攻击骰");
    const ploySection = view.actionBar.sections.find((s) => s.id === "ploy");
    expect(ploySection).toBeDefined();
    expect(ploySection!.options.filter((o) => o.kind === "command_re_roll")).toHaveLength(rerollable);
    expect(ploySection!.options.filter((o) => o.kind === "pass_command_reroll")).toHaveLength(1);
    const crOption = ploySection!.options.find((o) => o.kind === "command_re_roll")!;
    expect(crOption.costText).toBe("1CP");
    expect(crOption.label).toContain("Command Re-roll");
    expect(crOption.label).toContain("攻击骰");
    const passOption = ploySection!.options.find((o) => o.kind === "pass_command_reroll")!;
    expect(passOption.costText).toBe("免费");
    expect(passOption.label).toContain("放弃 Command Re-roll");

    render(<ActionPanel view={view} />);
    expect(screen.getAllByTestId("action-command_re_roll")).toHaveLength(rerollable);
    expect(screen.getAllByTestId("action-pass_command_reroll")).toHaveLength(1);
  });

  it("点击 Command Re-roll：扣 1CP、写 command_re_roll 台账、窗口自动关闭后继续结算（不再显示窗口按钮）", () => {
    const { state, replay } = windowedState({ alpha: 1, beta: 0 });
    const ui = uiWithState(state, replay);
    act(() => {
      useGameStore.setState(ui);
    });
    render(<ActionPanel view={selectView(ui)} />);
    const buttons = screen.getAllByTestId("action-command_re_roll");
    expect(buttons.length).toBeGreaterThan(0);
    fireEvent.click(buttons[0]!);

    const after = useGameStore.getState();
    expect(after.error).toBeNull();
    expect(after.session.state.pendingRollWindow).toBeUndefined();
    expect(after.session.state.cp).toEqual({ alpha: 0, beta: 0 });
    expect(after.session.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "command_re_roll" },
    ]);
    expect(after.session.state.firefightPloysUsed).toBeUndefined();
    expect(after.session.replay.steps.map((s) => s.actionKind)).toEqual([
      "shoot",
      "command_re_roll",
    ]);
  });

  it("点击放弃：不扣 CP、窗口关闭并继续原动作结算", () => {
    const { state, replay } = windowedState({ alpha: 2, beta: 0 });
    const ui = uiWithState(state, replay);
    act(() => {
      useGameStore.setState(ui);
    });
    render(<ActionPanel view={selectView(ui)} />);
    fireEvent.click(screen.getByTestId("action-pass_command_reroll"));

    const after = useGameStore.getState();
    expect(after.error).toBeNull();
    expect(after.session.state.pendingRollWindow).toBeUndefined();
    expect(after.session.state.cp).toEqual({ alpha: 2, beta: 0 });
    expect(after.session.state.cpLedger).toEqual([]);
    expect(after.session.replay.steps.map((s) => s.actionKind)).toEqual([
      "shoot",
      "pass_command_reroll",
    ]);
  });
});
