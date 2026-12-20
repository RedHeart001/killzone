import { describe, expect, it } from "vitest";
import { stateHash } from "../src/engine/canonical";
import { KT3_PARAMS } from "../src/engine/params";
import { replayGame } from "../src/engine/replay";
import {
  defaultAlphaRoster,
  defaultAodAlphaRoster,
  defaultAodBetaRoster,
  defaultBetaRoster,
  defaultOperativeLabel,
  defaultRosterForTeam,
} from "../src/data/defaultRosters";
import {
  availableTeamIds,
  createUiGame,
  inferTeamsFromState,
  matchTeamsLabel,
  teamDisplayName,
} from "../src/ui/engineBridge";
import {
  aiAutoPlay,
  aiStep,
  createInitialUiState,
  exportSnapshotText,
  importSnapshotText,
  replayStepBy,
  resetGame,
  resumeFromReplay,
  seekReplay,
  setGameTeams,
  type UiState,
} from "../src/ui/gameController";

/**
 * Stage 41（§46）：界面可选对阵队伍（Legionaries / Angels of Death）。
 *
 * 口径：
 * - 默认（不选）必须逐位不变：`createUiGame()` 仍是 Legionaries vs Legionaries，
 *   `stateHash` 与 Stage 40 的基线一致（旧测试与冻结旧回放不受影响）；
 * - `createUiGame({ alphaTeam, betaTeam })` 按队伍生成默认军表；未知队伍抛错；
 * - `setGameTeams` 只改界面选择不重开对局，点「新开一局」（`resetGame`）才生效；
 * - 导入快照按快照实际队伍回填 `alphaTeam/betaTeam` 并能重建 `initial`（AOD 快照不丢重放）；
 * - AOD 对局可跑完整局（含 AI 自动推演）并可重放（N2）。
 */

describe("Stage 41 队伍选择：桥接与默认值（§46）", () => {
  it("默认不选队伍：仍是 Legionaries vs Legionaries，状态哈希与既有默认开局一致", () => {
    const base = createUiGame();
    expect(base.state.operatives).toHaveLength(12);
    // 默认双方都来自 Legionaries 默认军表（id 与属性不变）
    const alphaIds = defaultAlphaRoster().operatives.map((o) => o.id);
    const betaIds = defaultBetaRoster().operatives.map((o) => o.id);
    expect(base.state.operatives.filter((o) => o.team === "alpha").map((o) => o.id)).toEqual(alphaIds);
    expect(base.state.operatives.filter((o) => o.team === "beta").map((o) => o.id)).toEqual(betaIds);
    // 显式传 "legionaries" 与不传必须完全等价（哈希一致）
    const explicit = createUiGame({ alphaTeam: "legionaries", betaTeam: "legionaries" });
    expect(stateHash(explicit.state)).toBe(stateHash(base.state));
  });

  it("队伍白名单来自注册表：legionaries / angels_of_death；显示名与对阵文案", () => {
    expect(availableTeamIds()).toEqual(["legionaries", "angels_of_death"]);
    expect(teamDisplayName("legionaries")).toBe("Legionaries");
    expect(teamDisplayName("angels_of_death")).toBe("Angels of Death");
    expect(teamDisplayName("unknown-team")).toBe("unknown-team");
    expect(matchTeamsLabel("legionaries", "legionaries")).toBe("Legionaries vs Legionaries");
    expect(matchTeamsLabel("angels_of_death", "legionaries")).toBe("Angels of Death vs Legionaries");
  });

  it("createUiGame 按队伍选默认军表（AOD 侧属性/武器来自 AOD 数据）；未知队伍抛错", () => {
    const aod = defaultAodAlphaRoster();
    const aodBeta = defaultAodBetaRoster();
    expect(aod.team).toBe("angels_of_death");
    expect(aodBeta.team).toBe("angels_of_death");
    expect(aod.operatives).toHaveLength(6);
    expect(aodBeta.operatives).toHaveLength(6);
    // 编成：1 名 Leader + 5 名；WARRIOR 可重复
    expect(aod.operatives.filter((o) => o.role === "space_marine_captain")).toHaveLength(1);
    expect(aodBeta.operatives.filter((o) => o.role === "assault_intercessor_warrior")).toHaveLength(2);
    // 默认军表可开局（合法性由 createOpenPlayGame 的 validateRoster 保证）
    const mixed = createUiGame({ seed: "stage41-mixed", alphaTeam: "angels_of_death", betaTeam: "legionaries" });
    expect(mixed.state.operatives).toHaveLength(12);
    const aodOps = mixed.state.operatives.filter((o) => o.team === "alpha");
    expect(aodOps.every((o) => o.keywords.includes("ANGEL OF DEATH"))).toBe(true);
    const heavy = aodOps.find((o) => o.id === "a-aod-heavy")!;
    expect(heavy.woundsMax).toBe(18);
    expect(heavy.moveIn).toBe(5);
    const sniper = aodOps.find((o) => o.id === "a-aod-sniper")!;
    expect(sniper.woundsMax).toBe(12);
    expect(sniper.moveIn).toBe(7);
    // Legionaries 侧不变
    expect(mixed.state.operatives.filter((o) => o.team === "beta").every((o) => o.keywords.includes("LEGIONARY"))).toBe(true);

    // 双方都 AOD 也可开局
    const bothAod = createUiGame({ seed: "stage41-both-aod", alphaTeam: "angels_of_death", betaTeam: "angels_of_death" });
    expect(bothAod.state.operatives).toHaveLength(12);
    expect(new Set(bothAod.state.operatives.map((o) => o.id)).size).toBe(12);

    // 未知队伍被拒
    expect(() => createUiGame({ alphaTeam: "unknown" })).toThrow(/未知队伍：unknown/);
    expect(() => createUiGame({ betaTeam: "toString" })).toThrow(/未知队伍：toString/);
    // defaultRosterForTeam 未知队伍也抛错
    expect(() => defaultRosterForTeam("nope", "alpha")).toThrow(/未知队伍：nope/);
  });

  it("defaultOperativeLabel 能显示 AOD 干员角色名；未知 id 回落 id", () => {
    expect(defaultOperativeLabel("a-aod-captain")).toBe("Space Marine Captain");
    expect(defaultOperativeLabel("a-aod-sniper")).toBe("Eliminator Sniper");
    expect(defaultOperativeLabel("b-aod-sergeant")).toBe("Assault Intercessor Sergeant");
    expect(defaultOperativeLabel("a-lead")).toBe("Legionary Aspiring Champion");
    expect(defaultOperativeLabel("unknown-op")).toBe("unknown-op");
  });

  it("inferTeamsFromState 按干员关键词推断两侧队伍；推不出回落默认", () => {
    const mixed = createUiGame({ seed: "stage41-infer", alphaTeam: "angels_of_death", betaTeam: "legionaries" });
    expect(inferTeamsFromState(mixed.state)).toEqual({
      alphaTeam: "angels_of_death",
      betaTeam: "legionaries",
    });
    const def = createUiGame({ seed: "stage41-infer-default" });
    expect(inferTeamsFromState(def.state)).toEqual({
      alphaTeam: "legionaries",
      betaTeam: "legionaries",
    });
  });
});

