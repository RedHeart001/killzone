// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GameShell as Page } from "../src/ui/GameShell";
import { defaultOperativeLabel } from "../src/data/defaultRosters";
import { reposition } from "../src/engine/actions";
import { KT3_PARAMS } from "../src/engine/params";
import { createInitialUiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";

/**
 * M6 组件交互测试（jsdom + @testing-library/react）：
 * - App Router 页面初始渲染：阶段指示器、VP/CP 条、干员卡、动作面板、激活序列、测距工具与日志；
 * - 真实点击「开始部署」和「新开一局」按钮走 Zustand store → gameController → engineBridge → Action；
 * - 画布交互：点边缘选部署区、悬停实时预览合法性、从干员卡拖放到画布部署、非法落点被拒绝并记日志；
 * - 测距工具：画布拖动实时显示英寸读数，且不改动对局状态。
 * 纯控制器状态机与完整一局由 tests/m6.test.ts 覆盖；本文件补 React/Canvas 组件层。
 *
 * 说明：jsdom 不实现 Canvas 2D 与 PointerEvent，这里分别用 `getContext → null`（验证组件空安全）
 * 与最小 PointerEvent 垫片；棋盘坐标换算与绘制已由 tests/m6.test.ts 用假 context 覆盖。
 */

const BOARD_CSS_WIDTH = 900;
const BOARD_MARGIN = 18;
const SCALE = (BOARD_CSS_WIDTH - BOARD_MARGIN * 2) / KT3_PARAMS.board.widthIn;

/** 世界坐标（英寸）→ jsdom 中零尺寸 rect 对应的 client 像素坐标（BoardCanvas 的 fallback 分支）。 */
function atWorld(x: number, y: number): { clientX: number; clientY: number } {
  return {
    clientX: BOARD_MARGIN + x * SCALE,
    clientY: BOARD_MARGIN + y * SCALE,
  };
}

function makeDataTransfer() {
  const data: Record<string, string> = {};
  return {
    data,
    effectAllowed: "all",
    dropEffect: "none",
    setData: (format: string, value: string) => {
      data[format] = value;
    },
    getData: (format: string) => data[format] ?? "",
  };
}

function hexToRgb(hex: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return hex;
  const n = Number.parseInt(match[1]!, 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

beforeAll(() => {
  // jsdom 的 canvas.getContext 会报 not implemented；界面必须能在无 2D context 时安全渲染。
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
  if (typeof window.DragEvent === "undefined") {
    // jsdom 没有 DragEvent：用 MouseEvent 子类补上 clientX/clientY 与 dataTransfer。
    class DragEventPolyfill extends MouseEvent {
      readonly dataTransfer: DataTransfer | null;
      constructor(type: string, params: DragEventInit = {}) {
        super(type, params);
        this.dataTransfer = params.dataTransfer ?? null;
      }
    }
    window.DragEvent = DragEventPolyfill as unknown as typeof DragEvent;
  }
});

beforeEach(() => {
  act(() => {
    useGameStore.setState(createInitialUiState("m6-ui-jsdom"));
  });
});

afterEach(() => {
  cleanup();
});

describe("M6 UI 组件交互（jsdom）", () => {
  it("App Router 页面初始渲染齐全，点击「开始部署」按钮真实进入部署选边阶段", () => {
    const { container } = render(<Page />);

    expect(screen.getByRole("heading", { name: "KillZone Local" })).toBeTruthy();
    expect(container.textContent).toContain(KT3_PARAMS.edition);
    expect(screen.getByTestId("phase-steps").textContent).toContain("部署");
    expect(screen.getByTestId("phase-steps").textContent).toContain("终局");
    expect(screen.getByTestId("score-bar")).toBeTruthy();
    expect(screen.getByTestId("vp-alpha").textContent).toBe("0");
    expect(screen.getByTestId("vp-beta").textContent).toBe("0");
    expect(screen.getByTestId("cp-alpha").textContent).toBe("2");
    expect(screen.getByTestId("cp-beta").textContent).toBe("2");
    expect(screen.getByTestId("board-canvas")).toBeTruthy();
    expect(screen.getByTestId("action-panel")).toBeTruthy();
    expect(screen.getByTestId("activation-queue")).toBeTruthy();
    expect(screen.getByTestId("board-tools")).toBeTruthy();
    expect(screen.getByTestId("seed-input")).toHaveProperty("value", "m6-ui-jsdom");
    expect(screen.getByTestId("action-start_deployment").textContent).toContain("开始部署");
    expect(container.textContent).toContain("准备阶段");
    expect(container.textContent).toContain("未部署");
    expect(container.textContent).toContain("新局开始：种子 m6-ui-jsdom");

    // 12 枚干员卡都渲染（默认角色标签来自 defaultRosters）
    expect(container.querySelectorAll('[data-testid^="op-card-"]')).toHaveLength(12);
    for (const id of ["a-lead", "a-warrior", "b-lead", "b-warrior"]) {
      expect(screen.getByTestId(`op-card-${id}`).textContent).toContain(defaultOperativeLabel(id));
    }
    expect(screen.queryByTestId("error-banner")).toBeNull();

    // 点击按钮 → ActionPanel dispatch(Action) → 控制器 → 桥 → 引擎 commit
    fireEvent.click(screen.getByTestId("action-start_deployment"));
    const afterStart = useGameStore.getState();
    expect(afterStart.error).toBeNull();
    expect(afterStart.session.state.phase).toBe("deploy");
    expect(container.textContent).toContain("部署阶段 · 选择部署区");
    expect(container.textContent).toContain("部署先手");
    expect(container.textContent).toContain("侦察先后手");
    expect(screen.queryByTestId("action-start_deployment")).toBeNull();
    expect(screen.getByTestId("focus-actor").textContent).toContain("选择部署边");
    expect(screen.getByTestId("event-log").textContent).toContain("开始部署");
  });

  it("非法 Action 走 dispatch 时状态与回放不变，错误横幅与拒绝日志出现且可关闭", () => {
    render(<Page />);
    fireEvent.click(screen.getByTestId("action-start_deployment"));

    const before = useGameStore.getState();
    const replayBefore = before.session.replay;
    act(() => {
      // 借界面同一写入口直接派发一个伪造/非法动作：不在火拼激活中，必然被引擎拒绝。
      useGameStore.getState().dispatch(reposition("a-lead", { x: 15, y: 11 }, KT3_PARAMS));
    });
    const afterBad = useGameStore.getState();
    expect(afterBad.session.state).toBe(before.session.state);
    expect(afterBad.session.replay).toBe(replayBefore);
    expect(afterBad.error).toBeTruthy();
    expect(afterBad.log.at(-1)?.kind).toBe("error");

    const banner = screen.getByTestId("error-banner");
    expect(banner.textContent).toContain("操作未生效");
    expect(banner.textContent).toContain(afterBad.error!);
    expect(screen.getByTestId("event-log").textContent).toContain("动作被拒绝");

    fireEvent.click(within(banner).getByRole("button", { name: "关闭" }));
    expect(useGameStore.getState().error).toBeNull();
    expect(screen.queryByTestId("error-banner")).toBeNull();
    // 拒绝记录仍保留在日志里
    expect(screen.getByTestId("event-log").textContent).toContain("动作被拒绝");
  });

  it("画布：点边缘选部署区、悬停预览合法性、从干员卡拖放落位，非法落点被拒绝并记录日志", () => {
    const { container } = render(<Page />);
    fireEvent.click(screen.getByTestId("action-start_deployment"));
    const canvas = screen.getByTestId("board-canvas");

    // 1) 点击棋盘上边缘的部署带（世界 y≈1）→ choose_drop_zone
    fireEvent.pointerDown(canvas, {
      ...atWorld(15, 1),
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
    });
    const afterEdge = useGameStore.getState();
    expect(afterEdge.error).toBeNull();
    expect(Object.keys(afterEdge.session.state.dropZones).length).toBe(2);
    expect(container.textContent).toContain("部署阶段 · 逐模型落位");
    expect(screen.getByTestId("deploy-status")).toBeTruthy();
    const winner = afterEdge.session.state.initiative!;
    expect(afterEdge.session.state.activeTeam).toBe(winner);
    const undeployed = afterEdge.session.state.operatives.filter(
      (o) => o.team === winner && !o.deployed,
    );
    const hoverOp = undeployed[0]!;
    // 故意选第二名待部署干员，验证拖放按选中模型落位（而不是默认第一名）
    const targetOp = undeployed[1]!;

    // 2) 悬停部署落点（世界 3,2，对应 open play 脚本的 TOP_POINTS[0]）→ 实时合法预览
    fireEvent.pointerMove(canvas, {
      ...atWorld(3, 2),
      pointerId: 1,
      pointerType: "mouse",
    });
    const hovered = useGameStore.getState();
    expect(hovered.deployPreview?.legal).toBe(true);
    expect(hovered.deployPreview?.action?.kind).toBe("deploy");
    expect(hovered.deployPreview?.action?.actorId).toBe(hoverOp.id);
    expect(hovered.selectedOperativeId).toBe(hoverOp.id);
    expect(screen.getByTestId("deploy-readout").textContent).toContain("部署预览：可放置");
    expect(screen.getByTestId("deploy-status").textContent).toContain("可放置");

    // 3) 点击选中目标干员卡再从卡片拖放到画布 → 落位的是该干员，而非默认第一名
    fireEvent.click(screen.getByTestId(`op-card-${targetOp.id}`));
    expect(useGameStore.getState().selectedOperativeId).toBe(targetOp.id);
    const card = screen.getByTestId(`op-card-${targetOp.id}`);
    expect(card.getAttribute("draggable")).toBe("true");
    const dataTransfer = makeDataTransfer();
    fireEvent.dragStart(card, { dataTransfer });
    expect(useGameStore.getState().selectedOperativeId).toBe(targetOp.id);
    expect(dataTransfer.getData("text/plain")).toBe(targetOp.id);
    fireEvent.dragOver(canvas, { ...atWorld(3, 2), dataTransfer });
    const afterDragOver = useGameStore.getState();
    expect(afterDragOver.deployPreview?.legal).toBe(true);
    expect(afterDragOver.deployPreview?.action?.actorId).toBe(targetOp.id);
    expect(afterDragOver.session.state.operatives.find((o) => o.id === targetOp.id)?.deployed).toBe(
      false,
    );
    const logCountBeforeDrop = useGameStore.getState().log.length;
    fireEvent.drop(canvas, { ...atWorld(3, 2), dataTransfer });

    const afterDrop = useGameStore.getState();
    expect(afterDrop.error).toBeNull();
    const deployedOp = afterDrop.session.state.operatives.find((o) => o.id === targetOp.id)!;
    expect(deployedOp.deployed).toBe(true);
    expect(deployedOp.position).toEqual({ x: 3, y: 2 });
    expect(deployedOp.order).toBe("conceal");
    expect(afterDrop.session.state.operatives.find((o) => o.id === hoverOp.id)?.deployed).toBe(
      false,
    );
    expect(afterDrop.deployPreview).toBeNull();
    const dropLogs = afterDrop.log.slice(logCountBeforeDrop);
    expect(dropLogs[0]?.kind).toBe("action");
    expect(dropLogs[0]?.text).toContain("部署");
    expect(screen.getByTestId("event-log").textContent).toContain("部署");
    const deployedCountAfterDrop = afterDrop.session.state.operatives.filter(
      (o) => o.team === winner && o.deployed,
    ).length;
    expect(deployedCountAfterDrop).toBe(1);

    // 4) 非法落点（棋盘中央、部署区外）：指针按下预览不可放置，松开拒绝并写 error 日志
    const badPoint = atWorld(15, 11);
    fireEvent.pointerDown(canvas, {
      ...badPoint,
      pointerId: 2,
      pointerType: "mouse",
      button: 0,
    });
    const badPreview = useGameStore.getState();
    expect(badPreview.deployPreview?.legal).toBe(false);
    expect(badPreview.deployPreview?.reason).toBeTruthy();
    expect(screen.getByTestId("deploy-readout").textContent).toContain("不可放置");
    fireEvent.pointerUp(canvas, {
      ...badPoint,
      pointerId: 2,
      pointerType: "mouse",
      button: 0,
    });
    const afterBad = useGameStore.getState();
    expect(afterBad.session.state.operatives.filter((o) => o.team === winner && o.deployed)).toHaveLength(
      deployedCountAfterDrop,
    );
    expect(afterBad.log.at(-1)?.kind).toBe("error");
    expect(afterBad.error).toBeTruthy();
    expect(screen.getByTestId("error-banner").textContent).toContain("操作未生效");
  });

  it("测距工具：画布拖动显示英寸读数且不改对局状态；新开一局表单校验空种子", () => {
    const { container } = render(<Page />);
    fireEvent.click(screen.getByTestId("action-start_deployment"));
    const canvas = screen.getByTestId("board-canvas");

    // 先选部署边并把第一名干员落在 (3,2)，供测距吸附攻击者
    fireEvent.pointerDown(canvas, {
      ...atWorld(15, 1),
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
    });
    fireEvent.pointerDown(canvas, {
      ...atWorld(3, 2),
      pointerId: 2,
      pointerType: "mouse",
      button: 0,
    });
    fireEvent.pointerUp(canvas, {
      ...atWorld(3, 2),
      pointerId: 2,
      pointerType: "mouse",
      button: 0,
    });
    const deployed = useGameStore
      .getState()
      .session.state.operatives.find((o) => o.deployed)!;
    expect(deployed.position).toEqual({ x: 3, y: 2 });

    // 切换测距工具按钮
    fireEvent.click(screen.getByTestId("tool-measure"));
    expect(useGameStore.getState().activeTool).toBe("measure");
    expect(screen.getByTestId("tool-measure").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("notice-banner").textContent).toContain("测距工具");
    const stateBeforeMeasure = useGameStore.getState().session.state;
    const replayBeforeMeasure = useGameStore.getState().session.replay;

    // 起点 (3,2) 吸附已部署干员，拖到 (9,2)：中心距 6.00″
    fireEvent.pointerDown(canvas, {
      ...atWorld(3, 2),
      pointerId: 3,
      pointerType: "mouse",
      button: 0,
    });
    fireEvent.pointerMove(canvas, {
      ...atWorld(9, 2),
      pointerId: 3,
      pointerType: "mouse",
    });
    const measureResult = useGameStore.getState().measureResult!;
    expect(measureResult).toBeTruthy();
    expect(measureResult.attackerId).toBe(deployed.id);
    expect(measureResult.distanceIn).toBeCloseTo(6, 5);
    expect(measureResult.label).toBe("6.00″");
    expect(measureResult.weapons.length).toBeGreaterThan(0);
    expect(["ok", "partial", "fail", "neutral"]).toContain(measureResult.verdict);
    const readout = screen.getByTestId("measure-readout");
    expect(readout.textContent).toContain("测距 6.00″");
    expect(readout.textContent).toContain(defaultOperativeLabel(deployed.id));
    expect(readout.getAttribute("style")).toContain(hexToRgb(measureResult.color));
    fireEvent.pointerUp(canvas, {
      ...atWorld(9, 2),
      pointerId: 3,
      pointerType: "mouse",
      button: 0,
    });
    // 测距只读：对局状态与回放引用完全不变
    expect(useGameStore.getState().session.state).toBe(stateBeforeMeasure);
    expect(useGameStore.getState().session.replay).toBe(replayBeforeMeasure);
    expect(useGameStore.getState().measureResult?.label).toBe("6.00″");

    fireEvent.click(within(readout).getByRole("button", { name: "清除测距线" }));
    expect(useGameStore.getState().measureResult).toBeNull();
    expect(screen.queryByTestId("measure-readout")).toBeNull();

    // 新开一局：表单输入种子并提交
    const seedInput = screen.getByTestId("seed-input");
    fireEvent.change(seedInput, { target: { value: "m6-ui-reset" } });
    fireEvent.click(screen.getByTestId("new-game-btn"));
    const reset = useGameStore.getState();
    expect(reset.error).toBeNull();
    expect(reset.session.state.rng.seed).toBe("m6-ui-reset");
    expect(reset.session.state.phase).toBe("setup");
    expect(reset.session.replay.steps).toHaveLength(0);
    expect(reset.log).toHaveLength(1);
    expect(screen.getByTestId("phase-steps").textContent).toContain("准备");
    expect(screen.queryByTestId("measure-readout")).toBeNull();
    expect(screen.getByTestId("action-start_deployment")).toBeTruthy();
    expect(container.textContent).toContain("准备阶段");

    // 空种子被拒绝：状态保持上一局，错误横幅提示 N2
    fireEvent.change(screen.getByTestId("seed-input"), { target: { value: "   " } });
    fireEvent.click(screen.getByTestId("new-game-btn"));
    expect(useGameStore.getState().session.state.rng.seed).toBe("m6-ui-reset");
    expect(useGameStore.getState().error).toContain("随机种子不能为空");
    expect(screen.getByTestId("error-banner").textContent).toContain("随机种子不能为空");
  });
});
