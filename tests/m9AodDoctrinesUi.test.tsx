// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { KT3_PARAMS } from "../src/engine/params";
import { createReplay } from "../src/engine/replay";
import type { GameState, Operative } from "../src/engine/types";
import { ActionPanel } from "../src/ui/ActionPanel";
import { createInitialUiState, selectView, type UiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";
import { makeDeployedState } from "./fixtures";

const AOD_KEYWORDS = ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "WARRIOR"];

function aodStrategyState(): GameState {
  const base = makeDeployedState({
    subPhase: "strategy",
    strategyStep: "gambits",
    activeOperativeId: null,
    activeTeam: "alpha",
    initiative: "beta",
    initiativeDecider: null,
    cp: { alpha: 2, beta: 2 },
  });
  const patches: Record<string, Partial<Operative>> = {
    a1: { keywords: [...AOD_KEYWORDS], chapterTactics: ["aggressive", "hardy"] },
    a2: { keywords: [...AOD_KEYWORDS], chapterTactics: ["aggressive", "hardy"] },
  };
  return {
    ...base,
    operatives: base.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
}

function uiWithState(state: GameState): UiState {
  const base = createInitialUiState("stage64-doctrine-ui");
  return {
    ...base,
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

afterEach(() => {
  cleanup();
});

describe("Stage 64 AOD Doctrine UI（jsdom，§70）", () => {
  it("Strategy 轮次显示 COMBAT DOCTRINE 三种 Doctrine 变体；点击 Devastator 扣 1CP 并写 combatDoctrine", () => {
    const state = aodStrategyState();
    const ui = uiWithState(state);
    act(() => {
      useGameStore.setState(ui);
    });
    render(<ActionPanel view={selectView(ui)} />);

    const gambits = screen.getAllByTestId("action-strategic_gambit");
    expect(gambits.some((b) => b.textContent?.includes("ADAPTIVE TACTICS"))).toBe(true);
    const devastator = gambits.find((b) => (b.textContent ?? "").includes("Devastator Doctrine"));
    expect(devastator).toBeDefined();
    expect(devastator!.textContent).toContain("COMBAT DOCTRINE");
    expect(devastator!.textContent).toContain("1CP");
    fireEvent.click(devastator!);

    const after = useGameStore.getState();
    expect(after.error).toBeNull();
    expect(after.session.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(after.session.state.gambitsUsed).toEqual({ alpha: ["combat_doctrine"], beta: [] });
    expect(after.session.state.combatDoctrine).toEqual({ alpha: "devastator" });
    expect(after.session.replay.steps).toHaveLength(1);
    expect(after.session.replay.steps[0]!.action).toMatchObject({
      kind: "strategic_gambit",
      ployId: "combat_doctrine",
      doctrine: "devastator",
    });
  });
});
