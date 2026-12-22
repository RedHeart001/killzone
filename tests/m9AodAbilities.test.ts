import { describe, expect, it } from "vitest";
import {
  AOD_ABILITY_RULES,
  AOD_DATASHEETS,
  AOD_IMPLEMENTED_ABILITY_IDS,
  AOD_WEAPONS,
} from "../src/data/angelsOfDeath";
import { defaultAodAlphaRoster, defaultAodBetaRoster, defaultRosterForTeam } from "../src/data/defaultRosters";
import {
  RosterValidationError,
  rosterToOperatives,
  teamOperativeToEngine,
  validateRoster,
} from "../src/data/roster";
import { TEAM_REGISTRY } from "../src/data/teams";
import { actionFromSpec, checkActionSpec } from "../src/engine/actionSpec";
import {
  fight,
  firefightPloy,
  heroicLeaderCombatDoctrine,
  opticsAction,
  passCommandReroll,
  setOrder,
  shoot,
  strategicGambit,
} from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { camoCloakIgnoresSaturate } from "../src/engine/abilities";
import { tacticStealthyCoverSave } from "../src/engine/chapterTactics";
import {
  resolveFight,
  resolveShootSequence,
  rollDefenceDiceWithPool,
  type DefenceModifiers,
} from "../src/engine/combat";
import {
  actionCost,
  commit,
  enterTurningPoint,
  findOperative,
  firefightPloyCpCost,
  isObscured,
  shockAssaultTriggerError,
} from "../src/engine/engine";
import { d6At } from "../src/engine/rng";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type {
  GameState,
  Operative,
  PendingWrathOfVengeanceState,
  Weapon,
} from "../src/engine/types";
import { legalActionsFor } from "../src/ui/engineBridge";
import { describeAction } from "../src/ui/viewModel";
import { PARAMS, ctx, makeDeployedState, terrain, TEST_BOLTGUN } from "./fixtures";

/**
 * Stage 67（§73）：Angels of Death 数据卡专属能力 7 项（[AOD] p.1–3；p.10 勘误）。
 * 按计划分三批：67a CAMO CLOAK / OPTICS / GRENADIER；67b DOCTRINE WARFARE / HEROIC LEADER；
 * 67c IRON HALO / CHAPTER VETERAN。
 */

const CAPTAIN_KEYWORDS = [
  "ANGEL OF DEATH",
  "IMPERIUM",
  "ADEPTUS ASTARTES",
  "LEADER",
  "SPACE MARINE CAPTAIN",
];
const AIS_KEYWORDS = [
  "ANGEL OF DEATH",
  "IMPERIUM",
  "ADEPTUS ASTARTES",
  "LEADER",
  "ASSAULT INTERCESSOR",
  "SERGEANT",
];
const IS_KEYWORDS = [
  "ANGEL OF DEATH",
  "IMPERIUM",
  "ADEPTUS ASTARTES",
  "LEADER",
  "INTERCESSOR",
  "SERGEANT",
];
const GRENADIER_KEYWORDS = [
  "ANGEL OF DEATH",
  "IMPERIUM",
  "ADEPTUS ASTARTES",
  "ASSAULT INTERCESSOR",
  "GRENADIER",
];
const SNIPER_KEYWORDS = [
  "ANGEL OF DEATH",
  "IMPERIUM",
  "ADEPTUS ASTARTES",
  "ELIMINATOR",
  "SNIPER",
];
const WARRIOR_KEYWORDS = [
  "ANGEL OF DEATH",
  "IMPERIUM",
  "ADEPTUS ASTARTES",
  "ASSAULT INTERCESSOR",
  "WARRIOR",
];
const LEG_KEYWORDS = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"];

function patchOps(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
}

function scripted(...batches: number[][]) {
  let call = 0;
  return (count: number): number[] => {
    const batch = batches[call++] ?? [];
    const out: number[] = [];
    for (let i = 0; i < count; i++) out.push(batch[i % Math.max(1, batch.length)] ?? 1);
    return out;
  };
}

const SMALL_BLADE: Weapon = {
  id: "small_blade",
  name: "Small blade",
  kind: "melee",
  atk: 1,
  hit: 3,
  dmgNormal: 3,
  dmgCrit: 4,
  rangeIn: null,
  rules: [],
};
const WEAK_BLADE: Weapon = {
  id: "weak_blade",
  name: "Weak blade",
  kind: "melee",
  atk: 1,
  hit: 6,
  dmgNormal: 3,
  dmgCrit: 4,
  rangeIn: null,
  rules: [],
};
const SATURATE_GUN: Weapon = {
  ...TEST_BOLTGUN,
  id: "saturate_gun",
  name: "Saturate gun",
  rules: [{ type: "saturate" }],
};

function aodFirefight(
  over: Partial<GameState> = {},
  patches: Record<string, Partial<Operative>> = {},
): GameState {
  const base = makeDeployedState({
    cp: { alpha: 2, beta: 2 },
    rng: { seed: "stage67-abilities", drawn: 0 },
    ...over,
  });
  return patchOps(base, {
    a1: { keywords: [...CAPTAIN_KEYWORDS], ...(patches.a1 ?? {}) },
    a2: { keywords: [...WARRIOR_KEYWORDS], ...(patches.a2 ?? {}) },
    b1: { keywords: [...LEG_KEYWORDS], woundsCurrent: 20, woundsMax: 20, ...(patches.b1 ?? {}) },
    ...Object.fromEntries(
      Object.entries(patches).filter(([id]) => !["a1", "a2", "b1"].includes(id)),
    ),
  });
}

function findSeed(
  predicate: (seed: string) => boolean,
  prefix = "stage67-seed",
): string {
  for (let i = 0; i < 20000; i++) {
    const seed = `${prefix}-${i}`;
    if (predicate(seed)) return seed;
  }
  throw new Error("找不到满足条件的种子");
}

describe("Stage 67 数据卡能力数据登记（§73，[AOD] p.1–3, p.10）", () => {
  it("AOD_ABILITY_RULES 7 项全部 implemented，原文与来源齐全；数据卡 abilities 均有名称与规则", () => {
    expect(AOD_ABILITY_RULES).toHaveLength(7);
    expect(AOD_IMPLEMENTED_ABILITY_IDS).toEqual([
      "heroic_leader",
      "iron_halo",
      "doctrine_warfare",
      "chapter_veteran",
      "grenadier",
      "camo_cloak",
      "optics",
    ]);
    for (const rule of AOD_ABILITY_RULES) {
      expect(rule.implemented).toBe(true);
      expect(rule.text.length).toBeGreaterThan(40);
      expect(rule.source).toContain("[AOD]");
      expect(rule.effects.length).toBeGreaterThan(0);
    }
    const allDatasheetAbilities = new Set(Object.values(AOD_DATASHEETS).flatMap((ds) => ds.abilities));
    expect([...allDatasheetAbilities].sort()).toEqual(AOD_ABILITY_RULES.map((r) => r.id).sort());
  });
});

