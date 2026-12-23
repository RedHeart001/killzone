// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { enumerateCandidates } from "../src/ai/candidates";
import { chooseAiAction } from "../src/ai/driver";
import { KT3_PARAMS } from "../src/engine/params";
import { legalActions } from "../src/engine/engine";
import { createInitialUiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";
import { GameShell } from "../src/ui/GameShell";

/** 界面验收：合成试玩入口、规则流程进度、保密选择不得经按钮标签或状态摘要泄露。 */
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement["getContext"];
});
beforeEach(() => {
  act(() => useGameStore.setState(createInitialUiState("approved-ops-ui-test")));
});
afterEach(() => cleanup());

function advanceViaStoreUntil(predicate: () => boolean, max = 160): void {
  for (let i = 0; i < max; i += 1) {
    if (predicate()) return;
    const before = useGameStore.getState().session.state;
    expect(before.mode).toBe("approved_ops");
    const legal = legalActions(enumerateCandidates(before, KT3_PARAMS), before, { params: KT3_PARAMS });
    if (legal.length === 0) throw new Error(`AO UI drive stalled at flow ${before.approvedOps?.flow}, phase ${before.phase}`);
    act(() => useGameStore.getState().dispatch(legal[0]!));
    const after = useGameStore.getState().session.state;
    expect(after).not.toBe(before);
  }
  throw new Error("AO UI drive exceeded step budget");
}

