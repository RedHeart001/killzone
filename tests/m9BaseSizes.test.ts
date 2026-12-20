import { describe, expect, it } from "vitest";
import { AOD_DATASHEETS } from "../src/data/angelsOfDeath";
import {
  defaultAlphaRoster,
  defaultAodAlphaRoster,
  defaultAodBetaRoster,
} from "../src/data/defaultRosters";
import { LEGIONARY_DATASHEETS } from "../src/data/legionaries";
import { rosterToOperatives, teamOperativeToEngine } from "../src/data/roster";
import { validateTeamDefinition, type TeamDefinition } from "../src/data/team";
import { ANGELS_OF_DEATH_TEAM, LEGIONARIES_TEAM } from "../src/data/teams";
import { circleFitsOnBoard } from "../src/engine/board";
import { KT3_PARAMS } from "../src/engine/params";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import { createUiGame } from "../src/ui/engineBridge";

/**
 * Stage 48（§53）：官方基座 32/40mm 落地。
 *
 * 数据来源（官方数据卡右下角印刷的基座直径 mm，非二手）：
 * - [AOD] p.1–3：40mm = Space Marine Captain / Heavy Intercessor Gunner / Eliminator Sniper，其余 6 角色 32mm
 *   （p.10 勘误未改 base 尺寸）；ktdash 页面复核一致；
 * - [LG] p.1–3：全部 10 张数据卡 32mm。
 *
 * 口径：`teamOperativeToEngine` 的 `baseRadius = baseMm / 25.4 / 2`（`baseRadiusIn` 显式覆盖仍保留）；
 * 未登记 `baseMm` 的（合成）数据卡回落 1" 旧占位；冻结旧回放测试显式 `baseRadiusIn: 1` 保持历史几何。
 */

const radiusOf = (mm: number): number => mm / 25.4 / 2;

