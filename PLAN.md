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

---

## 11. Stage 69 待实施方案：Legionaries BUTCHER · `DEVASTATING ONSLAUGHT` 第二段（2026-12-24）

> 记录日期：2026-12-24；方案状态：**已设计、尚未实施**。
> 代码基线：`main @ f9b3ee1`（工作区干净）；基线验证 `pnpm typecheck` 通过、`pnpm test` 98 文件 / 951 项通过、`pnpm build` 通过。
> 本节仅记录待执行方案，不代表已改代码、`rules-notes.md` 或 `PROGRESS.md` 的验收状态；实施时仍须按 §8 流程更新文档并提交。两个实施前默认取舍见 §11.11。

### 11.1 目标与官方来源

为 Legionaries `BUTCHER` 的 `DEVASTATING ONSLAUGHT` 接入第二条效果：

1. 每当一名敌方干员的激活或反制真正结束时，若己方 `BUTCHER` 满足条件，打开可选响应窗口。
2. 选择一名距 `BUTCHER` 不超过 2″ 的敌方干员。
3. `BUTCHER` 可执行一次免费（0 AP）Charge：允许先将 order 从 Conceal 改为 Engage；移动最多 2″；必须停在所选目标的 control range 内。
4. 可以放弃窗口。

第一条效果（fighting / retaliating 时敌方不能 assist）已在 Stage 49 接入，不在本阶段重做。

来源已在本地官方 PDF `data/sources/official/eng_28-10_kill_team_team_rules_legionaries-6yndlnh6ss-sj6tq9mwfg.pdf` `[LG] p.2` 核实（`data/parsed/legionaries.txt` 66–74 行）；`[LG] p.10–11` Update Log / Errata 未修改该能力。原文：

> Whenever this operative is fighting or retaliating, enemy operatives cannot assist. At the end of each enemy operative’s activation or counteraction, you can select one enemy operative within 2" of this operative. This operative can perform a free Charge action (you can change its order to Engage to do so), but it cannot move more than 2" and must end that move within control range of that selected operative.

兼容性红线：

- 冻结旧开放对战回放（133 步）终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 必须保持不变。
- 新状态字段全部为可选键，只在窗口存在时写入，窗口关闭即删除；旧状态、旧快照、旧回放不得出现新键。
- `legionaryAbilities !== true` 时新效果不触发；新对局工厂默认写 `true`。
- 规则数值只取自官方 PDF，不编造；不触碰真实地图坐标。
- 保持 M6/M8 架构不变量：UI 仅经 `engineBridge.ts` 接触引擎；不使用计时器/自动数据库写入；不使用 `NEXT_PUBLIC_`；API 路由仍为 12。保持 N2/N6 确定性、固定版本和跨版本回放拒绝。
- 本动作成本为 0，只在 `apply` 成功后生效；非法/中止不改变原状态、order、窗口和 RNG。

### 11.2 默认锁定的规则口径

#### 11.2.1 免费 Charge 的约束范围

把这次 Charge 当作 `BUTCHER` 自己激活/反制之外的一次独立免费动作：

- **保留的 Charge 本体约束**：
  - 允许把 Conceal 改成 Engage 后再做（普通 Charge 的 `order === "conceal"` 拒绝不适用于本动作）。
  - 不能从敌方 control range 内开始（`MOBILE` 等允许的战规例外仍生效）。
  - 落点须在棋盘内、不与其他基座重叠、不非法占用 teleport pad。
  - 若提供 `teleport` 变体，沿用既有 `teleportResult` / `teleportedThisActivation` 限制，并按传送后的最终站位判断是否在所选目标 control range 内。
  - 非传送移动距离硬上限 2″，不叠 Move 属性/任务修正/Injured/charge bonus；传送不按移动距离计算，其终点约束由所选目标 control range 承接。
- **不继承的“同一次激活/反制”限制**：
  - 不因 `BUTCHER` 上一次激活/反制中做过 Reposition / Dash / Fall Back 而禁止。
  - 不因 `BUTCHER` 上一次激活/反制中使用过 Heavy 武器或移动过而禁止。
  - 不因减费 Breach 标记而禁止。
  - 不复用旧 `actionsUsed` / `weaponsUsed` 做上述检查。
- **效果边界**：
  - 0 AP；不消耗 APL、不写 `aplSpent` / `actionsUsed`、不改 `activationState` / `counteractedThisTp`。
  - 成功时若原 order 为 Conceal，永久写为 Engage；失败/中止不改变 order。
  - 成功时清除 `onGuard`。
  - 不影响自身下一次激活台账。
  - 若本阵营本 TP 已用 QUICKSILVER SPEED，仍调用 `markMovedThisTp` 记录这次 Charge 移动（它确实是一次移动动作）；未用时不写新键。
  - 成功后刷新 objective control；放弃不刷新。
- 该解释属于工程口径。实施时须在 `rules-notes.md` §75 明示：“官方原文未细化激活外免费动作与同激活限制的关系，本引擎按不继承处理。”

#### 11.2.2 AO 模式

