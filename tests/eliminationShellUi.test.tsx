// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EliminationShell } from "../src/ui/EliminationShell";
import { createInitialUiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";

/** 默认 3D 决斗入口（jsdom 无 WebGL，只核表单→真实会话→本地规则 AI 禁区）。 */
let consoleError: ReturnType<typeof vi.spyOn> | null = null;
let consoleWarn: ReturnType<typeof vi.spyOn> | null = null;
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement["getContext"];
});
beforeEach(() => {
  // Three 的 WebGLRenderer 在无 GPU 的 jsdom 中会告警后抛错，由组件降级为 2D 替代提示。
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
  act(() => { useGameStore.setState(createInitialUiState("duel-shell-initial")); });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  consoleError = null;
  consoleWarn = null;
});

describe("3D 全灭决斗默认入口（jsdom）", () => {
  it("无对局时只显示开局表单；旧实验台仍有独立入口", () => {
    render(<EliminationShell />);
    expect(screen.getByTestId("elimination-landing").textContent).toContain("没有任务、目标或 VP");
    expect(screen.queryByTestId("board-3d")).toBeNull();
    expect(screen.queryByTestId("score-bar")).toBeNull();
    expect(screen.getByTestId("legacy-link").getAttribute("href")).toBe("/legacy");
  });

  it("选择队伍/战规/装备后开一局；只启动本地面向 Beta 的规则 AI，旧 LLM 入口无效且不发请求", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<EliminationShell />);
    fireEvent.change(screen.getByTestId("elimination-seed"), { target: { value: "duel-shell-aod" } });
    fireEvent.change(screen.getByTestId("elimination-alpha-team"), { target: { value: "angels_of_death" } });
    fireEvent.change(screen.getByTestId("elimination-beta-team"), { target: { value: "legionaries" } });
    fireEvent.change(screen.getByTestId("elimination-alpha-primary-tactic"), { target: { value: "aggressive" } });
    fireEvent.change(screen.getByTestId("elimination-alpha-secondary-tactic"), { target: { value: "hardy" } });
    const equipment = screen.getByTestId("elimination-alpha-equipment-purity_seals") as HTMLInputElement;
    fireEvent.click(equipment);
    expect(equipment.checked).toBe(true);
    fireEvent.click(screen.getByTestId("start-elimination-duel"));

    const stored = useGameStore.getState();
    const state = stored.session.state;
    expect(state.eliminationRules).toEqual({ version: 1 });
    expect(state.eliminationArena?.id).toBe("echo-foundry-neutral-v1");
    expect(state.teams).toEqual(["alpha", "beta"]);
    expect(state.operatives.filter((o) => o.team === "alpha").every((o) => o.keywords.includes("ANGEL OF DEATH"))).toBe(true);
    expect(state.operatives.filter((o) => o.team === "beta").every((o) => o.keywords.includes("LEGIONARY"))).toBe(true);
    expect(state.equipment?.alpha).toContain("purity_seals");
    expect(state.operatives.filter((o) => o.team === "alpha").every((o) => o.chapterTactics?.includes("aggressive") && o.chapterTactics.includes("hardy"))).toBe(true);
    expect(stored.aiControl).toBe("beta");
    expect(stored.aiLlmEnabled).toBe(false);

    expect(screen.getByTestId("board-3d")).toBeDefined();
    expect(screen.getByTestId("elimination-status").textContent).toContain("唯一胜负：全灭对手");
    expect(screen.getByTestId("elimination-status").textContent).toContain("零 token");
    expect(screen.queryByTestId("score-bar")).toBeNull();
    expect(screen.queryByTestId("phase-steps")).toBeNull();
    expect(screen.queryByTestId("approved-ops-panel")).toBeNull();
    expect(screen.queryByTestId("mission-panel")).toBeNull();
    expect(screen.queryByTestId("ai-llm-toggle")).toBeNull();
    expect(screen.queryByTestId("ai-llm-intent-btn")).toBeNull();
    expect(screen.getByTestId("elimination-alive-alpha").textContent).toContain("6");

    act(() => { useGameStore.getState().setAiLlmEnabled(true); });
    expect(useGameStore.getState().aiLlmEnabled).toBe(false);
    await act(async () => { await useGameStore.getState().requestLlmIntent(); });
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => { await useGameStore.getState().aiLlmStep(); });
    expect(useGameStore.getState().aiLlmPendingTp).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("重开可换种子，快照导出/导入保留全灭规则和同一状态", () => {
    render(<EliminationShell />);
    fireEvent.change(screen.getByTestId("elimination-seed"), { target: { value: "duel-shell-snapshot" } });
    fireEvent.click(screen.getByTestId("start-elimination-duel"));
    const original = structuredClone(useGameStore.getState().session.state);
    act(() => { useGameStore.getState().exportSnapshotText(); });
    const text = useGameStore.getState().report.snapshotText;
    expect(text).toContain("eliminationRules");
    expect(text).toContain("echo-foundry-neutral-v1");

    act(() => { useGameStore.getState().updateSeedDraft("duel-shell-other"); });
    fireEvent.click(screen.getByTestId("elimination-restart"));
    expect(useGameStore.getState().session.state.rng.seed).toBe("duel-shell-other");
    expect(useGameStore.getState().session.state).not.toEqual(original);

    if (!text) throw new Error("未生成快照文本");
    act(() => { useGameStore.getState().importSnapshotText(text); });
    const stored = useGameStore.getState();
    expect(stored.error).toBeNull();
    expect(stored.session.seed).toBe("duel-shell-snapshot");
    expect(stored.session.state).toEqual(original);
    expect(stored.aiControl).toBe("beta");
    expect(stored.aiLlmEnabled).toBe(false);
    expect(stored.session.initial).toBeDefined();
  });
});
