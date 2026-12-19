import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { KT3_PARAMS } from "../engine/params";
import {
  buildLegionariesDataset,
  LEGIONARY_DATASET_SOURCE_ID,
  SEED_SOURCE_DEFS,
  type SeedSourceDef,
} from "../knowledge/catalog";
import {
  diffDatasheetFields,
  diffVersionIdentity,
  isAutoAppliableCandidate,
  rosterStaleDiff,
  versionFingerprintDiff,
  type ClassifiedDiff,
} from "../knowledge/diff";
import {
  cloneDataset,
  hashDataset,
  hashFields,
  hashKnowledgeValue,
  sha256Hex,
} from "../knowledge/hash";
import { buildKnowledgeReport } from "../knowledge/report";
import { createSnapshotPayload, snapshotPayloadHash } from "../knowledge/snapshot";
import {
  KnowledgeError,
  type Decision,
  type DetectOptions,
  type DetectionNotice,
  type DetectionOutcome,
  type DiffCandidate,
  type KnowledgeConsoleState,
  type KnowledgeDataset,
  type KnowledgeSource,
  type KnowledgeSourceDetails,
  type RegisterSourceInput,
  type SnapshotPayload,
  type SnapshotRow,
  type SnapshotSummary,
  type SourceProbeMap,
  type UpstreamProbe,
  type UpstreamProbeResult,
  type VersionIdentity,
} from "../knowledge/types";
import { countPdfPages, createFileSystemProbe, hashFileSha256, resolveLocalPath } from "./knowledgeProbe";
import { readAndVerifySnapshot, writeImmutableSnapshot } from "./knowledgeSnapshots";
import { KnowledgeStore } from "./knowledgeStore";

/**
 * 知识库校验台服务编排（v4 §4.2 / 表 6-1 M8）。
 *
 * 三条硬约束：
 * 1. 检测只插入 pending 候选 + 对照元数据，绝不修改活动数据集/快照，也绝不自动采纳；
 * 2. 只有服务端确认的数值类（value_change / added）候选可采纳，采纳生成新的不可变快照；
 * 3. 回退生成一条新的回退快照（不改写旧快照），并同步重开/恢复候选决定。
 */

export interface KnowledgeServiceOptions {
  /** 数据根目录：包含 `db/`、`snapshots/`、`data/sources/`。 */
  rootDir: string;
  now?: () => number;
  /** 覆盖默认文件系统探针（测试用）。 */
  probe?: UpstreamProbe;
  /** 关闭初始种子与基线快照（仅测试特殊场景）。 */
  skipSeed?: boolean;
}

export interface AcceptOutcome {
  state: KnowledgeConsoleState;
  snapshot: SnapshotSummary;
}

export interface IgnoreOutcome {
  state: KnowledgeConsoleState;
  candidate: DiffCandidate;
}

export interface RollbackOutcome {
  state: KnowledgeConsoleState;
  snapshot: SnapshotSummary;
  reopenedCandidateIds: string[];
  reacceptedCandidateIds: string[];
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value as Record<string, unknown>).every((v) => typeof v === "string")
  );
}

function sortFields(fields: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(fields).sort()) out[key] = fields[key]!;
  return out;
}

function candidateKey(sourceId: string, diffType: string, path: string, newValue: string | null): string {
  return `${sourceId}\u0000${diffType}\u0000${path}\u0000${newValue === null ? "\u0001null" : newValue}`;
}

function pendingKey(candidate: DiffCandidate): string {
  return candidateKey(candidate.sourceId, candidate.diffType, candidate.path, candidate.newValue);
}

function shortHash(hash: string | null): string {
  return hash ? hash.slice(0, 8) : "—";
}

function sourceSummary(snapshot: SnapshotRow, activeId: string | null): SnapshotSummary {
  return {
    id: snapshot.id,
    createdAt: snapshot.createdAt,
    sourceId: snapshot.sourceId,
    diffIds: [...snapshot.diffIds],
    note: snapshot.note,
    snapshotDir: snapshot.snapshotDir,
    dataHash: snapshot.dataHash,
    parentId: snapshot.parentId,
    rollbackOf: snapshot.rollbackOf,
    active: snapshot.id === activeId,
  };
}

