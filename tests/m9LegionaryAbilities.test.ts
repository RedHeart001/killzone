import { describe, expect, it } from "vitest";
import {
  aplRemaining,
  commit,
  effectiveApl,
  enterTurningPoint,
  findOperative,
} from "../src/engine/engine";
import { stateHash } from "../src/engine/canonical";
import { resolveFight, resolveShootSequence } from "../src/engine/combat";
import { fallBack, shoot, unleashDaemon } from "../src/engine/actions";
import { hasLegionaryAbility } from "../src/engine/abilities";
import {
  LEGIONARY_ABILITY_RULES,
  LEGIONARY_IMPLEMENTED_ABILITY_IDS,
} from "../src/data/legionaries";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import { actionFromSpec, checkActionSpec } from "../src/engine/actionSpec";
import { d6At } from "../src/engine/rng";
import type { GameState, Operative, Weapon } from "../src/engine/types";

type Roller = (count: number) => number[];
import { PARAMS, ctx, makeDeployedState } from "./fixtures";

/**
 * Stage 68（rules-notes §75）：LEGIONARIES 数据卡专属能力。
 *
 * 能力归属按数据卡印刷关键词推导（`hasLegionaryAbility`，不新增 Operative.abilities 状态键）；
 * 全部被动能力以可选键 `GameState.legionaryAbilities` 为启用门——新对局（openPlay 缺省启用）
 * 写入，冻结旧回放/旧快照不含该键 ⇒ 不触发、哈希不变。
 */

const LEG = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"];

function patchOps(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
}

/** Stage 68 门控开启（openPlay 新对局缺省写入；手工夹具需显式带上）。 */
function flagged(state: GameState): GameState {
  return { ...state, legionaryAbilities: true };
}

function scripted(...batches: number[][]): Roller {
  let call = 0;
  return (count: number): number[] => {
    const batch = batches[call++] ?? [];
    const out: number[] = [];
    for (let i = 0; i < count; i++) out.push(batch[i % Math.max(1, batch.length)] ?? 1);
    return out;
  };
}

function findSeed(predicate: (seed: string) => boolean, prefix = "stage68-seed"): string {
  for (let i = 0; i < 20000; i++) {
    const seed = `${prefix}-${i}`;
    if (predicate(seed)) return seed;
  }
  throw new Error("找不到满足条件的种子");
}

/** 一击必杀武器（伤害 99），消除防御骰影响：任何一次未挡住命中都直接失能。 */
const KILLER_GUN: Weapon = {
  id: "killer_gun",
  name: "Killer gun",
  kind: "ranged",
  atk: 1,
  hit: 3,
  dmgNormal: 99,
  dmgCrit: 99,
  rangeIn: null,
  rules: [],
};
const KILLER_BLADE: Weapon = {
  ...KILLER_GUN,
  id: "killer_blade",
  name: "Killer blade",
  kind: "melee",
};
/** 伤害可调的近战武器（Strike/Block 固定策略便于构造）。 */
function blade(id: string, dmgNormal: number, dmgCrit = dmgNormal + 1): Weapon {
  return {
    id,
    name: id,
    kind: "melee",
    atk: 1,
    hit: 3,
    dmgNormal,
    dmgCrit,
    rangeIn: null,
    rules: [],
  };
}

function fightScene(over: Partial<GameState> = {}, patches: Record<string, Partial<Operative>> = {}) {
  // 缺省带 Stage 68 门控；over 显式传 legionaryAbilities: undefined 可关闭（历史口径）。
  return patchOps(makeDeployedState({ legionaryAbilities: true, cp: { alpha: 0, beta: 0 }, ...over }), patches);
}

