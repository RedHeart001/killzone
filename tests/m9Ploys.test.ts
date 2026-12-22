import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createOpenPlayGame } from "../src/data/openPlay";
import { LEGIONARY_PLOYS } from "../src/data/ploys";
import {
  validateTeamDefinition,
  type TeamDefinition,
  type TeamPloy,
} from "../src/data/team";
import { ANGELS_OF_DEATH_TEAM, LEGIONARIES_TEAM } from "../src/data/teams";
import {
  chooseInitiative,
  firefightPloy,
  strategicGambit,
} from "../src/engine/actions";
import { actionFromSpec, checkActionSpec } from "../src/engine/actionSpec";
import { stateHash } from "../src/engine/canonical";
import { resolveFight, resolveShoot, resolveShootSequence } from "../src/engine/combat";
import { cloneState, commit, enterTurningPoint } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay, parse, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot, SnapshotError } from "../src/engine/snapshot";
import type {
  Action,
  GameState,
  Operative,
  ReplayLog,
  Weapon,
} from "../src/engine/types";
import {
  actionSpecOf,
  findTeamPloy,
  legalActionsFor,
  ploysForTeam,
  ployDisplayName,
} from "../src/ui/engineBridge";
import { buildActionBar, describeAction } from "../src/ui/viewModel";
import {
  PARAMS,
  TEST_BOLTGUN,
  TEST_CHAINSWORD,
  ctx,
  makeDeployedState,
} from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

