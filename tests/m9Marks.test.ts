import { describe, expect, it } from "vitest";
import { effectiveMoveIn, reposition } from "../src/engine/actions";
import {
  resolveFight,
  resolveShoot,
  resolveShootSequence,
  stateDiceRoller,
} from "../src/engine/combat";
import { legalActions } from "../src/engine/engine";
import { markAttackWeapon, markMoveBonusIn, markOfChaos } from "../src/engine/marks";
import type { DamageEvent, GameState, Operative, Weapon } from "../src/engine/types";
import { buildActionBar } from "../src/ui/viewModel";
import { PARAMS, TEST_CHAINSWORD, ctx, makeDeployedState } from "./fixtures";

/**
 * Stage 55（§60）：Marks of Chaos 静态被动
 * - KHORNE Wrathful Onslaught（[LG] p.4）：近战武器 Severe
 * - TZEENTCH Empyreal Guidance（[LG] p.5）：远程武器 Severe
 * - NURGLE Disgusting Vigour（[LG] p.5）：Normal Dmg ≥3 时逐枚掷 1D6，5+ 该次伤害 −1
 * - SLAANESH Unnatural Agility（[LG] p.5）：Move +1"
 * - UNDIVIDED Vicious Reavers（[LG] p.5）：对 6" 内敌方射击/战斗/反击时武器 Ceaseless
 */

function scripted(...batches: number[][]) {
  let call = 0;
  return (count: number): number[] => {
    const batch = batches[call];
    call += 1;
    if (!batch || batch.length !== count) {
      throw new Error(
        `预设骰面不符：第 ${call} 次期望 ${count} 颗，得到 ${batch ? batch.length : "无"}`,
      );
    }
    return batch;
  };
}

function withOps(
  state: GameState,
  overrides: Record<string, Partial<Operative>>,
): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) =>
      overrides[op.id] ? { ...op, ...overrides[op.id] } : op,
    ),
  };
}

const RANGED_2: Weapon = {
  id: "ranged_2",
  name: "Ranged test gun",
  kind: "ranged",
  atk: 2,
  hit: 3,
  dmgNormal: 3,
  dmgCrit: 4,
  rangeIn: null,
  rules: [],
};

const MELEE_2: Weapon = {
  id: "melee_2",
  name: "Melee test blade",
  kind: "melee",
  atk: 2,
  hit: 3,
  dmgNormal: 4,
  dmgCrit: 5,
  rangeIn: null,
  rules: [],
};

const BLAST_2: Weapon = {
  ...RANGED_2,
  id: "blast_2",
  name: "Blast test gun",
  rules: [{ type: "blast", x: 2 }],
};

const WEAK_BLADE: Weapon = {
  id: "weak_blade",
  name: "Weak blade",
  kind: "melee",
  atk: 1,
  hit: 4,
  dmgNormal: 1,
  dmgCrit: 2,
  rangeIn: null,
  rules: [],
};

const WEAK_2: Weapon = {
  id: "weak_2",
  name: "Weak test blade",
  kind: "melee",
  atk: 1,
  hit: 3,
  dmgNormal: 2,
  dmgCrit: 3,
  rangeIn: null,
  rules: [],
};

const MARKS = {
  alpha: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"],
  beta: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"],
};

