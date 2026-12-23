# KillZone Local 后续执行计划（封存版）

> 封存时间：2026-12-22（Asia/Shanghai）
> 计划基线：`main @ d27922b`（Stage 60 收尾），工作区干净；`typecheck` 通过、`pnpm test` 75 文件 / 771 项通过、`pnpm build` 通过、冻结旧回放 133 步终态哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。
> 文档性质：本文件是封存的执行计划与分析记录；除本文件外不代表已开始改动任何代码。
> 配套阅读：`PROGRESS.md`（阶段进度）、`rules-notes.md`（规则口径与来源）。
> 本计划采用「默认推断」：上一轮列出的待确认问题均按推荐口径锁定（见 §1），除非明确改口，否则按本文件直接执行。

---

## 0. 一页摘要

- **主顺序**：`Stage 61 Command Re-roll` → `Stage 62 AND THEY SHALL KNOW NO FEAR` → `Stage 63 INDOMITUS + TRANSHUMAN PHYSIOLOGY` → `Stage 64 Combat Doctrine 家族` → `Stage 65 WRATH OF VENGEANCE` → `Stage 66 装备系统地基 + AOD Faction Equipment` → `Stage 67 AOD 数据卡专属能力`。
- **主线逻辑**：先把「掷骰后响应窗口」做成通用地基（Stage 61），再清 Angels of Death 剩余 ploy，再补装备与数据卡能力；每一步都复用前一步的窗口/状态机制，避免反复改动 Shoot/Fight 主流程。
- **S3 任务模式独立成线**：`S3-0 设计探针（地图转译样本 + 地形模型方案 + go/no-go）` → `S3-1 Approved Ops 核心框架` → `S3-2 其余 Crit Op / Tac Op / initiative 卡` → `S3-3 地形扩展 + 地图数据管线 + 首张真图 + 任务开局 UI`。S3 不在 S3-0 验收前写引擎代码。
- **首个 killzone 选择**：`Killzone: Hivesprawl`（理由：Approved Ops 2026 官方 Tournament Companion 本地 PDF 同时含 6 张地图与完整地形规则，来源可完全自证；同时它也是 2026 赛季最新 killzone）。
- **不做的项（本计划期内）**：3D 棋盘、其它 kill team、LLM 新能力、`.ros` 多 force、AI 自动推演暂停、contest 几何改动（维持工程近似并记录）、TP1 SUPPORT +3″（缺 SUPPORT 规则族，留待依赖它的能力出现时一并实现）。

---

## 1. 锁定假设（原「待确认问题」的默认口径）

| 编号 | 议题 | 锁定口径 | 说明 |
|---|---|---|---|
| G1 | Command Re-roll 同一掷骰窗口多次使用 | **允许**：同一掷骰窗口内可对**不同骰子**多次使用（每次 1CP、每次重掷 1 枚）；**同一枚骰子只能重掷一次**；直到双方连续 pass / 无可用 CP / 无可用骰子为止 | 规则只豁免“每 TP 一次”；核心规则明确“任何骰子不得重掷超过一次、必须接受新结果、重掷发生在保留/弃置前” |
| G2 | Command Re-roll 的 AI 策略 | **AI 确定性跳过**（不主动花 CP），与既有效用/AI 不主动使用 ploy 的先例一致；窗口动作只在人类/显式动作入口使用 | 未来若需 AI 会用，再单独立项改 AI 估值 |
| G3 | S3 任务包基线 | **Approved Ops 2026**（2026-12-19 发售）：9 Crit Ops、12 Tac Ops、Kill Op、Primary Op、每项 6VP 上限、initiative 卡 | 当前赛季官方主任务包；规则以官方卡包为最终依据 |
| G4 | S3 首 killzone 与地图来源 | 首做 **Killzone: Hivesprawl**；地图取**本地官方 Companion PDF** 的 6 张图卡（p.10–12）做 1″ 网格标定 + 人工复核；Wahapedia 卡图只作对照；**卡图不入库**，只入库派生坐标与标定记录 | 官方免费 PDF 可完全自证；不编造坐标 |
| G5 | 来源可信度顺序 | 本地官方 PDF ＞ 官方网页/免费 PDF ＞ Wahapedia/媒体评测（二手，标注）/ 社区数据集（仅技术参考，不作为权威坐标或规则） | 保持项目“来源可核对、不伪造”的纪律 |
| G6 | 规则版本 | 以本地 `CORE RULES: UPDATE LOG`（ERRATA NOVEMBER '26）与 `[AOD] p.9–10` 勘误为准；旧 `[LR]` 与勘误冲突处以更新日志为准 | 已核对：AOD 本地数据已反映 p.10 勘误（如 Heavy Intercessor Gunner Move 5″、Bolt pistol、Dueller 等） |
| G7 | S3 开工门 | 只有 S3-0 交付并通过 go/no-go 后才写 S3 引擎代码；若地形模型/坐标精度不达标，允许只做 S3-1/S3-2 的 ops 框架（用合成地图测试），暂缓真实地图 | 防止在数据未定时返工 |
| G8 | 兼容性底线 | 新字段一律**可选、按需写入**；未使用新规则的旧状态/旧快照/旧回放哈希不变；冻结 133 步回放不变；所有测试不联网 | 沿用 M9 既有纪律 |

---

## 2. 现状与依据

### 2.1 本地现状（核对结论）

- **已完成**：M0–M8；Stage 16–60。Legionaries 8 条 ploy 全部接入；AOD 8 条 ploy 数据登记（仅 Shock Assault 接入）；Astartes、8 项 Chapter Tactics、官方基座、Fight assist、`.ros/.rosz`、LLM 设置与棋盘意图、知识库校验台已落地。
- **规则缺口**：Command Re-roll 未接入；AOD 其余 7 条 ploy 未接入；装备系统（战前选至多 4 项）不存在；AOD 4 项 Faction Equipment 与 7 项数据卡能力未接入；Legionaries 数据卡能力未接入。
- **S3 结构性缺口**：
  1. 生产 `MISSION_REGISTRY` 为空、界面无任务开局入口；引擎 `missionRules` 只覆盖 Hivestorm 形制（transmitting VP / TP 修正 / 进度与任务动作）。
  2. Approved Ops 2026 需要的 Kill Op、Crit Op、Tac Op、Primary Op、每项 6VP 上限、TP 掷先手与 initiative 卡全部未建模。
  3. 地形模型是「2D 轮廓 + 单一 kind（blocking/heavy/light/accessible/ceiling/vantage/exposed/insignificant）」，没有多层高度、没有 Electrified / Obscuring / Barred / Bunker 等规则族。
  4. 地图只存在于图片（官方 Companion 与 Wahapedia 卡图），没有文本坐标。
- **已确认的 CP 枚举预留**：`CP_REASONS` 已包含 `"command_re_roll"`，`CpReason` 可直接复用，无需改台账审计口径。
- **冻结回放确认**：`tests/fixtures/legacy-open-play-replay.json` 的 133 步只有 activate / end_activation / deploy / pass_gambit / spend_cp / roll_initiative / choose_initiative / start_deployment / choose_drop_zone / strategic_gambit，**不含 Shoot / Fight**，因此新增掷骰窗口不会改变它。

