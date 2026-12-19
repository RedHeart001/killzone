import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { GET as getStateRoute } from "../src/app/api/knowledge/state/route";
import { POST as detectRoute } from "../src/app/api/knowledge/detect/route";
import { POST as acceptRoute } from "../src/app/api/knowledge/candidates/[id]/accept/route";
import { POST as ignoreRoute } from "../src/app/api/knowledge/candidates/[id]/ignore/route";
import { POST as rollbackRoute } from "../src/app/api/knowledge/snapshots/[id]/rollback/route";
import { KT3_PARAMS } from "../src/engine/params";
import {
  buildLegionariesDataset,
  LEGIONARY_DATASET_SOURCE_ID,
  OFFICIAL_PDF_PATHS,
  SEED_SOURCE_DEFS,
} from "../src/knowledge/catalog";
import { classifyFieldDiff, diffVersionIdentity, isAutoAppliableCandidate } from "../src/knowledge/diff";
import { hashDataset, hashFields, hashKnowledgeValue } from "../src/knowledge/hash";
import {
  KnowledgeError,
  type KnowledgeConsoleState,
  type SnapshotPayload,
  type UpstreamProbeResult,
} from "../src/knowledge/types";
import { parseSnapshotPayload } from "../src/knowledge/snapshot";
import { countPdfPages, hashFileSha256 } from "../src/server/knowledgeProbe";
import {
  createKnowledgeService,
  parseProbeOverrides,
  resetDefaultKnowledgeServiceForTests,
  type KnowledgeService,
} from "../src/server/knowledgeService";

/**
 * M8 知识库校验台测试（v4 §4.2 / 表 6-1 M8）：
 * - 种子台账与初始基线快照；
 * - 手动检测只产 pending 候选，不自动写活动数据、不建快照；
 * - 上游哈希 / 字段变化产出 pending 候选，重复检测去重；
 * - 只有数据卡数值变更 / 新增条目可采纳，生成新不可变快照；旧快照只增不改、可回退；
 * - 规则类、任务包类、背景书、军表类、移除类、文本类无采纳入口，服务端一律拒绝；
 * - 上游建表变化把引用它的军表标 stale；忽略不写库；
 * - 默认离线探针（本地 manifest / 本地 PDF 指纹）；快照防篡改；
 * - HTTP Route Handler 全流程（state / detect / accept / ignore / rollback / 错误码）。
 */

interface ServiceFixture {
  service: KnowledgeService;
  rootDir: string;
}

const tempDirs: string[] = [];
const services: KnowledgeService[] = [];

function newService(): ServiceFixture {
  const rootDir = mkdtempSync(join(tmpdir(), "kz-m8-"));
  tempDirs.push(rootDir);
  let clock = 1_800_000_000_000;
  const service = createKnowledgeService({
    rootDir,
    now: () => {
      clock += 1000;
      return clock;
    },
  });
  services.push(service);
  return { service, rootDir };
}

function expectKnowledgeError(fn: () => unknown, code: KnowledgeError["code"]): KnowledgeError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(KnowledgeError);
    expect((error as KnowledgeError).code).toBe(code);
    return error as KnowledgeError;
  }
  throw new Error(`期望抛出 KnowledgeError(${code})，但调用成功`);
}

function walkFiles(dir: string, base = dir): Record<string, string> {
  const out: Record<string, string> = {};
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      Object.assign(out, walkFiles(full, base));
    } else {
      out[relative(base, full).replaceAll("\\", "/")] = readFileSync(full).toString("base64");
    }
  }
  return out;
}

function snapshotFiles(rootDir: string): Record<string, string> {
  return walkFiles(join(rootDir, "snapshots"));
}

function pickPaths() {
  const baseline = buildLegionariesDataset();
  const valuePath = Object.keys(baseline).find(
    (key) => key.startsWith("weapon.legionary.") && key.endsWith(".dmgNormal"),
  );
  const rulesPath = Object.keys(baseline).find(
    (key) => key.startsWith("weapon.legionary.") && key.endsWith(".rules"),
  );
  const removePath = Object.keys(baseline).find(
    (key) => key.startsWith("operative.legionary.") && key.endsWith(".leader"),
  );
  if (!valuePath || !rulesPath || !removePath) throw new Error("基线数据集缺少预期字段路径");
  const oldValue = baseline[valuePath]!;
  const newValue = String(Number(oldValue) + 1);
  return { baseline, valuePath, rulesPath, removePath, oldValue, newValue };
}

function numericProbe(
  baseline: Record<string, string>,
  valuePath: string,
  newValue: string,
  extra?: Record<string, string>,
): UpstreamProbeResult {
  const dataset: Record<string, string> = { ...baseline, [valuePath]: newValue, ...(extra ?? {}) };
  return {
    available: true,
    version: "kt3-lg-upstream-test",
    identity: { version: "kt3-lg-upstream-test" },
    dataset,
  };
}

function findCandidate(state: KnowledgeConsoleState, path: string) {
  const candidate = state.candidates.find((c) => c.path === path);
  if (!candidate) throw new Error(`找不到候选：${path}`);
  return candidate;
}

afterEach(() => {
  resetDefaultKnowledgeServiceForTests();
  for (const service of services.splice(0)) {
    try {
      service.close();
    } catch {
      // 已由 reset 关闭
    }
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 });
  }
});