- 新能力在 `state.legionaryAbilities === true` 的所有模式生效，包括 `approved_ops`。
- AO 合成对局含 Butcher，AI 轨迹预计会新增响应窗口步骤；只有在确认新轨迹正常（能终局、无死循环、所有步骤合法）后，才更新 `tests/approvedOpsAi.test.ts` 的步骤数/哈希基线，并在 `rules-notes.md`、`PROGRESS.md` 记录旧值与新值及原因。
- 不通过关闭 `legionaryAbilities` 或跳过 AO 触发来“保基线”；冻结旧开放对战回放哈希仍是绝对红线。

### 11.3 状态与动作设计

#### 11.3.1 新窗口状态

`src/engine/types.ts` 增加：

```ts
export interface PendingDevastatingOnslaughtState {
  /** 响应方阵营（本次响应的决定方） */
  team: TeamId;
  /** 获得本次机会的 BUTCHER id */
  operativeId: string;
  /** 刚刚结束激活或反制的敌方阵营，用于窗口关闭后继续原交接 */
  lastActorTeam: TeamId;
}
```

`GameState` 新增可选键 `pendingDevastatingOnslaught?: PendingDevastatingOnslaughtState`。

- 只选一名 `BUTCHER` 进入窗口；官方军表 `BUTCHER` 为 unique 数据卡，合法军表每队至多一名；不新增多 Butcher 排队状态。若非法状态出现多名，只按确定性顺序选第一名并在文档说明合法性依赖 roster 的 unique 校验。
- 打开窗口时把 `state.activeTeam` 设为响应方 `team`。
- 目标不单独存入窗口状态，而是在 `onslaught_charge` 的 spec 里通过 `targetId` 选择；UI 的临时选择放 `UiState.selectedTargetId`，不写引擎状态。

#### 11.3.2 两个新动作种类

`ACTION_KINDS` 加入：

- `onslaught_charge`：免费受限 Charge。
- `skip_devastating_onslaught`：放弃窗口。

不单设“选择目标”动作。ActionSpec 形状：

```ts
// onslaught_charge
{ id: string; kind: "onslaught_charge"; actorId: string; targetId: string; to: Point; teleport?: true }

// skip_devastating_onslaught
{ id: string; kind: "skip_devastating_onslaught"; actorId: string }
```

动作工厂建议置于 `src/engine/actions.ts`：

- `onslaughtCharge(actorId, targetId, to, params, id?, opts?: MoveActionOptions): Action`
- `skipDevastatingOnslaught(teamId, id?): Action`

成本均为 `{ ap: 0 }`。

#### 11.3.3 闸门（`activationGate`）

- 存在 `pendingDevastatingOnslaught` 时：
  - 仅允许 `onslaught_charge`（`actorId === window.operativeId`，且操作者属于 `window.team`）和 `skip_devastating_onslaught`（`actorId === window.team`）。
  - 其他动作一律拒绝，理由写明等待该响应窗口。
  - 校验 spec：`onslaught_charge` 必须有合法 `targetId` 与 `to`；`skip_*` 仅 `{ id, kind, actorId }`。
- 不存在该窗口时：两种新动作一律拒绝。
- 新窗口与所有其他待决窗口严格互斥：`pendingMove`、`guardWindow`、`pendingRollWindow`、`pendingTiltingShields`、`pendingWrathOfVengeance`、`wrathExtraAction`、`pendingUnendingBloodshed`。

#### 11.3.4 `onslaught_charge.canExecute`

顺序：

1. 存在 `pendingDevastatingOnslaught`，且 `window.operativeId === actorId`、`window.team === op.team`。
2. `op` 存活、已部署、是 `BUTCHER` 且 `hasLegionaryAbility(op, "devastating_onslaught")`（窗口期间防御性复查）。
3. 目标存在：`targetId !== op.id`、已部署、存活、`target.team !== op.team`，且 `baseGap(op, target) <= 2`（2″ 内基座间距，不要求可见）。
4. 普通 Charge 本体限制（不查 `actionsUsed` / `weaponsUsed` / `breachAtReducedCost`）：
   - 不因 order 为 Conceal 拒绝。
   - `enemiesInControlRange(state, op, params.controlRangeIn).length > 0` 时，除非 `tacticAllowsChargeInControlRange(op)`，否则拒绝。
   - `opts.teleport`：调用 `teleportResult(state, actorId, params)`；失败则拒绝。在 `t.finalState` / `t.finalActor` 上以所选目标判断 `inControlRange(t.finalState, t.finalActor, targetAfter, params.controlRangeIn)`，且目标仍存活；不检查 2″ 直线距离。执行传送会照常写入 `teleportedThisActivation`，由既有清理时机重置。
   - 非传送：
     - `distance(op.position, to) <= 2 + 1e-9`（硬上限，与 `effectiveMoveIn` / 反制 cap / 任务修正无关）。
     - `placeable(state, op, to, params)`。
     - `teleportPadSpaceAvailable(state, op.id, to)`。
     - 用移动后临时状态判断 `inControlRange({ ...state, operatives: [moved, target] }, moved, target, params.controlRangeIn)`——必须是**所选目标**，不能以其他敌人替代。
5. 回到窗口层再校验目标仍合格。

#### 11.3.5 `onslaught_charge.apply`

