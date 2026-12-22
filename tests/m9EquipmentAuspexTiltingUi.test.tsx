// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { fight } from "../src/engine/actions";
import { commit, findOperative, isObscured } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { d6At } from "../src/engine/rng";
import { appendStep, createReplay } from "../src/engine/replay";
import type { GameState, Operative, ReplayLog, Weapon } from "../src/engine/types";
import { ActionPanel } from "../src/ui/ActionPanel";
import { pendingTeam } from "../src/ui/engineBridge";
import { createInitialUiState, selectView, type UiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";
import { ctx, makeDeployedState, terrain, TEST_BOLTGUN } from "./fixtures";

/** Stage 66 补齐 UI：AUSPEX Shoot 变体与 TILTING SHIELDS 响应窗口。 */

const AOD_KEYWORDS = ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "WARRIOR"];
const LEG_KEYWORDS = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"];

const BLADE: Weapon = {
  id: "blade",
  name: "Blade",
  kind: "melee",
  atk: 3,
  hit: 3,
  dmgNormal: 3,
  dmgCrit: 4,
  rangeIn: null,
  rules: [],
};

const LETHAL_BLADE: Weapon = {
  ...BLADE,
  id: "lethal_blade",
  name: "Lethal blade",
  rules: [{ type: "lethal", x: 5 }],
};

function patch(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
}

function findSeed(pred: (seed: string) => boolean): string {
  for (let i = 0; i < 300_000; i++) {
    const seed = `stage66-ui-${i}`;
    if (pred(seed)) return seed;
  }
  throw new Error("找不到满足条件的种子");
}

