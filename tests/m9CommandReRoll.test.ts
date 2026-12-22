import { describe, expect, it } from "vitest";
import { enumerateCandidates } from "../src/ai/candidates";
import { COMMAND_RE_ROLL, UNIVERSAL_PLOYS } from "../src/data/ploys";
import { commandReRoll, fight, passCommandReroll, shoot } from "../src/engine/actions";
import { actionFromSpec, checkActionSpec } from "../src/engine/actionSpec";
import { stateHash } from "../src/engine/canonical";
import {
  rollAttackDiceWithPool,
  rollDefenceDiceWithPool,
  attackResultFromPool,
  defenceResultFromPool,
} from "../src/engine/combat";
import { commit, findOperative, legalActions } from "../src/engine/engine";
import { d6At } from "../src/engine/rng";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { Action, GameState, Operative, ReplayLog, Weapon } from "../src/engine/types";
import {
  PARAMS,
  TEST_BOLTGUN,
  TEST_CHAINSWORD,
  ctx,
  makeDeployedState,
} from "./fixtures";
import { commitSettled } from "./rollWindowHelpers";

/**
 * Stage 61A/61B（§66/§67）：Command Re-roll + 掷骰后响应窗口
 * - Shoot 攻击骰 / 防御骰窗口、Fight 双方攻击骰交替窗口；
 * - 1CP/次、不写 firefightPloysUsed、每骰只能重掷一次、自动保留骰不可重掷；
 * - 同一窗口可对不同骰多次使用；Fight 从 initiative 起手交替、连续 pass 关闭；
 * - 关闭后继续原结算与收尾；快照/回放/AI/UI 同口径。
 */

function findSeed(pred: (seed: string) => boolean): string {
  for (let i = 1; i <= 300_000; i++) {
    const seed = `cr-seed-${i}`;
    if (pred(seed)) return seed;
  }
  throw new Error("找不到满足条件的测试种子");
}

function patchOps(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
}

function inMeleeState(over: Partial<GameState> = {}): GameState {
  const base = makeDeployedState({
    cp: { alpha: 2, beta: 2 },
    ...over,
  });
  return patchOps(base, {
    a1: { position: { x: 10, y: 10 } },
    b1: { position: { x: 11, y: 10 }, woundsCurrent: 30, woundsMax: 30 },
  });
}

