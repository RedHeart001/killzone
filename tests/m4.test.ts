import { describe, expect, it } from "vitest";
import { runAiGame } from "../src/ai/driver";
import { enumerateCandidates } from "../src/ai/candidates";
import { assertObservationSafe, observe } from "../src/ai/observation";
import { expectedShootDamage, rankActions, scoreAction } from "../src/ai/utility";
import { createOpenPlayGame } from "../src/data/openPlay";
import { legalActions } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { replayGame } from "../src/engine/replay";
import { stateHash } from "../src/engine/canonical";
import type { GameState } from "../src/engine/types";
import { ctx, makeDeployedState } from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

function setup(seed: string) {
  return { seed, alpha: alphaRoster(), beta: betaRoster() };
}

function legalAt(state: GameState) {
  return legalActions(enumerateCandidates(state, KT3_PARAMS), state, ctx);
}

// ---------------------------------------------------------------------------
// 1. M4 验收：50 局 AI 对 AI，有限步内结束，无非法动作，单步决策 < 500ms
// ---------------------------------------------------------------------------

describe("M4 效用评分：AI 对 AI 自动对局（§16）", () => {
  it("50 局全部打到 game_end：无非法/中止动作、步数有界、单步决策 < 500ms", () => {
    let maxCommits = 0;
    let maxDecisionMs = 0;
    let totalCommits = 0;
    for (let i = 0; i < 50; i++) {
      const result = runAiGame(setup(`m4-ai-${i}`));
      expect(result.state.phase, `seed m4-ai-${i}`).toBe("game_end");
      expect(result.state.tp).toBe(KT3_PARAMS.turningPoints);
      expect(result.state.result).not.toBeNull();
      expect(result.commits).toBe(result.replay.steps.length);
      expect(result.commits).toBeLessThan(1500);
      expect(result.fallbacks).toBe(0);
      expect(result.replay.steps.every((s) => s.action !== undefined)).toBe(true);
      maxCommits = Math.max(maxCommits, result.commits);
      maxDecisionMs = Math.max(maxDecisionMs, result.maxDecisionMs);
      totalCommits += result.commits;
    }
    expect(maxCommits).toBeLessThan(1500);
    expect(maxDecisionMs).toBeLessThan(500);
    expect(totalCommits).toBeGreaterThan(0);
  }, 180_000);

  it("N1：关闭行为树/LLM（只留效用评分 + 确定性兜底）仍能完赛", () => {
    const result = runAiGame(setup("m4-n1-off"), { behaviorTree: false });
    expect(result.state.phase).toBe("game_end");
    expect(result.state.result).not.toBeNull();
    expect(result.replay.steps.every((s) => s.action !== undefined)).toBe(true);
    expect(result.steps.some((s) => s.actionKind === "shoot")).toBe(true);
    expect(result.state.casualties.length).toBeGreaterThan(0);
  }, 30_000);

  it("N2：同种子两次运行的动作序列与终局哈希一致，且可整局重放", () => {
    const a = runAiGame(setup("m4-det"));
    const b = runAiGame(setup("m4-det"));
    expect(a.hash).toBe(b.hash);
    expect(a.replay.steps.map((s) => s.action)).toEqual(b.replay.steps.map((s) => s.action));
    expect(stateHash(a.state)).toBe(a.hash);

    const replay = replayGame(a.start, a.replay, KT3_PARAMS);
    expect(stateHash(replay.state)).toBe(a.hash);
    expect(replay.state).toEqual(a.state);
    expect(replay.hashes).toHaveLength(a.commits);
  }, 60_000);
});

// ---------------------------------------------------------------------------
// 2. Observation 边界：敌方 order 与骰点/种子不可见
// ---------------------------------------------------------------------------