### 2.2 本轮联网检索的关键来源

| 来源 | 关键结论 | 用途 / 可信度 |
|---|---|---|
| [Approved Ops 2026 Tournament Companion（官方 PDF）](https://assets.warhammer-community.com/eng_09-12_kill_team_approved_ops_2026_key_downloads_tournament_companion-vhztk7wb6x-msxmxtfjb5.pdf)（本地 `data/sources/official/missions/approved_ops_2026.pdf` 同内容） | 12 页；含 Killzone: Hivesprawl 共 11 件地形（4×manufactorum ruins、4×ruin corners、2×galvanic pylons、2×rockcrete barricades、capacitor cluster、shock array、generator shrine）及其规则；新增 **Electrified**（攀爬受 D3+1 伤害）与 **Obscuring**（整段阻挡则 obscured）；6 张 Hivesprawl 地图为图片 + 1″ 网格 + 字母件标号 | **官方**；Hivesprawl 地形与地图的权威来源 |
| [Warhammer Community：Approved Ops 2026 发布文](https://www.warhammer-community.com/en-gb/articles/kgxjgcwa/shake-up-your-games-with-kill-team-approved-ops-2026/)＋零售页 | 2026-12-19 发售；9 Crit Ops（Secure/Loot/Transmission + 6 新）、12 Tac Ops（4 原型各 3）、18 张新图（Armageddon/Volkus/Tomb World 各 6）；Companion 另含 Hivesprawl 6 图 | **官方**；确定版本基线 |
| [Wahapedia：Approved Ops 2026](https://wahapedia.ru/kill-team3/the-rules/approved-ops-2026) | 已收录完整 Set Up / Kill Op 表（5–14 人；6 人民队 Grade3=3）/ 9 Crit Op 的行动与计分 / 12 Tac Op 摘要与分类 / Primary Op（TP1 Gambit 秘密选择，终局按该 Op VP 一半向上取整加分）/ 每项 6VP 上限 / 24 张地图卡图片 URL（`2026Armageddon1-6.png`、`2026Volkus1-6.png`、`2026Tomb-World1-6.png`、`2026Hivesprawl1-6.webp`） | **二手转录**，需官方卡包复核；S3-1/S3-2 的数据草案来源 |
| 实测 Wahapedia 地图卡（如 `2026Armageddon1.png`，743×550） | 图卡含完整 30″×22″ 1″ 方格、A–N 件标号、3 个 objective 标记、双方 4″ 部署区与领土色带，可做栅格标定 | 证明图片转译可行；坐标需复核 |
| [Wahapedia：Core Rules](https://wahapedia.ru/kill-team3/the-rules/core-rules/)（标注 June 2026）＋本地 `[LR] p.1` | Command Re-roll 原文：1CP，Firefight ploy，掷完自己的攻击/防御骰后使用，重掷其中一颗；Ploy 总则：除 Command Re-roll 外每 TP 每种一次；重掷：不得重掷超过一次、必须接受新结果、发生在保留/弃置前、多人可重掷时从 initiative 方开始交替直到连续 pass；**掷骰前自动保留的骰子（cover save、Accurate 等）不能被重掷** | **官方规则（经 Wahapedia 转录）+ 本地免费规则互证**；Stage 61 依据 |
| [digitalghost/WHKT-dice](https://github.com/digitalghost/WHKT-dice)（Apache-2.0） | 含 Volkus 2025 六张地图 JSON（drop zone / objectives / 地形矩形与高程，来源自述为 TTS + OBJ 拟合） | **社区**；只参考 schema 与标定思路，不采用其坐标 |
| 本地 `armageddon.pdf`、`killzone_tomb_world`、`volkus_compound` 等 | Armageddon 有 Barred / Bunker 进驻 / Searchlight；Tomb World 已有 hatch/breach/teleport 引擎基础；Volkus 基础规则本地不全 | 用于 S3 选型评估 |

### 2.3 仍缺失的资料

1. **官方 Approved Ops 2026 实体卡包/地图折页原文**：Wahapedia 转录需用官方材料复核（尤其 Tac Op 全文、initiative 卡、地图细节）。
2. **官方地图坐标**：只有图片，需转译；无官方文本坐标。
3. **完整 Core Book**：本地仅有 Lite Rules + Update Log；contest 几何、掩体细节等仍是工程近似。
4. **Volkus 主地形规则**：本地仅 Compound 升级；若未来选 Volkus 需补。
5. **AOD 数据卡能力原文的干净文本**：本地 PDF 有（p.1–3），但解析文本有乱码，接入前需人工按页校录（非网络缺失）。

---

## 3. 总体路线与依赖关系

```text
规则线（主线）
  Stage 61 Command Re-roll（通用掷骰后响应窗口）
      ├─> Stage 62 AOD：AND THEY SHALL KNOW NO FEAR（静态，无依赖，可与 61 并行设计，但排在 61 后提交）
      ├─> Stage 63 AOD：INDOMITUS + TRANSHUMAN PHYSIOLOGY（复用防御骰响应窗口）
      │       └─> Stage 66 装备系统（Purity Seals / Auspex / Tilting Shields / Chapter Reliquaries）
      ├─> Stage 64 AOD：COMBAT DOCTRINE / ADJUST DOCTRINE / ADAPTIVE TACTICS（新状态）
      │       └─> Stage 67 AOD：数据卡能力（Heroic Leader / Doctrine Warfare 等）
      └─> Stage 65 AOD：WRATH OF VENGEANCE（反制多动作）
              └─> Stage 66（Chapter Reliquaries 依赖 65）

S3 任务模式线（独立里程碑，独立提交序列）
  S3-0 设计探针（只分析 + 样张，不改引擎） ──go/no-go──> S3-1 Approved Ops 核心框架（合成地图测试）
      ──> S3-2 其余 Crit Op / Tac Op / initiative 卡
      ──> S3-3 地形模型扩展 + 地图数据管线 + Hivesprawl 6 图 + 任务开局 UI
```

**排序理由**

1. **Stage 61 是最强杠杆**：它是全体队伍通用的核心 CP 机制，且「掷骰后响应窗口」是 AOD `INDOMITUS`、`TRANSHUMAN PHYSIOLOGY`、`PURITY SEALS`、`TILTING SHIELDS`、部分数据卡能力共同的基础设施；先做它，后面每个阶段只做「往窗口里加反应」，不用反复改 Shoot/Fight 主流程。
2. **Stage 62 静态且便宜**：纯「无视 Injured 变化」，能顺手把 AI 的受伤估值口径理顺。
3. **Stage 64 状态改动最大**：需要 Doctrine 状态、条件 Balanced、临时 Chapter Tactic；单独成阶段，避免与窗口改动混在一起。
4. **装备系统（Stage 66）必须先立框架再加装备**：目前项目没有任何「战前选装备」状态；框架（可选状态 + 快照 + UI 选择器 + 每 TP 使用次数记录）比单件装备本身工作量大，应先设计后分批接入。
5. **S3 单独立项**：Approved Ops 2026 牵动任务 ops 框架、initiative 卡、装备选择、地形多层模型与地图坐标，体量远大于单个规则阶段；S3-0 探针成本低、能尽早给出 go/no-go 结论，可与规则线并行分析。

---

## 4. 通用执行规范（每个 Stage 的 Definition of Done）

1. **来源可核对**：新增规则/数据在 `rules-notes.md` 写明来源（PDF 页码或 URL + 抓取日期）；二手来源显式标注「二手，待官方核对」。
2. **纯函数与向后兼容**：状态新字段一律可选，只在功能实际使用时写入；未使用的新状态/旧快照/旧回放哈希不变；冻结 133 步旧回放保持不变。
3. **单入口纪律**：UI 与引擎之间仍只有 Action 单入口；`commit` 静态审查只在 `engineBridge.applyAction` 出现一次；零 `NEXT_PUBLIC_`；测试不联网。
4. **动作可重建**：新动作进 `ActionKind` + `ActionSpec`，`actionFromSpec` 可重建；快照 `validateState` 校验新可选状态形状并拒绝畸形数据。
5. **界面与 AI**：`legalActionsFor` 生成候选与中文文案、成本显示；AI `enumerateCandidates` 给出确定性候选（默认不主动花 CP / 确定性跳过窗口）；AI 效用若涉及新规则要同口径更新。
6. **测试**：新增阶段专属测试文件（`tests/m9<Feature>.test.ts` + 必要 UI `jsdom` 测试）；覆盖合法/拒绝矩阵、窗口边界、快照往返、`replayGame` 一致性、旧状态不变；全量 `pnpm test` 通过。
7. **验收命令**：`pnpm typecheck`、`pnpm test`、`pnpm build`、冻结旧回放哈希核对。
8. **文档**：`rules-notes.md` 新增对应编号节（Stage 61 = §66，依次递增）；`PROGRESS.md` 更新「最近完成」「验证基线」「阶段表」「缺口」「后续顺序」。
9. **提交**：每阶段两次提交——`feat: ...（Stage N）` 与 `docs: 更新进度记录到 Stage N`；随后 `git push origin main` 并确认同步。
10. **不做无关重构**：每阶段只触碰该阶段需要的文件；顺手发现的旧问题记入 `PROGRESS.md` 缺口，不在本阶段扩大范围。

---

## 5. 规则线阶段详细方案

### Stage 61：Command Re-roll + 通用掷骰后响应窗口（§66）

**目标**：接入所有队伍通用的 Command Re-roll Firefight ploy，并把「掷骰后、保留/分配前可插入响应」的机制做成可复用的通用窗口。

**规则口径（[LR] p.1 + Core Rules）**

- Command Re-roll：1CP，Firefight ploy；在己方掷完**攻击骰或防御骰**后使用，重掷其中**一枚**己方骰子。
- 限制与细节：
  - 每枚骰子只能重掷一次（含此前被武器规则自动重掷过的骰子）；必须接受新结果；重掷发生在保留/弃置之前。
  - 掷骰前自动保留的骰子（cover save、Accurate 等没有骰面数值的骰子）不能重掷，不进可重掷集合。
  - Command Re-roll **不受**“每 TP 每种 ploy 一次”限制：不写 `firefightPloysUsed`，只按次扣 1CP，`cpReason: "command_re_roll"`（`CP_REASONS` 已预留该值），写 `cpLedger`。
  - 同一窗口内可对不同骰子多次使用（G1）；直到可行动方 pass / 无 CP / 无可用骰子。Fight 中若双方都可能重掷，从**有 initiative 的一方**开始交替「重掷一枚或 pass」，双方连续 pass 后关闭窗口（G1）。
  - 仅 Firefight phase 可用；只能在己方掷出的骰子上使用（Shoot 攻击骰后只有攻方可用；防御骰后只有守方可用）。

**状态与动作设计（实现时以最终字段名为准，语义锁定）**

- 新增可选字段 `GameState.pendingRollWindow?: PendingRollWindowState`：
  - `kind`：`"shoot_attack" | "shoot_defence" | "fight_attack"`（Fight 双方攻击骰在同一窗口交替）；
  - `context`：触发动作与继续结算所需信息（动作类型 `shoot` / `fight` / `hatchway_fight` / `on_guard_interrupt`、行动者/目标/武器、当前目标序号（Blast/Torrent 序列）、已累计的先手与日志等）；
  - `dice`：按方/角色保存骰子列表（骰面值、当前分类 normal/critical/fail、是否已重掷 `rerolled`、是否自动保留/非骰子来源）；
  - `reactions`：本窗口可用的反应类型集合（Stage 61 仅 `command_re_roll`；为 Stage 63/66 预留扩展点）；
  - `turn`：当前可行动方（Shoot 固定为掷骰方；Fight 按 initiative 起始交替）；`passed`：各方是否已 pass；
  - `continuation`：窗口关闭后恢复原结算所需的剩余数据（防守骰、分配、伤害、日志、控制后续等），与 `pendingUnendingBloodshed` 同思路。
- 新动作：
  - `command_re_roll`：spec 携带 `dieIndex`（在窗口骰池中的下标）；只有当前可行动方、窗口存在且该骰可重掷（未重掷、非自动保留）时合法；`apply` 用引擎 RNG 掷 1D6、写回骰面并标记 `rerolled`；扣 1CP + 写 `cpReason: "command_re_roll"` 台账；重掷后骰面立即按当前 Hit/Save/规则分类。
  - `pass_command_reroll`：0AP / 0CP，标记该方本窗口已 pass；Fight 轮到对方，若双方连续 pass 则关闭窗口并继续原结算；Shoot 中掷骰方 pass 即关闭。
- 窗口打开条件：掷骰步骤结束后，若该方可行动且 `cp ≥ 1` 且骰池有至少一枚可重掷骰子，则停在该窗口（不立即继续结算）；否则按原逻辑直接算完。若没有任何一方可能行动，不写 `pendingRollWindow`，保持与旧行为一致。
- 继续结算：窗口关闭时统一由其 continuation 完成原 Shoot/Fight 的后续步骤（Shoot：防御骰 → 分配 → 伤害/失能；Fight：交替 Strike/Block/Unending Bloodshed 等），原动作 AP / 武器 / 台账只在原动作 commit 时记一次，响应步骤不重掷（除非使用 CR）且不重复计费。
- 与既有机制的关系：
  - `Fickle Fates` 第二段、`HARDY` 等「掷骰时/掷骰后自动转换」目前发生在 `rollDefenceDice` 内部；Stage 61 实现时需核对与 CR 窗口的先后，优先保持既有自动转换的既有输出（旧测试/旧回放输出不变），并在 `rules-notes` 写明口径。
  - 与 `pendingUnendingBloodshed`：Fight 中先经过 CR 窗口，再进入 Strike 交替（以及可能的失能前窗口）；两者不共存于同一时刻（加校验）。
  - 与反应类武器规则（Balanced/Ceaseless/Relentless 在掷骰内自动重掷）：这些骰子已在掷骰时处理并置 `rerolled`，不再进入 CR 可重掷集合（符合“不得重掷超过一次”）。
- UI / AI：
  - `legalActionsFor`：窗口期间只给出本窗口合法反应——对每枚可重掷骰给出「Command Re-roll：重掷第 N 枚骰（当前值 X）」与「放弃重掷（pass）」；`describeAction` / `buildPhaseIndicator` 显示窗口说明、可重掷骰与剩余 CP；按钮归入诡计区并标「1CP」。
  - AI：`enumerateCandidates` 在窗口期间只生成 `pass_command_reroll`（G2）；`driver`/`fallbackAction` 优先处理窗口，保证 AI 自演不会卡在窗口。
- 兼容与迁移（重要）：
  - 冻结 133 步旧回放不含 Shoot/Fight，不受影响。
  - 既有测试中有不少 `commit(state, shoot(...) / fight(...))` 且默认 CP=2 的用例会开始停在窗口：统一在测试侧加 `commitWithAutoPass`（循环对窗口 pass）之类的辅助；新增专门测试才显式操作窗口。
  - AI 推演与 `ai-game` 路由会在每步后自然遇到窗口并 pass；需要更新相关既有测试的步数/终局断言。
  - 回放：`replayGame` 按记录逐步重放（含窗口步骤）；对旧格式中含 Shoot/Fight 的旧回放，可选做只读兼容 shim：若当前状态有待处理窗口且下一条记录不是窗口动作，则视为自动 pass 再继续（不耗 CP/RNG），并写测试说明；新录回放一律显式记录窗口步骤。

**涉及文件（预计）**：`src/engine/types.ts`、`actionSpec.ts`、`actions.ts`、`combat.ts`、`engine.ts`、`snapshot.ts`、`replay.ts`（如需 shim）、`src/engine/ploys.ts`（通用 ploy 常量）、`src/data/ploys.ts`（通用 `COMMAND_RE_ROLL` 数据常量，不挂队伍列表）、`src/ui/engineBridge.ts`、`viewModel.ts`、`ActionPanel.tsx`（如需）、`src/ai/candidates.ts`、`driver.ts`、`utility.ts`（若估值涉及）；测试新增 `tests/m9CommandReRoll.test.ts`、`tests/m9CommandReRollUi.test.tsx`，并批量更新受影响旧测试辅助。

**测试清单（至少）**

- 规则数据：Command Re-roll 常量（1CP、firefight、通用、不设每 TP 次数）。
- 合法使用：Shoot 攻击骰后重掷 fail 变成功 → 伤害/结果按新骰面；防御骰后重掷 fail；重掷后必须接受更差结果；`cpLedger` 写 `command_re_roll` 且不写 `firefightPloysUsed`。
- 多次使用：同一窗口对两枚不同骰子各用一次、扣 2CP；同一枚骰第二次使用被拒；无 CP 后窗口自动关闭。
- 非法：非窗口期使用、非当前可行动方、非掷骰阶段、已重掷骰、自动保留的 cover save/Accurate 骰、错误 `dieIndex`、畸形 ActionSpec 全部拒绝且状态哈希不变。
- Fight 交替：双方有 CP 时从 initiative 方起交替；pass 后对方可重掷；双方连续 pass 关闭；initiative 归属不同时的起始方正确。
- 流程：Shoot（单体、Blast/Torrent 多目标、Hot）、Fight（普通、Hatchway、on guard 打断）、反制中的 Shoot/Fight 均能进入并退出窗口；`pendingUnendingBloodshed` 不冲突。
- 快照/回放：窗口中途导出/导入快照往返哈希一致并校验畸形窗口；`replayGame` 复现一致；旧状态/旧快照/冻结 133 步回放不变；AI 只生成 pass。
- UI（jsdom）：窗口出现可重掷按钮与放弃按钮，点击后 CP/骰面/结算变化正确。

**验收**：`pnpm typecheck`、`pnpm test`、`pnpm build` 全通过；冻结旧回放 133 步哈希不变；`rules-notes.md` §66 + `PROGRESS.md`；feat + docs 提交并推送。

---

### Stage 62：AOD `AND THEY SHALL KNOW NO FEAR`（§67）

**目标**：接入 [AOD] p.6 Strategy ploy「AND THEY SHALL KNOW NO FEAR」：友方 ANGEL OF DEATH 干员忽略 Injured 带来的属性变化（含武器属性）。

**口径**

- Strategy ploy，1CP，作为 Strategic Gambit 使用，效果持续到本 TP 结束（沿用现有 Strategy ploy 机制与每 TP 一次记录）；数据已在 `src/data/ploys.ts`（`implemented: false` 改为 `true`，登记 effects）。
- 忽略范围以 `[LR] p.2` 的 Injured 效果为准：Move −2″、武器 Hit 变差 1（`effectiveMoveIn`、`effectiveHitStat` / `rollAttackDice` / Hot 生效 Hit / AI 观测与效用）；不含其他非 Injured 来源的修正。
- 实现：在 `src/engine/ploys.ts` 增加类似 `implacableIgnoresInjured` 的 `aodIgnoresInjured(state, op)`（队伍/关键词 + 本 TP 已用 ploy），接到所有 Injured 判定点；AI 侧 `observation` / `utility` 的受伤命中与移动估值同步。
- UI：作为 AOD 可用 Strategy ploy 候选出现；描述显示名称与效果；不生成独立 firefight 占位（本就是 strategy）。
- 测试：合法使用后 Injured AOD 干员 Move/Hit 恢复正常、其他队不受影响；策略步骤/已有策略 ploy 交互；快照/重放；AI 估值同口径；旧状态/旧回放不变。

---

### Stage 63：AOD `INDOMITUS` + `TRANSHUMAN PHYSIOLOGY`（§68）

**目标**：在 Stage 61 的防御骰响应窗口上，接入两条 AOD 防御型 Firefight ploy。

**口径**

- 两条均为 Firefight ploy、1CP、每 TP 每方一次（写 `firefightPloysUsed`，用 `cpReason: "firefight_ploy"`）；只能在**敌方射击友方 ANGEL OF DEATH 干员**时的 Roll Defence Dice 步骤/之后使用；**不生成独立 `firefight_ploy` 占位**（由窗口动作触发，独立使用被拒）。
- `INDOMITUS`（[AOD] p.6）：「Whenever an operative is shooting a friendly ANGEL OF DEATH operative, if you roll two or more fails, you can discard one of them to retain another as normal success instead.」
  - 条件：本次防御骰（掷出的骰子，不含自动保留的 cover save）中 fail ≥ 2。
  - 效果：弃 1 枚 fail，并把另 1 枚 fail 保留为 normal success（fail −1，normal +1）；不改骰面数值（不涉及重掷，可与 CR 共存，顺序由玩家在窗口内决定；若先 CR 改变了 fail 数，需按当时骰面重判条件）。
- `TRANSHUMAN PHYSIOLOGY`（[AOD] p.7）：「Use this firefight ploy when an operative is shooting a friendly ANGEL OF DEATH operative, in the Roll Defence Dice step. You can retain one of your normal successes as a critical success instead.」
  - 条件：本次防御结果中至少有 1 枚 normal success；效果：normal −1，critical +1。
  - **口径（待官方 FAQ，先按此实现并记录）**：可选的 normal success 同时包含掷出的成功骰与掩体自动保留的 normal success（规则文字为 “retain one of your normal successes… instead”，与仅禁止重掷自动保留骰的问答不冲突）；若日后官方澄清仅限掷出骰，再收紧。
- 窗口整合：Stage 61 的 `pendingRollWindow` 在防御骰步骤对 AOD 防守方同时提供可用反应（`command_re_roll`、`indomitus`、`transhuman_physiology`，各自受 CP/每 TP 一次/条件约束）；玩家可顺序使用不同反应（例如先 Transhuman 再 Command Re-roll 其他骰），每次应用后重新计算可用集合；全部 pass 或无可用反应时关闭。
- 与 `FICKLE FATES` 等自动转换的先后按 Stage 61 锁定口径执行，并在 §68 写明。
- AI：窗口期间仍只生成 pass（G2）；`observation` / `utility` 若估算防御结果，可保持简化并在文档标注（与既有效用模型同口径）。

**涉及文件**：`src/data/ploys.ts`（两条 `implemented: true`）、`src/engine/actions.ts` / `engine.ts`（窗口动作与触发校验）、`combat.ts`（防御骰结果可延迟到窗口关闭后定型）、`types.ts` / `actionSpec.ts` / `snapshot.ts`、`src/ui/*`、`src/ai/candidates.ts`、`driver.ts`。测试：`tests/m9AodDefencePloys.test.ts`（可合并在一个文件）+ UI 测试。

**测试清单**：两条的合法使用与扣 CP/写已用；fail<2 / 无 normal 时不可用；非 AOD 目标、非射击、非防守方、本 TP 已用、CP 不足拒绝且哈希不变；与 CR 的组合顺序；cover save normal 改 critical 的口径用例；独立 `firefight_ploy` 拒绝；快照/重放一致；旧状态/旧回放不变。

---

### Stage 64：AOD `COMBAT DOCTRINE` / `ADJUST DOCTRINE` / `ADAPTIVE TACTICS`（§69）

**目标**：接入 AOD 的 Doctrine 家族与临时 Chapter Tactic 替换。

**口径（[AOD] p.6，含 p.9–10 勘误与后续数据卡能力接口）**

- `COMBAT DOCTRINE`（Strategy，1CP）：Gambit 步骤选择一种 Doctrine，持续至本 TP 结束：
  - Devastator：友方 AOD 干员**射击距离其 6″ 以外**的目标时，其武器获 Balanced；
  - Tactical：射击**距离其 6″ 以内**的目标时，其武器获 Balanced；
  - Assault：**近战或反击（fighting or retaliating）**时，其武器获 Balanced。
  - 条件按每次攻击判定（距离取「射击目标与干员的距离」；与 Fight assist / 掩体等既有几何同口径）；Balanced 只对本次攻击掷骰生效，不改写武器数据。
- `ADJUST DOCTRINE`（Firefight，1CP）：友方 AOD 干员激活中、行动前后可用；前提：本 TP 已使用过 Combat Doctrine；效果：改选 Doctrine（本 TP 剩余时间生效）；每 TP 每方一次（`firefightPloysUsed`）。
- `ADAPTIVE TACTICS`（Strategy，1CP）：改选**副** Chapter Tactic，持续至本 TP 结束，之后恢复原副战规。需要区分主/副战规的存储口径（现有 `chapterTactics?: string[]` 存在干员上）：
  - 倾向设计：状态层新增可选 `temporarySecondaryTactic?: Record<TeamId, ChapterTacticId>`（或等价结构），读取战规的引擎函数在需要时接受 state 覆盖，而不直接改写干员字段（避免恢复与快照复杂化）；若现有 `hasChapterTactic(op, id)` 调用面太广、改造成本过高，可在 Stage 64 设计时评估「干员字段临时改写 + 状态保存原值以便 TP 结束还原」方案，但必须保证快照可逆。
  - 可选值：8 项 Chapter Tactics 中非当前主战规者（口径写明不可与主战规重复；是否允许选回原副战规作为“不变”在实现时按最简单处理）。
- 新增可选状态（建议，名称实现时定）：
  - `combatDoctrine?: Record<TeamId, "devastator" | "tactical" | "assault">`：在 TP 切换 / boss 清除；
  - 使用记录沿用 `gambitsUsed`（Combat Doctrine / Adaptive Tactics）与 `firefightPloysUsed`（Adjust Doctrine）；
  - `combatDoctrineUsedThisTp` 可由 `gambitsUsed` 推导，不新增冗余字段。
- 界面：Strategy 阶段候选给出 Combat Doctrine + 三种 Doctrine 选择（可参考 Stage 59/60 的 ploy 变体候选与成本文案）；Firefight 阶段为当前激活 AOD 干员给出 Adjust Doctrine 候选（需已用 Combat Doctrine 且有 CP）；Adaptive Tactics 给出副战规改选候选；阶段指示器显示当前 Doctrine 与临时副战规。AI 不生成（沿用不主动用 ploy 口径）。
- 测试：三种 Doctrine 的 Balanced 生效/不生效条件（距离边界 6″、近战/反击、Shoot vs Fight）；Adjust 前提（未用 Combat Doctrine 拒绝、非 AOD 激活拒绝、已用拒绝）；Adaptive 临时替换在 TP 结束还原、主战规不变；快照/重放；旧状态/旧回放不变。

---

### Stage 65：AOD `WRATH OF VENGEANCE`（§70）

**目标**：接入 [AOD] p.7 Firefight ploy：友方 AOD 干员**反制（counteracting）**时，可免费执行一个额外的 1AP 动作，且两个动作必须不同。

**口径**

- Firefight，1CP，每 TP 每方一次；触发窗口：AOD 干员已执行第一次反制动作之后、其反制结束之前（具体在 `counteract` 流程中插入「是否使用 WRATH OF VENGEANCE」窗口；若未用则正常结束反制）。
- 效果：该干员可再执行**一个** AP 成本为 1 的动作，免费（0AP）；该动作须与第一次动作**种类不同**（`ActionKind` 不同；同样受动作合法性、每激活限一次、消耗品等规则约束）；不能再触发第二次额外动作。
- 反制本身的移动限制（≤2″）等既有规则仍适用；第二次动作若为移动类仍受该反制限制。
- 与 Chapter Reliquaries 的接口：成本计算处预留「指定 AOD 干员且有 Engage order → 本次 0CP」；Stage 66 接入装备后生效。
- 口径注明：仅限 AP 成本为 1 的动作（Fall Back 2AP 等不可）；「不同」按动作 kind 判定（同一动作 kind 的不同武器/目标仍视为相同动作）。若官方有进一步解释再校准。
- 测试：合法额外动作（0AP、不同 kind）；相同 kind 拒绝；无第一次动作/非反制/非 AOD/已用/无 CP 拒绝；额外动作后反制正常结束；与 on guard/Unending Bloodshed 交互；快照/重放；旧状态哈希不变。

---

### Stage 66：装备系统地基 + AOD Faction Equipment（§71）

分 3 个小批次提交（同一阶段编号，必要时拆 66a/66b/66c）。

**66a 装备框架 + PURITY SEALS**

- 数据：`src/data/equipment.ts`（或扩展现有数据模块）登记 AOD 4 项 Faction Equipment 的 id/name/原文/来源 `[AOD] p.7–8`/implemented 标记；先只把 Purity Seals 标 implemented。
- 状态：新增可选 `equipment?: Record<TeamId, string[]>`（开局选装，最多 4 项、同项不可重复、必须在对应队伍可用装备列表内）；新增可选每 TP 使用记录（如 `equipmentUsedThisTp?: ...`，或在既有记录结构内按需写入）；快照校验；旧状态/旧回放不含该键不变。选择入口：新开一局前的装备选择（先支持 AOD 队伍 / 或两队默认空），不写 `GameState` 之外的回放/权重。
- `PURITY SEALS`（[AOD] p.7）：「Once per turning point, when a friendly ANGEL OF DEATH operative is shooting, fighting or retaliating, if you roll two or more fails, you can discard one of them to retain another as a normal success instead.」
  - 触发：己方 AOD 干员 Shoot 的攻击骰 / Fight（含反击）的攻击骰掷出后，掷出的 fails ≥ 2；每 TP 每方一次（写使用记录）；效果同 Indomitus：fails −1、normal +1；走通用掷骰后响应窗口（Stage 61 框架）扩展，不生成独立 ploy 占位；1CP？——原文未写 CP 费用（装备规则本身免费），按原文 **0CP**。
- 测试：选装校验（超过 4 项/重复/未知装备拒绝）；Purity Seals 在 Shoot/Fight/retaliation 可用、每 TP 一次、0CP、与 CR/Indomitus 顺序交互；快照/重放；旧状态不变。

**66b AUSPEX + CHAPTER RELIQUARIES**

- `AUSPEX`（[AOD] p.8）：「Once per turning point, when a friendly ANGEL OF DEATH operative performs the Shoot action and you're selecting a valid target, you can use this rule. If you do, until the end of the activation/counteraction, enemy operatives within 8″ of that friendly operative cannot be obscured.」
  - 状态：可选临时效果记录（使用者、TP/激活期、到期点：激活或反制结束清除；写快照校验）；影响遮挡（obscured）判定：该干员为射手时，距其 ≤8″ 的敌方目标不再因遮挡被 obscured；本 TP 使用次数记录。
  - 入口：Shoot 动作的可选变体或选目标窗口（参考 Malignant Aura 的变体模式，但注意其时机为“选合法目标时”，需保证只影响本次 Shoot 且持续到本次激活/反制结束）。
- `CHAPTER RELIQUARIES`（[AOD] p.8）：「You can use the Wrath of Vengeance firefight ploy for 0CP if the specified friendly operative has any Engage order.」
  - 实现：在 Stage 65 的 Wrath of Vengeance 成本计算中，若使用者阵营已装备 Chapter Reliquaries（或有装备的 AOD 干员）且该反制干员有 Engage order（反制干员本身通常为 Engage），则 CP 成本为 0；仍需每 TP 一次记录（是否写 `firefightPloysUsed` 而不扣 CP）——按原文 0CP 使用该 ploy，保留已用登记。
- 测试：Auspex 使 8″ 内敌人不再 obscured（含边界 8″）、激活/反制结束失效、每 TP 一次；Chapter Reliquaries 使 Wrath 0CP 且仍受每 TP 一次限制；快照/重放；旧状态不变。

**66c TILTING SHIELDS**

- [AOD] p.8（含 p.10 勘误「after your opponent rolls their attack dice, but before re-rolls」）：「Once per turning point, when a friendly ANGEL OF DEATH operative is fighting or retaliating, after your opponent rolls their attack dice, but before re-rolls, you can use this rule. If you do, your opponent cannot retain attack dice results of less than 6 as critical successes during that sequence (e.g. as a result of the Lethal, Rending or Severe weapon rules).」
- 实现难点：需在**对手攻击骰掷出后、任何重掷之前**插入窗口；在此窗口的 CR 之前先触发；使用后本序列内敌方的 Lethal/Rending/Severe 等“<6 转 critical”失效（骰面分类需按此重算，且影响后续重掷与结算）。依赖 Stage 61 窗口（扩展 `reactions` 类型并支持“掷骰前/后顺序”：Tilting Shields 必须在任何重掷之前结算）。
- 测试：Lethal/Rending/Severe 被禁用、重掷后仍禁用、对手 6 点仍为 critical；每 TP 一次、1CP?——原文装备规则无 CP 费用，0CP；非 Fight/retaliation 不可用；快照/重放。

---

### Stage 67：AOD 数据卡专属能力（§72）

**前置**：先按 AOD PDF p.1–3 重新渲染/人工校录 7 项能力原文（`heroic_leader`、`iron_halo`、`doctrine_warfare`、`chapter_veteran`、`grenadier`、`camo_cloak`、`optics`），写入 `rules-notes` 后再实现，避免按解析乱码猜测数值。按依赖分 2–3 批：

- **67a（无新状态或轻状态）**：`CAMO CLOAK`（潜行/掩体相关，按原文）、`OPTICS`（1AP 专属动作，参考 `unique` 动作模式/或新动作）、`GRENADIER`（手雷相关，按原文）。
- **67b（依赖 Stage 64）**：`DOCTRINE WARFARE`（Space Marine Captain：Combat Doctrine 选 Devastator/Tactical 时 0CP 等，p.10 勘误版）、`HEROIC LEADER`（每 TP 一次：0CP 使用 firefight ploy（不含 Command Re-roll）/ 在特定条件下使用 Combat Doctrine / 0CP 使用 Adjust Doctrine 等，p.10 勘误版；需与 CR 豁免及每 TP 记录交互）。
- **67c（依赖窗口/反制）**：`IRON HALO`、`CHAPTER VETERAN` 等按原文实现。
- 每批同步：数据 `abilities` 保持既有标识；效果读取处按干员 `abilities` 判定；快照/重放/旧状态不变；AI 估值若受影响同步简化口径并记录。

---

## 6. S3 任务模式线（独立里程碑）

### S3-0：设计探针与 go/no-go（只做分析 + 样张，不改引擎）

**交付物（写入 `rules-notes.md` 的 S3 设计节/独立记录，不入库任何 GW 图片）**

1. **Approved Ops 2026 规则台账**：按 Wahapedia 二手来源整理 Set Up / Kill Op 表 / 9 Crit Ops / 12 Tac Ops（标注现有两队可用 6 张：Security 3 + Seek & Destroy 3）/ Primary Op / 6VP 上限 / initiative 卡；逐条列出实现所需的新状态与动作；标出待官方卡包核对项。
2. **地形模型扩展方案**：针对 Hivesprawl（Electrified / Obscuring / Manufactorum Ruin 多层 Vantage+C eiling / Door Accessible+Heavy / 断口 Blocking / 其它 Heavy/Light）给出最小可行的数据结构扩展（例如：地形件由多个 part 组成，part 带 kind、elevation/level、outline、属性集合；objective marker 40mm 半径口径），并评估对现有 LOS/掩体/移动/攀爬/近距离规则的影响范围与向后兼容方式。
3. **地图转译样本**：用本地官方 Companion PDF p.10–12 的 Hivesprawl Map 1 做一次栅格标定 → 输出派生 JSON 样本（地形多边形、部件属性、objective 中心、部署区/领土矩形）+ 自动叠加校验图（仅用于人工复核，临时文件不入库）；给出精度声明（格线 1″、坐标取 0.25″ 网格）。同步记录 Wahapedia 卡图对照结果。
4. **go/no-go 判据**：① 地图标定可复现且人工复核通过；② 地形扩展可在 ≤2 个阶段内落地且不破坏既有规则测试；③ 官方/二手规则差异在可接受范围。任一不满足则：只推进 S3-1/S3-2（合成地图），真实地图暂缓或换 killzone。

### S3-1：Approved Ops 核心框架（合成地图测试）

- 新数据模型（独立于现有 `MissionDefinition` 或扩展其 `rules`，优先新增数据模块 `src/data/missions/approvedOps2026.ts` 等）：Crit Op / Kill Op / Primary Op 定义 + 来源标注。
- 状态（全部可选、按需写入）：Kill Op 计数与 kill grade、每项 Op 每方 VP 与 6VP 上限、Crit Op 专有标记（secured/looted/transmitting 既有 + 新增按需）、Primary Op 秘密选择与终局加分、TP 切换清理。
- 引擎：Kill Op 结算（incapacitated 触发、kill grade 表按敌方起始人数）、Crit Op 1–3（Secure/Loot/Transmission 的 Mission Action 与 VP）、每项 6VP 上限、Primary Op（TP1 Gambit 选择、终局 reveal 与 +⌈该 Op VP/2⌉）、终局胜负与审计。
- 测试：用合成任务定义验证全流程；快照/重放；旧状态/旧回放不变。

### S3-2：其余 Crit Op + Tac Op + initiative 卡

- 其余 6 张 Crit Op（Align Data-Spirits / Sacred Ground / Key Extraction / Signal Pulse / Unlock Archeotech / Sequence Code）的标记、任务动作、VP 与终局结算。
- Tac Op 框架：战前秘密选择、reveal 时机、任务标记、VP；先接现有两队 archetype 可用的 6 张（Security: Seekers / Secure Perimeter / Ritual；Seek & Destroy: Targeted for Elimination / Blood Rites / Trophies），其余 6 张留数据占位（待新增队伍 archetype）。
- initiative 卡子系统：替换/扩展现有 `roll_initiative`→`choose_initiative` 流程——TP 掷先手、败者持卡、从败者开始交替使用修正卡（+1/−1、+2/−2、+3/−3、Re-roll）或 pass 直至连续 pass、修正可超出 1–6、Re-roll 后取代所有修正、平局规则、每 TP 末按规则发卡；新建状态字段并兼容旧开放对战流程。
- UI：任务面板展示各 Op 进度/标记/剩余上限；候选动作入口；AI 简化策略（不追 tac op 深层博弈，仅按既有估值与合法性生成候选）。

### S3-3：地形扩展 + 地图数据管线 + Hivesprawl 6 图 + 任务开局 UI

- 地形扩展：按 S3-0 方案实现多层/新规则族（Electrified、Obscuring、门/断口/层级等），逐项配规则测试与既有规则回归。
- 地图数据管线：`docs`/脚本说明标定流程；`src/data/missions/maps/hivesprawl/*.json` 入派生坐标（含来源页、版本、标定参数摘要）；校验测试（数量与 Map Key 匹配、坐标在 30×22 内、objective 与部署区正确、与官方页的人工复核签字记录写在 rules-notes）。
- 生产 `MISSION_REGISTRY` 注册 Approved Ops 2026 × Hivesprawl Map 1–6（每图 + 9 Crit Op 可组合，默认由 Crit Op 决定任务规则）；任务开局入口：选择任务包 / killzone / 地图 / Crit Op / Primary Op / 队伍与战规，创建 `mode: "mission"` 对局；MissionPanel、战报、快照恢复串通。
- 装备选择若 Stage 66 已完成则接入开局 UI；未完成则在任务界面标注「装备未接入」。

---

## 7. 风险登记与缓解

| 编号 | 风险 | 影响 | 缓解 |
|---|---|---|---|
| R1 | Stage 61 改动 Shoot/Fight 主流程，影响面大（Blast/Torrent 多目标、Fight 交替、on guard、反制、Unending Bloodshed 嵌套） | 高：回归多、测试大面积更新 | 复用 `pendingUnendingBloodshed` 的 continuation 思路；先写窗口状态机测试再迁移旧测试；AI/测试统一用自动 pass 辅助；冻结旧回放不含战斗可保 |
| R2 | 旧测试/旧 AI 对局在 CR 窗口后多出 pass 步骤 | 中：测试断言与步数变化 | 批量迁移辅助函数；在 rules-notes 写明新步进语义；只改测试不改规则口径 |
| R3 | Approved Ops 2026 来源为二手（Wahapedia/评测），官方后续勘误未知 | 中：S3 数据需返工 | S3-0 标注所有待核项；数据结构留版本与来源字段；官方材料到手后做 diff 修订 |
| R4 | 地图转译精度与版权 | 高：坐标错则任务不公；卡图不可入库 | 只入库派生坐标 + 标定记录；强制叠加复核；不存图片；逐图验收 |
| R5 | 地形模型从 2D 单 kind 扩到多层/新规则族，可能超出预算 | 高：S3-3 膨胀 | S3-0 设 go/no-go 与 ≤2 阶段约束；优先只覆盖 Hivesprawl 所需的最小集合；不做出其它 killzone 泛化 |
| R6 | Stage 64 临时 Chapter Tactic / Doctrine 状态设计不当导致快照不可逆或旧哈希变化 | 中高 | 只加可选字段；不改干员基础字段或保存原值可逆；快照/回放往返测试 |
| R7 | 规则细则无官方明确答案（Transhuman 是否可用 cover save normal、Wrath 的“1AP 动作”范围、Adaptive 可选范围等） | 中 | 在 rules-notes 写「工程口径 / 待官方 FAQ」并集中在 §12 清单；实现上选择可单点收紧的写法 |
| R8 | 装备框架（战前选装）牵动开局、UI、快照、回放、AI | 中高 | 先做 66a 框架并把装备默认置空保证旧行为；分 3 批接入；选装结果只存会话状态/对局状态之一并明确写入回放口径 |
| R9 | AI 不主动使用 CR/装备/多数 ploy，与真人差距拉大 | 中 | 与既有口径一致并在文档声明；后续如需要再立「AI ploy 策略」专项 |
| R10 | 范围蔓延（其它队伍、3D 棋盘、LLM 新功能、`.ros` 多 force 等） | 中 | 本计划显式列入「不做项」；新需求另立计划 |

---

## 8. 记录、提交与验收约定

- `rules-notes.md` 编号：Stage 61 = §66，Stage 62 = §67，Stage 63 = §68，Stage 64 = §69，Stage 65 = §70，Stage 66 = §71，Stage 67 = §72；S3 各子阶段从 §73 起（S3-0 若仅为设计探针，也写一节记录结论与待核项）。
- 每阶段完成后：
  1. 运行 `pnpm typecheck`、`pnpm test`、`pnpm build`；核对冻结旧回放 133 步终态哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。
  2. 更新 `rules-notes.md`（口径 + 来源 + 测试覆盖）与 `PROGRESS.md`（最近完成、基线、阶段表、缺口、后续顺序）。
  3. 提交：`feat: M9 <阶段内容>（Stage N）` 与 `docs: 更新进度记录到 Stage N`；`git push origin main` 并确认本地/远端同步。
- S3 线每个子阶段同样遵守以上约定；S3-0 的产物如涉及临时样张文件，放在 gitignored 的临时目录，不入库图片。

---

## 9. 待外部输入（不阻塞默认执行）

- **可选增强**：官方 Approved Ops 2026 实体卡包/地图折页照片/PDF、完整 Core Book（2024 + 2026 updates）——拿到后用于替换 Wahapedia 二手文本与校准粗口径，不改变本计划顺序。
- **可选变更**：若希望 S3 首 killzone 改为 Armageddon / Volkus / Tomb World，或希望优先 S3 而不是 Stage 61，请提前告知；否则按本文件 G3/G4 执行。
- **默认不等待**：Stage 61 可按本文件直接开始实现。

---

## 10. 执行状态回填（2026-12-23）

> 本节为计划执行后的状态回填，不修改前文已封存方案。

- **规则线（Stage 61–67）全部完成并验收通过**：Stage 61A/61B（§66/§67）、62（§68）、63（§69）、64（§70）、65（§71）、66（§72）与 66 补齐（§72A：Obscured/AUSPEX/TILTING SHIELDS/装备选择 UI）、67（§73：AOD 数据卡能力 7 项）均已实现；`pnpm typecheck`、`pnpm test`（90 文件 / 877 项）、`pnpm build` 通过；冻结旧回放 133 步终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。代码 HEAD `bead49f`、文档 `4cc392e`（已推送；S3-0 记录随本次 docs 提交）。
- **S3-0 设计探针已完成（记录于 `rules-notes.md` §74）**：已整理 Approved Ops 2026 规则台账（二手 Wahapedia，标注待官方卡包核对）、Hivesprawl 官方地形规则与地形模型扩展最小方案、地图标定评估与 go/no-go 判据。
  - 结论：**整体 NO-GO**——① 地图为图片无文本坐标且本地无 PDF 渲染/图像工具链，未产出标定样本（判据 ① 不满足）；② 地形扩展中 Electrified 依赖缺失的攀爬/垂直模型，Vantage/Ceiling/门/地板缺口需改 LOS/cover，工作量接近或超过 2 阶段（判据 ② 有条件）；③ Approved Ops 规则全文为二手转录，Kill Op 表存在列头串联、Tac Op 全文/initiative 卡需官方卡包核对（判据 ③ 未满足）。
- **阻塞与停止说明**：按 §6 G7 与用户「遇阻塞停止并说明」约定，**S3-1 / S3-2 / S3-3 未开始**。解锁条件：获得官方 Approved Ops 2026 卡包/规则原文（或确认接受二手文本并逐项核对）与 PDF 渲染/标定工具链；届时可按 §74.5 待核清单重启 S3-1（可先用合成地图）、S3-2、S3-3。
- **验收结论**：本轮已完成项（Stage 67、S3-0 文档）验收通过；S3 引擎/地图实现因上述阻塞未执行，未提交任何未经完整验收的改动。

### 10.1 后续执行回填：Approved Ops 2026 合成规则内核（2026-12-23，P0→P4）

> 本节追加于用户明确接受二手规则证据并批准「保留真实地图 NO-GO、解耦推进合成 AO2026 内核」的方案之后；上文 §10 的 S3-0 结论保留为当时历史，不改写为已核官方规则。

- **批准范围与实际交付**：S3-1、S3-2 在合成地图/合成军表上实现，不启动 S3-3、不转译或注册真实地图、不扩地形/LOS/攀爬模型。P0 已把来源、四项校正、冲突与工程假设登记到 `rules-notes.md` §76；P1 独立 AO 状态/规则内核；P2 Crit Op **9/9**；P3 当前队伍 archetype 可用的 Tac Op **5 张**（Security：Seekers / Secure Perimeter / Ritual；Seek & Destroy：Targeted for Elimination / Trophies）；P4 UI 测试台、面板、候选策略、快照/回放/报告与全流程验收。
- **明确未实现 / 不宣称**：Blood Rites 因 Ceremony/Ritual 原文矛盾保持 `implemented:false`，其余六张待新 archetype 的 Tac 仅数据占位、拒绝执行（合计 5/12 可执行）。未完整建模 ignored-for-kill-op 特异限制、Key Pick Up Marker/携运细则及真实地形；Trophies 自动放置、Ritual 1″ 半径近似、终局 Primary/上限口径等按 §76.3–76.5 标注为待官方核对的工程假设。结果仍不是官方认证，也不封住以官方勘误修订的路径。
- **兼容与验收**：旧任务/开放流程、未写 AO 键的旧状态与冻结回放不切换；AO 用独立 `mode:"approved_ops"` + 可选命名空间，不进入生产 `MISSION_REGISTRY`。最终 `pnpm typecheck` 通过、`pnpm test` **98 文件 / 951 项**全绿（原 91/889 + AO 62）、`pnpm build` 通过；冻结旧回放 133 步终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。AO seed `ao-acceptance-full4` 的合法候选自然四 TP 游戏、快照中段恢复与重放一致；简化 AI seed `ao-lead-ai-probe` 固定 274 步及哈希 `9d698ad8c0ecd34769b229c4ac0f248cba2ecb8358c7ef7a7e38d4fd3e717df2`（只证明冻结合成基线确定性）。详细证据与未实现项见 §76.5。
- **提交**：规则/内核代码、测试与规则笔记 §76.1–76.5 为 `56c70dd`（feat）；本记录与 `PROGRESS.md` 回填随其后的 docs 提交，最终核对 `git status` 干净且 main 与 origin/main 同步。
