import { describe, expect, it } from "vitest";
import { defaultAlphaRoster, defaultBetaRoster } from "../src/data/defaultRosters";
import { exportRos } from "../src/data/ros";
import { RosterValidationError, rosterToOperatives, type Roster } from "../src/data/roster";
import { exportRosz } from "../src/data/rosz";
import { stateHash } from "../src/engine/canonical";
import {
  clearCustomRoster,
  createInitialUiState,
  exportSessionRoster,
  importRosterForSide,
  rejectRosterFileRead,
  resetGame,
  setGameTeams,
} from "../src/ui/gameController";
import {
  exportRosterRosText,
  exportRosterRoszBytes,
  importRosterFile,
  rosterSummaryText,
  summarizeRoster,
} from "../src/ui/engineBridge";

// ---------------------------------------------------------------------------
// Stage 50（§55）：`.ros/.rosz` 军表界面导入导出（桥接 + 控制器，无 DOM）
// ---------------------------------------------------------------------------

function customRoster(): Roster {
  const base = defaultAlphaRoster();
  return {
    ...base,
    name: "Imported Strike Team",
    points: 95,
    operatives: base.operatives.map((op) => ({ ...op, id: `imp-${op.id}` })),
  };
}

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

const TWO_FORCES_XML =
  '<roster name="Two"><forces><force/><force/></forces></roster>';
const BROKEN_XML = "<roster><forces></roster>";
const AOD_XML =
  '<roster name="Angels"><forces><force><selections><selection id="aod-1" name="Assault Intercessor Sergeant" type="model"><selections/></selection></selections></force></forces></roster>';

describe("Stage 50 军表文件解析 / 导出（engineBridge，§55）", () => {
  it("importRosterFile：识别 .ros XML 与 .rosz ZIP，ZIP 头优先于扩展名，返回摘要", () => {
    const custom = customRoster();
    const xml = exportRos(custom);
    const ros = importRosterFile("strike.ros", encode(xml));
    expect(ros.ok).toBe(true);
    if (!ros.ok) return;
    expect(ros.source).toBe("ros");
    expect(ros.roster).toEqual(custom);
    expect(ros.summary).toEqual({
      name: "Imported Strike Team",
      team: "legionaries",
      teamLabel: "Legionaries",
      operativeCount: 6,
      points: 95,
    });
    expect(rosterSummaryText(ros.summary)).toBe("Imported Strike Team · Legionaries · 6 枚 · 95 分");

    const zipBytes = new Uint8Array(exportRosz(custom));
    const zipByExt = importRosterFile("strike.rosz", zipBytes);
    expect(zipByExt.ok).toBe(true);
    if (!zipByExt.ok) return;
    expect(zipByExt.source).toBe("rosz");
    expect(zipByExt.roster).toEqual(custom);

    // 扩展名写错也不影响内容识别：ZIP 头 → rosz
    const zipByName = importRosterFile("strike.ros", zipBytes);
    expect(zipByName.ok).toBe(true);
    if (zipByName.ok) expect(zipByName.source).toBe("rosz");
  });

  it("importRosterFile：畸形 XML / .rosz 字节错误 / 多 force / 非 Legionaries 都返回 ok:false 错误文案", () => {
    const broken = importRosterFile("broken.ros", encode(BROKEN_XML));
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.error).toContain("XML");

    const notZip = importRosterFile("bad.rosz", encode("not a zip"));
    expect(notZip.ok).toBe(false);
    if (!notZip.ok) expect(notZip.error).toContain("ZIP");

    const two = importRosterFile("two.ros", encode(TWO_FORCES_XML));
    expect(two.ok).toBe(false);
    if (!two.ok) expect(two.error).toContain("恰好包含 1 个 <force>");

    const aod = importRosterFile("angels.ros", encode(AOD_XML));
    expect(aod.ok).toBe(false);
    if (!aod.ok) expect(aod.error).toContain("只支持 Legionaries 数据卡");

    const empty = importRosterFile("empty.ros", new Uint8Array());
    expect(empty.ok).toBe(false);
  });

  it("exportRosterRosText / exportRosterRoszBytes：确定性，非 Legionaries 明确拒绝", () => {
    const custom = customRoster();
    expect(exportRosterRosText(custom)).toBe(exportRos(custom));
    expect(exportRosterRosText(custom)).toBe(exportRosterRosText(custom));
    const bytes = exportRosterRoszBytes(custom);
    expect(Array.from(bytes)).toEqual(Array.from(new Uint8Array(exportRosz(custom))));

    const aod: Roster<string> = {
      team: "angels_of_death",
      name: "AOD",
      points: null,
      operatives: [],
    };
    expect(() => exportRosterRosText(aod)).toThrow(/只支持 Legionaries/);
    expect(() => exportRosterRoszBytes(aod)).toThrow(/只支持 Legionaries/);

    const invalid: Roster = {
      ...custom,
      operatives: custom.operatives.slice(0, 2),
    };
    expect(() => exportRosterRoszBytes(invalid)).toThrow(RosterValidationError);
  });

  it("summarizeRoster：未声明点数写「点数未声明」，不推算点数", () => {
    const summary = summarizeRoster(defaultAlphaRoster());
    expect(summary.points).toBeNull();
    expect(rosterSummaryText(summary)).toContain("点数未声明");
  });
});

