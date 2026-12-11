import { describe, expect, it } from "vitest";
import { deploy, endActivation, move, spendCp } from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { commit } from "../src/engine/engine";
import { TEST_PARAMS } from "../src/engine/params";
import { createReplay, parse, serialize } from "../src/engine/replay";
import { commitmentFor, d6At, preRoll, resolve, verifyRoll } from "../src/engine/rng";
import type { GameState } from "../src/engine/types";
import { ctx, makeState, TEST_ZONE } from "./fixtures";

/** 一段固定的动作序列，混合部署、移动、花 CP 结束激活。 */
function script(state: GameState): GameState {
  let s = state;
  const run = (a: ReturnType<typeof deploy>) => {
    const r = commit(s, a, ctx);
    if (!r.ok) throw new Error(`脚本里的动作应当合法：${a.id} → ${r.detail}`);
    s = r.state;
  };

  run(deploy("a1", { x: 2, y: 2 }, TEST_ZONE));
  run(deploy("a2", { x: 9, y: 9 }, TEST_ZONE));

  s = { ...s, phase: "turning_point", tp: 1 };

  run(move("a1", { x: 5, y: 2 }, 1));
  run(move("a1", { x: 5, y: 5 }, 1));
  run(spendCp("a1", 1, 2, "reroll"));
  run(move("a2", { x: 9, y: 6 }, 1));
  run(move("a2", { x: 7, y: 6 }, 1));
  run(spendCp("a2", 1, 3, "stratagem"));
  run(endActivation("a1"));
  run(endActivation("a2"));
  return s;
}

describe("N2 可复现：同种子 + 同动作序列 → 同一结果", () => {
  it("跑 1000 次，终局状态哈希全部相同", () => {
    const hashes = new Set<string>();
    for (let i = 0; i < 1000; i++) hashes.add(stateHash(script(makeState({ phase: "deploy" }))));
    expect(hashes.size).toBe(1);
    expect([...hashes][0]).toMatch(/^[0-9a-f]{64}$/);
  });

  it("非法动作被拒后状态分毫未动，拒绝多少次都一样", () => {
    const base = makeState({ phase: "turning_point", tp: 1 });
    const before = stateHash(base);

    const first = commit(base, move("a1", { x: 50, y: 50 }, 1), ctx); // 远超距离上限
    expect(first.ok).toBe(false);
    expect(stateHash(base)).toBe(before);

    commit(base, move("a1", { x: 99, y: 99 }, 1), ctx); // 又一次非法
    commit(base, spendCp("a1", 9, 1), ctx); // CP 不够
    expect(stateHash(base)).toBe(before);
    expect(base.operatives.find((o) => o.id === "a1")!.aplSpent).toBe(0);
    expect(base.cpLedger).toHaveLength(0);
  });

  it("换个种子，骰点序列就不同；同种子必然逐点相同", () => {
    const a = Array.from({ length: 40 }, (_, i) => d6At("seed-for-tests", i));
    const b = Array.from({ length: 40 }, (_, i) => d6At("another-seed", i));
    const a2 = Array.from({ length: 40 }, (_, i) => d6At("seed-for-tests", i));
    expect(a).toEqual(a2);
    expect(a).not.toEqual(b);
  });
});

describe("随机数：先掷、后结算", () => {
  const state = makeState().rng;

  it("每次掷骰都在 1..6，且不会全同", () => {
    const { next } = preRoll(state, 200);
    const values = resolve(state.seed, { start: 0, end: next.drawn, commitment: "" });
    expect(values).toHaveLength(200);
    expect(new Set(values).size).toBeGreaterThan(3);
    for (const v of values) expect(v).toBeGreaterThanOrEqual(1);
    for (const v of values) expect(v).toBeLessThanOrEqual(6);
  });

  it("preRoll 只交出承诺，不交出骰点——AI 拿不到值可偷看", () => {
    const { roll, next } = preRoll(state, 3);
    expect(Object.keys(roll).sort()).toEqual(["commitment", "end", "start"]);
    expect(next.drawn).toBe(3);
    expect((roll as unknown as Record<string, unknown>).values).toBeUndefined();
  });

  it("承诺可被事后验证；篡改骰点或序号都会失败", () => {
    const { roll, next } = preRoll(state, 4);
    const values = resolve(next.seed, roll);
    expect(values).toHaveLength(4);
    expect(verifyRoll(next.seed, roll, values)).toBe(true);
    expect(verifyRoll(next.seed, roll, values.map((v) => (v % 6) + 1))).toBe(false);
    expect(verifyRoll(next.seed, { ...roll, start: roll.start + 1 }, values)).toBe(false);
  });

  it("序号推进后，下一批承诺与上一批不同", () => {
    const first = preRoll(state, 2);
    const second = preRoll(first.next, 2);
    expect(first.roll.commitment).not.toBe(second.roll.commitment);
    expect(second.roll.start).toBe(2);
    expect(commitmentFor(state.seed, 0, 2)).toBe(first.roll.commitment);
  });
});

describe("N6 版本钉死", () => {
  it("同版本可读回，跨版本直接拒绝", () => {
    const log = createReplay("seed-for-tests", TEST_PARAMS.edition);
    const raw = serialize(log);
    expect(() => parse(raw, TEST_PARAMS.edition)).not.toThrow();
    expect(() => parse(raw, "kt3-some-later-batch")).toThrow(/拒绝重放/);
  });
});