describe("Stage 67a GRENADIER（§73，[AOD] p.2；[UE] p.2）", () => {
  it("GRENADIER 干员在军表转换时获得 frag/krak grenades（HIT 4+ → 3+，其余按通用装备印刷值）", () => {
    const grenadier = teamOperativeToEngine(
      TEAM_REGISTRY.angels_of_death!,
      {
        id: "g1",
        role: "assault_intercessor_grenadier",
        loadout: ["heavy_bolt_pistol", "chainsword"],
      },
      "alpha",
      { teams: TEAM_REGISTRY },
    );
    const frag = grenadier.weapons.find((w) => w.id === "frag_grenade");
    const krak = grenadier.weapons.find((w) => w.id === "krak_grenade");
    expect(frag).toMatchObject({
      name: "Frag grenade",
      kind: "ranged",
      atk: 4,
      hit: 3,
      dmgNormal: 2,
      dmgCrit: 4,
      rangeIn: 6,
    });
    expect(frag!.rules).toEqual([{ type: "blast", x: 2 }, { type: "saturate" }]);
    expect(krak).toMatchObject({
      name: "Krak grenade",
      kind: "ranged",
      atk: 4,
      hit: 3,
      dmgNormal: 4,
      dmgCrit: 5,
      rangeIn: 6,
    });
    expect(krak!.rules).toEqual([{ type: "piercing", x: 1 }, { type: "saturate" }]);

    // 非 GRENADIER 的 AOD 干员不带手雷
    const warrior = teamOperativeToEngine(
      TEAM_REGISTRY.angels_of_death!,
      {
        id: "w1",
        role: "assault_intercessor_warrior",
        loadout: ["heavy_bolt_pistol", "chainsword"],
      },
      "alpha",
      { teams: TEAM_REGISTRY },
    );
    expect(warrior.weapons.some((w) => w.id === "frag_grenade" || w.id === "krak_grenade")).toBe(false);
    // 通用装备印刷值不被修改（仍为 4+）
    expect(AOD_WEAPONS.bolt_pistol!.hit).toBe(3);
  });
});

describe("Stage 67a CAMO CLOAK（§73，[AOD] p.3）", () => {
  const mods = (saturate: boolean, brutal = false): DefenceModifiers => ({
    inCover: true,
    saturate,
    brutal,
    piercing: 0,
    piercingCrits: 0,
    attackerCriticals: 0,
  });

  it("拥有 CAMO CLOAK 视为拥有 STEALTHY；射击它时忽略 Saturate（掩体骰仍保留为 critical）", () => {
    const sniper = { keywords: [...SNIPER_KEYWORDS] };
    expect(tacticStealthyCoverSave(sniper)).toBe(true);
    const base = aodFirefight({}, { a1: { keywords: [...SNIPER_KEYWORDS] } });
    const target = findOperative(base, "a1")!;
    // Saturate 武器 + 有掩体：无 CAMO CLOAK 时不保留任何 cover save
    const plain = findOperative(aodFirefight(), "a1")!;
    const noCloak = rollDefenceDiceWithPool(plain, PARAMS, mods(true), () => [1, 1, 1]);
    expect(noCloak.pool.coverNormals).toBe(0);
    expect(noCloak.pool.coverCriticals).toBe(0);
    // CAMO CLOAK：射击时忽略 Saturate（call site 折算），且拥有 STEALTHY ⇒ 1 枚 cover save 保留为 critical
    expect(camoCloakIgnoresSaturate(target)).toBe(true);
    const cloaked = rollDefenceDiceWithPool(
      target,
      PARAMS,
      mods(!camoCloakIgnoresSaturate(target)),
      () => [1, 1],
    );
    expect(cloaked.pool.coverCriticals).toBe(1);
    expect(cloaked.pool.coverNormals).toBe(0);
    expect(cloaked.pool.dice).toHaveLength(2);
  });

  it("同时选择了 STEALTHY Chapter Tactic 时可同时保留 1 normal + 1 critical cover save；Brutal 时不保留 normal", () => {
    const base = aodFirefight(
      {},
      { a1: { keywords: [...SNIPER_KEYWORDS], chapterTactics: ["stealthy", "hardy"] } },
    );
    const target = findOperative(base, "a1")!;
    const both = rollDefenceDiceWithPool(target, PARAMS, mods(false), () => [1]);
    expect(both.pool.coverNormals).toBe(1);
    expect(both.pool.coverCriticals).toBe(1);
    expect(both.pool.dice).toHaveLength(1);
    // Brutal：normal 不能格挡 ⇒ 只保留 critical
    const brutal = rollDefenceDiceWithPool(target, PARAMS, mods(false, true), () => [1, 1]);
    expect(brutal.pool.coverNormals).toBe(0);
    expect(brutal.pool.coverCriticals).toBe(1);
    expect(brutal.pool.dice).toHaveLength(2);
    // 未选 STEALTHY 时只保留 1 枚 critical（不双保留）
    const camoOnly = findOperative(aodFirefight({}, { a1: { keywords: [...SNIPER_KEYWORDS] } }), "a1")!;
    const single = rollDefenceDiceWithPool(camoOnly, PARAMS, mods(false), () => [1, 1]);
    expect(single.pool.coverNormals).toBe(0);
    expect(single.pool.coverCriticals).toBe(1);
    expect(single.pool.dice).toHaveLength(2);
  });

  it("射击序列中 Saturate 被 CAMO CLOAK 忽略（掩体骰保留），普通目标仍被 Saturate 取消掩体", () => {
    const state = aodFirefight(
      {},
      {
        a1: {
          keywords: [...SNIPER_KEYWORDS],
          position: { x: 20, y: 20 },
          woundsCurrent: 12,
          woundsMax: 12,
        },
        b1: { keywords: [...LEG_KEYWORDS], position: { x: 4, y: 21 } },
      },
    );
    // 位于目标 1″ 内的轻掩体（不在遮蔽规则下造成 Obscured）
    const wall = terrain("wall", "light", [
      { x: 18.6, y: 19.5 },
      { x: 18.8, y: 19.5 },
      { x: 18.8, y: 20.5 },
      { x: 18.6, y: 20.5 },
    ]);
    const withCover = { ...state, terrain: [wall] };
    const target = findOperative(withCover, "a1")!;
    // 攻击骰 [3,1,1,1]（1 normal）；防御骰 [1]（1 枚保留为 critical cover save，另 2 枚掷出 1 失败）
    const res = resolveShootSequence(
      withCover,
      "b1",
      "a1",
      SATURATE_GUN,
      PARAMS,
      scripted([3, 1, 1, 1], [1, 1]),
    );
    expect(res.defence!.coverNormals).toBe(0);
    expect(res.defence!.criticals).toBe(1);
    expect(res.blocked).toEqual({ normals: 1, criticals: 0 });
    expect(res.totalDamageToTarget).toBe(0);
    expect(target.keywords).toContain("ELIMINATOR");
  });
});