/**
 * Stage 51（§56）：S2 Ploy 框架 + 首批效果。
 *
 * 规则来源：
 * - [LG] p.6–8 Legionaries STRATEGY / FIREFIGHT PLOYS 原文，勘误 [LG] p.10–11；
 * - [LR] p.1：Ploys cost 1CP each；除 Command Re-roll 外每 TP 每种 ploy 限一次；
 * - 引擎不 import 数据层：效果按 ploy id 判定；`firefightPloysUsed` 为条件写入的可选键，
 *   旧状态/冻结回放不含该键，哈希保持不变。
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

function commitOk(state: GameState, action: Action) {
  const result = commit(state, action, ctx);
  if (!result.ok) {
    throw new Error(`动作应合法：${result.reason} / ${result.detail}`);
  }
  return result;
}

function shootState(
  over: Partial<GameState> = {},
  attackerKeywords?: string[],
  targetOver: Partial<Operative> = {},
): GameState {
  const base = makeDeployedState(over);
  return {
    ...base,
    operatives: base.operatives.map((o) => {
      if (o.id === "a1" && attackerKeywords) return { ...o, keywords: [...attackerKeywords] };
      if (o.id === "b1") return { ...o, ...targetOver };
      return o;
    }),
  };
}

function fightState(
  over: Partial<GameState> = {},
  attackerKeywords: string[] = ["LEGIONARY", "CHAOS", "KHORNE"],
  defenderKeywords: string[] = ["LEGIONARY", "CHAOS"],
): GameState {
  const base = makeDeployedState(over);
  return {
    ...base,
    operatives: base.operatives.map((o) => {
      if (o.id === "a1") {
        return { ...o, position: { x: 4, y: 2 }, keywords: [...attackerKeywords] };
      }
      if (o.id === "b1") {
        return { ...o, position: { x: 6, y: 2 }, keywords: [...defenderKeywords] };
      }
      if (o.id === "a2") return { ...o, position: { x: 12, y: 2 } };
      if (o.id === "b2") return { ...o, position: { x: 28, y: 20 } };
      return o;
    }),
  };
}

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

function withFirefightUsed(state: GameState, value: unknown): GameState {
  return {
    ...state,
    firefightPloysUsed: value as GameState["firefightPloysUsed"],
  };
}

describe("Stage 51 ploy 数据模型与校验（§56）", () => {
  it("Legionaries 8 条 ploy：4 Strategy + 4 Firefight，来源/原文/费用完整，已接入效果显式登记", () => {
    expect(LEGIONARY_PLOYS).toHaveLength(8);
    expect(LEGIONARY_PLOYS.filter((p) => p.kind === "strategy").map((p) => p.id)).toEqual([
      "blood_for_the_blood_god",
      "implacable",
      "quicksilver_speed",
      "fickle_fates",
    ]);
    expect(LEGIONARY_PLOYS.filter((p) => p.kind === "firefight").map((p) => p.id)).toEqual([
      "unending_bloodshed",
      "mutability_and_change",
      "malignant_aura",
      "sickening_captivation",
    ]);
    for (const ploy of LEGIONARY_PLOYS) {
      expect(ploy.faction).toBe("legionaries");
      expect(ploy.cpCost).toBe(1);
      expect(ploy.source).toMatch(/^\[LG\] p\./);
      expect(ploy.text.trim().length).toBeGreaterThan(20);
      expect(ploy.phase.trim().length).toBeGreaterThan(0);
      expect(ploy.implemented).toBe(ploy.effects.length > 0);
    }
    expect(LEGIONARY_PLOYS.filter((p) => p.implemented).map((p) => p.id)).toEqual([
      "blood_for_the_blood_god",
      "implacable",
      "quicksilver_speed",
      "fickle_fates",
      "mutability_and_change",
      "sickening_captivation",
    ]);

    expect(LEGIONARIES_TEAM.ploys).toBe(LEGIONARY_PLOYS);
    expect(validateTeamDefinition(LEGIONARIES_TEAM)).toEqual([]);
    expect(validateTeamDefinition(ANGELS_OF_DEATH_TEAM)).toEqual([]);
  });

  it("validateTeamDefinition 拒绝非法 ploy 定义（重复 id、kind、费用与必填字段）", () => {
    const base: TeamPloy = LEGIONARY_PLOYS[0]!;
    const withPloys = (ploys: unknown): string[] =>
      validateTeamDefinition({
        ...LEGIONARIES_TEAM,
        ploys: ploys as TeamDefinition["ploys"],
      });

    expect(withPloys([base, base]).join("\n")).toMatch(/ploid 重复|id 重复/);
    expect(withPloys([{ ...base, id: "" }]).join("\n")).toMatch(/缺少 id/);
    expect(withPloys([{ ...base, name: " " }]).join("\n")).toMatch(/缺少 name/);
    expect(withPloys([{ ...base, kind: "tactic" }]).join("\n")).toMatch(/kind 非法/);
    expect(withPloys([{ ...base, cpCost: 0 }]).join("\n")).toMatch(/cpCost 必须为正整数/);
    expect(withPloys([{ ...base, cpCost: 1.5 }]).join("\n")).toMatch(/cpCost 必须为正整数/);
    expect(withPloys([{ ...base, phase: "" }]).join("\n")).toMatch(/缺少 phase/);
    expect(withPloys([{ ...base, text: "" }]).join("\n")).toMatch(/缺少 text/);
    expect(withPloys([{ ...base, source: "" }]).join("\n")).toMatch(/缺少 source/);
    expect(withPloys([{ ...base, implemented: "yes" }]).join("\n")).toMatch(
      /implemented 必须为布尔值/,
    );
    expect(withPloys([{ ...base, effects: [""] }]).join("\n")).toMatch(/effects 含空值/);
    expect(withPloys("not-array").join("\n")).toMatch(/ploys 必须为数组/);
    expect(withPloys([null]).join("\n")).toMatch(/不是对象/);
  });
});

describe("Stage 51 Fickle Fates 第一段（§56，[LG] p.7, p.11）", () => {
  const readyPloyState = () =>
    shootState({ gambitsUsed: { alpha: ["fickle_fates"], beta: [] } });

  it("友方 LEGIONARY 射击 ready 敌方：远程武器获得 Balanced（多掷 1 颗失败骰）", () => {
    const state = readyPloyState();
    const result = resolveShoot(
      state,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 3, 3, 3], [3], [1, 1, 1]),
    );
    expect(result.primary.attack.rolledValues).toEqual([1, 3, 3, 3, 3]);
    expect(result.primary.attack.normals).toBe(4);
    expect(result.primary.totalDamageToTarget).toBe(12);
    expect(state.operatives.find((o) => o.id === "b1")!.woundsCurrent).toBe(2);
  });

  it("未使用 ploy 时不改变骰面/伤害：同一组初始骰面只得到 3 个 normal", () => {
    const state = shootState();
    const result = resolveShootSequence(
      state,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 3, 3, 3], [1, 1, 1]),
    );
    expect(result.attack.rolledValues).toEqual([1, 3, 3, 3]);
    expect(result.attack.normals).toBe(3);
    expect(result.totalDamageToTarget).toBe(9);
  });

  it("目标不是 ready（expended）时不触发 Balanced", () => {
    const state = shootState(
      { gambitsUsed: { alpha: ["fickle_fates"], beta: [] } },
      undefined,
      { activationState: "expended" },
    );
    const result = resolveShootSequence(
      state,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 3, 3, 3], [1, 1, 1]),
    );
    expect(result.attack.rolledValues).toEqual([1, 3, 3, 3]);
    expect(result.attack.normals).toBe(3);
    expect(result.totalDamageToTarget).toBe(9);
  });

  it("仅限友方 LEGIONARY：非 LEGIONARY 或敌方使用时不生效", () => {
    const nonLegionary = shootState(
      { gambitsUsed: { alpha: ["fickle_fates"], beta: [] } },
      ["CHAOS", "HERETIC ASTARTES"],
    );
    const r1 = resolveShootSequence(
      nonLegionary,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 3, 3, 3], [1, 1, 1]),
    );
    expect(r1.attack.normals).toBe(3);
    expect(r1.totalDamageToTarget).toBe(9);

    const enemyUsed = shootState({
      gambitsUsed: { alpha: [], beta: ["fickle_fates"] },
    });
    const r2 = resolveShootSequence(
      enemyUsed,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 3, 3, 3], [1, 1, 1]),
    );
    expect(r2.attack.normals).toBe(3);
    expect(r2.totalDamageToTarget).toBe(9);
  });

  it("武器已有 Balanced（如 reaper chaincannon）时改为拥有 Relentless，且不改武器数据", () => {
    const balancedWeapon: Weapon = {
      ...TEST_BOLTGUN,
      rules: [{ type: "balanced" }],
    };
    const withPloy = shootState({
      gambitsUsed: { alpha: ["fickle_fates"], beta: [] },
    });
    const r1 = resolveShootSequence(
      withPloy,
      "a1",
      "b1",
      balancedWeapon,
      PARAMS,
      scripted([1, 2, 3, 3], [3, 3], [1, 1, 1]),
    );
    expect(r1.attack.rolledValues).toEqual([1, 2, 3, 3, 3, 3]);
    expect(r1.attack.normals).toBe(4);
    expect(r1.totalDamageToTarget).toBe(12);
    expect(balancedWeapon.rules).toEqual([{ type: "balanced" }]);

    const withoutPloy = shootState();
    const r2 = resolveShootSequence(
      withoutPloy,
      "a1",
      "b1",
      balancedWeapon,
      PARAMS,
      scripted([1, 2, 3, 3], [3], [1, 1, 1]),
    );
    expect(r2.attack.rolledValues).toEqual([1, 2, 3, 3, 3]);
    expect(r2.attack.normals).toBe(3);
    expect(r2.totalDamageToTarget).toBe(9);
    expect(balancedWeapon.rules).toEqual([{ type: "balanced" }]);
  });
});

describe("Stage 51 Blood for the Blood God 第二段（§56，[LG] p.6, p.11）", () => {
  const withPloy = () =>
    fightState({ gambitsUsed: { alpha: ["blood_for_the_blood_god"], beta: [] } });

  it("友方 LEGIONARY KHORNE 近战两值 Dmg +1：Severe 下 crit 6 / normal 5，击倒所需 strike 减少", () => {
    // KHORNE 近战 Severe（Stage 55，[LG] p.4）把全 normal 骰中的一枚转成 critical：
    // 攻击骰为 1 critical + 4 normal。测试目标设为 15 伤口，以验证 +1 伤害减少所需 strike 数。
    const withWounds = (s: GameState): GameState => ({
      ...s,
      operatives: s.operatives.map((o) =>
        o.id === "b1" ? { ...o, woundsMax: 15, woundsCurrent: 15 } : o,
      ),
    });
    const state = withWounds(withPloy());
    const result = resolveFight(
      state,
      "a1",
      "b1",
      TEST_CHAINSWORD,
      WEAK_BLADE,
      PARAMS,
      scripted([3, 3, 3, 3, 3], [1]),
    );
    const strikes = result.log.filter((entry) => entry.action === "strike");
    // 基础 4/5，+1 后 normal 5 / critical 6；6+5+5 = 16 ≥ 15，3 次 strike 击倒。
    expect(strikes.map((entry) => (entry.action === "strike" ? entry.damage : 0))).toEqual([
      6, 5, 5,
    ]);
    expect(result.damageToDefender).toBe(16);
    expect(result.incapacitated.map((o) => o.id)).toEqual(["b1"]);

    const plain = resolveFight(
      withWounds(fightState()),
      "a1",
      "b1",
      TEST_CHAINSWORD,
      WEAK_BLADE,
      PARAMS,
      scripted([3, 3, 3, 3, 3], [1]),
    );
    const plainStrikes = plain.log.filter((entry) => entry.action === "strike");
    // 无 ploy：normal 4 / critical 5；5+4+4+4 = 17 ≥ 15，需要 4 次 strike。
    expect(plainStrikes.map((entry) => (entry.action === "strike" ? entry.damage : 0))).toEqual([
      5, 4, 4, 4,
    ]);
    expect(plain.damageToDefender).toBe(17);
  });

  it("两值上限均为 7：6/7 → 7/7，且 critical 不变成 8", () => {
    const capBlade: Weapon = {
      id: "cap_blade",
      name: "Cap blade",
      kind: "melee",
      atk: 2,
      hit: 3,
      dmgNormal: 6,
      dmgCrit: 7,
      rangeIn: null,
      rules: [],
    };
    const result = resolveFight(
      withPloy(),
      "a1",
      "b1",
      capBlade,
      WEAK_BLADE,
      PARAMS,
      scripted([3, 6], [1]),
    );
    const strikes = result.log.filter((entry) => entry.action === "strike");
    expect(
      strikes.map((entry) =>
        entry.action === "strike" ? `${entry.die}:${entry.damage}` : "",
      ),
    ).toEqual(["critical:7", "normal:7"]);
    expect(result.damageToDefender).toBe(14);
    expect(result.incapacitated.map((o) => o.id)).toEqual(["b1"]);

    const plain = resolveFight(
      fightState(),
      "a1",
      "b1",
      capBlade,
      WEAK_BLADE,
      PARAMS,
      scripted([3, 6], [1]),
    );
    expect(plain.damageToDefender).toBe(13);
    expect(plain.incapacitated).toEqual([]);
    expect(plain.log.filter((entry) => entry.action === "strike")).toHaveLength(2);
  });

  it("第二段排除非 KHORNE 或非 LEGIONARY；敌方 KHORNE 不因己方使用该 ploy 获得加成（首 strike 加成见 §58）", () => {
    // Stage 53（§58）：非 KHORNE 的 LEGIONARY 攻击方另有首 strike +1，因此第一组期望为 [5,4,4,4]。
    const cases: { keywords: string[]; damages: number[]; total: number }[] = [
      { keywords: ["LEGIONARY", "CHAOS"], damages: [5, 4, 4, 4], total: 17 },
      { keywords: ["KHORNE", "CHAOS"], damages: [4, 4, 4, 4], total: 16 },
    ];
    for (const c of cases) {
      const result = resolveFight(
        fightState({ gambitsUsed: { alpha: ["blood_for_the_blood_god"], beta: [] } }, c.keywords),
        "a1",
        "b1",
        TEST_CHAINSWORD,
        WEAK_BLADE,
        PARAMS,
        scripted([3, 3, 3, 3, 3], [1]),
      );
      const strikes = result.log.filter((entry) => entry.action === "strike");
      expect(strikes.map((entry) => (entry.action === "strike" ? entry.damage : 0))).toEqual(
        c.damages,
      );
      expect(result.damageToDefender).toBe(c.total);
    }

    const enemyKhorne = fightState(
      { gambitsUsed: { alpha: ["blood_for_the_blood_god"], beta: [] } },
      ["LEGIONARY", "CHAOS"],
      ["LEGIONARY", "CHAOS", "KHORNE"],
    );
    const result = resolveFight(
      enemyKhorne,
      "b1",
      "a1",
      TEST_CHAINSWORD,
      WEAK_BLADE,
      PARAMS,
      scripted([3, 3, 3, 3, 3], [1]),
    );
    // 敌方 KHORNE 仅按自己的 Mark 被动获得 Severe（critical 5 / normal 4，[LG] p.4），
    // 不因 alpha 使用 BLOOD FOR THE BLOOD GOD 而 +1（normal 应为 4 而非 5）。
    expect(result.damageToDefender).toBe(17);
    const strikes = result.log.filter((entry) => entry.action === "strike");
    expect(strikes.map((entry) => (entry.action === "strike" ? entry.damage : 0))).toEqual([
      5, 4, 4, 4,
    ]);
  });
});

describe("Stage 51 Strategy / Firefight ploy 框架（§56）", () => {
  const STRATEGY_PLOYS = LEGIONARY_PLOYS.filter((p) => p.kind === "strategy").map((p) => p.id);
  const FIREFIGHT_PLOYS = LEGIONARY_PLOYS.filter((p) => p.kind === "firefight").map((p) => p.id);

  function strategyState(over: Partial<GameState> = {}): GameState {
    return makeDeployedState({
      subPhase: "strategy",
      strategyStep: "gambits",
      activeOperativeId: null,
      activeTeam: "alpha",
      initiative: "beta",
      initiativeDecider: null,
      cp: { alpha: 2, beta: 2 },
      ...over,
    });
  }

  it("Strategy gambit 轮次：合法动作补入 4 个策略 ploy，commit 后扣 CP、记台账并衔接 Fickle Fates", () => {
    const state = strategyState();
    const legal = legalActionsFor(state, KT3_PARAMS);
    expect(legal.filter((a) => a.kind === "pass_gambit")).toHaveLength(1);
    expect(legal.filter((a) => a.kind === "firefight_ploy")).toHaveLength(0);
    const gambits = legal.filter((a) => a.kind === "strategic_gambit");
    expect(
      gambits
        .map((a) => {
          const spec = actionSpecOf(a);
          return spec?.kind === "strategic_gambit" ? spec.ployId : "";
        })
        .sort(),
    ).toEqual([...STRATEGY_PLOYS].sort());

    const played = commitOk(state, strategicGambit("alpha", "fickle_fates", KT3_PARAMS));
    expect(played.state.cp.alpha).toBe(1);
    expect(played.state.gambitsUsed).toEqual({ alpha: ["fickle_fates"], beta: [] });
    expect(played.state.activeTeam).toBe("beta");
    expect(played.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "strategic_gambit" },
    ]);
    expect(played.step.actionKind).toBe("strategic_gambit");

    // 使用后轮到对方（beta）：合法策略 ploy 为 beta 的全部 4 条，alpha 的动作不再出现
    const afterLegal = legalActionsFor(played.state, KT3_PARAMS);
    const afterGambits = afterLegal.filter((a) => a.kind === "strategic_gambit");
    expect(afterGambits).toHaveLength(STRATEGY_PLOYS.length);
    expect(afterGambits.every((a) => a.actorId === "beta")).toBe(true);

    // 端到端：本 TP 的 Fickle Fates 立即对 a1 射击 ready 的 b1 生效（Balanced）
    const shot = resolveShootSequence(
      played.state,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 3, 3, 3], [3], [1, 1, 1]),
    );
    expect(shot.attack.normals).toBe(4);
    expect(shot.totalDamageToTarget).toBe(12);
  });

  it("Strategy 轮次：已用或 CP 不足的策略 ploy 不出现在 legalActionsFor；错误子阶段被闸门拒绝", () => {
    const used = strategyState({ gambitsUsed: { alpha: ["fickle_fates"], beta: [] } });
    expect(legalActionsFor(used, KT3_PARAMS).filter((a) => a.kind === "strategic_gambit")).toHaveLength(
      STRATEGY_PLOYS.length - 1,
    );

    const noCp = strategyState({ cp: { alpha: 0, beta: 2 } });
    expect(legalActionsFor(noCp, KT3_PARAMS).filter((a) => a.kind === "strategic_gambit")).toHaveLength(
      0,
    );
    const rejected = commit(noCp, strategicGambit("alpha", "fickle_fates", KT3_PARAMS), ctx);
    expect(rejected).toMatchObject({ ok: false, reason: "illegal" });
    if (!rejected.ok) expect(rejected.hash).toBe(stateHash(noCp));
    expect(noCp.cp.alpha).toBe(0);
    expect(noCp.gambitsUsed.alpha).toEqual([]);

    const firefight = makeDeployedState({ cp: { alpha: 2, beta: 2 } });
    expect(legalActionsFor(firefight, KT3_PARAMS).some((a) => a.kind === "strategic_gambit")).toBe(
      false,
    );
    expect(commit(firefight, strategicGambit("alpha", "fickle_fates", KT3_PARAMS), ctx)).toMatchObject(
      { ok: false, reason: "illegal" },
    );
  });

  it("Firefight ploy：仅 Firefight 子阶段可提交，扣 1CP、记台账、每 TP 每种限一次且双方独立", () => {
    const initial = makeDeployedState({ cp: { alpha: 3, beta: 3 } });
    const first = commitOk(initial, firefightPloy("alpha", "unending_bloodshed", KT3_PARAMS));
    expect(first.state.cp).toEqual({ alpha: 2, beta: 3 });
    expect(first.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "firefight_ploy" },
    ]);
    expect(first.state.firefightPloysUsed).toEqual({
      alpha: ["unending_bloodshed"],
      beta: [],
    });
    expect(first.step.actionKind).toBe("firefight_ploy");
    expect(first.step.action).toMatchObject({
      kind: "firefight_ploy",
      actorId: "alpha",
      ployId: "unending_bloodshed",
    });
    // 原状态不可变；旧状态不含可选键
    expect("firefightPloysUsed" in initial).toBe(false);
    expect(initial.firefightPloysUsed).toBeUndefined();
    expect(stateHash(first.state)).not.toBe(stateHash(initial));

    // 同一方同一 TP 再次使用同一 ploy 被拒，状态/CP 不变
    const again = commit(first.state, firefightPloy("alpha", "unending_bloodshed", KT3_PARAMS), ctx);
    expect(again).toMatchObject({ ok: false, reason: "illegal" });
    if (!again.ok) expect(again.hash).toBe(stateHash(first.state));

    // 同一方可以使用另一个 firefight ploy
    const second = commitOk(first.state, firefightPloy("alpha", "malignant_aura", KT3_PARAMS));
    expect(second.state.cp.alpha).toBe(1);
    expect(second.state.firefightPloysUsed).toEqual({
      alpha: ["unending_bloodshed", "malignant_aura"],
      beta: [],
    });

    // 对方使用同一 ploy 独立计次（不因 alpha 用过而被拒）
    const beta = commitOk(second.state, firefightPloy("beta", "unending_bloodshed", KT3_PARAMS));
    expect(beta.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(beta.state.firefightPloysUsed).toEqual({
      alpha: ["unending_bloodshed", "malignant_aura"],
      beta: ["unending_bloodshed"],
    });
  });

  it("Firefight 子阶段：legalActionsFor 列出双方未用的框架 firefight ploy（2+2），CP/已用/阶段过滤", () => {
    // Stage 54 起 Mutability and Change / Sickening Captivation 按触发窗口与关键词收窄；
    // 默认夹具 a1 不带 TZEENTCH / SLAANESH，仅剩两条仍在框架占位放行的 ploy。
    const FRAMEWORK_PLOYS = ["unending_bloodshed", "malignant_aura"];
    const state = makeDeployedState({ cp: { alpha: 2, beta: 2 } });
    const legal = legalActionsFor(state, KT3_PARAMS);
    const fire = legal.filter((a) => a.kind === "firefight_ploy");
    expect(fire).toHaveLength(FRAMEWORK_PLOYS.length * 2);
    expect(new Set(fire.map((a) => a.actorId))).toEqual(new Set(["alpha", "beta"]));
    for (const team of ["alpha", "beta"]) {
      expect(
        fire
          .filter((a) => a.actorId === team)
          .map((a) => {
            const spec = actionSpecOf(a);
            return spec?.kind === "firefight_ploy" ? spec.ployId : "";
          })
          .sort(),
      ).toEqual([...FRAMEWORK_PLOYS].sort());
    }

    const noCpAlpha = makeDeployedState({ cp: { alpha: 0, beta: 2 } });
    const limited = legalActionsFor(noCpAlpha, KT3_PARAMS).filter(
      (a) => a.kind === "firefight_ploy",
    );
    expect(limited.filter((a) => a.actorId === "alpha")).toHaveLength(0);
    expect(limited.filter((a) => a.actorId === "beta")).toHaveLength(FRAMEWORK_PLOYS.length);
    const rejected = commit(noCpAlpha, firefightPloy("alpha", "unending_bloodshed", KT3_PARAMS), ctx);
    expect(rejected).toMatchObject({ ok: false, reason: "illegal" });
    if (!rejected.ok) expect(rejected.hash).toBe(stateHash(noCpAlpha));

    const usedBeta = makeDeployedState({
      cp: { alpha: 2, beta: 2 },
      firefightPloysUsed: { alpha: [], beta: ["unending_bloodshed"] },
    });
    const fireUsed = legalActionsFor(usedBeta, KT3_PARAMS).filter(
      (a) => a.kind === "firefight_ploy",
    );
    expect(fireUsed.filter((a) => a.actorId === "alpha")).toHaveLength(FRAMEWORK_PLOYS.length);
    expect(fireUsed.filter((a) => a.actorId === "beta")).toHaveLength(
      FRAMEWORK_PLOYS.length - 1,
    );

    // Strategy 轮次不可使用 firefight_ploy；反之 Firefight 子阶段不可使用 strategic_gambit
    const strategy = strategyState();
    expect(
      commit(strategy, firefightPloy("alpha", "unending_bloodshed", KT3_PARAMS), ctx),
    ).toMatchObject({ ok: false, reason: "illegal" });
    expect(legalActionsFor(strategy, KT3_PARAMS).some((a) => a.kind === "firefight_ploy")).toBe(false);
  });

  it("每 TP 重置：enterTurningPoint 与 chooseInitiative 的 Ready step 仅在键存在时清除记录", () => {
    const usedState = commitOk(
      makeDeployedState({ cp: { alpha: 2, beta: 2 } }),
      firefightPloy("alpha", "unending_bloodshed", KT3_PARAMS),
    ).state;
    expect(usedState.firefightPloysUsed).toEqual({
      alpha: ["unending_bloodshed"],
      beta: [],
    });

    const nextTp = cloneState(usedState);
    enterTurningPoint(nextTp, 2);
    expect("firefightPloysUsed" in nextTp).toBe(false);
    expect(nextTp.gambitsUsed).toEqual({ alpha: [], beta: [] });

    // 旧状态本来不含可选键，重置后也不凭空写键
    const legacy = makeDeployedState();
    const legacyNext = cloneState(legacy);
    enterTurningPoint(legacyNext, 2);
    expect("firefightPloysUsed" in legacyNext).toBe(false);

    // chooseInitiative 的 Ready step 同样清除（TP2 策略阶段 decide → gambits）
    const decide = {
      ...cloneState(usedState),
      tp: 2,
      subPhase: "strategy" as const,
      strategyStep: "decide" as const,
      initiativeDecider: "alpha",
      initiative: "beta",
      activeTeam: "alpha",
      activeOperativeId: null,
    };
    const chosen = commitOk(decide, chooseInitiative("alpha", "beta", KT3_PARAMS));
    expect("firefightPloysUsed" in chosen.state).toBe(false);
    expect(chosen.state.gambitsUsed).toEqual({ alpha: [], beta: [] });
    expect(chosen.state.strategyStep).toBe("gambits");

    const legacyDecide = {
      ...makeDeployedState(),
      tp: 2,
      subPhase: "strategy" as const,
      strategyStep: "decide" as const,
      initiativeDecider: "alpha",
      initiative: "beta",
      activeTeam: "alpha",
      activeOperativeId: null,
    };
    const legacyChosen = commitOk(legacyDecide, chooseInitiative("alpha", "beta", KT3_PARAMS));
    expect("firefightPloysUsed" in legacyChosen.state).toBe(false);
  });

  it("ActionSpec 与快照：firefight_ploy 可重建/重放，可选字段往返，非法形状被拒", () => {
    const spec = {
      id: "fp",
      kind: "firefight_ploy",
      actorId: "alpha",
      ployId: "unending_bloodshed",
    };
    const checked = checkActionSpec(spec);
    expect(checked.ok).toBe(true);
    expect(checkActionSpec({ id: "fp", kind: "firefight_ploy", actorId: "alpha" }).ok).toBe(false);
    expect(
      checkActionSpec({ id: "fp", kind: "firefight_ploy", actorId: "alpha", ployId: "  " }).ok,
    ).toBe(false);
    const rebuilt = actionFromSpec(spec, KT3_PARAMS);
    expect(rebuilt.kind).toBe("firefight_ploy");
    expect(rebuilt.actorId).toBe("alpha");
    expect(rebuilt.cpReason).toBe("firefight_ploy");
    expect(rebuilt.cost).toEqual({ ap: 0, cp: KT3_PARAMS.ployCostCp });

    const initial = makeDeployedState({
      rng: { seed: "m9-ploys-snapshot", drawn: 0 },
      cp: { alpha: 2, beta: 2 },
    });
    const played = commitOk(initial, firefightPloy("alpha", "unending_bloodshed", KT3_PARAMS));
    const replay: ReplayLog = createReplay(initial.rng.seed, initial.edition);
    appendStep(replay, played.step);
    const raw = exportSnapshot(played.state, replay, KT3_PARAMS);
    const restored = importSnapshot(raw, KT3_PARAMS.edition, KT3_PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(played.state));
    expect(restored.state.firefightPloysUsed).toEqual({
      alpha: ["unending_bloodshed"],
      beta: [],
    });
    expect(restored.replay.steps).toHaveLength(1);
    expect(restored.replay.steps[0]!.action).toMatchObject({
      kind: "firefight_ploy",
      actorId: "alpha",
      ployId: "unending_bloodshed",
    });
    const replayed = replayGame(initial, restored.replay, KT3_PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(restored.state));

    const badMissing = withFirefightUsed(played.state, { alpha: ["unending_bloodshed"] });
    expect(() => exportSnapshot(badMissing, replay, KT3_PARAMS)).toThrow(SnapshotError);
    expect(() => exportSnapshot(badMissing, replay, KT3_PARAMS)).toThrow(
      /state\.firefightPloysUsed.*beta/,
    );
    const badExtra = withFirefightUsed(played.state, {
      alpha: [],
      beta: [],
      gamma: [],
    });
    expect(() => exportSnapshot(badExtra, replay, KT3_PARAMS)).toThrow(/未知阵营 gamma/);
    const badType = withFirefightUsed(played.state, { alpha: "x", beta: [] });
    expect(() => exportSnapshot(badType, replay, KT3_PARAMS)).toThrow(/firefightPloysUsed/);
    const badEntry = withFirefightUsed(played.state, { alpha: [1], beta: [] });
    expect(() => exportSnapshot(badEntry, replay, KT3_PARAMS)).toThrow(SnapshotError);
  });
});

describe("Stage 51 桥接与视图派生（§56）", () => {
  it("ploysForTeam / findTeamPloy / ployDisplayName：Legionaries 8 条，未接入效果显式标注，未知回落 id", () => {
    expect(ploysForTeam("legionaries")).toHaveLength(LEGIONARY_PLOYS.length);
    expect(ploysForTeam("angels_of_death")).toEqual([]);
    expect(findTeamPloy("legionaries", "fickle_fates")?.name).toBe("FICKLE FATES");
    expect(findTeamPloy("legionaries", "unknown")).toBeNull();
    expect(findTeamPloy("unknown", "fickle_fates")).toBeNull();
    expect(ployDisplayName("legionaries", "fickle_fates")).toBe("FICKLE FATES");
    expect(ployDisplayName("legionaries", "implacable")).toBe("IMPLACABLE");
    expect(ployDisplayName("legionaries", "unending_bloodshed")).toContain("效果未接入");
    expect(ployDisplayName("legionaries", "gambit-demo")).toBe("gambit-demo");
  });

  it("Strategy 动作栏：使用 Ploy 分组、官方名与参数成本，4 条 Strategy 均已接入无未接入标注", () => {
    const state = makeDeployedState({
      subPhase: "strategy",
      strategyStep: "gambits",
      activeOperativeId: null,
      activeTeam: "alpha",
      initiative: "beta",
      initiativeDecider: null,
      cp: { alpha: 2, beta: 2 },
    });
    const legal = legalActionsFor(state, KT3_PARAMS);
    const bar = buildActionBar(state, KT3_PARAMS, legal, null, null);
    expect(bar.sections.find((s) => s.id === "flow")?.hint).toContain("连续双方 Pass");
    expect(bar.sections.find((s) => s.id === "flow")?.hint).toContain(
      `${KT3_PARAMS.ployCostCp}CP`,
    );
    const ploySection = bar.sections.find((s) => s.id === "ploy")!;
    expect(ploySection.title).toBe("使用 Ploy");
    expect(ploySection.hint).toContain(`${KT3_PARAMS.ployCostCp}CP`);
    expect(ploySection.options).toHaveLength(4);
    expect(ploySection.options.every((o) => o.kind === "strategic_gambit")).toBe(true);
    expect(ploySection.options.every((o) => o.costText === `${KT3_PARAMS.ployCostCp}CP`)).toBe(
      true,
    );
    const findOption = (ployId: string) =>
      ploySection.options.find((o) => {
        const spec = actionSpecOf(o.action);
        return spec?.kind === "strategic_gambit" && spec.ployId === ployId;
      });
    expect(findOption("fickle_fates")?.label).toContain("FICKLE FATES");
    expect(findOption("implacable")?.label).toContain("IMPLACABLE");
    expect(findOption("implacable")?.label).not.toContain("效果未接入");
    expect(ploySection.options.some((o) => o.label.includes("效果未接入"))).toBe(false);
  });

  it("Firefight 动作栏与 describeAction：双方火拼 ploy 按参数成本展示；Strategy 轮次提示不含 Firefight 动作", () => {
    const state = makeDeployedState({ cp: { alpha: 2, beta: 2 } });
    const legal = legalActionsFor(state, KT3_PARAMS);
    const fire = legal.filter((a) => a.kind === "firefight_ploy");
    const sample = fire.find((a) => {
      const spec = actionSpecOf(a);
      return a.actorId === "alpha" && spec?.kind === "firefight_ploy" && spec.ployId === "unending_bloodshed";
    })!;
    expect(sample).toBeDefined();
    const label = describeAction(sample, state, KT3_PARAMS);
    expect(label).toContain("Alpha 使用火拼诡计");
    expect(label).toContain("UNENDING BLOODSHED");
    expect(label).toContain("效果未接入");

    const bar = buildActionBar(state, KT3_PARAMS, legal, null, null);
    const ploySection = bar.sections.find((s) => s.id === "ploy")!;
    expect(ploySection.hint).toContain("Firefight ploy");
    // 默认夹具仅两条框架占位 ploy 可在双方行动（Stage 54 收窄后的合法集见 §59 测试）
    expect(ploySection.options).toHaveLength(4);
    expect(ploySection.options.every((o) => o.kind === "firefight_ploy")).toBe(true);
    expect(ploySection.options.every((o) => o.costText === `${KT3_PARAMS.ployCostCp}CP`)).toBe(
      true,
    );
  });
});

describe("Stage 51 旧回放回归（§56）", () => {
  it("冻结 133 步旧回放终局哈希保持不变（可选键不写旧状态）", () => {
    const fixture = JSON.parse(
      readFileSync(new URL("./fixtures/legacy-open-play-replay.json", import.meta.url), "utf8"),
    ) as { seed: string; log: ReplayLog };
    const initial = createOpenPlayGame({
      seed: fixture.seed,
      alpha: alphaRoster(),
      beta: betaRoster(),
      baseRadiusIn: 1,
    });
    const log = parse(JSON.stringify(fixture.log), KT3_PARAMS.edition);
    const first = replayGame(initial, log, KT3_PARAMS);
    expect(first.steps).toHaveLength(133);
    expect(first.state.phase).toBe("game_end");
    expect(first.state.tp).toBe(4);
    expect(stateHash(first.state)).toBe(
      "2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32",
    );
  });
});
