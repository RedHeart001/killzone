// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { stateHash } from "../src/engine/canonical";
import { KT3_PARAMS } from "../src/engine/params";
import { createReplay } from "../src/engine/replay";
import type { GameState } from "../src/engine/types";
import { ActionPanel } from "../src/ui/ActionPanel";
import {
  createInitialUiState,
  selectView,
  type UiState,
} from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";
import { makeDeployedState } from "./fixtures";

/**
 * Stage 51（§56）：Ploy 按钮（React 组件层，jsdom）。
 *
 * - Strategy gambit 轮次显示「使用 Ploy」分组与已登记策略 ploy，点击后经
 *   ActionPanel → gameStore.dispatch → gameController → engineBridge.applyAction 扣 CP/记回放；
 * - Firefight 子阶段显示双方 firefight ploy 按钮（未接入效果显式标注），点击后写
 *   `firefightPloysUsed` 并扣 CP。
 */

function uiWithState(state: GameState): UiState {
  const base = createInitialUiState("stage51-ploy-ui");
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

describe("Stage 51 Ploy 按钮（jsdom，§56）", () => {
  it("Strategy gambit：点击 FICKLE FATES 按钮扣 1CP、写入 gambitsUsed 与回放", () => {
    const state = makeDeployedState({
      subPhase: "strategy",
      strategyStep: "gambits",
      activeOperativeId: null,
      activeTeam: "alpha",
      initiative: "beta",
      initiativeDecider: null,
      cp: { alpha: 2, beta: 2 },
    });
    const ui = uiWithState(state);
    act(() => {
      useGameStore.setState(ui);
    });
    render(<ActionPanel view={selectView(ui)} />);

    expect(screen.getByTestId("action-pass_gambit")).toBeTruthy();
    const buttons = screen.getAllByTestId("action-strategic_gambit");
    expect(buttons).toHaveLength(4);
    const fickle = buttons.find((b) => b.textContent?.includes("FICKLE FATES"));
    expect(fickle).toBeDefined();
    expect(buttons.some((b) => b.textContent?.includes("效果未接入"))).toBe(false);
    expect(fickle!.textContent).toContain(`${KT3_PARAMS.ployCostCp}CP`);

    const beforeHash = stateHash(state);
    fireEvent.click(fickle!);
    const after = useGameStore.getState();
    expect(after.error).toBeNull();
    expect(after.session.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(after.session.state.gambitsUsed).toEqual({ alpha: ["fickle_fates"], beta: [] });
    expect(after.session.state.activeTeam).toBe("beta");
    expect(after.session.replay.steps).toHaveLength(1);
    expect(after.session.replay.steps[0]!.actionKind).toBe("strategic_gambit");
    expect(stateHash(after.session.state)).not.toBe(beforeHash);
  });

  it("Firefight：点击 Alpha 的 UNENDING BLOODSHED 按钮扣 CP 并写 firefightPloysUsed", () => {
    const state = makeDeployedState({ cp: { alpha: 2, beta: 2 } });
    const ui = uiWithState(state);
    act(() => {
      useGameStore.setState(ui);
    });
    render(<ActionPanel view={selectView(ui)} />);

    const buttons = screen.getAllByTestId("action-firefight_ploy");
    // 默认夹具不带 TZEENTCH / SLAANESH / NURGLE 且当前激活 a1 无对应关键词：
    // Stage 58 后 Malignant Aura 只作为 Shoot 变体出现，独立 ploy 仅剩双方各 1 条框架占位。
    expect(buttons).toHaveLength(2);
    const target = buttons.find(
      (b) =>
        b.textContent?.includes("Alpha") &&
        b.textContent?.includes("UNENDING BLOODSHED"),
    );
    expect(target).toBeDefined();

    fireEvent.click(target!);
    const after = useGameStore.getState();
    expect(after.error).toBeNull();
    expect(after.session.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(after.session.state.firefightPloysUsed).toEqual({
      alpha: ["unending_bloodshed"],
      beta: [],
    });
    expect(after.session.replay.steps).toHaveLength(1);
    expect(after.session.replay.steps[0]!.actionKind).toBe("firefight_ploy");
    expect(after.log.at(-1)?.text ?? "").toContain("UNENDING BLOODSHED");
  });
});