describe("Stage 48 基座尺寸：数据与转换（§53）", () => {
  it("官方数据卡 baseMm：AOD 3 个角色 40mm、其余 32mm；Legionaries 全员 32mm；队伍定义校验通过", () => {
    const aodForty = Object.values(AOD_DATASHEETS)
      .filter((ds) => ds.baseMm === 40)
      .map((ds) => ds.role)
      .sort();
    expect(aodForty).toEqual(["eliminator_sniper", "heavy_intercessor_gunner", "space_marine_captain"]);
    expect(Object.values(AOD_DATASHEETS).every((ds) => ds.baseMm === 40 || ds.baseMm === 32)).toBe(true);
    expect(Object.values(LEGIONARY_DATASHEETS).every((ds) => ds.baseMm === 32)).toBe(true);
    // TeamDatasheet 映射带出 baseMm；两支队伍定义校验通过
    expect(ANGELS_OF_DEATH_TEAM.datasheets.space_marine_captain!.baseMm).toBe(40);
    expect(ANGELS_OF_DEATH_TEAM.datasheets.intercessor_warrior!.baseMm).toBe(32);
    expect(LEGIONARIES_TEAM.datasheets.warrior!.baseMm).toBe(32);
    expect(validateTeamDefinition(ANGELS_OF_DEATH_TEAM)).toEqual([]);
    expect(validateTeamDefinition(LEGIONARIES_TEAM)).toEqual([]);
  });

  it("rosterToOperatives 按数据卡 baseMm 换算半径；显式 baseRadiusIn 覆盖仍生效", () => {
    const aodAlpha = rosterToOperatives(defaultAodAlphaRoster(), "alpha");
    // 默认 AOD Alpha：captain / sniper / heavy 为 40mm，其余 32mm
    const byId = new Map(aodAlpha.map((o) => [o.id, o]));
    expect(byId.get("a-aod-captain")!.baseRadius).toBeCloseTo(radiusOf(40), 9);
    expect(byId.get("a-aod-sniper")!.baseRadius).toBeCloseTo(radiusOf(40), 9);
    expect(byId.get("a-aod-heavy")!.baseRadius).toBeCloseTo(radiusOf(40), 9);
    expect(byId.get("a-aod-grenadier")!.baseRadius).toBeCloseTo(radiusOf(32), 9);
    expect(byId.get("a-aod-gunner")!.baseRadius).toBeCloseTo(radiusOf(32), 9);
    expect(byId.get("a-aod-warrior")!.baseRadius).toBeCloseTo(radiusOf(32), 9);

    // 默认 AOD Beta：全员 32mm（sergeant / warriors / intercessors / gunner）
    expect(
      rosterToOperatives(defaultAodBetaRoster(), "beta").every((o) => o.baseRadius === radiusOf(32)),
    ).toBe(true);

    // Legionaries 默认军表：全员 32mm
    expect(
      rosterToOperatives(defaultAlphaRoster(), "alpha").every((o) => o.baseRadius === radiusOf(32)),
    ).toBe(true);

    // 显式 baseRadiusIn 覆盖仍生效（含旧 1" 占位）
    const overridden = rosterToOperatives(defaultAodAlphaRoster(), "alpha", { baseRadiusIn: 1 });
    expect(overridden.every((o) => o.baseRadius === 1)).toBe(true);
    const fallback = rosterToOperatives(defaultAlphaRoster(), "alpha", { baseRadiusIn: 0.75 });
    expect(fallback.every((o) => o.baseRadius === 0.75)).toBe(true);
  });

  it("未登记 baseMm 的合成数据卡回落 1\" 旧占位；非法 baseMm 被 validateTeamDefinition 拒绝", () => {
    const synthetic: TeamDefinition = {
      id: "synthetic_base",
      name: "Synthetic Base",
      killTeamSize: 1,
      leaderCount: 1,
      operativeChoice: null,
      datasheets: {
        demo_leader: {
          role: "demo_leader",
          name: "Demo Leader",
          apl: 3,
          moveIn: 6,
          save: 3,
          wounds: 10,
          // 不写 baseMm → 回落 1"
          keywords: ["DEMO"],
          abilities: [],
          allowedLoadouts: [["demo_rifle"]],
          leader: true,
          unique: true,
        },
      },
      weapons: {
        demo_rifle: {
          id: "demo_rifle",
          name: "Demo rifle",
          kind: "ranged",
          atk: 4,
          hit: 3,
          dmgNormal: 3,
          dmgCrit: 4,
          rangeIn: null,
          rules: [],
        },
      },
      weaponOptions: { demo_rifle: { id: "demo_rifle", name: "Demo rifle", weaponIds: ["demo_rifle"] } },
    };
    const op = teamOperativeToEngine(synthetic, { id: "s1", role: "demo_leader", loadout: ["demo_rifle"] }, "alpha");
    expect(op.baseRadius).toBe(1);

    const bad: TeamDefinition = {
      ...synthetic,
      datasheets: {
        demo_leader: { ...synthetic.datasheets.demo_leader!, baseMm: 0 },
      },
    };
    expect(validateTeamDefinition(bad).join("；")).toContain("baseMm 必须为正数");
  });

  it("createUiGame 的干员带官方基座半径；旧 1\" 快照仍可导入，新快照保留官方半径", () => {
    const game = createUiGame({ seed: "stage48-bases", alphaTeam: "angels_of_death", betaTeam: "legionaries" });
    expect(game.state.operatives.find((o) => o.id === "a-aod-captain")!.baseRadius).toBeCloseTo(radiusOf(40), 9);
    expect(game.state.operatives.find((o) => o.id === "a-aod-warrior")!.baseRadius).toBeCloseTo(radiusOf(32), 9);
    expect(
      game.state.operatives.filter((o) => o.team === "beta").every((o) => o.baseRadius === radiusOf(32)),
    ).toBe(true);
    // 默认双方 Legionaries 也是 32mm（不再是 1"）
    const defaultGame = createUiGame({ seed: "stage48-bases-default" });
    expect(defaultGame.state.operatives.every((o) => o.baseRadius === radiusOf(32))).toBe(true);

    // 新快照往返保留官方半径
    const raw = exportSnapshot(game.state, game.replay, KT3_PARAMS);
    const restored = importSnapshot(raw, KT3_PARAMS.edition, KT3_PARAMS);
    expect(restored.state.operatives.find((o) => o.id === "a-aod-captain")!.baseRadius).toBeCloseTo(radiusOf(40), 9);

    // 旧快照（干员 baseRadius=1）仍可导入
    const legacyState = {
      ...game.state,
      operatives: game.state.operatives.map((o) => ({ ...o, baseRadius: 1 })),
    };
    const legacyRaw = exportSnapshot(legacyState, game.replay, KT3_PARAMS);
    const legacyRestored = importSnapshot(legacyRaw, KT3_PARAMS.edition, KT3_PARAMS);
    expect(legacyRestored.state.operatives.every((o) => o.baseRadius === 1)).toBe(true);
  });

  it("基座尺寸影响几何判定（40mm 与 32mm 的棋盘边界差异）", () => {
    // 圆心距棋盘左边界 0.7"：32mm（半径≈0.63"）可放，40mm（半径≈0.787"）不可放
    expect(circleFitsOnBoard({ x: 0.7, y: 5 }, radiusOf(32), KT3_PARAMS)).toBe(true);
    expect(circleFitsOnBoard({ x: 0.7, y: 5 }, radiusOf(40), KT3_PARAMS)).toBe(false);
    // 旧 1" 口径：0.7" 不可放
    expect(circleFitsOnBoard({ x: 0.7, y: 5 }, 1, KT3_PARAMS)).toBe(false);
  });
});
