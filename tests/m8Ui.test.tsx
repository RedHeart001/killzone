// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KnowledgeConsole } from "../src/app/knowledge/KnowledgeConsole";

/**
 * M8 校验台 UI 测试（jsdom + @testing-library/react + mock fetch）：
 * - 手动触发检测按钮调用 `/api/knowledge/detect`，无定时轮询 / 自动写库请求；
 * - 只有数据卡数值类（且来源 kind=datasheet）候选才渲染采纳按钮；
 *   规则类、任务包类、背景书、军表失效、移除条目、文本变更均无采纳按钮；
 * - 采纳 / 忽略 / 回退各自调用对应 API 并更新界面；回退保留旧快照；
 * - 服务端 422 拒绝时显示错误横幅且当前台账不变。
 */

interface SourceVM {
  id: string;
  kind: string;
  channel: string;
  title: string;
  localPath: string | null;
  localVersion: string | null;
  upstreamVersion: string | null;
  localHash: string | null;
  upstreamHash: string | null;
  checkedAt: number | null;
  status: string;
}

interface CandidateVM {
  id: string;
  sourceId: string;
  diffType: string;
  path: string;
  oldValue: string | null;
  newValue: string | null;
  autoAppliable: boolean;
  decision: string;
  detectedAt: number;
}

interface SnapshotVM {
  id: string;
  createdAt: number;
  sourceId: string;
  diffIds: string[];
  note: string | null;
  snapshotDir: string;
  dataHash: string;
  parentId: string | null;
  rollbackOf: string | null;
  active: boolean;
}

interface StateVM {
  generatedAt: number;
  edition: string;
  sources: SourceVM[];
  candidates: CandidateVM[];
  snapshots: SnapshotVM[];
  activeSnapshotId: string;
  report: string;
  counts: {
    sources: number;
    pending: number;
    accepted: number;
    ignored: number;
    staleSources: number;
    snapshots: number;
  };
  notices: { sourceId: string; level: string; message: string }[];
}