1. `cloneState`。
2. 找 actor 与当前窗口；找不到则 `aborted`（不改原状态）。
3. 防御性复查目标仍满足。
4. 若 `teleport`：调用 `planTeleport` / `withTeleportApplied`；失败 `aborted`。非传送：`actor.position = to`。
5. 若 `actor.order === "conceal"`，设为 `"engage"`；原 `"engage"` 不变。
6. `actor.onGuard = false`。
7. 清理窗口并完成延迟的回合交接：调用 `finishDevastatingOnslaughtWindow(next, params, { refreshObjectives: true })` 之类的引擎导出辅助：
   - 删除 `pendingDevastatingOnslaught`。
   - 刷新 objective control。
   - 按保存的 `lastActorTeam` 执行原本的交接（对方 ready → 交对方；否则看原行动方 ready / 反制窗口；否则结束 TP）；**不得再次检查触发本窗口**。
8. 返回 `next`。

#### 11.3.6 `skip_devastating_onslaught.apply`

1. `cloneState`，读取并删除窗口（缺失则 `aborted`）。
2. 不移动、不改 order、不记 moved、不刷新控制。
3. 调用同一核心交接函数，按窗口里的 `lastActorTeam` 继续交接；不得再次触发窗口。

### 11.4 触发与回合交接

#### 11.4.1 统一触发点

把现 `advanceTurn(state, params, lastActorTeam)` 拆成两层：

```ts
// 清掉本次激活/反制已结束的临时状态，仅真正交接时调用
function clearEndedActivationState(state: GameState): void { /* ... */ }

// 检查是否打开窗口；只读当前 state
function tryOpenDevastatingOnslaughtWindow(
  state: GameState, params: RuleParams, lastActorTeam: TeamId,
): boolean {
  if (state.legionaryAbilities !== true) return false;
  if (state.phase !== "turning_point" || state.subPhase !== "firefight") return false;
  const responder = otherTeam(state, lastActorTeam);
  if (responder === null) return false;
  const butcher = state.operatives.find(
    (op) => op.team === responder && op.deployed && op.woundsCurrent > 0 &&
      hasLegionaryAbility(op, "devastating_onslaught"),
  );
  if (!butcher) return false;
  const hasTarget = state.operatives.some(
    (op) => op.team === lastActorTeam && op.deployed && op.woundsCurrent > 0 &&
      op.id !== butcher.id && baseGap(butcher, op) <= 2,
  );
  if (!hasTarget) return false;
  state.pendingDevastatingOnslaught = { team: responder, operativeId: butcher.id, lastActorTeam };
  state.activeTeam = responder;
  return true;
}

// 真正交接：ready / counteract / endTurningPoint
function handOffTurn(state: GameState, params: RuleParams, lastActorTeam: TeamId): void { /* ... */ }

export function advanceTurn(state: GameState, params: RuleParams, lastActorTeam: TeamId): void {
  clearEndedActivationState(state);
  if (tryOpenDevastatingOnslaughtWindow(state, params, lastActorTeam)) return;
  handOffTurn(state, params, lastActorTeam);
}

// skipCounteract 专用：取消尚未行动的反制/放弃机会，不算真正反制结束
export function advanceTurnWithoutOnslaught(state: GameState, params: RuleParams, lastActorTeam: TeamId): void {
  clearEndedActivationState(state);
  handOffTurn(state, params, lastActorTeam);
}

// 窗口关闭后继续原交接，不重复清理也不触发窗口
export function finishDevastatingOnslaughtWindow(
  state: GameState, params: RuleParams, options: { refreshObjectives: boolean },
): void {
  const window = state.pendingDevastatingOnslaught;
  if (!window) return;
  delete state.pendingDevastatingOnslaught;
  if (options.refreshObjectives) refreshObjectiveControl(state, params);
  handOffTurn(state, params, window.lastActorTeam);
}
```

补充：

- `clearEndedActivationState` 保留既有清理：`counteracting=false`、`activeOperativeId=null`、`pendingMove=null`、`guardWindow=null`、`guardInterruptUsed=false`；删除 `pendingUnendingBloodshed` / `pendingWrathOfVengeance` / `wrathExtraAction` / `pendingTiltingShields` / `auspexEffect`；清理 `cannotRetaliate`；防御性删除残留的 `pendingDevastatingOnslaught`。
- 触发检查必须在清理之后、交接之前；`tryOpen...` 为真时不执行 `handOffTurn`，把 TP 结束/下一方接手推迟到窗口关闭后。
- 窗口打开时 `activeTeam` 改为响应方；关闭后 `handOffTurn` 按原逻辑重算。

#### 11.4.2 所有调用路径核对

| 位置 | 语义 | 是否触发 |
|---|---|---|
| `endActivation.apply` | 敌方激活结束 | 是 |
| `on_guard_interrupt.apply`（打断中敌方失能） | 敌方激活结束 | 是 |
| `finishCounteractionAction`（普通反制 / Wrath 第二动作完成） | 敌方反制结束 | 是 |
| `skipWrathOfVengeance.apply` | 放弃 Wrath，反制真正结束 | 是 |
| `finishUnendingBloodshedResponse` / `completeOperativeActionTail` / `finishRollWindowAction` / `finishTiltingShieldsAction` 中行动者失能 | 敌方激活结束 | 是 |
| `commit` 中行动后失能 | 敌方激活结束 | 是 |
| `aoAfterCounteractionAction` | AO 反制结束 | 是 |
| `skipCounteract.apply` | 取消尚未行动的反制或放弃机会 | **否**，改调 `advanceTurnWithoutOnslaught` |