export function parseProbeOverrides(raw: unknown): SourceProbeMap {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new KnowledgeError("BAD_INPUT", "probes 必须是按 sourceId 索引的对象");
  }
  const out: SourceProbeMap = {};
  for (const [sourceId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new KnowledgeError("BAD_INPUT", `probes.${sourceId} 必须是对象`);
    }
    const v = value as Record<string, unknown>;
    if (typeof v.available !== "boolean") {
      throw new KnowledgeError("BAD_INPUT", `probes.${sourceId}.available 必须是布尔值`);
    }
    if (!v.available) {
      out[sourceId] = {
        available: false,
        ...(typeof v.reason === "string" ? { reason: v.reason } : {}),
      };
      continue;
    }
    if (v.dataset !== undefined && !isStringRecord(v.dataset)) {
      throw new KnowledgeError("BAD_INPUT", `probes.${sourceId}.dataset 必须是 路径→字符串 的对象`);
    }
    const identity = v.identity;
    if (identity !== undefined && (typeof identity !== "object" || identity === null || Array.isArray(identity))) {
      throw new KnowledgeError("BAD_INPUT", `probes.${sourceId}.identity 必须是对象`);
    }
    out[sourceId] = {
      available: true,
      ...(typeof v.version === "string" || v.version === null ? { version: v.version } : {}),
      ...(identity ? { identity: identity as VersionIdentity } : {}),
      ...(v.dataset !== undefined ? { dataset: v.dataset as Record<string, string> } : {}),
      ...(typeof v.hash === "string" ? { hash: v.hash } : {}),
    };
  }
  return out;
}

export class KnowledgeService {
  readonly rootDir: string;
  readonly store: KnowledgeStore;
  private readonly now: () => number;
  private readonly probe: UpstreamProbe;

  constructor(options: KnowledgeServiceOptions) {
    this.rootDir = options.rootDir;
    this.now = options.now ?? (() => Date.now());
    this.store = new KnowledgeStore(this.rootDir);
    this.probe = options.probe ?? createFileSystemProbe(this.rootDir);
    if (!options.skipSeed && this.store.countSources() === 0) {
      this.seed();
    }
    if (!this.store.getActiveSnapshotId()) {
      const snapshots = this.store.listSnapshots();
      const last = snapshots.at(-1);
      if (last) this.store.setActiveSnapshotId(last.id);
    }
  }

  close(): void {
    this.store.close();
  }

  // ---------------------------------------------------------------------
  // 初始化种子与基线快照
  // ---------------------------------------------------------------------

  private seedIdentityFor(def: SeedSourceDef): { identity: VersionIdentity; fileHash: string | null } {
    const identity: VersionIdentity = { ...def.identity };
    let fileHash: string | null = null;
    const file = resolveLocalPath(this.rootDir, def.localPath);
    if (file && existsSync(file) && statSync(file).isFile()) {
      fileHash = hashFileSha256(file);
      identity.fileHash = fileHash;
      const pages = countPdfPages(file);
      if (pages !== null) identity.pages = pages;
    }
    return { identity, fileHash };
  }