describe("Stage 55 Marks of Chaos 静态被动（§60，[LG] p.4–5）", () => {
  it("markOfChaos 只对 LEGIONARY 生效；非 LEGIONARY / 无 Mark 返回 null", () => {
    const base = makeDeployedState();
    const a1 = base.operatives.find((o) => o.id === "a1")!;
    expect(markOfChaos(a1)).toBeNull();
    expect(markOfChaos({ ...a1, keywords: ["LEGIONARY", "KHORNE"] })).toBe("KHORNE");
    expect(markOfChaos({ ...a1, keywords: ["KHORNE"] })).toBeNull();
    expect(markMoveBonusIn({ ...a1, keywords: ["LEGIONARY", "SLAANESH"] })).toBe(1);
    expect(markMoveBonusIn({ ...a1, keywords: ["SLAANESH"] })).toBe(0);
  });

  it("KHORNE：近战 Severe；远程不获得 Severe", () => {
    const state = withOps(makeDeployedState(), {
      a1: { keywords: [...MARKS.alpha, "KHORNE"], position: { x: 4, y: 2 } },
      b1: { keywords: [...MARKS.beta], position: { x: 6, y: 2 } },
    });
    const fight = resolveFight(
      state,
      "a1",
      "b1",
      MELEE_2,
      WEAK_BLADE,
      PARAMS,
      scripted([3, 3], [1]),
    );
    expect(fight.attackerAttack.normals).toBe(1);
    expect(fight.attackerAttack.criticals).toBe(1);
    expect(fight.attackerAttack.severeCrits).toBe(1);

    const plain = withOps(makeDeployedState(), {
      a1: { keywords: [...MARKS.alpha], position: { x: 4, y: 2 } },
      b1: { keywords: [...MARKS.beta], position: { x: 6, y: 2 } },
    });
    const plainFight = resolveFight(
      plain,
      "a1",
      "b1",
      MELEE_2,
      WEAK_BLADE,
      PARAMS,
      scripted([3, 3], [1]),
    );
    expect(plainFight.attackerAttack.normals).toBe(2);
    expect(plainFight.attackerAttack.criticals).toBe(0);
    expect(plainFight.attackerAttack.severeCrits).toBe(0);

    const shoot = resolveShootSequence(
      state,
      "a1",
      "b1",
      RANGED_2,
      PARAMS,
      scripted([3, 3], [1, 1, 1]),
    );
    expect(shoot.attack.normals).toBe(2);
    expect(shoot.attack.criticals).toBe(0);
    expect(shoot.attack.severeCrits).toBe(0);
  });

  it("TZEENTCH：远程 Severe；近战不获得 Severe；非 LEGIONARY 不生效", () => {
    const state = withOps(makeDeployedState(), {
      a1: { keywords: [...MARKS.alpha, "TZEENTCH"] },
    });
    const shoot = resolveShootSequence(
      state,
      "a1",
      "b1",
      RANGED_2,
      PARAMS,
      scripted([3, 3], [1, 1, 1]),
    );
    expect(shoot.attack.normals).toBe(1);
    expect(shoot.attack.criticals).toBe(1);
    expect(shoot.attack.severeCrits).toBe(1);

    const close = withOps(state, {
      a1: { position: { x: 4, y: 2 }, keywords: [...MARKS.alpha, "TZEENTCH"] },
      b1: { position: { x: 6, y: 2 } },
    });
    const fight = resolveFight(
      close,
      "a1",
      "b1",
      MELEE_2,
      WEAK_BLADE,
      PARAMS,
      scripted([3, 3], [1]),
    );
    expect(fight.attackerAttack.normals).toBe(2);
    expect(fight.attackerAttack.criticals).toBe(0);
    expect(fight.attackerAttack.severeCrits).toBe(0);

    const nonLegionary = withOps(makeDeployedState(), {
      a1: { keywords: ["CHAOS", "TZEENTCH"] },
    });
    const plain = resolveShootSequence(
      nonLegionary,
      "a1",
      "b1",
      RANGED_2,
      PARAMS,
      scripted([3, 3], [1, 1, 1]),
    );
    expect(plain.attack.normals).toBe(2);
    expect(plain.attack.severeCrits).toBe(0);
  });

  it("UNDIVIDED：射击 6\" 内目标获得 Ceaseless（基座间距边界 6\" 合法、>6\" 不生效）", () => {
    const within = withOps(makeDeployedState(), {
      a1: { keywords: [...MARKS.alpha, "UNDIVIDED"], position: { x: 4, y: 2 } },
      b1: { position: { x: 12, y: 2 } }, // 中心距 8"，基座半径各 1" ⇒ 基座间距 6"
    });
    const shotIn = resolveShootSequence(
      within,
      "a1",
      "b1",
      RANGED_2,
      PARAMS,
      scripted([2, 1], [3], [1, 1, 1]),
    );
    expect(shotIn.attack.rolledValues).toEqual([2, 1, 3]);
    expect(shotIn.attack.normals).toBe(1);
    expect(shotIn.attack.fails).toBe(1);

    const beyond = withOps(makeDeployedState(), {
      a1: { keywords: [...MARKS.alpha, "UNDIVIDED"], position: { x: 4, y: 2 } },
      b1: { position: { x: 12.1, y: 2 } }, // 基座间距 6.1"
    });
    const shotOut = resolveShootSequence(
      beyond,
      "a1",
      "b1",
      RANGED_2,
      PARAMS,
      scripted([2, 1], [1, 1, 1]),
    );
    expect(shotOut.attack.rolledValues).toEqual([2, 1]);
    expect(shotOut.attack.normals).toBe(0);
    expect(shotOut.attack.fails).toBe(2);
  });

  it("UNDIVIDED：Blast 主目标与次要目标各自判断 6\" 距离", () => {
    const state = withOps(makeDeployedState(), {
      a1: { keywords: [...MARKS.alpha, "UNDIVIDED"], position: { x: 4, y: 2 } },
      a2: { position: { x: 18, y: 15 } }, // 移出 Blast 范围，避免成为额外次要目标
      b1: { position: { x: 11.8, y: 2 } }, // 间距 5.8"（主目标在 6" 内）
      b2: { position: { x: 14, y: 2 } }, // 间距 8"（次要在 6" 外；与 b1 间距 0.2"）
    });
    const result = resolveShoot(
      state,
      "a1",
      "b1",
      BLAST_2,
      PARAMS,
      scripted([2, 1], [3], [1, 1, 1], [2, 1], [1, 1, 1]),
    );
    expect(result.primary.attack.rolledValues).toEqual([2, 1, 3]);
    expect(result.primary.attack.normals).toBe(1);
    expect(result.secondary).toHaveLength(1);
    expect(result.secondary[0]!.targetId).toBe("b2");
    expect(result.secondary[0]!.attack.rolledValues).toEqual([2, 1]);
    expect(result.secondary[0]!.attack.normals).toBe(0);
  });

  it("UNDIVIDED：近战/反击 6\" 内获得 Ceaseless；>6\" 不获得（纯武器修正）", () => {
    const base = makeDeployedState();
    const a1 = { ...base.operatives.find((o) => o.id === "a1")!, keywords: [...MARKS.alpha, "UNDIVIDED"] };
    const near = { ...base.operatives.find((o) => o.id === "b1")!, position: { x: 6, y: 2 } };
    const far = { ...near, position: { x: 20, y: 20 } };
    const nearWeapon = markAttackWeapon(a1, TEST_CHAINSWORD, near);
    const farWeapon = markAttackWeapon(a1, TEST_CHAINSWORD, far);
    expect(nearWeapon.rules.some((r) => r.type === "ceaseless")).toBe(true);
    expect(farWeapon.rules.some((r) => r.type === "ceaseless")).toBe(false);
    // 不重复追加
    const already = markAttackWeapon(a1, nearWeapon, near);
    expect(already.rules.filter((r) => r.type === "ceaseless")).toHaveLength(1);
  });

  it("SLAANESH：Move +1\"，与 Injured 叠加；非 LEGIONARY 不生效", () => {
    const slaanesh = withOps(makeDeployedState(), {
      a1: { keywords: [...MARKS.alpha, "SLAANESH"] },
    });
    const a1 = slaanesh.operatives.find((o) => o.id === "a1")!;
    expect(effectiveMoveIn(a1, PARAMS, slaanesh)).toBe(7);

    const injuredState = withOps(slaanesh, {
      a1: { keywords: [...MARKS.alpha, "SLAANESH"], woundsCurrent: 6, woundsMax: 14 },
    });
    const injuredOp = injuredState.operatives.find((o) => o.id === "a1")!;
    // Slaanesh 6+1=7；Injured（6 < 14/2）−2" ⇒ 5"
    expect(effectiveMoveIn(injuredOp, PARAMS, injuredState)).toBe(5);

    const nonLegionary = withOps(makeDeployedState(), {
      a1: { keywords: ["CHAOS", "SLAANESH"] },
    });
    expect(
      effectiveMoveIn(nonLegionary.operatives.find((o) => o.id === "a1")!, PARAMS, nonLegionary),
    ).toBe(6);
  });

  it("SLAANESH：Reposition 合法性与 UI 移动上限均由 effectiveMoveIn 派生（7\"）", () => {
    const target = { x: 4, y: 9 }; // 距 a1 (4,2) 正好 7"
    const action = reposition("a1", target, PARAMS);
    const slaanesh = withOps(makeDeployedState(), {
      a1: { keywords: [...MARKS.alpha, "SLAANESH"] },
    });
    const plain = makeDeployedState();

    expect(legalActions([action], plain, ctx)).toHaveLength(0);
    const legal = legalActions([action], slaanesh, ctx);
    expect(legal).toHaveLength(1);

    const bar = buildActionBar(slaanesh, PARAMS, legal, "a1", null);
    expect(bar.moveModes.find((m) => m.kind === "reposition")?.maxIn).toBe(7);
    const plainBar = buildActionBar(plain, PARAMS, [], "a1", null);
    expect(plainBar.moveModes).toHaveLength(0);
  });
});

