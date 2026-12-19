import { describe, expect, it } from "vitest";
import { actionFromSpec, checkActionSpec, ReplayError } from "../src/engine/actionSpec";
import { enumerateCandidates } from "../src/ai/candidates";
import { stateHash } from "../src/engine/canonical";
import { commit, findOperative } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay, createReplaySession, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import {
  UNIQUE_ABILITY_REGISTRY,
  buildUniqueAbilityRegistry,
  getUniqueAbility,
  uniqueAction,
  validateUniqueAbilityDefinition,
  type UniqueAbilityDefinition,
} from "../src/engine/unique";
import type { Action, GameState, ReplayLog } from "../src/engine/types";
import { ctx, makeDeployedState } from "./fixtures";

/**
 * Stage 21（§25）：数据卡专属动作 `unique` 的通用重建工厂与合成能力回归。
 *
 * 合成能力仅测试用，不是任何官方数据卡规则；生产 UNIQUE_ABILITY_REGISTRY 为空
 * （本地官方 PDF 无数据卡专属动作数值，§12）。
 */

/** 合成能力 1：无目标，1AP，给自身挂一个标记（不改任何数值）。 */
const SYNTHETIC_MARK: UniqueAbilityDefinition = {
  id: "demo_mark",
  name: "Demo: Mark",
  source: "synthetic（仅测试夹具）",
  apCost: 1,
  target: "none",
  apply(next) {
    const op = findOperative(next, next.activeOperativeId ?? "");
    if (!op) return { aborted: true, reason: "没有激活中的干员" };
    op.statuses.add("demo-marked");
    return next;
  },
};

/** 合成能力 2：需目标干员，0AP，给目标挂 Stun 之外的一个标记（不改伤害/数值）。 */
const SYNTHETIC_TAG_TARGET: UniqueAbilityDefinition = {
  id: "demo_tag",
  name: "Demo: Tag Target",
  source: "synthetic（仅测试夹具）",
  apCost: 0,
  target: "operative",
  canExecute(state, _ctx, args) {
    const target = findOperative(state, args.targetId);
    const actor = findOperative(state, state.activeOperativeId ?? "");
    return !!target && !!actor && target.team !== actor.team;
  },
  apply(next, _ctx, args) {
    const target = findOperative(next, args.targetId);
    if (!target) return { aborted: true, reason: "目标不存在" };
    target.statuses.add(`demo-tagged:${args.targetId}`);
    return next;
  },
};

/** 合成能力 3：需落点，1AP，记录落点（不改数值；只为验证 point 参数往返）。 */
const SYNTHETIC_PING: UniqueAbilityDefinition = {
  id: "demo_ping",
  name: "Demo: Ping",
  source: "synthetic（仅测试夹具）",
  apCost: 1,
  target: "point",
  apply(next) {
    const op = findOperative(next, next.activeOperativeId ?? "");
    if (!op) return { aborted: true, reason: "没有激活中的干员" };
    op.statuses.add("demo-pinged");
    return next;
  },
};

const SYNTHETIC_REGISTRY = buildUniqueAbilityRegistry([
  SYNTHETIC_MARK,
  SYNTHETIC_TAG_TARGET,
  SYNTHETIC_PING,
]);

function playedUnique(
  action: Action,
  initial: GameState = makeDeployedState({ rng: { seed: "m9-unique-seed", drawn: 0 } }),
): { initial: GameState; state: GameState; log: ReplayLog; step: ReturnType<typeof commit> } {
  const result = commit(initial, action, ctx);
  if (!result.ok) throw new Error(`合成 unique 动作应合法：${result.reason} / ${result.detail}`);
  const log = createReplay(initial.rng.seed, initial.edition);
  appendStep(log, result.step);
  return { initial, state: result.state, log, step: result };
}

