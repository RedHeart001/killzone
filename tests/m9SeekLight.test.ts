import { describe, expect, it } from "vitest";
import { observe } from "../src/ai/observation";
import { inCoverAt } from "../src/ai/utility";
import { AOD_WEAPONS } from "../src/data/angelsOfDeath";
import { isValidShootTarget, resolveShootSequence } from "../src/engine/combat";
import { coverProfile, findOperative, inCover } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { exportSnapshot, importSnapshot, SnapshotError } from "../src/engine/snapshot";
import type { GameState, Order, TerrainFeature, Weapon } from "../src/engine/types";
import { createUiGame } from "../src/ui/engineBridge";
import { makeDeployedState, PARAMS, terrain, TEST_BOLTGUN } from "./fixtures";

/**
 * Stage 47（§52）：Seek Light 细分 + Light 地形掩体来源。
 *
 * 依据 [LR] p.3：
 * 「Seek: When selecting a valid target, operatives with a Conceal order cannot use terrain for cover.
 *   If the rule is Seek Light, they cannot use Light terrain for cover. While this can allow operatives
 *   to be targeted (assuming they're visible), it doesn't remove their cover save (if any).」
 *
 * 口径：
 * - coverProfile 区分 Heavy 来源（blocking/heavy 地形 + access point 墙）与 Light 来源（light 地形）；
 * - inCover = 任一来源有掩体（补齐此前漏掉的 light 地形）；
 * - 选目标：Conceal + 有掩体时，seek 全忽略；seek_light 只在「无 Heavy 来源」时忽略（仅 Light 掩体）；
 *   cover save 不因 seek/seek_light 被取消。
 */

/** 攻击方 a1(4,2) → 目标 b1(12,2)（基座间距 6"）；墙位于 x=8 附近只挡半个基座（可见但处于掩体）。 */
const WALL_OUTLINE = [
  { x: 8, y: 1 },
  { x: 8.5, y: 1 },
  { x: 8.5, y: 2.05 },
  { x: 8, y: 2.05 },
];

function lightWall(): TerrainFeature {
  return terrain("light_wall", "light", WALL_OUTLINE);
}

function heavyWall(): TerrainFeature {
  return terrain("heavy_wall", "heavy", WALL_OUTLINE);
}

function scene(features: TerrainFeature[], order: Order = "conceal"): GameState {
  const base = makeDeployedState({ terrain: features });
  return {
    ...base,
    operatives: base.operatives.map((o) => {
      if (o.id === "a1") return { ...o, position: { x: 4, y: 2 } };
      if (o.id === "a2") return { ...o, position: { x: 25, y: 18 } };
      if (o.id === "b1") return { ...o, position: { x: 12, y: 2 }, order };
      if (o.id === "b2") return { ...o, position: { x: 26, y: 20 } };
      return o;
    }),
  };
}

const seekWeapon: Weapon = { ...TEST_BOLTGUN, id: "seek_gun", rules: [{ type: "seek" }] };
const seekLightWeapon: Weapon = { ...TEST_BOLTGUN, id: "seek_light_gun", rules: [{ type: "seek_light" }] };
const plainWeapon: Weapon = { ...TEST_BOLTGUN, id: "plain_gun", rules: [] };

