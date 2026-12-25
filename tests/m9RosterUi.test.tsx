// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GameShell as Page } from "../src/ui/GameShell";
import { defaultAlphaRoster } from "../src/data/defaultRosters";
import { exportRos } from "../src/data/ros";
import { rosterToOperatives, type Roster } from "../src/data/roster";
import { exportRosz } from "../src/data/rosz";
import { stateHash } from "../src/engine/canonical";
import { createInitialUiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";

/**
 * Stage 50（§55）：`.ros/.rosz` 军表上传 / 导出入口（jsdom）。
 *
 * - 上传合法 `.ros` / `.rosz`：只保存为待用军表并切换该侧队伍选择，不改当前对局；
 * - 点「新开一局」后干员与 `rosterToOperatives` 一致；
 * - 坏 XML / 多 force / 非 Legionaries 被拒绝并写中文错误日志，不改当前对局与已选军表；
 * - 导出按钮在有军表定义时可用，点击后准备下载并写日志；快照恢复会话禁用。
 */

function customRoster(): Roster {
  const base = defaultAlphaRoster();
  return {
    ...base,
    name: "Imported Strike Team",
    points: 95,
    operatives: base.operatives.map((op) => ({ ...op, id: `imp-${op.id}` })),
  };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return copy.buffer;
}

function fileOf(name: string, content: string | Uint8Array, type: string): File {
  if (typeof content === "string") return new File([content], name, { type });
  return new File([toArrayBuffer(content)], name, { type });
}

const BROKEN_XML = "<roster><forces></roster>";
const TWO_FORCES_XML = '<roster name="Two"><forces><force/><force/></forces></roster>';
const AOD_XML =
  '<roster name="Angels"><forces><force><selections><selection id="aod-1" name="Assault Intercessor Sergeant" type="model"><selections/></selection></selections></force></forces></roster>';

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
    useGameStore.setState(createInitialUiState("stage50-ui"));
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Stage 50 军表导入导出 UI（jsdom，§55）", () => {
  it("上传 .ros：保存待用军表、不改当前会话；点「新开一局」后干员与 rosterToOperatives 一致", async () => {
    const custom = customRoster();
    render(<Page />);
    const before = useGameStore.getState();
    const beforeHash = stateHash(before.session.state);

    fireEvent.change(screen.getByTestId("alpha-roster-file"), {
      target: { files: [fileOf("strike.ros", exportRos(custom), "application/xml")] },
    });

    await waitFor(() => {
      expect(useGameStore.getState().alphaCustomRoster).not.toBeNull();
    });
    const afterUpload = useGameStore.getState();
    expect(afterUpload.alphaCustomRoster).toEqual(custom);
    expect(afterUpload.session).toBe(before.session);
    expect(stateHash(afterUpload.session.state)).toBe(beforeHash);
    expect(afterUpload.log.at(-1)?.text).toBe("导入军表");
    expect(screen.getByTestId("roster-picker-status").textContent).toContain("Imported Strike Team");
    expect(screen.getByTestId("alpha-roster-pending")).toBeTruthy();
    expect(screen.getByTestId("alpha-roster-clear")).toBeTruthy();

    // 点新开一局：用导入的军表取代 Alpha 默认军表
    fireEvent.click(screen.getByTestId("new-game-btn"));
    const afterNew = useGameStore.getState();
    expect(afterNew.error).toBeNull();
    const expectedAlpha = rosterToOperatives(custom, "alpha");
    expect(afterNew.session.state.operatives.slice(0, expectedAlpha.length)).toEqual(expectedAlpha);
    expect(afterNew.session.rosters?.alpha).toEqual(custom);
    expect(screen.queryByTestId("alpha-roster-pending")).toBeNull();
    expect((screen.getByTestId("alpha-export-ros") as HTMLButtonElement).disabled).toBe(false);
  });

  it("上传 .rosz（ZIP）：待用军表生效并可清除；清除后新开一局回到默认编成", async () => {
    const custom = customRoster();
    render(<Page />);
    fireEvent.change(screen.getByTestId("beta-roster-file"), {
      target: { files: [fileOf("strike.rosz", new Uint8Array(exportRosz(custom)), "application/zip")] },
    });
    await waitFor(() => {
      expect(useGameStore.getState().betaCustomRoster).not.toBeNull();
    });
    expect(useGameStore.getState().log.at(-1)?.detail).toContain(".rosz");

    fireEvent.click(screen.getByTestId("beta-roster-clear"));
    expect(useGameStore.getState().betaCustomRoster).toBeNull();
    expect(useGameStore.getState().log.at(-1)?.text).toBe("清除自定义军表");
    expect(screen.queryByTestId("beta-roster-clear")).toBeNull();

    fireEvent.click(screen.getByTestId("new-game-btn"));
    const afterNew = useGameStore.getState();
    const defaultIds = defaultAlphaRoster().operatives.map((op) => op.id);
    expect(afterNew.session.state.operatives.slice(0, defaultIds.length).map((op) => op.id)).toEqual(
      defaultIds,
    );
  });

  it("拒绝坏 XML / 多 force / 非 Legionaries：显示错误、不改当前会话与已选军表", async () => {
    render(<Page />);
    const before = useGameStore.getState();

    fireEvent.change(screen.getByTestId("alpha-roster-file"), {
      target: { files: [fileOf("broken.ros", BROKEN_XML, "application/xml")] },
    });
    await waitFor(() => {
      expect(useGameStore.getState().error).not.toBeNull();
    });
    let state = useGameStore.getState();
    expect(state.alphaCustomRoster).toBeNull();
    expect(state.session).toBe(before.session);
    expect(state.log.at(-1)?.text).toBe("导入军表被拒绝");
    expect(screen.getByTestId("error-banner").textContent).toContain("broken.ros");

    fireEvent.change(screen.getByTestId("alpha-roster-file"), {
      target: { files: [fileOf("two.ros", TWO_FORCES_XML, "application/xml")] },
    });
    await waitFor(() => {
      expect(useGameStore.getState().log.at(-1)?.detail).toContain("恰好包含 1 个 <force>");
    });
    state = useGameStore.getState();
    expect(state.alphaCustomRoster).toBeNull();
    expect(state.session).toBe(before.session);

    fireEvent.change(screen.getByTestId("beta-roster-file"), {
      target: { files: [fileOf("angels.ros", AOD_XML, "application/xml")] },
    });
    await waitFor(() => {
      expect(useGameStore.getState().log.at(-1)?.detail).toContain("只支持 Legionaries 数据卡");
    });
    state = useGameStore.getState();
    expect(state.betaCustomRoster).toBeNull();
    expect(state.session).toBe(before.session);
  });

  it("导出当前会话军表：点击写日志并准备下载；快照恢复会话禁用导出", async () => {
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:stage50");
    const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<Page />);
    // 默认会话有军表定义，导出按钮可用
    const exportRosBtn = screen.getByTestId("alpha-export-ros") as HTMLButtonElement;
    expect(exportRosBtn.disabled).toBe(false);
    fireEvent.click(exportRosBtn);
    const state = useGameStore.getState();
    expect(state.error).toBeNull();
    expect(state.log.at(-1)?.text).toBe("导出军表");
    expect(state.notice).toContain("已准备 Alpha 军表");
    expect(state.notice).toContain(".ros");
    expect(screen.getByTestId("notice-banner").textContent).toContain("已准备 Alpha 军表");
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeUrl).toHaveBeenCalledWith("blob:stage50");

    // 导出 .rosz
    fireEvent.click(screen.getByTestId("alpha-export-rosz"));
    expect(useGameStore.getState().log.at(-1)?.detail).toContain(".rosz");
    expect(createUrl).toHaveBeenCalledTimes(2);
    expect(click).toHaveBeenCalledTimes(2);

    // 模拟从快照恢复（没有 rosters）：导出按钮禁用
    act(() => {
      const current = useGameStore.getState();
      useGameStore.setState({
        ...current,
        session: { ...current.session, rosters: undefined },
      });
    });
    cleanup();
    render(<Page />);
    expect((screen.getByTestId("alpha-export-ros") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("beta-export-rosz") as HTMLButtonElement).disabled).toBe(true);
  });
});