describe("Stage 50 控制器：导入待用军表 → 新开一局生效 → 导出当前军表（§55）", () => {
  it("导入军表只改界面待用状态与队伍选择，不改当前会话/状态哈希；失败保持原选择", () => {
    const custom = customRoster();
    let ui = createInitialUiState("stage50-import");
    const beforeSession = ui.session;
    const beforeHash = stateHash(beforeSession.state);

    ui = importRosterForSide(ui, "alpha", "strike.ros", encode(exportRos(custom)));
    expect(ui.session).toBe(beforeSession);
    expect(stateHash(ui.session.state)).toBe(beforeHash);
    expect(ui.alphaCustomRoster).toEqual(custom);
    expect(ui.betaCustomRoster).toBeNull();
    expect(ui.alphaTeam).toBe("legionaries");
    expect(ui.error).toBeNull();
    expect(ui.log.at(-1)?.text).toBe("导入军表");
    expect(ui.notice).toContain("Imported Strike Team");

    const snapshot = ui;
    const failed = importRosterForSide(
      snapshot,
      "alpha",
      "broken.ros",
      encode(BROKEN_XML),
    );
    expect(failed.session).toBe(beforeSession);
    expect(failed.alphaCustomRoster).toBe(snapshot.alphaCustomRoster);
    expect(failed.betaCustomRoster).toBe(snapshot.betaCustomRoster);
    expect(failed.alphaTeam).toBe(snapshot.alphaTeam);
    expect(failed.betaTeam).toBe(snapshot.betaTeam);
    expect(failed.error).toContain("broken.ros");
    expect(failed.log.at(-1)?.text).toBe("导入军表被拒绝");

    const readFailed = rejectRosterFileRead(snapshot, "beta", "bad.rosz", "读取权限被拒绝");
    expect(readFailed.error).toContain("读取失败");
    expect(readFailed.log.at(-1)?.text).toBe("导入军表被拒绝");
  });

  it("导入后点新开一局（resetGame）：干员与 rosterToOperatives 一致、同种子确定、默认局哈希不受影响", () => {
    const custom = customRoster();
    const baselineUi = createInitialUiState("stage50-reset");
    const baselineHash = stateHash(baselineUi.session.state);

    let ui = importRosterForSide(
      baselineUi,
      "alpha",
      "strike.rosz",
      new Uint8Array(exportRosz(custom)),
    );
    ui = resetGame(ui, "stage50-reset-next");
    expect(ui.error).toBeNull();
    expect(ui.alphaCustomRoster).toEqual(custom);
    expect(ui.session.seed).toBe("stage50-reset-next");
    expect(ui.session.rosters?.alpha).toEqual(custom);
    expect(ui.session.rosters?.beta).toEqual(defaultBetaRoster());

    const expectedAlpha = rosterToOperatives(custom, "alpha");
    const expectedBeta = rosterToOperatives(defaultBetaRoster(), "beta");
    expect(ui.session.state.operatives).toEqual([...expectedAlpha, ...expectedBeta]);
    expect(ui.session.state.operatives.map((op) => op.id)).toEqual([
      ...custom.operatives.map((op) => op.id),
      ...defaultBetaRoster().operatives.map((op) => op.id),
    ]);

    const firstHash = stateHash(ui.session.state);
    const again = resetGame(ui, "stage50-reset-next");
    expect(stateHash(again.session.state)).toBe(firstHash);
    expect(stateHash(ui.session.state)).not.toBe(baselineHash);

    // 未导入的自定义军表不会影响默认开局哈希
    expect(stateHash(baselineUi.session.state)).toBe(baselineHash);
    expect(stateHash(createInitialUiState("stage50-reset").session.state)).toBe(baselineHash);
  });

  it("清除自定义军表 / 切换队伍清掉不匹配军表：只改界面状态，重开后回到默认编成", () => {
    const custom = customRoster();
    let ui = createInitialUiState("stage50-clear");
    const beforeSession = ui.session;
    ui = importRosterForSide(ui, "alpha", "strike.ros", encode(exportRos(custom)));
    ui = clearCustomRoster(ui, "alpha");
    expect(ui.alphaCustomRoster).toBeNull();
    expect(ui.session).toBe(beforeSession);
    expect(ui.log.at(-1)?.text).toBe("清除自定义军表");

    ui = importRosterForSide(ui, "alpha", "strike.ros", encode(exportRos(custom)));
    const switched = setGameTeams(ui, "angels_of_death", ui.betaTeam);
    expect(switched.alphaTeam).toBe("angels_of_death");
    expect(switched.alphaCustomRoster).toBeNull();
    expect(switched.log.at(-1)?.detail).toContain("已清除不匹配的自定义军表");
    expect(switched.notice).toContain("已清除不匹配的自定义军表");
    expect(switched.session).toBe(beforeSession);
  });

  it("exportSessionRoster：导出当前会话军表为确定性 .ros / .rosz；缺军表定义或非 Legionaries 拒绝", () => {
    const custom = customRoster();
    const betaCustom: Roster = {
      ...customRoster(),
      name: "Beta Imported",
      operatives: customRoster().operatives.map((op) => ({ ...op, id: `b-imp-${op.id}` })),
    };
    let ui = createInitialUiState("stage50-export", { alphaRoster: custom, betaRoster: betaCustom });
    const ros = exportSessionRoster(ui, "alpha", "ros");
    expect(ros.file).not.toBeNull();
    expect(ros.file?.format).toBe("ros");
    expect(ros.file?.fileName).toBe("Imported Strike Team.ros");
    expect(ros.file?.text).toBe(exportRos(custom));
    expect(ros.file?.bytes).toBeNull();
    expect(ros.state.error).toBeNull();
    expect(ros.state.notice).toContain("已准备 Alpha 军表");

    const again = exportSessionRoster(ros.state, "alpha", "ros");
    expect(again.file?.text).toBe(ros.file?.text);

    const zip = exportSessionRoster(ros.state, "alpha", "rosz");
    expect(zip.file?.format).toBe("rosz");
    expect(zip.file?.fileName).toBe("Imported Strike Team.rosz");
    expect(zip.file?.text).toBeNull();
    expect(Array.from(zip.file?.bytes ?? [])).toEqual(Array.from(new Uint8Array(exportRosz(custom))));

    // 文件名清理非法字符
    const weird = createInitialUiState("stage50-name", {
      alphaRoster: { ...custom, name: 'a/b:c*?"<>|' },
    });
    const cleaned = exportSessionRoster(weird, "alpha", "ros");
    expect(cleaned.file?.fileName).toBe("a_b_c_.ros");

    // 快照恢复的会话没有保存军表定义 → 拒绝且不产生文件
    const noRosters = {
      ...ui,
      session: { ...ui.session, rosters: undefined },
    };
    const missing = exportSessionRoster(noRosters, "alpha", "ros");
    expect(missing.file).toBeNull();
    expect(missing.state.error).toContain("没有保存军表定义");

    // 非 Legionaries 会话（Angels of Death）导出被拒绝
    const aod = createInitialUiState("stage50-aod", {
      alphaTeam: "angels_of_death",
      betaTeam: "legionaries",
    });
    const aodRos = exportSessionRoster(aod, "alpha", "ros");
    expect(aodRos.file).toBeNull();
    expect(aodRos.state.error).toContain("只支持 Legionaries");
    const aodZip = exportSessionRoster(aod, "alpha", "rosz");
    expect(aodZip.file).toBeNull();
    expect(aodZip.state.error).toContain("只支持 Legionaries");

    // 独立校验：导出的 .ros 能再导入
    const reimported = importRosterFile("roundtrip.ros", encode(ros.file!.text!));
    expect(reimported.ok).toBe(true);
    if (reimported.ok) expect(reimported.roster).toEqual(custom);
  });
});