`skipUnendingBloodshed` 本身不直接交接；窗口关闭后由既有 `finishUnendingBloodshedResponse` 补做，最终调用 `advanceTurn` 时才触发。

### 11.5 `commit` 的延迟与回填

现 `commit` 已捕捉 `responseBefore = state.pendingUnendingBloodshed`、`rollBefore = state.pendingRollWindow`、`tiltingBefore = state.pendingTiltingShields`；增加 `onslaughtBefore = state.pendingDevastatingOnslaught`。

延迟条件（`apply`/`payCost` 之后）：以下任一仍存在则本步不执行后续通用收尾，保留窗口等待响应：

```ts
next.pendingDevastatingOnslaught !== undefined ||
next.pendingRollWindow !== undefined ||
next.pendingUnendingBloodshed !== undefined ||
next.pendingTiltingShields !== undefined
```

本步关闭新窗口时（`onslaughtBefore !== undefined`，且因互斥本步只能是 `onslaught_charge` 或 `skip_devastating_onslaught`），两个动作的 `apply` 已调用 `finishDevastatingOnslaughtWindow` 完成交接；`commit` 跳过默认 tail（不二次刷新、不调用 `openGuardWindowAfterAction` / `finishCounteractionAction`、不进 AO 分支）。建议分支顺序：

```ts
if (
  next.pendingDevastatingOnslaught !== undefined ||
  next.pendingRollWindow !== undefined ||
  next.pendingUnendingBloodshed !== undefined ||
  next.pendingTiltingShields !== undefined
) {
  // 仍有窗口，等待
} else if (onslaughtBefore !== undefined) {
  // 本步已由 apply 完成交接
} else if (rollBefore !== undefined) {
  finishRollWindowAction(...);
} else if (tiltingBefore !== undefined) {
  finishTiltingShieldsAction(...);
} else if (AO mission action) {
  ...
} else if (responseBefore !== undefined) {
  ...
} else {
  ...默认 tail
}
```

成本、记录与刷新：

- `payCost`：`OPERATIVE_ACTIONS` **不加入** `onslaught_charge` / `skip_devastating_onslaught`，不写 `aplSpent` / `actionsUsed`，不触发 Astartes 计数。
- `markMovedThisTp`：`commit` 对 `reposition` / `dash` / `fall_back` / `charge` 的移动记录判断加入 `onslaught_charge`（仅当 `actorBefore` 存在），沿用既有工程口径。
- `OBJECTIVE_CONTROL_ACTIONS`：无需依赖 `commit` 刷新；由 `onslaught_charge.apply` 调 `finishDevastatingOnslaughtWindow(..., { refreshObjectives: true })` 刷新一次；避免重复刷新。
- `onGuard`：`apply` 中清除。
- 反制/激活标记：不改 `activationState`、`counteractedThisTp`、`aplSpent`、`actionsUsed`。

### 11.6 ActionSpec、快照与回放

#### 11.6.1 `src/engine/actionSpec.ts`

- `SPEC_KINDS` 加入 `onslaught_charge`、`skip_devastating_onslaught`。
- `checkActionSpec`：
  - `onslaught_charge` 校验非空 `actorId`、非空 `targetId`、合法 Point `to`、`teleport` 只能 `undefined` 或 `true`；缺失/多余关键字段拒绝。
  - `skip_devastating_onslaught` 仅允许 `{ id, kind, actorId }` 且 `actorId` 非空。
- `actionFromSpec`：
  - `onslaught_charge` → `onslaughtCharge(actorId, targetId, to, params, id, teleport ? { teleport: true } : {})`
  - `skip_devastating_onslaught` → `skipDevastatingOnslaught(actorId, id)`
- 旧动作形状保持不变。

#### 11.6.2 `src/engine/snapshot.ts`

- `pendingDevastatingOnslaught` 只在存在时序列化；旧快照缺键不写。
- 校验：
  - `team`、`lastActorTeam` 为合法阵营且 `team !== lastActorTeam`；
  - `operativeId` 引用存在的干员且其阵营等于 `team`；
  - 该干员 `keywords` 含 `BUTCHER`（只校验关键词，不引入数据层能力表；具体能力总开关另校验）；
  - `state.legionaryAbilities === true`；
  - 仅允许 `phase === "turning_point" && subPhase === "firefight"`；
  - `activeTeam === team`；
  - 不能与其他任何阻塞/响应窗口共存：`pendingMove`、`guardWindow`、`pendingRollWindow`、`pendingTiltingShields`、`pendingWrathOfVengeance`、`wrathExtraAction`、`pendingUnendingBloodshed`；
  - 在相关互斥检查中对称拒绝新窗口与其他窗口并存，防止导入多窗口状态。
- 按现有字段顺序/序列化规范放置新可选键，不默认写 `undefined`/`null`。

#### 11.6.3 回放