describe("M8 纯领域规则（差异分类 / 哈希 / 快照载荷 / 版本级）", () => {
  it("五类差异分类：只有数据卡数值变更与新增数值条目自动可采纳", () => {
    expect(classifyFieldDiff("weapon.a.dmg", "3", "4")).toMatchObject({
      diffType: "value_change",
      autoAppliable: true,
    });
    expect(classifyFieldDiff("weapon.a.atk", null, "3")).toMatchObject({
      diffType: "added",
      autoAppliable: true,
    });
    expect(classifyFieldDiff("weapon.a.dmg", "3", null)).toMatchObject({
      diffType: "removed",
      autoAppliable: false,
    });
    expect(classifyFieldDiff("weapon.a.rules", '["a"]', '["b"]')).toMatchObject({
      diffType: "text_change",
      autoAppliable: false,
    });
    expect(classifyFieldDiff("weapon.a.rules", null, "Devastating 1")).toMatchObject({
      diffType: "text_change",
      autoAppliable: false,
    });
    expect(classifyFieldDiff("operative.a.name", "A", "B")).toMatchObject({
      diffType: "text_change",
      autoAppliable: false,
    });

    expect(
      isAutoAppliableCandidate({ sourceKind: "datasheet", diffType: "value_change", autoAppliable: true }),
    ).toBe(true);
    expect(isAutoAppliableCandidate({ sourceKind: "datasheet", diffType: "added", autoAppliable: true })).toBe(true);
    expect(isAutoAppliableCandidate({ sourceKind: "datasheet", diffType: "removed", autoAppliable: true })).toBe(false);
    expect(isAutoAppliableCandidate({ sourceKind: "datasheet", diffType: "text_change", autoAppliable: true })).toBe(
      false,
    );
    expect(isAutoAppliableCandidate({ sourceKind: "core_rules", diffType: "value_change", autoAppliable: true })).toBe(
      false,
    );
    expect(isAutoAppliableCandidate({ sourceKind: "roster", diffType: "value_change", autoAppliable: true })).toBe(
      false,
    );
  });

  it("版本级 diff 只提示不自动采纳，背景书不产规则候选", () => {
    const core = diffVersionIdentity(
      "core_rules",
      { version: "v1", batch: "NOV", pages: 9 },
      { version: "v2", batch: "DEC", pages: 10 },
    );
    expect(core.map((d) => d.path)).toEqual(["core_rules.version", "core_rules.batch", "core_rules.pages"]);
    expect(core.every((d) => d.diffType === "text_change" && !d.autoAppliable)).toBe(true);

    const mission = diffVersionIdentity(
      "mission_pack",
      { version: "v1", missionCount: 0, missions: [] },
      { version: "v2", missionCount: 2, missions: ["m1", "m2"] },
    );
    expect(mission.some((d) => d.path === "mission_pack.missions")).toBe(true);
    expect(mission.every((d) => !d.autoAppliable && d.diffType === "text_change")).toBe(true);

    expect(
      diffVersionIdentity("lore", { title: "书", version: "1.0" }, { title: "书", version: "2.0", complete: false }),
    ).toEqual([]);
  });

  it("规范哈希键序稳定；快照载荷拒绝非法格式与数据哈希不一致", () => {
    expect(hashKnowledgeValue({ b: 1, a: { d: 2, c: 3 } })).toBe(
      hashKnowledgeValue({ a: { c: 3, d: 2 }, b: 1 }),
    );
    expect(hashDataset({ x: { b: "2", a: "1" } })).toBe(hashDataset({ x: { a: "1", b: "2" } }));

    const payload: SnapshotPayload = {
      format: "kz.knowledge.snapshot",
      version: 1,
      id: "snap_test",
      createdAt: 123,
      sourceId: "seed",
      diffIds: [],
      appliedCandidateIds: [],
      parentId: null,
      rollbackOf: null,
      note: "test",
      dataHash: hashDataset({ x: { a: "1" } }),
      dataset: { x: { a: "1" } },
    };
    expect(parseSnapshotPayload(payload).dataHash).toBe(payload.dataHash);
    expect(() => parseSnapshotPayload({ ...payload, format: "other" })).toThrow(KnowledgeError);
    expect(() => parseSnapshotPayload({ ...payload, dataHash: "bad" })).toThrow(KnowledgeError);
    expect(() => parseSnapshotPayload({ ...payload, dataset: { x: { a: 1 } } })).toThrow(KnowledgeError);
  });

  it("parseProbeOverrides 拒绝非法形状，接受显式轻量标识", () => {
    expect(parseProbeOverrides(undefined)).toEqual({});
    const parsed = parseProbeOverrides({
      team_x: { available: true, version: "v2", dataset: { "a.b": "1" }, hash: "h" },
      team_y: { available: false, reason: "离线" },
    });
    expect(parsed.team_x).toMatchObject({ available: true, version: "v2", dataset: { "a.b": "1" }, hash: "h" });
    expect(parsed.team_y).toEqual({ available: false, reason: "离线" });
    expectKnowledgeError(() => parseProbeOverrides([]), "BAD_INPUT");
    expectKnowledgeError(() => parseProbeOverrides({ team_x: { available: "yes" } }), "BAD_INPUT");
    expectKnowledgeError(() => parseProbeOverrides({ team_x: { available: true, dataset: [] } }), "BAD_INPUT");
  });
});

