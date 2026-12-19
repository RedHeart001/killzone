import { LEGIONARY_DATASHEETS, LEGIONARY_WEAPONS } from "../data/legionaries";
import type { KnowledgeSource, SourceChannel, SourceKind, VersionIdentity } from "./types";

/**
 * 知识源目录与基线数据集（工程台账）。
 *
 * - 官方 PDF 只登记本地路径、版本标识与页数（来源见 rules-notes.md 顶部代号表），
 *   实际文件位于被 gitignore 的 `data/sources/official/`，不入库、不分发。
 * - `team_legionary` 的结构化字段表由已核实的 `src/data/legionaries.ts` 生成，
 *   取值来自 [LG] p.1–3 数据卡与 p.4/p.14 编成列表（rules-notes §8/§13）。
 * - 社区 BattleScribe 数据仓库名与许可仍待确认（v4 附录 B / R2），因此只登记为
 *   `unknown` 源，不编造仓库地址或数据。
 */

export const LEGIONARY_DATASET_SOURCE_ID = "team_legionary";

export const OFFICIAL_PDF_PATHS: Record<string, string> = {
  lite: "data/sources/official/eng_jul25_kt_lite_rules-jmjv4hdamy-qlsqxdf83p.pdf",
  update: "data/sources/official/eng_02-12_kt_key_downloads_core_rules_update_log-jkflhrcqzs-zcnt2bj4j3.pdf",
  legionaries: "data/sources/official/eng_28-10_kill_team_team_rules_legionaries-6yndlnh6ss-sj6tq9mwfg.pdf",
  equipment: "data/sources/official/eng_02-12_kt_key_downloads_universal_equipment-nyrjml8iwn-h7nplz9nod.pdf",
  armageddon: "data/sources/official/eng_09-12_kill_team_mission_packs_killzone_armageddon-8e33xh2gbg-y0b3wynkls.pdf",
  tombWorld: "data/sources/official/eng_28-10_kill_team_mission_packs_killzone_tomb_world-pusprfnlhc-75arwn1hqp.pdf",
};

export interface SeedSourceDef {
  id: string;
  kind: SourceKind;
  channel: SourceChannel;
  title: string;
  localPath: string | null;
  localVersion: string | null;
  identity: VersionIdentity;
  /** 该源使用字段级结构化数据集（datasheet），而不是版本级比对。 */
  hasDataset?: boolean;
  /** 以本地 PDF 文件哈希作为本地指纹；文件缺失则保持 unknown。 */
  localPdfKey?: keyof typeof OFFICIAL_PDF_PATHS;
  /** 工作说明（写入报告/界面提示）。 */
  note?: string;
}