- 回放日志沿用 `action.spec` 自动记录；重放时 `actionFromSpec` 重建两种新动作。
- 旧日志无新 kind/窗口键，重放不受影响；冻结夹具 `tests/fixtures/legacy-open-play-replay.json` 和哈希断言不得改动。

### 11.7 AI 接口

#### 11.7.1 `src/ai/candidates.ts`

- 导入 `onslaughtCharge`、`skipDevastatingOnslaught`。
- `firefightCandidates` 最前优先判断 `state.pendingDevastatingOnslaught`：打开时只生成该窗口响应候选，不再生成其他激活/反制候选。
- 找窗口 `operativeId` 的 BUTCHER 与所有合格目标（敌方、已部署、存活、`baseGap <= 2`）：
  - **必有放弃候选**：`skipDevastatingOnslaught(window.team)`。
  - **Charge 候选**：对每个目标在 2″ 内采样落点（复用 `movementPositions(state, butcher, 2, params)`，可补目标 control range 附近/2″ 边界采样点），过滤到目标 control range 的合法落点；每个点构造 `onslaughtCharge(butcher.id, target.id, point, params)`；`teleportPads.length === 2` 时追加 `onslaughtCharge(..., butcher.position, ..., { teleport: true })`，合法性由引擎校验。
  - 返回该窗口候选，避免同时生成 `skipCounteract` 等无关动作；使用确定性 id（如 `onslaught:${butcher.id}:${target.id}:${i}`）。
- 候选数量可能较大，保持现有去重/序号机制与可复现性。

#### 11.7.2 `src/ai/driver.ts`

- `chooseAiAction` / `fallbackAction` 增加新窗口分支：存在窗口时从候选中选合法 onslaught 动作或 skip；无合法候选时至少返回 `skipDevastatingOnslaught(window.team)`，避免卡死。
- AI 内部的 `pendingTeam` 等团队判定把窗口阵营判给 `window.team`；观察/过滤允许该窗口动作。
- `fallbackAction` 在各类窗口分支之前先处理新窗口（返回 skip 或优先合法 charge）。

#### 11.7.3 `src/ai/utility.ts`

- `KIND_PRIORITY` 加入两个 kind：`onslaught_charge` 复用既有 `charge`/移动策略给分；`skip_devastating_onslaught` 低优先级兜底。
- 评分复用移动/占点启发式：按移动后的占点/目标距离改善等给分，不因免费而无条件选择无收益冲锋；无改善时 skip 应胜出。这是启发式，不改变引擎合法性；在 `rules-notes` 注明 AI 不追求最优。

### 11.8 UI 接口

#### 11.8.1 `src/ui/engineBridge.ts`

- 导出 `onslaughtCharge`、`skipDevastatingOnslaught` 构造（或由内部使用，UI 不直接 import engine）。
- 扩展 `MovePreviewKind` / `MOVE_KINDS`：加入 `"onslaught_charge"`。
- `buildMoveAction` 增加分支，需要 `actorId`、`targetId`、`to`；建议给 `previewMove` 增加可选 `targetId?: string | null` 参数（新 kind 必须提供，其他 kind 忽略，旧调用不变），新 kind 调用 `onslaughtCharge`。
- `moveCapFor`：`onslaught_charge` 返回 2″（不取 `effectiveMoveIn`，也不受 `state.counteracting` cap 影响，因为窗口时 `counteracting` 已清）。
- `previewMove` 非法原因：
  - 新 kind 且 `op.order === "conceal"` 时不报“Conceal 不能 Charge”，由动作合法性处理（允许改 Engage）。
  - 起点在敌方 control range 内且不允许时提示“不能从敌方 control range 内开始”。
  - 超过 2″ 提示“超过 Devastating Onslaught 的 2″ 上限”。
  - 落点不在所选目标 control range 内提示“必须停在所选目标的 control range 内”。
  - 无目标/目标非法/窗口不存在时给出明确原因。
  - 其他落点问题沿用既有原因。
- `ployCandidates` 不为新窗口加目标 Charge（玩家通过点击目标/落点预览）；`legalActionsFor` / `pendingTeam` 识别新窗口；`pendingTeam(state)` 优先返回 `pendingDevastatingOnslaught.team`；若存在“是否处于响应窗口”的只读汇总一并加入新窗口。

#### 11.8.2 `src/ui/viewModel.ts`