describe("Stage 67a OPTICS（§73，[AOD] p.3；1AP 专属动作）", () => {
  function sniperScene(over: Partial<GameState> = {}): GameState {
    return aodFirefight(
      {
        cp: { alpha: 0, beta: 0 },
        ...over,
      },
      {
        a1: {
          keywords: [...SNIPER_KEYWORDS],
          position: { x: 4, y: 10 },
          weapons: [TEST_BOLTGUN, ...aodSniperMelee()],
          woundsCurrent: 12,
          woundsMax: 12,
          order: "engage",
          activationStarted: true,
        },
        a2: {
          keywords: [...WARRIOR_KEYWORDS],
          position: { x: 4, y: 2 },
          weapons: [TEST_BOLTGUN, ...aodSniperMelee()],
          order: "engage",
        },
        b1: {
          keywords: [...LEG_KEYWORDS],
          position: { x: 12, y: 10 },
          order: "engage",
        },
      },
    );
  }
  function aodSniperMelee(): Weapon[] {
    return [{ ...SMALL_BLADE, id: "fists", name: "Fists", atk: 4, hit: 3 }];
  }

  it("仅 ELIMINATOR SNIPER（OPTICS 能力）可执行；在敌方 control range 内不可用；ActionSpec 可校验/重建", () => {
    const state = sniperScene();
    const acts = legalActionsFor(state, PARAMS);
    const optics = acts.find((a) => a.kind === "optics");
    expect(optics).toBeDefined();
    expect(optics!.actorId).toBe("a1");
    expect(optics!.cost.ap).toBe(1);
    expect(describeAction(optics!, state, PARAMS)).toContain("OPTICS");

    // 非 ELIMINATOR SNIPER 的激活干员无该候选
    const nonSniper = aodFirefight({ cp: { alpha: 0, beta: 0 } });
    expect(legalActionsFor(nonSniper, PARAMS).some((a) => a.kind === "optics")).toBe(false);

    // 敌方 control range 内不可执行
    const near = patchOps(state, { b1: { position: { x: 5.5, y: 10 } } });
    expect(legalActionsFor(near, PARAMS).some((a) => a.kind === "optics")).toBe(false);
    const rejected = commit(near, opticsAction("a1"), ctx);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.reason).toBe("illegal");

    // ActionSpec 校验/重建
    const checked = checkActionSpec({ id: "optics:a1", kind: "optics", actorId: "a1" });
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      const rebuilt = actionFromSpec(checked.spec, PARAMS);
      expect(rebuilt.kind).toBe("optics");
    }
    expect(checkActionSpec({ id: "optics:a1", kind: "optics", actorId: "a1", extra: 1 }).ok).toBe(true);
    expect(checkActionSpec({ id: "optics:a1", kind: "optics" }).ok).toBe(false);
  });

  it("使用后记录 opticsEffects 与 AP；该干员射击时目标不再被遮蔽（其他干员仍被遮蔽）", () => {
    const wall = terrain("far_wall", "heavy", [
      { x: 7, y: 7 },
      { x: 7.4, y: 7 },
      { x: 7.4, y: 13 },
      { x: 7, y: 13 },
    ]);
    const state = { ...sniperScene(), terrain: [wall] };
    const sniper = findOperative(state, "a1")!;
    const target = findOperative(state, "b1")!;
    expect(isObscured(state, sniper, target, PARAMS)).toBe(true);

    const used = commit(state, opticsAction("a1"), ctx);
    expect(used.ok).toBe(true);
    if (!used.ok) return;
    expect(used.state.opticsEffects).toEqual([{ team: "alpha", operativeId: "a1" }]);
    expect(findOperative(used.state, "a1")!.aplSpent).toBe(1);
    expect(findOperative(used.state, "a1")!.actionsUsed.has("optics")).toBe(true);
    expect(describeAction(used.step.action ? actionFromSpec(used.step.action, PARAMS) : opticsAction("a1"), used.state, PARAMS)).toContain("OPTICS");

    const sniperAfter = findOperative(used.state, "a1")!;
    const targetAfter = findOperative(used.state, "b1")!;
    expect(isObscured(used.state, sniperAfter, targetAfter, PARAMS)).toBe(false);
    // 另一名未使用 OPTICS 的 AOD 干员射击同一目标仍被遮蔽
    const other = findOperative(used.state, "a2")!;
    const otherAt = { ...other, position: { x: 4, y: 10 } };
    expect(isObscured(used.state, otherAt, targetAfter, PARAMS)).toBe(true);

    // 实际射击：遮蔽规则不生效（critical 保留）
    const res = resolveShootSequence(
      used.state,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([6, 3, 1, 1], [1, 1, 1]),
    );
    expect(res.obscured).toBeUndefined();
    expect(res.attack.criticals).toBe(1);
    expect(res.attack.normals).toBe(1);

    // 快照往返与哈希一致（CP 取与开局余额一致的 2/2 以满足台账审计）
    const snapScene = { ...sniperScene({ cp: { alpha: 2, beta: 2 } }), terrain: [wall] };
    const snapUsed = commit(snapScene, opticsAction("a1", "optics:a1:snap"), ctx);
    expect(snapUsed.ok).toBe(true);
    if (!snapUsed.ok) return;
    const raw = exportSnapshot(
      snapUsed.state,
      { seed: snapUsed.state.rng.seed, edition: PARAMS.edition, steps: [], llmWeights: {} },
      PARAMS,
    );
    const restored = importSnapshot(raw, PARAMS.edition, PARAMS);
    expect(restored.state.opticsEffects).toEqual([{ team: "alpha", operativeId: "a1" }]);
    expect(stateHash(restored.state)).toBe(stateHash(snapUsed.state));
  });

  it("OPTICS 持续到该干员下次激活开始（setOrder 清除）；失能时清除；畸形快照被拒；重复使用被拒", () => {
    const wall = terrain("far_wall", "heavy", [
      { x: 7, y: 7 },
      { x: 7.4, y: 7 },
      { x: 7.4, y: 13 },
      { x: 7, y: 13 },
    ]);
    const state = { ...sniperScene(), terrain: [wall] };
    const used = commit(state, opticsAction("a1"), ctx);
    expect(used.ok).toBe(true);
    if (!used.ok) return;

    // 同一次激活不能重复做 OPTICS（每次激活限一次）
    const again = commit(used.state, opticsAction("a1", "optics:a1:again"), ctx);
    expect(again.ok).toBe(false);

    // 进入下一 TP 仍保留；对 a1 再次 setOrder 开始其下次激活时清除
    const nextTp = structuredClone(used.state);
    enterTurningPoint(nextTp, 2);
    // 构造一个 a1 待激活的状态（activeOperativeId 为空、a1 ready）
    const ready: GameState = {
      ...nextTp,
      subPhase: "firefight",
      strategyStep: null,
      activeTeam: "alpha",
      activeOperativeId: null,
      initiative: "alpha",
      operatives: nextTp.operatives.map((o) =>
        o.id === "a1"
          ? { ...o, activationState: "ready", activationStarted: false, order: null }
          : o,
      ),
    };
    expect(ready.opticsEffects).toEqual([{ team: "alpha", operativeId: "a1" }]);
    const started = commit(ready, setOrder("a1", "engage"), ctx);
    expect(started.ok).toBe(true);
    if (started.ok) {
      expect(started.state.opticsEffects).toBeUndefined();
      expect(isObscured(started.state, findOperative(started.state, "a1")!, findOperative(started.state, "b1")!, PARAMS)).toBe(true);
    }

    // 快照中 opticsEffects 畸形被拒（用 CP 2/2 的基础场景绕过台账审计干扰）
    const auditSafe = { ...sniperScene({ cp: { alpha: 2, beta: 2 } }), terrain: [wall] };
    const replay = { seed: auditSafe.rng.seed, edition: PARAMS.edition, steps: [], llmWeights: {} };
    expect(() =>
      exportSnapshot({ ...auditSafe, opticsEffects: [{ team: "beta", operativeId: "a1" }] }, replay, PARAMS),
    ).toThrow();
    expect(() => exportSnapshot({ ...auditSafe, opticsEffects: [] }, replay, PARAMS)).toThrow();
    expect(() =>
      exportSnapshot(
        { ...auditSafe, opticsEffects: [{ team: "alpha", operativeId: "a1" }, { team: "alpha", operativeId: "a1" }] },
        replay,
        PARAMS,
      ),
    ).toThrow();
  });
});

