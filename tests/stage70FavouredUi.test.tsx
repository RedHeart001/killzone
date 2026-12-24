// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AO_CENTRE_OBJECTIVE_ID, aoOwnObjectiveId } from "../src/engine/approvedOps";
import { createInitialUiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";
import { GameShell } from "../src/ui/GameShell";

/** Stage 70: battle-long Favoured taint is visible in the authoritative marker row without inventing a new UI-only state. */
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement["getContext"];
});
beforeEach(() => {
  act(() => useGameStore.setState(createInitialUiState("stage70-favoured-ui")));
});
afterEach(() => cleanup());

describe("Stage 70 Favoured taint presentation", () => {
  it("shows the owning team for a tainted marker only, updating when the authoritative AO state changes", () => {
    render(<GameShell />);
    fireEvent.click(screen.getByRole("button", { name: "开始 AO 合成对局" }));
    const alphaId = aoOwnObjectiveId("alpha");
    const betaId = aoOwnObjectiveId("beta");
    expect(screen.getByTestId(`ao-objective-${alphaId}`).textContent).not.toContain("Favoured：");
    expect(screen.getByTestId(`ao-objective-${AO_CENTRE_OBJECTIVE_ID}`).textContent).not.toContain("Favoured：");
    expect(screen.getByTestId(`ao-objective-${betaId}`).textContent).not.toContain("Favoured：");

    const changed = structuredClone(useGameStore.getState().session.state);
    changed.approvedOps!.objectives[alphaId]!.taintedBy = "alpha";
    changed.objectives.find((o) => o.id === alphaId)!.controller = "alpha";
    act(() => useGameStore.setState((s) => ({ ...s, session: { ...s.session, state: changed } })));

    const alphaRow = screen.getByTestId(`ao-objective-${alphaId}`);
    expect(alphaRow.textContent).toContain("控制 Alpha");
    expect(alphaRow.textContent).toContain("Favoured：Alpha 已污化");
    expect(screen.getByTestId(`ao-objective-${AO_CENTRE_OBJECTIVE_ID}`).textContent).not.toContain("Favoured：");
    expect(screen.getByTestId(`ao-objective-${betaId}`).textContent).not.toContain("Favoured：");
  });
});