describe("Stage 47 Seek Light：掩体来源与 inCover（§52）", () => {
  it("coverProfile 区分 Light/Heavy 来源；Light 地形现在也提供掩体（inCover 为真）", () => {
    const onlyLight = scene([lightWall()]);
    const onlyHeavy = scene([heavyWall()]);
    const both = scene([lightWall(), heavyWall()]);
    const none = scene([]);
    const a1 = findOperative(onlyLight, "a1")!;
    const targetOf = (s: GameState) => findOperative(s, "b1")!;

    expect(coverProfile(onlyLight, a1, targetOf(onlyLight), PARAMS)).toEqual({
      inCover: true,
      light: true,
      heavy: false,
    });
    expect(inCover(onlyLight, a1, targetOf(onlyLight), PARAMS)).toBe(true);
    expect(coverProfile(onlyHeavy, a1, targetOf(onlyHeavy), PARAMS)).toEqual({
      inCover: true,
      light: false,
      heavy: true,
    });
    expect(coverProfile(both, a1, targetOf(both), PARAMS)).toEqual({ inCover: true, light: true, heavy: true });
    expect(coverProfile(none, a1, targetOf(none), PARAMS)).toEqual({ inCover: false, light: false, heavy: false });
    expect(inCover(none, a1, targetOf(none), PARAMS)).toBe(false);

    // 基座间距 ≤ coverExemptIn（2"）时任何地形都不给掩体
    const close = scene([lightWall()]);
    const closeOps = close.operatives.map((o) => (o.id === "b1" ? { ...o, position: { x: 5.5, y: 2 } } : o));
    const closeState = { ...close, operatives: closeOps };
    expect(coverProfile(closeState, findOperative(closeState, "a1")!, findOperative(closeState, "b1")!, PARAMS)).toEqual({
      inCover: false,
      light: false,
      heavy: false,
    });
  });

  it("Conceal 目标：Seek Light 只忽略 Light 掩体；Heavy 掩体仍需 Seek 才能选中；无掩体照常可选", () => {
    // 仅 Light 掩体：普通武器不行；Seek Light / Seek 可行
    const light = scene([lightWall()], "conceal");
    const att = findOperative(light, "a1")!;
    const target = findOperative(light, "b1")!;
    expect(isValidShootTarget(light, att, target, plainWeapon, PARAMS)).toBe(false);
    expect(isValidShootTarget(light, att, target, seekLightWeapon, PARAMS)).toBe(true);
    expect(isValidShootTarget(light, att, target, seekWeapon, PARAMS)).toBe(true);

    // 仅 Heavy 掩体：Seek Light 不够，Seek 可行
    const heavy = scene([heavyWall()], "conceal");
    expect(
      isValidShootTarget(heavy, findOperative(heavy, "a1")!, findOperative(heavy, "b1")!, seekLightWeapon, PARAMS),
    ).toBe(false);
    expect(
      isValidShootTarget(heavy, findOperative(heavy, "a1")!, findOperative(heavy, "b1")!, seekWeapon, PARAMS),
    ).toBe(true);

    // Light + Heavy 同时有掩体：Seek Light 仍不行（仍有 Heavy 来源）；Seek 可行
    const both = scene([lightWall(), heavyWall()], "conceal");
    expect(
      isValidShootTarget(both, findOperative(both, "a1")!, findOperative(both, "b1")!, seekLightWeapon, PARAMS),
    ).toBe(false);
    expect(
      isValidShootTarget(both, findOperative(both, "a1")!, findOperative(both, "b1")!, seekWeapon, PARAMS),
    ).toBe(true);

    // 无地形：普通武器也能选中 Conceal 目标
    const none = scene([], "conceal");
    expect(
      isValidShootTarget(none, findOperative(none, "a1")!, findOperative(none, "b1")!, plainWeapon, PARAMS),
    ).toBe(true);

    // Engage 目标不受掩体限制
    const engage = scene([heavyWall()], "engage");
    expect(
      isValidShootTarget(engage, findOperative(engage, "a1")!, findOperative(engage, "b1")!, plainWeapon, PARAMS),
    ).toBe(true);
  });

  it("Seek Light 允许选中后不取消目标的 cover save（resolveShootSequence 仍按掩体掷防御骰）", () => {
    const state = scene([lightWall()], "conceal");
    const roller = (n: number) => Array.from({ length: n }, () => 2); // 攻击骰与防御骰全失败
    const res = resolveShootSequence(state, "a1", "b1", seekLightWeapon, KT3_PARAMS, roller);
    expect(res.inCover).toBe(true);
    // 掩体直接保留 1 枚 normal cover save（未受 STEALTHY/HARDY 影响），其余 2 颗防御骰掷出
    expect(res.defence?.coverNormals).toBe(1);
    expect(res.defence?.rolls).toHaveLength(2);
    expect(res.defence?.normals).toBe(1);
  });

  it("AOD Bolt sniper rifle (executioner) 数据为 seek_light：可穿过 Light 掩体选目标、不能穿过 Heavy 掩体", () => {
    const executioner = AOD_WEAPONS.bolt_sniper_rifle_executioner!;
    expect(executioner.rules).toContainEqual({ type: "seek_light" });
    expect(executioner.rules).not.toContainEqual({ type: "seek" });

    const light = scene([lightWall()], "conceal");
    expect(
      isValidShootTarget(light, findOperative(light, "a1")!, findOperative(light, "b1")!, executioner, PARAMS),
    ).toBe(true);
    const heavy = scene([heavyWall()], "conceal");
    expect(
      isValidShootTarget(heavy, findOperative(heavy, "a1")!, findOperative(heavy, "b1")!, executioner, PARAMS),
    ).toBe(false);
  });

  it("快照：seek_light 通过武器规则白名单往返；seek 仍合法；未知规则被拒", () => {
    const game = createUiGame({ seed: "stage47-snapshot", alphaTeam: "angels_of_death", betaTeam: "legionaries" });
    const sniper = game.state.operatives.find((o) => o.id === "a-aod-sniper")!;
    expect(sniper.weapons.some((w) => w.rules.some((r) => r.type === "seek_light"))).toBe(true);
    const raw = exportSnapshot(game.state, game.replay, KT3_PARAMS);
    const restored = importSnapshot(raw, KT3_PARAMS.edition, KT3_PARAMS);
    const restoredSniper = restored.state.operatives.find((o) => o.id === "a-aod-sniper")!;
    expect(restoredSniper.weapons.some((w) => w.rules.some((r) => r.type === "seek_light"))).toBe(true);

    // 旧 seek 仍被白名单接受
    const legacySeek = {
      ...game.state,
      operatives: game.state.operatives.map((o) =>
        o.id === "a-aod-sniper"
          ? {
              ...o,
              weapons: o.weapons.map((w) =>
                w.id === "bolt_sniper_rifle_executioner"
                  ? { ...w, rules: w.rules.map((r) => (r.type === "seek_light" ? ({ type: "seek" } as const) : r)) }
                  : w,
              ),
            }
          : o,
      ),
    };
    expect(() => exportSnapshot(legacySeek, game.replay, KT3_PARAMS)).not.toThrow();

    // 未知武器规则被拒
    const bogus = {
      ...game.state,
      operatives: game.state.operatives.map((o) =>
        o.id === "a-aod-sniper"
          ? {
              ...o,
              weapons: o.weapons.map((w, i) =>
                i === 0 ? { ...w, rules: [{ type: "bogus" }] as unknown as Weapon["rules"] } : w,
              ),
            }
          : o,
      ),
    };
    expect(() => exportSnapshot(bogus, game.replay, KT3_PARAMS)).toThrow(SnapshotError);
  });

  it("AI inCoverAt 与引擎同口径（Light 地形也算掩体）", () => {
    const light = scene([lightWall()], "conceal");
    const heavy = scene([heavyWall()], "conceal");
    const none = scene([], "conceal");
    const obsLight = observe(light, "alpha", [], KT3_PARAMS);
    const obsHeavy = observe(heavy, "alpha", [], KT3_PARAMS);
    const obsNone = observe(none, "alpha", [], KT3_PARAMS);
    const from = { x: 4, y: 2 };
    const target = { position: { x: 12, y: 2 }, baseRadius: 1 };
    expect(inCoverAt(obsLight, from, target, 1)).toBe(true);
    expect(inCoverAt(obsHeavy, from, target, 1)).toBe(true);
    expect(inCoverAt(obsNone, from, target, 1)).toBe(false);
  });
});