describe("M8 种子台账与初始基线快照", () => {
  it("首次构造写入 7 个知识源 + 1 份不可变基线快照，数据集来自已核实数据卡", () => {
    const { service, rootDir } = newService();
    const state = service.getState();
    const expectedIds = SEED_SOURCE_DEFS.map((d) => d.id).sort();

    expect(state.edition).toBe(KT3_PARAMS.edition);
    expect(state.sources.map((s) => s.id)).toEqual(expectedIds);
    expect(state.counts).toMatchObject({
      sources: 7,
      pending: 0,
      accepted: 0,
      ignored: 0,
      staleSources: 0,
      snapshots: 1,
    });
    expect(state.candidates).toEqual([]);
    expect(state.snapshots).toHaveLength(1);
    expect(state.snapshots[0]!.active).toBe(true);
    expect(state.activeSnapshotId).toBe(state.snapshots[0]!.id);
    expect(state.snapshots[0]!.sourceId).toBe("seed");

    const baseline = buildLegionariesDataset();
    expect(state.activeDataset).toEqual({ [LEGIONARY_DATASET_SOURCE_ID]: baseline });
    expect(hashDataset(state.activeDataset)).toBe(state.snapshots[0]!.dataHash);

    const team = state.sources.find((s) => s.id === LEGIONARY_DATASET_SOURCE_ID)!;
    expect(team).toMatchObject({
      kind: "datasheet",
      channel: "official_download",
      status: "ok",
      localHash: hashFields(baseline),
      upstreamHash: hashFields(baseline),
    });
    const bsdata = state.sources.find((s) => s.id === "bsdata_kt")!;
    expect(bsdata).toMatchObject({ kind: "datasheet", channel: "community_repo", status: "unknown" });
    expect(bsdata.localHash).toBeNull();
    expect(state.sources.some((s) => s.kind === "core_rules")).toBe(true);
    expect(state.sources.some((s) => s.kind === "mission_pack")).toBe(true);

    expect(state.report).toContain("[检测报告]");
    expect(state.report).toContain("手动触发 · 只出候选，不自动写库");
    expect(state.report).toContain("规则类与军表类无采纳按钮");

    expect(existsSync(join(rootDir, "db", "kz.db"))).toBe(true);
    const snapshotFile = join(rootDir, state.snapshots[0]!.snapshotDir, "snapshot.json");
    expect(existsSync(snapshotFile)).toBe(true);
    const payload = JSON.parse(readFileSync(snapshotFile, "utf8")) as SnapshotPayload;
    expect(payload.format).toBe("kz.knowledge.snapshot");
    expect(payload.version).toBe(1);
    expect(payload.dataHash).toBe(state.snapshots[0]!.dataHash);
    expect(payload.dataset).toEqual(state.activeDataset);
    expect(state.snapshots[0]!.snapshotDir.startsWith("snapshots/")).toBe(true);
  });
});

describe("M8 手动检测：只出 pending 候选，不自动写库", () => {
  it("构造上游数据集变化产出四类候选，活动数据与快照完全不变，重复检测去重", () => {
    const { service, rootDir } = newService();
    const before = service.getState();
    const { baseline, valuePath, rulesPath, removePath, oldValue, newValue } = pickPaths();

    const upstream: Record<string, string> = { ...baseline };
    upstream[valuePath] = newValue;
    upstream["weapon.legionary.chaos_talisman.atk"] = "3";
    const oldRules = baseline[rulesPath]!;
    const newRules = `${oldRules},"test_rule_change"`;
    upstream[rulesPath] = newRules;
    delete upstream[removePath];
    const removedOldValue = baseline[removePath]!;

    const filesBefore = snapshotFiles(rootDir);
    const outcome = service.detect({
      probes: {
        [LEGIONARY_DATASET_SOURCE_ID]: {
          available: true,
          version: "kt3-lg-upstream-test",
          identity: { version: "kt3-lg-upstream-test" },
          dataset: upstream,
        },
      },
    });

    expect(outcome.newCandidateIds).toHaveLength(4);
    const state = outcome.state;
    expect(state.candidates).toHaveLength(4);
    expect(state.candidates.every((c) => c.decision === "pending")).toBe(true);

    const valueChange = findCandidate(state, valuePath);
    expect(valueChange).toMatchObject({
      sourceId: LEGIONARY_DATASET_SOURCE_ID,
      diffType: "value_change",
      oldValue,
      newValue,
      autoAppliable: true,
      decision: "pending",
    });
    const added = findCandidate(state, "weapon.legionary.chaos_talisman.atk");
    expect(added).toMatchObject({
      diffType: "added",
      oldValue: null,
      newValue: "3",
      autoAppliable: true,
    });
    const removed = findCandidate(state, removePath);
    expect(removed).toMatchObject({
      diffType: "removed",
      oldValue: removedOldValue,
      newValue: null,
      autoAppliable: false,
    });
    const rules = findCandidate(state, rulesPath);
    expect(rules).toMatchObject({
      diffType: "text_change",
      oldValue: oldRules,
      newValue: newRules,
      autoAppliable: false,
    });

    // 检测绝不自动写活动数据集 / 快照 / 磁盘快照文件
    expect(state.activeSnapshotId).toBe(before.activeSnapshotId);
    expect(state.snapshots).toEqual(before.snapshots);
    expect(state.activeDataset).toEqual(before.activeDataset);
    expect(snapshotFiles(rootDir)).toEqual(filesBefore);
    expect(state.counts.snapshots).toBe(1);
    expect(state.counts.pending).toBe(4);

    const team = state.sources.find((s) => s.id === LEGIONARY_DATASET_SOURCE_ID)!;
    expect(team.status).toBe("stale");
    expect(team.upstreamVersion).toBe("kt3-lg-upstream-test");
    expect(team.localHash).toBe(hashFields(baseline));
    expect(team.upstreamHash).toBe(hashFields(upstream));
    expect(team.checkedAt).not.toBeNull();

    const sourceDetails = state.sourceDetails[LEGIONARY_DATASET_SOURCE_ID]!;
    expect(sourceDetails.upstreamMeta?.version).toBe("kt3-lg-upstream-test");

    expect(state.report).toContain(`[数值] ${valuePath}`);
    expect(state.report).toContain(`[新增] weapon.legionary.chaos_talisman.atk`);
    expect(state.report).toContain(`[移除] ${removePath}`);
    expect(state.report).toContain(`[规则] ${rulesPath}`);
    expect(state.report).toContain("[可采纳]");
    expect(state.report).toContain("[需人工]");
    expect(state.report).toContain("kt3-lg-2026-10-28 → kt3-lg-upstream-test");

    const notice = outcome.notices.find((n) => n.sourceId === LEGIONARY_DATASET_SOURCE_ID)!;
    expect(notice.level).toBe("warn");
    expect(notice.message).toContain("发现 4 处字段差异");
    expect(notice.message).toContain("数值类 2 条");

    // 重复检测同一上游：不重复插入 pending
    const again = service.detect({
      probes: {
        [LEGIONARY_DATASET_SOURCE_ID]: {
          available: true,
          version: "kt3-lg-upstream-test",
          identity: { version: "kt3-lg-upstream-test" },
          dataset: upstream,
        },
      },
    });
    expect(again.newCandidateIds).toEqual([]);
    expect(again.state.candidates).toHaveLength(4);
    expect(again.state.candidates.every((c) => c.decision === "pending")).toBe(true);
    expect(again.state.counts.snapshots).toBe(1);
    expect(again.notices.find((n) => n.sourceId === LEGIONARY_DATASET_SOURCE_ID)?.message).toContain("无变化");
  });

  it("版本级源哈希变化只产 text_change 类 pending 候选（无自动可采纳），不建快照", () => {
    const { service } = newService();
    const outcome = service.detect({
      probes: {
        kt_core_rules_update: {
          available: true,
          version: "kt3-ulog-2026-12",
          identity: {
            version: "kt3-ulog-2026-12",
            batch: "DECEMBER '26",
            publishedAt: "2026-12",
            pages: 10,
            tocHash: null,
            fileHash: "core-upstream-file-hash",
          },
        },
        killzone_armageddon: {
          available: true,
          version: "kt3-ka-2027-01",
          identity: {
            version: "kt3-ka-2027-01",
            batch: "2027-01-15",
            publishedAt: "2027-01-15",
            pages: 8,
            tocHash: null,
            missionCount: 2,
            missions: ["mission_a", "mission_b"],
            fileHash: "armageddon-upstream-file-hash",
          },
        },
      },
    });

    expect(outcome.newCandidateIds.length).toBeGreaterThanOrEqual(3);
    const coreCandidates = outcome.state.candidates.filter((c) => c.sourceId === "kt_core_rules_update");
    const missionCandidates = outcome.state.candidates.filter((c) => c.sourceId === "killzone_armageddon");
    expect(coreCandidates.some((c) => c.path === "core_rules.version")).toBe(true);
    expect(missionCandidates.some((c) => c.path === "mission_pack.missionCount")).toBe(true);
    expect(missionCandidates.some((c) => c.path === "mission_pack.missions")).toBe(true);
    for (const candidate of [...coreCandidates, ...missionCandidates]) {
      expect(candidate.autoAppliable).toBe(false);
      expect(candidate.diffType).toBe("text_change");
      expect(candidate.decision).toBe("pending");
    }
    expect(outcome.state.counts.snapshots).toBe(1);
    expect(outcome.state.activeSnapshotId).toBe(outcome.state.snapshots[0]!.id);
    expect(outcome.state.report).toContain("[规则] core_rules.version");
    expect(outcome.state.report).toContain("任务包版本/任务台账变化");
    expect(outcome.state.sources.find((s) => s.id === "kt_core_rules_update")?.status).toBe("stale");
  });
});