- `focusActorId` 链最前加入 `state.pendingDevastatingOnslaught?.operativeId`。
- `MOVE_KINDS` / `MOVE_KIND_LABELS` / `MOVE_KIND_COLORS`：加入 `onslaught_charge`（标签如“冲锋（Devastating Onslaught）”，颜色可沿用 `charge` 或单独）。
- `buildPhaseIndicator`：新窗口 subtitle 说明“Devastating Onslaught：{Butcher} 可选择一个 2″ 内敌方目标，执行免费 Charge（最多 2″，必须停在所选目标 control range 内；Conceal 可改为 Engage），或放弃。”
- `buildActionBar`：新窗口打开时提供专属 section（如 `onslaught`，标题“Devastating Onslaught”，含放弃按钮，避免塞进通用 ploy 误认为 0CP）；`focusActorId` 为 Butcher；`moveModes` 可在已选中合法目标时给出 `onslaught_charge` 移动按钮，或由 `gameController` 进入模式（同步调整 `buildActionBar` 参数/`legalActions` 推导）；`maxIn = 2`、`ap = 0`；按钮文案与预览明确目标。
- `buildBoardHighlights`：新窗口下把合格目标列为 `targets`（kinds 含 `onslaught_charge`），高亮 Butcher；移动圆环半径 2″（以 Butcher 为中心），仅合法落点 `moveTargets` 可点击。
- `describeAction`：`onslaught_charge` 说明目标、0AP 免费、2″、目标 control range；`skip_devastating_onslaught` 说明“放弃 Devastating Onslaught”。
- `specTargetId` / `actionTargetId`：`onslaught_charge` 取 `targetId`；`specPoint` 及相关坐标解析补 `to`。
- 阶段 subtitle 与 focus 不破坏其他窗口的互斥判断顺序。

#### 11.8.3 `src/ui/gameController.ts` / `ActionPanel.tsx` / `gameStore.ts`

- `resolveMoveActorId`：`moveMode === "onslaught_charge"` 时返回窗口 `operativeId`（窗口存在时），不依赖 `selectedOperativeId`；其余不变。
- `previewMoveAt`：新模式下把 `state.selectedTargetId` 传给 `previewMove`；其余保持旧行为。
- `clickAtPoint`：`moveMode === "onslaught_charge"` 走移动预览/提交分支（现有通用分支覆盖，确认传入目标）；窗口打开且点到合格目标时 `selectTarget(state, hit.id)` 并自动设 `moveMode = "onslaught_charge"`（允许“点目标→点落点”两步）；再次点击目标可取消/切换目标并清空预览；点 Butcher/空白不产生非法动作，放弃按钮可用；已在模式中点击另一合格目标时切换目标并清空预览；`setMoveMode("onslaught_charge")` 无合法目标时返回错误或忽略。
- 提交/关闭窗口后清理 `moveMode` 与 `selectedTargetId`（检查 `dispatchAction` 状态清理逻辑并补新 kind）。
- `ActionPanel`：新 section 显示放弃按钮；新窗口/模式下隐藏无关攻击面板；现有 `selectedTargetId !== null` 仅过滤 `attack`/`guard_window` 分区的逻辑不影响新 section。
- 若需提示“请选择 2″ 内目标”“已选目标：…”，由 VM 字段提供，不在组件内算规则；skip 按钮仍走 `dispatch(option.action)`，UI 与引擎只经 Action 交互。

### 11.9 数据与文档更新

- `src/data/legionaries.ts` 的 `devastating_onslaught`：
  - `source` 改为 `[LG] p.2`（或同格式的官方 PDF 核实标注）；
  - `implemented: true`，移除 `unimplementedReason`；
  - `effects` 保留第一条 `enemy_cannot_assist_while_fighting_or_retaliating`，增加第二段标识（如 `free_onslaught_charge_after_enemy_activation_or_counteraction`）；
  - `text` 保持官方原文。
- `src/engine/abilities.ts`：`devastating_onslaught: ["BUTCHER"]` 保持；如需可加纯 helper，不跨层 import 数据定义。
- `rules-notes.md` §75（约 3380–3400 行）：
  - 把 `DEVASTATING ONSLAUGHT` 从 `implemented:false` 清单移出；
  - 记录 `[LG] p.2` 原文核实、`p.10–11` 未改动，删除旧“BattleScribe/字形乱码待核”表述；
  - 记录窗口触发/`advanceTurn` 统一入口、`skipCounteract` 排除、`skipWrathOfVengeance` 与 AO `aoAfterCounteractionAction` 触发、真正反制结束与延迟收尾；
  - 记录 `baseGap <= 2` 不要求可见、0AP、Conceal→Engage 持久写回、2″ 硬上限、所选目标 control range、不继承旧激活移动/Heavy/Breach 限制、窗口互斥、`commit` 延迟/回填；
  - 旧状态/旧回放哈希不变；AI 行为与 AO 基线变化（若变，记录旧值与新值）；
  - 同步更新 §75.7 未接入清单。
- `PROGRESS.md`：新增 Stage 69 完成记录（实施后），列官方来源、改动模块、测试矩阵、冻结回放哈希复核、AO 基线变化与初始提交哈希（提交时暂写“待回填”，docs 提交回填）。

### 11.10 测试矩阵

建议新增 `tests/m9DevastatingOnslaught.test.ts`（引擎/触发/Charge/交接/快照/ActionSpec/回放）、`tests/m9DevastatingOnslaughtUi.test.tsx`（jsdom UI 与 controller），并扩展 `tests/approvedOpsAi.test.ts`（仅轨迹变化后更新基线）、`tests/m9ResumeReplay.test.ts`（新窗口回放可重放、旧回放不变）。

#### 11.10.1 触发与交接