function uiWithState(state: GameState, replay?: ReplayLog): UiState {
  const base = createInitialUiState("stage66-aod-eq-ui");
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

function tiltingWindow(): { state: GameState; replay: ReplayLog } {
  const seed = findSeed((s) => d6At(s, 3) === 5 && d6At(s, 4) === 5 && d6At(s, 5) === 1);
  const base = makeDeployedState({
    cp: { alpha: 0, beta: 0 },
    equipment: { alpha: ["tilting_shields"], beta: [] },
    rng: { seed, drawn: 0 },
  });
  const initial = patch(base, {
    a1: {
      keywords: [...AOD_KEYWORDS],
      weapons: [BLADE],
      position: { x: 4, y: 2 },
      woundsCurrent: 40,
      woundsMax: 40,
    },
    b1: {
      keywords: [...LEG_KEYWORDS],
      weapons: [LETHAL_BLADE],
      position: { x: 6, y: 2 },
      woundsCurrent: 40,
      woundsMax: 40,
    },
  });
  const first = commit(initial, fight("a1", "b1", KT3_PARAMS, "ui:fight"), ctx);
  if (!first.ok || !first.state.pendingTiltingShields) throw new Error("应停在 TILTING SHIELDS 窗口");
  const replay = appendStep(createReplay(initial.rng.seed, initial.edition), first.step);
  return { state: first.state, replay };
}

function auspexState(): { state: GameState; replay: ReplayLog } {
  const wall = terrain("far_wall", "heavy", [
    { x: 7, y: 7 },
    { x: 7.4, y: 7 },
    { x: 7.4, y: 13 },
    { x: 7, y: 13 },
  ]);
  const base = makeDeployedState({
    cp: { alpha: 0, beta: 0 },
    terrain: [wall],
    equipment: { alpha: ["auspex"], beta: [] },
    rng: { seed: "stage66-ui-auspex", drawn: 0 },
  });
  const state = patch(base, {
    a1: {
      keywords: [...AOD_KEYWORDS],
      weapons: [TEST_BOLTGUN],
      position: { x: 4, y: 10 },
      woundsCurrent: 20,
      woundsMax: 20,
    },
    b1: {
      keywords: [...LEG_KEYWORDS],
      position: { x: 10, y: 10 },
      woundsCurrent: 20,
      woundsMax: 20,
      order: "engage",
    },
    b2: { woundsCurrent: 0 },
  });
  return { state, replay: createReplay(state.rng.seed, state.edition) };
}

afterEach(() => {
  cleanup();
});

describe("Stage 66 AUSPEX / TILTING SHIELDS UI（jsdom）", () => {
  it("TILTING SHIELDS 窗口显示使用/放弃按钮（免费）；点击使用后关闭窗口、写使用记录并继续结算", () => {
    const { state, replay } = tiltingWindow();
    const ui = uiWithState(state, replay);
    act(() => {
      useGameStore.setState(ui);
    });
    const view = selectView(ui);
    expect(pendingTeam(state)).toBe("alpha");
    expect([...new Set(view.legalActions.map((a) => a.kind))].sort()).toEqual([
      "decline_tilting_shields",
      "use_tilting_shields",
    ]);
    expect(view.phase.subtitle).toContain("TILTING SHIELDS");
    expect(view.phase.subtitle).toContain("重掷前");
    const ploySection = view.actionBar.sections.find((s) => s.id === "ploy");
    expect(ploySection).toBeDefined();
    const useOption = ploySection!.options.find((o) => o.kind === "use_tilting_shields")!;
    expect(useOption.costText).toBe("免费");
    expect(useOption.label).toContain("TILTING SHIELDS");
    const declineOption = ploySection!.options.find((o) => o.kind === "decline_tilting_shields")!;
    expect(declineOption.label).toContain("放弃 TILTING SHIELDS");

    render(<ActionPanel view={view} />);
    fireEvent.click(screen.getByTestId("action-use_tilting_shields"));

    const after = useGameStore.getState();
    expect(after.error).toBeNull();
    expect(after.session.state.pendingTiltingShields).toBeUndefined();
    expect(after.session.state.equipmentUsedThisTp).toEqual({ alpha: ["tilting_shields"], beta: [] });
    expect(after.session.replay.steps.map((s) => s.actionKind)).toEqual(["fight", "use_tilting_shields"]);
  });

  it("TILTING SHIELDS 点击放弃：不写使用记录，窗口关闭并继续结算", () => {
    const { state, replay } = tiltingWindow();
    const ui = uiWithState(state, replay);
    act(() => {
      useGameStore.setState(ui);
    });
    render(<ActionPanel view={selectView(ui)} />);
    fireEvent.click(screen.getByTestId("action-decline_tilting_shields"));
    const after = useGameStore.getState();
    expect(after.error).toBeNull();
    expect(after.session.state.pendingTiltingShields).toBeUndefined();
    expect("equipmentUsedThisTp" in after.session.state).toBe(false);
    expect(after.session.replay.steps.map((s) => s.actionKind)).toEqual([
      "fight",
      "decline_tilting_shields",
    ]);
  });

  it("AUSPEX：AOD 干员装备后出现的 Shoot 变体带 AUSPEX 标签；点击后生效并写入使用记录", () => {
    const { state, replay } = auspexState();
    const ui = uiWithState(state, replay);
    act(() => {
      useGameStore.setState(ui);
    });
    const view = selectView(ui);
    expect(isObscured(state, findOperative(state, "a1")!, findOperative(state, "b1")!, KT3_PARAMS)).toBe(true);
    const auspexActions = view.legalActions.filter(
      (a) => a.kind === "shoot" && a.spec?.kind === "shoot" && a.spec.auspex === true,
    );
    expect(auspexActions).toHaveLength(1);
    const attackSection = view.actionBar.sections.find((s) => s.id === "attack")!;
    const auspexOption = attackSection.options.find((o) => o.kind === "shoot" && o.label.includes("AUSPEX"))!;
    expect(auspexOption).toBeDefined();
    expect(auspexOption.costText).toBe("1AP");

    render(<ActionPanel view={view} />);
    const buttons = screen
      .getAllByTestId("action-shoot")
      .filter((b) => (b.textContent ?? "").includes("AUSPEX"));
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]!);

    const after = useGameStore.getState();
    expect(after.error).toBeNull();
    expect(after.session.state.auspexEffect).toEqual({ team: "alpha", operativeId: "a1" });
    expect(after.session.state.equipmentUsedThisTp).toEqual({ alpha: ["auspex"], beta: [] });
    expect(after.session.replay.steps.map((s) => s.actionKind)).toEqual(["shoot"]);
  });
});
