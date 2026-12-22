// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { KT3_PARAMS } from "../src/engine/params";
import { createReplay } from "../src/engine/replay";
import type { GameState, Operative, Weapon } from "../src/engine/types";
import { ActionPanel } from "../src/ui/ActionPanel";
import { createInitialUiState, selectView, type UiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";
import { makeDeployedState } from "./fixtures";

/** Stage 60（§65）UI：Charge 后的 ANGEL OF DEATH 干员显示 SHOCK ASSAULT 的 Fight 变体按钮并可点击。 */

const AOD_KEYWORDS = ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "WARRIOR"];
const POWER_MAUL: Weapon = {
  id: "power_maul",
  name: "Power maul",
  kind: "melee",
  atk: 4,
  hit: 3,
  dmgNormal: 4,
  dmgCrit: 5,
  rangeIn: null,
  rules: [],
};
const BLADE: Weapon = {
  id: "blade",
  name: "Blade",
  kind: "melee",
  atk: 2,
  hit: 3,
  dmgNormal: 3,
  dmgCrit: 4,
  rangeIn: null,
  rules: [],
};

function shockUiState(): GameState {
  const base = makeDeployedState({ cp: { alpha: 2, beta: 2 } });
  const patches: Record<string, Partial<Operative>> = {
    a1: {
      keywords: [...AOD_KEYWORDS],
      position: { x: 4, y: 2 },
      weapons: [POWER_MAUL],
      actionsUsed: new Set(["charge"]),
      aplSpent: 1,
    },
    b1: {
      position: { x: 6, y: 2 },
      woundsCurrent: 20,
      woundsMax: 20,
      weapons: [BLADE],
    },
  };
  return {
    ...base,
    operatives: base.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
}

function uiWithState(state: GameState): UiState {
  const base = createInitialUiState("stage60-aod-ploy-ui");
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

describe("Stage 60 Shock Assault UI（jsdom，§65）", () => {
  it("Charge 后显示 1AP + 1CP 的 SHOCK ASSAULT 近战变体，点击后扣 CP 并写 firefightPloysUsed", () => {
    const state = shockUiState();
    const ui = uiWithState(state);
    act(() => {
      useGameStore.setState(ui);
    });
    render(<ActionPanel view={selectView(ui)} />);

    const fights = screen.getAllByTestId("action-fight");
    const shock = fights.find((b) => (b.textContent ?? "").includes("SHOCK ASSAULT"));
    expect(shock).toBeDefined();
    expect(shock!.textContent).toContain("1AP + 1CP");
    fireEvent.click(shock!);

    const after = useGameStore.getState();
    expect(after.error).toBeNull();
    expect(after.session.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(after.session.state.firefightPloysUsed).toEqual({
      alpha: ["shock_assault"],
      beta: [],
    });
    expect(after.session.state.cpLedger[0]).toMatchObject({
      team: "alpha",
      delta: -1,
      reason: "firefight_ploy",
    });
    expect(after.session.replay.steps).toHaveLength(1);
    expect(after.session.replay.steps[0]!.action).toMatchObject({
      kind: "fight",
      shockAssault: true,
    });
  });
});