describe("M8 采纳数值类：生成不可变新快照，旧快照保留且可回退", () => {
  it("采纳数值变更 / 新增条目各生成新快照；回退新建回退快照并重开候选，旧快照文件不变", () => {
    const { service, rootDir } = newService();
    const initial = service.getState();
    const initialId = initial.activeSnapshotId;
    const initialFiles = snapshotFiles(rootDir);
    const { baseline, valuePath, oldValue, newValue } = pickPaths();
    const addPath = "weapon.legionary.chaos_talisman.atk";
    const upstream = numericProbe(baseline, valuePath, newValue, { [addPath]: "3" });
    if (!upstream.available) throw new Error("probe unavailable");

    const detected = service.detect({ probes: { [LEGIONARY_DATASET_SOURCE_ID]: upstream } });
    const valueChange = findCandidate(detected.state, valuePath);
    const added = findCandidate(detected.state, addPath);
    expect(valueChange.autoAppliable).toBe(true);
    expect(added.autoAppliable).toBe(true);
    expect(detected.state.snapshots).toHaveLength(1);

    // 1) 采纳数值变更
    const accept1 = service.acceptCandidate(valueChange.id);
    expect(accept1.snapshot).toMatchObject({
      sourceId: LEGIONARY_DATASET_SOURCE_ID,
      diffIds: [valueChange.id],
      parentId: initialId,
      rollbackOf: null,
      active: true,
    });
    expect(accept1.state.snapshots).toHaveLength(2);
    expect(accept1.state.activeSnapshotId).toBe(accept1.snapshot.id);
    expect(accept1.state.activeDataset[LEGIONARY_DATASET_SOURCE_ID]![valuePath]).toBe(newValue);
    expect(Object.hasOwn(accept1.state.activeDataset[LEGIONARY_DATASET_SOURCE_ID]!, addPath)).toBe(false);
    expect(accept1.state.candidates.find((c) => c.id === valueChange.id)?.decision).toBe("accepted");
    expect(accept1.state.candidates.find((c) => c.id === added.id)?.decision).toBe("pending");
    const teamAfter1 = accept1.state.sources.find((s) => s.id === LEGIONARY_DATASET_SOURCE_ID)!;
    expect(teamAfter1.status).toBe("stale");
    expect(teamAfter1.localHash).toBe(
      hashFields({ ...baseline, [valuePath]: newValue }),
    );

    // 2) 采纳新增条目
    const accept2 = service.acceptCandidate(added.id);
    expect(accept2.state.snapshots).toHaveLength(3);
    expect(accept2.snapshot).toMatchObject({
      diffIds: [added.id],
      parentId: accept1.snapshot.id,
      rollbackOf: null,
      active: true,
    });
    expect(accept2.state.activeDataset[LEGIONARY_DATASET_SOURCE_ID]![valuePath]).toBe(newValue);
    expect(accept2.state.activeDataset[LEGIONARY_DATASET_SOURCE_ID]![addPath]).toBe("3");
    const teamAfter2 = accept2.state.sources.find((s) => s.id === LEGIONARY_DATASET_SOURCE_ID)!;
    expect(teamAfter2.status).toBe("ok");
    expect(teamAfter2.localHash).toBe(hashFields(upstream.dataset!));
    expect(teamAfter2.upstreamHash).toBe(teamAfter2.localHash);
    expect(teamAfter2.localVersion).toBe("kt3-lg-upstream-test");

    const acceptedPayload = JSON.parse(
      readFileSync(join(rootDir, accept2.snapshot.snapshotDir, "snapshot.json"), "utf8"),
    ) as SnapshotPayload;
    expect(acceptedPayload.appliedCandidateIds).toEqual([added.id, valueChange.id].sort());
    expect(acceptedPayload.dataHash).toBe(accept2.snapshot.dataHash);
    expect(existsSync(join(rootDir, initial.snapshots[0]!.snapshotDir, "snapshot.json"))).toBe(true);

    // 重复采纳被拒
    expectKnowledgeError(() => service.acceptCandidate(valueChange.id), "CONFLICT");

    // 3) 回退到初始基线快照：追加式新快照，旧快照全部保留且字节未变
    const filesBeforeRollback = snapshotFiles(rootDir);
    const rollback1 = service.rollbackToSnapshot(initialId);
    expect(rollback1.state.snapshots).toHaveLength(4);
    expect(rollback1.snapshot).toMatchObject({
      sourceId: "rollback",
      diffIds: [],
      parentId: accept2.snapshot.id,
      rollbackOf: initialId,
      active: true,
    });
    expect(rollback1.reopenedCandidateIds.sort()).toEqual([added.id, valueChange.id].sort());
    expect(rollback1.reacceptedCandidateIds).toEqual([]);
    expect(rollback1.state.activeSnapshotId).toBe(rollback1.snapshot.id);
    expect(rollback1.state.activeDataset).toEqual({ [LEGIONARY_DATASET_SOURCE_ID]: baseline });
    expect(rollback1.snapshot.dataHash).toBe(initial.snapshots[0]!.dataHash);
    expect(rollback1.state.candidates.find((c) => c.id === valueChange.id)?.decision).toBe("pending");
    expect(rollback1.state.candidates.find((c) => c.id === added.id)?.decision).toBe("pending");

    const filesAfterRollback = snapshotFiles(rootDir);
    for (const [name, content] of Object.entries(filesBeforeRollback)) {
      expect(filesAfterRollback[name], `旧快照文件不得被改写：${name}`).toBe(content);
    }
    expect(Object.keys(filesAfterRollback).length).toBe(Object.keys(filesBeforeRollback).length + 1);
    expect(rollback1.snapshot.snapshotDir.startsWith("snapshots/")).toBe(true);

    // 4) 再回退到已采纳两份数值的快照：重开候选重新标 accepted，旧快照仍保留
    const rollback2 = service.rollbackToSnapshot(accept2.snapshot.id);
    expect(rollback2.state.snapshots).toHaveLength(5);
    expect(rollback2.snapshot).toMatchObject({
      sourceId: "rollback",
      parentId: rollback1.snapshot.id,
      rollbackOf: accept2.snapshot.id,
      active: true,
    });
    expect(rollback2.reacceptedCandidateIds.sort()).toEqual([added.id, valueChange.id].sort());
    expect(rollback2.reopenedCandidateIds).toEqual([]);
    expect(rollback2.state.activeDataset[LEGIONARY_DATASET_SOURCE_ID]![valuePath]).toBe(newValue);
    expect(rollback2.state.activeDataset[LEGIONARY_DATASET_SOURCE_ID]![addPath]).toBe("3");
    expect(rollback2.state.candidates.every((c) => c.decision === "accepted")).toBe(true);
    const filesAfterRollback2 = snapshotFiles(rootDir);
    for (const [name, content] of Object.entries(filesAfterRollback)) {
      expect(filesAfterRollback2[name], `旧快照文件不得被改写：${name}`).toBe(content);
    }
    expect(Object.keys(filesAfterRollback2).length).toBe(Object.keys(filesAfterRollback).length + 1);

    // 回退错误路径
    expectKnowledgeError(() => service.rollbackToSnapshot(rollback2.snapshot.id), "CONFLICT");
    expectKnowledgeError(() => service.rollbackToSnapshot("snap_missing"), "NOT_FOUND");
    expectKnowledgeError(() => service.acceptCandidate("cand_missing"), "NOT_FOUND");
  });

  it("忽略候选不写活动数据也不建快照；已忽略候选不能再采纳；快照文件被改写会被完整性校验拒绝", () => {
    const { service, rootDir } = newService();
    const { baseline, valuePath, oldValue, newValue } = pickPaths();
    const addPath = "weapon.legionary.chaos_talisman.atk";
    const upstream = numericProbe(baseline, valuePath, newValue, { [addPath]: "3" });

    const detected = service.detect({ probes: { [LEGIONARY_DATASET_SOURCE_ID]: upstream } });
    const added = findCandidate(detected.state, addPath);
    const ignored = service.ignoreCandidate(added.id);
    expect(ignored.candidate.decision).toBe("ignored");
    expect(ignored.state.counts.snapshots).toBe(1);
    expect(ignored.state.activeDataset).toEqual({ [LEGIONARY_DATASET_SOURCE_ID]: baseline });
    expect(ignored.state.activeSnapshotId).toBe(detected.state.activeSnapshotId);
    expectKnowledgeError(() => service.acceptCandidate(added.id), "CONFLICT");
    expectKnowledgeError(() => service.ignoreCandidate(added.id), "CONFLICT");

    const valueChange = findCandidate(ignored.state, valuePath);
    const accepted = service.acceptCandidate(valueChange.id);
    expect(accepted.state.counts.snapshots).toBe(2);
    expect(accepted.state.activeDataset[LEGIONARY_DATASET_SOURCE_ID]![valuePath]).toBe(newValue);
    expect(accepted.state.candidates.find((c) => c.id === added.id)?.decision).toBe("ignored");

    // 篡改活动快照文件：读取状态时报完整性错误，不信任被改写内容
    const file = join(rootDir, accepted.snapshot.snapshotDir, "snapshot.json");
    const payload = JSON.parse(readFileSync(file, "utf8")) as SnapshotPayload;
    payload.dataset[LEGIONARY_DATASET_SOURCE_ID]![valuePath] = "999";
    writeFileSync(file, JSON.stringify(payload), "utf8");
    expectKnowledgeError(() => service.getState(), "INTEGRITY");
  });
});