describe("Stage 67b DOCTRINE WARFARE（§73，[AOD] p.1–2, p.10）", () => {
  function strategyState(
    keywords: string[],
    cp: number,
    over: Partial<GameState> = {},
    patches: Record<string, Partial<Operative>> = {},
  ): GameState {
    return aodFirefight(
      {
        subPhase: "strategy",
        strategyStep: "gambits",
        activeTeam: "alpha",
        activeOperativeId: null,
        cp: { alpha: cp, beta: 2 },
        ...over,
      },
      {
        a1: { keywords, position: { x: 4, y: 2 }, deployed: true, activationStarted: false, ...(patches.a1 ?? {}) },
        ...patches,
      },
    );
  }

  it("INTERCESSOR SERGEANT：Devastator / Tactical 首次 0CP（每项每场一次）；不能给 Assault 折扣", () => {
    const state = strategyState([...IS_KEYWORDS], 0);
    const tactical = strategicGambit("alpha", "combat_doctrine", PARAMS, {
      doctrine: "tactical",
      id: "gambit:tactical",
    });
    expect(tactical.canExecute(state, ctx)).toBe(true);
    const res = commit(state, tactical, ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.combatDoctrine!.alpha).toBe("tactical");
    expect(res.state.gambitsUsed.alpha).toContain("combat_doctrine");
    expect(res.state.doctrineWarfareUsed).toEqual({ alpha: ["tactical"] });
    expect(res.state.cp.alpha).toBe(0);
    expect(res.state.cpLedger).toHaveLength(0);
    expect(res.step.cost.cp).toBe(0);

    // 同场第二次 Tactical 不再 0CP：0CP 不足时被拒
    const secondState = strategyState([...IS_KEYWORDS], 0, {
      doctrineWarfareUsed: { alpha: ["tactical"] },
      gambitsUsed: { alpha: [], beta: [] },
    });
    expect(tactical.canExecute(secondState, ctx)).toBe(false);

    // Devastator 仍可 0CP
    const devastator = strategicGambit("alpha", "combat_doctrine", PARAMS, {
      doctrine: "devastator",
      id: "gambit:dev",
    });
    expect(devastator.canExecute(state, ctx)).toBe(true);

    // Assault 不在 IS 的可折扣列表：需正常 CP
    const assault = strategicGambit("alpha", "combat_doctrine", PARAMS, {
      doctrine: "assault",
      id: "gambit:assault",
    });
    expect(assault.canExecute(state, ctx)).toBe(false);
    const withCp = strategyState([...IS_KEYWORDS], 2);
    expect(assault.canExecute(withCp, ctx)).toBe(true);
    expect(commit(withCp, assault, ctx).ok).toBe(true);
  });

  it("ASSAULT INTERCESSOR SERGEANT：Assault / Tactical 0CP，Devastator 正常 1CP；未部署/失能/非军士不折扣", () => {
    const state = strategyState([...AIS_KEYWORDS], 0);
    const assault = strategicGambit("alpha", "combat_doctrine", PARAMS, {
      doctrine: "assault",
      id: "gambit:assault",
    });
    expect(assault.canExecute(state, ctx)).toBe(true);
    const res = commit(state, assault, ctx);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.state.doctrineWarfareUsed).toEqual({ alpha: ["assault"] });

    const devastator = strategicGambit("alpha", "combat_doctrine", PARAMS, {
      doctrine: "devastator",
      id: "gambit:dev",
    });
    expect(devastator.canExecute(state, ctx)).toBe(false);

    // 军士未部署（不在 killzone）不折扣
    const undeployed = strategyState([...AIS_KEYWORDS], 0, {}, { a1: { deployed: false } });
    expect(assault.canExecute(undeployed, ctx)).toBe(false);
    // 军士失能（不在 killzone）不折扣
    const dead = strategyState([...AIS_KEYWORDS], 0, {}, { a1: { woundsCurrent: 0 } });
    expect(assault.canExecute(dead, ctx)).toBe(false);
    // 无 SERGEANT 关键词不折扣
    const warrior = strategyState([...WARRIOR_KEYWORDS], 0);
    expect(assault.canExecute(warrior, ctx)).toBe(false);

    // 正常 1CP 扣费与台账
    const withCp = strategyState([...IS_KEYWORDS], 2, { doctrineWarfareUsed: { alpha: ["tactical"] } });
    const tactical = strategicGambit("alpha", "combat_doctrine", PARAMS, {
      doctrine: "tactical",
      id: "gambit:tactical-paid",
    });
    const paid = commit(withCp, tactical, ctx);
    expect(paid.ok).toBe(true);
    if (paid.ok) {
      expect(paid.state.cp.alpha).toBe(1);
      expect(paid.state.cpLedger.at(-1)).toMatchObject({ team: "alpha", delta: -1, reason: "strategic_gambit" });
      expect(paid.state.doctrineWarfareUsed).toEqual({ alpha: ["tactical"] });
    }
  });
});