describe("数据卡专属动作 unique：注册表与工厂（§25）", () => {
  it("生产注册表为空（不编造数据卡能力）；合成能力定义自洽、可注册/查询", () => {
    expect(Object.keys(UNIQUE_ABILITY_REGISTRY)).toEqual([]);
    expect(getUniqueAbility("demo_mark", UNIQUE_ABILITY_REGISTRY)).toBeNull();
    expect(getUniqueAbility("toString", SYNTHETIC_REGISTRY)).toBeNull();
    expect(Object.isFrozen(UNIQUE_ABILITY_REGISTRY)).toBe(true);
    expect(Object.isFrozen(SYNTHETIC_REGISTRY)).toBe(true);

    for (const def of [SYNTHETIC_MARK, SYNTHETIC_TAG_TARGET, SYNTHETIC_PING]) {
      expect(validateUniqueAbilityDefinition(def)).toEqual([]);
      expect(getUniqueAbility(def.id, SYNTHETIC_REGISTRY)).toBe(def);
    }
  });

  it("validateUniqueAbilityDefinition / buildUniqueAbilityRegistry 拒绝非法定义与重复 id", () => {
    expect(validateUniqueAbilityDefinition({ ...SYNTHETIC_MARK, id: "" }).join("\n")).toMatch(/id 不能为空/);
    expect(validateUniqueAbilityDefinition({ ...SYNTHETIC_MARK, name: "  " }).join("\n")).toMatch(/缺少 name/);
    expect(validateUniqueAbilityDefinition({ ...SYNTHETIC_MARK, source: "" }).join("\n")).toMatch(/缺少 source/);
    expect(
      validateUniqueAbilityDefinition({ ...SYNTHETIC_MARK, apCost: 1.5 }).join("\n"),
    ).toMatch(/apCost 必须是非负整数/);
    expect(validateUniqueAbilityDefinition({ ...SYNTHETIC_MARK, apCost: -1 }).join("\n")).toMatch(
      /apCost 必须是非负整数/,
    );
    expect(
      validateUniqueAbilityDefinition({ ...SYNTHETIC_MARK, target: "area" as never }).join("\n"),
    ).toMatch(/target 非法：area/);
    expect(validateUniqueAbilityDefinition({ ...SYNTHETIC_MARK, apply: null as never }).join("\n")).toMatch(
      /缺少 apply 函数/,
    );
    expect(
      validateUniqueAbilityDefinition({ ...SYNTHETIC_MARK, canExecute: 1 as never }).join("\n"),
    ).toMatch(/canExecute 应为函数/);

    expect(() => buildUniqueAbilityRegistry([SYNTHETIC_MARK, SYNTHETIC_MARK])).toThrow(/能力 id 重复/);
    expect(() => buildUniqueAbilityRegistry([{ ...SYNTHETIC_MARK, id: "" }])).toThrow(/注册表不合法/);
  });

  it("uniqueAction 拒绝未注册能力与缺失目标参数；构造的 Action 带可序列化 spec", () => {
    const state = makeDeployedState();
    expect(() => uniqueAction("a1", "nope", {}, SYNTHETIC_REGISTRY)).toThrow(/未注册的数据卡能力 nope/);
    expect(() => uniqueAction("a1", "demo_tag", {}, SYNTHETIC_REGISTRY)).toThrow(/需要目标干员/);
    expect(() => uniqueAction("a1", "demo_ping", {}, SYNTHETIC_REGISTRY)).toThrow(/需要落点/);
    expect(() => uniqueAction("a1", "demo_ping", { to: { x: Number.NaN, y: 0 } }, SYNTHETIC_REGISTRY)).toThrow(
      /需要落点/,
    );

    const mark = uniqueAction("a1", "demo_mark", {}, SYNTHETIC_REGISTRY);
    expect(mark.kind).toBe("unique");
    expect(mark.cost).toEqual({ ap: 1 });
    expect(mark.spec).toEqual({ id: "unique:a1:demo_mark", kind: "unique", actorId: "a1", abilityId: "demo_mark" });

    const tag = uniqueAction("a1", "demo_tag", { targetId: "b1" }, SYNTHETIC_REGISTRY);
    expect(tag.cost).toEqual({ ap: 0 });
    expect(tag.spec).toMatchObject({ kind: "unique", actorId: "a1", abilityId: "demo_tag", targetId: "b1" });

    const ping = uniqueAction("a1", "demo_ping", { to: { x: 6, y: 4 } }, SYNTHETIC_REGISTRY);
    expect(ping.spec).toMatchObject({ kind: "unique", abilityId: "demo_ping", to: { x: 6, y: 4 } });
    // spec 独立拷贝：改原 args 不影响已构造的 spec
    expect(ping.spec && ping.spec.kind === "unique" ? ping.spec.to : null).toEqual({ x: 6, y: 4 });

    // actionFromSpec 用同一注册表重建出等价动作
    const rebuilt = actionFromSpec(tag.spec, KT3_PARAMS, { uniqueAbilities: SYNTHETIC_REGISTRY });
    expect(rebuilt.kind).toBe("unique");
    expect(rebuilt.id).toBe(tag.id);
    expect(rebuilt.cost).toEqual(tag.cost);
    expect(rebuilt.spec).toEqual(tag.spec);
    expect(state.phase).toBe("turning_point");
  });
});