  private seed(): void {
    const dataset = buildLegionariesDataset();
    const nowMs = this.now();
    this.store.transaction(() => {
      for (const def of SEED_SOURCE_DEFS) {
        const { identity, fileHash } = this.seedIdentityFor(def);
        let localHash: string | null = null;
        if (def.hasDataset) {
          localHash = hashFields(dataset);
        } else if (def.localVersion !== null) {
          localHash = fileHash;
        }
        const upstreamHash = localHash;
        const status: KnowledgeSource["status"] = localHash !== null ? "ok" : "unknown";
        const source: KnowledgeSource = {
          id: def.id,
          kind: def.kind,
          channel: def.channel,
          title: def.title,
          localPath: def.localPath,
          localVersion: def.localVersion,
          upstreamVersion: localHash !== null ? def.localVersion : null,
          localHash,
          upstreamHash,
          checkedAt: null,
          status,
        };
        this.store.insertSource(source, {
          sourceId: def.id,
          localMeta: identity,
          upstreamMeta: identity,
          rosterRefs: null,
        });
      }

      const initialDataset: KnowledgeDataset = { [LEGIONARY_DATASET_SOURCE_ID]: dataset };
      const dataHash = hashDataset(initialDataset);
      const snapshotId = this.nextSnapshotId(nowMs, dataHash);
      const payload = createSnapshotPayload({
        id: snapshotId,
        createdAt: nowMs,
        sourceId: "seed",
        diffIds: [],
        appliedCandidateIds: [],
        parentId: null,
        rollbackOf: null,
        note: "初始基线（已核实数据卡字段与官方 PDF 台账，rules-notes §13/§19）",
        dataset: initialDataset,
      });
      const written = writeImmutableSnapshot(this.rootDir, payload);
      this.store.insertSnapshot({
        id: payload.id,
        createdAt: payload.createdAt,
        sourceId: payload.sourceId,
        diffIds: payload.diffIds,
        note: payload.note,
        snapshotDir: written.relativeDir,
        dataHash: payload.dataHash,
        payloadHash: written.payloadHash,
        parentId: payload.parentId,
        rollbackOf: payload.rollbackOf,
      });
      this.store.setActiveSnapshotId(payload.id);
      this.store.setMeta("last_detection_notices", "[]");
    });
  }

  private nextSnapshotId(createdAt: number, dataHash: string): string {
    const base = `snap_${createdAt.toString(36)}_${dataHash.slice(0, 8)}`;
    let id = base;
    let index = 2;
    while (this.store.getSnapshot(id)) id = `${base}_${index++}`;
    return id;
  }

  // ---------------------------------------------------------------------
  // 只读状态与快照读取
  // ---------------------------------------------------------------------

  private getActiveSnapshot(): { row: SnapshotRow; payload: SnapshotPayload } {
    const activeId = this.store.getActiveSnapshotId();
    const snapshots = this.store.listSnapshots();
    const row = activeId ? this.store.getSnapshot(activeId) : snapshots.at(-1) ?? null;
    if (!row) throw new KnowledgeError("INTEGRITY", "知识库尚无任何快照");
    const payload = readAndVerifySnapshot(this.rootDir, row);
    return { row, payload };
  }

