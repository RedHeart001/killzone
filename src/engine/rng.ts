import { createHash } from "node:crypto";
import type { RngState } from "./types";

/**
 * 随机数发生器（v4 §4.3）。
 *
 * 两条硬要求都落在这里：
 * 1. **先掷、后结算**：preRoll 只消耗序号并交出一个 commitment，骰点本身要等到
 *    resolve 才可见。AI 评估动作时拿不到值，只能拿期望值——「不偷看骰子」在
 *    API 形状上就不可能违反。
 * 2. **可复现**：第 index 个随机数是 (seed, index) 的纯函数，与调用顺序、
 *    时钟、平台无关。回放只要记住 seed 与消耗了几个序号就能复原。
 */

const MASK = 0xffffffffffffffffn;
const GOLDEN = 0x9e3779b97f4a7c15n;

function fnv1a64(s: string): bigint {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i));
    h = (h * 0x100000001b3n) & MASK;
  }
  return h;
}

/** splitmix64 finalizer。 */
function mix(seedHash: bigint, index: number): bigint {
  let z = (seedHash + BigInt(index) * GOLDEN) & MASK;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK;
  return (z ^ (z >> 31n)) & MASK;
}

/** 第 index 个 6 面骰，纯函数。 */
export function d6At(seed: string, index: number): number {
  if (!Number.isInteger(index) || index < 0) throw new RangeError(`随机数序号非法：${index}`);
  return Number(mix(fnv1a64(seed), index) % 6n) + 1;
}

/** 已消耗序号的区间 [start, end)，以及这批骰点的承诺。 */
export interface Roll {
  start: number;
  end: number;
  commitment: string;
}

export function commitmentFor(seed: string, start: number, end: number): string {
  const h = createHash("sha256");
  h.update(`d6:${start}:${end}:`);
  for (let i = start; i < end; i++) h.update(`${d6At(seed, i)},`);
  return h.digest("hex").slice(0, 16);
}

/**
 * 先掷：占用 [drawn, drawn+count) 这批序号，返回 commitment 与推进后的状态。
 * 注意返回值里**没有骰点**——这是刻意的。
 */
export function preRoll(state: RngState, count: number): { roll: Roll; next: RngState } {
  if (!Number.isInteger(count) || count < 0) throw new RangeError(`掷骰个数非法：${count}`);
  const start = state.drawn;
  const end = state.drawn + count;
  return {
    roll: { start, end, commitment: commitmentFor(state.seed, start, end) },
    next: { seed: state.seed, drawn: end },
  };
}

/** 后结算：这时才把骰点取出来。 */
export function resolve(seed: string, roll: Roll): number[] {
  const out: number[] = [];
  for (let i = roll.start; i < roll.end; i++) out.push(d6At(seed, i));
  return out;
}

/** 回放审计用：给定的骰点是否确实是那批序号上的结果、且与承诺相符。 */
export function verifyRoll(seed: string, roll: Roll, values: number[]): boolean {
  if (commitmentFor(seed, roll.start, roll.end) !== roll.commitment) return false;
  const actual = resolve(seed, roll);
  return actual.length === values.length && actual.every((v, i) => v === values[i]);
}
