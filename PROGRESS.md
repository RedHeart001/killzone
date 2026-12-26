# KillZone Local 项目进度记录

> 更新时间：2026-12-26
> 当前里程碑：Stage 72 · 3D 远征《静默舱段》第一版（废船分支探索、有限军阶成长、可选干员主视角与中文专名）；默认自由 3D 全灭决斗保留
> 最新代码提交：`5cba672`（feat：新增 3D 远征《静默舱段》、军阶成长、职责动力甲/武器与干员主视角，Stage 72，`feat/3d-elimination` 分支）；上一基线 `8275bbc` 为 Stage 71 文档（功能 `685741a`），规则主线截至 Stage 70 `2b5148a`
> 规则与实现口径详情见 [`rules-notes.md`](./rules-notes.md)

## 最新完成：Stage 72（3D 远征《静默舱段》第一版，2026-12-26）

> 按用户后续批准实现：在既有完整官方 KT3 全灭决斗上加入可选中文废船分支探索、长期军阶成长、职责合法甲型/武器解锁与干员主视角。唯一战斗胜负仍是全灭；不引入任务目标、VP 或随机地牢。仅 Angels of Death 为远征玩家队，Legionaries 以混沌星际战士身份作为当前敌军；泰伦虫族、基因窃取者、黑暗灵族等未接入，不换皮替代。

- **默认入口与远征章节**：`src/app/page.tsx` 改由 `ExpeditionRoot` 承载，默认仍为自由 3D 全灭决斗，首页增加“远征·静默舱段”入口与旧实验台入口。`src/data/expedition.ts` 手写第一章 8 个中文房间：entry → cryo/archive 二选一 → junction → armory/medicae 二选一 → bridge → epilogue；3 个实际战斗节点（低温舱、旧档案室、舰桥守关）与两次路线分岔，不同路线敌军称号/文本不同。没有任务行动或任务计分，玩家选择进入战斗才创建正常 KT 战斗；胜利回图，负/平回远征入口且不清长期进度，可重试。
- **原创军阶与官方数值分离**：`src/data/expeditionRules.ts` 为原创、带版本且未冒充圣典数值的有限成长：战功阈值 0/60/150/280/360，对应战斗修士、老兵修士、战术军士、资深军士、连长。R2 最大生命 +1，R3 主武器命中 +1，R4 累计最大生命 +2，R5 主武器攻击 +1；不改 APL、移动、豁免、射程、伤害、暴击阈值、骰子、基座或官方数据表。军阶解锁职责：R1 仲裁者战士/军士，R2 突击仲裁者战士/掷弹兵/军士，R3 歼灭者狙击手，R4 仲裁者枪手/重型仲裁者枪手，R5 星际战士连长；每个职责仍只可用其官方 `allowedLoadouts`，甲型与职责固定（战术甲 Tacticus、狙击手潜行甲 Phobos、重型仲裁者枪手重型甲 Gravis），不允许任意跨职责穿甲。涂装仅外观，提供蔚蓝与金色、深红与金色、黑曜与银白、翠绿与暗金。
- **加值边界与冻结**：`GameState.campaign?: CampaignBattleContext` 仅在显式开启的 `open_play` + elimination 新战斗写入，含 version/chapterId/nodeId/battleId/rank/bonus/roles/armor/paint；`createOpenPlayGame` 创建时把军阶加值固化为 Alpha 干员当前战斗有效数值（所有主武器适用档案同步），原生 AOD 数据表和原官方流程值未改，自由决斗不带 context、不获得加值。快照校验版本、加值、职责/甲型一一对应及军阶合法性；重建候选时保留自定义远征名册和 campaign，恢复后重放初态哈希；篡改或未知值拒绝。
- **版本化本机档案与一次结算**：新增 `src/ui/campaignStorage.ts`（`killzone-local.expedition.v1`）和 `src/ui/ExpeditionShell.tsx`；档案保存规则/章节版本、战功、当前位置、名册、涂装、访问/完成/已奖节点、已结算 battleId、尝试次数及 activeBattle（开战时即保存种子、说明与完整快照）。严格校验节点邻接、战功账目、奖励/完成集合和活动战斗；首胜才发对应一次性战功并自动进入路线，重试/刷新/重放/再进同一成功节点不重复发放；负/平不扣永久进度。刷新或重新打开页面能续同一活动战斗；坏档保留原文可导出并要求显式确认重建，未知版本/篡改不静默降级；战斗开始前/结束前均先落盘再更新界面状态。
- **全中文与干员主视角**：新增 `src/ui/zhTerms.ts`，只在 UI/报告显示边界翻译两支小队职责、武器及多档案名、装备、能力、策略、部署提示与操作术语，内部 ID、规则判断、快照键与旧哈希不变；3D 棋盘、操作面板、报告、日志和远征界面共用中文显示。主视角是纯 UI：已部署存活双方干员均可选看（无选中只提示）；镜头置于干员头部高度并朝对手半场，拖动转头、滚轮变焦，无 pointer lock/自由飞行；进入前清除未提交预览并保存俯视镜头，主视角期间棋盘输入只控镜头，隐藏自身模型/操作叠层；退出/Esc、失能、撤退、结束或新局自动退出并恢复原镜头。镜头、POV、选中与涂装均不进入状态/存档哈希或 AI；POV 不是规则 LOS。
- **3D 呈现**：`EliminationBoard3D.tsx` 为远征干员提供三种原创低模动力甲轮廓（标准战术甲、宽肩高厚重甲、带披风窄身潜行甲）、配件与涂装，纯显示不影响命中判定/基座/数值；原自由决斗呈现保持。回合、骰值、移动/射击/技能反馈继续走既有合法 Action 单入口；远征战斗标题和退出不重置战役。
- **验证与真实浏览器验收**：`npm run typecheck`、`npm run build` 通过；`npm test -- --reporter=dot` **110 文件 / 1077 项全部通过**（新增 expeditionCampaign、expeditionPov、expeditionStorage、expeditionLocalization 共 15 项；既有 106/1062 全部回归）。其中固定种子 `exp-ai-probe-1` 的合法 AI 对局经真实规则到 `game_end` 全灭、fetch 零调用/LLM 日志空，导出恢复 campaign 且哈希/回放一致；另覆盖路线奖励与幂等、负/平保留、非法职责/装备/甲/快照拒绝、POV 数学/输入隔离/原镜头恢复及中文化。
- **真实 UI 实测（非自动测试数量）**：本机隔离 Chrome SwiftShader WebGL2 + 最终生产构建；POV 选择 a-exp-0 后画面变化且退出恢复原构图；真实按钮/3D 指针完成远征部署、激活、移动、射击、结束至首场胜利并 R1→R2、编辑合法职责/装备/涂装、刷新不丢，R3 在舰桥以仅点击 Beta 的“AI 自动推演”交付本地 AI 自主决策、Alpha 由 UX 验收脚本点合法按钮，第 5 行动轮胜（Alpha 3 / Beta 0，战功 150→290，R4）；随后 R4 旧档案室 Alpha 仅结束激活、Beta 本地 AI 第 22 行动轮胜（Alpha 0 / Beta 6，战功 290 不变、长期进度保留）。败局回舱重试与中途刷新恢复同一 battleId/stateHash `18654b578cb05d1f19193eb639d492bc029858a8319586d811756936276b3e0b`、部署前/后快照及 6+6 有效数值均已核对；最终构建重启后同一 active battle 仍恢复到 deploy。首场低温舱胜局取证脚本初版曾代点部分 Beta 选项，只作界面/结算证据，不宣称该局完全由本地 AI 操盘。日志、档案和截图只在 gitignored `.workbuddy/expedition-check`。
- **边界**：当前远征仅 AOD/军团战士、线性章节手写事件和 2 个分岔；不含随机地牢、新玩家队或泰伦/基因窃取者/黑暗灵族等敌队、新 LLM 或联网服务、自由军表编辑器、多层/门/窗/攀爬/Vantage/特殊地形、职业树或物品经济。继承 Stage71 的几何近似与单层实心 Heavy/Blocking 范围，不宣称完整核心书边界认证；军阶/加值/职责成长线是原创进度层，不冒充奥斯塔特圣典表格。
- **提交**：feat `5cba672` 包含实现、测试、规则笔记 §80 与本记录；随后 docs 提交仅回填 hash/header，推送 `origin/feat/3d-elimination`，未合入 `main`。

## 前序完成：Stage 71（3D 全灭决斗，2026-12-26）

> 本轮按新的产品决定交付：Warhammer 40,000 同人、Kill Team 第 3 版基础战斗、玩家整队对本地规则 AI；**唯一胜负是全灭，不做任务/任务行动/VP，不引入剧情、营地或成长**。旧开放对战、任务/Approved Ops 与旧 LLM 实验台留作规则实验能力，不再占据默认入口。

- **全灭规则内核**：`src/engine/elimination.ts` 只支持显式版本 `eliminationRules.version === 1`，只允许附在 `open_play`。新局不写任何旧模式字段，旧局不带新键。存活按已部署且 `woundsCurrent > 0` 计算；expended 仍算存活，不因没有 ready 干员判负。双方均有人未终局；恰一方无人则该方对手胜；同时归零才平局，非双人队不冒判胜。`BattleResult` 写 `basis: "elimination"` 与 `eliminationRuleVersion: 1`，`vp` 仅作旧报告结构兼容而不参与胜负。
- **持续到真正全灭**：`src/engine/engine.ts` 的新规则不在 TP4 封存，标准回合仍正常重置并进入下一 TP；`commit` 只有在动作及其响应/反击/额外动作等收尾全部完成且无未决窗口时统一 `settleElimination`。待定守卫、移动、响应与额外动作都不跨过终局。AI 步数保护只暂停/报错，不代替玩家、不判胜。`src/engine/audit.ts` 只为新规则解除 4 TP 审计上限，TP5+、CP 曲线、完整导出/重放可核对；旧模式行为保持不变。
- **可选中性决斗场及快照**：`src/data/duelArena.ts` 原创 `echo-foundry-neutral-v1`，30×22″，5 个 heavy、2 个 blocking 的全高实心障碍（180° 对称，保留部署空间，不使用 Hivesprawl/旧 G0 数据）。`GameState.eliminationArena` 随状态入哈希；`src/engine/eliminationArena.ts` 严格校验版式，不合法或未知规则版本在创建、导入与重放时显式拒绝。旧快照没有新键仍恢复，旧开放冻结回放 133 步 / `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 保留。
- **共享战场几何**：新规则下，部署、Reposition/Dash/Fall Back/Charge 及响应 Charge 的提交、预览候选与 AI 候选共享整基座落点、障碍碰撞和整段位移路径检查；不允许穿障/停进障碍或压人。新竞技场中不提供 hatch/teleport 特例。LOS、掩体、遮蔽、双向 control range 与近战/射击调用由同一批 arena 轮廓驱动，不再误读空旧 `terrain`。首版只有单层封闭实心 Heavy/Blocking，无门、窗、上下层、攀爬、Vantage 或 Electrified/Obscuring 等特殊效果。
- **3D 默认主流程**：新增本地依赖 Three.js `0.188.0`、`src/ui/EliminationBoard3D.tsx` 与 `src/ui/EliminationShell.tsx`；`src/app/page.tsx` 默认进入 3D 决斗表单/对局，`/legacy` 保留旧 GameShell。开局可选现有两支队伍（Angels of Death / Legionaries）、种子、已接入战术与装备的合法预设名册，玩家指挥 Alpha、Beta 为本地确定性 AI；不改队伍数值或官方规则。3D 显示原始竞技场、基座、障碍、选中/激活、可部署/可移动/目标/射程、预览与骰值反馈；可旋转、平移、缩放、全桌/聚焦/重置，镜头状态不入哈希。棋盘左键选择/预览/确认，拖动部署/移动，点击动作与战报仍接入原动作单入口。
- **本地零 token 与界面口径**：默认入口及新局不调用/不显示 LLM 控件，旧实验台保留。`src/ui/gameController.ts` 为全灭规则加硬门：LLM 意图准备/开关/推演入口拒绝或回落本地 `aiStep`/`aiAutoPlay`，不读取旧保存配置；新局和导入后强制 `aiLlmEnabled:false` 且 `aiControl:"beta"`。`src/data/openPlay.ts`、`src/ui/engineBridge.ts`、`gameStore.ts` 的新开局路径仅走该规则；新状态条/动作提示/报告不再显示 `/4 TP`、VP 胜负或任务目标，只显示行动轮、存活/失能、全灭结果；战报保留 CP、伤害、失能名单、CP 曲线、回放、快照。
- **几何定位（避免过度声称）**：全灭场使用与旧模式分开的程序化 LOS/掩体/遮蔽口径，32 点视线采样、近端掩体/遮蔽豁免等仍是近似实现，没有声称通过完整核心书边界认证。首版范围是可运行的单层实心障碍 3D 全灭基础战斗，不是完整官方地形/任务包模拟器；规则未核清处没有被静默评分。
- **新增验证**：`tests/eliminationCore.test.ts` 18 项（创建/非法版本拒绝、旧口径与冻结哈希、胜/负/同时平局/expended、待决窗口门控、真实 commit、TP5+、审计/重放/快照与篡改）；`tests/elimination3dMath.test.ts` 27 项（英寸↔Three 坐标、相机边界/取景/手势数学、真实七障碍版式）；`tests/eliminationGame.test.ts` 1 项（`arena-probe-1` 本地规则 AI 打完整局，跨过 TP4，`elimination` 封存、完整重放末哈希一致、fetch 零调用）；`tests/eliminationShellUi.test.tsx` 3 项（默认表单、选队/战规/装备后开局且只启用 Beta 本地 AI、旧 LLM 禁用、快照导出导入）。共新增 4 文件 49 项。旧 UI 测试改为直接挂载 `GameShell` 以保留旧页面覆盖，架构测试同步区分 `/legacy` 与默认 `page.tsx` 边界。
- **验收**：`pnpm typecheck` 通过；`pnpm test -- --reporter=dot` **106 个测试文件 / 1062 项全部通过**；`pnpm build` 通过（Next.js 16.5.3）；冻结旧开放回放不变。固定种子 AI 对局由 `tests/eliminationGame.test.ts` 与 `tests/eliminationCore.test.ts` 覆盖，前者实际跨过标准 4 TP 后以全灭结束，测试环境断网式 fetch spy 零调用。
- **真实浏览器验收（手工驱动，不计入自动化数量）**：本机 Chrome + WebGL2（SwiftShader）打开 `http://127.0.0.1:3100`，默认 3D 棋盘无 fallback/页面异常；表单开局 `arena-probe-1` Legionaries 对 Legionaries，实际点选部署、激活、移动模式与地面落点，一次 Reposition 提交后 APL 3→2；在 Strategy→Firefight 各阶段按可用动作推进，AI 回合由「AI 自动推演」接管。最终真正进入全灭终局：第 37 行动轮 Beta 胜、Alpha 0 / Beta 6；展开战报刷新回放为 **1203 步**、存活来源 replay、Beta 对 Alpha 伤害合计 85、CP 曲线到 TP37、无任务/VP 胜负显示；浏览器未捕获 AI API 请求，未使用付费模型。截图/日志仅存 gitignored `.workbuddy/checks`（如 `duel-landing.png`、`duel-started.png`、`duel-deployed.png`、`duel-first-move.png`、`duel-final.png`、`duel-final-report.png`），不提交为产品资产。该局是验证用的真实输局（玩家侧多数激活直接结束，Beta 规则 AI 合法完成击杀），不是虚构的玩家胜利演示。
- **明确边界**：首版不含原创剧情/营地/成长、新队、自由军表、完整官方地形层级/特殊规则、独立 3D 资源商城或联网对战；旧的通用装备整队选择/AO 任务等历史债务仍留在实验台/后续工作，不算本轮全灭主线完成。
- **提交**：feat `685741a` 包含实现、测试、`rules-notes.md` §79 与本记录；随后 docs 提交仅回填哈希和本 header。尚未合入 `main`，本轮交付分支为 `feat/3d-elimination`。

