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
 * Stage 43（§48）：界面选择 Chapter Tactics（jsdom）——只对 Angels of Death 一侧显示，
 * 「先选战规 → 点新开一局生效」；未选时对局与 Stage 42 一致；导入快照回填战规选择。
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
    useGameStore.setState(createInitialUiState("stage43-ui"));
  });
});

afterEach(() => {
  cleanup();
});

describe("Stage 43 Chapter Tactics 选择 UI（jsdom，§48）", () => {
  it("默认双方 Legionaries：不显示 Chapter Tactic 选择器；切到 Angels of Death 才出现已接入选项", () => {
    render(<Page />);
    expect(screen.queryByTestId("alpha-primary-tactic")).toBeNull();
    expect(screen.queryByTestId("beta-primary-tactic")).toBeNull();
    expect(screen.queryByTestId("chapter-tactics-status")).toBeNull();

    fireEvent.change(screen.getByTestId("alpha-team-select"), {
      target: { value: "angels_of_death" },
    });
    const primary = screen.getByTestId("alpha-primary-tactic") as HTMLSelectElement;
    expect([...primary.options].map((o) => o.value)).toEqual([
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
    expect([...primary.options].map((o) => o.textContent)).toEqual([
      "（未选）",
      "AGGRESSIVE",
      "DUELLER",
      "RESOLUTE",
      "STEALTHY",
      "MOBILE",
      "HARDY",
      "SHARPSHOOTER",
      "SIEGE SPECIALIST",
    ]);
    // 只有 AOD 一侧显示；Beta 仍是 Legionaries
    expect(screen.queryByTestId("beta-primary-tactic")).toBeNull();
    expect(screen.getByTestId("chapter-tactics-status").textContent).toContain("Alpha 主 未选");
  });

  it("先选战规 → 点新开一局生效；只改选择不重开；主副不能相同；同值不改", () => {
    render(<Page />);
    const sessionBefore = useGameStore.getState().session;
    fireEvent.change(screen.getByTestId("alpha-team-select"), {
      target: { value: "angels_of_death" },
    });
    const primary = screen.getByTestId("alpha-primary-tactic") as HTMLSelectElement;
    fireEvent.change(primary, { target: { value: "aggressive" } });
    let state = useGameStore.getState();
    expect(state.alphaChapterTactics).toEqual({ primary: "aggressive", secondary: "" });
    expect(state.session).toBe(sessionBefore);
    expect(state.error).toBeNull();
    expect(state.log.at(-1)?.text).toBe("切换 CHAPTER TACTIC");
    expect(state.log.at(-1)?.detail ?? "").toContain("新开一局");
    expect(screen.getByTestId("chapter-tactics-status").textContent).toContain("Alpha 主 AGGRESSIVE");

    // 同值：不改状态、不追加日志
    const logLength = state.log.length;
    fireEvent.change(primary, { target: { value: "aggressive" } });
    expect(useGameStore.getState().log.length).toBe(logLength);

    // 副选同一项：被拒
    fireEvent.change(screen.getByTestId("alpha-secondary-tactic"), {
      target: { value: "aggressive" },
    });
    state = useGameStore.getState();
    expect(state.alphaChapterTactics.secondary).toBe("");
    expect(state.log.at(-1)?.kind).toBe("error");
    expect(state.log.at(-1)?.text).toBe("切换 CHAPTER TACTIC 被拒绝");

    // 副选 HARDY
    fireEvent.change(screen.getByTestId("alpha-secondary-tactic"), {
      target: { value: "hardy" },
    });
    state = useGameStore.getState();
    expect(state.alphaChapterTactics).toEqual({ primary: "aggressive", secondary: "hardy" });
    expect(screen.getByTestId("chapter-tactics-status").textContent).toContain("副 HARDY");

    // 点「新开一局」才生效：AOD 干员带战规（规范化排序）
    fireEvent.click(screen.getByTestId("new-game-btn"));
    state = useGameStore.getState();
    expect(state.error).toBeNull();
    expect(state.session.replay.steps).toHaveLength(0);
    expect(state.alphaChapterTactics).toEqual({ primary: "aggressive", secondary: "hardy" });
    const alphaOps = state.session.state.operatives.filter((o) => o.team === "alpha");
    expect(alphaOps.every((o) => JSON.stringify(o.chapterTactics) === JSON.stringify(["aggressive", "hardy"]))).toBe(
      true,
    );
    // Beta 侧 Legionaries 不写键
    expect(state.session.state.operatives.filter((o) => o.team === "beta").every((o) => !("chapterTactics" in o))).toBe(
      true,
    );
    // 下拉保持选择
    expect((screen.getByTestId("alpha-primary-tactic") as HTMLSelectElement).value).toBe("aggressive");
    expect((screen.getByTestId("alpha-secondary-tactic") as HTMLSelectElement).value).toBe("hardy");
  });

  it("切回没有战规的队伍时隐藏选择器且新局不带战规；导入快照后下拉按快照回填", () => {
    render(<Page />);
    fireEvent.change(screen.getByTestId("alpha-team-select"), {
      target: { value: "angels_of_death" },
    });
    fireEvent.change(screen.getByTestId("alpha-primary-tactic"), {
      target: { value: "sharpshooter" },
    });
    // 切回 Legionaries：选择器隐藏（槽位保留，但对该队伍不生效）
    fireEvent.change(screen.getByTestId("alpha-team-select"), { target: { value: "legionaries" } });
    expect(screen.queryByTestId("alpha-primary-tactic")).toBeNull();
    expect(useGameStore.getState().alphaChapterTactics.primary).toBe("sharpshooter");
    fireEvent.click(screen.getByTestId("new-game-btn"));
    const leg = useGameStore.getState();
    expect(leg.session.state.operatives.every((o) => !("chapterTactics" in o))).toBe(true);

    // 导入一个带 HARDY 的 AOD 快照：队伍与战规下拉都按快照回填
    const aod = createInitialUiState("stage43-ui-import", {
      alphaTeam: "angels_of_death",
      betaTeam: "legionaries",
      alphaChapterTactics: ["hardy"],
    });
    const raw = exportSnapshotText(aod).report.snapshotText!;
    act(() => {
      useGameStore.getState().importSnapshotText(raw);
    });
    const imported = useGameStore.getState();
    expect(imported.error).toBeNull();
    expect(imported.alphaTeam).toBe("angels_of_death");
    expect(imported.alphaChapterTactics).toEqual({ primary: "hardy", secondary: "" });
    expect((screen.getByTestId("alpha-primary-tactic") as HTMLSelectElement).value).toBe("hardy");
    expect((screen.getByTestId("alpha-secondary-tactic") as HTMLSelectElement).value).toBe("");
  });
});