  private readNotices(): DetectionNotice[] {
    const raw = this.store.getMeta("last_detection_notices");
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as DetectionNotice[]) : [];
    } catch {
      return [];
    }
  }

  getState(): KnowledgeConsoleState {
    const sources = this.store.listSources();
    const sourceDetails = this.store.listSourceDetails();
    const candidates = this.store.listCandidates();
    const snapshots = this.store.listSnapshots();
    const activeId = this.store.getActiveSnapshotId() ?? snapshots.at(-1)?.id ?? "";
    const activeRow = snapshots.find((s) => s.id === activeId) ?? null;
    if (!activeRow) throw new KnowledgeError("INTEGRITY", "找不到活动快照");
    const activePayload = readAndVerifySnapshot(this.rootDir, activeRow);
    const generatedAt = this.now();
    const report = buildKnowledgeReport(sources, candidates, generatedAt);
    return {
      generatedAt,
      edition: KT3_PARAMS.edition,
      sources,
      sourceDetails,
      candidates,
      snapshots: snapshots.map((row) => sourceSummary(row, activeId)),
      activeSnapshotId: activeId,
      activeDataset: cloneDataset(activePayload.dataset),
      report,
      counts: {
        sources: sources.length,
        pending: candidates.filter((c) => c.decision === "pending").length,
        accepted: candidates.filter((c) => c.decision === "accepted").length,
        ignored: candidates.filter((c) => c.decision === "ignored").length,
        staleSources: sources.filter((s) => s.status === "stale").length,
        snapshots: snapshots.length,
      },
      notices: this.readNotices(),
    };
  }

  registerSource(input: RegisterSourceInput): void {
    const source = input.source;
    if (!source.id) throw new KnowledgeError("BAD_INPUT", "知识源 id 不能为空");
    this.store.insertSource(source, {
      sourceId: source.id,
      localMeta: input.localMeta ?? null,
      upstreamMeta: input.upstreamMeta ?? input.localMeta ?? null,
      rosterRefs: input.rosterRefs ?? null,
    });
  }

  // ---------------------------------------------------------------------
  // 手动检测（只出 pending 候选，不写活动数据/快照）
  // ---------------------------------------------------------------------

  detect(options: DetectOptions = {}): DetectionOutcome {
    const nowMs = options.now ?? this.now();
    const sources = this.store.listSources();
    const detailsMap = this.store.listSourceDetails();
    const active = this.getActiveSnapshot();
    const dataset = cloneDataset(active.payload.dataset);
    const latestDataset = cloneDataset(dataset);
    const existingCandidates = this.store.listCandidates();
    const pendingKeys = new Set(
      existingCandidates.filter((c) => c.decision === "pending").map((c) => pendingKey(c)),
    );
    const allCandidateIds = new Set(existingCandidates.map((c) => c.id));
    const plannedCandidates: DiffCandidate[] = [];
    const sourcePatches = new Map<
      string,
      Partial<Pick<KnowledgeSource, "localVersion" | "upstreamVersion" | "localHash" | "upstreamHash" | "checkedAt" | "status">>
    >();
    const detailsToSave = new Map<string, KnowledgeSourceDetails>();
    const notices: DetectionNotice[] = [];
    const newCandidateIds: string[] = [];

    const patchSource = (id: string, patch: NonNullable<ReturnType<typeof sourcePatches.get>>) => {
      sourcePatches.set(id, { ...(sourcePatches.get(id) ?? {}), ...patch });
    };

    const planCandidate = (sourceId: string, diff: ClassifiedDiff, detectedAt: number): DiffCandidate | null => {
      const key = candidateKey(sourceId, diff.diffType, diff.path, diff.newValue);
      if (pendingKeys.has(key)) return null;
      let idBase = `cand_${sha256Hex(
        JSON.stringify([sourceId, diff.diffType, diff.path, diff.oldValue, diff.newValue, detectedAt]),
      ).slice(0, 16)}`;
      let id = idBase;
      let suffix = 2;
      while (allCandidateIds.has(id)) id = `${idBase}_${suffix++}`;
      allCandidateIds.add(id);
      pendingKeys.add(key);
      const candidate: DiffCandidate = {
        id,
        sourceId,
        diffType: diff.diffType,
        path: diff.path,
        oldValue: diff.oldValue,
        newValue: diff.newValue,
        autoAppliable: diff.autoAppliable,
        decision: "pending",
        detectedAt,
      };
      plannedCandidates.push(candidate);
      newCandidateIds.push(id);
      return candidate;
    };

    const resolveProbe = (source: KnowledgeSource, details: KnowledgeSourceDetails): UpstreamProbeResult => {
      if (options.probes && Object.hasOwn(options.probes, source.id)) {
        return options.probes[source.id]!;
      }
      if (options.probe) return options.probe.probe(source, details);
      return this.probe.probe(source, details);
    };

    for (const source of sources) {
      if (source.kind === "roster") continue;
      const details = detailsMap[source.id] ?? {
        sourceId: source.id,
        localMeta: null,
        upstreamMeta: null,
        rosterRefs: null,
      };
      const result = resolveProbe(source, details);
      if (!result.available) {
        notices.push({
          sourceId: source.id,
          level: "info",
          message: `未检测：${result.reason ?? "上游标识不可用"}`,
        });
        continue;
      }

      if (source.kind === "datasheet") {
        if (!result.dataset || !isStringRecord(result.dataset)) {
          notices.push({
            sourceId: source.id,
            level: "info",
            message: "未检测：上游未提供结构化字段表（dataset），不伪造数据卡差异",
          });
          continue;
        }
        const upstreamFields = sortFields(result.dataset);
        const fetchedHash = hashFields(upstreamFields);
        const baselineHash = source.upstreamHash ?? source.localHash;
        const changed = fetchedHash !== baselineHash;
        latestDataset[source.id] = upstreamFields;
        const version = result.identity?.version ?? result.version ?? source.upstreamVersion;
        const nextStatus: KnowledgeSource["status"] =
          source.localHash !== null && source.localHash === fetchedHash ? "ok" : "stale";
        const nextIdentity: VersionIdentity = {
          ...(details.upstreamMeta ?? {}),
          ...(result.identity ?? {}),
          ...(version !== undefined ? { version } : {}),
        };
        detailsToSave.set(source.id, { ...details, upstreamMeta: nextIdentity });
        patchSource(source.id, {
          upstreamVersion: version ?? source.upstreamVersion,
          upstreamHash: fetchedHash,
          checkedAt: nowMs,
          status: nextStatus,
        });
        if (changed) {
          const diffs = diffDatasheetFields(dataset[source.id] ?? {}, upstreamFields);
          let added = 0;
          for (const diff of diffs) {
            if (planCandidate(source.id, diff, nowMs)) added++;
          }
          notices.push({
            sourceId: source.id,
            level: diffs.length > 0 ? "warn" : "info",
            message:
              diffs.length > 0
                ? `发现 ${diffs.length} 处字段差异（新增 pending ${added} 条；数值类 ${diffs.filter((d) => d.autoAppliable).length} 条）`
                : "上游哈希变化但字段表内容一致",
          });
        } else {
          notices.push({ sourceId: source.id, level: "info", message: "无变化" });
        }
        continue;
      }

      // 版本级：核心规则 / 任务包 / 背景书
      const mergedIdentity: VersionIdentity = {
        ...(result.identity ?? {}),
        ...(result.version !== undefined ? { version: result.version } : {}),
      };
      const previousIdentity = details.upstreamMeta ?? details.localMeta ?? {};
      const previousHash = source.upstreamHash ?? source.localHash;

      if (source.kind === "lore") {
        const fieldDiffs = diffVersionIdentity("lore", previousIdentity, mergedIdentity).length;
        let fetchedHash = result.hash;
        if (!fetchedHash) {
          fetchedHash =
            fieldDiffs === 0 && previousHash ? previousHash : hashKnowledgeValue(mergedIdentity);
        }
        const complete = mergedIdentity.complete;
        const nextStatus: KnowledgeSource["status"] =
          complete === false
            ? "stale"
            : source.localHash !== null && source.localHash === fetchedHash
              ? "ok"
              : source.localHash !== null
                ? "stale"
                : "unknown";
        detailsToSave.set(source.id, { ...details, upstreamMeta: mergedIdentity });
        patchSource(source.id, {
          upstreamVersion: mergedIdentity.version ?? result.version ?? source.upstreamVersion,
          upstreamHash: fetchedHash,
          checkedAt: nowMs,
          status: nextStatus,
        });
        notices.push({
          sourceId: source.id,
          level: complete === false ? "warn" : "info",
          message:
            complete === false
              ? "背景书台账不齐套（仅台账提示，不参与规则校验，不产生规则候选）"
              : "背景书台账检查完成（不参与规则校验，不产生规则候选）",
        });
        continue;
      }

      const fieldDiffs = diffVersionIdentity(source.kind, previousIdentity, mergedIdentity);
      let fetchedHash = result.hash;
      if (!fetchedHash) {
        fetchedHash =
          fieldDiffs.length === 0 && previousHash ? previousHash : hashKnowledgeValue(mergedIdentity);
      }
      const changed = fetchedHash !== previousHash || fieldDiffs.length > 0;
      const nextStatus: KnowledgeSource["status"] =
        source.localHash !== null && source.localHash === fetchedHash ? "ok" : "stale";
      detailsToSave.set(source.id, { ...details, upstreamMeta: mergedIdentity });
      patchSource(source.id, {
        upstreamVersion: mergedIdentity.version ?? result.version ?? source.upstreamVersion,
        upstreamHash: fetchedHash,
        checkedAt: nowMs,
        status: nextStatus,
      });

      if (changed) {
        let added = 0;
        if (fieldDiffs.length > 0) {
          for (const diff of fieldDiffs) {
            if (planCandidate(source.id, diff, nowMs)) added++;
          }
        } else {
          const oldLabel = `${previousIdentity.version ?? source.localVersion ?? "—"}#${shortHash(previousHash)}`;
          const newLabel = `${mergedIdentity.version ?? result.version ?? source.upstreamVersion ?? "—"}#${shortHash(fetchedHash)}`;
          if (planCandidate(source.id, versionFingerprintDiff(source.kind, oldLabel, newLabel), nowMs)) added++;
        }
        notices.push({
          sourceId: source.id,
          level: "warn",
          message: `版本级标识变化：新增 pending ${added} 条（需人工，无采纳按钮）`,
        });
      } else {
        notices.push({ sourceId: source.id, level: "info", message: "无变化" });
      }
    }

    // 已保存军表：逐份检查引用条目是否仍在 / 数值是否变化（上游变化立即标 stale）
    for (const source of sources) {
      if (source.kind !== "roster") continue;
      const details = detailsMap[source.id] ?? {
        sourceId: source.id,
        localMeta: null,
        upstreamMeta: null,
        rosterRefs: null,
      };
      const refs = details.rosterRefs ?? [];
      let staleRefs = 0;
      for (const ref of refs) {
        const slice = latestDataset[ref.sourceId] ?? dataset[ref.sourceId] ?? {};
        const latestValue = Object.hasOwn(slice, ref.path) ? slice[ref.path]! : null;
        if (latestValue !== ref.value) {
          staleRefs++;
          planCandidate(source.id, rosterStaleDiff(ref, latestValue), nowMs);
        }
      }
      let nextStatus: KnowledgeSource["status"];
      if (staleRefs > 0) nextStatus = "stale";
      else if (refs.length > 0) nextStatus = "ok";
      else nextStatus = "unknown";
      patchSource(source.id, { checkedAt: nowMs, status: nextStatus });
      notices.push({
        sourceId: source.id,
        level: staleRefs > 0 ? "warn" : "info",
        message: staleRefs > 0 ? `军表失效：${staleRefs} 个引用条目已被上游修改或移除（需人工）` : "军表引用条目均有效",
      });
    }

    this.store.transaction(() => {
      for (const candidate of plannedCandidates) this.store.insertCandidate(candidate);
      for (const [id, patch] of sourcePatches) this.store.updateSourceFields(id, patch);
      for (const detail of detailsToSave.values()) this.store.saveSourceDetails(detail);
      this.store.setMeta("last_detection_notices", JSON.stringify(notices));
    });

    return { state: this.getState(), newCandidateIds, notices };
  }

  // ---------------------------------------------------------------------
  // 采纳 / 忽略候选
  // ---------------------------------------------------------------------

  acceptCandidate(candidateId: string): AcceptOutcome {
    const candidate = this.store.getCandidate(candidateId);
    if (!candidate) throw new KnowledgeError("NOT_FOUND", `候选不存在：${candidateId}`);
    if (candidate.decision !== "pending") {
      throw new KnowledgeError("CONFLICT", `候选已处理（${candidate.decision}）：${candidateId}`);
    }
    const source = this.store.getSource(candidate.sourceId);
    if (!source) throw new KnowledgeError("NOT_FOUND", `候选所属知识源不存在：${candidate.sourceId}`);
    if (
      !isAutoAppliableCandidate({
        sourceKind: source.kind,
        diffType: candidate.diffType,
        autoAppliable: candidate.autoAppliable,
      })
    ) {
      throw new KnowledgeError(
        "MANUAL_ONLY",
        "该候选属于规则类 / 军表类 / 移除或文本变更，只能人工处理或忽略，没有采纳入口",
      );
    }
    if (candidate.newValue === null) {
      throw new KnowledgeError("MANUAL_ONLY", "移除条目的候选没有新值，不能自动采纳");
    }

    const active = this.getActiveSnapshot();
    const dataset = cloneDataset(active.payload.dataset);
    const fields = sortFields(dataset[source.id] ?? {});
    if (candidate.diffType === "value_change") {
      const current = Object.hasOwn(fields, candidate.path) ? fields[candidate.path]! : null;
      if (current !== candidate.oldValue) {
        throw new KnowledgeError(
          "CONFLICT",
          `候选基准值已变化（当前 ${current ?? "—"}，候选旧值 ${candidate.oldValue ?? "—"}），请重新检测`,
        );
      }
    } else if (Object.hasOwn(fields, candidate.path)) {
      throw new KnowledgeError("CONFLICT", `候选路径已存在：${candidate.path}`);
    }
    fields[candidate.path] = candidate.newValue;
    const nextFields = sortFields(fields);
    dataset[source.id] = nextFields;

    const createdAt = this.now();
    const dataHash = hashDataset(dataset);
    const snapshotId = this.nextSnapshotId(createdAt, dataHash);
    const appliedCandidateIds = [...new Set([...active.payload.appliedCandidateIds, candidate.id])].sort();
    const payload = createSnapshotPayload({
      id: snapshotId,
      createdAt,
      sourceId: source.id,
      diffIds: [candidate.id],
      appliedCandidateIds,
      parentId: active.row.id,
      rollbackOf: null,
      note: `采纳 ${candidate.path}: ${candidate.oldValue ?? "—"} → ${candidate.newValue}`,
      dataset,
    });
    const written = writeImmutableSnapshot(this.rootDir, payload);
    const payloadHash = written.payloadHash;
    if (payloadHash !== snapshotPayloadHash(payload)) {
      throw new KnowledgeError("INTEGRITY", "快照写入后载荷哈希不一致");
    }

    const newLocalHash = hashFields(nextFields);
    const remainingPending = this.store
      .listCandidates()
      .some((c) => c.sourceId === source.id && c.id !== candidate.id && c.decision === "pending");
    const nextStatus: KnowledgeSource["status"] =
      source.upstreamHash !== null && source.upstreamHash === newLocalHash && !remainingPending ? "ok" : "stale";
    const nextLocalVersion =
      nextStatus === "ok" ? (source.upstreamVersion ?? source.localVersion) : source.localVersion;

    this.store.transaction(() => {
      this.store.insertSnapshot({
        id: payload.id,
        createdAt: payload.createdAt,
        sourceId: payload.sourceId,
        diffIds: payload.diffIds,
        note: payload.note,
        snapshotDir: written.relativeDir,
        dataHash: payload.dataHash,
        payloadHash,
        parentId: payload.parentId,
        rollbackOf: payload.rollbackOf,
      });
      this.store.updateCandidateDecision(candidate.id, "accepted");
      this.store.updateSourceFields(source.id, {
        localHash: newLocalHash,
        localVersion: nextLocalVersion,
        status: nextStatus,
      });
      this.store.setActiveSnapshotId(payload.id);
    });

    const state = this.getState();
    const summary = state.snapshots.find((s) => s.id === snapshotId);
    if (!summary) throw new KnowledgeError("INTEGRITY", "新快照未出现在索引中");
    return { state, snapshot: summary };
  }

  ignoreCandidate(candidateId: string): IgnoreOutcome {
    const candidate = this.store.getCandidate(candidateId);
    if (!candidate) throw new KnowledgeError("NOT_FOUND", `候选不存在：${candidateId}`);
    if (candidate.decision !== "pending") {
      throw new KnowledgeError("CONFLICT", `候选已处理（${candidate.decision}）：${candidateId}`);
    }
    this.store.transaction(() => {
      this.store.updateCandidateDecision(candidate.id, "ignored");
    });
    const updated = this.store.getCandidate(candidate.id)!;
    return { state: this.getState(), candidate: updated };
  }

  // ---------------------------------------------------------------------
  // 回退到旧快照（生成新的回退快照，旧快照只增不改）
  // ---------------------------------------------------------------------

  rollbackToSnapshot(snapshotId: string): RollbackOutcome {
    const targetRow = this.store.getSnapshot(snapshotId);
    if (!targetRow) throw new KnowledgeError("NOT_FOUND", `快照不存在：${snapshotId}`);
    const active = this.getActiveSnapshot();
    if (targetRow.id === active.row.id) {
      throw new KnowledgeError("CONFLICT", "目标快照已是当前活动快照");
    }
    const targetPayload = readAndVerifySnapshot(this.rootDir, targetRow);
    const dataset = cloneDataset(targetPayload.dataset);
    const createdAt = this.now();
    const dataHash = hashDataset(dataset);
    const newId = this.nextSnapshotId(createdAt, dataHash);
    const payload = createSnapshotPayload({
      id: newId,
      createdAt,
      sourceId: "rollback",
      diffIds: [],
      appliedCandidateIds: targetPayload.appliedCandidateIds,
      parentId: active.row.id,
      rollbackOf: targetRow.id,
      note: `回退到快照 ${targetRow.id}（新建回退快照，不改写旧快照）`,
      dataset,
    });
    const written = writeImmutableSnapshot(this.rootDir, payload);
    const payloadHash = written.payloadHash;
    if (payloadHash !== snapshotPayloadHash(payload)) {
      throw new KnowledgeError("INTEGRITY", "回退快照写入后载荷哈希不一致");
    }

    const appliedSet = new Set(targetPayload.appliedCandidateIds);
    const reopenedCandidateIds: string[] = [];
    const reacceptedCandidateIds: string[] = [];
    const candidates = this.store.listCandidates();
    for (const candidate of candidates) {
      if (candidate.decision === "accepted" && !appliedSet.has(candidate.id)) {
        reopenedCandidateIds.push(candidate.id);
      } else if (candidate.decision === "pending" && appliedSet.has(candidate.id)) {
        reacceptedCandidateIds.push(candidate.id);
      }
    }

    this.store.transaction(() => {
      this.store.insertSnapshot({
        id: payload.id,
        createdAt: payload.createdAt,
        sourceId: payload.sourceId,
        diffIds: payload.diffIds,
        note: payload.note,
        snapshotDir: written.relativeDir,
        dataHash: payload.dataHash,
        payloadHash,
        parentId: payload.parentId,
        rollbackOf: payload.rollbackOf,
      });
      this.store.setActiveSnapshotId(payload.id);
      for (const id of reopenedCandidateIds) this.store.updateCandidateDecision(id, "pending");
      for (const id of reacceptedCandidateIds) this.store.updateCandidateDecision(id, "accepted");

      // 回退后同步数据卡源的本地哈希/状态（不碰规则/军表类人工台账）
      const updatedCandidates = this.store.listCandidates();
      for (const source of this.store.listSources()) {
        if (source.kind !== "datasheet") continue;
        if (!Object.hasOwn(dataset, source.id)) continue;
        const slice = sortFields(dataset[source.id] ?? {});
        const localHash = hashFields(slice);
        const pending = updatedCandidates.some((c) => c.sourceId === source.id && c.decision === "pending");
        const status: KnowledgeSource["status"] =
          source.upstreamHash !== null && source.upstreamHash === localHash && !pending ? "ok" : "stale";
        this.store.updateSourceFields(source.id, {
          localHash,
          status,
          localVersion: status === "ok" ? (source.upstreamVersion ?? source.localVersion) : source.localVersion,
        });
      }
    });

    const state = this.getState();
    const summary = state.snapshots.find((s) => s.id === newId);
    if (!summary) throw new KnowledgeError("INTEGRITY", "回退快照未出现在索引中");
    return { state, snapshot: summary, reopenedCandidateIds, reacceptedCandidateIds };
  }
}

export function createKnowledgeService(options: KnowledgeServiceOptions): KnowledgeService {
  return new KnowledgeService(options);
}

// ---------------------------------------------------------------------------
// 默认单例（供 Next.js Route Handler 使用；只在请求时创建，不在模块加载时写库）
// ---------------------------------------------------------------------------

declare global {
  // eslint-disable-next-line no-var
  var __killzoneKnowledgeService: { rootDir: string; service: KnowledgeService } | undefined;
}

export function getDefaultKnowledgeService(): KnowledgeService {
  const rootDir = process.env.KZ_DATA_DIR ? resolve(process.env.KZ_DATA_DIR) : process.cwd();
  const existing = globalThis.__killzoneKnowledgeService;
  if (existing && existing.rootDir === rootDir) return existing.service;
  if (existing) existing.service.close();
  const service = createKnowledgeService({ rootDir });
  globalThis.__killzoneKnowledgeService = { rootDir, service };
  return service;
}

export function resetDefaultKnowledgeServiceForTests(): void {
  const existing = globalThis.__killzoneKnowledgeService;
  if (existing) {
    existing.service.close();
    globalThis.__killzoneKnowledgeService = undefined;
  }
}
