// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GameShell as Page } from "../src/ui/GameShell";
import { KT3_PARAMS } from "../src/engine/params";
import { createInitialUiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";

/**
 * 复盘面板组件交互（jsdom，Stage 19）：展开 → 刷新战报 → 回放跳转 → 快照导出/导入。
 * 会话通过界面唯一写入口（点「开始部署」按钮）推进，验证组件、store、controller 与桥接层贯通。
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
    useGameStore.setState(createInitialUiState("m9-ui-report-jsdom"));
  });
});

afterEach(() => {
  cleanup();
});

describe("M9 打磨：复盘面板 UI（jsdom）", () => {
  it("展开后刷新战报、逐步查看回放，并对局推进后统计被清空待刷新", () => {
    const { container } = render(<Page />);
    const panel = screen.getByTestId("report-panel");
    expect(panel.textContent).toContain("战报 · 回放 · 快照");
    expect(screen.queryByTestId("report-refresh")).toBeNull();

    // 展开 + 刷新
    fireEvent.click(screen.getByTestId("report-toggle"));
    expect(screen.getByTestId("report-empty").textContent).toContain("尚未刷新战报");
    fireEvent.click(screen.getByTestId("report-refresh"));
    const body = screen.getByTestId("report-body");
    expect(body.textContent).toContain("终局");
    expect(body.textContent).toContain("存活来源 replay");
    expect(body.textContent).toContain("VP Alpha 0 · Beta 0");
    expect(screen.queryByTestId("report-error")).toBeNull();
    // 伤害统计来自重放口径（有 initial）
    expect(screen.getByTestId("report-damage").textContent).toContain("输出");

    // 回放：初始（0 步）
    fireEvent.click(screen.getByTestId("replay-first"));
    expect(screen.getByTestId("replay-position").textContent).toContain("0 / 0");
    expect(screen.getByTestId("replay-frame").textContent).toContain("setup");

    // 推进对局（点界面按钮走唯一写入口）→ 面板统计清空并等待重新刷新
    fireEvent.click(screen.getByTestId("action-start_deployment"));
    expect(useGameStore.getState().session.state.phase).toBe("deploy");
    expect(screen.getByTestId("report-empty")).toBeTruthy();
    expect(screen.queryByTestId("report-body")).toBeNull();

    // 重新刷新：1 步回放、按 replay 统计
    fireEvent.click(screen.getByTestId("report-refresh"));
    expect(screen.getByTestId("report-body").textContent).toContain("回放步数 1");
    expect(screen.getByTestId("replay-position").textContent).toContain("0 / 1");

    // 下一步：到第 1 步（deploy 阶段）
    fireEvent.click(screen.getByTestId("replay-next"));
    const frame = screen.getByTestId("replay-frame");
    expect(frame.textContent).toContain("第 1 步后");
    expect(frame.textContent).toContain("deploy");
    expect(screen.getByTestId("replay-position").textContent).toContain("1 / 1");
    // 回放查看只读：对局状态仍是第 1 步后的状态
    expect(useGameStore.getState().session.state.phase).toBe("deploy");
    expect(container.textContent).toContain("部署阶段");
  });

  it("快照导出得到确定性 JSON 文本；导入恢复会话；空文本与非法文本被拒且不改对局", () => {
    render(<Page />);
    fireEvent.click(screen.getByTestId("report-toggle"));
    fireEvent.click(screen.getByTestId("snapshot-export"));
    const output = screen.getByTestId("snapshot-output") as HTMLTextAreaElement;
    expect(output.value).toContain("killzone-local/session");
    expect(output.value).toContain(KT3_PARAMS.edition);
    expect(screen.getByTestId("snapshot-note").textContent).toContain("导出成功");
    const exported = output.value;

    // 推进一局后再导入刚才的文本：应回到 0 步的 setup
    fireEvent.click(screen.getByTestId("action-start_deployment"));
    const afterStart = useGameStore.getState().session.state;
    expect(afterStart.phase).toBe("deploy");

    fireEvent.change(screen.getByTestId("snapshot-input"), { target: { value: exported } });
    fireEvent.click(screen.getByTestId("snapshot-import"));
    const restored = useGameStore.getState();
    expect(restored.error).toBeNull();
    expect(restored.session.state.phase).toBe("setup");
    expect(restored.session.replay.steps).toHaveLength(0);
    expect(restored.session.initial).toBeDefined();
    expect(restored.log.at(-1)?.text).toContain("导入会话快照");

    // 空文本被拒
    fireEvent.change(screen.getByTestId("snapshot-input"), { target: { value: "   " } });
    fireEvent.click(screen.getByTestId("snapshot-import"));
    expect(useGameStore.getState().error).toContain("请先粘贴");
    const banner = screen.getByTestId("error-banner");
    expect(banner.textContent).toContain("操作未生效");

    // 非法 JSON 被拒且不改对局
    const before = useGameStore.getState().session;
    fireEvent.change(screen.getByTestId("snapshot-input"), { target: { value: "{not-json" } });
    fireEvent.click(screen.getByTestId("snapshot-import"));
    const afterBad = useGameStore.getState();
    expect(afterBad.session).toBe(before);
    expect(afterBad.error).toBeTruthy();
    expect(screen.getByTestId("event-log").textContent).toContain("导入快照被拒绝");
  });

  it("收回复盘面板后只显示提示，不显示战报/回放控件", () => {
    render(<Page />);
    fireEvent.click(screen.getByTestId("report-toggle"));
    expect(screen.getByTestId("report-refresh")).toBeTruthy();
    fireEvent.click(screen.getByTestId("report-toggle"));
    expect(screen.queryByTestId("report-refresh")).toBeNull();
    expect(screen.queryByTestId("replay-controls")).toBeNull();
    expect(screen.getByTestId("report-panel").textContent).toContain("展开后可查看战报");
  });

  it("Stage 39：查看回放到第 N 步后可「从这里继续对局」，截断后续步骤并从该处推进", () => {
    render(<Page />);
    // 推 2 步（开始部署 → 选部署区）
    fireEvent.click(screen.getByTestId("action-start_deployment"));
    fireEvent.click(screen.getAllByTestId("action-choose_drop_zone")[0]!);
    const before = useGameStore.getState();
    const total = before.session.replay.steps.length;
    expect(total).toBe(2);

    fireEvent.click(screen.getByTestId("report-toggle"));
    const resumeBtn = screen.getByTestId("replay-resume") as HTMLButtonElement;
    expect(resumeBtn.disabled).toBe(true); // 未查看回放帧前不可用
    fireEvent.click(screen.getByTestId("replay-first"));
    expect((screen.getByTestId("replay-resume") as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByTestId("replay-resume").textContent).toContain("丢弃后续 2 步");

    fireEvent.click(screen.getByTestId("replay-next")); // 到第 1 步
    expect(screen.getByTestId("replay-position").textContent).toContain("1 / 2");
    expect(screen.getByTestId("replay-resume").textContent).toContain("丢弃后续 1 步");

    fireEvent.click(screen.getByTestId("replay-resume"));
    const resumed = useGameStore.getState();
    expect(resumed.error).toBeNull();
    expect(resumed.session.replay.steps).toHaveLength(1);
    expect(resumed.session.state.phase).toBe("deploy");
    expect(resumed.log.at(-1)?.text).toBe("从回放继续对局");
    expect(resumed.ai.history).toHaveLength(1);
    expect(screen.getByTestId("event-log").textContent).toContain("从回放继续对局");
    // 回放面板统计被清空待刷新，位置显示 0 / 1（steps 已截断）
    expect(screen.getByTestId("replay-position").textContent).toContain("0 / 1");
    expect((screen.getByTestId("replay-resume") as HTMLButtonElement).disabled).toBe(true);

    // 分叉后可以继续推进（选部署区重新出现）
    fireEvent.click(screen.getAllByTestId("action-choose_drop_zone")[0]!);
    expect(useGameStore.getState().session.replay.steps).toHaveLength(2);
    expect(useGameStore.getState().error).toBeNull();
  });
});