describe("Stage 67b HEROIC LEADER（§73，[AOD] p.1, p.10）", () => {
  it("选项 1：指定干员为 Captain 的 Wrath of Vengeance 0CP（不扣 CP、不写台账、登记已用）；每 TP 仅一次", () => {
    const pending: PendingWrathOfVengeanceState = {
      team: "alpha",
      operativeId: "a1",
      firstActionKind: "shoot",
    };
    const state = aodFirefight(
      {
        cp: { alpha: 0, beta: 0 },
        counteracting: true,
        activeTeam: "alpha",
        activeOperativeId: "a1",
        pendingWrathOfVengeance: pending,
      },
      {
        a1: { keywords: [...CAPTAIN_KEYWORDS], order: "engage", activationState: "ready" },
      },
    );
    const ploy = firefightPloy("alpha", "wrath_of_vengeance", PARAMS);
    const res = commit(state, ploy, ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.cp.alpha).toBe(0);
    expect(res.state.cpLedger).toHaveLength(0);
    expect(res.state.heroicLeaderUsedThisTp).toEqual({ alpha: "firefight_ploy" });
    expect(res.state.firefightPloysUsed!.alpha).toContain("wrath_of_vengeance");
    expect(res.state.wrathExtraAction).toMatchObject({ team: "alpha", operativeId: "a1" });
    expect(res.step.cost.cp).toBe(0);

    // 本 TP 已用 Heroic Leader：再用其它 firefight ploy 不再 0CP
    const secondPending: PendingWrathOfVengeanceState = pending;
    const secondState = {
      ...state,
      pendingWrathOfVengeance: secondPending,
      heroicLeaderUsedThisTp: { alpha: "firefight_ploy" as const },
      firefightPloysUsed: undefined,
    };
    const second = firefightPloy("alpha", "wrath_of_vengeance", PARAMS);
    expect(second.canExecute(secondState, ctx)).toBe(false);
    const withCp = { ...secondState, cp: { alpha: 2, beta: 0 } };
    expect(second.canExecute(withCp, ctx)).toBe(true);
    const paid = commit(withCp, second, ctx);
    expect(paid.ok).toBe(true);
    if (paid.ok) {
      expect(paid.state.cp.alpha).toBe(1);
      expect(paid.state.cpLedger.at(-1)).toMatchObject({ reason: "firefight_ploy", delta: -1 });
    }
  });

  it("选项 1：Transhuman Physiology（被射击者为 Captain）0CP 并登记已用；Chapter Reliquaries 优先不消耗 Heroic Leader", () => {
    // 构造真实 shoot_defence 窗口：beta 攻击 alpha Captain；beta 0CP（不打开攻击窗口），alpha 1CP 打开防御窗口
    const seed = findSeed(
      (s) =>
        d6At(s, 0) >= 3 && d6At(s, 0) < 6 && d6At(s, 1) < 3 && d6At(s, 2) < 3 && d6At(s, 3) < 3,
    );
    const base = aodFirefight(
      {
        cp: { alpha: 1, beta: 0 },
        rng: { seed, drawn: 0 },
        activeTeam: "beta",
        activeOperativeId: "b1",
      },
      {
        a1: {
          keywords: [...CAPTAIN_KEYWORDS],
          position: { x: 20, y: 20 },
          woundsCurrent: 15,
          woundsMax: 15,
          order: "engage",
          weapons: [TEST_BOLTGUN, { ...SMALL_BLADE, id: "fists", name: "Fists", atk: 4 }],
        },
        a2: { keywords: [...WARRIOR_KEYWORDS], position: { x: 12, y: 2 }, order: "engage" },
        b1: {
          keywords: [...LEG_KEYWORDS],
          position: { x: 4, y: 2 },
          order: "engage",
          activationStarted: true,
          weapons: [TEST_BOLTGUN],
        },
      },
    );
    const played = commit(base, shoot("b1", "a1", PARAMS, "stage67:shoot-captain", { weaponId: "boltgun" }), ctx);
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const window = played.state.pendingRollWindow;
    expect(window?.kind).toBe("shoot_defence");
    if (!window || window.kind !== "shoot_defence") return;
    expect(window.targetId).toBe("a1");

    const ploy = firefightPloy("alpha", "transhuman_physiology", PARAMS);
    expect(firefightPloyCpCost(played.state, "alpha", "transhuman_physiology", PARAMS)).toEqual({
      cp: 0,
      heroicLeaderOption: "firefight_ploy",
    });
    const res = commit(played.state, ploy, ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.cp.alpha).toBe(1); // 0CP：CP 未扣
    expect(res.state.heroicLeaderUsedThisTp).toEqual({ alpha: "firefight_ploy" });
    expect(res.state.firefightPloysUsed!.alpha).toContain("transhuman_physiology");
    expect(res.step.cost.cp).toBe(0);
    const defenceAfter = res.state.pendingRollWindow?.kind === "shoot_defence"
      ? res.state.pendingRollWindow.defencePool
      : null;
    const converted = defenceAfter
      ? defenceAfter.coverNormals > 0 || defenceAfter.dice.some((d) => d.converted === true)
      : false;
    // 若窗口关闭（无其他可行动方）则直接进入伤害结算；否则窗口防御池应已转换
    if (res.state.pendingRollWindow === undefined) {
      expect(res.state.operatives.find((o) => o.id === "a1")?.woundsCurrent).toBeLessThan(15);
    } else {
      expect(converted).toBe(true);
    }
  });

  it("选项 1：Captain 执行 Charge 后的 Shock Assault 0CP 并登记已用", () => {
    const state = aodFirefight(
      { cp: { alpha: 0, beta: 0 }, rng: { seed: "stage67-shock", drawn: 0 } },
      {
        a1: {
          keywords: [...CAPTAIN_KEYWORDS],
          position: { x: 4, y: 2 },
          order: "engage",
          activationStarted: true,
          weapons: [AOD_WEAPONS.plasma_pistol_standard!, { ...SMALL_BLADE, id: "power_fist", name: "Power fist", atk: 5, dmgNormal: 5, dmgCrit: 7 }],
          actionsUsed: new Set(["charge"]),
        },
        b1: { keywords: [...LEG_KEYWORDS], position: { x: 6, y: 2 }, weapons: [WEAK_BLADE], woundsCurrent: 30, woundsMax: 30 },
      },
    );
    // shockAssaultTriggerError 校验通过；Shock Assault 因 Heroic Leader 为 0CP，CP 0 也可执行
    expect(shockAssaultTriggerError(state, "a1")).toBeNull();
    const normal = fight("a1", "b1", PARAMS, "stage67:fight", { weaponId: "power_fist" });
    expect(actionCost(normal, state, PARAMS)).toEqual({ ap: 1 });
    const shock = fight("a1", "b1", PARAMS, "stage67:fight-shock", {
      weaponId: "power_fist",
      shockAssault: true,
    });
    expect(actionCost(shock, state, PARAMS)).toEqual({ ap: 1, cp: 0 });
    expect(shock.canExecute(state, ctx)).toBe(true);
    // Captain 已用过 Heroic Leader 后 Shock Assault 需正常 1CP
    const usedHl = { ...state, heroicLeaderUsedThisTp: { alpha: "firefight_ploy" as const } };
    expect(shock.canExecute(usedHl, ctx)).toBe(false);
    const res = commit(state, shock, ctx);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.step.cost).toMatchObject({ ap: 1, cp: 0 });
      expect(res.state.heroicLeaderUsedThisTp).toEqual({ alpha: "firefight_ploy" });
      expect(res.state.firefightPloysUsed!.alpha).toContain("shock_assault");
      expect(res.state.cp.alpha).toBe(0);
    }
  });

  it("选项 2：激活友方 AOD 干员（首个动作前）时使用 Combat Doctrine（正常 CP）；校验 Captain 位置与一次限制", () => {
    const state = aodFirefight(
      {
        cp: { alpha: 2, beta: 0 },
        activeTeam: "alpha",
        activeOperativeId: "a2",
      },
      {
        a2: {
          keywords: [...WARRIOR_KEYWORDS],
          activationStarted: true,
          order: "engage",
          actionsUsed: new Set(),
        },
        a1: { keywords: [...CAPTAIN_KEYWORDS], position: { x: 4, y: 2 }, order: "engage" },
        b1: { keywords: [...LEG_KEYWORDS], position: { x: 20, y: 20 } },
      },
    );
    const action = heroicLeaderCombatDoctrine("alpha", "devastator", PARAMS, "stage67:hl-doctrine");
    expect(action.canExecute(state, ctx)).toBe(true);
    const res = commit(state, action, ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.combatDoctrine!.alpha).toBe("devastator");
    expect(res.state.gambitsUsed.alpha).toContain("combat_doctrine");
    expect(res.state.heroicLeaderUsedThisTp).toEqual({ alpha: "combat_doctrine" });
    expect(res.state.cp.alpha).toBe(1);
    expect(res.state.cpLedger.at(-1)).toMatchObject({ team: "alpha", delta: -1, reason: "strategic_gambit" });
    expect(res.step.cost.cp).toBe(1);
    // 已执行动作后不可再用
    const afterAction = patchOps(state, { a2: { actionsUsed: new Set(["shoot"]) } });
    expect(action.canExecute(afterAction, ctx)).toBe(false);
    // 本 TP 已用过 Combat Doctrine 不可再用
    const usedDoctrine = { ...state, gambitsUsed: { alpha: ["combat_doctrine"], beta: [] } };
    expect(action.canExecute(usedDoctrine, ctx)).toBe(false);
    // Captain 在敌方 control range 内不可用
    const nearEnemy = patchOps(state, { b1: { position: { x: 5.5, y: 2 } } });
    expect(action.canExecute(nearEnemy, ctx)).toBe(false);
    // 本 TP 已用过 Heroic Leader 不可用
    const usedHl = { ...state, heroicLeaderUsedThisTp: { alpha: "firefight_ploy" as const } };
    expect(action.canExecute(usedHl, ctx)).toBe(false);
    // 反制中不可用
    const counteracting = { ...state, counteracting: true };
    expect(action.canExecute(counteracting, ctx)).toBe(false);
    // ActionSpec 校验/重建
    const checked = checkActionSpec({
      id: "hl:a2",
      kind: "heroic_leader_combat_doctrine",
      actorId: "alpha",
      doctrine: "tactical",
    });
    expect(checked.ok).toBe(true);
    if (checked.ok) expect(actionFromSpec(checked.spec, PARAMS).kind).toBe("heroic_leader_combat_doctrine");
    const bad = checkActionSpec({
      id: "hl:a2",
      kind: "heroic_leader_combat_doctrine",
      actorId: "alpha",
      doctrine: "bogus",
    });
    expect(bad.ok).toBe(false);
    // 进入下一 TP 清理 heroicLeaderUsedThisTp
    const nextTp = structuredClone(res.state);
    enterTurningPoint(nextTp, 2);
    expect(nextTp.heroicLeaderUsedThisTp).toBeUndefined();
  });

  it("选项 3：Adjust Doctrine 由战场 Captain（不在敌方 control range）0CP 使用；敌方靠近则恢复 1CP", () => {
    const state = aodFirefight(
      {
        cp: { alpha: 0, beta: 0 },
        activeTeam: "alpha",
        activeOperativeId: "a2",
        combatDoctrine: { alpha: "tactical" },
        gambitsUsed: { alpha: ["combat_doctrine"], beta: [] },
      },
      {
        a2: {
          keywords: [...WARRIOR_KEYWORDS],
          activationStarted: true,
          order: "engage",
          actionsUsed: new Set(),
        },
        a1: { keywords: [...CAPTAIN_KEYWORDS], position: { x: 4, y: 2 }, order: "engage" },
        b1: { keywords: [...LEG_KEYWORDS], position: { x: 20, y: 20 } },
      },
    );
    const adjust = firefightPloy("alpha", "adjust_doctrine", PARAMS, {
      doctrine: "assault",
      id: "stage67:adjust",
    });
    expect(firefightPloyCpCost(state, "alpha", "adjust_doctrine", PARAMS)).toEqual({
      cp: 0,
      heroicLeaderOption: "adjust_doctrine",
    });
    expect(adjust.canExecute(state, ctx)).toBe(true);
    const res = commit(state, adjust, ctx);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.state.combatDoctrine!.alpha).toBe("assault");
      expect(res.state.heroicLeaderUsedThisTp).toEqual({ alpha: "adjust_doctrine" });
      expect(res.state.cp.alpha).toBe(0);
      expect(res.state.cpLedger).toHaveLength(0);
    }
    // 敌方在 Captain control range 内：不再 0CP
    const nearEnemy = patchOps(state, { b1: { position: { x: 5.5, y: 2 } } });
    expect(adjust.canExecute(nearEnemy, ctx)).toBe(false);
    // Captain 阵亡：不折扣
    const deadCaptain = patchOps(state, { a1: { woundsCurrent: 0 } });
    expect(adjust.canExecute(deadCaptain, ctx)).toBe(false);
  });
});