## 前序完成：Stage 70（Legionaries ICON BEARER / FAVOURED OF THE DARK GODS，2026-12-24）

> 只接入官方 `[LG]` p.2 的 ICON BEARER 与 FAVOURED OF THE DARK GODS；GRISLY MARK 保持 `implemented:false`，不改真实地图、其它队伍或 Tac。口径与验收详见 [`rules-notes.md`](./rules-notes.md) §78。

- **官方来源与数据登记**：本地官方 Legionaries PDF（Last Updated 28/10/2026）p.2 可直接抽出两项能力全文，原 §75 的乱码只是旧的解析文本问题。`src/data/legionaries.ts` 用官方英文原文（含印刷的弯引号）替换二手转录，来源注明本地官方 PDF p.2；两项均改为 `implemented:true` 并移除未接入原因，登记 12 项中已接入 11 项，仅 GRISLY MARK 仍显式未接入。`src/engine/abilities.ts` 的注释与 `tests/m9LegionaryAbilities.test.ts` 的数据断言同步更新。
- **ICON BEARER**：`src/engine/approvedOps.ts` 的 `aoObjectiveTotals` 在原有“已部署、存活、关键词过滤、在 AO marker control 范围内”筛选后，于 `legionaryAbilities === true` 且该干员具备 ICON BEARER 时，为己方控制判定总值再加 1。只在 marker 控制判定计这项加成，**不改 `aoEffectiveApl`、实际 APL/AP 或 `aoRitualControl`**；与既有其他 APL 修正可叠加。门控关闭、失能、未部署或范围外均不加成。
- **FAVOURED OF THE DARK GODS**：`aoReadyStep` 在 `tp_decide` 发放策略阶段 CP 后、交接到下一阶段前结算。对本队当前控制且尚未污化的每个 AO objective，若控制方有已部署存活、具备 FAVOURED 的干员在其 marker control 范围内，则将 `objectives[].taintedBy` 写为控制方并为其 +1CP。每个符合条件的 marker 各触发一次，不按多名 FAVOURED 叠加；已被任一方污化的 marker 不再触发，即使之后易手；污化整场保留，跨 TP 不清理。门控关闭或只在范围内但未控制时不给 CP；控制权由刷新后的当前局面判定。
- **CP 与状态/界面**：新增正向 CP 来源 `approved_ops_ability`（CP 台账记 `{tp, team, delta:1, reason:'approved_ops_ability'}`，计入正项审计，不属于可花费 CP 来源）；`ApprovedOpsObjectiveState` 加可选 `taintedBy?: TeamId`，快照校验可选存在时的阵营合法性，旧快照缺键仍可导入。`ApprovedOpsPanel` 的每个目标行在已污化时显示 `Favoured：Alpha/Beta 已污化`。
- **顺带修复快照历史引用**：自然完赛验收的导出发现，旧校验仅允许 `state.operatives` 现存 id，但已被击杀的敌方干员仍会合法出现在 `state.casualties` 与击杀者的 `creditedKillIds`（如 `ao-beta-butcher`）。`src/engine/approvedOpsSnapshot.ts` 为 seekers / targets / creditedKillIds 的引用集合纳入 `state.casualties` 中记录的历史 id；当前干员归属、选择、搬运者及待选仍只认现存 operative，无来源的 `ao-ghost` 仍被拒绝。该修复不放松污化字段校验。
- **新增测试**：`tests/stage70LegionaryAbilities.test.ts` 8 项覆盖官方文本/登记、ICON 加成与真实 APL/Bonus 叠加及 Ritual 排除/边界/门控、真实 `tp_decide` 的污化与 +1CP/负例/重复污化/多 marker/TP2 易手仍保留、同 seed 合法 AI 四 TP 完赛（含导出导入、战报、坏 `taintedBy` 与历史 id 校验）；`tests/stage70FavouredUi.test.tsx` 1 项验证目标行显示污化状态且不误标其他目标。
- **验收（最终本地执行）**：`pnpm typecheck` 通过；`pnpm test` **102 个测试文件 / 1013 项全部通过**（Stage 70 新增 9 项，原 1004 项回归保留）；`pnpm build` 通过（Next.js 16.5.3）；`git diff --check` 通过（仅 LF/CRLF 提示）。验收通过后才回填本节。
- **确定性与兼容**：新增专用验收军表（双方各把一名 WARRIOR 换成 ICON BEARER，不改变队伍）仍用 seed `ao-lead-ai-probe`、Crit `OP-CRIT-2026-01`、Alpha Tac `OP-TAC-2026-SECURITY-01`、Beta Tac `OP-TAC-2026-SEEKANDDESTROY-01`；合法 AI **276 步**到 TP4 `game_end`，新终局哈希 `e449a2006b81da26ee79bbdf00ef623f4ee225256e96c5557280f71d8bae115c`，自然在 TP2 由 Alpha 得 1CP 且只污化己方 `ao-alpha`；同一状态导出→导入→再导出字节一致，重放战报无错且 CP 收尾吻合。**既有不含该 icon 的默认合成军表基线仍为 276 步 / `9d698ad8c0ecd34769b229c4ac0f248cba2ecb8358c7ef7a7e38d4fd3e717df2`，旧开放冻结回放仍为 133 步 / `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`，均不替换。**
- **提交**：`2b5148a`（feat，代码/测试/规则笔记/PROGRESS 同提交；随后 docs 提交回填哈希与 header HEAD 并推送 `origin/main`）。

## 前序完成：Stage 69（Legionaries BUTCHER · DEVASTATING ONSLAUGHT，2026-12-24）

> 按已确认的 `PLAN.md` §11 与官方 `[LG]` p.2 全文实施；只接通第二段响应 Charge，不改其他能力、队伍、地图或 Tac。规则口径详见 [`rules-notes.md`](./rules-notes.md) §77。

- **官方来源与范围**：本地官方 Legionaries PDF（Last Updated 28/10/2026）p.2 的 BUTCHER 卡完整印有第二段：敌方干员每次激活或反制结束后，可选此干员 2″ 内一名敌方干员，执行一次免费 Charge（可将自身令改为 Engage），但不能移动超过 2″，且必须停在所选目标 control range 内。p.10–11 勘误未改写该段。旧 §75.7 的“BattleScribe/字形乱码待核”只是本地解析文本的问题，本轮移除 `implemented:false`，并保留第一段“敌方不能 assist”。仅在 `legionaryAbilities === true` 且干员带 BUTCHER 时生效，不冒称实现其他未接入能力。
- **触发与交接**：`src/engine/engine.ts` 在真正结束敌方激活或反制时统一检查；`endActivation`、普通 counteraction、on guard 打断后结束、skipWrath 真正交接及 AO counteraction 收尾均可触发，`skipCounteract` 明确排除。仅存活/已部署且 `baseGap <= 2″` 的敌方符合目标资格，不要求可见；同队取首个真正有目标的 BUTCHER。窗口以 `pendingDevastatingOnslaught: { team, operativeId, lastActorTeam }` 暂停交接且与其他窗口互斥；成功 Charge 后刷新 objective controller，skip 只关闭窗口并继续交接，不移动/不刷新控制，不重复结束 TP。
- **独立免费 Charge**：`onslaught_charge` 为 0AP，不写 AP/`actionsUsed`/`activationState` 台账；不继承自己的 Heavy、减费 Breach、本次激活已 Reposition/Dash/Fall Back 等历史限制，也不清除这些历史字段。仍校验起点不在敌方 control range（既有 MOBILE 等 tactic 例外保留）、终点可放置、普通移动位移上限精确 2″（`1e-9` 仅浮点容差）、最终在所选目标 control range；默认 Engage 写回持久、清除 onGuard。合法 Teleport pad 是独立分支，沿用两 pad/占用/每次一次规则，不叠加 2″ 位移上限但最终仍须在所选定目标 CR。`skip_devastating_onslaught` 仅关闭窗口。另补 QUICKSILVER SPEED 成功后记录 `movedThisTp`。
- **ActionSpec、快照、回放与 AI**：`src/engine/actions.ts`、`types.ts`、`actionSpec.ts`、`snapshot.ts` 加两动作及可选窗口形状/互斥校验，非法 spec/窗口拒绝，窗口可存入快照并确定性重放。`src/ai/candidates.ts` 仅将 `canExecute` 合法且带合法落点/传送的 Charge 与 skip 交评分；无合法落点时仍生成合法 skip，`driver.ts`/`utility.ts` 认识响应窗口。无新依赖、无生产任务注册表或真实地图数据修改。
- **UI 与已知边界**：`src/ui/engineBridge.ts`、`viewModel.ts`、`gameController.ts`、`BoardCanvas.tsx`、`ActionPanel.tsx` 接入选目标、落点预览、原因显示、执行/取消与放弃。普通落点预览/点击可执行合法直达 Charge；合法 Teleport pad 分支目前只有 `teleport:true` ActionSpec 重建与控制器提交验收，**不提供独立传送预览按钮**；不是完整传送点击体验，未声称实现。
- **测试矩阵**：新增 `tests/stage69DevastatingOnslaught.test.ts` **31 项**（数据/开关 5、回放快照与独立 Charge/AI 集成回归 7、响应窗口与候选 3、免费 Charge 结算 4、反制结束与交接 4、落点/control range/pad 3、传送分支 3、previewMove 2）与 `tests/stage69OnslaughtUi.test.tsx` **22 项**（jsdom 选目标/高亮/预览原因/取消/切换/放弃、store dispatch、Teleport ActionSpec 控制器、MOBILE、ActionPanel）。扩展 `tests/m9LegionaryAbilities.test.ts` 数据断言与 `tests/approvedOpsAi.test.ts` 轨迹长度。覆盖活/未部署/Butcher 无目标/2″ 边界、0AP 与状态保持、失败回滚、on guard/Wrath/AO、独立 Charge 不继承限制、成功刷新控制、ActionSpec 往返/坏字段、快照往返及坏窗口、逐步 replay、AI 直接评分/确定性选择/无合法落点 skip 等；旧 `pnpm test` 951 项全部保留。
- **验收（最终本地执行）**：`pnpm typecheck` 通过；`pnpm test` **100 个测试文件 / 1004 项全部通过**（Stage 69 新增 53 项 + 原 951 项）；`pnpm build` 通过（Next.js 16.5.3）；`git diff --check` 通过（仅 LF/CRLF 提示）。验收通过后才回填本节。
- **冻结基线**：开放对战冻结回放仍 **133 步**，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。AO 简化合法 AI seed `ao-lead-ai-probe` 因新窗口自然出现 skip，由 **274 → 276 步**；终局哈希仍为 `9d698ad8c0ecd34769b229c4ac0f248cba2ecb8358c7ef7a7e38d4fd3e717df2`，`tests/approvedOpsAi.test.ts` 仅更新步骤数。未改 AO 274 步旧基线记录的含义：那是 AO 交付时、尚未启用本窗口前的历史记录。
- **提交**：`6a3674b`（feat，代码/测试/规则笔记/PROGRESS 同提交；随后 docs 提交回填哈希与 header HEAD 并推送 `origin/main`）。

## 前序完成：Approved Ops 2026 合成规则内核（S3-1/S3-2，2026-12-23）

> 用户接受二手规则证据作为明确标注的工程基线，并批准先完成 P0→P4（合成地图/军表）、验收通过后才回填进度。真实地图/特殊地形仍不做；不是官方规则认证。口径、证据、校正与未决项以 `rules-notes.md` §76 为准，旧 NO-GO 历史保留在下方与 `PLAN.md` §10。

