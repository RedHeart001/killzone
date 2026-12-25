// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GameShell as Page } from "../src/ui/GameShell";
import {
  createInitialUiState,
  exportSnapshotText,
} from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";

/**
 * Stage 67 §73 UI（jsdom）：Chapter Veteran 额外战规选择器（仅含 Chapter Veteran 干员的
 * AOD 默认军表显示，先选 → 点「新开一局」生效、导入快照回填、与主/副重复被拒）。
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
    useGameStore.setState(createInitialUiState("stage67-ui"));
  });
});

afterEach(() => {
  cleanup();
});

describe("Stage 67 Chapter Veteran 选择 UI（jsdom，§73）", () => {
  it("Beta 切到 Angels of Death 后显示额外战规选择器（Alpha 默认 AOD 军表无 SERGEANT 不显示）；先选后新开一局生效", () => {
    render(<Page />);
    expect(screen.queryByTestId("beta-veteran-tactic")).toBeNull();
    fireEvent.change(screen.getByTestId("beta-team-select"), {
      target: { value: "angels_of_death" },
    });
    const veteran = screen.getByTestId("beta-veteran-tactic") as HTMLSelectElement;
    expect([...veteran.options].map((o) => o.value)).toEqual([
      "",
      "aggressive",
      "dueller",
      "resolute",
      "stealthy",
      "mobile",
      "hardy",
      "sharpshooter",
      "siege_specialist",
    ]);
    // Alpha 默认 Legionaries；切到 AOD 也因默认 Alpha 军表（Captain 领队、无 SERGEANT）不显示
    fireEvent.change(screen.getByTestId("alpha-team-select"), {
      target: { value: "angels_of_death" },
    });
    expect(screen.queryByTestId("alpha-veteran-tactic")).toBeNull();

    // 主/副 + 额外战规（只改草稿，不重开）
    fireEvent.change(screen.getByTestId("beta-primary-tactic"), { target: { value: "aggressive" } });
    fireEvent.change(screen.getByTestId("beta-secondary-tactic"), { target: { value: "hardy" } });
    const sessionBefore = useGameStore.getState().session;
    fireEvent.change(screen.getByTestId("beta-veteran-tactic"), { target: { value: "stealthy" } });
    let state = useGameStore.getState();
    expect(state.session).toBe(sessionBefore);
    expect(state.betaVeteranTactic).toBe("stealthy");
    expect(state.log.at(-1)?.text).toBe("切换 CHAPTER VETERAN");
    expect(screen.getByTestId("chapter-tactics-status").textContent).toContain("Beta 主 AGGRESSIVE · 副 HARDY · Veteran STEALTHY");

    // 与主/副重复：被拒
    fireEvent.change(screen.getByTestId("beta-veteran-tactic"), { target: { value: "aggressive" } });
    state = useGameStore.getState();
    expect(state.betaVeteranTactic).toBe("stealthy");
    expect(state.log.at(-1)?.kind).toBe("error");
    expect(state.log.at(-1)?.text).toBe("切换 CHAPTER VETERAN 被拒绝");

    // 点「新开一局」：Beta AOD 军士获得第三项战规，其余干员只有主/副
    fireEvent.click(screen.getByTestId("new-game-btn"));
    state = useGameStore.getState();
    expect(state.error).toBeNull();
    const ops = state.session.state.operatives.filter((o) => o.team === "beta");
    const sergeant = ops.find((o) => o.id === "b-aod-sergeant")!;
    expect(sergeant.chapterTactics).toEqual(["aggressive", "hardy", "stealthy"]);
    const warrior = ops.find((o) => o.id === "b-aod-warrior-1")!;
    expect(warrior.chapterTactics).toEqual(["aggressive", "hardy"]);
  });

  it("导入带 Chapter Veteran 的快照后回填额外战规选择，且队伍主/副不被第三项污染", () => {
    render(<Page />);
    const aod = createInitialUiState("stage67-ui-import", {
      alphaTeam: "legionaries",
      betaTeam: "angels_of_death",
      betaChapterTactics: ["aggressive", "hardy"],
      betaVeteranTactic: "stealthy",
    });
    const raw = exportSnapshotText(aod).report.snapshotText!;
    act(() => {
      useGameStore.getState().importSnapshotText(raw);
    });
    const imported = useGameStore.getState();
    expect(imported.error).toBeNull();
    expect(imported.betaTeam).toBe("angels_of_death");
    expect(imported.betaChapterTactics).toEqual({ primary: "aggressive", secondary: "hardy" });
    expect(imported.betaVeteranTactic).toBe("stealthy");
    expect((screen.getByTestId("beta-veteran-tactic") as HTMLSelectElement).value).toBe("stealthy");
  });
});