export const SEED_SOURCE_DEFS: readonly SeedSourceDef[] = [
  {
    id: "kt_lite_rules",
    kind: "core_rules",
    channel: "official_download",
    title: "Kill Team Lite Rules（[LR]）",
    localPath: OFFICIAL_PDF_PATHS.lite,
    localVersion: "kt3-lite-2025-07-23",
    identity: {
      version: "kt3-lite-2025-07-23",
      batch: "2025-07-23",
      publishedAt: "2025-07-23",
      pages: 3,
      tocHash: null,
    },
    localPdfKey: "lite",
    note: "仅版本级指纹提示；规则正文改动必须人工核对并改引擎代码",
  },
  {
    id: "kt_core_rules_update",
    kind: "core_rules",
    channel: "official_download",
    title: "Core Rules: Update Log（[UL]）",
    localPath: OFFICIAL_PDF_PATHS.update,
    localVersion: "kt3-ulog-2026-11",
    identity: {
      version: "kt3-ulog-2026-11",
      batch: "NOVEMBER '26",
      publishedAt: "2026-11",
      pages: 9,
      tocHash: null,
    },
    localPdfKey: "update",
    note: "规则版本戳 kt3-ulog-2026-11；官方更新只提示、不自动写库",
  },
  {
    id: "kt_universal_equipment",
    kind: "core_rules",
    channel: "official_download",
    title: "Universal Equipment（[UE]）",
    localPath: OFFICIAL_PDF_PATHS.equipment,
    localVersion: "kt3-ue-2026-12-02",
    identity: {
      version: "kt3-ue-2026-12-02",
      batch: "2026-12-02",
      publishedAt: "2026-12-02",
      pages: 7,
      tocHash: null,
    },
    localPdfKey: "equipment",
  },
  {
    id: LEGIONARY_DATASET_SOURCE_ID,
    kind: "datasheet",
    channel: "official_download",
    title: "Legionaries 队伍规则（[LG] 数据卡与编成）",
    localPath: OFFICIAL_PDF_PATHS.legionaries,
    localVersion: "kt3-lg-2026-10-28",
    identity: {
      version: "kt3-lg-2026-10-28",
      batch: "2026-10-28",
      publishedAt: "2026-10-28",
      pages: 15,
      tocHash: null,
    },
    hasDataset: true,
    localPdfKey: "legionaries",
    note: "字段级 diff；只有数值变更与新增条目可勾选采纳",
  },
  {
    id: "killzone_armageddon",
    kind: "mission_pack",
    channel: "official_download",
    title: "Killzone: Armageddon（[KA]，仅地形/规则页）",
    localPath: OFFICIAL_PDF_PATHS.armageddon,
    localVersion: "kt3-ka-2026-12-09",
    identity: {
      version: "kt3-ka-2026-12-09",
      batch: "2026-12-09",
      publishedAt: "2026-12-09",
      pages: 6,
      tocHash: null,
      missionCount: 0,
      missions: [],
    },
    localPdfKey: "armageddon",
    note: "本地 PDF 不含任务图与计分；missionCount=0 仅记录免费件实况（rules-notes §12）",
  },
  {
    id: "killzone_tomb_world",
    kind: "mission_pack",
    channel: "official_download",
    title: "Killzone: Tomb World（[TW]，Close Quarters 规则页）",
    localPath: OFFICIAL_PDF_PATHS.tombWorld,
    localVersion: "kt3-tw-2026-10-28",
    identity: {
      version: "kt3-tw-2026-10-28",
      batch: "2026-10-28",
      publishedAt: "2026-10-28",
      pages: 9,
      tocHash: null,
      missionCount: 0,
      missions: [],
    },
    localPdfKey: "tombWorld",
    note: "本地 PDF 不含任务图与计分；missionCount=0 仅记录免费件实况（rules-notes §12）",
  },
  {
    id: "bsdata_kt",
    kind: "datasheet",
    channel: "community_repo",
    title: "社区 BattleScribe 数据仓库（第 3 版，仓库名待确认）",
    localPath: "data/sources/community",
    localVersion: null,
    identity: {},
    note: "仓库名与许可待确认（v4 附录 B / R2）：建表层允许为空，不编造数据",
  },
];

function numericField(value: number): string {
  return String(value);
}

/**
 * 从已核实的 `LEGIONARY_DATASHEETS` / `LEGIONARY_WEAPONS` 生成字段级基线表。
 * 只导出数据卡上的规则数值与结构化字段；不包含规则原文。
 */
export function buildLegionariesDataset(): Record<string, string> {
  const out: Record<string, string> = {};

  const roles = Object.keys(LEGIONARY_DATASHEETS).sort();
  for (const role of roles) {
    const ds = LEGIONARY_DATASHEETS[role as keyof typeof LEGIONARY_DATASHEETS];
    const prefix = `operative.legionary.${role}`;
    out[`${prefix}.apl`] = numericField(ds.apl);
    out[`${prefix}.moveIn`] = numericField(ds.moveIn);
    out[`${prefix}.save`] = numericField(ds.save);
    out[`${prefix}.wounds`] = numericField(ds.wounds);
    out[`${prefix}.leader`] = ds.leader ? "true" : "false";
    out[`${prefix}.unique`] = ds.unique ? "true" : "false";
    out[`${prefix}.forbiddenMarks`] = JSON.stringify(ds.forbiddenMarks);
    out[`${prefix}.allowedLoadouts`] = JSON.stringify(ds.allowedLoadouts);
  }

  const weaponIds = Object.keys(LEGIONARY_WEAPONS).sort();
  for (const id of weaponIds) {
    const w = LEGIONARY_WEAPONS[id]!;
    const prefix = `weapon.legionary.${id}`;
    out[`${prefix}.kind`] = w.kind;
    out[`${prefix}.atk`] = numericField(w.atk);
    out[`${prefix}.hit`] = numericField(w.hit);
    out[`${prefix}.dmgNormal`] = numericField(w.dmgNormal);
    out[`${prefix}.dmgCrit`] = numericField(w.dmgCrit);
    out[`${prefix}.rangeIn`] = w.rangeIn === null ? "null" : numericField(w.rangeIn);
    out[`${prefix}.rules`] = JSON.stringify(w.rules);
  }

  const sorted: Record<string, string> = {};
  for (const key of Object.keys(out).sort()) sorted[key] = out[key]!;
  return sorted;
}

export function sourceToSeedIdentity(source: KnowledgeSource): VersionIdentity {
  return {
    version: source.localVersion,
    ...(source.kind === "lore" ? { title: source.title } : {}),
  };
}