describe("M4 Observation：不完全信息边界", () => {
  it("敌方视图不含 order/隐藏台账；不含 seed/rng/骰点；防泄漏断言通过", () => {
    const state = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) =>
        o.id === "b1"
          ? { ...o, order: "engage" as const }
          : o.id === "b2"
            ? { ...o, order: "conceal" as const }
            : o,
      ),
    });
    const legal = legalAt(state);
    const obs = observe(state, "alpha", legal, KT3_PARAMS);
    assertObservationSafe(obs, state);

    expect(obs.myOperatives.map((o) => o.id).sort()).toEqual(["a1", "a2"]);
    expect(obs.enemyOperatives.map((o) => o.id).sort()).toEqual(["b1", "b2"]);
    for (const enemy of obs.enemyOperatives) {
      expect("order" in (enemy as unknown as Record<string, unknown>)).toBe(false);
      expect("actionsUsed" in (enemy as unknown as Record<string, unknown>)).toBe(false);
      expect("weaponsUsed" in (enemy as unknown as Record<string, unknown>)).toBe(false);
    }
    // 两种真实 order 的敌方在观测里得到同一个先验信念
    expect(obs.enemyOrderBelief.b1).toEqual({ engage: 0.5, conceal: 0.5 });
    expect(obs.enemyOrderBelief.b2).toEqual({ engage: 0.5, conceal: 0.5 });

    const raw = JSON.stringify(obs);
    expect(raw).not.toContain(state.rng.seed);
    expect(raw).not.toContain('"seed"');
    expect(raw).not.toContain('"rng"');
    expect(obs.rngCommitment).not.toBe(state.rng.seed);
    expect(obs.rngCommitment).toMatch(/^[0-9a-f]{64}$/);
  });

  it("观察不读取骰点：同一状态下无论 rng.drawn 如何，Observation 与评分不变", () => {
    const base = makeDeployedState({ tp: 1, subPhase: "firefight", activeOperativeId: "a1" });
    const s1: GameState = {
      ...base,
      rng: { seed: base.rng.seed, drawn: 0 },
      operatives: base.operatives.map((o) =>
        o.id === "b1" ? { ...o, position: { x: 6, y: 4 } } : o,
      ),
    };
    const s2: GameState = { ...s1, rng: { seed: s1.rng.seed, drawn: 37 } };
    const obs1 = observe(s1, "alpha", legalAt(s1), KT3_PARAMS);
    const obs2 = observe(s2, "alpha", legalAt(s2), KT3_PARAMS);
    expect(obs1.rngCommitment).toBe(obs2.rngCommitment);
    expect(obs1.enemyOperatives).toEqual(obs2.enemyOperatives);
    const actions1 = legalAt(s1);
    const actions2 = legalAt(s2);
    expect(actions1.map((a) => a.id)).toEqual(actions2.map((a) => a.id));
    expect(rankActions(obs1, actions1).map((r) => [r.action.id, r.score.total])).toEqual(
      rankActions(obs2, actions2).map((r) => [r.action.id, r.score.total]),
    );
  });
});

// ---------------------------------------------------------------------------
// 3. 效用评分项：伤害期望、排序、CP 保留
// ---------------------------------------------------------------------------