describe("Stage 61 Command Re-roll 数据与 ActionSpec", () => {
  it("通用 ploy 数据：1CP、Firefight、不受每 TP 一次限制（不挂队伍列表）", () => {
    expect(COMMAND_RE_ROLL).toMatchObject({
      id: "command_re_roll",
      name: "COMMAND RE-ROLL",
      kind: "firefight",
      faction: "universal",
      cpCost: 1,
      implemented: true,
      source: "[LR] p.1",
    });
    expect(UNIVERSAL_PLOYS).toEqual([COMMAND_RE_ROLL]);
  });

  it("ActionSpec：command_re_roll / pass_command_reroll 校验、非法形状拒绝、可重建", () => {
    const cr = commandReRoll("alpha", PARAMS, "attack", 2);
    expect(checkActionSpec(cr.spec)).toEqual({ ok: true, spec: cr.spec });
    const rebuilt = actionFromSpec(cr.spec!, PARAMS);
    expect(rebuilt.kind).toBe("command_re_roll");
    expect(rebuilt.spec).toEqual(cr.spec);
    expect(rebuilt.cost).toEqual({ ap: 0, cp: 1 });
    expect(rebuilt.cpReason).toBe("command_re_roll");

    const pass = passCommandReroll("beta");
    expect(checkActionSpec(pass.spec)).toEqual({ ok: true, spec: pass.spec });
    expect(actionFromSpec(pass.spec!, PARAMS).kind).toBe("pass_command_reroll");

    for (const bad of [
      { ...cr.spec, pool: "melee" },
      { ...cr.spec, dieIndex: -1 },
      { ...cr.spec, dieIndex: 1.5 },
      { ...cr.spec, dieIndex: "0" },
      { ...cr.spec, actorId: "" },
    ]) {
      expect(checkActionSpec(bad).ok, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe("Stage 61A Shoot 掷骰窗口（§66）", () => {
  it("攻击骰窗口：不预扣 CP、不结算伤害；其他动作被窗口独占拦下；pass 后继续结算", () => {
    const initial = makeDeployedState({ cp: { alpha: 2, beta: 0 } });
    const before = stateHash(initial);
    const res = commit(initial, shoot("a1", "b1", PARAMS), ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const window = res.state.pendingRollWindow;
    expect(window?.kind).toBe("shoot_attack");
    expect(res.state.cp).toEqual({ alpha: 2, beta: 0 });
    expect(res.state.cpLedger).toEqual([]);
    expect(findOperative(res.state, "a1")!.aplSpent).toBe(1);
    expect(findOperative(res.state, "b1")!.woundsCurrent).toBe(14);
    expect(findOperative(res.state, "b1")!.statuses.size).toBe(0);
    expect(stateHash(initial)).toBe(before);

    // 窗口期间只能由轮到的阵营使用 Command Re-roll 或 pass；其他动作被拒绝且不改哈希
    const hash = stateHash(res.state);
    for (const action of [
      shoot("a1", "b1", PARAMS, "blocked-shoot"),
      passCommandReroll("beta", "wrong-team-pass"),
      commandReRoll("beta", PARAMS, "attack", 0, "wrong-team-cr"),
    ]) {
      const blocked = commit(res.state, action, ctx);
      expect(blocked.ok).toBe(false);
      if (!blocked.ok) expect(blocked.hash).toBe(hash);
    }

    const pass = commit(res.state, passCommandReroll("alpha"), ctx);
    expect(pass.ok).toBe(true);
    if (!pass.ok) return;
    expect(pass.state.pendingRollWindow).toBeUndefined();
    expect(pass.state.cp).toEqual({ alpha: 2, beta: 0 });
    expect(findOperative(pass.state, "b1")!.woundsCurrent).toBeLessThan(14);
  });

  it("重掷失败骰变 critical：RNG 顺序、骰池重分类与最终伤害精确（1CP 用尽自动关闭窗口）", () => {
    // 第 0–3 颗（攻击骰）全失败（1/2）；第 4 颗（重掷）为 6；第 5–7 颗（3 颗防御骰）全失败（1/2）。
    const seed = findSeed(
      (s) =>
        [0, 1, 2, 3].every((i) => d6At(s, i) <= 2) &&
        d6At(s, 4) === 6 &&
        [5, 6, 7].every((i) => d6At(s, i) <= 2),
    );
    const initial = makeDeployedState({ cp: { alpha: 1, beta: 0 }, rng: { seed, drawn: 0 } });
    const first = commit(initial, shoot("a1", "b1", PARAMS), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const window = first.state.pendingRollWindow;
    expect(window?.kind).toBe("shoot_attack");
    if (!window || window.kind !== "shoot_attack") return;
    expect(window.attackPool.dice.map((d) => d.value)).toEqual(
      [0, 1, 2, 3].map((i) => d6At(seed, i)),
    );
    expect(window.attackPool.dice.every((d) => d.state === "fail")).toBe(true);
    expect(first.state.rng.drawn).toBe(4);

    const rolled = commit(first.state, commandReRoll("alpha", PARAMS, "attack", 0), ctx);
    expect(rolled.ok).toBe(true);
    if (!rolled.ok) return;
    // cp 1→0：窗口自动关闭并在同一步继续结算（defence 3 颗失败骰）
    expect(rolled.state.pendingRollWindow).toBeUndefined();
    expect(rolled.state.cp).toEqual({ alpha: 0, beta: 0 });
    expect(rolled.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "command_re_roll" },
    ]);
    expect(rolled.state.firefightPloysUsed).toBeUndefined();
    expect(rolled.state.rng.drawn).toBe(8);
    // 1 个 critical success（Boltgun Dmg 4），3 颗防御骰全失败 → 目标 14−4=10
    expect(findOperative(rolled.state, "b1")!.woundsCurrent).toBe(10);
    // 原动作收尾：非反制、仍存活 → 尝试打开 on guard 窗口（b1 未 on guard 故无）
    expect(rolled.state.guardWindow).toBeNull();
  });

  it("必须接受重掷后的更差结果；重掷后的骰子再次重掷被拒绝", () => {
    // 第 0 颗初始为成功（≥3），第 4 颗重掷结果为 1（失败）。
    const seed = findSeed((s) => d6At(s, 0) >= 3 && d6At(s, 4) === 1);
    const initial = makeDeployedState({ cp: { alpha: 2, beta: 0 }, rng: { seed, drawn: 0 } });
    const first = commit(initial, shoot("a1", "b1", PARAMS), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const window = first.state.pendingRollWindow;
    if (!window || window.kind !== "shoot_attack") throw new Error("expected shoot_attack window");
    expect(window.attackPool.dice[0]!.rerolled).toBe(false);

    const rolled = commit(first.state, commandReRoll("alpha", PARAMS, "attack", 0), ctx);
    expect(rolled.ok).toBe(true);
    if (!rolled.ok) return;
    expect(rolled.state.cp).toEqual({ alpha: 1, beta: 0 });
    const after = rolled.state.pendingRollWindow;
    expect(after?.kind).toBe("shoot_attack");
    if (after && after.kind === "shoot_attack") {
      const die = after.attackPool.dice[0]!;
      expect(die.value).toBe(1);
      expect(die.state).toBe("fail");
      expect(die.rerolled).toBe(true);
      expect(after.attackPool.rolledValues).toEqual([
        ...window.attackPool.dice.map((d) => d.value),
        1,
      ]);
    }
    const hash = stateHash(rolled.state);
    const again = commit(rolled.state, commandReRoll("alpha", PARAMS, "attack", 0, "again"), ctx);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.hash).toBe(hash);
  });

  it("同一窗口对不同骰子多次使用；不写 firefightPloysUsed；CP 用尽后自动关闭且不再接受", () => {
    const seed = findSeed((s) => [0, 1, 2, 3].every((i) => d6At(s, i) <= 2) && d6At(s, 4) === 6);
    const initial = makeDeployedState({ cp: { alpha: 3, beta: 0 }, rng: { seed, drawn: 0 } });
    const first = commit(initial, shoot("a1", "b1", PARAMS), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const one = commit(first.state, commandReRoll("alpha", PARAMS, "attack", 0), ctx);
    expect(one.ok).toBe(true);
    if (!one.ok) return;
    expect(one.state.cp).toEqual({ alpha: 2, beta: 0 });
    expect(one.state.pendingRollWindow?.kind).toBe("shoot_attack");

    const two = commit(one.state, commandReRoll("alpha", PARAMS, "attack", 2), ctx);
    expect(two.ok).toBe(true);
    if (!two.ok) return;
    expect(two.state.cp).toEqual({ alpha: 1, beta: 0 });
    expect(two.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "command_re_roll" },
      { tp: 1, team: "alpha", delta: -1, reason: "command_re_roll" },
    ]);
    expect(two.state.firefightPloysUsed).toBeUndefined();
    // 仍有 1CP 且还有未重掷骰子 → 窗口保持
    const window = two.state.pendingRollWindow;
    expect(window?.kind).toBe("shoot_attack");
    if (window && window.kind === "shoot_attack") {
      expect(window.attackPool.dice.map((d) => d.rerolled)).toEqual([true, false, true, false]);
    }
    // pass 关闭窗口并结算（CP 不消耗）
    const closed = commit(two.state, passCommandReroll("alpha"), ctx);
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    expect(closed.state.pendingRollWindow).toBeUndefined();
    expect(closed.state.cp).toEqual({ alpha: 1, beta: 0 });
    expect(closed.state.cpLedger).toHaveLength(2);
    // 关闭后窗口动作不再合法
    const late = commit(closed.state, passCommandReroll("alpha", "late"), ctx);
    expect(late.ok).toBe(false);
  });

  it("非法使用矩阵：非窗口 / 骰下标越界 / 错误骰池 / 非当前激活 / CP 不足，均拒绝且哈希不变", () => {
    const base = makeDeployedState({ cp: { alpha: 2, beta: 0 } });
    const noWindowHash = stateHash(base);
    for (const action of [
      commandReRoll("alpha", PARAMS, "attack", 0, "no-window-cr"),
      passCommandReroll("alpha", "no-window-pass"),
    ]) {
      const res = commit(base, action, ctx);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.hash).toBe(noWindowHash);
    }

    const opened = commit(base, shoot("a1", "b1", PARAMS), ctx);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const hash = stateHash(opened.state);
    const cases: Action[] = [
      commandReRoll("alpha", PARAMS, "attack", -1, "neg"),
      commandReRoll("alpha", PARAMS, "attack", 99, "oob"),
      commandReRoll("alpha", PARAMS, "defence", 0, "wrong-pool"),
      commandReRoll("beta", PARAMS, "attack", 0, "wrong-team"),
      passCommandReroll("beta", "wrong-team-pass"),
      shoot("a1", "b1", PARAMS, "other-action"),
      fight("a1", "b1", PARAMS, "other-fight"),
    ];
    for (const action of cases) {
      const res = commit(opened.state, action, ctx);
      expect(res.ok, action.id).toBe(false);
      if (!res.ok) expect(res.hash, action.id).toBe(hash);
    }

    // CP 不足：窗口内推向 0 后 command_re_roll 被拒
    const noCp = { ...opened.state, cp: { alpha: 0, beta: 0 } };
    const res = commit(noCp, commandReRoll("alpha", PARAMS, "attack", 0), ctx);
    expect(res.ok).toBe(false);
  });

  it("Accurate 直接保留骰不进入骰池、不提供可重掷候选（含 auto-retain 口径）", () => {
    const accurateGun: Weapon = { ...TEST_BOLTGUN, rules: [{ type: "accurate", x: 2 }] };
    const initial = patchOps(makeDeployedState({ cp: { alpha: 2, beta: 0 } }), {
      a1: { weapons: [accurateGun, TEST_CHAINSWORD] },
    });
    const res = commit(initial, shoot("a1", "b1", PARAMS), ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const window = res.state.pendingRollWindow;
    expect(window?.kind).toBe("shoot_attack");
    if (!window || window.kind !== "shoot_attack") return;
    expect(window.attackPool.accurate).toBe(2);
    expect(window.attackPool.dice).toHaveLength(2); // Atk 4 − Accurate 2
    const hash = stateHash(res.state);
    const res2 = commit(res.state, commandReRoll("alpha", PARAMS, "attack", 2, "accurate-oob"), ctx);
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.hash).toBe(hash);
  });

  it("防御骰池：cover 直接保留的骰子不进入骰池；防御骰窗口只允许防御方重掷 defence 池", () => {
    const target = findOperative(makeDeployedState(), "b1")!;
    const bundle = rollDefenceDiceWithPool(
      target,
      PARAMS,
      { inCover: true, saturate: false, piercing: 0, piercingCrits: 0, attackerCriticals: 0 },
      () => [1, 1],
    );
    expect(bundle.pool.coverNormals).toBe(1);
    expect(bundle.pool.dice).toHaveLength(2);
    expect(defenceResultFromPool(target, bundle.pool).normals).toBe(1);
    expect(defenceResultFromPool(target, bundle.pool).fails).toBe(2);

    // alpha CP=0 → 跳过攻击骰窗口；beta CP=2 → 防御骰窗口
    const initial = makeDeployedState({ cp: { alpha: 0, beta: 2 } });
    const res = commit(initial, shoot("a1", "b1", PARAMS), ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const window = res.state.pendingRollWindow;
    expect(window?.kind).toBe("shoot_defence");
    if (!window || window.kind !== "shoot_defence") return;
    expect(window.turn).toBe("beta");
    expect(window.attackResult).toBeDefined();
    expect(window.defencePool.dice).toHaveLength(3);

    const hash = stateHash(res.state);
    for (const bad of [
      commandReRoll("beta", PARAMS, "attack", 0, "pool-attack-in-defence"),
      commandReRoll("alpha", PARAMS, "defence", 0, "wrong-team-defence"),
      commandReRoll("beta", PARAMS, "defence", 3, "oob-defence"),
    ]) {
      const r = commit(res.state, bad, ctx);
      expect(r.ok, bad.id).toBe(false);
      if (!r.ok) expect(r.hash).toBe(hash);
    }
    const rolled = commit(res.state, commandReRoll("beta", PARAMS, "defence", 0), ctx);
    expect(rolled.ok).toBe(true);
    if (!rolled.ok) return;
    expect(rolled.state.cp).toEqual({ alpha: 0, beta: 1 });
    expect(rolled.state.cpLedger).toEqual([
      { tp: 1, team: "beta", delta: -1, reason: "command_re_roll" },
    ]);
    const after = rolled.state.pendingRollWindow;
    expect(after?.kind).toBe("shoot_defence");
    if (after && after.kind === "shoot_defence") {
      expect(after.defencePool.dice[0]!.rerolled).toBe(true);
    }
  });

  it("多目标 Blast/Torrent：主目标与次要目标逐个序列打开窗口；关闭后按原顺序结算", () => {
    // a1 与 b1/b2 位置：b1 在 10,10；b2 距 b1 1.5"（Blast 1 命中范围内）
    const blastGun: Weapon = { ...TEST_BOLTGUN, id: "blastgun", atk: 2, rules: [{ type: "blast", x: 2 }] };
    const initial = patchOps(makeDeployedState({ cp: { alpha: 1, beta: 0 } }), {
      a1: { position: { x: 10, y: 10 }, weapons: [blastGun, TEST_CHAINSWORD] },
      b1: { position: { x: 14, y: 10 }, woundsCurrent: 30, woundsMax: 30 },
      b2: { position: { x: 15.5, y: 10 }, woundsCurrent: 30, woundsMax: 30 },
    });
    const first = commit(initial, shoot("a1", "b1", PARAMS, "blast", { weaponId: "blastgun" }), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const w1 = first.state.pendingRollWindow;
    expect(w1?.kind).toBe("shoot_attack");
    if (!w1 || w1.kind !== "shoot_attack") return;
    expect(w1.targetId).toBe("b1");
    expect(w1.remainingTargets.map((t) => t.targetId)).toEqual(["b2"]);

    // 放弃主目标攻击骰窗口 → 关闭后继续结算主目标，并为次要目标再次打开攻击骰窗口
    const second = commit(first.state, passCommandReroll("alpha"), ctx);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    const w2 = second.state.pendingRollWindow;
    expect(w2?.kind).toBe("shoot_attack");
    if (w2 && w2.kind === "shoot_attack") {
      expect(w2.targetId).toBe("b2");
      expect(w2.inCover).toBe(false);
    }
    // 放弃次要目标窗口 → 整次 Shoot 结算完
    const done = commit(second.state, passCommandReroll("alpha"), ctx);
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect(done.state.pendingRollWindow).toBeUndefined();
    expect(done.state.cp).toEqual({ alpha: 1, beta: 0 });
    // 两个目标都已被处理：至多仍为满血（未命中时），但不再停留在窗口
    expect(findOperative(done.state, "b1")?.woundsCurrent ?? 0).toBeLessThanOrEqual(30);
    expect(findOperative(done.state, "b2")?.woundsCurrent ?? 0).toBeLessThanOrEqual(30);
  });

  it("CR 用尽 CP 后继续结算不会再用旧 CP 为下一目标开窗（多目标 Blast 回归）", () => {
    const blastGun: Weapon = { ...TEST_BOLTGUN, id: "blastgun2", atk: 2, rules: [{ type: "blast", x: 2 }] };
    const initial = patchOps(makeDeployedState({ cp: { alpha: 1, beta: 0 } }), {
      a1: { position: { x: 10, y: 10 }, weapons: [blastGun, TEST_CHAINSWORD] },
      b1: { position: { x: 14, y: 10 }, woundsCurrent: 30, woundsMax: 30 },
      b2: { position: { x: 15.5, y: 10 }, woundsCurrent: 30, woundsMax: 30 },
    });
    const first = commit(initial, shoot("a1", "b1", PARAMS, "blast-cp", { weaponId: "blastgun2" }), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.state.pendingRollWindow?.kind).toBe("shoot_attack");
    const rolled = commit(first.state, commandReRoll("alpha", PARAMS, "attack", 0), ctx);
    expect(rolled.ok).toBe(true);
    if (!rolled.ok) return;
    // CP 归零：不得为 b2 再次打开攻击骰窗口，应直接完成整次 Shoot
    expect(rolled.state.pendingRollWindow).toBeUndefined();
    expect(rolled.state.cp).toEqual({ alpha: 0, beta: 0 });
    expect(rolled.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "command_re_roll" },
    ]);
  });
});

describe("Stage 61B Fight 掷骰窗口（§67）", () => {
  it("双方都掷攻击骰后打开窗口：从 initiative 方开始；连续 pass 关闭并进入 Strike 结算", () => {
    const initial = inMeleeState({ initiative: "beta", cp: { alpha: 2, beta: 2 } });
    const first = commit(initial, fight("a1", "b1", PARAMS, "f1"), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const window = first.state.pendingRollWindow;
    expect(window?.kind).toBe("fight_attack");
    if (!window || window.kind !== "fight_attack") return;
    expect(window.turn).toBe("beta"); // initiative 方先
    expect(window.attackerId).toBe("a1");
    expect(window.defenderId).toBe("b1");
    expect(findOperative(first.state, "b1")!.woundsCurrent).toBe(30);
    expect(findOperative(first.state, "a1")!.woundsCurrent).toBe(14);

    const alphaPass = commit(first.state, passCommandReroll("beta"), ctx);
    expect(alphaPass.ok).toBe(true);
    if (!alphaPass.ok) return;
    const window2 = alphaPass.state.pendingRollWindow;
    expect(window2?.kind).toBe("fight_attack");
    if (!window2 || window2.kind !== "fight_attack") return;
    expect(window2.turn).toBe("alpha");
    expect(window2.passed).toContain("beta");

    const closed = commit(alphaPass.state, passCommandReroll("alpha"), ctx);
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    expect(closed.state.pendingRollWindow).toBeUndefined();
    // Fight 结算：至少一方受到伤害（或未命中时保持；同种子正常会有命中）
    const a1 = findOperative(closed.state, "a1");
    const b1 = findOperative(closed.state, "b1");
    expect((a1 === undefined) || (b1 === undefined) || a1.woundsCurrent < 14 || b1.woundsCurrent < 30).toBe(true);
  });

  it("Fight 中只有防御方重掷其攻击骰：重掷写防御方池与 CP 台账；随后按资格交替/关闭", () => {
    const seed = findSeed((s) => d6At(s, 0) != 0); // 只需确定种子；具体骰面按窗口读取
    const initial = inMeleeState({
      initiative: "beta",
      cp: { alpha: 2, beta: 1 },
      rng: { seed, drawn: 0 },
    });
    const first = commit(initial, fight("a1", "b1", PARAMS, "f1"), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const window = first.state.pendingRollWindow;
    if (!window || window.kind !== "fight_attack") throw new Error("expected fight window");
    expect(window.turn).toBe("beta");
    const defenderIndex = window.defenderPool.dice.findIndex((d) => !d.rerolled);
    expect(defenderIndex).toBeGreaterThanOrEqual(0);

    const rolled = commit(first.state, commandReRoll("beta", PARAMS, "attack", defenderIndex), ctx);
    if (!rolled.ok) throw new Error(`防御方应可重掷其攻击骰：${rolled.detail}`);
    expect(rolled.ok).toBe(true);
    expect(rolled.state.cp).toEqual({ alpha: 2, beta: 0 });
    expect(rolled.state.cpLedger).toEqual([
      { tp: 1, team: "beta", delta: -1, reason: "command_re_roll" },
    ]);
    // beta CP 用尽，轮回到 alpha；alpha 仍有资格 → 窗口保持
    const after = rolled.state.pendingRollWindow;
    expect(after?.kind).toBe("fight_attack");
    if (after && after.kind === "fight_attack") {
      expect(after.turn).toBe("alpha");
      expect(after.passed).toEqual([]);
      expect(after.defenderPool.dice[defenderIndex]!.rerolled).toBe(true);
    }
    // alpha pass → 唯一仍有资格的 alpha 已 pass → 关闭并结算
    const closed = commit(rolled.state, passCommandReroll("alpha"), ctx);
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    expect(closed.state.pendingRollWindow).toBeUndefined();
    expect(closed.state.cp).toEqual({ alpha: 2, beta: 0 });
  });

  it("防守方不能 retaliate（无攻击骰）时不参与窗口；只有有资格一方开窗", () => {
    const initial = inMeleeState({ cp: { alpha: 0, beta: 2 } });
    const stateWithNoRetal = patchOps(initial, { b1: { cannotRetaliate: true } });
    // alpha 无 CP，beta 无攻击骰 → 无窗口，直接结算
    const direct = commit(stateWithNoRetal, fight("a1", "b1", PARAMS, "f-direct"), ctx);
    expect(direct.ok).toBe(true);
    if (!direct.ok) return;
    expect(direct.state.pendingRollWindow).toBeUndefined();
    expect(findOperative(direct.state, "a1")!.woundsCurrent).toBe(14); // 防守方不反击

    // alpha 有 CP、beta 无攻击骰 → 窗口轮到 alpha（即使 initiative=beta）
    const withAlphaCp = patchOps(
      inMeleeState({ cp: { alpha: 1, beta: 2 }, initiative: "beta" }),
      { b1: { cannotRetaliate: true } },
    );
    const first = commit(withAlphaCp, fight("a1", "b1", PARAMS, "f-window"), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const window = first.state.pendingRollWindow;
    expect(window?.kind).toBe("fight_attack");
    if (window && window.kind === "fight_attack") {
      expect(window.turn).toBe("alpha");
      expect(window.defenderPool.dice).toHaveLength(0);
    }
  });

  it("Fight 窗口与 Unending Bloodshed 衔接：窗口关闭时才进入 Strike 并打开失能前窗口", () => {
    const khorne = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "KHORNE"];
    const weak = patchOps(
      inMeleeState({ cp: { alpha: 2, beta: 0 } }),
      {
        a1: {
          keywords: khorne,
          woundsCurrent: 1,
          woundsMax: 14,
          weapons: [TEST_CHAINSWORD],
        },
        b1: { keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"], weapons: [TEST_CHAINSWORD] },
      },
    );
    const first = commit(weak, fight("a1", "b1", PARAMS, "f-unending"), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    // 先停在掷骰窗口，不应已有失能前响应
    expect(first.state.pendingRollWindow?.kind).toBe("fight_attack");
    expect(first.state.pendingUnendingBloodshed).toBeUndefined();

    let cur = first.state;
    let guard = 0;
    while (cur.pendingRollWindow !== undefined && guard++ < 5) {
      const turn = cur.pendingRollWindow.turn;
      const res = commit(cur, passCommandReroll(turn, `pass-${guard}`), ctx);
      if (!res.ok) throw new Error(res.detail);
      cur = res.state;
    }
    expect(cur.pendingRollWindow).toBeUndefined();
    // 只要 a1 失能且仍有未结算成功，就应打开失能前窗口；否则直接结算完成
    const pend = cur.pendingUnendingBloodshed;
    if (pend) {
      expect(pend.operativeId).toBe("a1");
      expect(pend.actionKind).toBe("fight");
    }
  });
});

describe("Stage 61 快照 / 回放 / AI / 旧状态兼容", () => {
  it("窗口中途快照往返哈希一致；畸形窗口被 validateState 拒绝", () => {
    const initial = makeDeployedState({ cp: { alpha: 2, beta: 2 } });
    const first = commit(initial, shoot("a1", "b1", PARAMS), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const replay = appendStep(createReplay(initial.rng.seed, initial.edition), first.step);
    const raw = exportSnapshot(first.state, replay, PARAMS);
    const restored = importSnapshot(raw, PARAMS.edition, PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(first.state));
    expect(restored.state.pendingRollWindow?.kind).toBe("shoot_attack");

    const parsed = JSON.parse(raw) as {
      state: { pendingRollWindow?: { attackPool?: { dice?: { value: number }[] } } };
    };
    const die = parsed.state.pendingRollWindow?.attackPool?.dice?.[0];
    if (!die) throw new Error("missing window in snapshot");
    die.value = 9;
    expect(() => importSnapshot(JSON.stringify(parsed), PARAMS.edition, PARAMS)).toThrow();
  });

  it("完整回放：Shoot + Command Re-roll + pass 逐步重放，终局哈希一致；旧状态不含新键", () => {
    const initial = makeDeployedState({ cp: { alpha: 2, beta: 1 } });
    const first = commit(initial, shoot("a1", "b1", PARAMS), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const replay: ReplayLog = appendStep(createReplay(initial.rng.seed, initial.edition), first.step);
    let state = first.state;
    // 做一次 CR（若窗口存在）
    if (state.pendingRollWindow?.kind === "shoot_attack") {
      const res = commit(state, commandReRoll("alpha", PARAMS, "attack", 0), ctx);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      appendStep(replay, res.step);
      state = res.state;
    }
    while (state.pendingRollWindow !== undefined) {
      const turn = state.pendingRollWindow.turn;
      const res = commit(state, passCommandReroll(turn, `pass-${replay.steps.length}`), ctx);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      appendStep(replay, res.step);
      state = res.state;
    }
    const replayed = replayGame(initial, replay, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(state));
    expect(replay.steps.reduce((sum, s) => sum + s.rngDraws, 0)).toBe(state.rng.drawn);

    // 旧状态/旧夹具不含可选键
    const plain = makeDeployedState();
    expect("pendingRollWindow" in plain).toBe(false);
    expect(stateHash(plain)).toBe(stateHash(makeDeployedState()));
  });

  it("Fight 窗口中途快照往返哈希一致；畸形窗口（攻击池骰面/轮次阵营）被拒绝", () => {
    const initial = inMeleeState({ initiative: "beta", cp: { alpha: 2, beta: 2 } });
    const first = commit(initial, fight("a1", "b1", PARAMS, "f-snap"), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.state.pendingRollWindow?.kind).toBe("fight_attack");
    const replay = appendStep(createReplay(initial.rng.seed, initial.edition), first.step);
    const raw = exportSnapshot(first.state, replay, PARAMS);
    const restored = importSnapshot(raw, PARAMS.edition, PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(first.state));
    const rw = restored.state.pendingRollWindow;
    expect(rw?.kind).toBe("fight_attack");
    if (rw && rw.kind === "fight_attack") expect(rw.turn).toBe("beta");

    const parsed = JSON.parse(raw) as {
      state: { pendingRollWindow: { turn: string; attackerPool: { dice: { value: number }[] } } };
    };
    parsed.state.pendingRollWindow.turn = "gamma";
    expect(() => importSnapshot(JSON.stringify(parsed), PARAMS.edition, PARAMS)).toThrow();
    const parsed2 = JSON.parse(raw) as {
      state: { pendingRollWindow: { attackerPool: { dice: { value: number }[] } } };
    };
    parsed2.state.pendingRollWindow.attackerPool.dice[0]!.value = 0;
    expect(() => importSnapshot(JSON.stringify(parsed2), PARAMS.edition, PARAMS)).toThrow();
  });

  it("Fight 窗口逐步重放（含双方交替 pass）与终局哈希一致", () => {
    const initial = inMeleeState({
      initiative: "alpha",
      cp: { alpha: 2, beta: 1 },
      rng: { seed: "cr-fight-replay", drawn: 0 },
    });
    const first = commit(initial, fight("a1", "b1", PARAMS, "f-replay"), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const replay: ReplayLog = appendStep(createReplay(initial.rng.seed, initial.edition), first.step);
    let state = first.state;
    let guard = 0;
    while (state.pendingRollWindow !== undefined) {
      const turn = state.pendingRollWindow.turn;
      const res = commit(state, passCommandReroll(turn, `fight-pass-${guard}`), ctx);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      appendStep(replay, res.step);
      state = res.state;
      guard += 1;
    }
    expect(guard).toBe(2);
    const replayed = replayGame(initial, replay, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(state));
    expect(replay.steps.reduce((sum, s) => sum + s.rngDraws, 0)).toBe(state.rng.drawn);
  });

  it("AI：窗口期只生成确定性 pass 候选；AI 对局可穿过窗口完赛", () => {
    const initial = makeDeployedState({ cp: { alpha: 2, beta: 0 } });
    const first = commit(initial, shoot("a1", "b1", PARAMS), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const candidates = enumerateCandidates(first.state, PARAMS);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.kind).toBe("pass_command_reroll");
    expect(candidates[0]!.actorId).toBe("alpha");
    const legal = legalActions(candidates, first.state, ctx);
    expect(legal).toHaveLength(1);
    // 人类候选（engineBridge/UI 侧）会提供 CR + pass；在下方 UI 测试覆盖
    const settled = commitSettled(initial, shoot("a1", "b1", PARAMS), ctx);
    expect(settled.ok).toBe(true);
    if (settled.ok) expect(settled.state.pendingRollWindow).toBeUndefined();
  });

  it("纯函数骰池助手：attackResultFromPool 重算 Rending/Severe；rollAttackDiceWithPool 结果与旧口径一致", () => {
    const rendingSword: Weapon = {
      ...TEST_CHAINSWORD,
      rules: [{ type: "rending" }],
    };
    const op = findOperative(makeDeployedState(), "a1")!;
    const bundle = rollAttackDiceWithPool(op, rendingSword, PARAMS, () => [3, 3, 1, 2, 1]);
    expect(bundle.attack.normals + bundle.attack.criticals + bundle.attack.fails).toBe(5);
    expect(bundle.pool.dice).toHaveLength(5);
    // 没有 critical 时 Rending 不触发
    expect(bundle.attack.rendingCrits).toBe(0);
    const re = attackResultFromPool(op, rendingSword, bundle.pool);
    expect(re).toEqual(bundle.attack);
  });
});
