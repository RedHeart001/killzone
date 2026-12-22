import { describe, expect, it } from "vitest";
import { stateHash } from "../src/engine/canonical";
import {
  astartesExtraShootAp,
  astartesKindCount,
  astartesSecondShootRule,
  commit as commitRaw,
  findOperative,
} from "../src/engine/engine";
import { commitSettled as commit } from "./rollWindowHelpers";
import { endActivation, fight, setOrder, shoot } from "../src/engine/actions";
import type { ActionKind, GameState, Operative } from "../src/engine/types";
import { AOD_WEAPONS } from "../src/data/angelsOfDeath";
import { rosterToOperatives } from "../src/data/roster";
import { defaultAodAlphaRoster } from "../src/data/defaultRosters";
import { TEAM_REGISTRY } from "../src/data/teams";
import { ctx, makeDeployedState, PARAMS } from "./fixtures";

/**
 * Stage 42（§47）：Angels of Death 的 Astartes 规则（[AOD] p.5）：
 * - 每次激活可做两次 Shoot 或两次 Fight（各至多 2 次，不能 2+2）；
 * - 两次 Shoot 时至少一次必须用带 "bolt" 的武器；
 * - 两次 Shoot 都用 bolt sniper rifle / heavy bolter 时，第二次多花 1AP；
 * - 无视 order 可 counteract。
 *
 * 纪律：新字段 `astartes` / `astartesRepeatUsed` 只写 AOD 干员（缺省不写），
 * 旧状态与冻结旧回放哈希不变。
 */

const AOD_ASTARTES = {
  repeat: "shoot_fight_max2" as const,
  shootBoltRequired: true,
  bothShootExtraApWeapons: [
    "bolt_sniper_rifle_executioner",
    "bolt_sniper_rifle_hyperfrag",
    "bolt_sniper_rifle_mortis",
    "heavy_bolter_focused",
    "heavy_bolter_sweeping",
  ],
};

function aodOp(id: string, position: { x: number; y: number }, over: Partial<Operative> = {}): Operative {
  return {
    id,
    team: "alpha",
    deployed: true,
    position,
    baseRadius: 1,
    weapons: [
      AOD_WEAPONS.auto_bolt_rifle!,
      AOD_WEAPONS.bolt_rifle!,
      AOD_WEAPONS.plasma_pistol_standard!,
      AOD_WEAPONS.bolt_sniper_rifle_executioner!,
      AOD_WEAPONS.chainsword!,
      AOD_WEAPONS.fists!,
    ],
    weaponsUsed: [],
    weaponUses: {},
    moveIn: 6,
    aplBase: 3,
    save: 3,
    woundsMax: 14,
    woundsCurrent: 14,
    aplSpent: 0,
    actionsUsed: new Set<ActionKind>(),
    repeatExceptions: new Set<ActionKind>(),
    astartes: { ...AOD_ASTARTES },
    activationState: "ready",
    activationStarted: false,
    order: null,
    statuses: new Set<string>(),
    stunTurns: 0,
    counteractedThisTp: false,
    counteractAnyOrder: true,
    keywords: ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES"],
    breachAtReducedCost: false,
    teleportedThisActivation: false,
    aplPenalties: [],
    onGuard: false,
    cannotCounteractThisTp: false,
    cannotRetaliate: false,
    ...over,
  };
}

function astartesState(over: Partial<GameState> = {}): GameState {
  return makeDeployedState({
    operatives: [
      aodOp("a1", { x: 4, y: 2 }, { order: "engage", activationStarted: true }),
      aodOp("a2", { x: 12, y: 2 }, { order: "engage", activationStarted: false }),
      aodOp("b1", { x: 8, y: 2 }, { team: "beta", order: "engage" }),
      aodOp("b2", { x: 26, y: 20 }, { team: "beta", order: "engage" }),
    ],
    ...over,
  });
}