describe("M4 效用评分：分数项", () => {
  it("期望伤害 > 0 且高伤害武器优于低伤害武器；有合法射击时排序高于结束激活", () => {
    const state = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) => {
        if (o.id === "a1") return { ...o, position: { x: 4, y: 2 } };
        if (o.id === "a2") return { ...o, position: { x: 20, y: 4 } };
        if (o.id === "b1") return { ...o, position: { x: 10, y: 2 } };
        if (o.id === "b2") return { ...o, position: { x: 26, y: 20 } };
        return o;
      }),
    });
    const legal = legalAt(state);
    const obs = observe(state, "alpha", legal, KT3_PARAMS);
    const a1 = obs.myOperatives.find((o) => o.id === "a1")!;
    const b1 = obs.enemyOperatives.find((o) => o.id === "b1")!;
    const boltgun = a1.weapons.find((w) => w.id === "boltgun")!;
    const dmg = expectedShootDamage(obs, a1, b1, boltgun);
    expect(dmg.toTarget).toBeGreaterThan(0);
    expect(dmg.killChance).toBeGreaterThan(0);

    const shootAction = legal.find((a) => a.kind === "shoot" && a.spec?.kind === "shoot" && a.spec.targetId === "b1");
    const endAction = legal.find((a) => a.kind === "end_activation");
    expect(shootAction).toBeDefined();
    expect(endAction).toBeDefined();
    const shootScore = scoreAction(obs, shootAction!);
    const endScore = scoreAction(obs, endAction!);
    expect(shootScore.damage).toBeGreaterThan(0);
    expect(shootScore.total).toBeGreaterThan(endScore.total);

    const ranked = rankActions(obs, legal);
    expect(["shoot", "fight", "charge", "reposition", "dash", "guard"]).toContain(ranked[0]!.action.kind);
  });

  it("CP 保留价值：TP2 选择 initiative 时，让给对手以拿 +2CP 的评分高于自己拿 +1CP", () => {
    const state = makeDeployedState({
      tp: 2,
      subPhase: "strategy",
      strategyStep: "decide",
      activeOperativeId: null,
      initiative: "alpha",
      initiativeDecider: "alpha",
      activeTeam: null,
    });
    const legal = legalAt(state);
    const obs = observe(state, "alpha", legal, KT3_PARAMS);
    const chooseSelf = legal.find(
      (a) => a.kind === "choose_initiative" && a.spec?.kind === "choose_initiative" && a.spec.chosenTeam === "alpha",
    );
    const chooseOther = legal.find(
      (a) => a.kind === "choose_initiative" && a.spec?.kind === "choose_initiative" && a.spec.chosenTeam === "beta",
    );
    expect(chooseSelf).toBeDefined();
    expect(chooseOther).toBeDefined();
    const selfScore = scoreAction(obs, chooseSelf!);
    const otherScore = scoreAction(obs, chooseOther!);
    expect(otherScore.cp).toBeGreaterThan(selfScore.cp);
    expect(otherScore.total).toBeGreaterThan(selfScore.total);

    const ranked = rankActions(obs, legal);
    expect(ranked[0]!.action.kind).toBe("choose_initiative");
    expect(ranked[0]!.action.spec?.kind === "choose_initiative" && ranked[0]!.action.spec.chosenTeam).toBe("beta");
  });

  it("近战：敌方进入 control range 后 Shoot 被禁，Fight 合法且排序高于结束激活", () => {
    const state = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) => {
        if (o.id === "a1") return { ...o, position: { x: 6, y: 10 } };
        if (o.id === "a2") return { ...o, position: { x: 4, y: 18 } };
        if (o.id === "b1") return { ...o, position: { x: 8.5, y: 10 } };
        if (o.id === "b2") return { ...o, position: { x: 24, y: 20 } };
        return o;
      }),
    });
    const legal = legalAt(state);
    expect(legal.some((a) => a.kind === "shoot")).toBe(false);
    const fightAction = legal.find((a) => a.kind === "fight");
    const endAction = legal.find((a) => a.kind === "end_activation");
    expect(fightAction).toBeDefined();
    expect(endAction).toBeDefined();
    const obs = observe(state, "alpha", legal, KT3_PARAMS);
    const ranked = rankActions(obs, legal);
    expect(ranked[0]!.action.kind).toBe("fight");
    expect(ranked[0]!.score.total).toBeGreaterThan(scoreAction(obs, endAction!).total);
  });

  it("Hot 自伤与 Stun 进入期望：Hot 武器有自伤期望，Stun 命中暴击时计分", () => {
    const state = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) => {
        if (o.id === "a1") {
          const boltgun = o.weapons.find((w) => w.id === "boltgun")!;
          const hotBoltgun = { ...boltgun, rules: [...boltgun.rules, { type: "hot" as const }, { type: "stun" as const }] };
          return { ...o, position: { x: 4, y: 2 }, weapons: o.weapons.map((w) => (w.id === "boltgun" ? hotBoltgun : w)) };
        }
        if (o.id === "a2") return { ...o, position: { x: 20, y: 4 } };
        if (o.id === "b1") return { ...o, position: { x: 10, y: 2 } };
        if (o.id === "b2") return { ...o, position: { x: 26, y: 20 } };
        return o;
      }),
    });
    const legal = legalAt(state);
    const obs = observe(state, "alpha", legal, KT3_PARAMS);
    const a1 = obs.myOperatives.find((o) => o.id === "a1")!;
    const b1 = obs.enemyOperatives.find((o) => o.id === "b1")!;
    const hotBoltgun = a1.weapons.find((w) => w.id === "boltgun")!;
    const exp = expectedShootDamage(obs, a1, b1, hotBoltgun);
    expect(exp.toSelf).toBeCloseTo(1.0, 5); // Hit 3+：失败面 1、2 各造成 2×骰面伤害
    expect(exp.stunChance).toBeGreaterThan(0);
    const shootAction = legal.find(
      (a) => a.kind === "shoot" && a.spec?.kind === "shoot" && a.spec.weaponId === "boltgun" && a.spec.targetId === "b1",
    );
    expect(shootAction).toBeDefined();
    const score = scoreAction(obs, shootAction!);
    expect(score.stun).toBeGreaterThan(0);
    expect(score.damage).toBeLessThan(exp.toTarget); // 已扣除 Hot 自伤
  });

  it("部署/策略阶段走行为树（关闭后退回确定性兜底）；候选经过引擎合法性过滤", () => {
    const initial = createOpenPlayGame({
      seed: "m4-candidates",
      alpha: alphaRoster(),
      beta: betaRoster(),
    });
    expect(legalAt(initial).map((a) => a.kind)).toEqual(["start_deployment"]);
    const result = runAiGame(setup("m4-candidates"));
    expect(result.steps.some((s) => s.source === "behavior_tree")).toBe(true);
    expect(result.steps.some((s) => s.source === "utility")).toBe(true);
    const fallback = runAiGame(setup("m4-candidates"), { behaviorTree: false });
    expect(fallback.steps.some((s) => s.source === "fallback_policy")).toBe(true);
    expect(fallback.steps.some((s) => s.source === "utility")).toBe(true);
  });
});