describe("Stage 68：LEGIONARIES 数据卡专属能力（§75）", () => {
  it("数据登记：12 项能力（11 项已接入、1 项显式标注未接入原因）", () => {
    expect(LEGIONARY_ABILITY_RULES).toHaveLength(12);
    expect(LEGIONARY_IMPLEMENTED_ABILITY_IDS).toEqual([
      "in_the_eyes_of_the_gods",
      "daemonic_aura",
      "soul_gorge",
      "unleash_daemon",
      "siphon_life",
      "devastating_onslaught",
      "icon_bearer",
      "favoured_of_the_dark_gods",
      "vicious_reflexes",
      "horrifying_dismemberment",
      "infernal_pact",
    ]);
    for (const rule of LEGIONARY_ABILITY_RULES) {
      expect(rule.text.length).toBeGreaterThan(20);
      expect(rule.source.length).toBeGreaterThan(3);
      if (!rule.implemented) {
        expect(rule.unimplementedReason && rule.unimplementedReason.length > 10).toBe(true);
      }
    }
  });

  it("hasLegionaryAbility：按数据卡关键词推导能力归属", () => {
    const kw = (k: string[]): { keywords: string[] } => ({ keywords: [...LEG, ...k] });
    expect(hasLegionaryAbility(kw(["ASPIRING CHAMPION"]), "in_the_eyes_of_the_gods")).toBe(true);
    expect(hasLegionaryAbility(kw(["CHOSEN"]), "daemonic_aura")).toBe(true);
    expect(hasLegionaryAbility(kw(["CHOSEN"]), "soul_gorge")).toBe(true);
    expect(hasLegionaryAbility(kw(["ANOINTED"]), "unleash_daemon")).toBe(true);
    expect(hasLegionaryAbility(kw(["BALEFIRE ACOLYTE"]), "siphon_life")).toBe(true);
    expect(hasLegionaryAbility(kw(["BUTCHER"]), "devastating_onslaught")).toBe(true);
    expect(hasLegionaryAbility(kw(["ICON BEARER"]), "favoured_of_the_dark_gods")).toBe(true);
    expect(hasLegionaryAbility(kw(["SHRIVETALON"]), "vicious_reflexes")).toBe(true);
    expect(hasLegionaryAbility(kw(["SHRIVETALON"]), "horrifying_dismemberment")).toBe(true);
    expect(hasLegionaryAbility(kw(["SHRIVETALON"]), "grisly_mark")).toBe(true);
    expect(hasLegionaryAbility(kw(["WARRIOR"]), "infernal_pact")).toBe(true);
    // 关键词不匹配不归属
    expect(hasLegionaryAbility(kw(["WARRIOR"]), "soul_gorge")).toBe(false);
    expect(hasLegionaryAbility({ keywords: [] }, "unleash_daemon")).toBe(false);
  });

  it("IN THE EYES OF THE GODS：Champion 射击失能敌方后 +1 APL（每 TP 一次，TP 结束清除）", () => {
    const seed = findSeed((s) => d6At(s, 0) >= 3 && d6At(s, 1) < 3 && d6At(s, 2) < 3 && d6At(s, 3) < 3);
    const base = flagged(
      makeDeployedState({ cp: { alpha: 0, beta: 0 }, rng: { seed, drawn: 0 } }),
    );
    const state = patchOps(base, {
      a1: {
        keywords: [...LEG, "ASPIRING CHAMPION"],
        // 测试需要同激活两次 Shoot（Astartes 口径），且武器名含 bolt 以豁免 bolt 限制。
        astartes: { repeat: "shoot_fight_max2", shootBoltRequired: false, bothShootExtraApWeapons: [] },
        weapons: [{ ...KILLER_GUN, name: "Killer boltgun" }],
      },
      b1: { woundsCurrent: 3, woundsMax: 3 },
      b2: { woundsCurrent: 3, woundsMax: 3 },
    });
    const aplBase = effectiveApl(findOperative(state, "a1")!);
    const first = commit(state, shoot("a1", "b1", PARAMS, "stage68:eyes-1", { weaponId: "killer_gun" }), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const champ = findOperative(first.state, "a1")!;
    expect(first.state.eyesOfTheGodsUsed).toEqual({ alpha: true });
    expect(champ.aplBonusThisTp).toBe(1);
    expect(effectiveApl(champ)).toBe(aplBase + 1);
    expect(aplRemaining(champ)).toBe(
      Math.max(0, aplBase + 1 - champ.aplSpent),
    );
    // 每 TP 一次：再失能 b2 不叠加
    const second = commit(
      first.state,
      shoot("a1", "b2", PARAMS, "stage68:eyes-2", { weaponId: "killer_gun" }),
      ctx,
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(findOperative(second.state, "a1")!.aplBonusThisTp).toBe(1);
    // 新 TP 清除（bonus 与使用记录都不再存在）
    const nextTp = structuredClone(second.state);
    enterTurningPoint(nextTp, 2);
    expect(nextTp.eyesOfTheGodsUsed).toBeUndefined();
    expect(findOperative(nextTp, "a1")!.aplBonusThisTp).toBeUndefined();
  });

  it("IN THE EYES OF THE GODS：门控关闭（冻结回放口径）不触发；非 Champion 不触发", () => {
    const seed = findSeed((s) => d6At(s, 0) >= 3 && d6At(s, 1) < 3 && d6At(s, 2) < 3 && d6At(s, 3) < 3);
    const base = makeDeployedState({ cp: { alpha: 0, beta: 0 }, rng: { seed, drawn: 0 } });
    const state = patchOps(base, {
      a1: { keywords: [...LEG, "ASPIRING CHAMPION"], weapons: [KILLER_GUN] },
      b1: { woundsCurrent: 3, woundsMax: 3 },
    });
    const off = commit(state, shoot("a1", "b1", PARAMS, "stage68:eyes-off", { weaponId: "killer_gun" }), ctx);
    expect(off.ok).toBe(true);
    if (!off.ok) return;
    expect(off.state.eyesOfTheGodsUsed).toBeUndefined();
    expect(findOperative(off.state, "a1")!.aplBonusThisTp).toBeUndefined();
    // 门控开启但击杀者非 Champion
    const on = commit(
      patchOps(flagged(state), { a1: { keywords: [...LEG], weapons: [KILLER_GUN] } }),
      shoot("a1", "b1", PARAMS, "stage68:eyes-nonchamp", { weaponId: "killer_gun" }),
      ctx,
    );
    expect(on.ok).toBe(true);
    if (!on.ok) return;
    expect(on.state.eyesOfTheGodsUsed).toBeUndefined();
  });

  it("HORRIFYING DISMEMBERMENT：Shrivetalon 近战失能敌方后，3″ 内可见的另一名敌方 APL −1；射击击杀不触发", () => {
    const seed = findSeed((s) => d6At(s, 0) >= 3 && d6At(s, 1) < 3);
    const scene = () =>
      fightScene({ rng: { seed, drawn: 0 } }, {
        a1: { keywords: [...LEG, "SHRIVETALON"], weapons: [KILLER_BLADE], position: { x: 4, y: 2 } },
        b1: { position: { x: 6, y: 2 }, woundsCurrent: 3, woundsMax: 3 },
        b2: { position: { x: 8, y: 2 } },
      });
    // 近战击杀：b2 距 Shrivetalon 基座间距 2″（≤3″）且可见 → APL −1
    const on = scene();
    const result = resolveFight(on, "a1", "b1", KILLER_BLADE, blade("b_blade", 3), PARAMS, scripted([3], [1]));
    expect(result.incapacitated.map((d) => d.id)).toEqual(["b1"]);
    expect(findOperative(on, "b2")!.aplPenalties).toHaveLength(1);
    expect(findOperative(on, "b2")!.aplPenalties[0]).toMatchObject({ amount: 1 });
    // 门控关闭：不触发
    const off = fightScene(
      { legionaryAbilities: undefined, rng: { seed, drawn: 0 } },
      {
        a1: { keywords: [...LEG, "SHRIVETALON"], weapons: [KILLER_BLADE], position: { x: 4, y: 2 } },
        b1: { position: { x: 6, y: 2 }, woundsCurrent: 3, woundsMax: 3 },
        b2: { position: { x: 8, y: 2 } },
      },
    );
    resolveFight(off, "a1", "b1", KILLER_BLADE, blade("b_blade", 3), PARAMS, scripted([3], [1]));
    expect(findOperative(off, "b2")!.aplPenalties).toHaveLength(0);
    // 射击击杀不触发（kind !== "fight"）
    const shootScene = fightScene(
      { rng: { seed, drawn: 0 } },
      {
        a1: { keywords: [...LEG, "SHRIVETALON"], weapons: [KILLER_GUN], position: { x: 4, y: 2 } },
        b1: { position: { x: 18, y: 14 }, woundsCurrent: 3, woundsMax: 3 },
        b2: { position: { x: 6, y: 2 } },
      },
    );
    const shootKiller = scripted([3, 1, 1, 1]);
    const shootResult = resolveShootSequence(shootScene, "a1", "b1", KILLER_GUN, PARAMS, shootKiller);
    expect(shootResult.incapacitated.map((d) => d.id)).toEqual(["b1"]);
    expect(findOperative(shootScene, "b2")!.aplPenalties).toHaveLength(0);
    // 无 3″ 内可见候选：不触发
    const lonely = fightScene(
      { rng: { seed, drawn: 0 } },
      {
        a1: { keywords: [...LEG, "SHRIVETALON"], weapons: [KILLER_BLADE], position: { x: 4, y: 2 } },
        b1: { position: { x: 6, y: 2 }, woundsCurrent: 3, woundsMax: 3 },
        b2: { position: { x: 26, y: 20 } },
      },
    );
    resolveFight(lonely, "a1", "b1", KILLER_BLADE, blade("b_blade", 3), PARAMS, scripted([3], [1]));
    expect(findOperative(lonely, "b2")!.aplPenalties).toHaveLength(0);
  });

  it("SOUL GORGE：Chosen 近战击杀（或造成 Critical Dmg）后回复至多 D3+1；无 crit 无击杀不回复", () => {
    // 击杀场景：d3 掷 6 → D3 = 3 → 回复 4（缺 4 回满）
    const state = fightScene({}, {
      a1: { keywords: [...LEG, "CHOSEN"], weapons: [KILLER_BLADE], woundsCurrent: 10, woundsMax: 14 },
      b1: { woundsCurrent: 3, woundsMax: 3 },
    });
    const result = resolveFight(state, "a1", "b1", KILLER_BLADE, blade("b_blade", 3), PARAMS, scripted([3], [1], [6]));
    expect(result.incapacitated.map((d) => d.id)).toEqual(["b1"]);
    // resolveFight 修改的是克隆前的 state（其内部直接改 state）——resolveFight 接收 state 并就地修改
    expect(findOperative(state, "a1")!.woundsCurrent).toBe(14);
    // 造 critical 伤害但未击杀：b1 伤口 6、dmgCrit 4
    const critScene = fightScene({}, {
      a1: { keywords: [...LEG, "CHOSEN"], weapons: [blade("crit_blade", 2, 4)], woundsCurrent: 10, woundsMax: 14 },
      b1: { woundsCurrent: 6, woundsMax: 6 },
    });
    resolveFight(critScene, "a1", "b1", blade("crit_blade", 2, 4), blade("b_blade", 3), PARAMS, scripted([6], [1], [4]));
    // D3 = ceil(4/2) = 2 → 回复 3；但 chosen 是攻击方 Strike critical 先手，b1 可能 Block/死亡——
    // 使用 dmgCrit 4 < 6 不致死：chosen 造成 Critical Dmg → 回复 min(4, D3+1)=3
    expect(findOperative(critScene, "a1")!.woundsCurrent).toBe(13);
    // 无 crit 无击杀：dmgNormal 2 vs 伤口 6 → 不击杀、无 critical → 不回复
    const plainScene = fightScene({}, {
      a1: { keywords: [...LEG, "CHOSEN"], weapons: [blade("plain_blade", 2)], woundsCurrent: 10, woundsMax: 14 },
      b1: { woundsCurrent: 6, woundsMax: 6 },
    });
    resolveFight(plainScene, "a1", "b1", blade("plain_blade", 2), blade("b_blade", 3), PARAMS, scripted([3], [1]));
    expect(findOperative(plainScene, "a1")!.woundsCurrent).toBe(10);
  });

  it("VICIOUS REFLEXES：Shrivetalon 反击时由防守方先结算第一枚攻击骰", () => {
    const state = fightScene({}, {
      a1: { weapons: [blade("atk_blade", 3)] },
      b1: { keywords: [...LEG, "SHRIVETALON"], weapons: [blade("def_blade", 3)] },
    });
    const result = resolveFight(state, "a1", "b1", blade("atk_blade", 3), blade("def_blade", 3), PARAMS, scripted([3], [3]));
    expect(result.log[0]?.actor).toBe("defender");
    // 非 Shrivetalon 反击：仍攻击方先
    const plain = fightScene({}, {
      a1: { weapons: [blade("atk_blade", 3)] },
      b1: { keywords: [...LEG], weapons: [blade("def_blade", 3)] },
    });
    const plainResult = resolveFight(plain, "a1", "b1", blade("atk_blade", 3), blade("def_blade", 3), PARAMS, scripted([3], [3]));
    expect(plainResult.log[0]?.actor).toBe("attacker");
    // 门控关闭：恢复攻击方先
    const off = fightScene({ legionaryAbilities: undefined }, {
      a1: { weapons: [blade("atk_blade", 3)] },
      b1: { keywords: [...LEG, "SHRIVETALON"], weapons: [blade("def_blade", 3)] },
    });
    const offResult = resolveFight(off, "a1", "b1", blade("atk_blade", 3), blade("def_blade", 3), PARAMS, scripted([3], [3]));
    expect(offResult.log[0]?.actor).toBe("attacker");
  });

  it("DAEMONIC AURA：Fall Back 者在 Chosen control range 内时 D6 3+ 取消动作（AP 不消耗）；掷点不足则照常执行", () => {
    // Chosen b1 位于 a1 旁（基座间距 1″ = control range 内）
    const base = fightScene({}, {
      a1: { position: { x: 4, y: 2 }, weapons: [blade("atk_blade", 3)] },
      b1: { keywords: [...LEG, "CHOSEN"], position: { x: 7, y: 2 } },
    });
    const blockedSeed = findSeed((s) => d6At(s, 0) >= 3, "stage68-aura-block");
    const blockedInput = { ...base, rng: { seed: blockedSeed, drawn: 0 } };
    const blocked = commit(
      blockedInput,
      fallBack("a1", { x: 2, y: 2 }, PARAMS, "stage68:aura-block"),
      ctx,
    );
    expect(blocked.ok).toBe(false);
    if (blocked.ok) return;
    expect(blocked.reason).toBe("aborted");
    expect(blocked.detail).toContain("DAEMONIC AURA");
    // abort 回滚：哈希等于输入状态哈希，rng 未推进
    expect(blocked.hash).toBe(stateHash(blockedInput));
    expect(blockedInput.rng.drawn).toBe(0);
    // 掷点 1–2：动作照常执行
    const passSeed = findSeed((s) => d6At(s, 0) < 3, "stage68-aura-pass");
    const passed = commit(
      { ...base, rng: { seed: passSeed, drawn: 0 } },
      fallBack("a1", { x: 2, y: 2 }, PARAMS, "stage68:aura-pass"),
      ctx,
    );
    expect(passed.ok).toBe(true);
    if (!passed.ok) return;
    expect(findOperative(passed.state, "a1")!.position).toEqual({ x: 2, y: 2 });
    // 门控关闭：即使掷点 3+ 也照常执行
    const off = commit(
      { ...base, legionaryAbilities: undefined, rng: { seed: blockedSeed, drawn: 0 } },
      fallBack("a1", { x: 2, y: 2 }, PARAMS, "stage68:aura-off"),
      ctx,
    );
    expect(off.ok).toBe(true);
  });

  it("UNLEASH DAEMON：0AP 每场一次动作；Daemonic Claw 获得 Lethal 5+；受伤 Dmg ≥4 −1", () => {
    const state = fightScene({}, {
      a1: { keywords: [...LEG, "ANOINTED"], weapons: [{ ...blade("claw", 4, 7), id: "daemonic_claw", name: "Daemonic claw", atk: 5 }] },
      b1: { weapons: [blade("b_blade", 3)], woundsCurrent: 14, woundsMax: 14 },
    });
    const before = findOperative(state, "a1")!;
    const action = unleashDaemon("a1", "stage68:daemon");
    expect(action.cost).toEqual({ ap: 0 });
    expect(action.canExecute(state, ctx)).toBe(true);
    const used = commit(state, action, ctx);
    expect(used.ok).toBe(true);
    if (!used.ok) return;
    expect(used.state.unleashDaemonUsed).toEqual({ a1: true });
    expect(used.state.unleashDaemonActive).toEqual({ a1: true });
    expect(findOperative(used.state, "a1")!.aplSpent).toBe(before.aplSpent);
    // 每场一次
    const again = commit(used.state, unleashDaemon("a1", "stage68:daemon-2"), ctx);
    expect(again.ok).toBe(false);
    // Lethal 5+：掷 5 在 hit 3+ 下成为 critical（未启用时 5 只是 normal）
    const daemonFight = resolveFight(
      used.state,
      "a1",
      "b1",
      findOperative(used.state, "a1")!.weapons[0]!,
      blade("b_blade", 3),
      PARAMS,
      scripted([5], [1]),
    );
    expect(daemonFight.attackerAttack.criticals).toBeGreaterThanOrEqual(1);
    const plainFight = resolveFight(
      fightScene({}, {
        a1: { keywords: [...LEG, "ANOINTED"], weapons: [{ ...blade("claw", 4, 7), id: "daemonic_claw", name: "Daemonic claw", atk: 5 }] },
        b1: { weapons: [blade("b_blade", 3)], woundsCurrent: 14, woundsMax: 14 },
      }),
      "a1",
      "b1",
      { ...blade("claw", 4, 7), id: "daemonic_claw", name: "Daemonic claw", atk: 5 },
      blade("b_blade", 3),
      PARAMS,
      scripted([5], [1]),
    );
    expect(plainFight.attackerAttack.criticals).toBe(0);
    // 受伤 Dmg ≥4 −1：b1 攻击已释放恶魔的 a1（dmg 4）→ 实际 3（独立场景，避免前一场击杀干扰）
    const hurt = resolveFight(
      fightScene({ unleashDaemonActive: { a1: true } }, {
        a1: { keywords: [...LEG, "ANOINTED"], woundsCurrent: 14, woundsMax: 14, weapons: [blade("a_blade", 3)] },
        b1: { weapons: [blade("b_blade4", 4)], woundsCurrent: 14, woundsMax: 14 },
      }),
      "b1",
      "a1",
      blade("b_blade4", 4),
      blade("a_blade", 3),
      PARAMS,
      scripted([3], [1]),
    );
    expect(hurt.damageToDefender).toBe(3);
    // 未释放恶魔：dmg 4 不减
    const noDaemon = resolveFight(
      fightScene({}, {
        a1: { keywords: [...LEG, "ANOINTED"], woundsCurrent: 14, woundsMax: 14, weapons: [blade("a_blade", 3)] },
        b1: { weapons: [blade("b_blade4", 4)], woundsCurrent: 14, woundsMax: 14 },
      }),
      "b1",
      "a1",
      blade("b_blade4", 4),
      blade("a_blade", 3),
      PARAMS,
      scripted([3], [1]),
    );
    expect(noDaemon.damageToDefender).toBe(4);
  });

  it("UNLEASH DAEMON：门控关闭时动作不可用；ActionSpec 校验与重建", () => {
    const off = fightScene({ legionaryAbilities: undefined }, {
      a1: { keywords: [...LEG, "ANOINTED"] },
    });
    expect(unleashDaemon("a1", "stage68:daemon-off").canExecute(off, ctx)).toBe(false);
    const spec = { id: "stage68:daemon-spec", kind: "unleash_daemon" as const, actorId: "a1" };
    expect(checkActionSpec(spec).ok).toBe(true);
    const rebuilt = actionFromSpec(spec, PARAMS);
    expect(rebuilt.kind).toBe("unleash_daemon");
    expect(rebuilt.actorId).toBe("a1");
  });

  it("SIPHON LIFE：Life Siphon 射击每枚造成伤害的攻击骰使 6″ 内可见友方 LEGIONARY 回复（critical 回 D3），每 TP 一次", () => {
    // 攻击骰 3（normal）+ 防御骰失败 → 1 枚未挡住 normal → 回复 1（确定性）
    const seed = findSeed((s) => d6At(s, 0) === 3 && d6At(s, 1) < 3 && d6At(s, 2) < 3 && d6At(s, 3) < 3, "stage68-siphon");
    const lifeSiphon: Weapon = {
      id: "life_siphon",
      name: "Life siphon",
      kind: "ranged",
      atk: 1,
      hit: 3,
      dmgNormal: 3,
      dmgCrit: 3,
      rangeIn: null,
      rules: [{ type: "psychic" }, { type: "saturate" }],
    };
    const base = flagged(
      makeDeployedState({ cp: { alpha: 0, beta: 0 }, rng: { seed, drawn: 0 } }),
    );
    const state = patchOps(base, {
      a1: {
        keywords: [...LEG, "BALEFIRE ACOLYTE"],
        astartes: { repeat: "shoot_fight_max2", shootBoltRequired: false, bothShootExtraApWeapons: [] },
        weapons: [lifeSiphon],
      },
      a2: { position: { x: 8, y: 2 }, woundsCurrent: 10, woundsMax: 14 },
      b1: { position: { x: 18, y: 14 }, woundsCurrent: 3, woundsMax: 3 },
      b2: { position: { x: 20, y: 14 }, woundsCurrent: 3, woundsMax: 3 },
    });
    const first = commit(state, shoot("a1", "b1", PARAMS, "stage68:siphon-1", { weaponId: "life_siphon" }), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.state.siphonLifeUsedThisTp).toEqual({ alpha: true });
    expect(findOperative(first.state, "a2")!.woundsCurrent).toBe(11);
    // 每 TP 一次：第二次射击不再回复
    const second = commit(
      first.state,
      shoot("a1", "b2", PARAMS, "stage68:siphon-2", { weaponId: "life_siphon" }),
      ctx,
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(findOperative(second.state, "a2")!.woundsCurrent).toBe(11);
    // 无候选（a2 满血）时不消耗每 TP 一次
    const healthy = patchOps(
      flagged(makeDeployedState({ cp: { alpha: 0, beta: 0 }, rng: { seed, drawn: 0 } })),
      {
        a1: { keywords: [...LEG, "BALEFIRE ACOLYTE"], weapons: [lifeSiphon] },
        b1: { position: { x: 18, y: 14 }, woundsCurrent: 3, woundsMax: 3 },
      },
    );
    const noWounded = commit(
      healthy,
      shoot("a1", "b1", PARAMS, "stage68:siphon-healthy", { weaponId: "life_siphon" }),
      ctx,
    );
    expect(noWounded.ok).toBe(true);
    if (!noWounded.ok) return;
    expect(noWounded.state.siphonLifeUsedThisTp).toBeUndefined();
    // 门控关闭：不回复、不写使用记录
    const offState = patchOps(
      makeDeployedState({ cp: { alpha: 0, beta: 0 }, rng: { seed, drawn: 0 } }),
      {
        a1: { keywords: [...LEG, "BALEFIRE ACOLYTE"], weapons: [lifeSiphon] },
        a2: { position: { x: 8, y: 2 }, woundsCurrent: 10, woundsMax: 14 },
        b1: { position: { x: 18, y: 14 }, woundsCurrent: 3, woundsMax: 3 },
      },
    );
    const off = commit(offState, shoot("a1", "b1", PARAMS, "stage68:siphon-off", { weaponId: "life_siphon" }), ctx);
    expect(off.ok).toBe(true);
    if (!off.ok) return;
    expect(off.state.siphonLifeUsedThisTp).toBeUndefined();
    expect(findOperative(off.state, "a2")!.woundsCurrent).toBe(10);
  });

  it("SIPHon LIFE：Fell Dagger 近战打击造成伤害时同样回复；快照往返含新键且畸形被拒", () => {
    const fellDagger: Weapon = {
      id: "fell_dagger",
      name: "Fell dagger",
      kind: "melee",
      atk: 1,
      hit: 3,
      dmgNormal: 3,
      dmgCrit: 4,
      rangeIn: null,
      rules: [{ type: "rending" }],
    };
    const state = fightScene({}, {
      a1: { keywords: [...LEG, "BALEFIRE ACOLYTE"], weapons: [fellDagger] },
      a2: { position: { x: 8, y: 2 }, woundsCurrent: 10, woundsMax: 14 },
      b1: { woundsCurrent: 14, woundsMax: 14 },
    });
    resolveFight(state, "a1", "b1", fellDagger, blade("b_blade", 3), PARAMS, scripted([3], [1]));
    expect(findOperative(state, "a2")!.woundsCurrent).toBe(11);
    expect(state.siphonLifeUsedThisTp).toEqual({ alpha: true });

    // 快照往返：新键全部保留、哈希一致（默认开局 CP 2/2 满足台账审计）
    const withState = patchOps(flagged(makeDeployedState()), {
      a1: { keywords: [...LEG, "ASPIRING CHAMPION"], aplBonusThisTp: 1 },
    });
    const decorated: GameState = {
      ...withState,
      eyesOfTheGodsUsed: { alpha: true },
      siphonLifeUsedThisTp: { alpha: true },
      unleashDaemonUsed: { a1: true },
      unleashDaemonActive: { a1: true },
    };
    const raw = exportSnapshot(decorated, { seed: decorated.rng.seed, edition: PARAMS.edition, steps: [], llmWeights: {} }, PARAMS);
    const restored = importSnapshot(raw, PARAMS.edition, PARAMS);
    expect(restored.state.eyesOfTheGodsUsed).toEqual({ alpha: true });
    expect(restored.state.siphonLifeUsedThisTp).toEqual({ alpha: true });
    expect(restored.state.unleashDaemonUsed).toEqual({ a1: true });
    expect(restored.state.unleashDaemonActive).toEqual({ a1: true });
    expect(restored.state.legionaryAbilities).toBe(true);
    expect(stateHash(restored.state)).toBe(stateHash(decorated));
    // 畸形被拒：未知阵营 / 未知干员 / 空对象
    const replay = { seed: decorated.rng.seed, edition: PARAMS.edition, steps: [], llmWeights: {} };
    expect(() =>
      exportSnapshot({ ...decorated, eyesOfTheGodsUsed: { gamma: true } as never }, replay, PARAMS),
    ).toThrow();
    expect(() =>
      exportSnapshot({ ...decorated, unleashDaemonUsed: { nope: true } }, replay, PARAMS),
    ).toThrow();
    expect(() =>
      exportSnapshot({ ...decorated, unleashDaemonActive: {} }, replay, PARAMS),
    ).toThrow();
    expect(() =>
      exportSnapshot({ ...decorated, legionaryAbilities: false as never }, replay, PARAMS),
    ).toThrow();
  });
});
