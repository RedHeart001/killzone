// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GameShell as Page } from "../src/ui/GameShell";
import {
  createInitialUiState,
  exportSnapshotText,
  importSnapshotText,
  toggleGameEquipment,
} from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";

/**
 * Stage 66 补齐：战前 Faction Equipment 选择 UI（jsdom）
 * - 只在 Angels of Death 一侧显示；只列已接入装备；点「新开一局」写入 state.equipment；
 * - 切换队伍后隐藏且新局不带不匹配装备；导入快照回填选择。
 */

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement["getContext"];
  if (typeof window.PointerEvent === "undefined") {
    class PointerEventPolyfill extends MouseEvent {
      readonly pointerId: number;
      readonly pointerType: string;
      constructor(type: string, params: PointerEventInit = {}) {
        super(type, params);
        this.pointerId = params.pointerId ?? 0;
        this.pointerType = params.pointerType ?? "mouse";
      }
    }
    window.PointerEvent = PointerEventPolyfill as unknown as typeof PointerEvent;
  }
});

beforeEach(() => {
  act(() => {
    useGameStore.setState(createInitialUiState("stage66-equipment-ui"));
  });
});

afterEach(() => {
  cleanup();
});

describe("Stage 66 装备选择 UI（jsdom）", () => {
  it("仅 AOD 一侧显示 4 项已接入装备；勾选只改草稿，点新开一局写入 state.equipment", () => {
    render(<Page />);
    expect(screen.queryByTestId("equipment-picker")).toBeNull();
    expect(screen.queryByTestId("equipment-status")).toBeNull();

    fireEvent.change(screen.getByTestId("alpha-team-select"), {
      target: { value: "angels_of_death" },
    });
    expect(screen.getByTestId("equipment-picker")).toBeDefined();
    expect(screen.getByTestId("alpha-equipment")).toBeDefined();
    expect(screen.queryByTestId("beta-equipment")).toBeNull();
    for (const id of ["purity_seals", "chapter_reliquaries", "auspex", "tilting_shields"]) {
      expect(screen.getByTestId(`alpha-equipment-${id}`)).toBeDefined();
    }
    const sessionBefore = useGameStore.getState().session;

    fireEvent.click(screen.getByTestId("alpha-equipment-purity_seals"));
    fireEvent.click(screen.getByTestId("alpha-equipment-auspex"));
    let state = useGameStore.getState();
    expect(state.alphaEquipment).toEqual(["purity_seals", "auspex"]);
    expect(state.session).toBe(sessionBefore);
    expect(state.error).toBeNull();
    expect(state.log.at(-1)?.text).toBe("切换装备");
    expect(screen.getByTestId("equipment-status").textContent).toContain("PURITY SEALS、AUSPEX");
    expect(screen.getByTestId("equipment-status").textContent).toContain("新开一局");

    fireEvent.click(screen.getByTestId("new-game-btn"));
    state = useGameStore.getState();
    expect(state.error).toBeNull();
    expect(state.session.state.equipment).toEqual({
      alpha: ["purity_seals", "auspex"],
      beta: [],
    });
    expect(state.alphaEquipment).toEqual(["purity_seals", "auspex"]);
    // 再次打开保持勾选
    expect((screen.getByTestId("alpha-equipment-auspex") as HTMLInputElement).checked).toBe(true);
  });

  it("切换回 Legionaries 隐藏选择器且新局不带装备；草稿保留，切回 AOD 仍勾选", () => {
    render(<Page />);
    fireEvent.change(screen.getByTestId("alpha-team-select"), {
      target: { value: "angels_of_death" },
    });
    fireEvent.click(screen.getByTestId("alpha-equipment-tilting_shields"));
    fireEvent.change(screen.getByTestId("alpha-team-select"), {
      target: { value: "legionaries" },
    });
    expect(screen.queryByTestId("equipment-picker")).toBeNull();
    fireEvent.click(screen.getByTestId("new-game-btn"));
    let state = useGameStore.getState();
    expect("equipment" in state.session.state).toBe(false);
    expect(state.alphaEquipment).toEqual(["tilting_shields"]);

    fireEvent.change(screen.getByTestId("alpha-team-select"), {
      target: { value: "angels_of_death" },
    });
    expect((screen.getByTestId("alpha-equipment-tilting_shields") as HTMLInputElement).checked).toBe(true);
  });

  it("非法装备/上限拒绝；导入快照回填装备选择", () => {
    let state = createInitialUiState("stage66-eq-reject", { alphaTeam: "legionaries" });
    const rejected = toggleGameEquipment(state, "alpha", "auspex");
    expect(rejected.error).not.toBeNull();
    expect(rejected.alphaEquipment).toEqual([]);
    expect(rejected.log.at(-1)?.kind).toBe("error");

    state = createInitialUiState("stage66-eq-snap", {
      alphaTeam: "angels_of_death",
      betaTeam: "legionaries",
      alphaEquipment: ["auspex", "tilting_shields"],
    });
    expect(state.session.state.equipment).toEqual({
      alpha: ["auspex", "tilting_shields"],
      beta: [],
    });
    const text = exportSnapshotText(state).report.snapshotText!;
    const empty = createInitialUiState("stage66-eq-snap");
    expect(empty.alphaEquipment).toEqual([]);
    const imported = importSnapshotText(empty, text);
    expect(imported.error).toBeNull();
    expect(imported.alphaEquipment).toEqual(["auspex", "tilting_shields"]);
    expect(imported.betaEquipment).toEqual([]);
  });
});