function makeState(): StateVM {
  const base = 1_800_000_000_000;
  const sources: SourceVM[] = [
    {
      id: "team_legionary",
      kind: "datasheet",
      channel: "official_download",
      title: "Legionaries 队伍规则（[LG]）",
      localPath: "data/sources/official/legionaries.pdf",
      localVersion: "kt3-lg-2026-10-28",
      upstreamVersion: "kt3-lg-2026-11-11",
      localHash: "a".repeat(64),
      upstreamHash: "b".repeat(64),
      checkedAt: base + 5000,
      status: "stale",
    },
    {
      id: "kt_core_rules_update",
      kind: "core_rules",
      channel: "official_download",
      title: "Core Rules: Update Log（[UL]）",
      localPath: "data/sources/official/update.pdf",
      localVersion: "kt3-ulog-2026-11",
      upstreamVersion: "kt3-ulog-2026-12",
      localHash: null,
      upstreamHash: "c".repeat(64),
      checkedAt: base + 5000,
      status: "stale",
    },
    {
      id: "roster_alpha",
      kind: "roster",
      channel: "local_pdf",
      title: "已保存军表 Alpha",
      localPath: "data/rosters/alpha.ros",
      localVersion: "roster-local",
      upstreamVersion: "roster-local",
      localHash: "d".repeat(64),
      upstreamHash: "d".repeat(64),
      checkedAt: base + 5000,
      status: "stale",
    },
    {
      id: "lore_core",
      kind: "lore",
      channel: "local_pdf",
      title: "核心背景书",
      localPath: "data/sources/lore/core.pdf",
      localVersion: "1.0",
      upstreamVersion: "1.0",
      localHash: "e".repeat(64),
      upstreamHash: "e".repeat(64),
      checkedAt: base + 5000,
      status: "ok",
    },
  ];
  const candidates: CandidateVM[] = [
    {
      id: "cand_num",
      sourceId: "team_legionary",
      diffType: "value_change",
      path: "weapon.legionary.chainsword.dmgNormal",
      oldValue: "3",
      newValue: "4",
      autoAppliable: true,
      decision: "pending",
      detectedAt: base + 5000,
    },
    {
      id: "cand_add",
      sourceId: "team_legionary",
      diffType: "added",
      path: "weapon.legionary.chaos_talisman.atk",
      oldValue: null,
      newValue: "3",
      autoAppliable: true,
      decision: "pending",
      detectedAt: base + 5000,
    },
    {
      id: "cand_rule",
      sourceId: "kt_core_rules_update",
      diffType: "text_change",
      path: "core_rules.version",
      oldValue: "kt3-ulog-2026-11",
      newValue: "kt3-ulog-2026-12",
      autoAppliable: false,
      decision: "pending",
      detectedAt: base + 5000,
    },
    {
      id: "cand_roster",
      sourceId: "roster_alpha",
      diffType: "roster_stale",
      path: "team_legionary::weapon.legionary.chainsword.dmgNormal",
      oldValue: "3",
      newValue: "4",
      autoAppliable: false,
      decision: "pending",
      detectedAt: base + 5000,
    },
    {
      id: "cand_removed",
      sourceId: "team_legionary",
      diffType: "removed",
      path: "operative.legionary.aspiring_champion.leader",
      oldValue: "true",
      newValue: null,
      autoAppliable: false,
      decision: "pending",
      detectedAt: base + 5000,
    },
    {
      // 防御性用例：即使服务端载荷异常把规则源候选标成 autoAppliable，界面也按来源 kind 隐藏采纳按钮
      id: "cand_spoof",
      sourceId: "kt_core_rules_update",
      diffType: "value_change",
      path: "core_rules.pages",
      oldValue: "9",
      newValue: "10",
      autoAppliable: true,
      decision: "pending",
      detectedAt: base + 5000,
    },
  ];
  const snapshots: SnapshotVM[] = [
    {
      id: "snap_seed",
      createdAt: base,
      sourceId: "seed",
      diffIds: [],
      note: "初始基线",
      snapshotDir: "snapshots/20270115T080000000Z_seed_11111111",
      dataHash: "1".repeat(64),
      parentId: null,
      rollbackOf: null,
      active: false,
    },
    {
      id: "snap_accepted",
      createdAt: base + 6000,
      sourceId: "team_legionary",
      diffIds: ["cand_prev"],
      note: "采纳 weapon.legionary.chainsword.atk: 4 → 5",
      snapshotDir: "snapshots/20270115T080006000Z_team_legionary_22222222",
      dataHash: "2".repeat(64),
      parentId: "snap_seed",
      rollbackOf: null,
      active: true,
    },
  ];
  return {
    generatedAt: base + 7000,
    edition: "kt3-ulog-2026-11",
    sources,
    candidates,
    snapshots,
    activeSnapshotId: "snap_accepted",
    report: [
      "[检测报告] 2027-01-15 08:00 UTC",
      "说明：手动触发 · 只出候选，不自动写库；规则类与军表类无采纳按钮，采纳数值类会生成不可变快照。",
      "",
      "源：Legionaries 队伍规则（[LG]）（数据卡 / 渠道：official_download，id: team_legionary）",
      "  [数值] weapon.legionary.chainsword.dmgNormal    3 → 4    [可采纳]（数值变更 / pending）",
      "源：已保存军表 Alpha（已保存军表 / 渠道：local_pdf，id: roster_alpha）",
      "  [军表] team_legionary::weapon.legionary.chainsword.dmgNormal    3 → 4    [需人工]（军表失效 / pending）",
    ].join("\n"),
    counts: {
      sources: sources.length,
      pending: candidates.length,
      accepted: 0,
      ignored: 0,
      staleSources: sources.filter((s) => s.status === "stale").length,
      snapshots: snapshots.length,
    },
    notices: [
      { sourceId: "team_legionary", level: "warn", message: "发现 2 处字段差异（新增 pending 2 条；数值类 2 条）" },
      { sourceId: "kt_core_rules_update", level: "warn", message: "版本级标识变化：新增 pending 1 条（需人工，无采纳按钮）" },
    ],
  };
}

function jsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as unknown as Response;
}

function cloneState(state: StateVM): StateVM {
  return JSON.parse(JSON.stringify(state)) as StateVM;
}

function recomputeCounts(state: StateVM): void {
  state.counts.pending = state.candidates.filter((c) => c.decision === "pending").length;
  state.counts.accepted = state.candidates.filter((c) => c.decision === "accepted").length;
  state.counts.ignored = state.candidates.filter((c) => c.decision === "ignored").length;
  state.counts.snapshots = state.snapshots.length;
  state.counts.sources = state.sources.length;
  state.counts.staleSources = state.sources.filter((s) => s.status === "stale").length;
}

