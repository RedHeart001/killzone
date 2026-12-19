import { createHash } from "node:crypto";
import type { KnowledgeDataset } from "./types";

/**
 * 知识库校验台使用的规范 JSON 与 SHA-256。
 * 与引擎的 canonicalize 同口径（键排序、数组保持顺序），但独立实现，
 * 避免知识层反向依赖引擎层。
 */
export function canonicalizeKnowledge(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(canonicalizeKnowledge);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    out[key] = canonicalizeKnowledge((value as Record<string, unknown>)[key]);
  }
  return out;
}

export function canonicalJsonKnowledge(value: unknown): string {
  return JSON.stringify(canonicalizeKnowledge(value));
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function hashKnowledgeValue(value: unknown): string {
  return sha256Hex(canonicalJsonKnowledge(value));
}

/** 单源字段表哈希（用于 local_hash / upstream_hash 对照）。 */
export function hashFields(fields: Record<string, string>): string {
  const sorted: Record<string, string> = {};
  for (const key of Object.keys(fields).sort()) sorted[key] = fields[key]!;
  return hashKnowledgeValue(sorted);
}

/** 整份快照数据集哈希。 */
export function hashDataset(dataset: KnowledgeDataset): string {
  const normalized: KnowledgeDataset = {};
  for (const sourceId of Object.keys(dataset).sort()) {
    const fields: Record<string, string> = {};
    for (const path of Object.keys(dataset[sourceId] ?? {}).sort()) {
      fields[path] = dataset[sourceId]![path]!;
    }
    normalized[sourceId] = fields;
  }
  return hashKnowledgeValue(normalized);
}

export function cloneDataset(dataset: KnowledgeDataset): KnowledgeDataset {
  const out: KnowledgeDataset = {};
  for (const sourceId of Object.keys(dataset).sort()) {
    const fields: Record<string, string> = {};
    for (const path of Object.keys(dataset[sourceId] ?? {}).sort()) {
      fields[path] = dataset[sourceId]![path]!;
    }
    out[sourceId] = fields;
  }
  return out;
}