- `legionaryAbilities !== true` 永不打开，旧状态哈希不变。
- Butcher 存活且已部署；目标存活、已部署、敌方、`baseGap <= 2`（含恰好 2″，不含 >2″）；不要求目标可见；expended 的 Butcher 仍可响应。
- Butcher 未部署/失能/无合格目标时不打开；`baseGap` 用基座间距，不用中心距离；控制范围/可见性不作为目标筛选门槛。
- 打开时 `activeTeam = 响应方`，保存 `lastActorTeam`。
- 结束路径：`endActivation`、动作中失能/`on_guard_interrupt` 导致敌方激活结束、正常反制完成、Wrath 第二动作完成、`skipWrathOfVengeance`、延迟窗口真正交接、AO `aoAfterCounteractionAction` 均触发；`skipCounteract` 不触发；`skipUnendingBloodshed` 仅在窗口关闭后真正交接时触发。
- 其他窗口存在时新窗口不并发；窗口期间其他动作被闸门拒绝。
- 打开窗口不提前交给对方/结束 TP；skip 或 Charge 后恢复原交接（对方 ready / 己方 ready / 进入 counteract / 结束 TP）。
- 非 `turning_point/firefight` 不触发。

#### 11.10.2 `onslaught_charge` / skip

- 0 AP，APL/`aplSpent`/`actionsUsed`/`activationState`/`counteractedThisTp` 不变；Butcher ready 或 expended 均可。
- Conceal → 成功后 Engage 并持久；原 Engage 不变；任何失败/`aborted` 后 Conceal 仍为 Conceal，状态不变。
- 距离恰好 2″ 合法、>2″ 拒绝；不受 Injured/Move/任务修正/charge bonus/反制 cap 影响；起点在敌方 control range 内拒绝（MOBILE 例外生效）；落点必须在所选目标 control range 内，仅在另一个敌方 control range 内拒绝；不可见且无 pad 连接时仍按 `inControlRange` 规则拒绝。
- 棋盘外/基座越界/重叠/非法 teleport pad/不可放置拒绝。
- 已有同激活 Reposition/Dash/Fall Back、已用 Heavy、已用减费 Breach 的 Butcher 仍可做，且这些状态不被清除/改写。
- 成功清除 `onGuard`；失败不清理。
- teleport：两 pad 且满足条件可执行；最终广播/落位须在所选目标 control range；失败拒绝；沿用 `teleportedThisActivation`，不引入新键。
- QUICKSILVER：本阵营已用该 ploy 时写 `movedThisTp`；未用时不写键；objective control 成功后刷新，skip 不刷新。
- `skip_devastating_onslaught` 只关闭窗口并按 `lastActorTeam` 交接；order/位置/moved/其他状态不变。
- 多合法目标时只以所选 `targetId` 判定终点。

#### 11.10.3 快照、回放与架构

- 窗口导出→导入往返一致；旧快照导入不含新键。
- 非法快照拒绝：未知 operative/team、干员非本队、非 BUTCHER 关键词、`legionaryAbilities` 缺失、`activeTeam` 不符、与任何其他窗口共存、非 firefight 阶段。
- 旧快照/旧状态哈希不变；新窗口日志（skip 与 Charge）可经 `replayGame` 重放到相同哈希；`actionFromSpec` 重建两种动作。
- 冻结 133 步旧回放哈希 `2f274979...f86f32` 不变。
- `pnpm typecheck`、全量 `pnpm test`（预计由 98 文件 / 951 项增加）、`pnpm build` 全部通过；`m6Architecture`/`m8Architecture` 断言通过；离线执行。

#### 11.10.4 UI 与 AI

- UI：窗口显示 subtitle、焦点 Butcher、目标高亮与放弃按钮；点击合格目标进入 onslaught 移动模式且不出现普通 Charge 的 Conceal 误报；预览合法/超 2″/目标外/起点在 control range 的正确提示与原因；点击合法落点提交并退出；放弃提交 skip；切换目标后预览按新目标重判；交互只经 store dispatch/action。
- AI：新窗口至少枚举 skip；有合法落点且评分合适时生成合法 onslaught 候选；所有生成动作经 `commit` 合法；无合法落点时返回 skip 不卡死；同 seed 确定性一致。
- AO：运行 `approvedOpsAi.test.ts` 确认轨迹正常；若变化更新 `steps`/`hash` 基线并记录旧→新值；旧开放对战冻结回放不动。

### 11.11 建议实施顺序与实施前待确认

实施顺序：

1. 引擎最小可用：types/actions/engine 触发与窗口、ActionSpec、snapshot、单测（暂不做 UI/AI）。
2. 补数据标记（`legionaries.ts`）与规则测试（触发、Charge 语义、快照/回放、旧回放哈希）。
3. 接入 AI candidates/driver/utility + fallback，跑 AO 测试看基线变化。
4. 接入 engineBridge/viewModel/gameController/ActionPanel 及 UI 测试，检查 M6 架构测试。
5. 更新 `rules-notes.md` / `PROGRESS.md`；运行完整 `pnpm typecheck` → `pnpm test` → `pnpm build`。
6. 提交中文 feat commit（代码、测试、数据与文档一并；`PROGRESS.md` 阶段哈希暂写“待回填”），回填哈希与 header HEAD 后提交 docs commit，推送 `origin/main`。

实施前待确认（仅两点，未改口则按本文件默认口径执行）：