interface MockOptions {
  rejectAcceptId?: string;
  rejectMessage?: string;
}

function installMockApi(initial: StateVM, options: MockOptions = {}) {
  let state = cloneState(initial);
  let snapshotSeq = 0;
  const calls: { url: string; method: string; body?: string }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: typeof init?.body === "string" ? init.body : undefined });

    if (url === "/api/knowledge/state" && method === "GET") {
      return jsonResponse(state);
    }
    if (url === "/api/knowledge/detect" && method === "POST") {
      state = cloneState(state);
      const detectedAt = state.generatedAt + 1000;
      if (!state.candidates.some((c) => c.id === "cand_new")) {
        state.candidates.push({
          id: "cand_new",
          sourceId: "team_legionary",
          diffType: "value_change",
          path: "weapon.legionary.chainsword.critDamage",
          oldValue: "4",
          newValue: "5",
          autoAppliable: true,
          decision: "pending",
          detectedAt,
        });
      }
      state.notices = [
        { sourceId: "team_legionary", level: "warn", message: "发现 1 处字段差异（新增 pending 1 条；数值类 1 条）" },
      ];
      recomputeCounts(state);
      return jsonResponse(state);
    }
    const acceptMatch = /^\/api\/knowledge\/candidates\/([^/]+)\/accept$/.exec(url);
    if (acceptMatch && method === "POST") {
      const id = decodeURIComponent(acceptMatch[1]!);
      if (options.rejectAcceptId === id) {
        return jsonResponse(
          { error: options.rejectMessage ?? "该候选只能人工处理（规则类 / 军表类无采纳入口）", code: "MANUAL_ONLY" },
          422,
        );
      }
      state = cloneState(state);
      const candidate = state.candidates.find((c) => c.id === id);
      if (!candidate) return jsonResponse({ error: "候选不存在", code: "NOT_FOUND" }, 404);
      candidate.decision = "accepted";
      for (const snapshot of state.snapshots) snapshot.active = false;
      snapshotSeq += 1;
      const newId = `snap_accept_${snapshotSeq}`;
      state.snapshots.push({
        id: newId,
        createdAt: state.generatedAt + 2000,
        sourceId: candidate.sourceId,
        diffIds: [candidate.id],
        note: `采纳 ${candidate.path}`,
        snapshotDir: `snapshots/20270115T080009000Z_${candidate.sourceId}_${snapshotSeq}`,
        dataHash: String(snapshotSeq).repeat(64).slice(0, 64),
        parentId: state.activeSnapshotId,
        rollbackOf: null,
        active: true,
      });
      state.activeSnapshotId = newId;
      recomputeCounts(state);
      return jsonResponse(state);
    }
    const ignoreMatch = /^\/api\/knowledge\/candidates\/([^/]+)\/ignore$/.exec(url);
    if (ignoreMatch && method === "POST") {
      const id = decodeURIComponent(ignoreMatch[1]!);
      state = cloneState(state);
      const candidate = state.candidates.find((c) => c.id === id);
      if (!candidate) return jsonResponse({ error: "候选不存在", code: "NOT_FOUND" }, 404);
      candidate.decision = "ignored";
      recomputeCounts(state);
      return jsonResponse(state);
    }
    const rollbackMatch = /^\/api\/knowledge\/snapshots\/([^/]+)\/rollback$/.exec(url);
    if (rollbackMatch && method === "POST") {
      const targetId = decodeURIComponent(rollbackMatch[1]!);
      state = cloneState(state);
      const target = state.snapshots.find((s) => s.id === targetId);
      if (!target) return jsonResponse({ error: "快照不存在", code: "NOT_FOUND" }, 404);
      const previousActive = state.activeSnapshotId;
      for (const snapshot of state.snapshots) snapshot.active = false;
      snapshotSeq += 1;
      const rollbackId = `snap_rollback_${snapshotSeq}`;
      state.snapshots.push({
        id: rollbackId,
        createdAt: state.generatedAt + 3000,
        sourceId: "rollback",
        diffIds: [],
        note: `回退到快照 ${targetId}（新建回退快照，不改写旧快照）`,
        snapshotDir: `snapshots/20270115T080010000Z_rollback_${snapshotSeq}`,
        dataHash: target.dataHash,
        parentId: previousActive,
        rollbackOf: targetId,
        active: true,
      });
      // 旧快照 target 保留为非活动快照，新回退快照成为唯一活动快照
      target.active = false;
      state.activeSnapshotId = rollbackId;
      recomputeCounts(state);
      return jsonResponse(state);
    }
    return jsonResponse({ error: `未模拟的接口 ${method} ${url}`, code: "NOT_FOUND" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);
  return { fetchMock, calls, getState: () => state };
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("M8 知识库校验台 UI（jsdom）", () => {
  it("首屏只 GET 一次状态；只有数值类数据卡候选有采纳按钮，规则/军表/移除/文本均无采纳按钮", async () => {
    const api = installMockApi(makeState());
    const { container } = render(<KnowledgeConsole />);

    await screen.findByTestId("candidates-table");
    expect(screen.getByRole("heading", { level: 1, name: "知识库校验台" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /返回棋盘/ }).getAttribute("href")).toBe("/");
    expect(screen.getByTestId("count-sources").textContent).toBe("4");
    expect(screen.getByTestId("count-pending").textContent).toBe("6");
    expect(screen.getByTestId("count-snapshots").textContent).toBe("2");
    expect(screen.getByTestId("active-snapshot-id").textContent).toBe("snap_accepted");
    expect(container.textContent).toContain("没有采纳按钮");
    expect(container.textContent).toContain("无定时任务、无自动写库");
    expect(screen.getByTestId("knowledge-report").textContent).toContain("只出候选，不自动写库");

    // 初始加载只请求一次 state；没有任何定时轮询 / 自动检测
    expect(api.calls).toEqual([{ url: "/api/knowledge/state", method: "GET", body: undefined }]);

    // 数值变更 / 新增条目：有采纳按钮
    for (const id of ["cand_num", "cand_add"]) {
      const row = screen.getByTestId(`candidate-row-${id}`);
      expect(within(row).getByTestId(`accept-candidate-${id}`)).toBeTruthy();
      expect(within(row).getByTestId(`ignore-candidate-${id}`)).toBeTruthy();
    }

    // 规则 / 军表 / 移除 / 文本 / 伪造自动标记：无采纳按钮，只显示需人工徽标
    for (const id of ["cand_rule", "cand_roster", "cand_removed", "cand_spoof"]) {
      const row = screen.getByTestId(`candidate-row-${id}`);
      expect(within(row).queryByTestId(`accept-candidate-${id}`)).toBeNull();
      expect(within(row).getByTestId(`manual-only-${id}`).textContent).toContain("无采纳按钮");
      expect(within(row).getByTestId(`ignore-candidate-${id}`)).toBeTruthy();
    }
    expect(container.querySelectorAll('[data-testid^="accept-candidate-"]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-testid^="manual-only-"]')).toHaveLength(4);

    // 快照列表：当前活动快照无回退按钮，旧快照有回退按钮
    const activeRow = screen.getByTestId("snapshot-row-snap_accepted");
    expect(activeRow.getAttribute("data-active")).toBe("true");
    expect(within(activeRow).queryByTestId("rollback-snapshot-snap_accepted")).toBeNull();
    expect(within(activeRow).getByText("当前活动")).toBeTruthy();
    const oldRow = screen.getByTestId("snapshot-row-snap_seed");
    expect(oldRow.getAttribute("data-active")).toBe("false");
    expect(within(oldRow).getByTestId("rollback-snapshot-snap_seed")).toBeTruthy();
    expect(within(oldRow).getByText(/20270115T080000000Z_seed_11111111/)).toBeTruthy();

    // 来源台账与最近检测提示
    expect(screen.getByTestId("source-row-team_legionary").getAttribute("data-status")).toBe("stale");
    expect(screen.getByTestId("source-row-lore_core").getAttribute("data-status")).toBe("ok");
    expect(container.textContent).toContain("版本级标识变化：新增 pending 1 条");
  });

  it("点击检测 / 采纳 / 忽略 / 回退分别调用正确 API 并更新界面，全程无额外轮询", async () => {
    const api = installMockApi(makeState());
    const { container } = render(<KnowledgeConsole />);
    await screen.findByTestId("candidates-table");

    // 1) 手动检测
    fireEvent.click(screen.getByTestId("knowledge-detect-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("count-pending").textContent).toBe("7");
    });
    expect(screen.getByTestId("candidate-row-cand_new")).toBeTruthy();
    expect(screen.getByTestId("accept-candidate-cand_new")).toBeTruthy();

    // 2) 采纳数值候选
    fireEvent.click(screen.getByTestId("accept-candidate-cand_num"));
    await waitFor(() => {
      expect(screen.getByTestId("candidate-row-cand_num").getAttribute("data-decision")).toBe("accepted");
    });
    expect(screen.queryByTestId("accept-candidate-cand_num")).toBeNull();
    expect(screen.getByTestId("active-snapshot-id").textContent).toBe("snap_accept_1");
    expect(screen.getByTestId("snapshot-row-snap_accept_1").getAttribute("data-active")).toBe("true");
    expect(screen.getByTestId("count-snapshots").textContent).toBe("3");
    expect(container.textContent).toContain("已生成新快照");

    // 3) 忽略规则候选
    fireEvent.click(screen.getByTestId("ignore-candidate-cand_rule"));
    await waitFor(() => {
      expect(screen.getByTestId("candidate-row-cand_rule").getAttribute("data-decision")).toBe("ignored");
    });
    expect(screen.queryByTestId("ignore-candidate-cand_rule")).toBeNull();
    expect(screen.getByTestId("count-ignored").textContent).toBe("1");

    // 4) 回退到旧快照
    fireEvent.click(screen.getByTestId("rollback-snapshot-snap_seed"));
    await waitFor(() => {
      expect(screen.getByTestId("active-snapshot-id").textContent).toBe("snap_rollback_2");
    });
    const rollbackRow = screen.getByTestId("snapshot-row-snap_rollback_2");
    expect(rollbackRow.getAttribute("data-active")).toBe("true");
    expect(rollbackRow.textContent).toContain("当前活动");
    expect(within(rollbackRow).queryByTestId("rollback-snapshot-snap_rollback_2")).toBeNull();
    // 旧快照全部保留（仍可回退），旧快照路径与备注不变
    expect(screen.getByTestId("snapshot-row-snap_seed").getAttribute("data-active")).toBe("false");
    expect(screen.getByTestId("rollback-snapshot-snap_seed")).toBeTruthy();
    expect(screen.getByTestId("snapshot-row-snap_accept_1")).toBeTruthy();
    expect(screen.getByTestId("count-snapshots").textContent).toBe("4");

    // 请求序列与请求体精确核对：1 次 GET + 4 次用户点击的 POST，无轮询 / 自动写库
    expect(api.calls).toEqual([
      { url: "/api/knowledge/state", method: "GET", body: undefined },
      { url: "/api/knowledge/detect", method: "POST", body: "{}" },
      { url: "/api/knowledge/candidates/cand_num/accept", method: "POST", body: "{}" },
      { url: "/api/knowledge/candidates/cand_rule/ignore", method: "POST", body: "{}" },
      { url: "/api/knowledge/snapshots/snap_seed/rollback", method: "POST", body: "{}" },
    ]);
    expect(api.calls.filter((c) => c.url === "/api/knowledge/detect")).toHaveLength(1);
  });

  it("采纳被服务端 422 拒绝时显示错误横幅，当前台账与快照保持不变", async () => {
    const api = installMockApi(makeState(), {
      rejectAcceptId: "cand_num",
      rejectMessage: "该候选属于规则类 / 军表类 / 移除或文本变更，只能人工处理或忽略",
    });
    render(<KnowledgeConsole />);
    await screen.findByTestId("candidates-table");

    fireEvent.click(screen.getByTestId("accept-candidate-cand_num"));
    const alert = await screen.findByTestId("knowledge-error");
    expect(alert.textContent).toContain("只能人工处理或忽略");
    expect(screen.getByTestId("count-snapshots").textContent).toBe("2");
    expect(screen.getByTestId("active-snapshot-id").textContent).toBe("snap_accepted");
    expect(screen.getByTestId("candidate-row-cand_num").getAttribute("data-decision")).toBe("pending");
    expect(screen.getByTestId("accept-candidate-cand_num")).toBeTruthy();

    // 错误横幅可关闭，关闭后不改变状态
    fireEvent.click(within(alert).getByRole("button", { name: "关闭" }));
    await waitFor(() => {
      expect(screen.queryByTestId("knowledge-error")).toBeNull();
    });
    expect(screen.getByTestId("count-snapshots").textContent).toBe("2");
  });
});
