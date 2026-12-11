import { createHash } from "node:crypto";
import type { GameState } from "./types";

/**
 * 确定性序列化：Set 无序、对象键序不保证，直接 JSON.stringify 会得到不相等的串。
 * 可复现性验证（M1 验收项）依赖哈希稳定，所以必须先规范化。
 */
export function canonicalize(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "bigint") return `bigint:${value.toString()}`;
  if (typeof value !== "object") return value;

  if (value instanceof Set) {
    return { "#set": [...value].map(canonicalize).sort(compareJson) };
  }
  if (value instanceof Map) {
    return { "#map": [...value.entries()].map(([k, v]) => [canonicalize(k), canonicalize(v)]).sort(compareJson) };
  }
  if (Array.isArray(value)) return value.map(canonicalize);

  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as object).sort()) {
    out[key] = canonicalize((value as Record<string, unknown>)[key]);
  }
  return out;
}

function compareJson(a: unknown, b: unknown): number {
  const x = JSON.stringify(a) ?? "";
  const y = JSON.stringify(b) ?? "";
  return x < y ? -1 : x > y ? 1 : 0;
}

export function hashJson(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(canonicalize(value))).digest("hex");
}

/** 整局状态的指纹。同种子 + 同动作序列 ⇒ 此值必须相同（N2）。 */
export function stateHash(state: GameState): string {
  return hashJson(state);
}
