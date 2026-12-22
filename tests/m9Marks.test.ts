import { describe, expect, it } from "vitest";
import { effectiveMoveIn, reposition } from "../src/engine/actions";
import { resolveFight, resolveShoot, resolveShootSequence } from "../src/engine/combat";
import { legalActions } from "../src/engine/engine";
import { markAttackWeapon, markMoveBonusIn, markOfChaos } from "../src/engine/marks";
import type { GameState, Operative, Weapon } from "../src/engine/types";
import { buildActionBar } from "../src/ui/viewModel";
import { PARAMS, TEST_CHAINSWORD, ctx, makeDeployedState } from "./fixtures";

/**
 * Stage 55（§60）：Marks of Chaos 静态被动
 * - KHORNE Wrathful Onslaught（[LG] p.4）：近战武器 Severe
 * - TZEENTCH Empyreal Guidance（[LG] p.5）：远程武器 Severe
 * - NURGLE Disgusting Vigour：Stage 56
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
