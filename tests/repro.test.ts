import { describe, expect, it } from "vitest";
import {
  chooseInitiative,
  deploy,
  endActivation,
  passGambit,
  reposition,
  rollInitiative,
  setOrder,
  spendCp,
} from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { commit } from "../src/engine/engine";
import { commitmentFor, d6At, preRoll, resolve, verifyRoll } from "../src/engine/rng";
import { createReplay, parse, serialize } from "../src/engine/replay";
import type { Action, GameState } from "../src/engine/types";
import { ctx, makeState, PARAMS } from "./fixtures";

/** 一段固定的动作序列：轮流部署 → TP1 整轮 → 进入 TP2 Strategy phase。 */
function script(state: GameState): GameState {
  let s = state;
  const run = (a: Action) => {
    const r = commit(s, a, ctx);
    if (!r.ok) throw new Error(`脚本里的动作应当合法：${a.id} → ${r.reason} / ${r.detail}`);
    s = r.state;
  };

  run(deploy("a1", { x: 4, y: 2 }));
  run(deploy("b1", { x: 20, y: 21 }));
  run(deploy("a2", { x: 12, y: 2 }));
  run(deploy("b2", { x: 26, y: 21 }));

  run(rollInitiative());
  const decider = s.initiativeDecider!;
  run(chooseInitiative(decider, "alpha", PARAMS));
  run(passGambit("alpha"));
  run(passGambit("beta"));

  run(setOrder("a1", "engage"));
  run(reposition("a1", { x: 9, y: 2 }, PARAMS));
  run(spendCp("a1", PARAMS, PARAMS.ployCostCp, 1, "command_re_roll"));
  run(endActivation("a1"));

  run(setOrder("b1", "conceal"));
  run(reposition("b1", { x: 20, y: 17 }, PARAMS));
  run(endActivation("b1"));

  run(setOrder("a2", "engage"));
  run(reposition("a2", { x: 14, y: 2 }, PARAMS));
  run(spendCp("a2", PARAMS, PARAMS.ployCostCp, 2, "firefight_ploy"));
  run(endActivation("a2"));

  run(setOrder("b2", "engage"));
  run(reposition("b2", { x: 26, y: 17 }, PARAMS));
  run(endActivation("b2"));
  return s;
}

describe("N2 可复现：同种子 + 同动作序列 → 同一结果", () => {
  it("跑 1000 次，终局状态哈希全部相同", () => {
    const hashes = new Set<string>();
    for (let i = 0; i < 1000; i++) hashes.add(stateHash(script(makeState())));
    expect(hashes.size).toBe(1);
    expect([...hashes][0]).toMatch(/^[0-9a-f]{64}$/);
  }, 20000);

  it("脚本确实跑完整了，不是提前抛错被吞掉", () => {
    const end = script(makeState());
    expect(end.phase).toBe("turning_point");
    expect(end.tp).toBe(2);
    expect(end.subPhase).toBe("strategy");
    expect(end.strategyStep).toBe("roll");
    expect(end.operatives.filter((o) => o.activationState === "expended")).toHaveLength(4);
    // TP1 双方各 +1，alpha 用两次 ploy，各 1CP
    expect(end.cp.alpha).toBe(PARAMS.startCp + PARAMS.firstStrategyPhaseCp - 2 * PARAMS.ployCostCp);
    expect(end.cp.beta).toBe(PARAMS.startCp + PARAMS.firstStrategyPhaseCp);
    expect(end.cpLedger).toHaveLength(4);
    // 夹具从 deploy 阶段起步（未经过 setup 掷骰）：TP1 掷先手 2 + 两次 spendCp（1 + 2）
    expect(end.rng.drawn).toBe(5);
  });

  it("非法动作被拒后状态分毫未动，拒绝多少次都一样", () => {
    const base = makeState({ phase: "turning_point", tp: 1 });
    const before = stateHash(base);
    const first = commit(base, reposition("a1", { x: 50, y: 2 }, PARAMS), ctx);
    expect(first.ok).toBe(false);
    expect(stateHash(base)).toBe(before);
    commit(base, reposition("a1", { x: 99, y: 2 }, PARAMS), ctx);
    commit(base, spendCp("a1", PARAMS, 99, 1), ctx);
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
    const log = createReplay("seed-for-tests", PARAMS.edition);
    const raw = serialize(log);
    expect(() => parse(raw, PARAMS.edition)).not.toThrow();
    expect(() => parse(raw, "kt3-some-later-batch")).toThrow(/拒绝重放/);
  });
});
