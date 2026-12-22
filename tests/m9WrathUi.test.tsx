// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { counteract, reposition } from "../src/engine/actions";
import { commit } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay } from "../src/engine/replay";
import type { ActionKind, GameState, Operative, ReplayLog } from "../src/engine/types";
import { ActionPanel } from "../src/ui/ActionPanel";
import { createInitialUiState, selectView, type UiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";
import { ctx, makeDeployedState } from "./fixtures";

/** Stage 65（§71）UI：反制首动作后显示 Wrath of Vengeance 窗口按钮，点击扣 1CP 并授予额外动作。 */

const AOD_KEYWORDS = ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "WARRIOR"];

function readyOps(state: GameState): Operative[] {
  return state.operatives.map((o) => ({
    ...o,
    deployed: true,
    order: "engage" as const,
    activationState: "ready" as const,
    activationStarted: false,
    aplSpent: 0,
    actionsUsed: new Set<ActionKind>(),
    counteractedThisTp: false,
    counteractAnyOrder: false,
  }));
}

function pendingWrathState(): { state: GameState; replay: ReplayLog } {
  const base = makeDeployedState({ activeTeam: "alpha", activeOperativeId: null });
  const initial: GameState = {
    ...base,
    operatives: readyOps(base).map((o) => {
      const patched = o.id === "a1" ? { ...o, keywords: [...AOD_KEYWORDS] } : o;
      return o.team === "alpha"
        ? { ...patched, activationState: "expended" as const, order: "engage" as const }
        : patched;
    }),
  };
  const replay = createReplay(initial.rng.seed, initial.edition);
  const c = commit(initial, counteract("a1"), ctx);
  if (!c.ok) throw new Error(c.detail);
  appendStep(replay, c.step);
  const r = commit(c.state, reposition("a1", { x: 5.5, y: 2 }, KT3_PARAMS), ctx);
  if (!r.ok) throw new Error(r.detail);
  appendStep(replay, r.step);
  return { state: r.state, replay };
}

function uiWithState(state: GameState, replay: ReplayLog): UiState {
  const base = createInitialUiState("stage65-wrath-ui");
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

describe("Stage 65 Wrath of Vengeance UI（jsdom，§71）", () => {
  it("反制首动作后显示 1CP 的 WRATH OF VENGEANCE 与免费放弃按钮；点击后扣 CP 并授予额外动作", () => {
    const { state, replay } = pendingWrathState();
    const ui = uiWithState(state, replay);
    act(() => {
      useGameStore.setState(ui);
    });
    render(<ActionPanel view={selectView(ui)} />);

    const use = screen.getByTestId("action-firefight_ploy");
    expect(use.textContent).toContain("WRATH OF VENGEANCE");
    expect(use.textContent).toContain("1CP");
    expect(screen.getByTestId("action-skip_wrath_of_vengeance")).toBeTruthy();
    fireEvent.click(use);

    const after = useGameStore.getState();
    expect(after.error).toBeNull();
    expect(after.session.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(after.session.state.firefightPloysUsed).toEqual({
      alpha: ["wrath_of_vengeance"],
      beta: [],
    });
    expect(after.session.state.pendingWrathOfVengeance).toBeUndefined();
    expect(after.session.state.wrathExtraAction).toEqual({
      team: "alpha",
      operativeId: "a1",
      firstActionKind: "reposition",
    });
  });
});