describe("Stage 41 控制器：setGameTeams / createInitialUiState / resetGame / 导入快照（§46）", () => {
  it("createInitialUiState(seed, teams) 生成对应队伍；不传 teams 时为默认 Legionaries", () => {
    const def = createInitialUiState("stage41-init");
    expect(def.alphaTeam).toBe("legionaries");
    expect(def.betaTeam).toBe("legionaries");
    expect(def.log[0]!.text).toContain("新局开始：种子 stage41-init");
    expect(def.log[0]!.text).toContain("Legionaries vs Legionaries");

    const mixed = createInitialUiState("stage41-init", {
      alphaTeam: "angels_of_death",
      betaTeam: "legionaries",
    });
    expect(mixed.alphaTeam).toBe("angels_of_death");
    expect(mixed.betaTeam).toBe("legionaries");
    expect(mixed.log[0]!.text).toContain("Angels of Death vs Legionaries");
    expect(mixed.session.state.operatives.filter((o) => o.team === "alpha").every((o) => o.keywords.includes("ANGEL OF DEATH"))).toBe(true);
  });

  it("setGameTeams：只改选择不重开对局；未知队伍被拒；同值返回原引用；写中文日志", () => {
    let ui = createInitialUiState("stage41-teams");
    const sessionBefore = ui.session;

    const rejected = setGameTeams(ui, "unknown", "legionaries");
    expect(rejected.error ?? "").toContain("未知队伍：unknown");
    expect(rejected.session).toBe(sessionBefore);
    expect(rejected.alphaTeam).toBe("legionaries");
    expect(rejected.log.at(-1)?.kind).toBe("error");
    expect(rejected.log.at(-1)?.text).toBe("切换对阵队伍被拒绝");

    const switched = setGameTeams(ui, "angels_of_death", "legionaries");
    expect(switched.error).toBeNull();
    expect(switched.alphaTeam).toBe("angels_of_death");
    expect(switched.betaTeam).toBe("legionaries");
    // 当前对局不受影响（仍是原 session 引用）
    expect(switched.session).toBe(sessionBefore);
    expect(switched.log.at(-1)?.kind).toBe("info");
    expect(switched.log.at(-1)?.text).toBe("切换对阵队伍");
    expect(switched.log.at(-1)?.detail ?? "").toContain("新开一局");
    expect(switched.notice ?? "").toContain("新开一局");
    // 同值返回原引用
    expect(setGameTeams(switched, "angels_of_death", "legionaries")).toBe(switched);

    // 点「新开一局」（resetGame）才生效
    ui = resetGame(switched, "stage41-teams-reset");
    expect(ui.error).toBeNull();
    expect(ui.alphaTeam).toBe("angels_of_death");
    expect(ui.betaTeam).toBe("legionaries");
    expect(ui.session.state.operatives.filter((o) => o.team === "alpha").every((o) => o.keywords.includes("ANGEL OF DEATH"))).toBe(true);
    expect(ui.session.state.phase).toBe("setup");
    expect(ui.session.replay.steps).toHaveLength(0);
    expect(ui.log[0]!.text).toContain("Angels of Death vs Legionaries");
  });

  it("resetGame 保留当前队伍；空种子仍被拒且保留原对局", () => {
    const mixed = setGameTeams(createInitialUiState("stage41-keep"), "angels_of_death", "angels_of_death");
    const bad = resetGame({ ...mixed, seedDraft: "   " });
    expect(bad.error).toContain("随机种子不能为空");
    expect(bad.session).toBe(mixed.session);
    const again = resetGame(mixed, "stage41-keep-2");
    expect(again.alphaTeam).toBe("angels_of_death");
    expect(again.betaTeam).toBe("angels_of_death");
    expect(again.session.state.operatives.every((o) => o.keywords.includes("ANGEL OF DEATH"))).toBe(true);
  });

  it("AOD vs Legionaries 对局可跑完整局（aiAutoPlay → game_end）且可重放（N2）", () => {
    const ui = createInitialUiState("stage41-full-aod", {
      alphaTeam: "angels_of_death",
      betaTeam: "legionaries",
    });
    const done = aiAutoPlay(ui);
    expect(done.error).toBeNull();
    expect(done.session.state.phase).toBe("game_end");
    expect(done.session.replay.steps.length).toBeGreaterThan(20);
    const replayed = replayGame(done.session.initial!, done.session.replay, KT3_PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(done.session.state));
    // 复现：同种子同队伍第二次推演终局哈希一致
    const again = aiAutoPlay(
      createInitialUiState("stage41-full-aod", { alphaTeam: "angels_of_death", betaTeam: "legionaries" }),
    );
    expect(stateHash(again.session.state)).toBe(stateHash(done.session.state));
  }, 60_000);

  it("AOD 对局可单步推演（aiStep）、回放跳转与从回放分叉继续", () => {
    let ui = createInitialUiState("stage41-step-aod", {
      alphaTeam: "legionaries",
      betaTeam: "angels_of_death",
    });
    const first = aiStep(ui);
    expect(first.error).toBeNull();
    expect(first.session.replay.steps).toHaveLength(1);
    ui = aiStep(first);
    expect(ui.session.replay.steps).toHaveLength(2);
    const framed = seekReplay(ui, 1);
    expect(framed.report.replayFrame?.index).toBe(1);
    expect(framed.session).toBe(ui.session);
    const resumed = resumeFromReplay(ui, 1);
    expect(resumed.error).toBeNull();
    expect(resumed.session.replay.steps).toHaveLength(1);
    expect(resumed.alphaTeam).toBe("legionaries");
    expect(resumed.betaTeam).toBe("angels_of_death");
  });

  it("导入快照：AOD 对局快照回填 alphaTeam/betaTeam，并能重建 initial 供战报/回放使用", () => {
    let ui = createInitialUiState("stage41-snapshot", {
      alphaTeam: "angels_of_death",
      betaTeam: "legionaries",
    });
    ui = aiStep(aiStep(ui));
    const exported = exportSnapshotText(ui);
    expect(exported.report.snapshotText).toBeTruthy();

    // 从一个默认（Legionaries vs Legionaries）状态导入 AOD 快照：队伍字段应被回填为 AOD
    const imported = importSnapshotText(createInitialUiState("stage41-snapshot"), exported.report.snapshotText!);
    expect(imported.error).toBeNull();
    expect(imported.alphaTeam).toBe("angels_of_death");
    expect(imported.betaTeam).toBe("legionaries");
    expect(imported.session.state.operatives.filter((o) => o.team === "alpha").every((o) => o.keywords.includes("ANGEL OF DEATH"))).toBe(true);
    // initial 已重建：可重放并得到同一终局哈希
    expect(imported.session.initial).toBeDefined();
    const replayed = replayGame(imported.session.initial!, imported.session.replay, KT3_PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(imported.session.state));
  });
});
