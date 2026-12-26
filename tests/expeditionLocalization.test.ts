import { describe, expect, it } from "vitest";
import { AOD_DATASHEETS, AOD_WEAPONS } from "../src/data/angelsOfDeath";
import { LEGIONARY_DATASHEETS, LEGIONARY_WEAPONS } from "../src/data/legionaries";
import { localizeGameView, operativeZh, zhDeep, zhText } from "../src/ui/zhTerms";
const han = /[\u3400-\u9fff]/;
describe("中文显示边界：不把翻译写回规则数据", () => {
  it("两队所有职责与武器档案名都有中文显示；内部数据未变", () => {
    const names = [...Object.values(AOD_DATASHEETS).map((x) => x.name), ...Object.values(LEGIONARY_DATASHEETS).map((x) => x.name), ...Object.values(AOD_WEAPONS).map((x) => x.name), ...Object.values(LEGIONARY_WEAPONS).map((x) => x.name)];
    const missed = names.filter((name) => !han.test(zhText(name)) || /[A-Za-z]{3,}/.test(zhText(name)));
    expect(missed, "存在未翻译的职责/武器档案名").toEqual([]);
    expect(AOD_WEAPONS.stalker_bolt_rifle_heavy.name).toBe("Stalker bolt rifle (heavy)");
  });
  it("武器多档案、队伍、战规与操作提示在短语中替换", () => {
    expect(zhText("Stalker bolt rifle (heavy)")).toBe("潜行者爆弹步枪（重型）");
    expect(zhText("Stalker bolt rifle (mobile)")).toBe("潜行者爆弹步枪（机动）");
    expect(zhText("Heavy bolter (focused)")).toBe("重型爆弹枪（聚焦）");
    expect(zhText("Angels of Death 对 Legionaries · SHARPSHOOTER")).toBe("死亡天使 对 军团战士 · 神射手");
    expect(zhText("激活 Alpha Angels of Death a-1 · 选定 Engage（交战）")).not.toContain("Angels of Death");
    expect(operativeZh("AOD Heavy Intercessor Gunner")).toBe("死亡天使·重型仲裁者枪手");
  });
  it("战报深拷贝与动作显示副本不修改原对象", () => {
    const original = { title: "Stalker bolt rifle (heavy)", result: { winner: "alpha", lines: ["Plasma pistol (supercharge)"] } };
    const shown = zhDeep(original);
    expect(shown.title).toBe("潜行者爆弹步枪（重型）"); expect(shown.result.lines[0]).toBe("等离子手枪（超载）");
    expect(original.title).toBe("Stalker bolt rifle (heavy)"); expect(original.result.lines[0]).toBe("Plasma pistol (supercharge)");
    const bar: any = { sections: [{ title: "动作", hint: "Heavy bolter (sweeping)", options: [{ label: "激活 a-1 · 选定 Engage（交战）", key: "raw-action-key" }] }], moveModes: [{ move: "reposition", label: "重新部署" }] };
    const view: any = { actionBar: bar, operatives: [], activationQueue: { teams: [] }, deployPreview: null, movePreview: { legal: false, reason: "Stalker bolt rifle (heavy)", edge: "raw" } };
    const shownView: any = localizeGameView(view);
    expect(shownView.actionBar.sections[0].hint).toBe("重型爆弹枪（扫射）");
    expect(shownView.actionBar.sections[0].options[0].label).not.toContain("Engage");
    expect(shownView.actionBar.sections[0].options[0].key).toBe("raw-action-key");
    expect(shownView.movePreview.reason).toBe("潜行者爆弹步枪（重型）");
    expect(shownView.movePreview.edge).toBe("raw");
    expect(view.movePreview.reason).toBe("Stalker bolt rifle (heavy)");
  });
});
