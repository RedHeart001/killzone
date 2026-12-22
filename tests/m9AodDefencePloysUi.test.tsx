// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { passCommandReroll, shoot } from "../src/engine/actions";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay } from "../src/engine/replay";
import { commit } from "../src/engine/engine";
import type { GameState, Operative, ReplayLog } from "../src/engine/types";
import { ActionPanel } from "../src/ui/ActionPanel";
import { createInitialUiState, selectView, type UiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";
import { ctx, makeDeployedState } from "./fixtures";

/** Stage 63（§69）UI：AOD 防御骰窗口显示 TRANSHUMAN PHYSIOLOGY 按钮，点击后扣 CP 并写已用记录。 */

const AOD_KEYWORDS = ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "WARRIOR"];

function patch(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
}

function defenceWindow(): { state: GameState; replay: ReplayLog } {
  const action = shoot("a1", "b1", KT3_PARAMS, "shoot:stage63-ui");
  for (let i = 0; i < 400; i++) {
    const initial = patch(
      makeDeployedState({
        cp: { alpha: 2, beta: 2 },
        rng: { seed: `stage63-ui-${i}`, drawn: 0 },
      }),
      {
        b1: { keywords: [...AOD_KEYWORDS], woundsCurrent: 30, woundsMax: 30 },
      },
    );
    const first = commit(initial, action, ctx);
    if (!first.ok) continue;
    const replay = appendStep(createReplay(initial.rng.seed, initial.edition), first.step);
    let state = first.state;
    if (state.pendingRollWindow?.kind === "shoot_attack") {
      const p = commit(state, passCommandReroll("alpha", "ui-pass-alpha"), ctx);
      if (!p.ok) continue;
      appendStep(replay, p.step);
      state = p.state;
    }
    if (state.pendingRollWindow?.kind !== "shoot_defence") continue;
    const pool = state.pendingRollWindow.defencePool;
    if (pool.coverNormals === 0 && pool.dice.some((d) => d.state === "normal" && !d.converted)) {
      return { state, replay };
    }
  }
  throw new Error("找不到防御骰窗口种子");
}

function uiWithState(state: GameState, replay: ReplayLog): UiState {
  const base = createInitialUiState("stage63-aod-def-ui");
  return {
    ...base,
    session: { state, replay, params: KT3_PARAMS, seed: state.rng.seed },
    error: null,
    notice: null,
  };
}

afterEach(() => {
  cleanup();
});

describe("Stage 63 TRANSHUMAN PHYSIOLOGY UI（jsdom，§69）", () => {
  it("防御骰窗口显示 1CP 的 TRANSHUMAN PHYSIOLOGY 按钮；点击后扣 CP、写 firefightPloysUsed 并转换骰子", () => {
    const { state, replay } = defenceWindow();
    const ui = uiWithState(state, replay);
    act(() => {
      useGameStore.setState(ui);
    });
    render(<ActionPanel view={selectView(ui)} />);

    const buttons = screen.getAllByTestId("action-firefight_ploy");
    const trans = buttons.find((b) => (b.textContent ?? "").includes("TRANSHUMAN PHYSIOLOGY"));
    expect(trans).toBeDefined();
    expect(trans!.textContent).toContain("1CP");
    fireEvent.click(trans!);

    const after = useGameStore.getState();
    expect(after.error).toBeNull();
    expect(after.session.state.cp).toEqual({ alpha: 2, beta: 1 });
    expect(after.session.state.firefightPloysUsed).toEqual({
      alpha: [],
      beta: ["transhuman_physiology"],
    });
    expect(after.session.state.cpLedger[0]).toMatchObject({
      team: "beta",
      delta: -1,
      reason: "firefight_ploy",
    });
    const win = after.session.state.pendingRollWindow;
    expect(win?.kind).toBe("shoot_defence");
    if (win && win.kind === "shoot_defence") {
      expect(win.defencePool.dice.some((d) => d.converted === true)).toBe(true);
    }
  });
});