describe("Stage 56 NURGLE Disgusting Vigour（§61，[LG] p.5）", () => {
  const NURGLE = [...MARKS.beta, "NURGLE"];

  function nurgleState(overrides: Record<string, Partial<Operative>> = {}): GameState {
    const base: Record<string, Partial<Operative>> = {
      a1: { position: { x: 4, y: 2 }, keywords: [...MARKS.alpha] },
      a2: { position: { x: 25, y: 15 } },
      b1: { position: { x: 8, y: 2 }, keywords: [...NURGLE] },
      b2: { position: { x: 11, y: 2 } },
    };
    for (const [id, patch] of Object.entries(overrides)) {
      base[id] = { ...(base[id] ?? {}), ...patch };
    }
    return withOps(makeDeployedState(), base);
  }

  it("射击：逐枚未挡住 Normal Dmg=3 掷 1D6，5+ 该枚 −1；总伤害/观察者/日志同口径", () => {
    const state = nurgleState();
    const events: DamageEvent[] = [];
    const result = resolveShootSequence(
      state,
      "a1",
      "b1",
      RANGED_2,
      PARAMS,
      scripted([3, 3], [1, 1, 1], [5], [4]),
      {},
      (event) => events.push(event),
    );
    expect(result.attack.normals).toBe(2);
    expect(result.unblocked).toEqual({ normals: 2, criticals: 0 });
    expect(result.damageFromAttackDice).toBe(5);
    expect(result.totalDamageToTarget).toBe(5);
    expect(result.disgustingVigour).toEqual({
      rolls: [
        { roll: 5, reduced: true },
        { roll: 4, reduced: false },
      ],
      reduced: 1,
    });
    expect(state.operatives.find((o) => o.id === "b1")!.woundsCurrent).toBe(9);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: "shoot", rawAmount: 5, amount: 5 });
  });

  it("射击：6 也减 1；1–4 不减；Normal Dmg=2 不触发且不掷骰", () => {
    const six = resolveShootSequence(
      nurgleState(),
      "a1",
      "b1",
      { ...RANGED_2, dmgNormal: 4 },
      PARAMS,
      scripted([3, 3], [1, 1, 1], [6], [3]),
    );
    // 两枚 4 伤：6 减 1 → 3，3 不减 → 4，共 7。
    expect(six.damageFromAttackDice).toBe(7);
    expect(six.disgustingVigour).toEqual({
      rolls: [
        { roll: 6, reduced: true },
        { roll: 3, reduced: false },
      ],
      reduced: 1,
    });

    const small = resolveShootSequence(
      nurgleState(),
      "a1",
      "b1",
      { ...RANGED_2, dmgNormal: 2 },
      PARAMS,
      scripted([3, 3], [1, 1, 1]),
    );
    expect(small.damageFromAttackDice).toBe(4);
    expect(small.disgustingVigour).toBeUndefined();

    const plainTarget = resolveShootSequence(
      withOps(nurgleState(), { b1: { keywords: [...MARKS.beta] } }),
      "a1",
      "b1",
      RANGED_2,
      PARAMS,
      scripted([3, 3], [1, 1, 1]),
    );
    expect(plainTarget.damageFromAttackDice).toBe(6);
    expect(plainTarget.disgustingVigour).toBeUndefined();

    const nonLegionary = resolveShootSequence(
      nurgleState({ b1: { keywords: ["CHAOS", "NURGLE"] } }),
      "a1",
      "b1",
      RANGED_2,
      PARAMS,
      scripted([3, 3], [1, 1, 1]),
    );
    expect(nonLegionary.damageFromAttackDice).toBe(6);
    expect(nonLegionary.disgustingVigour).toBeUndefined();
  });

  it("射击：只有 critical 伤害（含 Devastating 之外的 critical）不触发", () => {
    const critOnly = resolveShootSequence(
      nurgleState(),
      "a1",
      "b1",
      RANGED_2,
      PARAMS,
      scripted([6, 1], [1, 1, 1]),
    );
    expect(critOnly.attack.criticals).toBe(1);
    expect(critOnly.attack.normals).toBe(0);
    expect(critOnly.damageFromAttackDice).toBe(4);
    expect(critOnly.disgustingVigour).toBeUndefined();

    // [6,3]：1 critical（4）+ 1 normal（3，仅 normal 触发一枚 D6，roll 5 → 2），共 6。
    const mixed = resolveShootSequence(
      nurgleState(),
      "a1",
      "b1",
      RANGED_2,
      PARAMS,
      scripted([6, 3], [1, 1, 1], [5]),
    );
    expect(mixed.damageFromAttackDice).toBe(6);
    expect(mixed.disgustingVigour?.rolls).toHaveLength(1);
  });

  it("射击 Blast：主目标与次要目标各自判定 NURGLE（仅 NURGLE 次要目标掷骰减伤）", () => {
    const state = withOps(makeDeployedState(), {
      a1: { position: { x: 4, y: 2 }, keywords: [...MARKS.alpha] },
      a2: { position: { x: 26, y: 16 } },
      b1: { position: { x: 8, y: 2 }, keywords: [...MARKS.beta] },
      b2: { position: { x: 11, y: 2 }, keywords: [...NURGLE] },
    });
    const result = resolveShoot(
      state,
      "a1",
      "b1",
      BLAST_2,
      PARAMS,
      scripted([3, 3], [1, 1, 1], [3, 3], [1, 1, 1], [5], [5]),
    );
    expect(result.primary.damageFromAttackDice).toBe(6);
    expect(result.primary.disgustingVigour).toBeUndefined();
    expect(result.secondary).toHaveLength(1);
    const sec = result.secondary[0]!;
    expect(sec.targetId).toBe("b2");
    expect(sec.damageFromAttackDice).toBe(4);
    expect(sec.disgustingVigour).toEqual({
      rolls: [
        { roll: 5, reduced: true },
        { roll: 5, reduced: true },
      ],
      reduced: 2,
    });
    expect(state.operatives.find((o) => o.id === "b2")!.woundsCurrent).toBe(10);
  });

  it("目标低血量：同一 Shoot 序列的每枚未挡住 normal 命中仍各掷 1D6（同时结算）", () => {
    const state = nurgleState({ b1: { woundsCurrent: 2 } });
    // 两枚 normal，每枚 3 伤；无论目标是否会被第一枚击倒，两枚命中都属于本次序列，各掷 1 次。
    const result = resolveShootSequence(
      state,
      "a1",
      "b1",
      RANGED_2,
      PARAMS,
      scripted([3, 3], [1, 1, 1], [5], [4]),
    );
    expect(result.disgustingVigour).toEqual({
      rolls: [
        { roll: 5, reduced: true },
        { roll: 4, reduced: false },
      ],
      reduced: 1,
    });
    expect(result.damageFromAttackDice).toBe(5);
    expect(result.incapacitated.map((o) => o.id)).toEqual(["b1"]);
  });

  it("Devastating 伤害不是 Normal Dmg：只减 normal 命中，Devastating 与 critical 伤害不变", () => {
    const state = nurgleState();
    const devastating: Weapon = {
      ...RANGED_2,
      id: "devastating_gun",
      rules: [{ type: "devastating", x: 1 }],
    };
    const result = resolveShootSequence(
      state,
      "a1",
      "b1",
      devastating,
      PARAMS,
      scripted([6, 3], [1, 1, 1], [5]),
    );
    expect(result.unblocked).toEqual({ normals: 1, criticals: 1 });
    expect(result.devastatingToTarget).toBe(1);
    // critical 4 + normal 3→2 = 6；再加 Devastating 1 共 7。
    expect(result.damageFromAttackDice).toBe(6);
    expect(result.totalDamageToTarget).toBe(7);
    expect(result.disgustingVigour).toEqual({
      rolls: [{ roll: 5, reduced: true }],
      reduced: 1,
    });
    expect(state.operatives.find((o) => o.id === "b1")!.woundsCurrent).toBe(7);
  });

  it("Fight：每次 normal strike 单独掷骰；critical 不触发；日志与总伤害使用减伤后数值", () => {
    const state = withOps(makeDeployedState(), {
      a1: { position: { x: 4, y: 2 }, keywords: [...MARKS.alpha] },
      b1: { position: { x: 6, y: 2 }, keywords: [...NURGLE] },
    });
    const result = resolveFight(
      state,
      "a1",
      "b1",
      MELEE_2,
      WEAK_BLADE,
      PARAMS,
      scripted([3, 3], [1], [5], [1]),
    );
    const strikes = result.log.filter((entry) => entry.action === "strike");
    expect(strikes).toEqual([
      {
        actor: "attacker",
        action: "strike",
        die: "normal",
        damage: 3,
        disgustingVigour: { roll: 5, reduced: true },
      },
      {
        actor: "attacker",
        action: "strike",
        die: "normal",
        damage: 4,
        disgustingVigour: { roll: 1, reduced: false },
      },
    ]);
    expect(result.damageToDefender).toBe(7);
    expect(state.operatives.find((o) => o.id === "b1")!.woundsCurrent).toBe(7);

    const critState = withOps(makeDeployedState(), {
      a1: { position: { x: 4, y: 2 }, keywords: [...MARKS.alpha] },
      b1: { position: { x: 6, y: 2 }, keywords: [...NURGLE] },
    });
    const crit = resolveFight(
      critState,
      "a1",
      "b1",
      MELEE_2,
      WEAK_BLADE,
      PARAMS,
      scripted([6, 1], [1]),
    );
    const critStrikes = crit.log.filter((entry) => entry.action === "strike");
    expect(critStrikes).toEqual([
      { actor: "attacker", action: "strike", die: "critical", damage: 5 },
    ]);
    expect(crit.damageToDefender).toBe(5);
  });

  it("Fight 固定策略：不把可被 Disgusting Vigour −1 的 normal 骰当作必然击倒", () => {
    const base = makeDeployedState();
    const state = withOps(base, {
      a1: { position: { x: 4, y: 2 }, keywords: [...MARKS.alpha] },
      b1: { position: { x: 6, y: 2 }, keywords: [...NURGLE], woundsCurrent: 4 },
    });
    // 攻击方有 1 normal（4 伤）与 1 crit（5 伤）；NURGLE 目标 4 血：
    // normal 可能被减到 3（不足以击倒），固定策略改选 critical。
    const result = resolveFight(
      state,
      "a1",
      "b1",
      MELEE_2,
      WEAK_BLADE,
      PARAMS,
      scripted([6, 3], [1]),
    );
    const first = result.log.find((entry) => entry.action === "strike");
    expect(first).toMatchObject({ actor: "attacker", die: "critical", damage: 5 });
    expect(result.incapacitated.map((o) => o.id)).toEqual(["b1"]);

    const plain = withOps(base, {
      a1: { position: { x: 4, y: 2 }, keywords: [...MARKS.alpha] },
      b1: { position: { x: 6, y: 2 }, keywords: [...MARKS.beta], woundsCurrent: 4 },
    });
    const plainResult = resolveFight(
      plain,
      "a1",
      "b1",
      MELEE_2,
      WEAK_BLADE,
      PARAMS,
      scripted([6, 3], [1]),
    );
    const plainFirst = plainResult.log.find((entry) => entry.action === "strike");
    expect(plainFirst).toMatchObject({ actor: "attacker", die: "normal", damage: 4 });
  });

  it("Fight 固定策略：NURGLE 防守方不把可能被 −1 的敌方 normal 骰当作必须格挡的致命骰", () => {
    const base = makeDeployedState();
    // b1 攻击方武器 MELEE_2（2 骰，normal 4）；a1 防守方 NURGLE 7 血、武器 WEAK_2（1 骰，normal 2）。
    // b1 先手：normal 4 可能减为 3 → 不直接击倒，先 strike 一次；a1 剩 4 血。
    // a1 回合：b1 仍有 normal 4，但减伤下限 3 < 4 → 不视为致命骰，不 Block，改为 strike。
    const state = withOps(base, {
      a1: { position: { x: 4, y: 2 }, keywords: [...NURGLE], woundsCurrent: 7, weapons: [WEAK_2] },
      b1: { position: { x: 6, y: 2 }, keywords: [...MARKS.beta] },
    });
    const result = resolveFight(
      state,
      "b1",
      "a1",
      MELEE_2,
      WEAK_2,
      PARAMS,
      scripted([3, 3], [3], [5], [4]),
    );
    expect(result.log.some((entry) => entry.action === "block")).toBe(false);
    const strikes = result.log.filter((entry) => entry.action === "strike");
    expect(strikes.map((entry) => (entry.action === "strike" ? entry.damage : 0))).toEqual([3, 2, 4]);
    expect(result.damageToDefender).toBe(7);
    expect(result.damageToAttacker).toBe(2);
    expect(result.incapacitated.map((o) => o.id)).toEqual(["a1"]);

    // 无 NURGLE：b1 首次 4 伤后 a1 剩 3；a1 回合必须用 normal 挡掉 b1 第二枚致命 normal。
    const plain = withOps(base, {
      a1: { position: { x: 4, y: 2 }, keywords: [...MARKS.alpha], woundsCurrent: 7, weapons: [WEAK_2] },
      b1: { position: { x: 6, y: 2 }, keywords: [...MARKS.beta] },
    });
    const plainResult = resolveFight(
      plain,
      "b1",
      "a1",
      MELEE_2,
      WEAK_2,
      PARAMS,
      scripted([3, 3], [3]),
    );
    expect(plainResult.log.some((entry) => entry.action === "block")).toBe(true);
  });

  it("同种子可复现：Disgusting Vigour 掷骰由 state.rng 确定性推进", () => {
    const run = () => {
      const state: GameState = {
        ...nurgleState(),
        rng: { seed: "nurgle-repro-23", drawn: 0 },
      };
      const result = resolveShootSequence(
        state,
        "a1",
        "b1",
        RANGED_2,
        PARAMS,
        stateDiceRoller(state),
      );
      return {
        rng: state.rng,
        wounds: state.operatives.find((o) => o.id === "b1")!.woundsCurrent,
        vigour: result.disgustingVigour,
        damage: result.damageFromAttackDice,
      };
    };
    const one = run();
    const two = run();
    expect(one).toEqual(two);
    expect(one.rng.drawn).toBeGreaterThan(5); // 2 攻击骰 + 3 防御骰 + normal 命中掷骰
    expect(one.vigour?.rolls.length).toBeGreaterThan(0);
  });
});