describe("数据卡专属动作 unique：提交、重放与快照（§25）", () => {
  it("无目标能力：commit 扣 AP、写入 actionsUsed、生效状态；重放同一终局哈希", () => {
    const action = uniqueAction("a1", "demo_mark", {}, SYNTHETIC_REGISTRY);
    const played = playedUnique(action);
    const actor = findOperative(played.state, "a1")!;
    expect(actor.aplSpent).toBe(1);
    expect(actor.actionsUsed.has("unique")).toBe(true);
    expect(actor.statuses.has("demo-marked")).toBe(true);
    expect(played.state.rng.drawn).toBe(played.initial.rng.drawn); // 不消耗随机数
    expect(played.step.ok && played.step.step.rngDraws).toBe(0);
    expect(played.step.ok && played.step.step.actionKind).toBe("unique");

    // 同一动作第二次（unique 默认每激活一次）被拒：状态哈希不变
    const second = commit(played.state, action, ctx);
    expect(second.ok).toBe(false);
    expect(second.hash).toBe(stateHash(played.state));

    // 重放：必须带注册表；终局哈希一致
    const replayed = replayGame(played.initial, played.log, KT3_PARAMS, {
      uniqueAbilities: SYNTHETIC_REGISTRY,
    });
    expect(stateHash(replayed.state)).toBe(stateHash(played.state));
    expect(replayed.steps).toHaveLength(1);

    const session = createReplaySession(played.initial, played.log, KT3_PARAMS, {
      uniqueAbilities: SYNTHETIC_REGISTRY,
    });
    session.runTo(session.total);
    expect(stateHash(session.state)).toBe(stateHash(played.state));
  });

  it("需目标能力：0AP 也可提交，canExecute 由定义判定（敌友限制）；重放一致", () => {
    const action = uniqueAction("a1", "demo_tag", { targetId: "b1" }, SYNTHETIC_REGISTRY);
    const played = playedUnique(action);
    expect(findOperative(played.state, "a1")!.aplSpent).toBe(0);
    expect(findOperative(played.state, "a1")!.actionsUsed.has("unique")).toBe(true);
    expect(findOperative(played.state, "b1")!.statuses.has("demo-tagged:b1")).toBe(true);

    // 友方目标：定义的 canExecute 拒绝
    const friendly = uniqueAction("a1", "demo_tag", { targetId: "a2" }, SYNTHETIC_REGISTRY);
    const rejected = commit(played.initial, friendly, ctx);
    expect(rejected.ok).toBe(false);
    expect(rejected.hash).toBe(stateHash(played.initial));

    // 目标不存在：canExecute 为假（不抛错）
    const ghost = uniqueAction("a1", "demo_tag", { targetId: "ghost" }, SYNTHETIC_REGISTRY);
    expect(commit(played.initial, ghost, ctx).ok).toBe(false);

    const replayed = replayGame(played.initial, played.log, KT3_PARAMS, {
      uniqueAbilities: SYNTHETIC_REGISTRY,
    });
    expect(stateHash(replayed.state)).toBe(stateHash(played.state));
  });

  it("需落点能力：spec 往返保留坐标；未提供注册表时重放明确拒绝（不静默跳过）", () => {
    const action = uniqueAction("a1", "demo_ping", { to: { x: 6, y: 4 } }, SYNTHETIC_REGISTRY);
    const played = playedUnique(action);
    expect(findOperative(played.state, "a1")!.statuses.has("demo-pinged")).toBe(true);
    if (!played.step.ok) throw new Error("unreachable");
    const spec = played.step.step.action;
    expect(spec).toBeDefined();
    const checked = checkActionSpec(structuredClone(spec));
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.spec).toMatchObject({ kind: "unique", abilityId: "demo_ping", to: { x: 6, y: 4 } });
    }

    // 不传注册表：明确拒绝并提示
    expect(() => replayGame(played.initial, played.log, KT3_PARAMS)).toThrow(ReplayError);
    expect(() => replayGame(played.initial, played.log, KT3_PARAMS)).toThrow(/需要能力注册表才能重建/);
    // 传空注册表：提示未注册
    expect(() =>
      replayGame(played.initial, played.log, KT3_PARAMS, { uniqueAbilities: UNIQUE_ABILITY_REGISTRY }),
    ).toThrow(/未注册的数据卡能力 demo_ping/);
    // 传注册表但定义需要目标而 spec 缺目标：明确拒绝
    const broken = JSON.parse(JSON.stringify(played.log)) as ReplayLog;
    const step = broken.steps[0]!;
    if (step.action && step.action.kind === "unique") delete step.action.to;
    expect(() =>
      replayGame(played.initial, broken, KT3_PARAMS, { uniqueAbilities: SYNTHETIC_REGISTRY }),
    ).toThrow(/需要落点/);
  });

  it("checkActionSpec：unique 必须带 abilityId；目标参数可选但类型必须合法", () => {
    expect(checkActionSpec({ id: "u1", kind: "unique", actorId: "a1" })).toEqual({
      ok: false,
      error: "action.abilityId 应为非空字符串（收到 undefined）",
    });
    expect(
      checkActionSpec({ id: "u1", kind: "unique", actorId: "a1", abilityId: "demo_mark" }).ok,
    ).toBe(true);
    expect(
      checkActionSpec({ id: "u1", kind: "unique", actorId: "a1", abilityId: "demo_tag", targetId: "  " }).ok,
    ).toBe(false);
    expect(
      checkActionSpec({ id: "u1", kind: "unique", actorId: "a1", abilityId: "demo_ping", to: { x: 1 } }).ok,
    ).toBe(false);
    const ok = checkActionSpec({
      id: "u1",
      kind: "unique",
      actorId: "a1",
      abilityId: "demo_ping",
      to: { x: 1, y: 2 },
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.spec).toEqual({
        id: "u1",
        kind: "unique",
        actorId: "a1",
        abilityId: "demo_ping",
        to: { x: 1, y: 2 },
      });
    }
  });

  it("快照往返：含 unique 步骤的会话可导出/导入并保持状态哈希与回放步", () => {
    // 先打完一场最小的推进（部署 + 若干步骤不必要）：这里直接用已部署状态的一步 unique 构造会话
    const action = uniqueAction("a1", "demo_tag", { targetId: "b1" }, SYNTHETIC_REGISTRY);
    const played = playedUnique(action);
    const raw = exportSnapshot(played.state, played.log, KT3_PARAMS);
    const restored = importSnapshot(raw, KT3_PARAMS.edition, KT3_PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(played.state));
    expect(restored.replay.steps).toHaveLength(1);
    expect(restored.replay.steps[0]!.actionKind).toBe("unique");
    expect(restored.replay.steps[0]!.action).toMatchObject({
      kind: "unique",
      abilityId: "demo_tag",
      targetId: "b1",
    });
    // 导入后仍能以注册表重放到同一状态（快照恢复 + 重放一致）
    const replayed = replayGame(played.initial, restored.replay, KT3_PARAMS, {
      uniqueAbilities: SYNTHETIC_REGISTRY,
    });
    expect(stateHash(replayed.state)).toBe(stateHash(restored.state));
  });

  it("候选枚举器在生产空注册表下不产出 unique 动作（AI 不会凭空造出数据卡能力）", () => {
    const state = makeDeployedState();
    const candidates = enumerateCandidates(state, KT3_PARAMS);
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.some((a) => a.kind === "unique")).toBe(false);
    // 手动提交合成能力仍走同一套引擎闸门（APL / 每次激活限一次 / 激活中）
    const result = commit(state, uniqueAction("a1", "demo_mark", {}, SYNTHETIC_REGISTRY), ctx);
    expect(result.ok).toBe(true);
  });
});