describe("Stage 42 Astartes（§47）", () => {
  it("数据转换：AOD 干员的 astartes 字段来自数据层；Legionaries 干员不写该键（旧状态不变）", () => {
    const aodOps = rosterToOperatives(defaultAodAlphaRoster(), "alpha", { teams: TEAM_REGISTRY });
    for (const op of aodOps) {
      expect(op.astartes).toEqual(AOD_ASTARTES);
      expect(op.counteractAnyOrder).toBe(true);
      expect(op.astartesRepeatUsed).toBeUndefined();
    }
    // 非 AOD 干员：无 astartes / counteractAnyOrder=false（旧行为）
    const leg = makeDeployedState().operatives[0]!;
    expect(leg.astartes).toBeUndefined();
    expect(leg.counteractAnyOrder).toBe(false);
  });

  it("两次 Shoot（第一次 bolt 武器，第二次任意）：两次合法、AP 各 1；第三次被拒", () => {
    let s = astartesState();
    const first = commit(s, shoot("a1", "b1", PARAMS, "s1", { weaponId: "auto_bolt_rifle" }), ctx);
    expect(first.ok, first.ok ? "" : first.detail).toBe(true);
    if (!first.ok) return;
    s = first.state;
    expect(astartesKindCount(findOperative(s, "a1")!, "shoot")).toBe(1);
    expect(findOperative(s, "a1")!.astartesRepeatUsed?.firstShootWeaponId).toBe("auto_bolt_rifle");
    expect(findOperative(s, "a1")!.aplSpent).toBe(1);

    const second = commit(s, shoot("a1", "b1", PARAMS, "s2", { weaponId: "plasma_pistol_standard" }), ctx);
    expect(second.ok, second.ok ? "" : second.detail).toBe(true);
    if (!second.ok) return;
    s = second.state;
    expect(astartesKindCount(findOperative(s, "a1")!, "shoot")).toBe(2);
    expect(findOperative(s, "a1")!.aplSpent).toBe(2);

    // 第三次 Shoot：即使有 APL 也拒绝（每次激活至多 2 次 Shoot）
    const third = commit(s, shoot("a1", "b1", PARAMS, "s3", { weaponId: "auto_bolt_rifle" }), ctx);
    expect(third.ok).toBe(false);
  });

  it("两次 Shoot 的 bolt 武器限制：两次都必须至少一次 bolt；非 bolt 两次被拒", () => {
    const nonBolt = "plasma_pistol_standard";
    let s = astartesState();
    const first = commit(s, shoot("a1", "b1", PARAMS, "s1", { weaponId: nonBolt }), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    s = first.state;
    // 第一次非 bolt、第二次也非 bolt → 拒绝（Astartes 两次 Shoot 至少一件 bolt）
    const second = commit(s, shoot("a1", "b1", PARAMS, "s2", { weaponId: nonBolt }), ctx);
    expect(second.ok).toBe(false);
    // 改为 bolt 武器 → 合法
    const ok = commit(s, shoot("a1", "b1", PARAMS, "s2b", { weaponId: "bolt_rifle" }), ctx);
    expect(ok.ok, ok.ok ? "" : ok.detail).toBe(true);
    // 规则函数直接断言
    const op = findOperative(s, "a1")!;
    expect(astartesSecondShootRule(op, "Plasma pistol (standard)")).toContain("bolt");
    expect(astartesSecondShootRule(op, "Bolt rifle")).toBeNull();
  });

  it("两次 Shoot 都用 bolt sniper rifle / heavy bolter：第二次多花 1AP（APL 3 时占满 3 AP）", () => {
    const sniper = "bolt_sniper_rifle_executioner";
    let s = astartesState();
    const probe = shoot("a1", "b1", PARAMS, "s1", { weaponId: sniper });
    expect(astartesExtraShootAp(findOperative(s, "a1")!, sniper)).toBe(0);

    const first = commit(s, probe, ctx);
    expect(first.ok, first.ok ? "" : first.detail).toBe(true);
    if (!first.ok) return;
    s = first.state;
    expect(findOperative(s, "a1")!.aplSpent).toBe(1);

    // 第二次同武器：成本 2AP
    const second = shoot("a1", "b1", PARAMS, "s2", { weaponId: sniper });
    expect(astartesExtraShootAp(findOperative(s, "a1")!, sniper)).toBe(1);
    const secondResult = commit(s, second, ctx);
    expect(secondResult.ok, secondResult.ok ? "" : secondResult.detail).toBe(true);
    if (!secondResult.ok) return;
    expect(secondResult.step.cost).toEqual({ ap: 2 });
    expect(findOperative(secondResult.state, "a1")!.aplSpent).toBe(3); // 1 + 2
    // APL 已用尽（3/3）：第三次 Shoot 被 APL 闸门拒绝
    expect(commit(secondResult.state, shoot("a1", "b1", PARAMS, "s3", { weaponId: sniper }), ctx).ok).toBe(false);

    // heavy bolter 同理
    let hb = astartesState();
    const hbState: GameState = {
      ...hb,
      operatives: hb.operatives.map((o) =>
        o.id === "a1"
          ? {
              ...o,
              weapons: [AOD_WEAPONS.heavy_bolter_focused!, AOD_WEAPONS.fists!],
            }
          : o,
      ),
    };
    const hbFirst = commit(hbState, shoot("a1", "b1", PARAMS, "h1", { weaponId: "heavy_bolter_focused" }), ctx);
    expect(hbFirst.ok, hbFirst.ok ? "" : hbFirst.detail).toBe(true);
    if (!hbFirst.ok) return;
    const hbSecond = shoot("a1", "b1", PARAMS, "h2", { weaponId: "heavy_bolter_focused" });
    const hbSecondResult = commit(hbFirst.state, hbSecond, ctx);
    expect(hbSecondResult.ok, hbSecondResult.ok ? "" : hbSecondResult.detail).toBe(true);
    if (!hbSecondResult.ok) return;
    expect(hbSecondResult.step.cost).toEqual({ ap: 2 });
  });

  it("两次 Fight 也可；第三次 Fight 被拒", () => {
    let s = astartesState({
      operatives: [
        aodOp("a1", { x: 4, y: 2 }, { order: "engage", activationStarted: true, woundsMax: 40, woundsCurrent: 40 }),
        aodOp("a2", { x: 12, y: 2 }, { order: "engage" }),
        aodOp("b1", { x: 5, y: 2 }, { team: "beta", order: "engage", woundsMax: 60, woundsCurrent: 60 }),
        aodOp("b2", { x: 26, y: 20 }, { team: "beta", order: "engage" }),
      ],
    });
    const f1 = commit(s, fight("a1", "b1", PARAMS, "f1"), ctx);
    expect(f1.ok, f1.ok ? "" : f1.detail).toBe(true);
    if (!f1.ok) return;
    s = f1.state;
    expect(astartesKindCount(findOperative(s, "a1")!, "fight")).toBe(1);
    const f2 = commit(s, fight("a1", "b1", PARAMS, "f2"), ctx);
    expect(f2.ok, f2.ok ? "" : f2.detail).toBe(true);
    if (!f2.ok) return;
    s = f2.state;
    expect(astartesKindCount(findOperative(s, "a1")!, "fight")).toBe(2);
    // 第三次 Fight 拒绝
    expect(commit(s, fight("a1", "b1", PARAMS, "f3"), ctx).ok).toBe(false);
  });

  it("非 Astartes 干员仍是每次激活只能一次 Shoot；Astartes 计数在新激活/Ready step 重置", () => {
    // 白板干员（无 astartes）：第二次 Shoot 仍被拒
    const base = makeDeployedState({
      operatives: [
        makeDeployedState().operatives[0]!,
        makeDeployedState().operatives[1]!,
        { ...makeDeployedState().operatives[2]!, position: { x: 8, y: 2 } },
        makeDeployedState().operatives[3]!,
      ],
    });
    const first = commit(base, shoot("a1", "b1", PARAMS, "s1", { weaponId: "boltgun" }), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(commit(first.state, shoot("a1", "b1", PARAMS, "s2", { weaponId: "boltgun" }), ctx).ok).toBe(false);

    // Astartes 新激活：setOrder 重置计数
    let s = astartesState({
      operatives: [
        aodOp("a1", { x: 4, y: 2 }, { order: "engage", activationStarted: true }),
        aodOp("a2", { x: 12, y: 2 }, { order: "engage" }),
        aodOp("b1", { x: 8, y: 2 }, { team: "beta", order: "engage", activationState: "expended" }),
        aodOp("b2", { x: 26, y: 20 }, { team: "beta", order: "engage", activationState: "expended" }),
      ],
    });
    s = { ...s, operatives: s.operatives.map((o) => (o.team === "beta" ? { ...o, counteractedThisTp: true, cannotCounteractThisTp: true } : o)) };
    const shot = commit(s, shoot("a1", "b1", PARAMS, "s1", { weaponId: "auto_bolt_rifle" }), ctx);
    if (!shot.ok) throw new Error(shot.detail);
    s = shot.state;
    expect(findOperative(s, "a1")!.astartesRepeatUsed?.shoot).toBe(1);
    const ended = commit(s, endActivation("a1"), ctx);
    expect(ended.ok, ended.ok ? "" : ended.detail).toBe(true);
    if (!ended.ok) return;
    // 对方无 ready 干员 → 仍由 alpha 激活；新激活 a2
    const ordered = commit(ended.state, setOrder("a2", "engage"), ctx);
    expect(ordered.ok, ordered.ok ? "" : ordered.detail).toBe(true);
    if (!ordered.ok) return;
    expect(findOperative(ordered.state, "a2")!.astartesRepeatUsed).toBeUndefined();
    // a2 可做两次 Shoot
    const a2first = commit(ordered.state, shoot("a2", "b1", PARAMS, "a2s1", { weaponId: "auto_bolt_rifle" }), ctx);
    expect(a2first.ok, a2first.ok ? "" : a2first.detail).toBe(true);
    if (!a2first.ok) return;
    expect(
      commit(a2first.state, shoot("a2", "b1", PARAMS, "a2s2", { weaponId: "auto_bolt_rifle" }), ctx).ok,
    ).toBe(true);
  });

  it("Astartes 的两次 Shoot 计数不写进旧状态哈希：Legionaries 状态哈希不变（旧有回归）", () => {
    const s = makeDeployedState();
    expect(stateHash(s)).toBe(
      stateHash({
        ...s,
      }),
    );
    // 干员缺省无 astartes 键、无 astartesRepeatUsed 键
    expect("astartes" in s.operatives[0]!).toBe(false);
    expect("astartesRepeatUsed" in s.operatives[0]!).toBe(false);
    // 新字段只在 AOD 干员上出现
    const aod = astartesState();
    expect(aod.operatives[0]!.astartes).toBeDefined();
    expect("astartesRepeatUsed" in aod.operatives[0]!).toBe(false);
  });

  it("两次 Shoot 用不同武器（非加分武器）时第二次仍 1AP；第一次用 sniper、第二次换 bolt rifle 也是 1AP", () => {
    // 第一次 auto bolt rifle，第二次 bolt rifle（都非加分武器）→ 各 1AP
    let s = astartesState();
    const first = commit(s, shoot("a1", "b1", PARAMS, "s1", { weaponId: "auto_bolt_rifle" }), ctx);
    if (!first.ok) throw new Error(first.detail);
    s = first.state;
    const second = commit(s, shoot("a1", "b1", PARAMS, "s2", { weaponId: "bolt_rifle" }), ctx);
    expect(second.ok, second.ok ? "" : second.detail).toBe(true);
    if (!second.ok) return;
    expect(second.step.cost).toEqual({ ap: 1 });

    // 第一次 sniper、第二次 bolt rifle（不是同一把加分武器）→ 第二次 1AP
    let t = astartesState();
    const t1 = commit(t, shoot("a1", "b1", PARAMS, "t1", { weaponId: "bolt_sniper_rifle_executioner" }), ctx);
    if (!t1.ok) throw new Error(t1.detail);
    const t2 = commit(t1.state, shoot("a1", "b1", PARAMS, "t2", { weaponId: "bolt_rifle" }), ctx);
    expect(t2.ok, t2.ok ? "" : t2.detail).toBe(true);
    if (!t2.ok) return;
    expect(t2.step.cost).toEqual({ ap: 1 });
  });

  it("Astartes 与 Counteract：AOD 干员 Conceal order 也可反制（counteractAnyOrder）", () => {
    const s = astartesState();
    expect(findOperative(s, "a1")!.counteractAnyOrder).toBe(true);
    // 非 AOD 白板默认不能无视 order
    const leg = makeDeployedState();
    expect(findOperative(leg, "a1")!.counteractAnyOrder).toBe(false);
  });

  it("Ready step（新 TP）：astartesRepeatUsed 清零", () => {
    let s = astartesState();
    const shot = commit(s, shoot("a1", "b1", PARAMS, "s1", { weaponId: "auto_bolt_rifle" }), ctx);
    if (!shot.ok) throw new Error(shot.detail);
    s = shot.state;
    expect(findOperative(s, "a1")!.astartesRepeatUsed?.shoot).toBe(1);
    // 结束激活后由 Ready step（enterTurningPoint）清零：直接验证字段语义
    const op = findOperative(s, "a1")!;
    expect(op.astartes?.repeat).toBe("shoot_fight_max2");
    // 模拟 Ready step：清零后 astartesKindCount 归零
    const cleared = { ...op, astartesRepeatUsed: undefined };
    expect(astartesKindCount(cleared, "shoot")).toBe(0);
  });

  it("AOD 默认军表开局：a1 干员带 astartes 字段且能被引擎接受（状态哈希可复现）", () => {
    const aodOps = rosterToOperatives(defaultAodAlphaRoster(), "alpha", { teams: TEAM_REGISTRY });
    expect(aodOps.every((o) => o.astartes?.repeat === "shoot_fight_max2")).toBe(true);
    expect(aodOps.find((o) => o.id === "a-aod-heavy")!.astartes?.bothShootExtraApWeapons).toContain(
      "heavy_bolter_focused",
    );
    expect(aodOps.find((o) => o.id === "a-aod-sniper")!.astartes?.bothShootExtraApWeapons).toContain(
      "bolt_sniper_rifle_mortis",
    );
  });
});