- **P0 来源底账**：`rules-notes.md` §76.1–76.4 固定官方材料实际覆盖范围（官方 12 页只有框架/地形/地图，无卡牌全文）、Wahapedia/GitHub/评测的二手分级；登记 initiative 发卡含 TP1、Kill grade 比较只在终局、TP1–3 修正卡、Transmission 2026 无每 TP 2VP 上限的暂定口径、Primary 上限外追加假设，以及 Blood Rites Ritual/Ceremony 冲突不猜。
- **P1 独立 AO 内核**：新 `approved_ops` 模式、可选 `GameState.approvedOps`、`createApprovedOpsGame` 合成夹具（不进入生产 `MISSION_REGISTRY`、不改旧 Hivestorm 任务）。含设置/部署、每 TP roll-off 与 initiative 卡（含开局 Re-roll 卡、TP1–3 发卡、交替 pass、不计 1–6 夹值、Re-roll 取代修正、平手归原非先手）、Ready/CP、TP1 秘密 Primary、Sequence、战前 Tac/揭示、Firefight、每 TP/终局结算。AO ActionSpec 校验/重建、AP/敌 control range/TP2+ 与每卡/每次激活/反制限制、快照校验、确定性回放/战报/候选 AI 同路径。
- **P2 Crit Op 9/9**：Secure、Loot、Transmission、Align Data-Spirits、Sacred Ground、Key Extraction、Signal Pulse、Unlock Archeotech、Sequence Code 的全部任务动作、标记、时点、限制、封顶与终局条件接入独立 AO 状态；未改写旧 Hivestorm transmitting。
- **Kill/Primary**：按起始敌方人数 5–14 表升级（每级 +1VP、终局 grade 严格高者再 +1）、Kill grade 比较非纯击杀数、多级跃升/重复失能不计；Crit/Kill/Tac 各轨 6VP 统一网关、Primary 终局 `ceil(final regular/2)` 上限外追加并单独入账。
- **P3 Tac Op 5/12 可执行**：Security 的 Seekers、Secure Perimeter、Ritual；Seek & Destroy 的 Targeted for Elimination、Trophies。支持 archetype 校验、TP1 禁用、选取/对手回应、标记、得分/限制/终局。Blood Rites 仍 `implemented:false`；其余六张待新 archetype 的 Tac 仅数据占位，选择/动作均拒绝且不静默计分。**按原批准计划的歧义门控，实质完成 5 张（原目标清单列 6 张，Blood Rites 不猜实现）。**
- **P4 UI / AI**：新增 `ApprovedOpsPanel` 合成测试台，可从界面选 Crit 与当前可用 Tac，展示三条轨道/6VP/Primary/标记/限制/合法任务动作/流水；秘密 Primary 揭示前不泄露；用既有棋盘、操作桥、AI、回放/恢复/战报。简化合法 AI 仅按现有估值选候选，不等于强 AI。
- **显式范围/缺口**：仅合成地图和两支合成 Legionaries 夹具；真实地图坐标/地形扩展/LOS/特殊地形仍是 NO-GO，未开始 S3-3。未完整建模 ignored-for-kill-op 特异选择限制、Key Pick Up Marker/携运冲刺/重部署细则、Trophies 的官方可选放置（当前确定性自动合法放置）、Ritual 1″ 半径近似及 §76.3 假设。其余队伍/未实现 Tac 不得声称支持。
- **验收证据（最终）**：`pnpm typecheck` 通过；`pnpm test` **98 文件 / 951 项全部通过**（原 889 + AO 62：数据 14、内核 35、冒烟 1、AI 1、UI 5、快照 3、自然四 TP 验收 3）；`pnpm build` 通过。旧冻结回放 133 步哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变，旧 Hivestorm 回归通过。AO 验证覆盖九 Crit/五 Tac/Kill 阈值及多级/终局、所有流程与拒绝、秘密隐藏、合法候选自然 TP4（seed `ao-acceptance-full4`，188 步，5–5 和局且双轨 3+Primary2）、中途快照重放/恢复/战报一致；AI seed `ao-lead-ai-probe` 274 步哈希 `9d698ad8c0ecd34769b229c4ac0f248cba2ecb8358c7ef7a7e38d4fd3e717df2` 已固定回归。

## 0. 最近完成：Stage 68（Legionaries 数据卡专属能力，11 项登记 / 8 项接入）

> 记录时间：2026-12-23。完成 PROGRESS §4 中「Legionaries 数据卡专属能力（含 Butcher 免费 Charge 后半）」的剩余规则项；能力归属按数据卡印刷关键词推导（与 Stage 67 AOD 同口径），全部以可选键 `legionaryAbilities` 门控，冻结旧回放哈希不变。

- **已完成（8 项接入）**：
  - **IN THE EYES OF THE GODS**（Aspiring Champion，官方 Jan-25 团队规则页口径）：每 TP 一次失能敌方后 +1 APL 直到本 TP 结束。中央击杀钩子 `handleKillTriggers`（任何伤害来源）写入 `eyesOfTheGodsUsed` 与 `Operative.aplBonusThisTp`；`effectiveApl` 合并 `aplBonusThisTp`；TP/Ready step 清理；RESOLUTE 目标不受影响（`aplPenalties` 既有口径）。
  - **DAEMONIC AURA**（Chosen）：Fall Back 者在 Chosen control range 内掷 1D6，3+ 取消动作（AP 不消耗）。实现为 `fallBack.apply` 内的门控掷骰：3+ 时 `aborted` 回滚（状态与 RNG 完全不变）；确定性引擎下同一局面重试得到同一掷点（口径记 §75）。
  - **SOUL GORGE**（Chosen，Update 1.0）：Fight 序列完全结束后，未失能且「击杀对手或造成过 Critical Dmg」时回复至多 D3+1（固定策略尽量回满）。挂接 `resolveFightFromAttackDice` 与 `settleUnendingBloodshed` 两条收尾路径；击杀判定用「对手在失能名单」（对对手的全部伤害都来自对手的战斗打击）。
  - **UNLEASH DAEMON**（Anointed）：0AP 每场一次激活规则（新 ActionKind `unleash_daemon` + `unleashDaemonUsed`/`unleashDaemonActive`）；受伤 Dmg ≥4 −1（射击主/次目标、Fight/UB strike、Devastating 全覆盖；NURGLE 与 Vigour 合计至多 −1 的口径按整段近似）；Daemonic Claw 获得 Ceaseless + Lethal 5+（掷骰阶段武器增强）；任务 marker 禁令无效果（开放对战未建模，见 §75）。
  - **SIPHON LIFE**（Balefire Acolyte）：Life Siphon / Fell Dagger 的武器规则——每 TP 一次（`siphonLifeUsedThisTp`），每枚造成伤害的攻击骰使 6″ 内可见、缺伤口最多的友方 LEGIONARY（含自己）回复 1 伤口（critical 逐骰回 D3）。射击两条路径 + Fight 逐 strike 接入；**不改数据武器档案**（按 BALEFIRE ACOLYTE 关键词 + 固定武器 id 推导，冻结回放武器哈希不变）。
  - **VICIOUS REFLEXES**（Shrivetalon）：反击（防守方）时由防守方先结算第一枚攻击骰（交替顺序从防守方开始）。
  - **HORRIFYING DISMEMBERMENT**（Shrivetalon）：近战击杀后选 3″ 内可见的另一名敌方 APL −1（到其下次激活结束，复用 `applyAplPenalty`）；固定策略取 id 最小候选；射击击杀不触发。
  - **INFERNAL PACT**：Stage 57 已接入，本轮在登记表中补全状态。
- **显式未接入（3+1 项，登记 `implemented:false` 与原因）**：
  - `DEVASTATING ONSLAUGHT` 第二条（BattleScribe 转录的「敌方激活/反制结束后的自由 Charge」）：需新响应窗口与 0AP 有限 Charge 机制；第一条（敌方不能 assist）Stage 49 已接入。
  - `ICON BEARER` / `FAVOURED OF THE DARK GODS` / `GRISLY MARK`：依赖 objective marker / taint / Pick Up Marker（任务系统 S3 线），开放对战引擎未建模。
- **门控与兼容**：`OpenPlaySetup.legionaryAbilities`（缺省启用；显式 `false` 时状态不写键）；`createOpenPlayGame` 默认写入 `legionaryAbilities: true`（UI / 任务 / AI 对局 / playGame 同口径）；冻结旧回放测试显式传 `false`（与 `baseRadiusIn: 1` 的历史覆盖同惯例）。新状态键全部可选、仅触发写入；快照校验（`legionaryAbilities` 必须为 true、新记录键形状、未知阵营/干员拒绝）。
- **数据与来源**：`LEGIONARY_ABILITY_RULES`（12 项，p.1–3 与 Update 1.0 原文；本地 PDF 数据卡能力文本框为字形乱码，经 Warhammer Community 官方团队规则页 + BattleScribe 数据转录，标注待官方卡包核对）。
- **测试与验收**：新增 `tests/m9LegionaryAbilities.test.ts`（12 项）；`pnpm typecheck` 通过；`pnpm test` **91 文件 / 889 项全部通过**；`pnpm build` 通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。
- **当前分支**：`main`（提交与推送见本节末尾）。

## 0A. S3-0 设计探针（只分析，不改引擎；规则笔记 §74）

> 记录时间：2026-12-23。按 `PLAN.md` §6 执行 S3 首个子阶段（设计探针/ go-no-go），产物为 `rules-notes.md` §74。

- **已完成**：
  - Approved Ops 2026 规则台账（Set Up 五步、Kill Op 等级表、9 Crit Ops、12 Tac Ops、Primary Op、6VP 上限、initiative 卡）来源：本地官方 Companion PDF（Hivesprawl 地形规则 + 地图键，p.5–9）+ Wahapedia 二手转录（任务规则全文，标注待官方卡包核对；Kill Op 表列头串联需还原）。
  - 地形模型扩展最小方案：`TerrainFeature.parts?` 可选多层/多 kind part（Vantage/Ceiling/Accessible/Heavy/Light/Blocking/Electrified/Obscuring/Exposed/Insignificant），估算了 `coverProfile` / `isObscured` / 移动与 LOS 的影响范围；指出 Electrified 依赖缺失的攀爬/垂直模型。
  - 地图评估：本地 PDF p.10–12 地图为图片（parsed 文本仅字母件号、无坐标）；本地无 PDF 渲染/图像工具链，未执行 Hivesprawl Map 1 栅格标定与叠加校验图。
  - go/no-go 结论：**整体 NO-GO**（判据 ① 不满足、② 有条件、③ 未满足）；S3-1/S3-2/S3-3 暂停，待官方卡包原文 + 地图渲染/标定工具链，或用户确认接受二手文本并用合成地图启动 S3-1。
- **提交**：随文档提交（见本节记录）。

## 1. 当前验证基线

