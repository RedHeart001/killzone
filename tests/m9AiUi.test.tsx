// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import Page from "../src/app/page";
import { createInitialUiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";

/**
 * Stage 27（§31）：棋盘界面里的 AI 推演面板（jsdom）。
 * 「AI 推演一步」只推一步；「AI 自动推演到终局」走完整局；两者都经 store → controller
 * → dispatchAction → applyAction → commit 的 Action 单入口。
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
    useGameStore.setState(createInitialUiState("m9-ai-ui"));
  });
});

afterEach(() => {
  cleanup();
});

describe("AI 推演面板 UI（jsdom，§31）", () => {
  it("点「AI 推演一步」只推一步（经 Action 单入口），再点「AI 自动推演到终局」打完", () => {
    const { container } = render(<Page />);
    expect(screen.getByTestId("ai-panel")).toBeTruthy();
    expect(screen.getByTestId("ai-hint").textContent).toContain("Action 单入口");

    expect(useGameStore.getState().session.state.phase).toBe("setup");
    fireEvent.click(screen.getByTestId("ai-step-btn"));
    const afterStep = useGameStore.getState();
    expect(afterStep.error).toBeNull();
    expect(afterStep.session.state.phase).toBe("deploy");
    expect(afterStep.session.replay.steps).toHaveLength(1);
    expect(afterStep.notice ?? "").toContain("AI 推演");
    expect(screen.getByTestId("event-log").textContent).toContain("AI 推演");
    expect(container.textContent).toContain("部署阶段");

    fireEvent.click(screen.getByTestId("ai-auto-btn"));
    const afterAuto = useGameStore.getState();
    expect(afterAuto.error).toBeNull();
    expect(afterAuto.session.state.phase).toBe("game_end");
    expect(afterAuto.session.replay.steps.length).toBeGreaterThan(50);
    expect(screen.getByTestId("event-log").textContent).toContain("AI 自动推演完成");
  }, 60_000);

  it("对局结束后两个按钮都禁用，提示改为「对局已结束」", () => {
    render(<Page />);
    fireEvent.click(screen.getByTestId("ai-auto-btn"));
    expect(useGameStore.getState().session.state.phase).toBe("game_end");

    const stepBtn = screen.getByTestId("ai-step-btn") as HTMLButtonElement;
    const autoBtn = screen.getByTestId("ai-auto-btn") as HTMLButtonElement;
    expect(stepBtn.disabled).toBe(true);
    expect(autoBtn.disabled).toBe(true);
    expect(screen.getByTestId("ai-hint").textContent).toContain("对局已结束");
  }, 60_000);
});