describe("M8 规则类 / 任务包 / 背景书 / 军表无采纳；上游建表变化使军表 stale", () => {
  it("规则类、任务包、移除条目、军表失效候选一律 MANUAL_ONLY；背景书只记台账不产候选", () => {
    const { service } = newService();
    const { baseline, valuePath, removePath, oldValue, newValue } = pickPaths();
    const removeOldValue = baseline[removePath]!;
    const upstream: Record<string, string> = { ...baseline, [valuePath]: newValue };
    delete upstream[removePath];

    service.registerSource({
      source: {
        id: "lore_core",
        kind: "lore",
        channel: "local_pdf",
        title: "核心背景书（测试台账）",
        localPath: "data/sources/lore/core.pdf",
        localVersion: "1.0",
        upstreamVersion: "1.0",
        localHash: hashKnowledgeValue({ title: "核心背景书（测试台账）", version: "1.0", complete: true }),
        upstreamHash: hashKnowledgeValue({ title: "核心背景书（测试台账）", version: "1.0", complete: true }),
        checkedAt: null,
        status: "ok",
      },
      localMeta: { title: "核心背景书（测试台账）", version: "1.0", complete: true },
      upstreamMeta: { title: "核心背景书（测试台账）", version: "1.0", complete: true },
    });

    service.registerSource({
      source: {
        id: "roster_alpha",
        kind: "roster",
        channel: "local_pdf",
        title: "已保存军表 Alpha",
        localPath: "data/rosters/alpha.ros",
        localVersion: "local-roster-hash",
        upstreamVersion: "local-roster-hash",
        localHash: "local-roster-hash",
        upstreamHash: "local-roster-hash",
        checkedAt: null,
        status: "ok",
      },
      rosterRefs: [{ sourceId: LEGIONARY_DATASET_SOURCE_ID, path: valuePath, value: oldValue }],
    });

    const detected = service.detect({
      probes: {
        [LEGIONARY_DATASET_SOURCE_ID]: {
          available: true,
          version: "kt3-lg-2027-01",
          identity: { version: "kt3-lg-2027-01" },
          dataset: upstream,
        },
        kt_core_rules_update: {
          available: true,
          version: "kt3-ulog-2026-12",
          identity: { version: "kt3-ulog-2026-12", batch: "DECEMBER '26", pages: 10, fileHash: "core-new" },
        },
        killzone_armageddon: {
          available: true,
          version: "kt3-ka-2027-01",
          identity: {
            version: "kt3-ka-2027-01",
            missionCount: 2,
            missions: ["mission_a", "mission_b"],
            fileHash: "armageddon-new",
          },
        },
        lore_core: {
          available: true,
          version: "1.1",
          identity: { title: "核心背景书（测试台账）", version: "1.1", complete: false },
          hash: "lore-upstream-hash-new",
        },
      },
    });
    const state = detected.state;

    // 背景书：只有台账提示，不产生任何候选，不参与规则校验
    expect(state.candidates.filter((c) => c.sourceId === "lore_core")).toEqual([]);
    expect(state.sources.find((s) => s.id === "lore_core")?.status).toBe("stale");
    expect(detected.notices.find((n) => n.sourceId === "lore_core")?.message).toContain("不齐套");
    expect(detected.notices.find((n) => n.sourceId === "lore_core")?.message).toContain("不产生规则候选");
    expect(state.report).toContain("核心背景书（测试台账）");
    expect(state.report).toContain("[台账] 背景书只做书名/版本/齐套台账检查，不参与规则校验");

    // 军表失效：引用条目数值被上游修改
    const rosterCandidate = state.candidates.find((c) => c.sourceId === "roster_alpha")!;
    expect(rosterCandidate).toMatchObject({
      diffType: "roster_stale",
      path: `${LEGIONARY_DATASET_SOURCE_ID}::${valuePath}`,
      oldValue,
      newValue,
      autoAppliable: false,
      decision: "pending",
    });
    const rosterSource = state.sources.find((s) => s.id === "roster_alpha")!;
    expect(rosterSource.status).toBe("stale");
    expect(rosterSource.checkedAt).not.toBeNull();
    expect(state.report).toContain("[军表]");
    expect(state.report).toContain("重新从 .ros 导入");

    const valueChange = findCandidate(state, valuePath);
    const removed = findCandidate(state, removePath);
    expect(removed).toMatchObject({ diffType: "removed", oldValue: removeOldValue, newValue: null, autoAppliable: false });
    const coreCandidate = state.candidates.find((c) => c.sourceId === "kt_core_rules_update")!;
    const missionCandidate = state.candidates.find((c) => c.sourceId === "killzone_armageddon")!;
    expect(coreCandidate.autoAppliable).toBe(false);
    expect(missionCandidate.autoAppliable).toBe(false);

    // 所有非数值 / 非数据卡候选：服务端一律拒绝采纳，且不留快照、不改活动数据
    for (const candidate of [removed, coreCandidate, missionCandidate, rosterCandidate]) {
      expectKnowledgeError(() => service.acceptCandidate(candidate.id), "MANUAL_ONLY");
    }
    const afterRejects = service.getState();
    expect(afterRejects.snapshots).toHaveLength(1);
    expect(afterRejects.activeDataset).toEqual({ [LEGIONARY_DATASET_SOURCE_ID]: baseline });
    for (const candidate of [removed, coreCandidate, missionCandidate, rosterCandidate]) {
      expect(afterRejects.candidates.find((c) => c.id === candidate.id)?.decision).toBe("pending");
    }

    // 规则候选可以人工忽略（不建快照、不改数据）
    const ignoredRule = service.ignoreCandidate(coreCandidate.id);
    expect(ignoredRule.candidate.decision).toBe("ignored");
    expect(ignoredRule.state.snapshots).toHaveLength(1);
    expect(ignoredRule.state.activeDataset).toEqual({ [LEGIONARY_DATASET_SOURCE_ID]: baseline });

    // 数值候选仍可采纳，生成新快照；军表候选保持待人工
    const accepted = service.acceptCandidate(valueChange.id);
    expect(accepted.state.snapshots).toHaveLength(2);
    expect(accepted.state.activeDataset[LEGIONARY_DATASET_SOURCE_ID]![valuePath]).toBe(newValue);
    expect(accepted.state.candidates.find((c) => c.id === rosterCandidate.id)?.decision).toBe("pending");
    expect(accepted.state.sources.find((s) => s.id === "roster_alpha")?.status).toBe("stale");
    expect(accepted.state.candidates.find((c) => c.id === removed.id)?.decision).toBe("pending");
  });
});

