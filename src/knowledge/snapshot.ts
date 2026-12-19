import { cloneDataset, hashDataset, hashKnowledgeValue } from "./hash";
import {
  KnowledgeError,
  type KnowledgeDataset,
  type SnapshotPayload,
} from "./types";

/**
 * 不可变知识快照的纯构造/校验逻辑。
 * 磁盘写入由 `src/server/knowledgeSnapshots.ts` 负责，且只允许新建目录（wx / 只增不改）。
 */

export function snapshotDirName(createdAt: number, sourceId: string, dataHash: string): string {
  const ts = new Date(createdAt).toISOString().replace(/[-:.]/g, "").replace("T", "_");
  const safeSource = sourceId.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "source";
  return `${ts}_${safeSource}_${dataHash.slice(0, 8)}`;
}

export interface NewSnapshotInput {
  id: string;
  createdAt: number;
  sourceId: string;
  diffIds: string[];
  appliedCandidateIds: string[];
  parentId: string | null;
  rollbackOf: string | null;
  note: string;
  dataset: KnowledgeDataset;
}

export function createSnapshotPayload(input: NewSnapshotInput): SnapshotPayload {
  const dataset = cloneDataset(input.dataset);
  const dataHash = hashDataset(dataset);
  return {
    format: "kz.knowledge.snapshot",
    version: 1,
    id: input.id,
    createdAt: input.createdAt,
    sourceId: input.sourceId,
    diffIds: [...input.diffIds],
    appliedCandidateIds: [...new Set(input.appliedCandidateIds)].sort(),
    parentId: input.parentId,
    rollbackOf: input.rollbackOf,
    note: input.note,
    dataHash,
    dataset,
  };
}

export function snapshotPayloadHash(payload: SnapshotPayload): string {
  return hashKnowledgeValue(payload);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value as Record<string, unknown>).every((v) => typeof v === "string");
}

function isDataset(value: unknown): value is KnowledgeDataset {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value as Record<string, unknown>).every((v) => isStringRecord(v));
}

/** 运行时校验快照载荷形状 + 数据哈希；不信任磁盘/导入内容。 */
export function parseSnapshotPayload(raw: unknown): SnapshotPayload {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new KnowledgeError("INTEGRITY", "快照载荷不是对象");
  }
  const p = raw as Record<string, unknown>;
  if (p.format !== "kz.knowledge.snapshot" || p.version !== 1) {
    throw new KnowledgeError("INTEGRITY", "快照载荷 format/version 不受支持");
  }
  if (typeof p.id !== "string" || !p.id) throw new KnowledgeError("INTEGRITY", "快照载荷缺 id");
  if (typeof p.createdAt !== "number" || !Number.isFinite(p.createdAt)) {
    throw new KnowledgeError("INTEGRITY", "快照载荷缺 createdAt");
  }
  if (typeof p.sourceId !== "string" || typeof p.dataHash !== "string") {
    throw new KnowledgeError("INTEGRITY", "快照载荷缺 sourceId/dataHash");
  }
  if (!Array.isArray(p.diffIds) || !p.diffIds.every((v) => typeof v === "string")) {
    throw new KnowledgeError("INTEGRITY", "快照载荷 diffIds 非法");
  }
  if (!Array.isArray(p.appliedCandidateIds) || !p.appliedCandidateIds.every((v) => typeof v === "string")) {
    throw new KnowledgeError("INTEGRITY", "快照载荷 appliedCandidateIds 非法");
  }
  if (!isDataset(p.dataset)) throw new KnowledgeError("INTEGRITY", "快照载荷 dataset 非法");
  const payload: SnapshotPayload = {
    format: "kz.knowledge.snapshot",
    version: 1,
    id: p.id,
    createdAt: p.createdAt,
    sourceId: p.sourceId,
    diffIds: [...p.diffIds],
    appliedCandidateIds: [...p.appliedCandidateIds],
    parentId: typeof p.parentId === "string" ? p.parentId : null,
    rollbackOf: typeof p.rollbackOf === "string" ? p.rollbackOf : null,
    note: typeof p.note === "string" ? p.note : "",
    dataHash: p.dataHash,
    dataset: cloneDataset(p.dataset),
  };
  const actualHash = hashDataset(payload.dataset);
  if (actualHash !== payload.dataHash) {
    throw new KnowledgeError(
      "INTEGRITY",
      `快照数据集哈希不一致：记录 ${payload.dataHash.slice(0, 12)}…，实际 ${actualHash.slice(0, 12)}…`,
    );
  }
  return payload;
}