describe("Approved Ops 2026 synthetic testbench UI", () => {
  it("launches seeded synthetic game from the UI and presents the authoritative AO flow", () => {
    render(<GameShell />);
    const start = screen.getByTestId("approved-ops-start");
    expect(start.textContent).toContain("合成地图");
    expect(start.textContent).toContain("非官方认证");
    expect(screen.queryByTestId("approved-ops-panel")).toBeNull();
    fireEvent.change(screen.getByLabelText("合成对局种子"), { target: { value: "ao-ui-seed-42" } });
    fireEvent.change(screen.getByLabelText("选择 Crit Op"), { target: { value: "OP-CRIT-2026-02" } });
    fireEvent.change(screen.getByLabelText("选择 Alpha Tac Op"), { target: { value: "OP-TAC-2026-SECURITY-02" } });
    fireEvent.change(screen.getByLabelText("选择 Beta Tac Op"), { target: { value: "OP-TAC-2026-SEEKANDDESTROY-03" } });
    fireEvent.click(screen.getByRole("button", { name: "开始 AO 合成对局" }));
    const state = useGameStore.getState().session.state;
    expect(state.mode).toBe("approved_ops");
    expect(useGameStore.getState().seedDraft).toBe("ao-ui-seed-42");
    expect(state.approvedOps?.critOpId).toBe("OP-CRIT-2026-02");
    expect(state.approvedOps?.teams.alpha?.tacOpId).toBe("OP-TAC-2026-SECURITY-02");
    expect(state.approvedOps?.teams.beta?.tacOpId).toBe("OP-TAC-2026-SEEKANDDESTROY-03");
    const panel = screen.getByTestId("approved-ops-panel");
    expect(panel.getAttribute("data-flow")).toBe("setup_roll");
    expect(screen.getByTestId("ao-flow-guide").textContent).toContain("2D6");
    expect(panel.textContent).toContain("Crit Op：Loot");
    expect(panel.textContent).toContain("终局 Primary 奖励 +0");
    expect(screen.queryByTestId("mission-panel")).toBeNull();
  });

  it("keeps both Tac choices hidden before reveal while legal setup actions are available", () => {
    render(<GameShell />);
    fireEvent.click(screen.getByRole("button", { name: "开始 AO 合成对局" }));
    expect(useGameStore.getState().session.state.approvedOps?.teams.alpha?.tacOpId).toBeTruthy();
    let panel = screen.getByTestId("approved-ops-panel");
    expect(panel.textContent).toContain("已选（保密，揭示前不显示卡名）");
    for (const hidden of ["Seekers", "Targeted for Elimination", "Secure Perimeter"]) {
      expect(panel.textContent).not.toContain(hidden);
    }
    const buttons = within(panel).getAllByTestId("ao-quick-action");
    expect(buttons.length).toBe(1);
    expect(buttons[0]!.textContent).toContain("掷骰决定部署选边先手");
    fireEvent.click(buttons[0]!);
    panel = screen.getByTestId("approved-ops-panel");
    expect(panel.getAttribute("data-flow")).toBe("setup_decide");
    expect(panel.textContent).not.toMatch(/Seekers|Targeted for Elimination/);
    expect(panel.textContent).toContain("已选（保密，揭示前不显示卡名）");
    const remaining = within(panel).getAllByTestId("ao-quick-action");
    expect(remaining[0]!.textContent).toContain("赢得部署选边先手");
    fireEvent.click(remaining[0]!);
    expect(useGameStore.getState().session.state.approvedOps?.flow).toBe("setup_drop_zone");
    expect(screen.getByTestId("ao-flow-guide").textContent).toContain("部署区边");
    expect(screen.getByTestId("ao-initiative").textContent).toContain("原始骰");
  });

  it("never discloses a secretly selected Primary from legal action labels or summary before final reveal", () => {
    render(<GameShell />);
    fireEvent.click(screen.getByRole("button", { name: "开始 AO 合成对局" }));
    advanceViaStoreUntil(() => {
      const s = useGameStore.getState().session.state;
      return s.approvedOps?.flow === "firefight" || s.approvedOps?.primaryRevealed === true;
    });
    const state = useGameStore.getState().session.state;
    expect(state.approvedOps?.flow).toBe("firefight");
    expect(state.approvedOps?.primaryRevealed).toBe(false);
    const cards = state.teams.map((team) => screen.getByTestId(`ao-team-${team}`));
    expect(cards.some((card) => card.textContent?.includes("Primary：已秘密选择"))).toBe(true);
    for (const card of cards) expect(card.textContent).not.toMatch(/Primary：(Crit Op|Kill Op|Tac Op)/);
    expect(screen.getByTestId("approved-ops-panel").textContent).not.toMatch(/暗选 Primary 计分轨：/);
    const revealed = structuredClone(state);
    revealed.approvedOps!.primaryRevealed = true;
    act(() => useGameStore.setState((s) => ({ ...s, session: { ...s.session, state: revealed } })));
    expect(screen.getByTestId("approved-ops-panel").textContent).toContain("Primary：Crit Op");
  });

  it("rejects a blank seed without replacing the current open-play game", () => {
    render(<GameShell />);
    fireEvent.change(screen.getByLabelText("合成对局种子"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "开始 AO 合成对局" }));
    expect(useGameStore.getState().session.state.mode).not.toBe("approved_ops");
    expect(screen.queryByTestId("approved-ops-panel")).toBeNull();
    expect(useGameStore.getState().error).toBeTruthy();
  });

  it("completes a seeded four-TP synthetic game through rendered GameShell dispatch and shows audited scoring", () => {
    render(<GameShell />);
    fireEvent.change(screen.getByLabelText("合成对局种子"), { target: { value: "ao-ui-full-e2e" } });
    fireEvent.change(screen.getByLabelText("选择 Crit Op"), { target: { value: "OP-CRIT-2026-01" } });
    fireEvent.click(screen.getByRole("button", { name: "开始 AO 合成对局" }));
    let steps = 0;
    for (; steps < 3000 && useGameStore.getState().session.state.phase !== "game_end"; steps += 1) {
      const before = useGameStore.getState().session.state;
      const pick = chooseAiAction(before, KT3_PARAMS);
      act(() => useGameStore.getState().dispatch(pick.action));
      const after = useGameStore.getState().session.state;
      if (after === before) throw new Error(`AO UI e2e rejected ${pick.action.kind} at ${steps}: ${useGameStore.getState().error}`);
      expect(useGameStore.getState().error).toBeFalsy();
    }
    const session = useGameStore.getState().session;
    const state = session.state;
    expect(steps).toBeLessThan(3000);
    expect(state.phase).toBe("game_end");
    expect(state.tp).toBe(4);
    expect(session.replay.steps.length).toBe(steps);
    expect(state.approvedOps?.primaryRevealed).toBe(true);
    expect(state.approvedOps!.ledger.length).toBeGreaterThan(0);
    expect(state.vp.alpha + state.vp.beta).toBeGreaterThan(0);
    const panel = screen.getByTestId("approved-ops-panel");
    expect(panel.textContent).toContain("TP 4 / 4");
    expect(panel.textContent).toContain("终局 Primary 奖励");
    expect(panel.textContent).toContain("VP 流水");
  }, 20000);
});