describe("M8 默认离线探针（manifest / 本地 PDF 指纹）", () => {
  it("默认探针读取 data/sources/upstream manifest 与本地 PDF 哈希/页数，不联网", () => {
    const { service, rootDir } = newService();
    const { baseline, valuePath, oldValue, newValue } = pickPaths();

    // 1) 数据卡 manifest 约定
    const upstreamDir = join(rootDir, "data", "sources", "upstream");
    mkdirSync(upstreamDir, { recursive: true });
    const upstreamDataset = { ...baseline, [valuePath]: newValue };
    writeFileSync(
      join(upstreamDir, `${LEGIONARY_DATASET_SOURCE_ID}.json`),
      JSON.stringify({
        available: true,
        version: "manifest-upstream-v2",
        identity: { version: "manifest-upstream-v2" },
        dataset: upstreamDataset,
      }),
      "utf8",
    );

    // 2) 本地 PDF 轻量标识（版本级）：注册带初始哈希/页数的 core_rules 源
    const pdfRel = "data/sources/local/local_rules.pdf";
    const pdfAbs = join(rootDir, pdfRel);
    mkdirSync(dirname(pdfAbs), { recursive: true });
    const v1Pdf = "%PDF-1.4\n/Type /Pages /Count 2\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Type /Page >> endobj\n";
    writeFileSync(pdfAbs, v1Pdf, "latin1");
    expect(countPdfPages(pdfAbs)).toBe(2);
    const v1Hash = hashFileSha256(pdfAbs);
    service.registerSource({
      source: {
        id: "local_pdf_rules",
        kind: "core_rules",
        channel: "local_pdf",
        title: "本地规则 PDF（测试）",
        localPath: pdfRel,
        localVersion: "local-v1",
        upstreamVersion: "local-v1",
        localHash: v1Hash,
        upstreamHash: v1Hash,
        checkedAt: null,
        status: "ok",
      },
      localMeta: { version: "local-v1", pages: 2, fileHash: v1Hash },
      upstreamMeta: { version: "local-v1", pages: 2, fileHash: v1Hash },
    });

    const first = service.detect();
    const manifestCandidate = findCandidate(first.state, valuePath);
    expect(manifestCandidate).toMatchObject({
      sourceId: LEGIONARY_DATASET_SOURCE_ID,
      diffType: "value_change",
      oldValue,
      newValue,
      autoAppliable: true,
      decision: "pending",
    });
    expect(first.state.sources.find((s) => s.id === LEGIONARY_DATASET_SOURCE_ID)?.upstreamVersion).toBe(
      "manifest-upstream-v2",
    );
    expect(first.notices.find((n) => n.sourceId === "local_pdf_rules")?.message).toContain("无变化");
    expect(first.state.candidates.filter((c) => c.sourceId === "local_pdf_rules")).toEqual([]);

    // 修改本地 PDF（页数 2 → 3、文件哈希变化）：默认探针用轻量指纹提示版本级变化，不自动采纳
    const v2Pdf =
      "%PDF-1.4\n/Type /Pages /Count 3\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Type /Page >> endobj\n3 0 obj << /Type /Page >> endobj\n";
    writeFileSync(pdfAbs, v2Pdf, "latin1");
    expect(countPdfPages(pdfAbs)).toBe(3);
    expect(hashFileSha256(pdfAbs)).not.toBe(v1Hash);

    const second = service.detect();
    const pdfCandidates = second.state.candidates.filter((c) => c.sourceId === "local_pdf_rules");
    const pagesCandidate = pdfCandidates.find((c) => c.path === "core_rules.pages")!;
    expect(pagesCandidate).toMatchObject({
      diffType: "text_change",
      oldValue: "2",
      newValue: "3",
      autoAppliable: false,
      decision: "pending",
    });
    expect(pdfCandidates.every((c) => c.autoAppliable === false)).toBe(true);
    const pdfSource = second.state.sources.find((s) => s.id === "local_pdf_rules")!;
    expect(pdfSource.status).toBe("stale");
    expect(pdfSource.upstreamHash).toBe(hashFileSha256(pdfAbs));
    expect(second.state.activeDataset).toEqual({ [LEGIONARY_DATASET_SOURCE_ID]: baseline });
    expect(second.state.counts.snapshots).toBe(1);
  });

  it("官方 PDF 本地路径不存在时探针给出不可用提示，不伪造差异", () => {
    const { service, rootDir } = newService();
    expect(existsSync(join(rootDir, OFFICIAL_PDF_PATHS.lite))).toBe(false);
    const outcome = service.detect();
    expect(outcome.state.candidates).toEqual([]);
    const notice = outcome.notices.find((n) => n.sourceId === "kt_lite_rules")!;
    expect(notice.level).toBe("info");
    expect(notice.message).toContain("未检测");
    expect(notice.message).toContain("本地 PDF 不存在");
    expect(outcome.state.snapshots).toHaveLength(1);
  });
});