1. **免费 Charge 是否按本方案不继承自己上次激活的 Reposition/Dash/Fall Back、Heavy、减费 Breach 限制？** 推荐：是；按独立动作处理，只保留 Charge 本体限制并允许改 Engage。若希望严格按正常 Charge 的全部历史限制（包括 `actionsUsed`/`weaponsUsed`），实现前调整。
2. **AO 模式是否启用并接受更新 `approvedOpsAi.test.ts` 基线？** 推荐：是；能力在 `legionaryAbilities: true` 的所有模式启用，确认新轨迹正常后更新基线，冻结旧开放对战回放不变。

## 12. Stage 70 实施与验收：Legionaries ICON BEARER / FAVOURED OF THE DARK GODS（2026-12-24）

### 12.1 已实施范围与规则口径

- 按已确认的 Stage 70 只补官方 [LG] p.2 的 ICON BEARER 与 FAVOURED OF THE DARK GODS。本地官方 PDF 可直接抽出两项原文，旧 §75 的乱码是解析文本问题；`src/data/legionaries.ts` 使用官方原文（含弯引号）并改两项 `implemented:true`，登记 12 项 / 接入 11 项，GRISLY MARK 仍显式未接入。仅在 `legionaryAbilities === true` 且有对应关键词时生效。
- **ICON BEARER**：`src/engine/approvedOps.ts` `aoObjectiveTotals` 在已部署/存活/范围内按原有有效 APL 计总值后，每名合格 ICON BEARER 再 +1。仅控制判定总值改变；不改 `aoEffectiveApl`、实际 APL/AP，也不参与 `aoRitualControl`。可与其它 APL 修正叠加；门控关、失能、未部署、离范围均无加成。
- **FAVOURED**：`aoReadyStep` 于 `tp_decide` 的策略 CP 发放之后、`afterApprovedOpsInitiative` 之前运行。对当前由己方控制、尚无 `taintedBy` 的每个 AO objective，若己方有存活已部署的 FAVOURED 在其 marker control 范围内，则将该 marker 的 `taintedBy` 写为控制方并给该方 +1CP。每个未污化 marker 各一次，不按能力数叠加；已有污化（任一方）不再触发，控制易手也不清除。

### 12.2 状态、CP、界面与快照

- `src/engine/types.ts`：`ApprovedOpsObjectiveState.taintedBy?: TeamId`；正向 `CP_REASONS` 加 `approved_ops_ability` 且从 `SpendCpReason` 排除，不能花费。`src/engine/audit.ts` 的正向来源同步；CP 入 ledger `{tp,team,delta:1,reason:'approved_ops_ability'}`。
- `src/engine/approvedOpsSnapshot.ts`：可选 `taintedBy` 存在时必须是合法阵营（非法值拒绝，缺键兼容旧快照）。`src/ui/ApprovedOpsPanel.tsx`：对应目标行显示 `Favoured：Alpha/Beta 已污化`。`src/engine/abilities.ts` 注释与 `tests/m9LegionaryAbilities.test.ts` 的登记断言同步。
- **附带修复快照历史引用**：验收完赛导出发现旧 validator 以仅现存干员检查 `creditedKillIds` / `seekers` / `targets`，拒绝合法存在于 `state.casualties` 的历史 id（本次为 `ao-beta-butcher`）。引用集合改为现存活 id 加上 casualties；归属、当前选择、key carrier 与 pendingGambit 选项仍只允许现存活 id，无来源 `ao-ghost` 仍被拒。不修改真实地图或规则范围。

### 12.3 验收与基线

- 新增 `tests/stage70LegionaryAbilities.test.ts` 8 项 + `tests/stage70FavouredUi.test.tsx` 1 项，覆盖官方登记/开关、ICON 控制总值与 APL/Ritual 隔离、真实 `tp_decide` 与 CP/审计、负例与已污化不重复、多 marker/TP2 持久、合法 AI 四 TP 完赛与导出导入/重放/战报/坏快照/历史引用、UI 展示。
- 最终本地验证：`pnpm typecheck`、`pnpm test`（**102 文件 / 1013 项全部通过**，原 1004 项回归保留）、`pnpm build`（Next.js 16.5.3）、`git diff --check` 通过。
- 新验收军表为双方各将一名 WARRIOR 换成 ICON BEARER，seed `ao-lead-ai-probe`、Crit `OP-CRIT-2026-01`、Alpha Tac `OP-TAC-2026-SECURITY-01`、Beta Tac `OP-TAC-2026-SEEKANDDESTROY-01` 不变：合法 AI **276 步**至 TP4 `game_end`，新终局哈希 `e449a2006b81da26ee79bbdf00ef623f4ee225256e96c5557280f71d8bae115c`；自然 TP2 Alpha +1CP 且只污化 `ao-alpha`，导出导入及重放战报一致。默认无该能力军表基线仍 **276 步 / `9d698ad8c0ecd34769b229c4ac0f248cba2ecb8358c7ef7a7e38d4fd3e717df2`**，旧开放冻结 133 步哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变；不替换既有基线，不宣称真实地图。
- 提交与回填：见 [`PROGRESS.md`](./PROGRESS.md) Stage 70 记录；代码、测试、规则口径与完成记录同批提交，随后 docs 回填提交哈希并推送。