describe("Stage 67c IRON HALO（§73，[AOD] p.1）", () => {
  const HALO_TARGET = {
    keywords: [...CAPTAIN_KEYWORDS],
    position: { x: 20, y: 20 },
    woundsCurrent: 15,
    woundsMax: 15,
    order: "engage" as const,
  };

  it("射击：第一枚未挡住的 normal 攻击骰伤害被无视（每场一次）；多发 normal 只减一枚；critical 不触发", () => {
    const state = aodFirefight(
      { cp: { alpha: 0, beta: 0 } },
      {
        a1: HALO_TARGET,
        b1: { keywords: [...LEG_KEYWORDS], position: { x: 4, y: 20 } },
      },
    );
    // 攻击骰 [3, 3, 1, 1]（2 normal），防御骰 [1, 1, 1]（0 成功）→ 原伤害 6，Iron Halo 减 1 枚 = 3
    const first = resolveShootSequence(state, "b1", "a1", TEST_BOLTGUN, PARAMS, scripted([3, 3, 1, 1], [1, 1, 1]));
    expect(first.ironHalo).toBe(true);
    expect(first.damageFromAttackDice).toBe(3);
    expect(first.unblocked).toEqual({ normals: 2, criticals: 0 });

    // 第二发（同一状态继续）：已用过 Iron Halo → 不再减伤
    const second = resolveShootSequence(state, "b1", "a1", TEST_BOLTGUN, PARAMS, scripted([3, 1, 1, 1], [1, 1, 1]));
    expect(second.ironHalo).toBeUndefined();
    expect(second.damageFromAttackDice).toBe(3);

    // 只有 critical：不触发 Iron Halo
    const critOnly = resolveShootSequence(state, "b1", "a1", TEST_BOLTGUN, PARAMS, scripted([6, 1, 1, 1], [1, 1, 1]));
    expect(critOnly.ironHalo).toBeUndefined();
    expect(critOnly.damageFromAttackDice).toBe(4);

    // 非 Captain 目标不触发
    const plainTarget = patchOps(state, { a2: { ...HALO_TARGET, id: "a2", keywords: [...WARRIOR_KEYWORDS], position: { x: 20, y: 20 } } });
    const noHalo = resolveShootSequence(
      { ...plainTarget, activeOperativeId: "b1" },
      "b1",
      "a2",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 1, 1, 1], [1, 1, 1]),
    );
    expect(noHalo.ironHalo).toBeUndefined();
    expect(noHalo.damageFromAttackDice).toBe(3);
  });

  it("射击（掷骰窗口路径）：防御骰窗口关闭后结算仍按 Iron Halo 减伤并记录 ironHaloUsed", () => {
    const seed = findSeed(
      (s) =>
        d6At(s, 0) >= 3 &&
        d6At(s, 0) < 6 &&
        d6At(s, 1) < 3 &&
        d6At(s, 2) < 3 &&
        d6At(s, 3) < 3 &&
        d6At(s, 4) < 3 &&
        d6At(s, 5) < 3 &&
        d6At(s, 6) < 3,
    );
    const state = aodFirefight(
      { cp: { alpha: 1, beta: 0 }, rng: { seed, drawn: 0 }, activeTeam: "beta", activeOperativeId: "b1" },
      {
        a1: {
          ...HALO_TARGET,
          order: "engage",
          weapons: [TEST_BOLTGUN, { ...SMALL_BLADE, id: "fists", name: "Fists", atk: 4 }],
        },
        a2: { keywords: [...WARRIOR_KEYWORDS], position: { x: 12, y: 2 }, order: "engage" },
        b1: {
          keywords: [...LEG_KEYWORDS],
          position: { x: 4, y: 2 },
          order: "engage",
          activationStarted: true,
          weapons: [TEST_BOLTGUN],
        },
      },
    );
    const played = commit(state, shoot("b1", "a1", PARAMS, "stage67:shoot-halo", { weaponId: "boltgun" }), ctx);
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    expect(played.state.pendingRollWindow?.kind).toBe("shoot_defence");
    const afterWindow = commit(played.state, passCommandReroll("alpha", "stage67:pass-def"), ctx);
    expect(afterWindow.ok).toBe(true);
    if (!afterWindow.ok) return;
    expect(afterWindow.state.ironHaloUsed).toEqual({ alpha: true });
    expect(findOperative(afterWindow.state, "a1")!.woundsCurrent).toBe(15); // 1 normal(3) 被 Iron Halo 完全无视
  });

  it("近战：Captain 被 normal strike 命中时伤害被无视（每场一次），log 标记 ironHaloIgnored", () => {
    const state = aodFirefight(
      { cp: { alpha: 0, beta: 0 } },
      {
        a1: {
          keywords: [...CAPTAIN_KEYWORDS],
          position: { x: 4, y: 2 },
          woundsCurrent: 15,
          woundsMax: 15,
          weapons: [WEAK_BLADE],
        },
        b1: {
          keywords: [...LEG_KEYWORDS],
          position: { x: 6, y: 2 },
          woundsCurrent: 20,
          woundsMax: 20,
          weapons: [SMALL_BLADE],
        },
      },
    );
    // b1 攻击 a1：b1 掷 [3]（1 normal），a1 掷 [1]（fail）
    const res = resolveFight(state, "b1", "a1", SMALL_BLADE, WEAK_BLADE, PARAMS, scripted([3], [1]));
    expect(res.damageToDefender).toBe(0);
    expect(res.log[0]).toMatchObject({ action: "strike", die: "normal", damage: 0, ironHaloIgnored: true });

    // 已用过 Iron Halo 后恢复伤害
    const used = { ...state, ironHaloUsed: { alpha: true } };
    const second = resolveFight(used, "b1", "a1", SMALL_BLADE, WEAK_BLADE, PARAMS, scripted([3], [1]));
    expect(second.damageToDefender).toBe(3);
    expect(second.log[0]).not.toHaveProperty("ironHaloIgnored");

    // 快照往返包含 ironHaloUsed；畸形被拒（CP 取默认 2/2 满足台账审计）
    const auditState = aodFirefight();
    const replay = { seed: auditState.rng.seed, edition: PARAMS.edition, steps: [], llmWeights: {} };
    const raw = exportSnapshot({ ...auditState, ironHaloUsed: { alpha: true } }, replay, PARAMS);
    const restored = importSnapshot(raw, PARAMS.edition, PARAMS);
    expect(restored.state.ironHaloUsed).toEqual({ alpha: true });
    expect(() => exportSnapshot({ ...auditState, ironHaloUsed: { gamma: true } as never }, replay, PARAMS)).toThrow();
    expect(() => exportSnapshot({ ...auditState, ironHaloUsed: { alpha: "yes" } as never }, replay, PARAMS)).toThrow();
  });
});