describe("M8 HTTP API Route Handlers", () => {
  it("state / detect / accept / ignore / rollback 全流程与错误状态码", async () => {
    const rootDir = mkdtempSync(join(tmpdir(), "kz-m8-api-"));
    tempDirs.push(rootDir);
    const oldEnv = process.env.KZ_DATA_DIR;
    process.env.KZ_DATA_DIR = rootDir;
    resetDefaultKnowledgeServiceForTests();

    const { baseline, valuePath, oldValue, newValue } = pickPaths();
    const upstream = { ...baseline, [valuePath]: newValue };

    const stateRes = await getStateRoute();
    expect(stateRes.status).toBe(200);
    const initialState = (await stateRes.json()) as KnowledgeConsoleState;
    expect(initialState.counts.sources).toBe(7);
    expect(initialState.snapshots).toHaveLength(1);
    const initialSnapshotId = initialState.activeSnapshotId;

    // 手动检测：同时构造数据卡数值变化与核心规则版本变化
    const detectReq = new Request("http://localhost/api/knowledge/detect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        probes: {
          [LEGIONARY_DATASET_SOURCE_ID]: {
            available: true,
            version: "api-upstream-v2",
            identity: { version: "api-upstream-v2" },
            dataset: upstream,
          },
          kt_core_rules_update: {
            available: true,
            version: "kt3-ulog-2028-01",
            identity: { version: "kt3-ulog-2028-01" },
          },
        },
      }),
    });
    const detectRes = await detectRoute(detectReq);
    expect(detectRes.status).toBe(200);
    const detected = (await detectRes.json()) as KnowledgeConsoleState;
    const numeric = findCandidate(detected, valuePath);
    const rule = detected.candidates.find((c) => c.sourceId === "kt_core_rules_update")!;
    expect(numeric).toMatchObject({ diffType: "value_change", autoAppliable: true, oldValue, newValue });
    expect(rule).toMatchObject({ diffType: "text_change", autoAppliable: false });
    expect(detected.counts.snapshots).toBe(1);
    expect(detected.activeDataset[LEGIONARY_DATASET_SOURCE_ID]![valuePath]).toBe(oldValue);

    // 规则类采纳：服务端 422 MANUAL_ONLY
    const rejectRes = await acceptRoute(
      new Request(`http://localhost/api/knowledge/candidates/${rule.id}/accept`, { method: "POST" }),
      { params: Promise.resolve({ id: rule.id }) },
    );
    expect(rejectRes.status).toBe(422);
    expect(await rejectRes.json()).toMatchObject({ code: "MANUAL_ONLY" });

    // 数值类采纳：200 且生成新快照
    const acceptRes = await acceptRoute(
      new Request(`http://localhost/api/knowledge/candidates/${numeric.id}/accept`, { method: "POST" }),
      { params: Promise.resolve({ id: numeric.id }) },
    );
    expect(acceptRes.status).toBe(200);
    const accepted = (await acceptRes.json()) as KnowledgeConsoleState;
    expect(accepted.counts.snapshots).toBe(2);
    expect(accepted.activeDataset[LEGIONARY_DATASET_SOURCE_ID]![valuePath]).toBe(newValue);
    expect(accepted.candidates.find((c) => c.id === numeric.id)?.decision).toBe("accepted");

    // 忽略规则候选：200，decision=ignored，快照不变
    const ignoreRes = await ignoreRoute(
      new Request(`http://localhost/api/knowledge/candidates/${rule.id}/ignore`, { method: "POST" }),
      { params: Promise.resolve({ id: rule.id }) },
    );
    expect(ignoreRes.status).toBe(200);
    const ignored = (await ignoreRes.json()) as KnowledgeConsoleState;
    expect(ignored.candidates.find((c) => c.id === rule.id)?.decision).toBe("ignored");
    expect(ignored.counts.snapshots).toBe(2);

    // 回退到初始快照：200，新建回退快照，旧快照保留
    const rollbackRes = await rollbackRoute(
      new Request(`http://localhost/api/knowledge/snapshots/${initialSnapshotId}/rollback`, { method: "POST" }),
      { params: Promise.resolve({ id: initialSnapshotId }) },
    );
    expect(rollbackRes.status).toBe(200);
    const rolled = (await rollbackRes.json()) as KnowledgeConsoleState;
    expect(rolled.counts.snapshots).toBe(3);
    expect(rolled.activeSnapshotId).not.toBe(initialSnapshotId);
    expect(rolled.activeDataset[LEGIONARY_DATASET_SOURCE_ID]![valuePath]).toBe(oldValue);
    expect(rolled.candidates.find((c) => c.id === numeric.id)?.decision).toBe("pending");
    expect(rolled.snapshots.find((s) => s.id === initialSnapshotId)?.active).toBe(false);

    // 404 / 400 错误路径
    const notFoundAccept = await acceptRoute(
      new Request("http://localhost/api/knowledge/candidates/missing/accept", { method: "POST" }),
      { params: Promise.resolve({ id: "missing" }) },
    );
    expect(notFoundAccept.status).toBe(404);
    expect(await notFoundAccept.json()).toMatchObject({ code: "NOT_FOUND" });

    const notFoundRollback = await rollbackRoute(
      new Request("http://localhost/api/knowledge/snapshots/missing/rollback", { method: "POST" }),
      { params: Promise.resolve({ id: "missing" }) },
    );
    expect(notFoundRollback.status).toBe(404);

    const badJson = await detectRoute(
      new Request("http://localhost/api/knowledge/detect", { method: "POST", body: "{" }),
    );
    expect(badJson.status).toBe(400);
    expect(await badJson.json()).toMatchObject({ code: "BAD_INPUT" });

    const badProbes = await detectRoute(
      new Request("http://localhost/api/knowledge/detect", {
        method: "POST",
        body: JSON.stringify({ probes: [] }),
      }),
    );
    expect(badProbes.status).toBe(400);

    process.env.KZ_DATA_DIR = oldEnv;
    if (oldEnv === undefined) delete process.env.KZ_DATA_DIR;
  });
});