| 检查项 | 状态 |
|---|---|
| `pnpm typecheck` | 通过 |
| `pnpm test` | **102 个测试文件 / 1013 项全部通过**（Stage 70 新增 9 项：引擎/集成 8 + UI 1；原 1004 项回归保留） |
| `pnpm build` | 通过（Next.js 生产构建） |
| 冻结旧回放回归 | 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`（AO 后不变） |
| AO 合成基线 | 默认合成军表 `ao-lead-ai-probe` 简化 AI **276 步**（交付 AO 时为 274 步）；终局哈希仍为 `9d698ad8c0ecd34769b229c4ac0f248cba2ecb8358c7ef7a7e38d4fd3e717df2`；Stage 70 另以双方带 ICON BEARER 的验收军表固定 **276 步 / `e449a2006b81da26ee79bbdf00ef623f4ee225256e96c5557280f71d8bae115c`**，不替换默认基线；自然候选 seed/重放见前序 AO 完成记录 |
| 网络测试约束 | 测试不联网，http/LLM 调用均注入 `fetchImpl` / provider 打桩 |
| 数据边界 | 官方 PDF 与 `data/sources/`、`data/parsed/` 均已 gitignore，不入库、不分发 |

## 2. 总体完成情况

### 基础引擎与流程

- 第 3 版确定性纯函数引擎（N2：种子可复现；N6：edition 跨版本拒绝）。
- 回合流程：`setup → deploy → turning_point ×4 → game_end`，Strategy / Firefight 子阶段、部署、initiative、CP 发放、Gambit、交替激活、Counteract、On Guard 等。
- 通用动作：Reposition / Dash / Fall Back / Charge / Shoot / Fight / Guard，含 AP 成本、每次激活限一次、Injured、掩体/可见性/视线与几何判定。
- Close Quarters / Killzone: Tomb World 规则：Operate Hatch、Hatchway Fight、Breach、传送 pad、Guard/On Guard 等；Killzone: Armageddon 地形规则仅记录在规则笔记中。
- `GameState` 状态模型、`stateHash` 规范化哈希、CP/VP 台账与 `auditState` 审计。
- 快照导出/导入（中断恢复、版本/哈希/结构校验）与回放日志（`ActionSpec` 可重建动作、逐步骤重放、单步查看）。
- 战报：VP/CP 曲线、objective 控制时长、存亡/失能、存活 TP、伤害来源统计（含可选 `DamageObserver`，不写入状态哈希）。
- 任务规则数据驱动的引擎能力：objective 控制（APL contesting，[W-CR] 二手口径 + 几何近似）、`controlledTps` 累计、`INITIATE TRANSMISSION` 任务动作，以及 Hivestorm 的 transmitting VP 结算、TP Move 修正、TP4 Dash 失误、随机 Massif Ballistus edge、TP3 Ready step 伤害与 Shockwave token。

### Approved Ops 2026 合成规则内核（独立模式）

- 独立 `approved_ops` 模式与 `approvedOps` 命名空间，不占旧 `MissionDefinition`/`missionRules`，生产 `MISSION_REGISTRY` 仍不编造真实任务。
- 九 Crit + Kill + Primary（三条常规轨各 6VP、Primary 终局派生奖励）+ 五张可执行 Tac（另七张数据占位）；主流程/限制/每 TP 与终局结算、快照校验、ActionSpec、AI 候选、报告与合成测试台 UI。
- 口径为二手工程基线（`rules-notes.md` §76），合成地图与夹具限定；真实地图/地形、未实现 Tac 与已标注缺口不包含在完成范围内。

### 军表与数据驱动

- Legionaries 官方数据卡与武器档案；`.ros` XML 导入导出、`.rosz` ZIP 导入导出（Stage 36 补齐导出；无第三方依赖，拒绝 ZIP64/加密/路径穿越等）；Stage 50 起 `rosz.ts` 改为浏览器可用（纯 TS inflate / stored-block DEFLATE / CRC32），界面新开一局区可上传 `.ros/.rosz` 作为下一局待用军表、导出当前会话军表（仍只支持 Legionaries 单 force，快照恢复会话不可导出）。
- **第二支官方队伍 Angels of Death**（Stage 40，[AOD] p.1–14 官方在线规则 PDF）：9 张数据卡、22 条武器档案、15 个装备选项与编成组合、勘误 p.10（Move 5"、Bolt pistol 等）；注册到 `TEAM_REGISTRY`（`legionaries` + `angels_of_death`）；Stage 42 接入 **Astartes**（每次激活可做两次 Shoot/Fight、两次 Shoot 至少一次 bolt 武器、两次都用 bolt sniper rifle / heavy bolter 时第二次 +1AP、无视 order 可 Counteract）；Stage 48 补官方基座 32/40mm（数据卡 `baseMm`）；Stage 43 接入 **Chapter Tactics 承载 + 第一批 4 项**（AGGRESSIVE 近战 Rending、SHARPSHOOTER 未移动时 bolt 武器 Accurate 1 + Severe、SIEGE SPECIALIST 远程 Saturate、HARDY 防御骰 5+ critical）与界面战规选择（主/副各一，先选后「新开一局」生效）；Stage 44 接入 **Chapter Tactics 第二批**（DUELLER normal 1 挡 1 挡 critical、RESOLUTE 忽略 APL 改动且免疫 Shock、MOBILE Fall Back −1AP 与敌方 control range 内 Charge）；Stage 45 接入 **STEALTHY**（掩体骰保留为 critical success），**Chapter Tactics 8 项全部接入**；Stage 49 接入 Fight assist 内核与 SIEGE SPECIALIST 后半（敌方不能 assist），并接入 Legionary Butcher Devastating Onslaught 第一条；ploys / 专属能力等仍缺。
- 通用 `TeamDefinition` / `TeamRegistry` 与数据驱动开局；现有两支官方队伍（Legionaries + Angels of Death）。
- 通用 `MissionDefinition` 数据模型、校验、注册表与 `createMissionGame`；生产 `MISSION_REGISTRY` 当前为空（不编造坐标/假任务）。
- 通用 `unique` 数据卡专属动作重建工厂；生产 `UNIQUE_ABILITY_REGISTRY` 为空。

### AI 与 LLM

- `Observation` 脱敏观测、候选动作枚举、确定性效用评分、行为树（setup/部署/战略阶段）与 Firefight 效用决策。
- `updateOrderBelief` 公开历史信念更新（工程启发式，不读敌方真实 order）。
- LLM 领域层：provider 配置校验、密钥密文/尾号/指纹台账、脱敏视图、连通性测试分类、备用链与回退。
- 服务端 LLM 设置：SQLite `llm_provider/llm_secret/llm_assignment`、AES-256-GCM 本地密钥加密、`/api/llm/*` 路由、`/llm` 设置页。
- AI 使用已保存配置：`readinessFor`、备用链装配、`POST /api/llm/ai-game` 服务端自演（无提供商时不发网络请求）。
- 棋盘界面内 AI 推演面板：`AI 推演一步` / `AI 自动推演到终局`（关闭 LLM 时不发网络、沿用无 LLM 推演；开启后见 Stage 35；每步仍走 `dispatchAction → applyAction → commit` 单入口）。
- AI 单阵营接管（Stage 34）：AI 接管选择为关闭 / Alpha / Beta；开启时 AI 只允许/自动推进受控阵营的回合（系统流程动作可推进），停在人类回合或终局并给出中文提示；关闭时保持原 `AI 推演` 语义与回归。
- LLM 战术意图接管当前棋盘会话（Stage 35）：每个 TP 开场（Strategy 掷骰前）经 `POST /api/llm/board-intent` 用服务端已保存配置请求意图/权重；只上送脱敏 `TacticalSummary` 并由服务端严格校验重建；无可用提供商/失败/超时/非法响应按 N1 退回默认权重；生效权重不可变写入 `ReplayLog.llmWeights[tp]` 与 `ai.tpWeights[tp]`（N2 可复现重放），提交仍只走 Action 单入口。
- LLM 意图请求可取消（Stage 37）：关闭开关 / 新开一局 / 导入快照 / 发起新请求 / 推演开始时立即 `AbortController.abort()` 中止底层 HTTP（`AbortSignal` 透传 `fetch`）；被中止的请求记「LLM 意图请求已取消」，不写权重、不记回退、不推演；迟到响应照旧按 `llmRunEpoch` 丢弃。

### 界面与知识库

- 2D 棋盘界面（Next.js + React）：Canvas 绘制、移动/攻击/部署高亮、测距工具、动作面板、任务规则面板（objective 控制/VP/transmitting/随机边/Shockwave token/任务动作）、战报/回放/快照复盘面板（含任务摘要及「从第 N 步继续对局」）、AI 推演面板、对阵队伍选择（Legionaries / Angels of Death）与 Chapter Tactics 选择（主/副各一，仅 AOD 一侧显示）及本地化状态提示。
- 架构约束：UI 与引擎之间只有 Action 单入口；`commit` 静态审查只在 `engineBridge.applyAction` 出现一次；`src/app` 仅接 UI 与 `/api`；零 `NEXT_PUBLIC_`；`node:sqlite` 仅服务端；无定时任务/自动写库。
- 知识库校验台 `/knowledge`：五类资料检测、不可变快照、候选采纳/忽略/回退、5 条 `/api/knowledge/*` 路由与 SQLite 台账。

## 3. M9 打磨阶段完成记录（Stage 16–60）

| Stage | 内容 | 提交 |
|---|---|---|
| 16 | 数据驱动队伍注册表、旧回放冻结回归 | — |
| 17 | 棋盘边界校验统一到引擎 `src/engine/board.ts` | — |
| 18 | 战报伤害输出统计、修复中途 `survivedTps` | `40791a7` |
| 19 | 战报/回放查看/快照导入导出接入界面右侧栏 | `c8be9d8` |
| 20 | 任务包数据模型 `MissionDefinition` 与合成任务包回归 | `8f2476f` |
| 21 | `unique` 数据卡能力通用重建工厂（生产注册表为空） | `3eee173` |
| 22 | `.rosz` ZIP 只读导入 | `d99dfac` |
| 23 | `updateOrderBelief` 公开历史信念更新接入 | `dfd0d64` |
| 24 | LLM 提供商配置/密钥台账/连通性测试领域层 | `042b12d` |
| 25 | `/llm` 设置页、服务端密钥存储与 `/api/llm/*` 路由 | `d5a88dd` |
| 26 | AI 使用已保存 LLM 配置与服务端自演 | `3ac85fc` |
| 27 | 棋盘界面内 AI 推演（单步/自动到终局） | `6eb55b4` |
| 28 | 官方 Hivestorm「The Great Gun Fires」规则数据 + 数据驱动 VP 结算 | `7526f88` |
| 29 | 任务每 TP Move 属性修正（TP1 +1″ / TP4 −2″） | `52e3f24` |
| 30 | TP4 Aftershock Dash 掷骰失误（1D6 出 1 最多走 1″） | `6b6479f` |
| 31a | Facing the Firing 随机 Massif Ballistus edge + TP3 地形几何工具 + Light 地形类型 | `fe5dc4f` |
| 31b | TP3 Devastating Report：Ready step D3+1 伤害与 Shockwave token | `67e4b49` |
| 32 | objective 控制（APL contesting）与 `INITIATE TRANSMISSION` 任务动作 | `327e031` |
| 33 | 任务规则/objective/VP/transmitting/Shockwave token/随机边的界面与战报展示 | `284f4f4` |
| 34 | 棋盘 AI 仅接管单一阵营（关闭 / Alpha / Beta）与 AI 面板接管控件 | `2f376ed` |
| 35 | 棋盘会话 LLM 战术意图接管（脱敏摘要、服务端校验/已保存配置、N1 回退与 `ReplayLog.llmWeights`） | `39ab7d1` |
| 36 | `.rosz`（ZIP）导出与读写往返（确定性输出、CRC32、无第三方依赖） | `a3a0b99` |
| 37 | LLM 意图请求取消接入 `AbortSignal`（关闭开关/重置/导入/新请求即中止底层 HTTP） | `df7b32f` |
| 38 | 服务端 LLM 意图调用接入 `AbortSignal`（路由 `request.signal` 端到端到提供商，取消返回 `cancelled`） | `1bd4fe0` |
| 39 | 从回放第 N 步分叉继续对局（截断回放前缀、重建 AI 历史/权重、复盘面板按钮） | `eb4315b` |
| 40 | 第二支官方队伍 Angels of Death（[AOD] p.1–14 数据卡/武器/编成 + 注册表 + 跨队开放对战回归） | `d0113bc` |
| 41 | 界面可选对阵队伍（Legionaries / Angels of Death；先选队伍 → 点新开一局生效） | `f63b40c` |
| 42 | Angels of Death 的 Astartes 规则（两次 Shoot/Fight、bolt 限制、两次同武器 +1AP、无视 order 反制） | `ffe76b0` |
| 43 | Angels of Death 的 Chapter Tactics 第一批（AGGRESSIVE / SHARPSHOOTER / SIEGE SPECIALIST 前半 / HARDY）+ 界面主/副选择 | `406ec20` |
| 44 | Angels of Death 的 Chapter Tactics 第二批（DUELLER / RESOLUTE / MOBILE） | `3eadf71` |
| 45 | Angels of Death 的 Chapter Tactics 收尾：STEALTHY（8 项全部接入） | `2587569` |
| 46 | AI 效用估值计入 Chapter Tactics（期望近似与引擎同口径） | `c3afdc7` |
| 47 | Seek Light 细分 + Light 地形掩体（coverProfile 区分 Light/Heavy 来源） | `a1a7536` |
| 48 | 官方基座 32/40mm 落地（数据卡 baseMm → baseRadius；冻结旧回放显式 1"） | `440789e` |
| 49 | Fight assist 内核（`[W-CR]` + SIEGE SPECIALIST 后半 / Butcher 第一条；AI 同口径） | `c82bbd9` |
| 50 | `.ros/.rosz` 军表界面导入导出（浏览器可用 ZIP、待用军表 → 新开一局生效、会话军表导出） | `022606d` |
| 51 | S2 Ploy 框架 + 首批效果（`firefight_ploy`、`firefightPloysUsed`、Legionaries 8 条 ploy 数据、Fickle Fates 第一段 / Blood for the Blood God 第二段） | `15af844` |
| 52 | Legionaries 其余 Strategy ploy 第一批（Implacable 两段：Piercing 1 → Piercing Crits 1 / LEGIONARY NURGLE 无视 Injured；Quicksilver Speed 两段：移动过后近战与 SLAANESH 远程 Hit 变差 1、不与 Injured 叠加；`movedThisTp`） | `edef731` |
| 53 | Legionaries Strategy ploy 剩余两段（Blood for the Blood God 第一段：非 KHORNE LEGIONARY 攻击方首次实际 strike +1 伤害、上限 7、Block 不消耗、不含 retaliating；Fickle Fates 第二段：ready LEGIONARY TZEENTCH 被射击时保有 critical 可将一枚 fail 保留为 normal success；修正 `fickle_fates.text` 误并入的 Quicksilver Speed 第三段） | `1432895` |
| 54 | Legionaries Firefight ploy 第一批（Mutability and Change：TZEENTCH 激活开始前使用，本激活 APL +1 且不能重复同一动作、优先于重复例外与 Astartes，WARRIOR Marks of Chaos 条款挂起待 S5；Sickening Captivation：SLAANESH 激活中动作前后使用，要求显式 `targetId` 且敌方/部署/存活/可见/4″ 内，目标下次激活结束前 APL −1；保持旧回放哈希） | `e013ec5` |
| 55 | Marks of Chaos 静态被动（KHORNE 近战 Severe / TZEENTCH 远程 Severe / SLAANESH Move +1″ 并入 `effectiveMoveIn` / UNDIVIDED 对 6″ 内敌方攻击 Ceaseless，纯读取不改状态；NURGLE 与 Infernal Pact 待后续；保持旧回放哈希） | `228f2d4` |
| 56 | NURGLE Disgusting Vigour（LEGIONARY NURGLE 受到 Normal Dmg ≥3 时逐枚 normal 命中 / 每次 normal strike 掷 1D6，5+ 该次 −1；critical / Devastating / Hot / Breach 不受影响；射击逐目标含 Blast/Torrent 次要目标、Fight 双方与固定策略同口径；不新增状态字段、保持旧回放哈希） | `0bc66c5` |
| 57 | Infernal Pact + Mutability WARRIOR 锁（每队每场一次，当前激活 LEGIONARY WARRIOR 在首个动作前可把 Marks of Chaos 关键词改为另一个 Mark，0AP/0CP 非干员动作；Mutability 用于 WARRIOR 时写本 TP 锁并拒绝 Infernal Pact，锁跨激活保留至 TP 清理；新可选字段 `infernalPactUsed` / `marksLockedThisTp` 仅按需写入） | `86eea0d` |
| 58 | Malignant Aura：LEGIONARY NURGLE 的 Shoot 可选变体额外 1CP，本动作逐目标 3″ 内远程武器 Piercing 1；主目标与 Blast/Torrent 次要目标独立判定，复用 Implacable 扫描；UI 普通/光环 Shoot 双选项，反制可用，AI 不生成 | `b6cc178` |
| 59 | Unending Bloodshed：Fight/Hatchway/on guard 中 LEGIONARY KHORNE 失能、移出战场前打开真实响应窗口（可选 normal/critical 未结算成功反击或放弃，1CP 仅使用时扣、每 TP 每方一次；双 KHORNE 依次响应；响应后才移除并接续原收尾；AI 只确定性放弃） | `27cc360` |
| 60 | Angels of Death ploys 数据 + Shock Assault：登记 8 条 [AOD] ploy（仅 Shock Assault 接入）；Charge 后的同激活 Fight 可选变体额外 1CP，近战武器获 Shock、首次实际 Strike +1 伤害上限 7、Block 不消耗；独立 ploy 拒绝、AI 不生成、UI 标 1AP + 1CP | `fd93bf2` |
| 61A/61B | Command Re-roll + 通用掷骰后响应窗口：可选 `pendingRollWindow`（Shoot 攻击/防御骰、Fight 双方攻击骰交替）、`command_re_roll` / `pass_command_reroll`（1CP/次、不写 firefightPloysUsed、每骰一次、可多次不同骰）、CP 用尽自动关闭、窗口关闭后继续原结算与收尾；UI 候选/阶段提示/成本、AI 只确定性 pass、单阵营接管 pendingTeam 修正；快照/回放/旧回放兼容 | `10af942` |
| 62 | Angels of Death `AND THEY SHALL KNOW NO FEAR`：Strategy 1CP，友方 ANGEL OF DEATH 无视 Injured 的 Move −2″/Hit +1（含武器）；`ignoresInjuredStats` 合并 IMPLACABLE 口径并接入 Move/Hit/QUICKSILVER 非叠加判定与 AI 观测/期望；未接入 ploy 不再出现在候选 | `59c3525` |
| 63 | Angels of Death `INDOMITUS`（Strategy，2+ fail 弃 1 留 1 normal；按 PDF 左栏更正为 Strategy 而非 Firefight）+ `TRANSHUMAN PHYSIOLOGY`（Firefight，防御骰窗口内 1 normal→critical，含 cover normal，`converted` 骰不可再 CR）；窗口开/留条件扩展、快照/UI/AI 同步 | `a7bacd5` |
| 66 | 装备系统地基 + AOD Faction Equipment：可选 `equipment`/`equipmentUsedThisTp` 与选择校验、快照；`PURITY SEALS`（攻击骰 2+ fail 弃 1 留 1 normal，每 TP 一次）与 `CHAPTER RELIQUARIES`（Engage 反制者 Wrath 0CP）已接入；`AUSPEX`/`TILTING SHIELDS` 登记数据并标注未接入原因 | `07c4d9c` |
| 66 补齐 | Obscured 基础规则 + AUSPEX（8″ 内不可遮蔽，持续到激活/反制结束）+ TILTING SHIELDS（对手掷初始攻击骰后、重掷前窗口，封锁 <6 转 critical）+ 装备选择表单 UI（AOD 4 项全部接入） | `f3acaf4` |
| 67 | Angels of Death 数据卡专属能力 7 项（GRENADIER 手雷 HIT+1 / CAMO CLOAK 忽略 Saturate + STEALTHY 双 cover save / OPTICS 1AP 不可遮蔽 / DOCTRINE WARFARE 0CP / HEROIC LEADER 三选一 + 激活时 Combat Doctrine / IRON HALO 每场一次无视 Normal Dmg / CHAPTER VETERAN 额外战规）+ 数据原文登记、快照与 UI | `bead49f` |
| 68 | Legionaries 数据卡专属能力：11 项登记 / 8 项接入（Eyes of the Gods +1 APL / Daemonic Aura 挡 Fall Back / Soul Gorge 回复 / Unleash Daemon / Siphon Life / Vicious Reflexes / Horrifying Dismemberment / Infernal Pact 状态补全），`legionaryAbilities` 门控，3+1 项显式未接入（marker 系统与新窗口） | 见 git log |
| 65 | Angels of Death `WRATH OF VENGEANCE`：反制首动作后响应窗口（可选 1CP 使用或放弃）；使用后授予一个额外免费 1AP 动作（须与首个动作 kind 不同），完成后结束反制；窗口/收尾/快照/UI/AI 全接入；AOD 8 条 ploy 全部接入 | `d020917` |
| 64 | Angels of Death `COMBAT DOCTRINE` / `ADJUST DOCTRINE` / `ADAPTIVE TACTICS`：三种 Doctrine 的条件 Balanced（Devastator >6″ / Tactical ≤6″ / Assault fight/retaliate）；新增可选 `combatDoctrine` / `adaptiveTactics` 状态与 TP 结束还原；Strategy/Firefight 候选与 ActionSpec、快照校验、UI 描述同步 | `1dad238` |

### Stage 28–61 关键约定

- Stage 68（§75）：LEGIONARIES 数据卡能力按关键词推导（`hasLegionaryAbility`，不新增 `Operative.abilities` 键）；可选门控键 `legionaryAbilities`（`OpenPlaySetup` 缺省启用，冻结回放显式 false）；新增可选状态 `eyesOfTheGodsUsed` / `siphonLifeUsedThisTp`（TP 级，TP/Ready step 清理）、`unleashDaemonUsed` / `unleashDaemonActive`（整场）、`Operative.aplBonusThisTp`；新增 ActionKind `unleash_daemon`（0AP）；击杀触发经 `recordDamage` 中央钩子 `handleKillTriggers`（Eyes 任何来源 / Dismemberment 仅 fight）；SIPHON LIFE 不写数据武器档案（关键词 + 固定武器 id 推导）；Daemonic Aura 的 Fall Back 取消以 `aborted` 回滚实现（同一局面重试同掷点）；SOUL GORGE 在两条 Fight 收尾路径结算；旧状态/旧快照/冻结 133 步回放哈希不变。
- Stage 67（§73）：AOD 7 项数据卡专属能力全部接入；能力归属按关键词推导（不新增 `Operative.abilities` 键）；新增可选状态 `opticsEffects`（跨 TP 持续到持有者下次 `setOrder` 激活开始，失能/终局清理）、`heroicLeaderUsedThisTp`（每 TP 一次，TP/Ready step 清理）、`doctrineWarfareUsed`（每项每场一次）、`ironHaloUsed`（每场一次）；新增 ActionKind `optics`（1AP，ELIMINATOR SNIPER 专属，不在敌方 control range、每次激活一次）与 `heroic_leader_combat_doctrine`（激活 AOD 干员首个动作前、正常 CP 的 Combat Doctrine）；`firefight_ploy` / `fight(shockAssault)` 增 `effectiveCost`，折扣优先级 CHAPTER RELIQUARIES > HEROIC LEADER、DOCTRINE WARFARE > HEROIC LEADER（0CP 不写 CP 台账）；GRENADIER 在军表转换时追加 HIT 3+ 的 frag/krak grenades（[UE] p.2 数值，通用装备整队次数台账未建模）；CAMO CLOAK/IRON HALO 固定策略口径见 §73.8；旧状态/旧快照/旧回放与冻结 133 步回放哈希不变。
- Stage 66 补齐（§72A）：新增 `RuleParams.obscuredExemptIn`、`GameState.auspexEffect` / `pendingTiltingShields`、动作 `use_tilting_shields` / `decline_tilting_shields`、`RollWindowAttackPool.noCritConversion` / `obscured`、Shoot `ActionSpec.auspex`；Obscured 以重地形轮廓 ≤0.5″ 短段近似 intervening 与 1″ 例外，同地形掩体/遮蔽冲突固定取掩护；AUSPEX 在 Shoot 选目标时使用（每 TP 一次、写使用记录，效果至激活/反制结束）；TILTING SHIELDS 在双方初始攻击骰掷出后、自动重掷/CR 前暂停，封锁对手 <6 转 critical（6 仍 critical、Punishing 照常、含 Chapter Tactic 转化）；窗口与 `pendingRollWindow`/`pendingUnendingBloodshed`/`pendingWrathOfVengeance` 等互斥；装备选择表单只改界面草稿、点「新开一局」由 `createUiGame` 写入；旧状态/旧快照/冻结 133 步回放哈希不变。
- Stage 66（§72）：`equipment` / `equipmentUsedThisTp` 可选状态、`OpenPlaySetup.equipment` / `createUiGame` 选项、快照校验；`PURITY SEALS` 在 Shoot（一次性、窗口关闭后）与 Fight（一次/窗口）攻击骰结算 2+ fail 弃 1 留 1 normal（每 TP 一次、写使用记录）；`CHAPTER RELIQUARIES` 让 Engage 的 AOD 反制者使用 Wrath 0CP；`AUSPEX`（缺 Obscured/临时效果）与 `TILTING SHIELDS`（缺重掷前窗口与禁用 Lethal/Rending/Severe）仅登记并标 `implemented: false`；装备选择表单 UI 未接；旧状态/快照/回放与冻结 133 步回放哈希不变。

- Stage 65（§71）：新增可选 `pendingWrathOfVengeance` / `wrathExtraAction` 与动作 `skip_wrath_of_vengeance`；AOD 干员反制首个 1AP 动作后（AOD、未用过、CP 足够）打开窗口，`firefight_ploy("wrath_of_vengeance")`（1CP、写 `firefightPloysUsed`）授予一个额外免费 1AP 动作（kind 须不同于首个动作），完成后结束反制；放弃免费结束反制；`finishCounteractionAction` 统一普通/掷骰窗口/Unending 后收尾；`advanceTurn`/`enterTurningPoint` 清理；快照校验；旧状态/快照/回放与冻结 133 步回放哈希不变。

- Stage 64（§70）：新增可选 `GameState.combatDoctrine` 与 `adaptiveTactics`；`ActionSpec` 的 `strategic_gambit` 增加可选 `doctrine`/`tacticFrom`/`tacticTo`，`firefight_ploy` 增加可选 `doctrine`；`combat_doctrine` / `adaptive_tactics` 走 `strategic_gambit`（1CP、`gambitsUsed` 每 TP 一次），`adjust_doctrine` 走 `firefight_ploy`（1CP、`firefightPloysUsed`，要求本 TP 已用 Combat Doctrine 且当前激活者为 AOD）；Balanced 作为临时武器副本作用于射击（Devastator >6″ / Tactical ≤6″）与近战（Assault fighting/retaliating）；Adaptive 改写干员 `chapterTactics` 并在 `enterTurningPoint` 还原；`combatDoctrine` 在 TP 结束清除；快照校验两键；旧状态/快照/回放与冻结 133 步回放哈希不变。

- Stage 63（§69）：`indomitus` 按官方 PDF 属 **Strategy ploy**（在 gambit 轮次使用，本 TP 自动生效于防御结算）；`aodIndomitusRetain` 在 `defenceResultFromPool` 保留阶段对 `fails ≥ 2` 自动转换；`transhuman_physiology` 为 Firefight、走 `shoot_defence` 窗口的 `firefight_ploy`，转换优先 cover normal 否则骰子标 `converted`；`shootDefenceWindowCanOpen` / `eligibleRollWindowTeams` 对 `shoot_defence` 同时考虑 CR 与 transhuman；`RollWindowDie.converted` 可选并排除于 CR 候选/校验/重掷；旧状态/快照/回放与冻结 133 步回放哈希不变。

- Stage 62（§68）：`and_they_shall_know_no_fear` 已接入。Strategy ploy 生命周期沿用 `gambitsUsed`（不新增状态字段）；`ploys.ts` 新增 `aodIgnoresInjured` / `ignoresInjuredStats`（合并 IMPLACABLE）；`effectiveMoveIn`、`effectiveHitStat` 与 QUICKSILVER 非叠加判定改用合并判定；`ployCandidates` 跳过 `implemented: false` 的 ploy；AI `observe` 仅在生效时写入可选 `ignoresInjured`，`utility.isInjuredView` 同口径；旧状态/快照/回放与冻结 133 步回放哈希不变。

- Stage 61（§66 Stage 61A / §67 Stage 61B）：新增可选 `GameState.pendingRollWindow`（`shoot_attack` / `shoot_defence` / `fight_attack`）与 `command_re_roll` / `pass_command_reroll` 动作；Command Re-roll 不写 `firefightPloysUsed`，只按次扣 `params.ployCostCp`（`cpReason: "command_re_roll"`），每枚骰只能重掷一次（含规则自动重掷过的骰子），Accurate/cover 等自动保留骰不进骰池；同一窗口可对不同骰多次使用，CP 用尽或无未重掷骰时自动关闭。Shoot 拆为攻击骰/防御骰两段窗口，Devastating/Stun 延后到攻击窗口关闭后、分配/伤害/Fickle Fates 保留转换延后到防御窗口关闭后；Fight 双方攻击骰掷完后开窗，从 initiative 方起手交替，重掷后优先另一方，所有有资格阵营连续 pass 关闭，再继续 Strike/Block 与 Unending Bloodshed。关闭最后窗口由 `finishRollWindowAction` 补做原动作收尾；`pendingRollWindow` 与 `pendingUnendingBloodshed` 互斥。`command_re_roll.apply` 先扣 CP 再继续结算以免旧 CP 误开下一窗口（`payCost` 同值覆盖并写台账）。窗口期 `activationGate` 仅放行窗口 `turn` 的 CR/pass；`pendingTeam` 优先返回窗口 `turn`（含 Unending 阵营）；AI 只确定性 pass；旧状态与冻结回放哈希不变。

- Stage 60（§65）：`ANGEL_OF_DEATH_PLOYS` 登记 [AOD] p.6–7 共 8 条（仅 `shock_assault` `implemented: true`），挂到 `ANGELS_OF_DEATH_TEAM.ploys`。Shock Assault 不生成独立 `firefight_ploy`，入口为 `fight(..., { shockAssault: true })`，`ActionSpec` 条件可选 `shockAssault?: true`；`shockAssaultTriggerError` 要求 Firefight、非反制、当前激活者含 ANGEL OF DEATH、`actionsUsed` 含 charge、本 TP 未用、无 guardWindow/pendingMove、CP 足够；成本为 Fight AP + `params.ployCostCp`（`cpReason: "firefight_ploy"`），成功时写 `firefightPloysUsed`；`resolveFight` 为攻击方构造临时带 Shock 的近战武器副本，首次实际 Strike +1 伤害封顶 7，Block 不消耗，RESOLUTE 免疫 Shock，后续 Disgusting Vigour/观察者/日志同口径；UI 为已 Charge 的当前激活 AOD 干员生成变体候选，AI 不生成；旧状态/旧回放哈希不变。另：Approved Ops 2026 六张图均为 Hivesprawl 图片地图、无文本坐标且特殊地形未建模，S3 生产任务注册暂缓。

- Stage 59（§64）：新增可选状态 `GameState.pendingUnendingBloodshed`（仅满足条件打开；含公开攻防骰、未结算成功数、Shock 标记、日志与原动作收尾元数据），`skip_unending_bloodshed` 动作与 `firefight_ploy.success?: "normal" | "critical"`（仅 `unending_bloodshed` 允许）。暂停只发生在真实 Fight 动作（`pauseForUnendingBloodshed: true`）；打开条件为失能者含 LEGIONARY+KHORNE、本 TP 未用、CP ≥ 1、尚有未结算成功；双 KHORNE 按 attacker → defender 依次响应，排除刚响应者，全部关闭后才移除失能者；窗口期间 `activationGate` 仅放行本阵营 ploy 响应或放弃。`firefight_ploy` 仅 apply 成功后扣 `params.ployCostCp` 并写 `firefightPloysUsed`/台账，放弃 0CP；反击复用既有伤害/Shock/Disgusting Vigour/观察者口径，不额外掷骰；`commit` 在窗口存在或刚关闭时延后目标控制/激活结束/on guard 收尾，关闭后由 `finishUnendingBloodshedResponse` 接续；进入新 TP、`advanceTurn` 与 `game_end` 仅按键存在时清理；快照校验完整形状。UI 按可用成功数生成 normal/critical 候选与放弃按钮；AI 窗口内只生成确定性放弃。旧状态与冻结回放哈希不变。

- Stage 58（§63）：Shoot `ActionSpec` 新增条件可选键 `malignantAura?: true`，独立 `firefight_ploy("malignant_aura")` 明确拒绝；变体正常付 Shoot AP、额外付 `params.ployCostCp`、`cpReason: "firefight_ploy"`，仅 `apply` 成功后扣费并写既有 `firefightPloysUsed`，每 TP 每方一次。触发要求 Firefight、当前激活干员含 LEGIONARY/NURGLE、无 guardWindow/pendingMove、未用且 CP 足够，正常激活与 counteracting 均允许。`resolveShootSequence` 对每个目标按 `baseGap <= 3″` 在临时远程武器副本追加 Piercing 1，主目标与 Blast/Torrent 次要目标分别结算，Implacable 继续把 Piercing 1 转 Piercing Crits 1；`ShootSequenceResult.malignantAura?: true` 仅实际施加时写入。UI 为当前干员按目标 × 远程武器生成与普通 Shoot 并存的光环候选，名称经数据层派生、成本显示 AP + CP；AI 不生成变体。旧 Shoot spec/状态不写新键，旧状态与冻结回放哈希不变。
- Stage 57（§62）：`src/engine/types.ts` 新增 `infernal_pact` ActionKind/ActionSpec（`actorId` 为激活中干员、`mark` 为新 Mark）与条件可选状态键 `GameState.infernalPactUsed?: Record<TeamId, boolean>`、`Operative.marksLockedThisTp?: boolean`；Infernal Pact 是独立 `infernalPact` 动作（0AP/0CP、非 operative action 不记 AP/动作台账），窗口为 Firefight 激活选定 order 后首个动作前，要求当前激活且同时含 LEGIONARY/WARRIOR、目标 Mark 为 `MARK_OF_CHAOS_KEYWORDS` 之一且不同于当前 Mark，替换全部旧 Mark 并保留其余关键词顺序，每队每场一次，`infernalPactUsed` 首次使用时写全队键；`firefight_ploy("mutability_and_change")` 对关键词含 WARRIOR 的当前激活干员写 `marksLockedThisTp = true`，Infernal Pact 闸门据此拒绝；该锁在新 TP（`enterTurningPoint`）、Ready step（`chooseInitiative`）与 `game_end`（`endTurningPoint`）仅按键存在时清除，**不在** `setOrder`/`endActivation`/`counteract` 清除（规则持续本 TP）；`src/data/ploys.ts` Mutability effects 标签改为 `warrior_marks_of_chaos_lock_this_tp`；UI `ployCandidates` 为当前激活的 LEGIONARY WARRIOR 生成其余 Mark 的 Infernal Pact 候选，`describeAction` 输出 Mark 变更文案；AI 候选枚举器保持不生成新动作（旧 AI 对局与冻结回放不变），`OperativeView` 己方条件带锁、敌方禁止键防泄漏，`scoreAction`/`KIND_PRIORITY` 补 `infernal_pact`；快照校验新可选字段（`infernalPactUsed` 覆盖全队且值为 boolean）；旧状态/开放对战哈希不变。
- Stage 56（§61）：`src/engine/combat.ts` 导出 `DisgustingVigourRoll` / `DisgustingVigourRecord` / `disgustingVigourApplies`；`resolveShootSequence` 在防御分配后对全部未挡住且 Normal Dmg ≥3 的 normal 命中逐枚经 `stateDiceRoller` 掷 1D6（5+ 该枚 −1），逐目标（含 Blast/Torrent 次要目标）按各自 `markOfChaos` 判定；`resolveFight` 每次 normal strike 对目标判定并掷骰（攻防双方）；减伤在写入 `damageFromAttackDice` / `totalDamageToTarget` / `damageToAttacker/Defender` / `DamageObserver` / `FightStepLog` 之前完成；新可选结果字段 `ShootSequenceResult.disgustingVigour?` 与 `FightStepLog` strike 的 `disgustingVigour?` 仅在触发时写入；Fight 固定策略对 NURGLE 目标的 Normal Dmg ≥3 按 Dmg−1 下限判断「直接击倒 / 必须格挡」；critical / Devastating / Hot / Breach 不触发；不新增 `GameState`/`Operative` 字段、不改 `ActionSpec`/快照/AI/UI 协议；旧状态与冻结旧回放哈希不变。
- Stage 55（§60）：新增纯函数模块 `src/engine/marks.ts`（`markOfChaos` / `markAttackWeapon` / `markMoveBonusIn`）；KHORNE 近战 Severe 与 TZEENTCH 远程 Severe 通过攻击骰武器临时副本追加且不重复；UNDIVIDED 在每次射击序列（主目标与 Blast/Torrent 次要目标逐个）及 Fight/Retaliate 双方按 `baseGap <= 6"` 判断 Ceaseless；SLAANESH Move +1" 并入 `effectiveMoveIn`（与任务 Move 修正、Injured 叠加，自动影响引擎合法性、AI 候选与 UI `effectiveMoveFor`）；全部纯读取，不新增 `GameState`/`Operative` 字段、不改 `ActionSpec`/快照/UI 协议；既有 KHORNE ploy 测试与 M6 整局移动距离断言按新被动调整；旧状态与冻结旧回放哈希不变。
- Stage 54（§59）：新增条件写入的可选状态字段 `Operative.aplBonusThisActivation?: number` 与 `Operative.repeatLockedThisActivation?: boolean`，仅在 Mutability and Change 使用时写入，并在 `setOrder` / `endActivation` / `counteract` / `chooseInitiative` Ready step / `enterTurningPoint` / `endTurningPoint`（`game_end`）仅按键存在时清除；旧状态/旧快照/开放对战哈希不变。`effectiveApl` 计入 `aplBonusThisActivation`（RESOLUTE 仍忽略 APL 改动），`canRepeat` 在已做动作后优先拦截重复动作（优先于 `repeatExceptions` 与 Astartes 限次）；`firefight_ploy` 的 `ActionSpec` 与 `firefightPloy` 工厂新增可选 `targetId`（兼容旧调用，带目标时默认动作 id 含 `targetId`），并加入 `OBJECTIVE_CONTROL_ACTIONS` 以在任务模式下触发 controller 刷新；`firefightPloyTriggerError` 统一校验 Mutability / Sickening 的触发窗口（Firefight、无 guardWindow / pendingMove / counteracting、当前激活友方干员、关键词、Mutability 动作前限制）与 Sickening 目标（敌方/部署/存活/可见/`baseGap <= 4"`）；`ployCandidates` 为 Sickening 枚举敌方目标生成带 `targetId` 候选，`describeAction` 追加「（目标：<干员名>）」；快照校验新字段，AI 观测己方视图带新字段、敌方视图禁止键防泄漏、效用 `effectiveAplOf` 同口径计入加成；两条 ploy 数据标 `implemented: true` 并登记 `effects`（含挂起 S5 的 `warrior_marks_of_chaos_lock_pending_s5` 标签），`unending_bloodshed` / `malignant_aura` 仍 `implemented: false`、`effects: []` 维持框架占位；旧状态与冻结旧回放哈希不变。

- 新增官方任务规则数据 `src/data/missions/hivestorm.ts`，逐条标注 `[HG] p.2`。
- Stage 53（§58）：不新增 `GameState` 字段，不改 `ActionSpec` / 快照 / UI / AI；`DefenceDiceResult` 新增 `fails`，`rollDefenceDice` 新增可选 `state` 参数（不传时既有结果数值不变）并接入 Fickle Fates 第二段（满足条件将一枚 fail 转为 normal success）；`resolveShootSequence` 向 `rollDefenceDice` 传入 `state`；`resolveFight` 以一次性 `firstStrikePending` 接入 Blood for the Blood God 第一段（仅攻击方 fighting、首次实际 strike 伤害 `min(7, 基础+1)`、Block 不消耗、retaliating 不触发），固定策略/日志/伤害观察者同口径；`src/data/ploys.ts` 更新两条 `effects` 并修正 `fickle_fates.text` 误含的 Quicksilver Speed 第三段（旧 §56.3 说明同步更正）；旧状态与冻结旧回放哈希不变。
- Stage 52（§57）：`GameState.movedThisTp` 为条件写入的可选键（仅用于 Quicksilver Speed 的阵营发生 Reposition/Dash/Fall Back/Charge 后写入全队键，同干员去重），`enterTurningPoint` / `chooseInitiative` 仅在键存在时清除；旧状态与冻结旧回放哈希不变。`effectiveHitStat` 新增可选 `state` 参数供 Implacable 忽略 Injured（不改无 state 的旧调用）；所有战斗路径显式传入 `state`。
- Ploy 框架（Stage 51 §56）：`firefight_ploy` 新增动作种类（`actorId` 为阵营 id，独立 `ployId`，成本走 `params.ployCostCp`、`cpReason: "firefight_ploy"`）；`GameState.firefightPloysUsed` 为条件写入的可选键（首次使用才写全队键，`enterTurningPoint` / `chooseInitiative` 仅在键存在时清除），旧状态与冻结旧回放哈希不变；Strategy ploy 继续复用 `gambitsUsed`；AI 候选不生成 `firefight_ploy`（界面在既有候选后追加 ploy 候选，AI 顺序与旧回放不变）。
- 运行时任务规则 `GameState.missionRules` 只在 `mode === "mission"` 且任务定义带 `rules` 时写入；开放对战与旧任务包不写该键 ⇒ 旧状态哈希不变。
- 任务可选字段（`missionRules`、`massifBallistusEdge`、`ObjectiveState.transmitting`）均纳入快照校验与往返。
- 任务规则数据只登记官方文本可核对部分；任何几何近似（TP3 intervening terrain 判定）在 `rules-notes.md` 显式标注为工程近似，不冒充官方三维 targeting lines。
- D3 口径：掷 1D6 后除以 2 向上取整（`ceil(D6/2)`）；D6/D3 掷骰统一走 `rng.ts` 的 `preRoll/resolve` 并记入 `ReplayStep.rngDraws`。
- objective 控制口径来自 Wahapedia 二手转录（`[W-CR]`，待官方核心书 PDF 页码核对）：marker 40mm、control range 内 contest、总 APL 严格多数者控制、平手无人控制、动作进行期间控制不变；contest 几何用 `objective.zone` + marker 中心可见作工程近似（见 `rules-notes.md` §37）。
- 运行时 `MissionActionRuntime` 不含 `name`/`source`，`missionRulesToRuntime` 仅在 `missionActions` 非空时写该可选键；`initiate_transmission` 已纳入 `ActionSpec` 可重建动作与快照校验。
- controller 刷新限定在 `mode === "mission"` 且带 `missionRules` 的对局，只在可能改变争夺的动作 commit 完成后与 TP 结束时执行；`endTurningPoint` 先刷新并累计 `controlledTps` 再结算 transmitting VP；开放对战/旧任务状态哈希不变。
- Stage 33 展示层全部由 `GameState` / `missionRules` 经 `viewModel.buildMissionView` 派生，`MissionPanel` 仅在该 VM 非空时渲染；`BattleReport.mission` 与 `ObjectiveControlRow.transmitting` 也仅在 `mode === "mission"` 且带 `missionRules` 时写入，开放对战、旧任务与冻结旧回放输出/哈希不变。
- Stage 34 接管归属由 `engineBridge.pendingTeam(state)` 只读派生（与引擎闸门同口径）：setup/Strategy roll 系统流程为 `null`，deploy 未选边归 initiative、否则归 activeTeam，guardWindow 优先，pendingMove/activeOperativeId 取干员阵营，Strategy decide 归 initiativeDecider、gambits/Firefight 归 activeTeam；接管只约束 AI 推演，不放宽动作合法性，不改 `dispatchAction` 人类操作拦截与 Action 单入口。
- Stage 34 `UiState.aiControl`（`"off" | TeamId`，初始与重置为 `"off"`，导入快照保留合法阵营否则回退 `"off"`）不写入 `GameState`/快照/回放，不影响状态哈希；`aiStep` 在非受控阵营回合 `rejectWithLog` 中文拒绝；`aiAutoPlay` 接管模式只推进系统流程与受控阵营，停在人类回合（`error: null` +「AI 自动推演暂停」info 日志与中文 notice）或终局，超步数仍明确报错；`AiPanel` 经 `viewModel.buildAiTakeoverVM` 派生接管下拉与状态提示（关闭模式旧文案与既有测试不变）。
- Stage 35 规则口径不变（不新增官方规则取值、不改 Action 合法性与 `GameState` 字段）：LLM 只调整效用权重（0..5，沿用 `DEFAULT_WEIGHTS`），仅在每个 TP 开场 `turning_point/strategy/roll` 生效；`parseTacticalSummary` 严格重建脱敏摘要（任意层级禁 seed/order/骰点等隐藏键、未知字段、越界值，≤20000 字符），`parseBoardIntentResult` 校验 14 键响应（ok/fallback/weights 一致、权重 0..5、意图 ≤500 字符）；服务端 `requestBoardIntent` 用已保存 `llm_assignment`（缺省 `firefight`），无可用提供商不联网直接 `llmUsed:false/fallback:true/unavailable`；`POST /api/llm/board-intent` 参数非法/隐藏字段 400，无配置仍 200 回退。
- Stage 35 客户端只 POST `{ summary }`（`engineBridge.boardTacticalSummary` 经 `observe → buildTacticalSummary → assertTacticalSummarySafe`，视角随接管阵营）；成功/回退两种结果都把合并默认值后的生效权重不可变写入 `ReplayLog.llmWeights[tp]` 与 `ai.tpWeights[tp]`（不改状态/步骤，导出导入快照保留权重并可 N2 重放），并记中文 info 日志（「LLM 战术意图生效」/「LLM 战术意图回退默认权重」）与 notice；等待期间过期结果丢弃（「LLM 意图结果已过期」），`aiLlmEnabled/aiLlmPendingTp/aiLlmLast` 仅存 `UiState`（重置归零、导入保留开关清 pending/last、不写回放/快照）；store 以 `llmRunEpoch` 与 `runWithLlmPending` 防止迟到响应/取消后的旧推演覆盖或继续请求，保留等待期间用户改的接管设置；关闭 LLM 时同步走 Stage 34 原路径不发网络；M8 API 路由数为 12。

- Stage 36 `.rosz` 导出（`src/data/rosz.ts`，§41）：`exportRosz(roster, { name?, deflate? })` 先 `exportRos`（含 `assertValidRoster`），再 `writeZipEntries` 自行写 ZIP（local header + central directory + EOCD，STORED/DEFLATE + CRC32，固定 1980-01-01 DOS 时间戳 ⇒ 同军表导出逐字节一致）；拒绝空归档、重复条目名、目录条目、`..`/绝对路径、单条目 > 16 MiB、条目数 > 4096、> 4 GiB（ZIP64）；导入口径不变（唯一 `.ros`、Legionaries 单 force）；不新增规则取值、无引擎/UI 改动。

- Stage 37 LLM 请求取消（`gameController.ts` / `gameStore.ts`，§42）：`BoardIntentFetch` 的 `init.signal?` 透传 `AbortSignal`；`sendLlmIntentRequest` 预先中止不发请求、进行中被中止（`AbortError`）与返回后已中止都归为 `aborted:true`（`reason` 仍记 `provider_error` 以兼容形状）；`finishLlmIntent` 收到 `aborted` 只记 info「LLM 意图请求已取消」并清 pending，不写 `ReplayLog.llmWeights`/`ai.tpWeights`、不动 `aiLlmLast`、不记回退/过期；`aiLlmStep`/`aiLlmAutoPlay` 新增可选 `signal`，取消后立即返回（不推演、不再请求后续 TP）；store 在 `setAiLlmEnabled` 变更、`reset`、`importSnapshotText`、新 `requestLlmIntent`、`runWithLlmPending` 开始时 `abort()` 并递增 `llmRunEpoch`。

- Stage 38 服务端取消（§43）：`IntentCallFailureReason` 新增 `"cancelled"`（`BOARD_INTENT_REASONS` 同步）；`IntentRequestOptions.signal?` 传入 `requestTacticalIntentFromSummary`（预先已取消不发提供商调用；进行中取消 `abort()` 本地控制器立即返回，不重试、不归为 timeout/provider_error；每次尝试 `cleanup` 定时器与监听）；`requestBoardIntent` 透传 `signal` 并返回 `llmUsed:true/fallback:true/reason:"cancelled"`；`POST /api/llm/board-intent` 传 `signal: request.signal`；客户端 `llmReasonLabel`/`llmFallbackReasonLabel` 补「请求已被调用方取消」文案。

- Stage 39 从回放继续对局（`engineBridge.ts` / `gameController.ts` / `gameStore.ts` / `ReportPanel.tsx`，§44）：`forkSessionAt(session, index)` 用 `createReplaySession(...).runTo(index)` 重放前缀得到与该步后完全一致的 `state`（引擎纯函数 ⇒ N2），`steps` 截断并重编 `seq`，`llmWeights` 只保留 `tp <= state.tp`（index 0 清空），`initial/params/seed` 不变（可重放、可导出快照）；`aiHistoryFromReplay` 按每步提交前的 `state.tp` 重建公开历史（与 `extendAiTurn(..., prev.tp)` 同口径）；`resumeFromReplay(state, index)` 纯函数（越界/缺 initial/重放失败只记「从回放继续对局被拒绝」且保留原会话；成功清空选择/预览/LLM pending/last、保留开关与接管设置、写「从回放继续对局」info 日志与 notice）；store `resumeFromReplay` 先 `cancelLlmRequest()` 并递增 `llmRunEpoch`；`ReportPanel` 新增 `replay-resume` 按钮（`disabled={frame === null}`，文案含「丢弃后续 N 步」）；`seekReplay`/`replayStepBy` 仍只读。

- Stage 40 第二支官方队伍（`src/data/angelsOfDeath.ts` / `teams.ts`，§45）：官方下载渠道取得 Angels of Death 在线规则 PDF（gitignored `data/sources/official/teams/`）；自定义字形编码的官方 PDF 改用 pdfjs-dist（临时目录，不入项目依赖）抽取；`AOD_DATASHEETS` 9 张（含 p.10 勘误 Move 5"、Wounds 18 / Move 7" / Wounds 12 等）、`AOD_WEAPONS` 22 条（多档案武器拆单档案，`Heavy (Dash only)` → `{type:"heavy",only:["dash"]}`、`Seek Light` → `{type:"seek"}`）、`AOD_WEAPON_OPTIONS` 15 项、`AOD_DATASHEETS[].allowedLoadouts` 逐条按 [AOD] p.12；`operativeChoice = null`（填 mark 被拒）；注册为 `angels_of_death`；引擎零改动；`TEAM_REGISTRY` 键更新为 `["legionaries","angels_of_death"]`；不实现 Astartes/Chapter Tactics/ploys/专属能力。

- Stage 41 界面队伍选择（`defaultRosters.ts` / `engineBridge.ts` / `gameController.ts` / `gameStore.ts` / `viewModel.ts` / `GameShell.tsx`，§46）：`defaultAodAlphaRoster()`（Captain / Grenadier / Sniper / Heavy Gunner / Intercessor Gunner / Assault Warrior）与 `defaultAodBetaRoster()`（Assault Sergeant / Assault Warrior ×2 / Intercessor Warrior ×2 / Intercessor Gunner）；`defaultRosterForTeam(teamId, side)`；`DEFAULT_OPERATIVE_LABELS` 合并 AOD 标签；`engineBridge` 增 `DEFAULT_TEAM_ID` / `availableTeamIds()` / `teamDisplayName` / `matchTeamsLabel` / `inferTeamsFromState`，`createUiGame` 增 `alphaTeam?/betaTeam?`（未知队伍抛错），`restoreSessionSnapshot` 按快照干员关键词推断队伍重建 `initial`；`UiState` 增 `alphaTeam/betaTeam`（只存界面状态，不入 GameState/快照/回放）；`createInitialUiState(seed?, teams?)`、`resetGame` 保留队伍、`setGameTeams` 白名单校验 + 只改选择不重开（写「切换对阵队伍」日志/notice，拒绝写「切换对阵队伍被拒绝」）、`importSnapshotText` 回填队伍；`viewModel.buildTeamPickerVM`；`GameShell` 加 `alpha-team-select` / `beta-team-select` / `team-picker-status`；新局日志 `新局开始：种子 X · 无任务开放对战（A vs B）`（保留 `新局开始：种子 X` 前缀）。用 ktdash.app/IMP-AOD 复核 Stage 40 数据全部一致；发现官方基座 32/40mm 未落地（未改数据）。

- Stage 42 Angels of Death 的 Astartes（`types.ts` / `engine.ts` / `actions.ts` / `snapshot.ts` / `observation.ts` / `roster.ts`，§47）：`Operative.astartes?`（`repeat:"shoot_fight_max2"`、`shootBoltRequired`、`bothShootExtraApWeapons`）与 `astartesRepeatUsed?`（`{shoot,fight,firstShootWeaponId?}`）只写 AOD 干员（缺省不写 ⇒ 旧状态哈希不变）；`canRepeat` 允许 shoot/fight 各至多 2 次（不能 2+2）；`astartesSecondShootRule` 强制两次 Shoot 至少一次 bolt；`astartesExtraShootAp` 在两次都同用 bolt sniper rifle / heavy bolter 时让 `shoot.effectiveCost` 第二次变 2AP；`payCost` 递增计数，`setOrder`/`counteract`/Ready step 清零；`counteractAnyOrder=true` 让 AOD 无视 order 反制；快照校验新可选字段、Observation 的 OperativeView 带 `astartesRepeatUsed` 且敌方禁止键含它。

- Stage 43 Chapter Tactics 第一批（`chapterTactics.ts` / `combat.ts` / `types.ts` / `snapshot.ts` / `observation.ts` / `angelsOfDeath.ts` / `teams.ts` / `roster.ts` / `defaultRosters.ts` / `engineBridge.ts` / `gameController.ts` / `gameStore.ts` / `viewModel.ts` / `GameShell.tsx`，§48）：`AOD_CHAPTER_TACTICS` 登记 8 项（`{id,name,text,source,implemented}`；已接入 `aggressive` / `hardy` / `sharpshooter` / `siege_specialist`）与 `TEAM_CHAPTER_TACTICS`；`Operative.chapterTactics?` 只写 AOD 干员且非空才写（规范化去重+排序；未选战规与 Stage 42 逐位一致）；`src/engine/chapterTactics.ts` 提供 `CHAPTER_TACTIC_IDS` / `isChapterTacticId` / `hasChapterTactic` / `tacticGrantsRending` / `tacticGrantsSharpshooter` / `effectiveAccurateRetain` / `tacticGrantsSaturate` / `tacticHardyCritOnFive`；`rollAttackDice` 按 `op` 叠加 AGGRESSIVE（近战 Rending）与 SHARPSHOOTER（未做 Charge/Fall Back/Reposition 时的 bolt 远程 Accurate 1 + Severe，Accurate 合并 1+1→2）；`resolveShootSequence` 的 `saturate` 含 SIEGE SPECIALIST 远程武器；`rollDefenceDice` 对 HARDY 目标 5+ 即 critical；快照校验 `chapterTactics` 白名单/去重；Observation 双方视图都带公开 `chapterTactics`；`Roster.chapterTactics?` + `normalizeChapterTactics` + `validateRoster`（仅 AOD、白名单、不重复、至多 2 项）；`defaultRosterForTeam(teamId, side, chapterTactics?)`；`engineBridge` 增 `chapterTacticsForTeam` / `implementedChapterTacticIds` / `chapterTacticName` / `inferChapterTacticsFromState` / `createUiGame` 的 `alphaChapterTactics? / betaChapterTactics?`，`restoreSessionSnapshot` 带回战规重建 `initial`；`UiState` 增 `alphaChapterTactics / betaChapterTactics`（`{primary,secondary}`，只存界面状态）、`setGameChapterTactics`（主副不能相同、未知/未接入被拒、只改选择不重开）、store `setChapterTactic`、`viewModel.buildTeamPickerVM` 增 `chapterTactics`（只列已接入项）、`GameShell` 四个 `<select>` + `chapter-tactics-status`；导入快照回填战规槽位。

- Stage 44 Chapter Tactics 第二批（`chapterTactics.ts` / `actions.ts` / `combat.ts` / `engine.ts` / `utility.ts`，§49）：`AOD_CHAPTER_TACTICS` 的 `dueller` / `resolute` / `mobile` 标 `implemented: true`（已接入 7/8，界面选项自动扩展）；`effectiveAccurateRetain` 移到 `combat.ts` 避免循环依赖；MOBILE——`fallBack` 的 `effectiveCost` 对有 MOBILE 者少 1AP（2→1）、`charge.canExecute` 跳过「起始在敌方 control range 内」检查（落点仍须停在敌方 control range 内）；DUELLER——`resolveFight` 固定策略里 `canBlockTarget("critical")` 允许 DUELLER 方 `selfN>0 && !oppBrutal` 挡 critical 并优先用 normal，攻击方与反击方对称；RESOLUTE——`effectiveApl` 直接返回 `aplBase`（忽略 Stun 与 aplPenalties）、`resolveFight` 的 Shock 对 RESOLUTE 对手不弃骰、AI `effectiveAplOf` 同步。

- Stage 45 Chapter Tactics 收尾 STEALTHY（`chapterTactics.ts` / `combat.ts` / `angelsOfDeath.ts`，§50）：`tacticStealthyCoverSave`；`rollDefenceDice` 对带 STEALTHY 且有掩体（非 Saturate、`pool > 0`）的目标把 1 枚 cover save 保留为 critical success（`criticals +1`、`coverNormals = 0`、`toRoll = pool - 1`），Brutal 下 critical 仍有效、Saturate 时不保留、Piercing 先减池；数据表 8 项全部 `implemented: true`（界面选项自动扩为 8 项）；新增 `tests/m9ChapterTacticsStealthy.test.ts`（6 项）。

- Stage 46 AI 效用估值计入 Chapter Tactics（`src/engine/chapterTactics.ts` / `src/ai/utility.ts`，§51）：`ChapterTacticSubject` 结构参数（Set/数组/缺省 actionsUsed 兼容，引擎与 AI 共用判定）；`CombatantView` 增 `chapterTactics?`/`actionsUsed?`；`attackExpectation` 计入 AGGRESSIVE（近战 Rending）、SHARPSHOOTER（bolt 远程未移动 Accurate 1 + Severe）并修正 Severe 期望分支（按 `pNoCrit` 加权）；`defenceExpectation` 增可选 attacker（SIEGE SPECIALIST Saturate）并计入 HARDY（5+ crit）、STEALTHY（保留 critical、少掷 1 颗、Brutal 仍有效）；`simulateExpectedFight` 计入 DUELLER（normal 挡 crit）与 RESOLUTE（免疫 Shock）；`apCostOf` 对 MOBILE 的 Fall Back 按 1AP 计；新增 `tests/m9AiChapterTactics.test.ts`（8 项）；引擎/状态/回放零改动。

- Stage 47 Seek Light 细分 + Light 地形掩体（`types.ts` / `snapshot.ts` / `engine.ts` / `combat.ts` / `angelsOfDeath.ts` / `ai/utility.ts`，§52）：`WeaponRule` 新增 `seek_light`（快照白名单并存旧 `seek`）；`coverProfile(state, from, target, params)` 区分 Heavy（blocking/heavy 地形 + access point 墙）与 Light（light 地形）来源，`inCover = heavy || light`（补齐 light 地形掩体）；`isValidShootTarget` 对 Conceal 目标：`seek` 忽略全部、`seek_light` 仅在无 Heavy 来源时放行，cover save 不取消；AOD `bolt_sniper_rifle_executioner` 改用 `seek_light`；AI `inCoverAt` 计入 light 墙；新增 `tests/m9SeekLight.test.ts`（6 项）。

- Stage 48 官方基座 32/40mm（`team.ts` / `legionaries.ts` / `angelsOfDeath.ts` / `teams.ts` / `roster.ts`，§53）：数据卡右下角印刷值 `baseMm`（[AOD] 40mm = Captain / Heavy Intercessor Gunner / Eliminator Sniper，其余 32mm；[LG] 全员 32mm）；`TeamDatasheet.baseMm?` 校验正数；`rosterToOperatives`/`teamOperativeToEngine` 默认 `baseRadius = baseMm / 25.4 / 2`（`baseRadiusIn` 覆盖仍生效，无 `baseMm` 回落 1"）；冻结旧回放测试显式 `baseRadiusIn: 1` 保持历史几何与终局哈希；旧 1" 快照仍可导入；新增 `tests/m9BaseSizes.test.ts`（5 项）；`tests/legionaries.test.ts` baseRadius 断言同步。

- Stage 49 Fight assist 内核（`src/engine/assist.ts` 新 / `chapterTactics.ts` / `weapons.ts` / `combat.ts` / `ai/observation.ts` / `ai/utility.ts` / `data/angelsOfDeath.ts`，§54）：规则来自 Wahapedia `[W-CR]` 二手转录（待官方核心书 PDF 页码核对）；`assist.ts` 提供 `AssistSubject` / `blocksEnemyAssist` / `countAssistingOperatives`（几何由调用方注入，引擎与 AI 共用）；`chapterTactics.ts` 增 `tacticBlocksEnemyAssist`（SIEGE SPECIALIST 后半）；Butcher Devastating Onslaught 第一条用既有 `keywords` 含 `BUTCHER` 派生（不新增状态字段，旧回放哈希不变）；`effectiveHitStat`/`rollAttackDice` 增可选 Hit 改善参数（与 Injured 线性叠加，Shoot 不参与）；`resolveFight` 双方各自统计助手（同队、已部署、存活、在对手参战者 control range 内且不在其他敌方 control range 内）并阻挡敌方 assist；AI `EnemyView` 增公开 `keywords`、`CombatantView` 增可选 `keywords`/`deployed`、`expectedFightDamage` 用 `inControlRangeAt` 同口径计入双方 assist；新增 `tests/m9Assist.test.ts`（9 项）；全量 61 文件 638 项；冻结旧回放仍 133 步、终局哈希不变。

- Stage 50 `.ros/.rosz` 军表界面导入导出（`src/data/rosz.ts` / `src/ui/engineBridge.ts` / `gameController.ts` / `gameStore.ts` / `viewModel.ts` / `GameShell.tsx` / `globals.css`，§55）：`rosz.ts` 去掉 `node:zlib`/Buffer 强依赖（纯 TS raw inflate 支持 stored/fixed/dynamic Huffman、IEEE CRC32、方法 8 stored-block DEFLATE 写出、Node 下仍返回 Buffer 兼容值、浏览器返回 Uint8Array）；桥接层新增 `importRosterFile` / `exportRosterRosText` / `exportRosterRoszBytes` / `summarizeRoster` / `rosterSummaryText` 与 `UiGameSession.rosters?`（只存界面会话，不写 GameState/快照/回放）；`CreateUiGameOptions.alphaRoster/betaRoster` 可选自定义军表并校验队伍一致，默认开局哈希不变；控制器新增 `alphaCustomRoster/betaCustomRoster` 待用军表（只存 `UiState`）与 `importRosterForSide` / `rejectRosterFileRead` / `clearCustomRoster` / `exportSessionRoster`，导入只改待用与队伍选择不重开对局、点「新开一局」后干员与 `rosterToOperatives` 一致、失败写中文错误日志不改当前对局；`viewModel.buildRosterPickerVM` 派生摘要/可导出/待用指纹，`GameShell` 增加两侧文件上传、清除、导出 `.ros/.rosz` 与提示（下载只在点击事件触发）；新增 `tests/m9RosterFile.test.ts`（8 项）与 `tests/m9RosterUi.test.tsx`（4 项）；全量 63 文件 650 项；冻结旧回放仍 133 步、终局哈希不变。

## 4. 当前缺口与后续待办

### 任务/规则数据

- Hivestorm 官方 2 页 PDF 不含任务地图、objective marker 数量/坐标、部署区多边形；引用的 `Transmission crit op` 与 `game sequence` 在付费 Team Core Book。
- 生产 `MISSION_REGISTRY` 仍为空，真实任务地图的任务包选择/任务模式开局入口仍缺；AO2026 只在独立合成测试台运行（不注册生产任务，见最新完成/§76.5）。
- 已通过网络检索确认（标注为在线二手来源，待官方 PDF 页码核对）：
  - Core Rules Markers：objective marker 40mm；contesting 按 control range；控制权按 contesting operatives 总 APL 严格多数；action 期间控制不变。
  - Approved Ops 2026 的 `Transmission` crit op 文案与 Hivestorm 一致；官方 Approved Ops 2026 Tournament Companion PDF 含 Armageddon/Volkus/Tomb World/Hivesprawl 地图，可作为后续坐标转译来源。
- 尚未实现 / 待核对：
  - contest 几何为工程近似（以 `objective.zone` + marker 中心可见近似 control range），待官方核心规则书 PDF 页码核对后校准。
  - Hivestorm 任务地图 / objective 坐标 / 部署区多边形缺失，`Transmission crit op` 与 `game sequence` 在付费 Team Core Book；界面尚无任务包选择/任务模式开局入口。
  - TP1 SUPPORT 规则距离 +3″（引擎尚无 SUPPORT 规则族）。
  - 真实任务地图/objective 坐标人工转译与生产任务数据注册。**Stage 60 前置核查**：`approved_ops_2026.pdf` 的 6 张地图均为 Hivesprawl 图片地图（仅 1″ 网格与字母标记、无文本坐标），且 Hivesprawl 特殊地形（Electrified / Obscuring / Manufactorum Ruin / Vantage 等）未建模；不编造坐标；S3-3 真实地图仍未启动（S3-1/S3-2 合成 AO 内核另按用户批准验收，见最新完成/§76.5）。
  - 旧 `missionRules` 任务展示面板/战报摘要仅在载入带该字段的任务会话（快照导入或测试注入）时可用，生产任务开局入口仍缺；AO 合成测试台由独立 `ApprovedOpsPanel` 展示，不依赖旧任务字段。
- **AO2026 合成内核的显式遗留**：Tac 5/12 可执行；Blood Rites 因 Ceremony/Ritual 冲突保持未实现，其余六张待新 archetype 的 Tac 仅数据。ignored-for-kill-op 特异选择限制、Key Pick Up Marker/携运/重部署细则、Trophies 官方可选放置交互、Ritual 标记半径与终局 Primary 上限口径仍待官方核对；不包含真实地图/LOS/特殊地形。未实现项不得声称支持或静默计分。

### 其它

- 已加入 Angels of Death 数据并可选队伍对局（Stage 40/41）；其 **Astartes** 规则已接入（Stage 42）；**Chapter Tactics 8 项全部接入**（Stage 43：AGGRESSIVE / SHARPSHOOTER / SIEGE SPECIALIST 前半 Saturate / HARDY + 界面主/副选择；Stage 44：DUELLER / RESOLUTE / MOBILE；Stage 45：STEALTHY），**`Seek Light` 细分与 Light 地形掩体已于 Stage 47（§52）补齐**；**Stage 49（§54）接入 Fight assist 内核（含 SIEGE SPECIALIST 后半「敌方不能 assist」与 Butcher 第一条，AI 同口径）**；Angels of Death 8 条 ploy 数据已登记并已于 Stage 60–65（§65/§66/§67/§68/§69/§70/§71）全部接入；**Stage 66 补齐（§72A）已接入 AOD Faction Equipment 全部 4 项（Purity Seals / Chapter Reliquaries / AUSPEX / TILTING SHIELDS）、Obscured 基础规则与装备选择表单 UI**；数据卡专属能力（Heroic Leader / Iron Halo / Doctrine Warfare / Chapter Veteran / Grenadier / Camo Cloak / OPTICS）已于 **Stage 67（§73）全部接入**（能力按关键词推导、不新增 `Operative.abilities`；通用装备整队选择/次数台账仍未建模，GRENADIER 手雷为固有武器）；Stage 46 起 AI 效用估值已计入 Chapter Tactics（§51，期望近似与引擎同口径）；**官方基座 32/40mm 已于 Stage 48（§53）落地**（`baseMm` → `baseRadius`；冻结旧回放显式 1" 保持历史哈希；旧 1" 快照仍可导入）。`.ros` / `.rosz` 只支持 Legionaries 单 force 子集；**Stage 50（§55）已补齐界面 `.ros/.rosz` 导入导出入口与浏览器可用 ZIP（纯 TS inflate / stored-block DEFLATE / CRC32）**，导入后作为下一局待用军表，点「新开一局」生效，导出读取 `session.rosters`（快照恢复会话禁用）；仍无军表干员/装备编辑（队伍选择仍为两支已注册队伍的默认军表或导入军表）；`.rosz` 导出用 stored blocks 无压缩率收益、不写目录条目/extra/UTF-8 文件名 flag，导入不校验 CRC32、不解析 `.gst`。
- `unique` 生产能力注册表为空（`optics` 走独立 ActionKind，不占 unique 注册表）；装备系统地基与 AOD 4 项装备已接入（Stage 66 + §72A 补齐）；AOD 数据卡专属能力 7 项已接入（Stage 67 §73）；其余阵营通用装备尚未接入；**Legionaries 数据卡专属能力已登记 12 项、接入 11 项**（Stage 68 §75 接入八项；Stage 69 §77 补齐其中 DEVASTATING ONSLAUGHT 的第二条响应窗口；Stage 70 §78 接入 ICON BEARER 与 FAVOURED OF THE DARK GODS）；**仅 GRISLY MARK 尚未接入**。**Stage 51（§56）已接入 S2 Ploy 框架与 Legionaries 8 条 ploy 数据/界面入口**，已实现 **Fickle Fates 第一段**（射击 ready 敌方 Balanced / 已有则 Relentless）与 **Blood for the Blood God 第二段**（KHORNE 近战两值 Dmg +1，上限 7）；**Stage 52（§57）新增接入 Implacable 两段**（射击友方 LEGIONARY 时 Piercing 1 → Piercing Crits 1；LEGIONARY NURGLE 无视 Injured 的 Hit/Move 变化）与 **Quicksilver Speed 两段**（本 TP 移动过的友方 LEGIONARY 近战/反击时敌方近战 Hit 变差 1；移动过的 LEGIONARY SLAANESH 被 6" 外射击时敌方武器 Hit 变差 1；均不与 Injured 叠加）；**Stage 53（§58）补齐 Blood for the Blood God 第一段**（非 KHORNE LEGIONARY 作为攻击方 fighting 时本次序列首次实际 strike +1 伤害、上限 7，Block 不消耗，不含 retaliating）与 **Fickle Fates 第二段**（ready LEGIONARY TZEENTCH 被射击时保有 critical 可将一枚 fail 保留为 normal success），并修正 `fickle_fates.text` 误含的 Quicksilver Speed 第三段（`fickle_fates.text` 现为原文两段）；**Stage 54（§59）接入 Mutability and Change**（TZEENTCH 激活开始前：APL +1、不能重复同一动作；WARRIOR 的 Marks of Chaos 关键词保护挂起待 S5）与 **Sickening Captivation**（SLAANESH 激活中动作前后：选 4″ 内可见敌方，其下次激活结束前 APL −1），并为两条 ploy 补触发窗口/目标校验与 `targetId`；4 条 Strategy ploy 与 2 条 Firefight ploy 的全部已登记效果均已接入；（该时点尚未接入的 Unending Bloodshed、Malignant Aura、Command Re-roll 与 Angels of Death ploy 数据/Shock Assault 已由 Stage 58–61 补齐，见下。）**Stage 55（§60）已接入 Marks of Chaos 的四条静态被动**（KHORNE/TZEENTCH Severe、SLAANESH Move +1"、UNDIVIDED 6" 内 Ceaseless）；**Stage 56（§61）补齐 NURGLE Disgusting Vigour**（Normal Dmg ≥3 的未挡住 normal 命中 / normal strike 逐枚掷 1D6，5+ 该次 −1，固定策略按 Dmg−1 下限判断）；Marks of Chaos 五条被动全部接入；**Stage 57（§62）接入 Infernal Pact 与 Mutability 的 WARRIOR 本 TP Mark 锁**（每队每场一次、首个动作前改 Mark、WARRIOR 锁拒绝 Infernal Pact；新可选字段按需写入）；**Stage 58（§63）接入 Malignant Aura**（NURGLE Shoot 可选变体额外 1CP，本动作逐目标 3″ 内远程武器 Piercing 1，含次要目标、反制与 UI 双选项）；**Stage 59（§64）接入 Unending Bloodshed**（Fight 中途失能、移出战场前的真实响应窗口，失能者保留至响应结束）。Legionaries 8 条 ploy 至此全部接入；**Stage 60（§65）登记 Angels of Death 8 条 ploy 数据并接入 Shock Assault**（Charge 后同激活 Fight 可选变体额外 1CP：本序列近战武器 Shock、首次实际 Strike +1 伤害上限 7、Block 不消耗；独立 ploy 拒绝、UI 标 1AP + 1CP、AI 不生成）；**Stage 61（§66/§67）接入 Command Re-roll 与通用掷骰后响应窗口**（Shoot 攻击/防御骰、Fight 双方攻击骰交替；1CP/次、不写 `firefightPloysUsed`、每骰一次、可对不同骰多次使用；UI 候选/提示、AI 只确定性 pass、快照/回放全接入）。Command Re-roll 至此补齐；**Stage 62（§68）接入 Angels of Death `AND THEY SHALL KNOW NO FEAR`**（Strategy 1CP，友方 AOD 无视 Injured 的 Move/Hit 变化，含武器；AI 观测/期望同口径；未接入 ploy 不再出现在候选）。**Stage 63（§69）接入 `INDOMITUS`（Strategy，2+ fail 弃 1 留 1 normal）与 `TRANSHUMAN PHYSIOLOGY`（Firefight，防御骰窗口 1 normal→critical）**。**Stage 64（§70）接入 `COMBAT DOCTRINE` / `ADJUST DOCTRINE` / `ADAPTIVE TACTICS`**（三种 Doctrine 条件 Balanced、可选状态与 TP 结束还原）。**Stage 65（§71）接入 `WRATH OF VENGEANCE`**，Angels of Death 8 条 ploy 至此全部接入。
- LLM 战术意图已可接管当前棋盘会话（每个 TP 开场请求一次）：TP 中途不重新规划、无对话式追问/流式；`purpose` 固定缺省 `firefight`，界面未暴露 `purpose/timeoutMs/maxAttempts`；客户端取消可经 `request.signal` 端到端中止提供商调用（`reason:"cancelled"`），但 `ai-game` 自演路由未接取消、忽略 signal 的提供商进程内仍可能跑完；`aiLlmEnabled`/`aiLlmLast` 不随快照/回放持久化；真实在线提供商仅通过已保存配置与打桩测试验证（无联网测试）。
- 无自动推演运行中暂停（`aiLlmAutoPlay` 两次 TP 等待之间仍为同步循环，受 `AI_AUTO_MAX_STEPS` 上限保护）；「暂停/单步回退继续」以「回看第 N 步 + 从这里继续对局」实现（丢弃后续步骤，无分支树、不自动先导出快照；同 TP 内回退保留该 TP 已记录权重）；未拦截玩家手动操作被接管阵营。
- 3D 棋盘（可选）未做。

### 后续推进顺序（Stage 68 / AO 合成内核后）

- **规则线（PLAN.md Stage 61–67）已全部完成**：Stage 61A/61B、62、63、64、65、66（含补齐 §72A）、67 全部接入并通过验收。
- **Approved Ops 2026 线（原 PLAN.md §6）**：S3-0 设计探针的历史结论仍保留（§0A / rules-notes §74：真实地图 NO-GO）。用户随后明确接受二手规则文本并批准解耦路线；**S3-1/S3-2 合成内核已完成并验收**（见“最新完成”与 rules-notes §76.5），不冒充官方规则；**S3-3 真实地图仍未启动**，须先满足可复核的官方原文/勘误、地图渲染栅格标定与工具链及协调确认（待核清单 rules-notes §74.5），本轮不填真实任务坐标。
- **其它未做**：AO 遗留见 §4（Blood Rites/六张 Tac 数据占位、规则建模缺口）；通用装备整队选择与次数池（GRENADIER 目前为固有手雷）；与依赖任务系统的 Legionaries 能力 GRISLY MARK（见 §75 / §77 / §78；依赖 Pick Up Marker 与敌人任务动作加价；ICON BEARER 与 FAVOURED OF THE DARK GODS 已由 Stage 70 接入）；contest 几何校准（待官方核心书 PDF）；其余队伍。
- 注：因 Stage 61 拆为 §66（61A）与 §67（61B），`PLAN.md` 中 Stage 62 起的 `rules-notes` 编号相应各顺延 +1；Stage 66 补齐记为 §72A，Stage 67 记为 §73。

## 5. 常用验证命令

```bash
pnpm typecheck
pnpm test
pnpm build
```