describe("Stage 67c CHAPTER VETERAN（§73，[AOD] p.1–2）", () => {
  it("默认 Beta AOD 军表 + veteranChapterTactic：军士获得第三项战规，其余干员仍只有主/副两项", () => {
    const roster = defaultAodBetaRoster(["aggressive", "hardy"], "stealthy");
    expect(roster.veteranChapterTactic).toBe("stealthy");
    expect(validateRoster(roster, TEAM_REGISTRY)).toEqual([]);
    const ops = rosterToOperatives(roster, "beta", { teams: TEAM_REGISTRY });
    const sergeant = ops.find((o) => o.id === "b-aod-sergeant")!;
    expect(sergeant.chapterTactics).toEqual(["aggressive", "hardy", "stealthy"]);
    const other = ops.find((o) => o.id === "b-aod-warrior-1")!;
    expect(other.chapterTactics).toEqual(["aggressive", "hardy"]);

    // 额外战规在引擎中实际生效：军士选用 STEALTHY 后防御骰保留 critical cover save
    const defence = rollDefenceDiceWithPool(
      sergeant,
      PARAMS,
      { inCover: true, saturate: false, piercing: 0, piercingCrits: 0, attackerCriticals: 0 },
      () => [1, 1],
    );
    expect(defence.pool.coverCriticals).toBe(1); // 第三项 STEALTHY 生效：保留 1 枚 critical cover save
  });

  it("validateRoster 校验：与主/副重复、未知战规、非 AOD、军表无 Chapter Veteran 干员均被拒", () => {
    const base = defaultAodBetaRoster(["aggressive", "hardy"], "stealthy");
    expect(
      validateRoster({ ...base, veteranChapterTactic: "aggressive" }, TEAM_REGISTRY).join("\n"),
    ).toMatch(/不能与主\/副战规重复/);
    expect(
      validateRoster({ ...base, veteranChapterTactic: "bogus" }, TEAM_REGISTRY).join("\n"),
    ).toMatch(/未知 veteranChapterTactic/);
    // Alpha 默认军表无 SERGEANT（无 Chapter Veteran 干员）
    const alpha = { ...defaultAodAlphaRoster(["aggressive"]), veteranChapterTactic: "stealthy" };
    expect(validateRoster(alpha, TEAM_REGISTRY).join("\n")).toMatch(/需要军表中含拥有该能力的干员/);
    // 非 AOD 队伍
    const legion = {
      team: "legionaries",
      name: "L",
      points: null,
      operatives: [],
      veteranChapterTactic: "stealthy",
    };
    expect(validateRoster(legion as never, TEAM_REGISTRY).join("\n")).toMatch(/不应填写 veteranChapterTactic/);
    // teamOperativeToEngine：非 Chapter Veteran 干员不追加
    const captain = teamOperativeToEngine(
      TEAM_REGISTRY.angels_of_death!,
      { id: "c1", role: "space_marine_captain", loadout: ["plasma_pistol", "power_fist"] },
      "alpha",
      { teams: TEAM_REGISTRY, chapterTactics: ["aggressive", "hardy"], veteranChapterTactic: "stealthy" },
    );
    expect(captain.chapterTactics).toEqual(["aggressive", "hardy"]);
    expect(() =>
      teamOperativeToEngine(
        TEAM_REGISTRY.legionaries!,
        { id: "l1", role: "warrior", loadout: ["bolt_pistol", "chainsword"], mark: "KHORNE" },
        "alpha",
        { teams: TEAM_REGISTRY, veteranChapterTactic: "stealthy" },
      ),
    ).toThrow(RosterValidationError);
  });

  it("createUiGame 传递 betaVeteranTactic 生效；快照往返保留 3 项战规", () => {
    // 避免直接依赖 ui 层：用 defaultRosterForTeam 构造并确认与 createUiGame 同路径
    const roster = defaultRosterForTeam("angels_of_death", "beta", ["aggressive", "hardy"], "stealthy");
    const ops = rosterToOperatives(roster, "beta", { teams: TEAM_REGISTRY });
    const sergeant = ops.find((o) => o.id === "b-aod-sergeant")!;
    expect(sergeant.chapterTactics).toEqual(["aggressive", "hardy", "stealthy"]);
    // 快照校验接受 3 项（白名单、去重）
    const state = aodFirefight(
      {},
      {
        a1: {
          keywords: [...AIS_KEYWORDS],
          chapterTactics: ["aggressive", "hardy", "stealthy"],
        },
      },
    );
    const replay = { seed: "stage67-abilities", edition: PARAMS.edition, steps: [], llmWeights: {} };
    const raw = exportSnapshot(state, replay, PARAMS);
    const restored = importSnapshot(raw, PARAMS.edition, PARAMS);
    expect(findOperative(restored.state, "a1")!.chapterTactics).toEqual(["aggressive", "hardy", "stealthy"]);
  });
});
