// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GameShell as Page } from "../src/ui/GameShell";
import { defaultOperativeLabel } from "../src/data/defaultRosters";
import { stateHash } from "../src/engine/canonical";
import {
  createInitialUiState,
  replayStepBy,
  setGameTeams,
} from "../src/ui/gameController";
import { createUiGame } from "../src/ui/engineBridge";
import { useGameStore } from "../src/ui/gameStore";

/**
 * Stage 41（§46）：界面可选对阵队伍（jsdom）——「先选队伍 → 点新开一局生效」。
 *
 * - 默认不选：下拉值 legionaries，状态与基线逐位一致；
 * - 选 Angels of Death 只改选择不重开当前对局（提示「新开一局后生效」）；
 * - 点「新开一局」后生成对应队伍对局，干员卡显示 AOD 角色名；
 * - 切回 Legionaries 再开，哈希回到基线。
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
    useGameStore.setState(createInitialUiState("stage41-ui"));
  });
});

afterEach(() => {
  cleanup();
});

describe("Stage 41 对阵队伍选择 UI（jsdom，§46）", () => {
  it("默认不选：下拉值为 legionaries，状态与默认开局一致；状态提示显示当前对局", () => {
    render(<Page />);
    const alphaSelect = screen.getByTestId("alpha-team-select") as HTMLSelectElement;
    const betaSelect = screen.getByTestId("beta-team-select") as HTMLSelectElement;
    expect(alphaSelect.value).toBe("legionaries");
    expect(betaSelect.value).toBe("legionaries");
    expect([...alphaSelect.options].map((o) => o.value)).toEqual(["legionaries", "angels_of_death"]);
    expect([...alphaSelect.options].map((o) => o.textContent)).toEqual(["Legionaries", "Angels of Death"]);
    expect(screen.getByTestId("team-picker-status").textContent).toContain("Legionaries vs Legionaries");
    // 与基线一致（未改选择不影响默认状态哈希）
    expect(stateHash(useGameStore.getState().session.state)).toBe(
      stateHash(createUiGame({ seed: "stage41-ui" }).state),
    );
  });

  it("先选队伍 → 点新开一局生效：AOD 对局生成、干员卡显示 AOD 角色名；切回后哈希回到基线", () => {
    const { container } = render(<Page />);
    const baselineHash = stateHash(useGameStore.getState().session.state);
    const sessionBefore = useGameStore.getState().session;

    // 只改下拉：不重开当前对局，提示「新开一局后生效」
    fireEvent.change(screen.getByTestId("alpha-team-select"), {
      target: { value: "angels_of_death" },
    });
    let state = useGameStore.getState();
    expect(state.alphaTeam).toBe("angels_of_death");
    expect(state.betaTeam).toBe("legionaries");
    expect(state.session).toBe(sessionBefore);
    expect(state.log.at(-1)?.text).toBe("切换对阵队伍");
    expect(state.error).toBeNull();
    expect(screen.getByTestId("team-picker-status").textContent).toContain("新开一局");
    expect(screen.getByTestId("team-picker-status").textContent).toContain("Angels of Death vs Legionaries");

    // 点「新开一局」：按所选队伍生成新局
    fireEvent.click(screen.getByTestId("new-game-btn"));
    state = useGameStore.getState();
    expect(state.error).toBeNull();
    expect(state.alphaTeam).toBe("angels_of_death");
    expect(state.betaTeam).toBe("legionaries");
    expect(state.session.state.phase).toBe("setup");
    expect(state.session.replay.steps).toHaveLength(0);
    const alphaOps = state.session.state.operatives.filter((o) => o.team === "alpha");
    expect(alphaOps).toHaveLength(6);
    expect(alphaOps.every((o) => o.keywords.includes("ANGEL OF DEATH"))).toBe(true);
    // 干员卡渲染 AOD 角色名（defaultOperativeLabel 已扩展）
    for (const id of ["a-aod-captain", "a-aod-sniper", "b-lead"]) {
      expect(screen.getByTestId(`op-card-${id}`).textContent).toContain(defaultOperativeLabel(id));
    }
    expect(container.querySelectorAll('[data-testid^="op-card-"]')).toHaveLength(12);
    expect(state.log[0]!.text).toContain("Angels of Death vs Legionaries");

    // 切回双方 Legionaries 再开：哈希回到基线
    fireEvent.change(screen.getByTestId("alpha-team-select"), { target: { value: "legionaries" } });
    fireEvent.click(screen.getByTestId("new-game-btn"));
    state = useGameStore.getState();
    expect(state.alphaTeam).toBe("legionaries");
    expect(state.betaTeam).toBe("legionaries");
    expect(stateHash(state.session.state)).toBe(baselineHash);
  });

  it("对局推进后改选队伍不影响当前对局；导入快照后下拉与队伍字段按快照回填", () => {
    render(<Page />);
    // 推进一局（开始部署）
    fireEvent.click(screen.getByTestId("action-start_deployment"));
    const afterStart = useGameStore.getState();
    expect(afterStart.session.state.phase).toBe("deploy");

    // 改选 Beta 为 AOD：当前对局引用不变、阶段不变
    fireEvent.change(screen.getByTestId("beta-team-select"), {
      target: { value: "angels_of_death" },
    });
    const afterSelect = useGameStore.getState();
    expect(afterSelect.betaTeam).toBe("angels_of_death");
    expect(afterSelect.session).toBe(afterStart.session);
    expect(afterSelect.session.state.phase).toBe("deploy");

    // 直接注入一个「AOD vs Legionaries」状态（模拟导入快照后的回填结果），下拉显示 AOD
    act(() => {
      const aodState = setGameTeams(
        createInitialUiState("stage41-ui-import", { alphaTeam: "angels_of_death", betaTeam: "legionaries" }),
        "angels_of_death",
        "legionaries",
      );
      useGameStore.setState(replayStepBy(aodState, 0));
    });
    expect((screen.getByTestId("alpha-team-select") as HTMLSelectElement).value).toBe("angels_of_death");
    expect((screen.getByTestId("beta-team-select") as HTMLSelectElement).value).toBe("legionaries");
    expect(screen.getByTestId("team-picker-status").textContent).toContain("Angels of Death vs Legionaries");
  });
});
