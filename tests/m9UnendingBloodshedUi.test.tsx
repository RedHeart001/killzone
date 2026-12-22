// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { resolveFight } from "../src/engine/combat";
import { KT3_PARAMS } from "../src/engine/params";
import { createReplay } from "../src/engine/replay";
import type { GameState, Operative, Weapon } from "../src/engine/types";
import { ActionPanel } from "../src/ui/ActionPanel";
import {
  createInitialUiState,
  selectView,
  type UiState,
} from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";
import { makeDeployedState } from "./fixtures";

/**
 * Stage 59（§64）UI：Unending Bloodshed 响应窗口显示 normal 反击与放弃按钮；
 * 点击后经统一 Action 入口扣除 1CP、写台账/已用并移除失能者。
 */

const KHORNE_BLADE: Weapon = {
  id: "khorne_blade",
  name: "Khorne blade",
  kind: "melee",
  atk: 3,
  hit: 3,
  dmgNormal: 2,
  dmgCrit: 3,
  rangeIn: null,
  rules: [],
};

const BRUTAL_HAMMER: Weapon = {
  id: "brutal_hammer",
  name: "Brutal hammer",
  kind: "melee",
  atk: 2,
  hit: 3,
  dmgNormal: 3,
  dmgCrit: 6,
  rangeIn: null,
  rules: [{ type: "brutal" }],
};

function scripted(...batches: number[][]) {
  let call = 0;
  return (count: number): number[] => batches[call++]!;
}

function pendingUiState(): GameState {
  const base = makeDeployedState({ cp: { alpha: 2, beta: 2 } });
  const patches: Record<string, Partial<Operative>> = {
    a1: {
      keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "KHORNE"],
      woundsCurrent: 5,
      weapons: [KHORNE_BLADE],
    },
    b1: {
      position: { x: 6, y: 2 },
      woundsCurrent: 60,
      woundsMax: 60,
      weapons: [BRUTAL_HAMMER],
    },
  };
  const state: GameState = {
    ...base,
    operatives: base.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
  resolveFight(
    state,
    "a1",
    "b1",
    KHORNE_BLADE,
    BRUTAL_HAMMER,
    KT3_PARAMS,
    scripted([4, 4, 4], [6, 6]),
    { pauseForUnendingBloodshed: true },
  );
  return state;
}

function uiWithState(state: GameState): UiState {
  const base = createInitialUiState("stage59-unending-ui");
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

describe("Stage 59 Unending Bloodshed UI（jsdom，§64）", () => {
  it("响应窗口提供 normal success 与放弃按钮，点击火拼 ploy 扣 1CP 并写记录/移除失能者", () => {
    const state = pendingUiState();
    const ui = uiWithState(state);
    act(() => {
      useGameStore.setState(ui);
    });
    render(<ActionPanel view={selectView(ui)} />);

    const ployButtons = screen.getAllByTestId("action-firefight_ploy");
    expect(ployButtons).toHaveLength(1);
    expect(ployButtons[0]!.textContent).toContain("UNENDING BLOODSHED");
    expect(ployButtons[0]!.textContent).toContain("normal success");
    expect(ployButtons[0]!.textContent).toContain(`${KT3_PARAMS.ployCostCp}CP`);
    const skip = screen.getAllByTestId("action-skip_unending_bloodshed");
    expect(skip).toHaveLength(1);
    expect(skip[0]!.textContent).toContain("免费");

    fireEvent.click(ployButtons[0]!);
    const after = useGameStore.getState();
    expect(after.error).toBeNull();
    expect(after.session.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(after.session.state.firefightPloysUsed).toEqual({
      alpha: ["unending_bloodshed"],
      beta: [],
    });
    expect(after.session.state.casualties).toEqual(["a1"]);
    expect("pendingUnendingBloodshed" in after.session.state).toBe(false);
    expect(after.session.replay.steps).toHaveLength(1);
    expect(after.session.replay.steps[0]!.actionKind).toBe("firefight_ploy");
    expect(after.log.at(-1)?.text ?? "").toContain("UNENDING BLOODSHED");
  });

  it("点击放弃按钮不扣 CP、不写 firefightPloysUsed，移除失能者并交接", () => {
    const state = pendingUiState();
    const ui = uiWithState(state);
    act(() => {
      useGameStore.setState(ui);
    });
    render(<ActionPanel view={selectView(ui)} />);

    fireEvent.click(screen.getByTestId("action-skip_unending_bloodshed"));
    const after = useGameStore.getState();
    expect(after.error).toBeNull();
    expect(after.session.state.cp).toEqual({ alpha: 2, beta: 2 });
    expect("firefightPloysUsed" in after.session.state).toBe(false);
    expect(after.session.state.casualties).toEqual(["a1"]);
    expect(after.session.state.activeTeam).toBe("beta");
    expect("pendingUnendingBloodshed" in after.session.state).toBe(false);
  });
});
