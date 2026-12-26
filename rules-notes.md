# M0 · 第 3 版规则复核笔记

来源全部为 Warhammer Community 免费官方 PDF，存放于 `data/sources/official/`（已 gitignore，不入库、不分发）。

| 代号 | 文件 | 版本标注 |
|---|---|---|
| **[LR]** | `eng_jul25_kt_lite_rules-*.pdf` | Lite Rules，© 2024，页面标注 Last Updated 23/07/2025，共 3 页 |
| **[UL]** | `eng_02-12_kt_key_downloads_core_rules_update_log-*.pdf` | Core Rules: Update Log，勘误与注释均标 NOVEMBER '26，共 9 页 |
| **[LG]** | `eng_28-10_kill_team_team_rules_legionaries-*.pdf` | Legionaries 队伍规则，Last Updated 28/10/2026，共 15 页 |
| **[UE]** | `eng_02-12_kt_key_downloads_universal_equipment-*.pdf` | Universal Equipment，Last Updated 02/12/2026，共 7 页 |
| **[KA]** | `eng_09-12_kill_team_mission_packs_killzone_armageddon-*.pdf` | Mission Pack: Killzone Armageddon，Last Updated 09/12/2026，共 6 页（**仅地形/规则页，无任务图与计分**） |
| **[TW]** | `eng_28-10_kill_team_mission_packs_killzone_tomb_world-*.pdf` | Mission Pack: Killzone Tomb World，Last Updated 28/10/2026，共 9 页（**仅地形与 Close Quarters 规则，无任务图与计分**） |
| **[HG]** | `data/sources/official/missions/killteam_missionpacks_hivestorm_eng_07.10.24.pdf`（gitignored） | Hivestorm Launch Event Mission: The Great Gun Fires，07/10/2024，共 2 页（**含真实任务规则；不含地图/坐标/crit op**；§32） |

页码一律指 **PDF 页序**（不是印刷页码）。数据卡右下角圆圈里的数字（本批全部是 **32**）是卡牌编号，不是点数；本批 Legionaries 规则页未印点数，本文不填点数。

---

## 0. 本表推翻了 v4 的三处假设

| v4 原文 | 第 3 版事实 | 出处 |
|---|---|---|
| 「一枚 APL 2 的干员」「数据卡上的 APL，通常 2」 | Legionaries 全部 10 张数据卡 **APL = 3** | [LG] p.1–3 |
| 把移动距离上限当作全局规则参数 | **Move 是每枚干员的属性**（Legionaries 全员 6"），全局参数只管 control range 之类 | [LG] p.1–3；[LR] p.1 |
| 状态模型只有 AP 消耗与激活状态 | 还多一条独立限制：「除非另有说明，一次激活内**同一动作不能做第二次**」，且可被阵营规则放宽 | [LR] p.1；[LG] p.6 |

---

## 1. 对局骨架

| 条目 | 取值 | 出处 |
|---|---|---|
| 一局几个 Turning Point | **4 个**，除非任务包另有说明 | [LR] p.1「A battle includes four turning points (unless specified otherwise)」 |
| 每个 TP 的子阶段 | **Strategy phase → Firefight phase**，就这两个 | [LR] p.1 |
| TP 何时结束 | 当**所有**干员都 expended 时该 TP 结束 | [LR] p.1「When all operatives are expended, the turning point ends」 |
| 棋盘尺寸 | **30" × 22"**，除非任务包另有说明 | [LR] p.1 |
| 骰子 | 10 面骰（D6 表述见下，实际是 six-sided dice） | [LR] p.1「10 six-sided dice (D6)」 |
| 胜负判定 | 由任务包决定；本地免费 PDF 没有任务胜负条件/平局/全灭规则，当前引擎只用显式工程口径按终局 VP 比较（§12、§14） | [LR] p.1；§12；§14 |

## 2. 部署与侦察

| 条目 | 取值 | 出处 |
|---|---|---|
| 谁先部署 | 随机决定谁有 initiative，由其选棋盘一条边；对面即对方一侧 | [LR] p.1 |
| 部署区 | 每方的 **drop zone 是距自己那条 killzone 边 3" 以内** | [LR] p.1「Each player's drop zone is within 3" of their killzone edge」 |
| 部署顺序 | 有 initiative 者先，双方**轮流各放三分之一**（向上取整） | [LR] p.1 |
| 无任务开放对战的部署区 | initiative 方在 4 条 killzone 边中选一条，对边归对方；各自部署区为距该边 3" 的带状区（`choose_drop_zone` 流程动作，仅 `open_play`，§13） | [LR] p.1 |
| 任务对局的部署区 | 由任务包数据给定（`state.dropZones` 预置）；本地免费 PDF 无任务坐标，暂缺（§12） | [LR] p.1；§12 |
| 落点约束 | 必须**完全位于** drop zone 内，且放置时给 **Conceal order** | [LR] p.1 |
| 有没有独立的侦察阶段 | **没有**。第 3 版是「部署即 Conceal」，v4 §3.2 里的 scout 阶段应删 | [LR] p.1 |
| 先后手怎么决定 | 每个 Strategy phase 双方各掷 1D6，点数高者决定谁有 initiative；平局则由**当前没有** initiative 的一方决定 | [LR] p.1 |

> **v4 §3.2 的阶段骨架需要修正**：`setup → deploy → scout → turning_point ×4 → game_end` 里的 `scout` 在第 3 版不存在。

## 3. 激活、AP 与 APL

| 条目 | 取值 | 出处 |
|---|---|---|
| 激活顺序 | Firefight phase 内双方**交替激活** ready 的友方干员，有 initiative 者先 | [LR] p.1 |
| 激活时先做什么 | **先给它选 order（Engage 或 Conceal）**，然后才做动作 | [LR] p.1 |
| APL 是不是上限 | **是**。APL stat 被中途调低时「That operative can only spend AP equal to its new APL stat」 | [UL] p.8 |
| 同一动作能否重复 | **默认不能**，一次激活内同一动作只能做一次，除非规则另有说明 | [LR] p.1 |
| 激活结束 | 干员变 expended；全部 expended 则该 TP 结束 | [LR] p.1 |
| Counteract（反制激活） | 我方全 expended 而对方还有 ready 时，可选一枚**已 expended 且 order 为 Engage** 的友方干员免费做一次 **1AP 动作**；每人每 TP 只能一次；期间**移动不得超过 2"**；[UL] 修订：**Guard 动作除外** | [LR] p.1；[UL] p.3 |
| Counteract 与 Accessible 地形 | 2" 上限会被「移动算作更远」的规则影响，因此**反制时通常无法穿过 Accessible 地形** | [UL] p.8 |
| 立即 expended 会不会触发 on guard 打断 | 不会 | [UL] p.8 |

### 3.1 六个通用动作与 AP 费用（第 3 版实测）

| 动作 | AP | 关键约束 | 出处 |
|---|---|---|---|
| **Reposition** | **1** | 移动不超过 Move 属性；不能停进敌方 control range；若已在敌方 control range 内则不能做；与 Charge / Fall Back 互斥（同一次激活内） | [LR] p.1 |
| **Dash** | **1** | 同 Reposition，但**最多 3"** 且不能 climb；与 Charge 互斥 | [LR] p.1 |
| **Fall Back** | **2** | 可以进入敌方 control range 但**不能结束在那里**；只有当有敌方干员在其 control range 内时才能做 | [LR] p.1 |
| **Charge** | **1** | 比 Reposition **多 2"**；可以且必须停进敌方 control range；Conceal order 时不能做；已在敌方 control range 内不能做；与 Reposition / Dash / Fall Back 互斥 | [LR] p.1 |
| **Shoot** | **1** | Conceal order 时不能做；处于敌方 control range 内不能做 | [LR] p.1 |
| **Fight** | **1** | 必须有敌方干员在其 control range 内 | [LR] p.1 |

> v4 §4.5 举例用的「Reposition → Shoot」序列成立，两者都是 1AP，一枚 APL 3 的干员还能再做一个。

## 4. Order

| 条目 | 取值 | 出处 |
|---|---|---|
| 种类 | **Engage / Conceal** 两种，与 v4 一致 | [LR] p.1 |
| 何时分配 | 部署时给 Conceal；此后**每次激活时先选** | [LR] p.1 |
| 是否公开 | 用实体 order 标记（Ready / Expended 两面），**规则未要求隐藏**——v4 §4.5 的「不完全信息 + 信念分布」假设需要重新审视 | [LR] p.1 |
| Engage 效果 | 可正常做动作，可 counteract | [LR] p.1 |
| Conceal 效果 | **在 cover 时不是合法目标**；但**不能做 Shoot 与 Charge** | [LR] p.1 |
| 与激活状态的关系 | 两个独立维度，order 标记的正反面就是 ready/expended——**印证 v4「必须分两列」** | [LR] p.1 |

## 5. 几何阈值

| 条目 | 取值 | 出处 |
|---|---|---|
| **Control range** | **可见 且 1" 以内**；且是**相互的**——只要单侧成立，双方就互在对方 control range 内 | [LR] p.2 |
| 掩体免疫距离 | 两干员**相距 2" 以内时不可能有 cover**（太近没法躲） | [LR] p.2 |
| Cover 判定 | 从一枚干员看另一枚：若其 **control range 内**存在 intervening terrain 则有 cover | [LR] p.2 |
| intervening 的精确定义 | **Blocking terrain 只有在「到达目标基座之前」被瞄准线穿过才算 intervening**；线贴着目标基座下方穿过不算 | [UL] p.2 |
| Vantage 地形的例外 | 从下方瞄在 Vantage 上的目标时，若高于瞄准线的 rampart 落在**目标的 control range 内**，算 intervening | [UL] p.4 |
| Visible 定义 | 从干员**头部**画一条无遮挡直线到目标**任一部分**（**基座本身排除在外**） | [LR] p.2 |
| cover 与 obscured 不叠加 | 同一地形特征不能同时给 cover 和 obscured，防守方**二选一** | [UL] p.3 |
| 基座能否压在小地形上 | Volkus Strongholds 的 Vantage 边缘小块地形上**不可以**放基座 | [UL] p.2 |
| climb 的连续条件 | 只要下一块地形在**水平 1"、垂直 3"** 以内就能继续爬；垂直距离先累加再取整 | [UL] p.9 |
| 攀爬/穿越的额外消耗是否计入距离限制 | **计入** | [UL] p.8 |
| 军表/目标标记的距离 | 携带 mission/objective 标记时，**标记与该干员等距** | [UL] p.3 |

## 6. 指挥点 CP

| 条目 | 取值 | 出处 |
|---|---|---|
| 开局 CP | **双方各 2CP** | [LR] p.1 |
| 第一个 Strategy phase | 双方**各 +1CP** | [LR] p.1 |
| 之后的 Strategy phase | **有 initiative 者 +1CP，无 initiative 者 +2CP** | [LR] p.1 |
| Ploy 通用费用 | **1CP** | [LR] p.1 |
| Strategy ploy 使用次数 | 每个 STRATEGIC GAMBIT **每 TP 只能用一次**；双方轮流使用或跳过，直到连续两次跳过 | [LR] p.1 |
| Firefight ploy 使用次数 | 除 **Command Re-roll** 外，每个 ploy **每 TP 只能用一次**；只能在 Firefight phase 用（除非 ploy 自己写明） | [LR] p.1；[UL] p.8 |
| Command Re-roll | Firefight ploy，在掷完攻击骰或防御骰后使用，**重掷其中一枚** | [LR] p.1 |
| 重掷的边界 | 「You can never re-roll a dice roll more than once」——不能对一个已是重掷结果的骰子再重掷 | [UL] p.7 |
| CP 上限 | Lite Rules **未给** | 需完整核心规则书，**无法核实** |

## 7. 射击与近战结算

### 7.1 Shoot（6 步）

| 步 | 内容 | 出处 |
|---|---|---|
| 1 | 攻击方选该干员的一件 ranged 武器 | [LR] p.2 |
| 2 | 选一个**合法目标**，且该目标**周围没有攻击方的友军在其 control range 内** | [LR] p.2 |
| 3 | 攻击方掷 **Atk** 数量的 D6，≥ **Hit** 为成功；**6 恒为成功且是 critical**，**1 恒为失败** | [LR] p.2 |
| 4 | 防守方掷 **3 枚**防御骰，≥ **Save** 为成功；**若目标有 cover，可额外直接把一枚防御骰算作 normal success（不用掷）** | [LR] p.2 |
| 5 | 防守方分配成功防御骰去挡攻击骰：normal 挡 normal；**两枚 normal 挡一枚 critical**；critical 可挡 normal 或 critical | [LR] p.2 |
| 6 | 未被挡住的攻击骰造成伤害：normal → **Normal Dmg**（Dmg 第一值），critical → **Critical Dmg**（第二值） | [LR] p.2 |

- 伤害骰的结算顺序：多个成功是**同时**结算的，防守方可以挑一个来减免/忽略（如 Warding Shield） [UL] p.6
- Blast 的次要目标**不是「选」出来的**，因此「不能被选为目标」类规则不阻止它成为次要目标 [UL] p.6
- 伤害为 0 或更少 → 失能并移出棋盘 [LR] p.2

### 7.2 Fight（4 步，双方都掷）

| 步 | 内容 | 出处 |
|---|---|---|
| 1 | 攻击方选一枚在其 control range 内的敌方干员，该干员会**反击** | [LR] p.2 |
| 2 | 双方各选一件 melee 武器 | [LR] p.2 |
| 3 | 双方各掷自己武器 **Atk** 数量的 D6，≥ Hit 为成功 | [LR] p.2 |
| 4 | 从攻击方开始**交替**处理未被挡住的攻击骰，每次选择 Strike（造伤）或 Block（挡对方一枚未处理成功） | [LR] p.2 |

- 若某一方先没有未处理骰，另一方处理其余全部；若该序列中有干员失能，**动作当场结束**，然后移除失能干员 [UL] p.3
- **Fight assist（Stage 49，§54）**：双方各自可被同队其他干员 assist，每名助手令受助者近战武器 **Hit 改善 1**；助手须在本次 Fight 的敌方干员 control range 内、且不在其他敌方干员 control range 内（`[W-CR]` 二手转录，待官方核心书 PDF 页码核对）

### 7.3 伤害与受伤状态

| 条目 | 取值 | 出处 |
|---|---|---|
| Wounds | 干员属性，伤害直接扣减 | [LR] p.2 |
| **Injured 阈值** | 剩余伤口 **少于起始值的一半** | [LR] p.2 |
| Injured 效果 | **Move 减 2"**，且武器 **Hit 变差 1** | [LR] p.2 |
| 动作中途变 Injured | 该动作**做完才生效**；但武器规则的改动**立即生效** | [UL] p.3 |
| 失能前先做一次免费动作 | 有些规则允许；此时**不能做超过一个免费动作**（Place Marker 除外），由该干员的控制者决定顺序 | [UL] p.3 |

### 7.4 引擎固定策略与口径（确定性自动决策）

规则原文把若干选择留给玩家（重掷哪颗骰、防御骰如何分配、Fight 中 Strike/Block 选哪颗、Blast 次要目标顺序等）。
为了让 AI、回放与测试共享唯一确定的结果，引擎把未显式传入的选择统一为下列固定策略；所有随机数仍只来自 `state.rng`（N2）。

**攻击骰（`src/engine/combat.ts` `rollAttackDice`）**

- **Accurate x**：总是保留满额 `min(Atk, x)` 颗为 normal success（不掷骰）；同一武器有多个 Accurate x 时按 [LR] p.3 合并为 Accurate 2。
- **重掷顺序**：Relentless → Ceaseless → Balanced。只重掷失败骰；Ceaseless 选数量最多的失败点数（并列取点数小者）；Balanced 重掷第一颗尚未重掷的失败骰。每颗骰子最多重掷一次，Accurate 直接保留的骰子不参与重掷（[UL] p.7）。
- **Rending / Punishing / Severe 结算顺序**：先 Rending（有 critical 时把一颗**掷出的** normal 改为 critical；Accurate 保留的骰子不能被 Rending 转化，[UL] p.7），再 Punishing（有 critical 时把一颗 fail 保留为 normal），最后 Severe（没有 critical 时把一颗 normal 改为 critical）。因此 Severe 产生的 critical 不会触发 Punishing / Rending，但仍计入 Devastating 与 Piercing Crits（[LR] p.3；[UL] p.3）。
- **Injured**：剩余伤口 `< woundsMax / 2` 时 Hit +1（变差 1）；Move −2"（[LR] p.2）。边界取「严格少于一半」。
- **默认武器选择**：未显式指定 `weaponId` 时按 `weapons` 列表顺序取第一件可用武器，跳过 Limited 耗尽、被 Heavy 本激活移动限制的武器；Conceal 时还会跳过非 Silent 武器。显式指定非法/不可用武器则整个动作非法，不会回退到别的武器。

**防御骰与分配（`rollDefenceDice` / `allocateDefence`）**

- **防御骰池**：`max(0, 3 − Piercing − (攻击方保有 critical ? Piercing Crits : 0))`；先扣减骰池，再由 cover 保留。Cover 的「直接保留一枚防御骰为 normal success」只在骰池 > 0、且武器没有 Saturate 时执行；若武器带 **Brutal**（normal success 不能用于格挡），则不自动保留 cover save，改为掷满骰池以争取 critical（[LR] p.2–3；[UL] p.3）。
- **防御骰分配**：Shoot 第 5 步在双方成功骰都确定后，用确定性 DP 求「未被挡住的攻击骰总伤害最小」的分配（normal 挡 normal；两枚 normal 挡一枚 critical；critical 挡 normal 或 critical）；伤害相同时优先让未挡住的 critical 更少，其次未挡住的 normal 更少。Brutal 下 normal 防御骰不能用于格挡。
- **Saturate**：完全不获得 cover 保留，但掩体本身（例如 Blast 继承的 in cover 结论）仍按规则读取。
- **Piercing Crits** 的触发以最终攻击骰的 critical 数为准（包含 Rending、Severe 产生的 critical）。

**Shoot（`resolveShoot` / `resolveShootSequence`）**

- **结算顺序**：每个目标单独按「攻击骰 → Devastating 立即伤害 → Stun → 防御骰（若目标仍存活）→ 分配 → 伤害 → 移除失能」结算（[LR] p.2–3）。Devastating 在攻击骰步骤立即生效；若目标因此失能，不再为其掷防御骰。Devastating 不消耗该 critical，若目标仍存活该骰继续参与后续防御分配。
- **Devastating x / 距离前缀**：每个保有的 critical 造成 x 伤害；带距离前缀（`distanceIn`）时，同时对「攻击方可见、且距目标基座间距 ≤ 该距离」的其他干员各造成同样伤害。固定排除目标本身与武器使用者；包含友方与敌方；可见性以武器使用者为观察点（按 [LR] p.3 原文 "visible to and within that distance of it" 的确定性读法；未见官方进一步澄清，记入 §12）。多个 Devastating 实例取 x 之和、距离取最大值。
- **Blast x**：主目标结算前按当前状态一次性算出次要目标：除主目标与攻击者外，所有已部署、存活、对攻击方可见且距主目标基座间距 ≤ x 的干员（含友方），不检查 Conceal 与 friendly control range；次要目标沿用主目标的 in cover 结论（[UL] p.6），各自单独掷攻击/防御骰。按 `state.operatives` 顺序结算（与玩家自选顺序等价，固定为确定性顺序）；已在之前序列中失能/移除的目标跳过。
- **Torrent x**：次要目标必须由调用方通过 `secondaryTargetIds` 显式给出（按给定顺序结算）；每个候选必须通过 `isValidShootTarget`（可见、Conceal/cover、Range、目标 control range 内无攻击方友方）、距主目标 ≤ x、且不在攻击方友方 control range 内（[LR] p.3；[UL] p.3）。重复 id、主目标/攻击者自身、无 Torrent 武器传次要目标都会使动作非法。次要目标使用各自实际的 cover 结论（不继承主目标）。
- **Silent**：Conceal 时仍可 Shoot，但只有带 Silent 的远程武器可用（[LR] p.3）。目标合法性与普通 Shoot 相同。
- **Hot**：整次 Shoot 动作结束后（Blast/Torrent 全部序列之后）只掷一颗 D6；点数 `< 当前生效 Hit stat` 时对使用者造成 `点数 × 2` 伤害（[LR] p.3）。生效 Hit 取当时的 Injured 等修正（[UL] p.8 FAQ）；若使用者因此失能，`commit` 立即结束当前激活/反制并交接回合。
- **Limited x**：每次 Shoot/Fight 动作使用该武器计 1 次（Blast/Torrent 多目标也只计 1 次）；射击记录写在结算前，达上限后 `weaponAvailable` 返回 false。Fight 中防守方反击使用武器也计入其 `weaponUses`，但不写入其 `weaponsUsed`。
- **Stun**：保有任意 critical 即触发（即使该 critical 之后被挡掉）；APL −1 持续到目标的下一次激活结束（[LR] p.3）。若在目标自己的激活中生效，则本次与下次激活都受影响（[UL] p.8）。当前实现记为 `stunTurns`（非叠加：同一目标再次 Stun 取 max，原因见 §12）；在每次正常激活结束扣减，反制结束不扣减。APL 降低后若已超支，允许保留但不能再花 AP（[UL] p.8）；`aplRemaining` 不会为负。

**Heavy 与移动**

- 双向限制：本次激活/反制中移动过（`actionsUsed` 含 `reposition` / `dash` / `fall_back` / `charge`）则不能用 Heavy 武器；本次激活/反制中用过 Heavy 武器（`weaponsUsed`）则不能再做移动动作（[UL] p.3）。`weaponsUsed` 在选定 order、开始反制、每个 TP 的 Ready step 重置；`actionsUsed` 在选定 order / Ready step 重置。
- **Heavy (x only)**：只允许 `only` 列表里的移动动作（如 Heavy (Reposition only) 允许 Reposition，但移动过 Dash / Fall Back / Charge 后不能使用；用过该武器后也只能再做 Reposition）。模型用 `only?: MoveActionKind[]` 表示，方便以后放多动作例外。
- 反制只允许一个 1AP 动作且做完自动结束，因此 Heavy 不会阻止反制中使用或移动；Heavy 不影响 Guard 动作（Guard 不使用武器也不移动；[LR] p.3；Guard / On Guard 已实现，口径见 §10.3）。
- 防守方在别人发起的 Fight 中反击不属于自己的激活/反制，故不写入 `weaponsUsed`，其 Heavy 不限制之后的回合。

**Fight（`resolveFight`）**

- 双方同时各掷一次攻击骰并应用攻击骰规则；双方的 Devastating 与 Stun 都在交替处理前结算（双方都保有 critical 时可互相造成伤害/Stun；双方同时失能也都会移除）。
- 从攻击方开始交替处理未被挡住的成功骰；某一方没有骰子时另一方连续处理其余骰；Shock 在每方本序列**第一次**用 critical Strike 时额外弃掉对方一颗未处理 normal（没有则 critical）（[LR] p.3）。
- 每颗骰的固定选择策略：
  1. 若能直接击倒对方：用满足条件的最低代价骰 Strike（normal 够用先用 normal，否则 critical）；
  2. 否则，若对方下一手有能击倒自己的骰且自己能挡掉它：Block 该骰（优先挡 critical；挡 normal 时优先用 normal，若对方武器 Brutal 则只能用 critical）；
  3. 否则 Strike：有 critical 先用 critical，否则用 normal（简单确定性策略，不比较两值大小）。
- Block 规则：normal 只能挡 normal；critical 可挡 normal 或 critical；Brutal 下被 Brutal 武器攻击的一方只能用 critical 格挡。某一方失能时立即停止处理并结算移除（[UL] p.3）；若当前激活中的攻击方失能，`commit` 自动结束激活并交接回合。
- Fight 中双方都可使用武器规则（Rending、Severe、Shock、Brutal、Stun、Devastating 等）；Piercing / Saturate / cover 不参与 Fight。
- **Fight assist（Stage 49 §54）**：`resolveFight` 在掷骰前为攻击方与防守方各自统计合格助手数（同队、已部署、存活、在本次 Fight 的敌方参战者 control range 内、且不在其他任何敌方干员 control range 内；不看 order/activationState），以 `effectiveHitStat` 的 `extraImprove` 线性降低 Hit（规则原文未设上限，与 Injured 的 Hit 变差叠加）；[AOD] SIEGE SPECIALIST 或 [LG] Butcher（`keywords` 含 `BUTCHER`）参战时禁止敌方 assist，己方助手不受影响；Shoot 不参与 assist。

## 8. Legionaries 数据卡与规则全文（已读完 [LG] p.1–15）

字段栏固定为：**APL / MOVE / SAVE / WOUNDS** + 武器表 **NAME / ATK / HIT / DMG / WR**，WR 里含 Range。
数据卡编号全部是 **32**（右下角圆圈）；本 PDF 未印点数。

| 干员 | APL | MOVE | SAVE | WOUNDS | 卡牌编号 | 关键词 | 出处 |
|---|---|---|---|---|---|---|---|
| Legionary Aspiring Champion | 3 | 6" | 3+ | 15 | 32 | LEGIONARY, CHAOS, HERETIC ASTARTES, LEADER, ASPIRING CHAMPION | [LG] p.1 |
| Legionary Chosen | 3 | 6" | 3+ | 15 | 32 | LEGIONARY, CHAOS, HERETIC ASTARTES, LEADER, CHOSEN | [LG] p.1 |
| Legionary Anointed | 3 | 6" | 3+ | 14 | 32 | LEGIONARY, CHAOS, HERETIC ASTARTES, ANOINTED | [LG] p.1 |
| Legionary Balefire Acolyte | 3 | 6" | 3+ | 14 | 32 | LEGIONARY, CHAOS, HERETIC ASTARTES, PSYKER, BALEFIRE ACOLYTE | [LG] p.1 |
| Legionary Butcher | 3 | 6" | 3+ | 14 | 32 | LEGIONARY, CHAOS, HERETIC ASTARTES, BUTCHER | [LG] p.2 |
| Legionary Gunner | 3 | 6" | 3+ | 14 | 32 | LEGIONARY, CHAOS, HERETIC ASTARTES, GUNNER | [LG] p.2 |
| Legionary Heavy Gunner | 3 | 6" | 3+ | 14 | 32 | LEGIONARY, CHAOS, HERETIC ASTARTES, HEAVY GUNNER | [LG] p.2 |
| Legionary Icon Bearer | 3 | 6" | 3+ | 14 | 32 | LEGIONARY, CHAOS, HERETIC ASTARTES, ICON BEARER | [LG] p.2 |
| Legionary Shrivetalon | 3 | 6" | 3+ | 14 | 32 | LEGIONARY, CHAOS, HERETIC ASTARTES, SHRIVETALON | [LG] p.3 |
| Legionary Warrior | 3 | 6" | 3+ | 14 | 32 | LEGIONARY, CHAOS, HERETIC ASTARTES, WARRIOR | [LG] p.3 |

**v4 附录里 `operative.legionary.butcher.weapon.chainaxe.damage 3 → 4` 那条示例差异，与真实数据不符**：Legionary Butcher 的双手链锯斧是 Dmg **5/7**、Hit **4+**、Brutal。

### 8.1 武器表（完整，[LG] p.1–3）

| 干员 | 武器 | ATK | HIT | DMG | WR |
|---|---|---|---|---|---|
| Aspiring Champion / Chosen | Plasma pistol (standard) | 4 | 3+ | 3/5 | Range 8", Piercing 1 |
| Aspiring Champion / Chosen | Plasma pistol (supercharge) | 4 | 3+ | 4/5 | Range 8", Hot, Lethal 5+, Piercing 1 |
| Aspiring Champion / Chosen | Tainted bolt pistol | 4 | 3+ | 3/5 | Range 8", Rending |
| Aspiring Champion | Power fist | 5 | 4+ | 5/7 | Brutal |
| Aspiring Champion | Power maul | 5 | 3+ | 4/6 | Shock |
| Aspiring Champion | Power weapon | 5 | 3+ | 4/6 | Lethal 5+ |
| Aspiring Champion | Tainted chainsword | 5 | 3+ | 4/5 | Rending |
| Chosen | Daemon blade | 5 | 3+ | 4/7 | Lethal 5+ |
| Anointed | Bolt pistol | 4 | 3+ | 3/4 | Range 8" |
| Anointed | Daemonic claw | 5 | 3+ | 4/5 | Rending |
| Balefire Acolyte | Bolt pistol | 4 | 3+ | 3/4 | Range 8" |
| Balefire Acolyte | Fireblast | 4 | 3+ | 3/4 | PSYCHIC, Blast 2", 1" Devastating 1, Saturate |
| Balefire Acolyte | Life siphon | 5 | 3+ | 3/3 | PSYCHIC, Saturate, Siphon Life* |
| Balefire Acolyte | Fell dagger | 5 | 3+ | 3/4 | PSYCHIC, Rending, Siphon Life* |
| Butcher | Bolt pistol | 4 | 3+ | 3/4 | Range 8" |
| Butcher | Double-handed chainaxe | 5 | 4+ | 5/7 | Brutal |
| Gunner | Bolt pistol | 4 | 3+ | 3/4 | Range 8" |
| Gunner | Flamer | 4 | 2+ | 3/3 | Range 8", Saturate, Torrent 2" |
| Gunner | Meltagun | 4 | 3+ | 6/3 | Range 6", Devastating 4, Piercing 2 |
| Gunner | Plasma gun (standard) | 4 | 3+ | 4/6 | Piercing 1 |
| Gunner | Plasma gun (supercharge) | 4 | 3+ | 5/6 | Hot, Lethal 5+, Piercing 1 |
| Gunner | Fists | 4 | 3+ | 3/4 | — |
| Heavy Gunner | Bolt pistol | 4 | 3+ | 3/4 | Range 8" |
| Heavy Gunner | Heavy bolter (focused) | 5 | 3+ | 4/5 | Heavy (Reposition only), Piercing Crits 1 |
| Heavy Gunner | Heavy bolter (sweeping) | 4 | 3+ | 4/5 | Heavy (Reposition only), Piercing Crits 1, Torrent 1" |
| Heavy Gunner | Missile launcher (frag) | 4 | 3+ | 3/5 | Blast 2", Heavy (Reposition only) |
| Heavy Gunner | Missile launcher (krak) | 4 | 3+ | 5/7 | Heavy (Reposition only), Piercing 1 |
| Heavy Gunner | Reaper chaincannon (focused) | 5 | 3+ | 3/4 | Ceaseless, Heavy (Reposition only), Punishing |
| Heavy Gunner | Reaper chaincannon (sweeping) | 4 | 3+ | 3/4 | Ceaseless, Heavy (Reposition only), Punishing, Torrent 2" |
| Heavy Gunner | Fists | 4 | 3+ | 3/4 | — |
| Icon Bearer / Warrior | Bolt pistol | 4 | 3+ | 3/4 | Range 8" |
| Icon Bearer / Warrior | Boltgun | 4 | 3+ | 3/4 | — |
| Icon Bearer / Warrior | Chainsword | 5 | 3+ | 4/5 | — |
| Icon Bearer / Warrior | Fists | 4 | 3+ | 3/4 | — |
| Shrivetalon | Bolt pistol | 4 | 3+ | 3/4 | Range 8" |
| Shrivetalon | Flensing blades | 5 | 3+ | 3/5 | Lethal 5+ |

### 8.2 专属规则与专属动作（[LG] p.1–3, p.10 勘误）

- **Aspiring Champion — In the Eyes of the Gods**：每次自身激活限一次，若失能一名敌方干员，本激活结束前 APL +1 [LG] p.1
- **Chosen — Daemonic Aura**：敌方在其 control range 内做 Fall Back 时，可掷 1D6，3+ 则该动作做不成（本次激活/反制都不能再做，已花 AP 退还）[LG] p.1
- **Chosen — Soul Gorge**：战斗或反击后若自身未失能，且该序列中失能敌方干员或造成过 Critical Dmg，回复至多 D3+1 伤口。⚠️ 数据卡 p.1 印文只说「失能敌方干员」，p.11「Previous Erratas」写的是「或造成 Critical Dmg」；建表时以勘误文本为准并记录冲突 [LG] p.1, p.11
- **Anointed — Unleash Daemon**：每场战斗一次，激活时宣布，持续到战斗结束：不能做 Pick Up Marker 或任务动作（**Breach 与 Operate Hatch 除外**，2026-10 勘误）；携带标记时须立即免费 Place Marker（0AP，优先于一切）；对其造成的 Normal/Critical Dmg ≥4 时各减 1（不与 Disgusting Vigour 叠加）；其 Daemonic claw 获得 Ceaseless 与 Lethal 5+ [LG] p.1, p.10
- **Balefire Acolyte — Siphon Life\***：选择该武器时可宣布；在 Resolve Attack Dice 步骤开始时选一名可见且 6" 内友方 LEGIONARY；该步骤中每颗造成伤害的攻击骰令其回复 1 伤口（critical 为 D3）；每种武器规则每 TP 限一次 [LG] p.1
- **Butcher — Devastating Onslaught**：战斗/反击时敌方不能 assist（**第一条已于 Stage 49 §54 接入**，以既有 `keywords` 含 `BUTCHER` 判定）；每个敌方激活/反制结束时可选 2" 内一名敌方，做一次免费 Charge（可把 order 改为 Engage），但最多移动 2" 且必须停在目标 control range 内（**后半免费 Charge 仍缺**）[LG] p.2
- **Icon Bearer — Icon Bearer**：判定 marker 控制权时 APL 视为 +1（不是修改 APL，可与其他修正叠加）[LG] p.2
- **Icon Bearer — Favoured of the Dark Gods**：每个 Strategy phase 的 Ready step，若其控制一个未 tainted 的 objective marker，该 marker 本场战斗变为 tainted，己方 +1CP（已被任何干员 taint 过的不能重复）[LG] p.2, p.11
- **Shrivetalon — Vicious Reflexes**：作为防守方反击时由己方先处理攻击骰 [LG] p.3
- **Shrivetalon — Horrifying Dismemberment**：战斗/反击失能敌方后，选该干员或失能者 3" 内可见的另一名敌方，其下次激活结束前 APL −1 [LG] p.3
- **Shrivetalon — GRISLY MARK（专属动作，2AP）**：在自身 control range 内放 Grisly marker；敌方在 marker 3" 内时 Pick Up Marker 与任务动作 +1AP；争夺 marker 时若至少一名敌方争夺者在 marker 3" 内，敌方总 APL 视为 −1；每场战斗限一次，敌方 control range 内不能做 [LG] p.3
- **Warrior — Infernal Pact**：每场战斗一次，友方 LEGIONARY WARRIOR 激活时可改变其 Marks of Chaos 关键词 [LG] p.3, p.11

### 8.3 阵营规则与 Ploy / 装备（[LG] p.4–9）

- **Marks of Chaos**：为**每一枚** LEGIONARY 干员分别选择一个关键词（KHORNE / NURGLE / SLAANESH / TZEENTCH / UNDIVIDED），可各不相同；BALEFIRE ACOLYTE 不能选 KHORNE [LG] p.4
  - KHORNE — Wrathful Onslaught：近战武器获得 Severe [LG] p.4
  - TZEENTCH — Empyreal Guidance：远程武器获得 Severe [LG] p.5
  - NURGLE — Disgusting Vigour：受到 Normal Dmg ≥3 时掷 1D6，5+ 则该次伤害 −1 [LG] p.5
  - SLAANESH — Unnatural Agility：Move +1" [LG] p.5
  - UNDIVIDED — Vicious Reavers：对 6" 内敌方射击、战斗或反击时，自身武器获得 Ceaseless [LG] p.5
- **Astartes**：每次激活可做**两次 Shoot 或两次 Fight**；若做两次 Shoot，至少一次必须选 bolt pistol / boltgun / tainted bolt pistol；**不论 order 都能 counteract** [LG] p.6
- **Strategy ploys**（都是 STRATEGIC GAMBIT，1CP，每 TP 每个限一次 [LR] p.1）：
  - **Blood for the Blood God**：非 KHORNE 友方 LEGIONARY 作为攻击方战斗（fighting，不含 retaliating）时首次实际 strike +1 伤害（上限 7，Block 不消耗）；KHORNE 友方近战武器两值 Dmg +1（上限 7）[LG] p.6, p.11
  - **Implacable**：射击友方 LEGIONARY 时，敌方 Piercing 1 改为 Piercing Crits 1；友方 LEGIONARY NURGLE 无视 Injured 的属性变化 [LG] p.6, p.11
  - **Quicksilver Speed**：本 TP 做过移动动作的友方 LEGIONARY 战斗/反击时，敌方近战 Hit +1（变差 1）；本 TP 做过移动动作的友方 SLAANESH 被 6" 外射击时，敌方武器 Hit 变差 1；不与 Injured 叠加 [LG] p.7, p.11
  - **Fickle Fates**：友方射击 ready 敌方时远程武器获得 Balanced（已有则改为 Relentless）；ready 友方 LEGIONARY TZEENTCH 被射击时若保留 critical，可把一个 fail 当作 normal success [LG] p.7, p.11
- **Firefight ploys**（1CP，每 TP 每个限一次）：
  - **Unending Bloodshed**：KHORNE 友方战斗/反击中失能时，用一颗未处理成功在移除前 strike 敌方 [LG] p.7
  - **Mutability and Change**：TZEENTCH 友方激活时，本激活 APL +1 但同一动作不能做两次；WARRIOR 本 TP 不能改关键词 [LG] p.7, p.11
  - **Malignant Aura**：NURGLE 友方射击选目标时，本动作内对 3" 内敌方（含次要目标）远程武器获得 Piercing 1 [LG] p.8
  - **Sickening Captivation**：SLAANESH 友方激活中做动作前后，选 4" 内可见敌方，其下次激活结束前 APL −1 [LG] p.8
- **Stage 54（§59）现状**：Ploy 框架与 8 条数据不变；**Mutability and Change**（TZEENTCH 友方激活开始前使用：本次激活 APL +1，且不能重复同一动作；WARRIOR 的 Marks of Chaos 关键词保护待 S5）与 **Sickening Captivation**（SLAANESH 友方激活中动作前后使用：选 4" 内可见敌方，其下次激活结束前 APL −1）已接入并补目标/触发窗口校验；连同 Stage 51–53 的其余段落，4 条 Strategy ploy 与 2 条 Firefight ploy 的全部已登记效果均已接入；剩余 Unending Bloodshed、Malignant Aura 两条 Firefight ploy 效果与其触发窗口校验、Command Re-roll、Angels of Death ploys 未实现（详见 §56.3、§57、§58、§59）。
- **Stage 56（§61）现状**：Marks of Chaos 五条被动全部接入（Stage 55 的 KHORNE / TZEENTCH / SLAANESH / UNDIVIDED 四条静态被动 + Stage 56 的 NURGLE Disgusting Vigour）；Infernal Pact 与 Mutability 的 WARRIOR 关键词锁尚未接入（Stage 57）。
- **Faction equipment**：
  - **Warded Armour（STRATEGIC GAMBIT）**：选一名友方 LEGIONARY，直到下个 Strategy phase 的 Ready step，其 Save 变为 2+ [LG] p.8
  - **Tainted Rounds**：每 TP 一次，友方 LEGIONARY 做 Shoot 选 bolt pistol / boltgun 时，该动作结束前武器获得 Rending [LG] p.8
  - **Chaos Talismans（STRATEGIC GAMBIT）**：选一个 Marks of Chaos 关键词；每次该关键词友方激活中射击/战斗/反击时若掷出 ≥2 个 fail，可对自身造成 D3 伤害弃一个 fail、把另一个保留为 normal success；若 Shoot 中因此自伤失能动作不中断 [LG] p.9
  - **Malefic Blades**：友方 LEGIONARY 获得近战武器 Malefic blade（ATK 5, HIT 3+, DMG 3/4）[LG] p.9

武器规则 Heavy 的修订表述：「不能在这次激活或反制里用过它又移动，也不能移动后又用它」 [UL] p.3

## 9. 军表构成（[LG] p.4, p.14 两次确认）

- Archetypes：**SECURITY, SEEK & DESTROY** [LG] p.4, p.14
- **1** 名从下列选：
  - **ASPIRING CHAMPION**：{Plasma pistol | Tainted bolt pistol} × {Power fist | Power maul | Power weapon | Tainted chainsword}
  - **CHOSEN**：{Plasma pistol; Daemon blade} 或 {Tainted bolt pistol; Daemon blade}
- **5** 名从下列选：
  - ANOINTED / BALEFIRE ACOLYTE / BUTCHER / SHRIVETALON（各无额外选项）
  - **GUNNER**：{Bolt pistol; Flamer; Fists} 或 {Bolt pistol; Meltagun; Fists} 或 {Bolt pistol; Plasma gun; Fists}
  - **HEAVY GUNNER**：{Bolt pistol; Heavy bolter; Fists} 或 {Bolt pistol; Missile launcher; Fists} 或 {Bolt pistol; Reaper chaincannon; Fists}
  - **ICON BEARER**：{Boltgun; Fists} 或 {Bolt pistol; Chainsword}
  - **WARRIOR**：{Boltgun; Fists} 或 {Bolt pistol; Chainsword}
- 除 WARRIOR 外，列表中每种干员**只能进一次** [LG] p.14

## 10. 地形、Killzone 与 Close Quarters（[KA] p.1–6；[TW] p.1–9）

> 本地 [KA]（6 页）与 [TW]（9 页）均**只有地形 / 特殊规则页**，没有任务地图、部署区、objective 或 VP 计分。

### 10.1 Killzone: Armageddon（[KA]）

- 地形清单：2x bunker、1x large ruin、2x small ruin、3x heavy wreck、3x light wreck、4x light debris（部分任务图用更少）[KA] p.1
- **Large ruin**：上层是 Ceiling + Vantage，与 bunker 上层同高（用于 intervening/targeting）；门是 Accessible + Heavy，判定 control range 时忽略门；风扇上方开窗是 **Barred**（除非干员或目标水平 1" 内，否则不能穿过它画可见线）；风扇与封窗的缝隙是 Blocking；其余为 Heavy [KA] p.2
- **Small ruin**：Heavy；封窗缝隙是 Blocking [KA] p.3
- **Light debris**：Light；风扇与路障缝隙是 Blocking [KA] p.3
- **Light wreck**：Light；**Heavy wreck**：Heavy [KA] p.4
- **Bunker**：上层 Vantage（与 large ruin 上层同高）；窗洞开口是 Blocking（不能穿过它判定可见，但可以对它/从它判定）；强化 rampart 是 Heavy，最下缘 D 同时是 Insignificant；基座贴住 rampart 内侧者获得 **Searchlight**（>32mm 基座不能这样放，但若能同时贴住两段 D 且无人从该 rampart 获得则也可）；其余 Heavy；战斗中只能通过 Garrisoning 进入；圆基座 >50mm 或椭圆 >60×35mm 不能进入；入口 E 与窗龛 F 2" 内不能放 equipment terrain 或 Set Up 期间放的 marker [KA] p.5
- **Searchlight**：判定可见时可改为从探照灯 G 出发/到 G；自身不能被 obscured，其他干员对它也不能被 obscured [KA] p.5
- **Garrisoning a Bunker**：Dash/Fall Back/Reposition 结束时若贴 rampart 内侧或入口在 control range 内，可驻守该 bunker：分配到无人占用的窗口，移出棋盘放到窗下（放不下则放一侧，用同尺寸标记代表）；已有敌方或 4 名友方驻守则不能进。驻守者做移动动作时可选择离开（移到 rampart 内侧或入口 control range 内，放不下则动作取消）或被重新分配到空窗口；除此之外不能移动；同一激活/反制内不能既进又出。可见性可判定到所分配窗口开口；测距/control range 若窗龛更近则按窗龛；驻守者与 bunker 上层互相不可见也不在 control range 内。射击驻守友方时，若能保留 cover save，可额外保留 1 个 cover save 或把 1 个 cover save 保留为 critical（不与 Vantage 改进叠加）。驻守友方反击时若 Heavy terrain 完全 intervening（如穿窗反击），由己方先处理第一颗攻击骰 [KA] p.6
- **BUNKER FIGHT（通用动作，1AP）**：视为 Fight；选敌规则改为（本动作期间双方视为互在 control range 内）：未驻守、在地面且 bunker 入口在自身 control range 内 → 选驻守该 bunker 的敌方；或自身驻守 → 选 bunker 入口 2" 内的地面敌方。自身已在敌方 control range 内不能做；必须驻守或在地面且入口在 control range 内 [KA] p.6

### 10.2 Killzone: Tomb World 与 Close Quarters（[TW]）

- 棋盘 **606mm × 703mm**，6×7 网格布置；地形含 sarcophagus、4x debris 等 [TW] p.1
- **Wall terrain**（Tomb World wall 是 Heavy + Wall）：不能越过/穿过 Wall；不能越过/穿过它判定可见；除到区域（棋盘中心、drop zone 等）外，距离必须绕墙最短路径量；cover/obscured 只有墙角与末端能 intervening，除非主动干员已越过它。斜向/离散网格下这些是几何引擎的硬约束 [TW] p.2
- **Hatchway**：初始关闭；分 access point 与 hatch。关闭时 access point 与 hatch 都是 Heavy + Wall；打开时 hatch 移出棋盘，access point 是 Accessible + Insignificant 且 **Exposed**（两侧墙用于 cover/obscured）[TW] p.3
- **OPERATE HATCH（通用动作，1AP）**：打开/关闭 access point 在 control range 内的 hatchway；可在 Dash/Reposition 中执行并用剩余移动；敌方 control range 内不能做；若 hatchway 打开且 access point 在敌方 control range 内也不能关闭 [TW] p.3
- **Breach point**：初始关闭；关闭时 access point 与 breach wall 都是 Heavy + Wall；打开后 breach wall 移出，access point 为 Accessible + Insignificant + Exposed；只能由 Breach 打开、不能关闭 [TW] p.4
- **BREACH（任务动作，2AP，已实现见 §10.5）**：打开 access point 在 control range 内的关闭 breach point；数据卡含 'breach marker'/'grenadier'/'mine' 或带 Piercing 2 / Piercing Crits 2（不含带 Blast/Torrent 的武器）的干员少花 1AP（最低 1AP），但若同激活/反制做过 Charge 或 Shoot（或反之）则不能少于 2AP；对 breach point 另一侧且在 control range 内的每名干员各掷 1D6，4+ 则其下次激活结束前 APL −1 并受 ceil(骰点/2) 伤害；敌方 control range 内或已打开时不能做 [TW] p.4
- **Teleport pad**：Exposed + Insignificant + Vantage；同时只能一名干员在上面；在 pad 上者不能同时触地；2" 内不能放 equipment terrain；一名干员基座贴 pad 时若另一名在 pad 上则双方视为互在 control range。从第 2 个 TP 开始，在 pad 上的友方做 Charge/Fall Back/Reposition 时可传送（移到另一 pad；若另一 pad 有人则交换），仍须满足动作全部要求，每激活限一次 [TW] p.5
- **Close Quarters — Room**：由 Tomb World wall 与棋盘边完全围成的区域 [TW] p.6
- **Condensed Environment**：带 Blast、Torrent 和/或 x" Devastating 的武器同时获得 Lethal 5+ [TW] p.7
- **GUARD（通用动作，1AP）**：进入 on guard，直到下列之一发生：自己执行任何动作、**移动或被 set up**（[UL] p.4 增补）；敌方在自身 control range 内结束动作且你未打断其激活；order 被改变；下个 TP 开始。视为 Shoot 动作；Conceal 时或敌方 control range 内不能做 [TW] p.7；[UL] p.8 FAQ：做过 Guard 但尚未因 on guard 做 Shoot/Fight 者仍可 counteract，counteract 后不再 on guard；立即 expended 而不做任何动作的激活不能被 on guard 打断 [UL] p.8
- **On Guard（打断）**：每个敌方激活限一次，在敌方做完一个动作后可打断该激活，选一名 on guard 友方免费做一次 Shoot 或 Fight（含视为它们的动作如 Hatchway Fight）。**若打断，该友方本 TP 不能 counteract** [UL] p.4。可对 control range 内敌方做**point-blank shot**：目标为 control range 内敌方（即使通常不是合法目标）；Hit stat 变差 1；到被打断敌方激活结束前该友方不能 retaliate [TW] p.7
- **HATCHWAY FIGHT（通用动作，1AP）**：视为 Fight；选敌改为选与自身基座正贴着的开放 hatchway/breach point 之 access point 另一侧 2" 内敌方；本动作期间视为互在 control range 内。自身已在敌方 control range 内或基座未贴着开放 access point 时不能做 [TW] p.7

### 10.3 Close Quarters · Guard / On Guard 实现口径（Stage 4，已实现）

状态字段（`src/engine/types.ts`）：`Operative.onGuard`、`cannotCounteractThisTp`、`cannotRetaliate`；`GameState.guardWindow`（当前可打断的阵营）、`guardInterruptUsed`（当前敌方激活是否已打断过）。动作：`guard`（1AP）、`skip_guard`（0AP）、`on_guard_interrupt`（0AP 免费动作）。

- **Guard 动作**：`order` 必须为 Engage、不在任何敌方 control range 内（[TW] p.7），且反制中不能做（[UL] p.3）。视为 Shoot ⇒ `actionsUsed` 同时记 `guard` 与 `shoot`，与 Shoot 互相占「每次激活同动作限一次」；成功后 `onGuard = true`。
- **on guard 结束**：执行任何干员动作（Guard 本身除外；移动动作属于动作）、order 被改变（`setOrder`）、下个 TP 开始（`enterTurningPoint` / `endTurningPoint`）、以及「敌方在自身 control range 内结束动作且未被打断该激活」时结束。`skip_guard` 放弃本次窗口时，若当前激活敌方在 on guard 干员 control range 内，则该干员的 on guard 结束（同阵营其他不在范围内者可保留）；打断窗口每次敌方动作后都会重新打开，放弃窗口**不消耗**「每次敌方激活限一次」，只有实际 `on_guard_interrupt` 才置 `guardInterruptUsed = true`。
- **窗口阻塞**：`guardWindow !== null` 时，除该阵营的 `on_guard_interrupt` / `skip_guard` 外，任何动作（含当前激活方的继续行动、结束激活、花 CP）都被闸门拦下，必须先处理窗口。`counteracting` 期间敌方动作不打开窗口（On Guard 针对敌方**激活**），也不触发 on guard 结束（规则未澄清，口径记入 §12）。
- **免费 Shoot/Fight**：不扣 AP、不写入 `actionsUsed` / `aplSpent` / `weaponsUsed`；Limited 次数照常计入 `weaponUses`；Fight 防守方（若可反击）的 `weaponUses` 也计入。因不属于该干员的激活或反制，**不受 Heavy 的移动/使用限制**（[UL] p.3 Heavy 修订只限「this activation or counteraction」）。免费动作视为「激活期间」的规则（如火拼 ploy）留待 ploy 系统实现；它不满足「during this operative's activation」类规则（[UL] p.8 FAQ）。
- **打断效果**：选中的 on guard 干员立刻 `onGuard = false` 且 `cannotCounteractThisTp = true`（[UL] p.4）；其他 on guard 友方保留（其激活已被打断，不满足 on guard 结束条件）。打断动作若使被打断的敌方激活干员失能，按 [UL] p.3 由 `advanceTurn` 立即结束该激活并交接回合；若免费动作中 on guard 干员自己失能（Hot 自伤、被反击），被打断的敌方激活继续。打断后该敌方激活的后续动作不再开窗，但若敌方在 control range 内结束动作仍会使该阵营 on guard 干员失去 on guard（此时 `guardInterruptUsed` 已为 true）。
- **Point-blank shot**：判定条件为「on guard 干员处于任一敌方 control range 内」。此时 Shoot 条件放宽：目标必须是自身 control range 内的敌方（不必满足普通合法目标、Range、Conceal/cover、目标 control range 内无友方等条件），但仍需可见/存活/已部署（control range 本身含可见）。命中修正 `hitWorsen = 1` 作用于本次 Shoot 的全部攻击序列与 Hot 的生效 Hit（与 Injured 叠加）。该次打断后 `cannotRetaliate = true`，持续到被打断敌方激活结束（`advanceTurn` / TP 边界清除）；期间它作为 Fight 防守方时**不掷攻击骰、不参与 Strike/Block、不计 `weaponUses`**（[TW] p.7 未给出更多细则，口径记入 §12）。
- **与 Counteract 的交互**：仅做过 Guard 而未打断者仍可 counteract（[UL] p.8 FAQ）；`cannotCounteractThisTp` 者在 `hasEligibleCounteract` 与 `counteract` 闸门中被排除，下个 TP 开始重置。counteract 中可做 1AP 动作但不可 Guard；counteraction 中执行任何动作后 `onGuard = false`（FAQ：counteract 后不再 on guard）。counteraction 不是激活：其动作不打开 on guard 打断窗口。
- **Condensed Environment**（[TW] p.7「带 Blast、Torrent 和/或 x" Devastating 的武器同时获得 Lethal 5+」）的 Stage 5 实现口径见 §10.4。

### 10.4 Close Quarters · Hatchway / Hatchway Fight / Condensed Environment 实现口径（Stage 5，已实现）

状态字段（`src/engine/types.ts`）：`AccessPointFeature { id, kind: "hatchway" | "breach", accessPoint: { a, b }, status: "closed" | "open", sideWalls? }` 与 `GameState.accessPoints`（非 Close Quarters 对局为空数组）。关闭时 access point 线段（连同 hatch/breach wall）与 `sideWalls` 都按 Wall 处理：进入 `blockingWalls`（阻挡可见）并进入 `inCover` 的墙列表；打开时 access point 不再计入，仅 `sideWalls` 参与 cover/遮挡（Exposed，[TW] p.3–4）。按 [TW] p.3–4「Hatchways / Breach points begin the battle closed」，地图/夹具建档时应初始化为 `closed`。

几何口径（`src/engine/access.ts`；免费 PDF 未给出点/线精确量法，采用以下确定性口径）：
- 「access point 在 control range 内」= 基座边缘到 access point 线段的最短距离 ≤ `controlRangeIn`（不另做「到地形的 visible」判定）；
- 「基座贴着 access point」= 基座圆与 access point 线段相交或相切（容差 `1e-6`）；
- 「距 access point x" 内」= 基座边缘到线段的最短距离 ≤ x；
- 「另一侧」= 双方基座圆心严格位于 access point 所在直线的异侧（恰在线上不算任何一侧）。

- **Operate Hatch**（`operateHatch`，1AP，`actionsUsed` 记 `operate_hatch`）：仅能操作 `kind === "hatchway"`；自身不在任何敌方 control range 内；access point 在自身 control range 内；若已打开且 access point 在任一敌方 control range 内则不能关闭（[TW] p.3）；成功后切换 `closed`/`open`，确定、不掷骰。反制中允许做（1AP，不记 AP/动作台账、清除 `onGuard` 并结束反制）；正常激活后照常打开敌方 on guard 窗口。嵌入 Dash/Reposition 并用剩余移动距离的变体见 §10.7。
- **Hatchway Fight**（`hatchwayFight`，1AP，视为 Fight，[TW] p.7）：`kind: "hatchway_fight"`；不限制 order（Conceal 可用）；自身不在任何敌方 control range 内；自身基座须贴着某个 `status === "open"` 的 hatchway 或 breach point 的 access point；目标须为存活已部署敌方、基座距该 access point ≤ `hatchwayFightRangeIn`（2"）、且与自身位于 access point 直线异侧。成功后 `actionsUsed` 同时记 `hatchway_fight` 与 `fight`（与普通 Fight 共用「每次激活限一次」），`weaponsUsed` / `weaponUses` 与普通 Fight 相同；防守方 `cannotRetaliate` 时按 §10.3 不掷骰、不参与 Strike/Block、不计 `weaponUses`。「动作期间视为互在 control range 内」在引擎中无需额外站位改写（Fight 结算不依赖站位）。On Guard 免费动作支持 `kind: "hatchway_fight"`（需 `accessPointId`），约束同上；不扣 AP、不写 `actionsUsed` / `weaponsUsed`，Limited 次数照计，忽略 Heavy（§10.3）。
- **Condensed Environment**（[TW] p.7）：`RuleParams.condensedEnvironment`，默认 `false`；预置 `KT3_TOMB_WORLD_PARAMS` 将其打开。触发条件为武器带 Blast、Torrent 或带距离要求的 Devastating（`devastating.distanceIn !== undefined`）之一；生效 Lethal 阈值取「武器自身 Lethal 阈值」与 5 的较小值，无自带 Lethal 时为 5；不带距离要求的 Devastating 不触发。`rollAttackDice` 统一通过 `effectiveLethalThreshold` 取阈值，因此 Shoot 与 Fight（含 On Guard 免费动作）的攻击骰都生效。

### 10.5 Close Quarters · Breach 实现口径（Stage 6，已实现）

状态与参数（`src/engine/types.ts`、`src/engine/params.ts`）：`Operative.keywords: string[]`（数据卡词/关键词原文）、`breachAtReducedCost`（本次激活/反制是否以减费 AP 做过 Breach）、`AplPenalty { amount, activationsRemaining }[]`（`aplPenalties`）；动作 `breach(actorId, accessPointId, params, id)`，`ActionKind` 为 `breach`（在 `OPERATIVE_ACTIONS` 内，受每激活同一动作限一次约束）；参数 `RuleParams.breach { discountAp, minAp, effectOn, aplPenalty }`（默认 1 / 1 / 4 / 1，[TW] p.4）。`Action` 增加可选 `effectiveCost(state, params)`，`engine.actionCost` 统一解析；闸门（正常激活的 APL 判定与反制的 1AP 判定）、`commit` 扣费与回放步 `cost` 全部使用解析后的成本。

- **合法性**（`breach.canExecute`）：自身已部署且存活；`accessPointId` 存在、`kind === "breach"`、`status === "closed"`（hatchway 不能由 Breach 打开；已打开的 breach point 不能再执行，之后也不能关闭）；access point 在自身 control range 内（§10.4 几何口径）；不在任何敌方 control range 内（`enemiesInControlRange`，含可见性）。不限制 order（Conceal 也可执行），也没有「必须有目标」的要求。成功后 `accessPoints` 该点 `status = "open"`，不掷骰部分之外的额外随机数。
- **减费**（[TW] p.4，`weapons.ts` 的 `grantsBreachDiscount` / `hasBreachDiscountKeyword` / `weaponGrantsBreachDiscount`）：
  - 数据卡词：`keywords` 合并、转大写、非字母数字折成空格后，按整词/整短语匹配 `BREACH MARKER`、`GRENADIER`、`MINE`（`MINEFIELD`、`MINES` 不命中；`BREACH` 与 `MARKER` 相邻词可命中短语）。
  - 武器：该干员数据卡上任一武器带 `piercing` 且 `x === 2`，或带 `piercing_crits` 且 `x === 2`；但**该武器**同时带 `blast` 或 `torrent` 时被排除。多件武器逐一判断（一件被排除不影响另一件）；只看数据卡是否拥有规则，不因 Limited 耗尽而失效。
  - 符合条件且未受下述互斥限制时，实际费用为 `min(base, max(minAp, base - discountAp))`（默认 2 → 1，最低 1）；否则为原价（默认 2）。
- **与 Charge / Shoot 的互斥**：判断「同一次激活/反制中做过 Charge 或 Shoot」时，正常激活看 `actionsUsed` 是否含 `charge` 或 `shoot`（Guard 在 `payCost` 同时记 `guard` 与 `shoot`，故做过 Guard 也按做过 Shoot 处理）；反制中 `actionsUsed` 可能保留上一段激活的旧台账，因反制只允许一个动作，`effectiveCost` 在 `state.counteracting` 时忽略旧台账。反之，若本次以减费 AP 完成 Breach（`payCost` 在解析成本小于静态成本时置 `breachAtReducedCost = true`），则 `charge` / `shoot` / `guard` 的 `canExecute` 返回 false，直到 `endActivation`、新的 `setOrder`（新激活）、`counteract`（新反制）或下一 TP Ready step（`chooseInitiative`）重置该标记。反制中若解析成本为 1AP 可执行 Breach（反制闸门要求解析后 `cost.ap === 1`）：不扣 AP、不写 `actionsUsed`、不掷骰以外改变免费口径，并按 §10.3 清除 `onGuard`、置 `counteractedThisTp`、自动结束反制；解析成本为 2AP 时被反制闸门拒绝。
- **效果**（[TW] p.4）：
  - 受影响名单在开门前按当前状态确定：除执行者外、已部署且存活、圆心严格位于 access point 所在直线异侧（`isOnOtherSideOfAccessPoint`；恰在线上不算任一侧）、且 access point 在其 control range 内（`isAccessPointInControlRange`，§10.4 几何口径，不另判「到地形的 visible」）。按 [TW] p.4 原文「each operative」包含**友方**干员（并非仅敌方）。
  - 名单按干员 `id` 升序排序（确定性口径，规则未指定顺序），每名各掷恰好 1D6（`stateDiceRoller`，`rngDraws` = 受影响人数，即使掷点未达阈值也消耗）。
  - 骰点 ≥ `effectOn`（4+）：对该干员施加 `aplPenalty`（1）点 APL 减少（`applyAplPenalty`）并造成 `ceil(骰点 / 2)` 伤害（`applyDamage`：4→2、5→3、6→3）；< 4 无效果。全部结算后统一 `removeIncapacitated`，因伤害失能者移出 `operatives` 并记入 `casualties`。
- **临时 APL 减少与期限**：`AplPenalty` 的 `activationsRemaining` 与 Stun 同口径——在目标自己的激活中施加记 2（本次与下次激活都生效，[UL] p.8），否则记 1（到其下一次激活结束）；由 `expireAplPenaltiesOnActivationEnd` 只在 `endActivation` 时递减，反制结束、`advanceTurn`、TP 切换均不递减。`effectiveApl = max(0, aplBase - (Stun 时 1) - ΣaplPenalties)`：Stun 与 Breach 减益叠加，多次 Breach 减益也相加（免费件未给不叠加说明，采用此叠加口径）；`aplRemaining` 下限 0，APL 被中途调低后若已超支则保留已花费数且不能再花 AP（[UL] p.8）。Breach 的目标不可能正处于自己的激活中（同一时刻仅执行者在激活/反制），因此实际由 Breach 施加时恒记 1。

### 10.6 Close Quarters · Teleport pad 实现口径（Stage 7，已实现）

状态与参数（`src/engine/types.ts`、`src/engine/params.ts`）：`TeleportPadFeature { id, position, radiusIn }` 与 `GameState.teleportPads`（非 Tomb World 对局为空数组）；`Operative.teleportedThisActivation`（本次激活/反制是否已传送过）；`RuleParams.teleportPad { fromTp, clearanceIn }`（默认 2 / 2，[TW] p.5）。纯几何与传送计划在 `src/engine/teleport.ts`；三个移动动作（`reposition` / `fallBack` / `charge`）增加可选 `opts.teleport?: boolean`（`MoveActionOptions`），`to` 位置参数在传送变体中仅为 API 兼容而被忽略。`Dash` 不提供传送变体（[TW] p.5 只列 Charge / Fall Back / Reposition）。

几何口径（免费 PDF 未给出 pad 精确尺寸/轮廓，采用以下确定性近似）：

- pad = 圆形占地 `{ position, radiusIn }`；
- 「on the pad」= 干员基座圆心距 pad 圆心 ≤ `radiusIn`（容差 `1e-9`）；
- 「base touching the pad」= 基座圆心距 pad 圆心 ≤ `radiusIn + baseRadius`（容差 `1e-6`）；
- 「另一 pad」= 恰好存在两个 pad 时，排除当前所在 pad 的那一个；pad 数组顺序不影响结果；干员同时落在两个重叠 pad 上视为非法。

规则实现：

- **独占**：`teleportPadSpaceAvailable` 要求普通移动/Charge/Fall Back/Reposition 落点与 `deploy` 落点若落在 pad 上，该 pad 不能已有其他已部署且存活干员；发动传送时 `planTeleport` 同样拒绝出发 pad 或目标 pad 原始状态已有多名存活干员的非法状态。目标 pad 上已有恰好一名干员时不是占用冲突，而是触发互换。
- **Control range 联动**（`teleportPadControlRangeLink`，接入 `engine.inControlRange` 首位判定）：任一 pad 上，若一方基座 touching pad、另一枚 on pad，则双方视为互在 control range 内——不看 1" 距离与可见性，并因此影响 `enemiesInControlRange` 及其所有动作条件（含传送后的终点判定）。双方都只是 touching 而无人 on pad 时不触发。
- **传送时机与限次**：`planTeleport` 要求 `state.tp >= teleportPad.fromTp`（默认第 2 TP 起）、执行者已部署且存活、`teleportedThisActivation === false`、恰好两个 pad、执行者 on pad。成功后 `withTeleportApplied` 将执行者位置改为目标：
  - 目标 pad 无人：set up 在目标 pad 圆心 `position`（仍需不与任何其他干员基座重叠，否则计划拒绝）；
  - 目标 pad 有一名干员（友方或敌方）：两者精确互换位置（「swap them around」；敌方由其控制方摆放，引擎用确定性换位，不另掷骰/不询问）；被换者 `teleportedThisActivation` 不变、`onGuard = false`（按 set up 结束 on guard）；
  - 执行者 `teleportedThisActivation = true`。该标记在 `endActivation`、新激活 `setOrder`、新反制 `counteract`（先清旧标记）、新 TP 开始（`enterTurningPoint` / `endTurningPoint`）与 `chooseInitiative` 的 Ready step 清零。
- **动作变体仍须满足的其他要求**：传送不按移动距离判定、不做普通移动；失败时 `canExecute` 返回 false 且 `apply` 不会发生（不改状态、不扣 AP）：
  - `reposition`：起始不在敌方 control range 内；传送后的最终站位（含互换后敌方新位置）仍不在敌方 control range 内；1AP。
  - `fallBack`：起始须有敌方在自身 control range 内；传送后的最终站位仍不在敌方 control range 内；2AP；反制中 2AP 被 `activationGate` 以「反制只能做 1AP 动作」拒绝。
  - `charge`：Engage（Conceal 不可）、未 `breachAtReducedCost`、未因 Heavy 等被阻止、动作互斥照旧；起始不在敌方 control range 内；传送后的最终站位必须处于至少一名敌方 control range 内（含互换后的站位与 pad control-range 联动）；1AP。
  - 三个动作之间的「同一次激活内互斥」、`actionsUsed` 记录、反制中免费且不写激活台账、`commit` 结算后清除执行者 on guard 与正常 on guard 打断窗口流程均沿用原有路径；传送不掷骰（`rngDraws = 0`）。反制中做 1AP Reposition/Charge 传送同样不扣 AP、不写 `actionsUsed`。
- **不宣称规则事实的近似**：见 §12「Teleport pad 尚未接入的系统」。

### 10.7 Close Quarters · Operate Hatch 嵌入 Dash/Reposition 实现口径（Stage 8，已实现）

依据 [TW] p.3：「An operative can perform this action during the Dash or Reposition action, and any remaining move distance can be used after it does so.」；[UL] p.6 / p.9 问答：打断导致移动中受伤不缩短本动作的移动额度；「after an action」可在复合的双动作中触发；规则变化 Move 不改变剩余移动距离（推广为额度在移动动作开始时锁定）。

状态与 API（`src/engine/types.ts`、`src/engine/actions.ts`、`src/engine/engine.ts`）：`ActionKind` 增加 `finish_move`（**不属于** `OPERATIVE_ACTIONS`，0AP、不写 `actionsUsed`、不触发 Heavy 移动台账）；`GameState.pendingMove: PendingMoveState | null`，形如 `{ actorId, kind: "dash" | "reposition", allowanceIn, movedIn }`；`Action.includesActions?: readonly ActionKind[]`（本阶段仅 `["operate_hatch"]`）；`RepositionActionOptions` 增加 `hatch?: { accessPointId, waypoint }`，`reposition` / `dash` 接受 `opts.hatch`；`finishMove(actorId, to)` 结算剩余移动。`opts.teleport` 与 `opts.hatch` 互斥，同时给出时整个动作非法。

规则实现：

- **成本与台账**：嵌入变体合计 2AP（Dash/Reposition 自身 AP + Operate Hatch 1AP），`apply` 移到 `waypoint` 并切换 hatchway 状态后置 `pendingMove`；`payCost` 照常扣 2AP，`actionsUsed` 同时记移动动作与 `operate_hatch`，因此「同一动作每次激活限一次」及 `repeatExceptions` 均作用于两者；`to` 在嵌入变体中被忽略。反制中拒绝（2AP 超出反制 1AP 上限，且 `canExecute` 也显式返回 false）。
- **第一段合法性**：起点满足原 Dash/Reposition 全部条件（不在敌方 control range 内、Heavy、与 Charge / Fall Back 互斥、order 等）；`waypoint` 距起点不超过本动作总移动额度（Dash 取 `min(生效 Move, dashCapIn)`，Reposition 取生效 Move）；`waypoint` 落点合法（不与任何基座重叠、不侵占已占用 teleport pad、不在敌方 control range 内）；且站在 `waypoint` 上满足 Operate Hatch 全部条件（`kind === "hatchway"`、access point 在自身 control range 内、自身不在敌方 control range 内、已打开的 hatchway 其 access point 不在敌方 control range 内）。
- **剩余移动与 `finishMove`**：总移动额度在移动动作开始时锁定；`finishMove` 仅在 `pendingMove.actorId === actorId`、该干员是正常激活中的当前干员、非反制、Firefight 子阶段时合法；终点距 `waypoint` ≤ `allowanceIn - movedIn`（容差 `1e-9`，可为 0，即放弃剩余移动），并按当前状态重新检查落点合法（基座、pad 占用、敌方 control range）；成功后清除 `pendingMove`。总距离按「起点 → waypoint → 终点」分段累计，不是起点到终点的直线距离。
- **流程与打断**：存在 `pendingMove` 时 `activationGate` 仅放行 `finish_move`，以及 on guard 窗口内该窗口允许的 `on_guard_interrupt` / `skip_guard`；其余动作（含 `end_activation`、Shoot、再次移动、花 CP）全部被拒且状态不变。第一段结算后按普通激活动作打开敌方 on guard 窗口；`finishMove` 完成后再调用 `openGuardWindowAfterAction`（放弃窗口不消耗限次，沿用 §10.3 口径）。打断中受伤不改写已锁定的 `allowanceIn` / `movedIn`；打断使执行者失能则 `advanceTurn` 清除 `pendingMove` 并交接。`endActivation`、`counteract`、`setOrder`、`chooseInitiative` Ready step、`enterTurningPoint` / `endTurningPoint` / `advanceTurn` 均防御性清空 `pendingMove`。
- **口径与近似**：规则未定义移动途中路点的路径距离模型，沿用引擎现有的全图直线距离口径；一次嵌入对应「1 次 Dash/Reposition + 1 次 Operate Hatch + 用 `finishMove` 走完剩余移动」，不细分途中多次暂停（同一次激活也不能重复 Operate Hatch）。相关近似见 §12。

## 11. Universal Equipment（[UE] 7 页）

- **1x Comms Device**：战前设在己方 territory；友方控制它时，其 SUPPORT 规则里对友方的距离要求 +3"；不能享用对方 Comms Device [UE] p.1
- **1x Mines**：战前设在己方 territory 且距其他 marker、access point、Accessible terrain >2"；首次进入任一干员 control range 时移除，对该干员造成 D3+3 伤害 [UE] p.1, p.6
- **1x Ammo Cache**：战前设在己方 territory；友方可用 **AMMO RESUPPLY 0AP**（任务动作）：控制己方 ammo cache，本 TP 用掉它，直到下个 TP 开始该干员用数据卡武器射击时可重掷一颗攻击骰；敌方 control range 内、非己方 marker 或本 TP 已用过则不能做 [UE] p.1
- **1x Razor Wire**：Exposed + Obstructing；战前设在己方 territory、地面、距其他 equipment terrain/access point/Accessible terrain >2"；cross over 它且在其 1" 内时距离 +1" [UE] p.1, p.6
- **Utility Grenades**：选 2 枚（2 smoke / 2 stun / 1+1），每次选择对应一个 unique action，全队全场总次数等于选择数；**Stun Grenade 1AP**（可见 6" 内一名敌方及其 1" 内所有干员做 stun test：掷 D6，3+（若对施放者而言是合法目标则 2+）则其下次激活结束前 APL −1；敌方 control range 内或次数用尽不能做）[UE] p.2–4
- **Explosive Grenades**：选 2 枚（2 frag / 2 krak / 1+1），对应远程武器全队全场使用次数等于选择数：Frag grenade 4/4+/2/4 Range 6", Blast 2", Saturate；Krak grenade 4/4+/4/5 Range 6", Piercing 1, Saturate [UE] p.2
- **2x Light Barricades**：Light（脚 Insignificant + Exposed）；战前设在己方 territory、地面、距其他 equipment terrain/access point/Accessible terrain >2" [UE] p.2, p.6
- **1x Heavy Barricade**：Heavy；战前设在己方 drop zone 4" 内、地面、距其他 equipment terrain/access point/Accessible terrain >2" [UE] p.2, p.6
- **2x Ladders**：Insignificant + Exposed；战前设在己方 territory、靠在 ≥2" 高的地形上、距其他 equipment terrain >2"、距门与 access point >1"；攀爬所靠地形时若整次攀爬 ladder 都在 control range 内，垂直距离按 1"（可穿行 ladder 但不能停在上面）[UE] p.2, p.6
- **1x Portable Barricade**：Light + Protective + Portable（脚 Insignificant + Exposed）；战前设在己方 territory、地面、距其他 equipment terrain/access point/Accessible terrain >2"；处于其 cover 时 Save +1（上限 2+）；连接内侧者可做 **MOVE WITH BARRICADE 1AP**（视为 Reposition，移动上限 Move−2" 且不能 climb/drop/jump/重摆规则；移动前移除，移动后重放，若 2" 限制内放不下则不再放）[UE] p.3–4, p.6
- **Utility Smoke Grenade 1AP**：在 6" 内可见处或可见 Vantage 地形上放 Smoke marker；烟区水平 1"、垂直无限（不含下方）；烟区内干员对 >2" 外干员互为 obscured；射击烟区内敌方时 Piercing 2 / Piercing Crits 2 降为 1（除非双方 ≤2"）；下次 Strategy phase 的 Ready step 掷 1D3，在等于该结果的激活数完成后或 TP 结束时移除 [UE] p.4, p.6
- **Breaching Charge**：每场战斗一次，友方做 Breach 时可少花 1AP（最低 1AP），如同数据卡有 'breach marker' [UE] p.3, p.6

## 12. 待办与来源缺口

| 项 | 状态 |
|---|---|
| 任务包 objective 定义、VP 计分、部署区坐标、任务地图 | 本地 [KA]（6 页）与 [TW]（9 页）只有地形/特殊规则页；但官方下载页（`POST /api/search/downloads/`，`gameSystem: "kill-team"`）列有 16 份 Mission Packs，可直接下载官方 PDF。Stage 20（§24）建立任务包数据模型 `MissionDefinition` 与校验/注册表/开局入口 `createMissionGame`；Stage 28（§32）从官方 **Hivestorm The Great Gun Fires**（[HG] p.1–2）抽取并登记真实规则数据（VP 两条条件、Mission action、每 TP 规则、setup 规则），并把 `settleTurningPointVp` 接成数据驱动结算。**仍缺**：官方 2 页任务 PDF 不含任务地图 / objective marker 数量与坐标 / 部署区多边形，且引用的 `Transmission crit op` 与 `game sequence` 在付费 `Team Core Book`；因此生产 `MISSION_REGISTRY` 仍为空、不编造坐标（合成任务包回归见 `tests/m9Mission.test.ts`、`tests/m9HivestormMission.test.ts`） |
| CP 是否有上限 | Lite Rules 与 Update Log 均无，**需完整核心规则书（付费），无法从免费件核实**；暂按无上限实现并标注 |
| 完整核心规则书的地形/Visible/Cover 细则 | 免费件只有零散定义；现有引擎的 `cover.lightRatio/heavyRatio` 是工程近似阈值，待用真实地形校准 |
| 基座直径 / baseRadius | 官方套件尺寸表未读，测试夹具用 1" 占位 |
| Hivestorm 任务包 | 旧记录「官方资源返回 403」已过时：2026-12 可经 `https://assets.warhammer-community.com/rules-downloads/kill-team/mission-packs/hivestorm-mission/killteam_missionpacks_hivestorm_eng_07.10.24.pdf` 下载到本地（gitignored）。2 页 PDF 的 p.2 规则已抽取/登记（§32）；**不含**任务地图、objective marker 数量/坐标、部署区多边形，p.1 引用的 `Transmission crit op` 与 `game sequence` 在付费 Team Core Book，仍为缺口 |
| 完整 Legionaries 点数与点数上限 | 本批 [LG] 未印点数，官方点数与点数上限需另找官方来源；军表模型只原样保留 `.ros` 声明的非负 `points`（可空），不推算点数、不校验点数上限（§13） |
| `.rosz` 与 `.ros` 支持子集 | Stage 9 只支持未压缩 `.ros` XML、Legionaries 单 force 子集；Stage 22（§26）新增 `.rosz`（ZIP）**只读**导入 `src/data/rosz.ts`（`importRosz` / `readZipEntries`，无第三方依赖：自读 ZIP 中央目录，支持 STORED/DEFLATE、拒绝 ZIP64/加密/路径穿越，归档内必须恰好 1 个 `.ros`）。只识别干员 selection、数据卡装备选项与 Mark of Chaos，未知干员/装备/Mark、重复选项与畸形 XML 一律拒绝（不静默忽略），BattleScribe 其它元数据忽略；Stage 36（§41）补 `.rosz` 导出 `exportRosz` / `writeZipEntries`（固定 DOS 时间戳确定性输出、CRC32、拒绝目录条目/超限/重复名），往返保留编成与声明点数（§13、§26、§41） |
| 官方胜利条件、平局与全灭规则 | 本地可核实免费 PDF（[LR] p.1–3、[UL]、[LG]、[TW]）只写「一局 4 个 TP（除非任务包另有说明）」与「胜负由任务包决定」，**没有通用终局胜负/平局/全灭规则，也没有无任务模式的官方胜负条款**。Stage 10 的 `BattleResult` / `computeBattleResult` 只是显式标注 `basis: "vp_comparison"` 的工程表示（高 VP 胜、相等平局；开放对战 0–0 平局），不宣称是官方规则；任务包胜利条件接入时替换此口径（§14） |
| 无任务开放对战与 VP 结算 | [LR] p.1 允许无任务开局；`mode: "open_play"` 没有 objectives/terrain，`choose_drop_zone` 选边生成 3" 部署区；每 TP 结束（含 TP4→game_end）调用 `settleTurningPointVp`，开放对战不结算任何 VP（恒 0–0）；TP4 结束进入 `game_end` 时 `result` 按 §14 口径记为平局。Stage 28（§32）起带 `rules` 的任务模式按数据条件结算 VP；任务地图/objective 坐标/控制判定仍缺官方数据、不臆造（§13、§14、§32） |
| 任务模式 VP 结算钩子 | Stage 28（§32）起 `MissionDefinition.rules` 可带官方规则数据；`createMissionGame` 只把运行时子集 `{vpFromTp, vpRules}` 放进 `GameState.missionRules`（仅 mission 且带 rules 时写该键，旧状态哈希不变）。`settleTurningPointVp` 从 `vpFromTp` 起按 `vpRules` 顺序结算 transmitting objective 条件（Hivestorm [HG] p.2：任意 transmitting +1VP、multi 严格多于敌方 +1VP，可叠加）并 `addVp` 入账审计；进入下个 TP 时清 `transmitting`。**仍缺**：`ObjectiveState.controller` 与 `transmitting` 没有引擎动作写入路径（INITIATE TRANSMISSION 动作、objective 控制判定口径未实现，后者需核心规则书；§12、§13、§14、§32） |
| 快照与重放边界 | Stage 10 快照保存 `GameState` + `ReplayLog`（带 `stateHash` / `replayHash`）并验证版本、种子与累计 `rngDraws` 一致；Stage 11（§15）补齐 `ReplayStep.action`（`ActionSpec`）与 `replayGame` / `createReplaySession`（整段与单步重放、逐步核对 phase/cost/rngDraws）；Stage 21（§25）补齐 `unique`（数据卡专属动作）的通用重建工厂与 `ReplayOptions.uniqueAbilities`（生产能力注册表为空）。仍缺：快照导入只校验载荷形状与步骤头，未在导入时重放全量动作；`unique` 能力定义不随对局存盘 |
| 战报统计边界 | Stage 11（§15）战报输出 CP 消耗曲线（来自 `cpLedger` 逐 TP 聚合）、objective 控制时长（聚合 `ObjectiveState.controlledTps`，任务控制判定未接入）、终局结果、失能名单与每枚干员存活回合数（提供回放日志时按 TP 边界重放统计）。Stage 18（§22）补齐**双方伤害输出**（经可选 `DamageObserver` 在重放期间统计实际扣伤，区分对敌输出/承伤、友军误伤与 Hot 自伤；`GameState` 仍不存战斗流水，无回放时 `damageSource = "unavailable"`）并修复中途 `initial` 的 `survivedTps`（以 `completedTps(initial)` 为基数）；Stage 19（§23）把战报刷新、只读逐步回放查看与快照导入导出接入界面（右侧栏复盘面板）。仍缺：实时 `commit` 不落伤害流水；overkill 名义伤害与非伤害效果未统计 |
| Legionaries 阵营规则/专属规则尚未接入引擎 | Stage 55（§60）起 Marks of Chaos 的 KHORNE / TZEENTCH / SLAANESH / UNDIVIDED 四条静态被动已接入；Stage 56（§61）补齐 NURGLE Disgusting Vigour（五条被动全部接入）；Infernal Pact 与 Mutability 的 WARRIOR 关键词锁仍待接入（Stage 57）；Astartes 的重复 Shoot/Fight 与无视 order 反制因「每次激活至少一次 Shoot 必须用 bolt pistol/boltgun/tainted bolt pistol」未校验而暂不启用（`repeatExceptions` 为空、`counteractAnyOrder=false`）；数据卡专属能力/专属动作、其余 ploys、装备与 Anointed「Unleash Daemon」未接入（§13） |
| Stun 重复施加是否叠加 | 免费件只写了单次 Stun 的效果，未写叠加；当前按非叠加（`stunTurns` 取 max）、APL 最低 0 实现（§7.4） |
| 距离型 Devastating 的可见性观察点 | [LR] p.3 原文只写 "visible to and within that distance of it"；当前固定读作以武器使用者为观察点，并排除使用者自身（§7.4） |
| Close Quarters 已实现部分 | Guard / On Guard / point-blank（§10.3）；Hatchway/Breach point 开闭地形状态、Operate Hatch 单动作与嵌入 Dash/Reposition、Hatchway Fight、Condensed Environment（§10.4、§10.7）；Breach 动作、减费条件与 APL 减益（§10.5）；Teleport pad 独占、control range 联动、传送/互换与限次（§10.6） |
| Close Quarters 其余规则尚未建模 | Wall 最短路径距离与斜向网格、Room 判定、Anointed「Unleash Daemon」对 Breach/Operate Hatch 的任务动作例外均未接入 |
| Operate Hatch 嵌入移动口径 | 规则允许在 Dash/Reposition 中执行并继续用剩余移动距离；当前实现：合计 2AP、`pendingMove` 锁定总移动额度、沿全图直线按「起点→waypoint→终点」累计（无墙路径/斜向网格）、`finish_move` 0AP 且不在 `actionsUsed` 中、反制中拒绝（§10.7） |
| Teleport pad 尚未接入的系统 | 免费 PDF 只给行为、未给 pad 精确尺寸/形状，采用圆形 `{position, radiusIn}` 与「基座圆心 on pad / 基座圆与 pad 圆相交或相切」口径（§10.6）；Exposed + Insignificant + Vantage 标签未接入 visibility/cover/vantage；「在 pad 上时不能触碰 killzone floor」无地面/区域划分可建模；equipment terrain 距 pad 2" 的限制仅存 `teleportPad.clearanceIn` 参数，待装备布置系统接入；传送落点圆心与「敌方换位由控制方决定」均为确定性引擎口径 |
| Breach 相关装备与例外尚未建模 | Breaching Charge（[UE] p.3, p.6：每场一次，友方做 Breach 少花 1AP 最低 1AP，如同有 'breach marker'）未接入装备系统；Breach 减费只读数据卡 `keywords` 与武器自带规则 |
| Breach 效果与减益口径 | 目标筛选含友方、按 `id` 升序各掷 1D6；APL 减益与 Stun 叠加、多次 Breach 相加；细节见 §10.5（免费 PDF 未给出更细的顺序或叠加说明） |
| Access point 几何近似 | 「access point 在 control range 内」只按基座边缘到线段距离判定，未另判「到地形的 visible」；关闭的 hatchway/breach point 合并为单条 access point 墙段建模，未单独建模 hatch/breach wall 高度与 sideWalls 的必填地图数据（§10.4） |
| Killzone: Armageddon 尚未建模 | Bunker / Garrisoning / Searchlight / Bunker Fight、Large/Small ruin 的 Barred / Accessible 等特殊地形规则未接入；仅记录于 §10.1 |
| Point-blank 后「cannot retaliate」的引擎口径 | [TW] p.7 只写不能 retaliate；当前实现为：作为 Fight 防守方时不掷攻击骰、不参与 Strike/Block、不计 `weaponUses`（§10.3） |
| On Guard 打断窗口与放弃、重试 | 规则只写「once during each enemy activation」；当前实现：放弃窗口不消耗该次机会，后续每个敌方动作后均可再次开窗；只有实际打断才消耗并置 `guardInterruptUsed`（§10.3） |
| On Guard 对敌方 counteraction 的处理 | Counteraction 不是 activation；当前实现：`counteracting` 中的敌方动作不打开 on guard 打断窗口，也不触发「敌方在 control range 内结束动作」的 on guard 结束（§10.3） |
| On Guard 免费动作与 Heavy / weaponsUsed | 免费 Shoot/Fight 不属于该干员的激活或反制，当前实现：不受 Heavy 限制、不写 `weaponsUsed`、不耗 AP/`actionsUsed`；Limited 仍计 `weaponUses`（§10.3） |
| M4/M5 AI 观测、效用评分、行为树与 LLM 意图口径 | Stage 12（§16）实现 `Observation`（敌方视图不含 order/隐藏台账/骰点，随机种子只给不可逆承诺哈希）、候选动作枚举与确定性效用评分；Stage 13（§17）补齐行为树（setup/部署/策略流程，Firefight 仍走效用评分）、可插拔 LLM 提供商/备选链、脱敏战况摘要与意图权重解析，每个 TP 开场至多调用一次 LLM 并把生效权重写入 `ReplayLog.llmWeights`，非法 JSON/超时/空串重试一次（或直接超时）后回退默认权重且 `llmLog` 标 `fallback`；Stage 23（§27）接入 `updateOrderBelief` 公开历史信念更新（Engage 专属动作线索，工程启发式）并用 P(engage) 缩放暴露评分；Stage 24（§28）补 LLM 提供商配置/密钥台账/连通性测试领域层，Stage 25（§29）接上服务端 SQLite 台账、本地 AES-256-GCM 密钥加密、5 条 `/api/llm/*` 路由与 `/llm` 设置页 UI，Stage 26（§30）把已存配置接到 `runAiGameAsync`（按 `llm_assignment` 组备用链 + `POST /api/llm/ai-game` 服务端自演 + 设置页就绪度与自演按钮）；Stage 27（§31）在 2D 棋盘界面加「AI 推演一步 / 自动推演到终局」面板（只选动作，提交仍走 Action 单入口，不带 LLM）。**缺口与边界**：开放对战 `objectives` 为空所以 objective 项恒 0；无 ploy 数据，不枚举 `spend_cp` / `strategic_gambit`（策略阶段固定 `pass_gambit`），无 `unique` 候选、无 Torrent 次要目标组合、传送不给目标 pad 选择；§4 指出桌面上 order 标记公开，但 v4 §4.5 与 M5 验收要求 Observation 不含敌方 order，AI 侧按保守观测处理（先验 + 公开历史信念分布，不读真实 order）；效用与 LLM 意图/权重都是工程启发式（不是官方规则），LLM 不裁决规则、不改状态；KT3 无独立 scout 阶段，v4 的「部署与侦察」映射为部署选边/落点与 Strategy 流程（§17） |
| 多队伍数据驱动与任务包模型（M9 持续项） | Stage 16（§20）引入通用 `TeamDefinition` / `TeamRegistry` 与定义完整性校验，`validateRoster` / `rosterToOperatives` / `createOpenPlayGame` 改为按注册表解析队伍（`teams` 可覆盖），并用合成的**测试专用**队伍验证「加队伍不改引擎、完整对局可重放、冻结旧回放不破」。Stage 17（§21）将 30×22″ 棋盘边界校验统一到引擎层 `src/engine/board.ts`（`pointOnBoard` / `circleFitsOnBoard`），移动/部署/传送与界面预览共用同一口径，旧回放冻结回归仍通过。当前生产注册表仍只有 Legionaries（本地官方 PDF 无第二支队伍数据，不编造）；`.ros` 导入导出仍只支持 Legionaries 单 force；任务包 objective/VP/部署区/任务图数据结构仍缺官方案例（§12 第 1 行/§13.4 不变）；知识库采纳结果仍需人工落到编译期数据，未自动改写引擎。**Stage 40（§45）更新**：已通过官方下载渠道取得 Angels of Death 在线规则 PDF 并注册为第二支生产队伍（`angels_of_death`，9 张数据卡/22 条武器/15 个装备选项/编成组合），`TEAM_REGISTRY` 现有两支队伍；Astartes/Chapter Tactics/ploys/专属能力仍未接入引擎；`.ros` 导入导出仍只支持 Legionaries 单 force；任务包地图坐标仍缺（ Approved Ops 2026 等 PDF 已下载并抽取核对，无文本可抽取坐标） |

## 13. 无任务开放对战与 Legionaries 军表/`.ros` 实现口径（Stage 9，已实现）

依据：[LR] p.1「A game is normally played with a mission from a mission pack, but you can play without one to learn the basic mechanics of the game」以及部署区/部署顺序/TP 流程；[LG] p.1–4、p.14 的数据卡、Marks of Chaos 与军表编成列表；`.ros` / `.rosz` 为 BattleScribe 军表格式（v4 §8.2 只规定「XML 与建表层交叉校验」，未给本仓库离线数据）。因本地免费 [KA]/[TW] 只有地形规则、没有任务 objective / VP 计分 / 部署区坐标 / 任务地图（§12），本阶段按 [LR] p.1 实现**无任务开放对战**作为 M2 的首个可玩切片；任务模式仅保留 `mode: "mission"` 字段与 VP 结算钩子，不编造任何任务数据。

### 13.1 数据卡与军表模型（`src/data/legionaries.ts`、`src/data/roster.ts`）

- **数据卡**：`LEGIONARY_DATASHEETS` 收录 [LG] p.1–3 全部 10 种干员（ASPIRING CHAMPION、CHOSEN、ANOINTED、BALEFIRE ACOLYTE、BUTCHER、GUNNER、HEAVY GUNNER、ICON BEARER、SHRIVETALON、WARRIOR）。属性原样取自数据卡：全员 APL 3、MOVE 6"、SAVE 3+；Leader（ASPIRING CHAMPION / CHOSEN）WOUNDS 15，其余 14；关键词与专属能力名按卡面记录（`abilities` 只是标识，未接入引擎）。
- **武器档案**：`LEGIONARY_WEAPONS` 共 28 条档案，逐条匹配 [LG] p.1–3 的 NAME / ATK / HIT / DMG / WR；多档案武器拆成单档案 `Weapon`（Plasma pistol → standard / supercharge；Plasma gun → standard / supercharge；Heavy bolter → focused / sweeping；Missile launcher → frag / krak；Reaper chaincannon → focused / sweeping）。`LEGIONARY_WEAPON_OPTIONS` 是编成列表里的装备选项（23 项），每项带入其全部档案；例如 `plasma_gun` 同时带入 standard 与 supercharge 两件武器。武器规则形状沿用 `WeaponRule`，未新增规则类型。
- **军表编成校验**（`validateRoster` / `assertValidRoster`）：恰好 6 名干员 = 1 名 Leader（ASPIRING CHAMPION 或 CHOSEN）+ 5 名；除 WARRIOR 外每种角色最多 1 名（[LG] p.14）；每名干员必须选 1 个合法 Mark of Chaos（KHORNE / NURGLE / SLAANESH / TZEENTCH / UNDIVIDED），BALEFIRE ACOLYTE 不能选 KHORNE（[LG] p.4）；装备组合必须是该角色 `allowedLoadouts` 之一（忽略顺序、按数据卡顺序规范化，缺项/多项/重复均拒绝）；军表内干员 `id` 不得重复且非空；`team` 仅支持 `"legionaries"`。`points` 为 `number | null`：官方点数不在 [LG] 免费件中，模型只携带 `.ros` 声明的非负有限点数，**不做点数上限校验**，也不以点数为编成依据。
- **转换到引擎**（`rosterToOperatives` / `rosterOperativeToEngine`）：属性映射为 `aplBase/moveIn/save/woundsMax/woundsCurrent`；武器全部档案克隆带入（互不共享对象）；Mark 追加到 `keywords`（`[...数据卡关键词, mark]`）；未部署干员初始 `deployed=false`、`position={-100,-100}`（棋盘外占位，不参与几何判定）、`order=null`、`activationState="ready"`；`repeatExceptions` 为空集、`counteractAnyOrder=false`——Legionaries 的 Astartes 与各 Mark 被动效果**本阶段不启用**（Astartes 的「每次激活至少一次 Shoot 必须用 bolt pistol / boltgun / tainted bolt pistol」限制尚未在引擎校验，避免先给出错误的重复/无视 order 能力；§12）。`baseRadiusIn` 默认 1" 占位（官方套件基座尺寸未读，§12）。

### 13.2 `.ros` 导入导出口径（`src/data/ros.ts`）

- **范围**：仅支持未压缩的 BattleScribe `.ros`（XML）与 Legionaries 单 force 子集；`.rosz`（ZIP 头 `PK`）以及含 NUL 的二进制内容直接抛 `RosImportError`（提示先解压），本阶段不实现 ZIP。XML 解析器为本项目无依赖实现：支持 XML 声明、注释、处理指令、DOCTYPE 跳过、CDATA、自闭合标签、单/双引号属性、命名实体与十进制/十六进制数字实体；拒绝未闭合/不匹配标签、重复属性、非法实体、根后多余内容、空文档等畸形 XML。
- **识别口径**：根必须为 `<roster>`，必须恰好有 1 个 `<force>`，其 `<selections>` 下每个 `<selection>` 是一名干员。干员名按 [LG] 数据卡名映射，大小写、空白与标点不敏感，接受 `Legionary <名>` 或去掉 `Legionary` 前缀的 `<名>`（如 `Legionary Aspiring Champion` / `ASPIRING CHAMPION`）；每名干员的直接子 selection 必须是该角色的数据卡装备选项名（大小写/空白/连字符等不敏感，如 `Plasma pistol` / `plasma_pistol`）与恰好一个 Mark of Chaos（接受 `KHORNE`、`Mark of Chaos: KHORNE` 等，名称中只能出现 1 个 Mark 词与 `MARK/OF/CHAOS` 其余词）。未知干员、未知/不属于该角色的装备选项、未知 Mark、重复装备、多个 Mark、缺少 Mark、缺 `name` 属性、重复干员 `id` 一律拒绝（不静默丢弃）。干员 selection 缺省 `id` 时生成 `op-<序号>`（从 1 起并避让已有 id）；其余 BattleScribe 元数据（`entryId`、`categoryLinks`、`profiles`、`rules`、`costs` 以外的属性等）忽略。
- **点数**：优先读取 roster 层 `<costs>` 中 `name` 为 `pts` / `pt` / `points`（不区分大小写）的 `<cost value>` 之和；roster 层无有效点数（含只有空 `<costs/>`）时回退读取 force 层 `<costs>`；均无则 `points=null`。出现同名点数但 `value` 缺失/非数字/负数时抛 `RosImportError`；其它 `cost` 名称忽略。导出 `points=null` 写空 `<costs/>`，否则写 `<cost name="pts" typeId="points" value="..."/>`。
- **导出与往返**：`exportRos(roster)` 先调用 `assertValidRoster`，输出确定性 UTF-8 XML（2 空格缩进、`battleScribeVersion="2.03"`、`<roster> → <costs> → <forces> → <force> → <selections> → <selection type="model"> → 子 <selection>`），字符串做 XML 实体转义；loadout 按数据卡顺序写出，每个选项一个子 selection，Mark 写成 `Mark of Chaos: <MARK>`。`importRos(exportRos(r))` 保留干员顺序、军表名、编成（角色/装备规范化顺序/Mark）与声明点数（含实体转义名称往返）；导入结果最后再通过 `validateRoster`，编成不合法同样抛 `RosImportError`。

### 13.3 无任务开放对战流程（`src/data/openPlay.ts`、`src/engine/dropZone.ts`、`types.ts`、`actions.ts`、`engine.ts`）

- **开局**：`createOpenPlayGame({ seed, alpha, beta, params?, baseRadiusIn? })`。`seed` 必须为非空字符串（N2 可复现）；两张军表先通过校验，`alpha`/`beta` 转成引擎干员后**跨队 id 必须唯一**；`mode: "open_play"`；`phase: "setup"`、`tp: 0`、`initiative/activeTeam` 为 `null`、`dropZones: {}`、`objectives/terrain/accessPoints/teleportPads: []`、`vp: 0–0`、`cp` 为 `params.startCp`（默认 2）、`cpLedger: []`、`rng: { seed, drawn: 0 }`。每方 6 名干员全部未部署；`params` 默认 `KT3_PARAMS`。
- **部署区几何**（`dropZone.ts`）：`BoardEdge = "top" | "bottom" | "left" | "right"`，`dropZonePolygon(edge, params)` 返回距该 killzone 边 `params.dropZoneDepthIn`（3"）以内的矩形带（30"×22" 棋盘：top=`y∈[0,3]`、bottom=`y∈[19,22]`、left=`x∈[0,3]`、right=`x∈[27,30]`）；`oppositeEdge` 取对边；`dropZoneDepthIn` 超过棋盘短边一半时抛 `RangeError`。
- **选边流程动作**：`ActionKind` 增加 `choose_drop_zone`，`chooseDropZone(teamId, edge, params)`。`activationGate` 与 `canExecute` 要求：`mode === "open_play"`、`phase === "deploy"`、`actorId` 是本局部署 `initiative` 方、尚无任何已部署干员、`dropZones` 为空、`edge` 合法且存在对手；`apply` 给 `teamId` 写入所选边部署区、对手写入对边部署区，`activeTeam` 保持 `teamId`（部署仍由 initiative 方先手）。选边只能做一次；选边前任何 `deploy` 会因没有己方 `dropZones` 而失败。任务模式（`mode: "mission"`）禁止 `choose_drop_zone`，部署区仍由任务包预置在 `state.dropZones`。
- **部署**：沿用既有 `deploy` 动作与参数：落点必须使基座圆**完全位于**己方部署区（`circleFitsInZone`，`deployEdgeBufferIn` 默认 0，允许相切）、不与任何基座重叠、不侵占 pad 等；部署成功即 `order="conceal"`、`deployed=true`；按全队人数 1/3 向上取整为批次（6 人队 = 2 人/批），从 initiative 方开始双方轮流；全部干员部署完毕自动 `enterTurningPoint(1)` 进入 TP1 Strategy 的 `roll`。第 3 版没有独立 scout 阶段（部署即 Conceal，§2）。
- **TP 循环与 VP 结算**：现有 `roll_initiative → choose_initiative`（发 CP + Ready）→ `pass_gambit`/`strategic_gambit` → Firefight 交替激活/结束激活 → `advanceTurn → endTurningPoint` 不变。`GameState.mode: "open_play" | "mission"`；`endTurningPoint` 开头调用 `settleTurningPointVp(state)`：开放对战（或 `objectives` 为空）直接返回，不结算 VP，4 个 TP 结束进入 `game_end` 时 `vp` 保持 `{alpha:0,beta:0}`；任务模式含 objectives 时当前也只保留钩子、不改 VP（不臆造任务计分规则）。`choose_drop_zone` 与其它流程动作一样不耗 AP/CP、不记入干员 `actionsUsed`，由 `commit` 记录为 `ReplayStep`（`phase:"deploy"`、`actionKind:"choose_drop_zone"`、`rngDraws:0`）。
- **测试覆盖**（`tests/legionaries.test.ts`、`tests/ros.test.ts`、`tests/openPlay.test.ts`）：数据卡 10 人/28 武器档案/编成选项与校验；`.ros` 规范化导出导入往返（编成、装备、Mark、点数、转义名）、容错导入、`.rosz`/畸形 XML/未知项/非法编成拒绝；开放对战开局拒绝非法输入、4 条边与对边、选边守卫、部署区包含/重叠/批次轮换、6+6 全部署入区、TP1 与 4 TP 全流程 VP 0–0、CP 账目与同种子逐步 hash 可复现。

### 13.4 明确未实现（与 §12 对应）

- `.rosz` ZIP、官方点数/点数上限、BattleScribe 完整数据卡集合与多 force/多队、任务包 objective/VP 计分/部署区坐标/任务地图、Legionaries 的 Marks of Chaos 被动、Astartes 重复 Shoot/Fight 与无视 order 反制、数据卡专属能力/动作、所有 ploys 与装备均未在本阶段接入；`baseRadius` 仍为 1" 占位；任务模式 VP 结算钩子为空实现。替换/补充时按 §12 更新本表与测试。

## 14. M3 切片：终局胜负、台账审计与快照恢复实现口径（Stage 10，已实现）

依据与边界：[LR] p.1 只确认「A battle includes four turning points (unless specified otherwise)」与「胜负由任务包决定」；本地免费 [LR] p.1–3、[UL]、[LG]、[TW] 均未给出通用终局胜负、平局/全灭处理、任务 objective/VP 计分或 CP 上限（§1、§12）。因此本阶段把 M3 可离线完成的三件事落地为**可核对、可显式区分来源的工程口径**：4 TP 打满判胜负、CP/VP 台账逐条审计、中断快照恢复；凡不是官方规则的部分都写进类型字段（`basis: "vp_comparison"`）与本表，不伪装成官方规则。

### 14.1 终局结果（`types.ts`、`engine.ts`）

- **`BattleResult`**：`{ outcome: "win" | "draw"; winner: TeamId | null; vp: Record<TeamId, number>; tp: number; basis: "vp_comparison" }`；`GameState.result: BattleResult | null`，仅 `phase === "game_end"` 时非 null。
- **`computeBattleResult(state)`**（纯函数）：按 `state.vp` 比较，唯一最高者胜（`winner` 为其 id），并列或不存在唯一最高者平局（`winner: null`）；`vp` 是终局 VP 快照；`tp = state.tp`；`basis` 固定 `"vp_comparison"`。
- **写入时机**：`enterTurningPoint` 清空 `result = null`；`endTurningPoint` 在 TP4 结束进入 `game_end` 时写入 `state.result = computeBattleResult(state)`。开放对战 4 TP 后 VP 恒 0–0 ⇒ 终局 `draw`。任务的官方胜利条件（如任务包特定目标、全灭判定、平局规则）未接入前不改变此口径。
- **VP 入账**：`addVp(state, team, delta, reason = "mission_objective")` 校验阵营属于本局、`delta` 为正整数（VP 只增不减），追加 `VpEvent { tp, team, delta, reason }` 到 `state.vpLedger` 并更新 `state.vp`。引擎当前不主动调用它（无任务计分规则），仅预留给任务包结算与审计测试。

### 14.2 台账审计（`src/engine/audit.ts`）

- **`auditCpLedger(state, params = KT3_PARAMS)`**：返回 `ok/errors`、`opening`（每方 `params.startCp`，默认 2，§6/[LR] p.1）、`actual`、`reconciled`（开局 + 流水逐条重放）、`gained`/`spent`（正数累计）、`entries`（每条含 `ok/errors/balances`，余额重放即使该条非法也尽量给出）、`byTp`（每个 TP 的 `teams` 获得/消耗/净额与 `closing` 余额，即 CP 消耗曲线原始数据）。
  - 逐条校验：事件为对象；`team` 为本局阵营；`tp` 为 `1..min(state.tp, params.turningPoints)` 的整数且不倒退；`reason ∈ CP_REASONS` 且 `delta` 符号符合 reason（`start` / `strategy_phase_gain` 为正，`strategic_gambit` / `firefight_ploy` / `command_re_roll` / `mission_action` 为负）；`delta` 为非零整数；应用本条后该阵营余额不为负。
  - 发放模式（[LR] p.1，§6）：每个 TP 一旦出现 `strategy_phase_gain`，双方必须各恰好一条；TP1 双方均为 `params.firstStrategyPhaseCp`（1）；TP>1 恰好为一方的 `withInitiative`（1）与其余方的 `withoutInitiative`（2）（按金额排序比对，不依赖阵营顺序）。已结束的 TP（`tp < state.tp`；`game_end` 时为全部 4 个 TP）必须存在完整发放；当前 TP 在 `chooseInitiative` 之前可暂无。
  - 对账：`state.cp` 不含未知阵营，`params.startCp + Σdelta === state.cp[team]`。未发明 CP 上限（§12）。
- **`auditVpLedger(state, params = KT3_PARAMS)`**：逐条校验 `tp` 合法且不倒退、`team`、`reason ∈ VP_REASONS`、`delta` 为正整数；`vpLedger` 必须为数组；按流水重放 `totals` 与 `byTp`（每 TP 新增与累计）；对账 `0 + Σdelta === state.vp[team]` 且无未知阵营。任务计分未接入时开放对战流水为空、0–0 通过。
- **`auditBattleResult(state)`**：非 `game_end` 阶段 `result` 必须为 null；`game_end` 必须为对象且 `outcome/winner/tp/basis/vp` 与 `computeBattleResult(state)` 完全一致，平局 `winner` 必须为 null、胜负必须给出本局 winner、`result.vp` 不含未知阵营且与 `state.vp` 相符。
- **`auditState(state, params = KT3_PARAMS)`**：汇总 `edition` 与 `params.edition` 一致性（N6）+ 三本审计（`cp` / `vp` / `result`），返回 `ok/errors`。快照导入与导出都会调用它。

### 14.3 快照导出 / 导入与中断恢复（`src/engine/snapshot.ts`）

- **格式**：`SNAPSHOT_FORMAT = "killzone-local/session"`、`SNAPSHOT_VERSION = 1`；顶层 JSON 为 `{ format, version, edition, stateHash, replayHash, state, replay }`，由 `canonicalize` 后 `JSON.stringify(..., null, 2)` 生成，**无时间戳等非确定字段**，同状态 + 同回放导出逐字符一致。`GameState` 的 `Set` 字段（`actionsUsed` / `repeatExceptions` / `statuses`）按 `{"#set": [...]}` 编码，导入时解码回真正的 `Set`。
- **`exportSnapshot(state, replay, params = KT3_PARAMS)`**：校验回放版本 === 状态版本（N6）、结构（复用导入同一套 `validateState` / `validateReplay`）、回放与状态一致（版本、`seed === state.rng.seed`、Σ`ReplayStep.rngDraws === state.rng.drawn`）、`auditState` 通过；计算 `stateHash = stateHash(state)` 与 `replayHash = hashJson(replay)`。任一失败抛 `SnapshotError`。
- **`importSnapshot(raw, expectedEdition, params = KT3_PARAMS)`**：拒绝非法 JSON、非对象、未知 `format`/`version`、跨 edition（快照外层/状态/回放任一与 `expectedEdition` 不符时给出明确 N6 提示）、`stateHash`/`replayHash` 非 64 位小写十六进制或与载荷不符（未重算指纹的篡改/损坏）、禁用键（`__proto__` / `constructor` / `prototype`）；解码后重新计算 `stateHash`/`hashJson(replay)` 核对，再做全套结构校验（阶段/阵营/干员/武器/规则/位置/objective/terrain/access point/teleport pad/result/台账/rng 类型与边界、干员 id 唯一与引用一致、阶段边界不变量）、回放步骤校验（`seq` 连续等于下标、`phase`/`actionKind`/`cost` 非负/`rngDraws`/`llmWeights` 键为 TP 序号）、回放-状态交叉一致性、最后 `auditState`；成功返回 `{ state, replay, stateHash }`。
- **可恢复内容与交接**：保存并恢复 `GameState`（含进行中的激活、pending move、guard 窗口、抓取随机数进度 `rng.drawn`、CP/VP 流水、终局 result）与 `ReplayLog`（步骤 + `llmWeights`）。从中途快照导入后可继续提交动作，终局 `stateHash` 与不中断对局一致（`tests/m3.test.ts` 覆盖部署中与 TP2 火拼激活中两个切点）。`ReplayStep` 的动作参数载荷（`action: ActionSpec`，§15）已由 Stage 11 补上；完整动作重放/单步回放/战报聚合见 §15。

### 14.4 M3 验收对照与测试覆盖（`tests/m3.test.ts`）

- 「一局 4 个 TP 从头打到尾并判胜负」：开放对战脚本完整跑完部署 + 4 TP（含每 TP 掷先手、TP2 strategic gambit、TP1–TP3 Command Re-roll / Firefight ploy 花费）进入 `game_end`，`result` 为 0–0 平局且 `basis: "vp_comparison"`；另测 `addVp` 后的任务式 VP（2–0、1–3）⇒ `computeBattleResult` 给出胜者与平局，且终局 `result` 与按终局 VP 的比较一致。
- 「VP 与 CP 台账逐条可核对」：完整对局逐条 `CpEntryAudit`（含余额重放、累计与 `byTp` 消耗曲线原始数据）与对账通过；花费动作用 `spendCp` 按 `command_re_roll` / `firefight_ploy` / `mission_action` 入账，用尽 CP 时动作被拒且状态/台账/哈希不动；篡改余额、负数流水、中间余额为负、`strategy_phase_gain` 缺项/金额不符、`tp` 越界/倒退、未知阵营/reason、非零整数、`game_end` 缺发放等均能定位到具体条目或 TP；VP 侧测 `addVp` 非法入账拒绝、`vp` 与流水不符、负数流水、`auditBattleResult` 缺失/stale/篡改与 `auditState` 汇总。
- 「中断重开能恢复」：部署中与 TP2 火拼激活中导出快照→导入→续打到终局，终局 `stateHash`、`state`、`replay.steps`、`llmWeights` 与不中断对局完全一致；同一快照再导出逐字符一致；`#set` 往返保持 `Set`；跨版本、未知 format/version、畸形 JSON、缺字段、未重算指纹的篡改、重算指纹后的语义/结构/回放篡改均抛出 `SnapshotError` 并给出对应提示。

## 15. M7 切片：动作重建回放、单步重放与战报（Stage 11，已实现）

依据：v4 §4.7「引擎是纯函数，重放动作序列能完全复原整局」「战报在此之上做统计：双方伤害输出、objective 控制时长（来自 `ObjectiveState.controlledTps`）、CP 消耗曲线（来自 `cpLedger`）、每枚干员的存活回合数」，以及表 6-1 M7 验收「同一种子回放两次终局哈希相同；可单步；战报输出 objective 控制时长与 CP 消耗曲线；跨 edition 回放被拒并给出明确提示（N6）」。这一层是工程回放与统计，不引入任何新规则取值；任务 objective 控制判定与任务的官方胜利规则仍缺官方数据（§12）。

### 15.1 可序列化动作参数（`types.ts`、`actions.ts`、`src/engine/actionSpec.ts`）

- **`ActionSpec`**：`Action` 的可序列化参数对象，`Action.spec` 由 `actions.ts` 的每个动作工厂填写（`reposition/dash/fall_back/charge` 带 `to` 与可选 `teleport` / `hatch`；`finish_move/deploy` 带 `to`；`shoot` 带 `targetId` 与可选 `weaponId` / `secondaryTargetIds`；`fight/hatchway_fight` 带目标与可选武器；`operate_hatch/breach` 带 `accessPointId`；`on_guard_interrupt` 带 `variant` 与对应可选字段；`spend_cp` 带 `cpCost / diceCount / reason`；`activate` 带 `order`；`choose_drop_zone` 带 `edge`；`choose_initiative` 带 `chosenTeam`；`strategic_gambit` 带 `ployId`；其余流程/Zero-arg 动作只需 `id/kind/actorId`）。`"unique"`（数据卡专属动作）自 Stage 21（§25）起纳入覆盖：spec 带 `abilityId` 与可选 `targetId`/`to`，重建需传入能力注册表。`SpendCpReason = Exclude<CpReason, "start" | "strategy_phase_gain">` 收紧 `spend_cp` 的 reason 取值。
- **`ReplayStep.action?: ActionSpec`**：`commit` 把 `action.spec` 深拷贝写入步骤（`engine.ts`）；可选字段是为了兼容手工构造的测试步骤，但 `snapshot.ts` 的导出/导入与 `replayGame` 都要求真实对局/快照里的每一步都带 `action`（缺失即拒，N6 提示旧日志无法重放）。
- **`checkActionSpec(raw)`**：运行时形状校验（字段路径报错），返回 `{ok, spec}` 或 `{ok:false, error}`；**`specMatchesStepMeta(spec, step)`** 核对 `id/kind/actorId` 与步骤头一致；**`actionFromSpec(spec, params)`** 调用同一套动作工厂重建 `Action`，保证重放与实战走同一入口；相关错误统一为 `ReplayError`。

### 15.2 重放（`src/engine/replay.ts`）

- **`replayGame(initial, log, params = KT3_PARAMS, { upTo?, onStep? })`**：从给定初始状态逐步重跑。拒绝条件（抛 `ReplayError`，不返回部分结果）：日志 edition 与 `params.edition` / `initial.edition` 不一致（N6 明确提示）、`log.seed !== initial.rng.seed`、`upTo` 越界、步骤 `seq` 不等于下标、步骤缺 `action`、`action` 与步骤头不符、重建的动作被引擎闸门拒绝、重放结果的 `phase` / `actionKind` / `actorId` / `actionId` / `cost`（AP 与 CP）/ `rngDraws` 与录制值任一不符、结束时累计 `rngDraws !== state.rng.drawn`。返回 `{ state, hashes, steps }`（每步重放后的 `stateHash` 与前后指纹）。
- **`createReplaySession(initial, log, params)`**（可单步）：`advance()` 每次只重放并校验一步（到末尾返回 `null`），`runTo(n)` 前进到第 n 步（不能倒退、越界抛 `ReplayError`），暴露 `index / state / hashes / done`。
- **`parse` / `serialize`** 不变（N6 跨版本仍抛普通 `Error` 拒绝重放）。**`snapshot.ts`** 的 `validateReplay` 会校验 `step.action` 形状并与步骤头比对；导出/导入还要求每步带 `action`（`checkReplayMetadata`）。
- **不做的**：导入快照时不重跑全量动作（只校验载荷形状、步骤头、种子与累计 `rngDraws`，并由调用方用 `replayGame` 按需重放）。`unique` 动作的重建工厂与 `ReplayOptions.uniqueAbilities` 已在 Stage 21（§25）补齐。

### 15.3 战报（`src/engine/report.ts`）

- **`buildReport(state, { initial?, log?, params? })`** 返回 `BattleReport`：
  - `cpCurve`（长度 = `params.turningPoints` = 4）：每个 TP 的 `gained / spent / closing`（直接来自 `auditCpLedger(state).byTp`，未进行的 TP 为 0）；`cpTotals` 给出 `opening / gained / spent / closing`；
  - `objectives`：逐个 objective 的 `id / kind / controller / controlledTps / maxControlledTps`，`objectiveControlTotals` 为各阵营在所有 objective 上的控制时长合计（**只聚合 `ObjectiveState.controlledTps`，不判定任务控制，不臆造任务计分**）；
  - `result`（`auditBattleResult`；非 `game_end` 为 `null`）、`vp`、`teams`、`phase`、`tp`、`mode`、`seed`、`edition`；
  - `casualties`：按 `state.casualties` 顺序列出 `{ id, team }`（无初始名单可反查时 `team` 为 `null`）；
  - `operatives`：每枚干员的 `alive` 与 `survivedTps`。提供 `initial + log` 时用 `replayGame` 逐步重放，在「TP 结束边界」（`prev.phase === "turning_point"` 且下一步进入下一 TP 或 `game_end`）统计仍在场的干员数，`survivalSource = "replay"`、`steps` 为实际重放步数；没有回放日志时退化为终局快照口径（当前在场干员按当前 `tp` 计），`survivalSource = "final_state"`、`steps = null`。
- **本阶段未统计（已于 Stage 18 补齐，见 §22）**：双方伤害输出（原 `GameState` 无逐次攻击记录，无法区分己方伤害与 Hot 自伤等）；`survivedTps` 只覆盖重放到的 TP 边界（`initial.tp > 0` 曾少算此前 TP）。Stage 18 以可选 `DamageObserver` 在重放期间统计伤害（不写入 `GameState`），并以 `completedTps(initial)` 为存活回合数基数。

### 15.4 M7 验收对照与测试覆盖（`tests/m7.test.ts`；共用脚本 `tests/openPlayScript.ts`）

- 「同一种子回放两次终局哈希相同」：完整对局（6+6 部署 → 4 TP → `game_end`）的 `ReplayLog` 经 `serialize`/`parse` JSON 往返后，`replayGame` 两次重放均得到与实战一致的终局 `stateHash`、`state` 与逐点 `hashes`；每步 `stateHashBefore` 衔接上一步 `stateHashAfter`；带骰子的 `shoot` 场景（含目标伤口与随机数进度）同样复现。
- 「可单步」：`createReplaySession` 逐步 `advance` 的每步指纹与整段重放逐项一致、终局状态相等；`runTo` 不能倒退/越界。
- 「战报输出 objective 控制时长与 CP 消耗曲线」：完整开放对战战报的 4 个 TP CP 曲线与 `auditCpLedger.byTp` 逐项一致、`cpTotals` 对账到 `state.cp`、12 枚干员 `alive && survivedTps === 4`；构造 objectives 验证 `controlledTps` 聚合与合计（含某方未出现的 controlTps 记 0）；失能场景验证 `casualties`、`alive=false` 与无 initial 的 `final_state` 退化口径；中途状态战报 `result = null`、未进行 TP 消耗为 0。
- 「跨 edition 回放被拒并给出明确提示（N6）」：`replayGame` / `createReplaySession` / `parse` 对不匹配 edition（引擎参数、初始状态、日志三者任一）均抛 `ReplayError`/`Error` 且提示含「回放版本不符…拒绝重放（N6）」；缺动作载荷、步骤头被改、`seq` 断裂、种子/阶段/成本/随机数消耗不一致、动作参数损坏均被拒；改部署落点会被引擎闸门拒绝。
- 快照与回放衔接：中途快照（TP2 火拼激活中）导出/导入后 `ReplayLog` 的动作载荷不丢，`createReplaySession` 从头重放到保存点与终局均与实战指纹一致。

## 16. M4 切片：AI 观测、候选枚举与效用评分（Stage 12，已实现）

依据：v4 §4.5「不完全信息：AI 不能读完整状态」「由引擎枚举合法动作，AI 只能从候选里挑」与表 6-1 M4 行「AI 对 AI 自动跑 50 局：无非法动作、无死循环、有限步内结束；单步决策 < 500ms（N3）；关闭行为树与 LLM 仍能完整打完（N1）」。本阶段只实现 AI 决策层（观测裁剪、候选枚举、效用评分、决策驱动），不含行为树与 LLM 意图层（M5；已由 §17 补齐），也不改引擎规则判定。

### 16.1 观测边界（`src/ai/observation.ts`）

- **`observe(state, perspective, legalActions, params)`** 返回 `Observation`，是 AI 评分层能看到的全部信息：
  - `myOperatives: OperativeView[]`：己方干员完整视图（位置、伤口、武器、order、AP 台账、`actionsUsed`/`weaponsUsed`/`weaponUses`、临时状态与惩罚等）；
  - `enemyOperatives: EnemyView[]`：只含公开信息（位置、基座、MOVE/SAVE/APL 基础属性、伤口、武器数据卡、`statuses`、`onGuard`、`activationState`、`deployed`、反制/反击标记），**刻意不含 `order`、`activationStarted`、`aplSpent`、`actionsUsed`、`weaponsUsed`、`weaponUses`、`repeatExceptions`、`aplPenalties`、`stunTurns` 等**；
  - `enemyOrderBelief`：`{ engage, conceal }` 概率分布（普通敌方先验 0.5/0.5，`onGuard` 敌方 0.9/0.1），不读真实 order；Stage 23（§27）起可用公开动作历史经 `updateOrderBelief` 更新（`observe(..., { history })`），不传历史仍为纯先验；
  - 公开规则/局面信息：阶段与子阶段字段、activeTeam/activeOperativeId、counteracting、guardWindow/guardInterruptUsed、pendingMove、objectives、vp、cp、cpLedger、casualties、dropZones、terrain、accessPoints、teleportPads、`params`、`legalActions`；
  - 随机性只给 **`rngCommitment = hashJson({ rngSeed })`**（不可逆承诺，不能反推骰点）；`Observation` 不含 `rng.seed` / `rng.drawn` / 任何骰点。`assertObservationSafe(obs, state?)` 运行时断言：顶层不得出现 `seed`/`rng` 键、敌方视图不得出现上述隐藏键、JSON 不得包含种子原文、必须有规则参数与 `rngCommitment`。
- **与 §4 的口径关系**：§4 已记录桌面上 order 实体标记并未被规则要求隐藏；但 v4 §4.5 与表 6-1 M5 验收明确要求「Observation 不含敌方 order」，本阶段 AI 侧按保守观测实现（不读敌方 order），并在 §12 缺口表记录。若后续按桌面公开信息放开，只需调整观测层并同步更新测试/文档，不影响引擎状态。
- 设计纪律：`utility.ts` 等评分模块只接收 `Observation` 与公开 `RuleParams`，不接触 `GameState`，不调用 `commit` 预览，不 import `rng.ts`；候选动作虽经 `legalActions` 枚举，但评分不执行动作、不预掷骰。

### 16.2 候选枚举（`src/ai/candidates.ts`）

- **`enumerateCandidates(state, params)`** 按阶段把 `actions.ts` 正式工厂生成的候选尽量列全，之后统一交给 `engine.legalActions`（`activationGate` + `canExecute`）过滤；AI 只从过滤后的合法动作里选：
  - `setup`：`start_deployment`；
  - `deploy`：尚未选边（`dropZones` 为空）时 4 条 `BOARD_EDGES` 的 `choose_drop_zone`；选边后为当前部署方每名未部署干员枚举 `deploymentPositions`（部署区内、基座完全放入、不与已部署干员重叠的网格点）上的 `deploy`；
  - `strategy`：`roll` → `roll_initiative`；`decide` → `choose_initiative`（自己与对手两个选项）；`gambits` → `pass_gambit`（无 ploy 数据，不枚举 `strategic_gambit`）；
  - `firefight` 按局面分支：`guardWindow` → 每名 on guard 干员 × 目标 × 远程武器/攻防近战组合的 `on_guard_interrupt`（Shoot/Fight/Hatchway Fight）+ `skip_guard`；`pendingMove` → `finish_move` 落点（原地放弃或剩余移动采样）；`counteracting` → 当前反制干员的 1AP 动作 + `skip_counteract`；当前干员激活中 → 全部可行动作 + `end_activation`；轮到无 ready 干员的一方且对方有 ready → `counteract`（符合条件的 expended 干员）+ `skip_counteract`；否则为每个 ready 干员枚举 `setOrder(engage|conceal)`。
  - 干员动作覆盖：`shoot`（每敌方 × 每远程武器，`weaponId` 显式指定）、`fight` / `hatchway_fight`（每敌方或开放 access point × 攻方近战武器 × 防方近战武器）、`reposition`/`dash`/`fall_back`/`charge`（围绕当前位置与最近数名敌人的环采样 + 粗网格；`charge` 额外采样敌方 control range 边缘；反制时按 `counteract.moveCapIn` 收紧上限）、`guard`、`operate_hatch`（hatchway）、`breach`（关闭的 breach point）、传送配对动作（`teleport: true`）。
- **不枚举**：`unique`（无重建工厂）、`spend_cp` / `strategic_gambit`（无 ploy 数据且 `spend_cp` 当前只消耗随机数、无结算效果）、Torrent 的 `secondaryTargetIds` 组合（Blast 次要目标由引擎结算）、传送目标 pad 选择（引擎默认配对另一 pad）。候选枚举器不保证每个候选合法（如射程/视线/APL 仍由引擎闸门判定）；驱动层有极端兜底动作，但 AI 对局测试要求兜底触发数为 0。

### 16.3 效用评分（`src/ai/utility.ts`）

- **`scoreAction(obs, action, weights?)`** 返回 `ScoreBreakdown`（`total` 为加权和，另含 `damage/kill/stun/objective/position/exposure/apl/cp/guard/counteraction/waste` 分项）；**`rankActions`** 按 `total` 降序 → 动作类型优先级（`KIND_PRIORITY`）→ `action.id` 升序排序（全确定性）。权重 `DEFAULT_WEIGHTS` 是工程取值（不是规则值），可由 `options.weights` / `options.weightsByTp` 覆盖；Stage 13（§17）已接入 LLM 意图权重注入入口；`mergeWeights` 只接受有限数值。
- **射击期望（`expectedShootDamage` / `attackExpectation` / `defenceExpectation`）**：
  - 攻击骰按单骰概率口径计入 Accurate（保留 min(x, Atk)；多次按 Accurate 2）、Lethal、Injured Hit 修正、Hot、Relentless/Ceaseless/Balanced（按失败骰概率比例近似重掷）、Rending（只转化掷出的 normal，不能转化 Accurate 骰）、Punishing、Severe；
  - 防御骰按 `combat.ts` 口径：3 枚基础（`params.defenceDiceCount`）− Piercing −（存在期望 critical 时）Piercing Crits；cover 且非 Saturate/Brutal 时固定保留 1 枚 normal；成功概率 ≥ SAVE 为 normal、6 为 critical；
  - 用期望骰数贪心分配（critical 防御骰先挡 critical 再挡 normal；非 Brutal 时若 `dmgCrit > 2×dmgNormal` 用两枚 normal 挡 critical，其余 normal 挡 normal），再加 `Devastating × 期望 criticals`；
  - Hot 自伤期望：按引擎「动作结束后掷 1D6，结果 < 生效 Hit 时受 `掷点 × 2` 伤害」求期望；评分净伤害 `toTarget − 0.5 × toSelf`；
  - Stun：带 Stun 武器按至少一枚 critical 的概率近似 `1 − (1 − p_crit)^n`，计入 `stun` 分项。
- **近战期望（`expectedFightDamage`）**：用攻击骰期望（含 Defender `cannotRetaliate` 时不反击）与连续期望骰数模拟引擎 `resolveFight` 的确定性策略（直接击杀 → 否则挡掉对方下一手致命骰 → 否则用最高伤害骰 Strike；含 Devastating、Shock、Brutal 与 normal/critical 格挡规则），伤害上限为各自剩余伤口；`killChance = min(1, toTarget / 目标当前伤口)`。这是评分近似，不计算完整概率分布。
- **非战斗分项**：
  - `damage/kill/stun`：射击/近战/on guard 打断均按上述期望评分；
  - `objective`：任务模式有 objectives 时按「是否在多边形内（1.0）或按到区域中心距离线性衰减」的几何推进差评分；**开放对战 objectives 为空，该项恒为 0**（不臆造任务计分，§12）；
  - `position` / `exposure`：移动落点比较「己方远程可达/进入敌方 control range 的 readiness + cover 程度」与「被敌方远程武器命中的期望威胁（按目标当前伤口归一）」，前者进 `position`，威胁减少进 `exposure`（权重为正）；`setOrder` 按当前 readiness 与 Silent 武器区分 Engage/Conceal；`guard` 按敌方 ready 干员比例给分；
  - `counteraction`：选择 `counteract` 给 `0.5 + bestImmediateDamage`（当前站位可立即造成的最佳伤害期望）；
  - `apl`：动作静态 AP / 生效 APL（小权重，降低无意义浪费 AP 的倾向）；
  - `cp`：`choose_initiative` 按公开规则参数（TP1 双方 +1CP；TP2+ 有 initiative +1、无 initiative +2）计分并乘 `cp_conserve` 权重，体现「让出先手换 +2CP 高于自己拿 +1CP」；`spend_cp` 扣静态 CP；
  - `guard`/`counteraction`/`waste`：`waste` 对「移动后 objective 与站位均未改善」的动作施加小惩罚；`teleport` 因观测不重放传送计划给固定小机动收益；`operate_hatch`/`breach` 给固定小收益。
- **近似与限制**：评分不调用 `rng`、不读取 `commit` 结果；敌方 `weaponUses` 不在观测中，威胁估算按武器可用处理；Torrent 次要目标、Stun 的近战收益、Lethal 的离散分布等未精确建模；`KIND_PRIORITY` 只在总分并列时打破平局。

### 16.4 决策驱动与验收对照（`src/ai/driver.ts`、`tests/m4.test.ts`）

- **`runAiGame(setup, options?)`**：从 `createOpenPlayGame(setup)` 起步，循环「`enumerateCandidates` → `legalActions` → 决策 → `commit`」直到 `game_end`：
  - `setup`/流程动作在 Stage 13 起默认走行为树（§17）；关闭行为树时退回确定性兜底：`deploy` 阶段选边固定按 initiative 方在 `teams` 中的序号选 `top`/`bottom`，部署落点按确定性评分（与友军间距 × 0.7 + 与敌军间距 × 0.15 − 距部署区中心惩罚）排序；`turning_point` 的 Firefight 把 `legalActions` 交给 `observe` + `rankActions`；
  - 候选按序尝试 `commit`，全部失败时走 `fallbackAction` 并计入 `fallbacks`；单步失败/超步数上限（默认 5000）直接抛错，不静默卡死；
  - 每步记录 `AiStepRecord`（`seq/tp/phase/subPhase/team/actionId/actionKind/source: "utility" | "behavior_tree" | "fallback_policy" | "fallback"/decisionMs/totalScore/resultHash`），`ReplayLog` 每步 `commit` 写入带 `ActionSpec` 的 `ReplayStep`，可用 `replayGame` 整局重放；
  - `options.behaviorTree` 默认开启（§17 行为树）；设为 `false` 时退回本节的确定性兜底，仍走同一套效用评分，且可同时关闭 LLM（N1）。
- **M4 验收对照（`tests/m4.test.ts`）**：
  - **50 局 AI 对 AI**：50 个种子全部到 `game_end`（`tp = 4`、`result != null`）、每局 `commits < 1500`、`fallbacks = 0`、每步带 `action` 载荷、所有决策 `maxDecisionMs < 500ms`（N3；本机实测最大决策数毫秒级，单局最多 217 步）；
  - **N1**：`behaviorTree: false` 仍完赛，且出现合法射击与伤亡；**N2**：同 seed 两次运行的动作序列与终局 `stateHash` 相同，且 `replayGame` 逐步重放得到同一终局状态与哈希；
  - **观测边界**：敌方视图不含 order/隐藏台账，`enemyOrderBelief` 只给先验，`Observation` 不含 seed/rng/骰点且 `rngCommitment` 不等于种子；改变 `rng.drawn` 不改变 `Observation`、候选与评分；`assertObservationSafe` 通过；
  - **评分项**：合法射击评分高于 `end_activation`；敌方进入 control range 后 Shoot 被引擎禁用、Fight 合法且排序高于 `end_activation`；Hot 自伤期望与 Stun 计分符合预期；TP2 `choose_initiative` 让先手方（自己选对手拿 +2CP）评分高于自己拿先手（+1CP）；setup/deploy/策略流程默认 `source: "behavior_tree"`，关闭行为树后为 `"fallback_policy"`。
- **开发探针（不入测试断言）**：200 局开放对战 `0 fallback / 0 error`，最大决策 < 5ms，单局最多 217 步，全部有伤亡（平均约 3.3 人/局），出现 `shoot`、`guard`、`on guard`、`counteract` 等动作。
- **仍未实现**（截至 Stage 13，行为树与 LLM 意图层已由 §17 补齐）：任务 objective 控制判定与 VP 计分（§12）、数据卡专属动作 `unique`、ploy 数据与 `spend_cp` 结算效果、Torrent 次要目标组合与传送目标 pad 决策（§12）、`updateOrderBelief` 历史更新与前端 LLM 设置页/密钥存储。

## 17. M5 切片：行为树与 LLM 战术意图层实现口径（Stage 13，已实现）

依据：v4 §4.5 表 4-4（三层 AI：效用评分主力、行为树处理回合开场/部署与侦察/LLM 回退、LLM 每个 TP 开场一次输出意图+权重调整且只输出意图不改规则/状态）、§4.5「LLM 的唯一接触点」（输入仅 VP/CP/剩余 TP/双方可见位置/objective 分布；非法输出丢弃重试一次再退回默认；权重必须写入 `ReplayLog.llmWeights`，无 LLM 记空对象；LLM 掉线仍能打完 N1）、§5「LLM 接入」（可插拔提供商：协议/地址/密钥/模型；主模型失败走备选链，全失败继续推演）、§8.3（脱敏战况摘要，不含规则原文与美术）与表 6-1 M5 行（非法 JSON/超时/空串三种情况局面继续且日志有 `fallback` 标记；`Observation` 不含骰子与敌方 order：类型测试 + 运行时断言）、表 A-1 `llm_turn`（tp/intent/weights/fallback）。**本层是工程战术咨询，不存在官方 Kill Team LLM 规则**；权重域、意图长度与提示词 schema 都是工程校验，不引入规则取值。本阶段不改引擎规则判定。

### 17.1 行为树（`src/ai/behaviorTree.ts`）

- **`runBehaviorTree(obs)`** 是只读 `Observation` 的选择器，返回 `{ handled, branch, ranked }`；所有叶子只从 `obs.legalActions`（引擎过滤后的合法动作）里挑，自身不改状态、不碰 rng。根选择器按阶段优先级命中：
  - `setup.start_deployment`：`setup` 阶段唯一合法动作 `start_deployment`；
  - `deploy.choose_edge`：按 initiative 方在 `teams` 中的序号（alpha→`top`、beta→`bottom`）在合法 `choose_drop_zone` 中排序，不读取隐藏信息；
  - `deploy.place`：部署落点按 `与已部署友军最小基座间距 × 0.7 + 与已部署敌军最小基座间距 × 0.15 − 距部署区中心距离 × 0.02` 排序；**只读取 `enemyOperatives` 中 `deployed === true` 的公开落点**，未部署棋子的位置不影响排序（信息不对称，测试覆盖）；
  - `strategy.roll`：`roll_initiative`；
  - `strategy.decide`：按公开 CP 发放规则（[LR] p.1；§6）选己方 CP 收益更高的 `chosenTeam`：TP1 双方同额（+1CP）时选自己（确定性平局处理），TP2+ 让出 initiative 得 `withoutInitiative`（2CP）高于自己拿 initiative 的 `withInitiative`（1CP）；
  - `strategy.gambit`：无 ploy 数据时固定 `pass_gambit`；
  - Firefight 不归行为树管（`handled: false`，`ranked: []`），交效用评分。
- **「侦察」映射**：第 3 版没有独立 scout 阶段（§2「部署即 Conceal」）；v4 §4.5 的「部署与侦察阶段走行为树」按实际阶段映射为 `setup`、`deploy`（选边与落点）与 Strategy 流程（roll/decide/gambits），不编造 scout 动作。
- **开关**：`AiGameOptions.behaviorTree` 默认 `true`；设为 `false` 时退回 §16 的确定性兜底策略（setup/deploy 确定性排序、strategy 交效用评分），仍能完赛（N1）。`AiStepRecord.source` 取 `"utility" | "behavior_tree" | "fallback_policy" | "fallback"`（`"fallback"` 仍是候选全部 commit 失败时的引擎动作兜底，与 LLM 的 `fallback` 标记分开计数）。

### 17.2 可插拔 LLM 提供商与备选链（`src/ai/llm.ts`）

- **`LlmProvider`**：`{ name, requestBudget?, complete(request) }`，`LlmPromptRequest = { system, user, signal, timeoutMs? }`。只依赖接口，调用方负责超时、校验与重试。
- **协议适配**：
  - `createOpenAiCompatibleProvider({ name?, baseUrl, apiKey, model, fetchImpl? })`：`POST {baseUrl}/chat/completions`，`Authorization: Bearer <apiKey>`，消息为 system + user，需兼容 `choices[0].message.content` 为字符串；
  - `createAnthropicProvider({ name?, baseUrl, apiKey, model, maxTokens?, fetchImpl? })`：`POST {baseUrl}/messages`，`x-api-key` 与 `anthropic-version: 2023-06-01`，取第一个 `text` block；
  - 两者可注入 `fetchImpl`（测试/离线 mock）；密钥只保存在调用方配置中，不写入 prompt、摘要、日志或回放。
- **错误分类**：`LlmProviderError.kind` 区分 `auth`（401/403）、`model_not_found`（404）、`rate_limited`（429）、`timeout`（408/504/超时/abort）、`network`（5xx/网络）、`bad_response`（响应非 JSON 或缺 content）、`unknown`，对应 v4 §5 连通性诊断类别。
- **备选链 `createFallbackChainProvider(providers)`**：按顺序尝试各提供商；每个提供商按 `request.timeoutMs` **单独计时**（局部 AbortController + 超时竞速，即使提供商忽略 signal 也会被摘除并继续备选）；主模型报错、超时或返回非字符串时尝试备选；父 `signal` 被中止（调用方总超时）时立即停止；全失败抛最后一个错误。`requestBudget` 为链内各提供商预算之和（普通提供商默认 1），意图层据此把外层总超时放宽为 `timeoutMs × requestBudget`，避免主模型卡死时把备选链一起中止。无 provider 时不发起任何调用（离线默认，N1）。

### 17.3 脱敏战况摘要、提示与输出校验（`src/ai/intent.ts`）

- **`buildTacticalSummary(obs)`** 只从 `Observation` 构造发给 LLM 的摘要：`phase:"turning_point"`、`tp`、`turnsRemaining = max(0, turningPoints - tp + 1)`、`perspective`、`teams`、`vp`、`cp`、双方「已部署且存活」干员 `{ id, position(保留两位小数), woundsCurrent, woundsMax }`、`objectives` 的中心点/`controller`/`controlledTps`。**不含**骰点、`seed`/`rng`、`rngCommitment`、敌方 order、隐藏台账、规则原文与美术；`assertTacticalSummarySafe` 递归拒绝 `order/seed/rng/drawn/dice/rolls/rollResults` 等键（测试以注入伪字段验证）。
- **`buildIntentPrompt(summary)`**：system 只说明输出 JSON schema、允许的权重键（取自 `DEFAULT_WEIGHTS`）与范围，user 为摘要的 JSON 字符串；不包含规则文本。
- **`parseIntentResponse(raw)`**：trim 后空串 → `empty`；非法 JSON → `invalid_json`；顶层必须对象、`intent` 为非空且 ≤500 字符、无控制字符的字符串；`weights` 必须为对象、只接受 `DEFAULT_WEIGHTS` 的自有键（`Object.hasOwn`，拒绝 `toString` 等原型链键）、每个值为 0..5 的有限数字；未知键/越界/非数字/缺字段 → `invalid_schema`。允许部分权重，未给出的键沿用默认权重。`LLM_WEIGHT_MIN/MAX`、`LLM_INTENT_MAX_LENGTH`、`DEFAULT_LLM_TIMEOUT_MS=4000`、`LLM_MAX_OUTPUT_ATTEMPTS=2` 均为工程参数（非规则值）。
- **`requestTacticalIntent(provider, obs, { timeoutMs?, maxAttempts? })`**：
  - 每次尝试输出格式错误（空串/非法 JSON/schema 不合法）丢弃并重试一次（默认最多 2 次）；超时与提供商错误不重试，直接回退（避免延迟翻倍；备选链内部仍会按 §17.2 尝试备选）；
  - 超时用 `AbortController` + `setTimeout` 竞速并 abort signal；返回 `{ ok, intent, weights, fallback, reason?, error?, attempts }`；失败统一 `fallback: true`，`reason ∈ unavailable | provider_error | timeout | empty | invalid_json | invalid_schema`，不向调用方抛异常。
  - 驱动层还会捕获意图层任何意外异常并降级为默认权重，绝不让 LLM 挂掉整局（N1）。
- **Observation 防泄漏强化（`src/ai/observation.ts`）**：`assertObservationSafe(obs, state?)` 在 M4 基础上递归扫描任意层级：禁止随机性/骰子键（`seed/rng/rngSeed/rngState/drawn/rngDraws/dice/diceRolls/rolls/rollResults`，`rngCommitment` 除外）、敌方视图及其嵌套禁止隐藏键（`order/activationStarted/aplSpent/actionsUsed/weaponsUsed/weaponUses/repeatExceptions/aplPenalties/stunTurns/breachAtReducedCost/teleportedThisActivation`）、JSON 不得包含种子原文。`EnemyView`/`Observation` 类型本身不含这些字段，`tests/m5.test.ts` 用 `@ts-expect-error` 做类型测试并做运行时注入断言。

### 17.4 驱动接入、回放落盘与验收对照（`src/ai/driver.ts`、`tests/m5.test.ts`）

- **入口**：`runAiGame(setup, options?)` 保持同步离线入口，传入 `options.llm` 直接报错提示改用 `runAiGameAsync`；`runAiGameAsync(setup, options?)` 每步前检查 `phase === "turning_point" && subPhase === "strategy" && strategyStep === "roll"` 且该 TP 未处理，**每个 TP 开场至多调用一次 provider**；`llmPerspective` 可显式指定本局阵营，否则取 `perspectiveTeam(state)`（TP1 为 `teams[0]`，后续为上一 TP 的 initiative）；AI 对 AI 时同一份意图权重在该 TP 同时作用于双方效用评分（v4 表述为每 TP 开场调一次），`llmLog.team` 标明视角。
- **意图日志（对应表 A-1 `llm_turn`）**：`LlmTurnLog { tp, team, intent, weights, fallback, reason?, error?, attempts, provider, elapsedMs }`；`weights` 是合并默认后的生效权重；失败时 `intent: null`、`weights` 为兜底权重、`fallback: true`；`result.llmFallbacks` 统计失败次数。`weights` 成功取 `mergeWeights(result.weights)`，失败取 `mergeWeights(options.weightsByTp?.[tp] ?? options.weights)`。
- **权重落盘**：每个 TP 生效权重通过 `recordWeights` 写入 `ReplayLog.llmWeights[tp]`（数字 TP 键；**失败时也写入生效的默认权重**，保证同种子按记录重演可复现；无 provider 时保持 `{}`，符合 v4「无 LLM 时记空对象」）。成功或失败都只改权重，不改规则、不改状态；`ReplayLog` 形状未变，快照导出/导入保留 `llmWeights`（导入校验键为 TP 序号、值为有限数字）。
- **延迟口径（N3）**：`prepareLlmIntent` 在 `takeStep` 的 `performance.now()` 计时之外 await，等待时间单独记入 `llmLog.elapsedMs`；`AiStepRecord.decisionMs`、`maxDecisionMs`、`totalDecisionMs` 不含 LLM 调用耗时。
- **M5 验收对照（`tests/m5.test.ts`，20 项）**：
  - **三种失败情形**：非法 JSON、超时、空串 provider 分别驱动完整对局，均到 `game_end`、引擎 `fallbacks = 0`、`llmLog` 4 条（TP1–4）均 `fallback: true`、`reason` 分别为 `invalid_json`/`timeout`/`empty`、`attempts` 分别为 2/1/2、`llmWeights[1..4]` 为默认权重、`auditState` 通过、`replayGame` 重放得到同一终局哈希；provider 调用次数分别为 8/4/8；
  - **合法意图**：每 TP 恰调用一次，摘要 `tp` 与 `turnsRemaining` 依次为 1–4 与 4–1；`intent/weights` 写入 `llmLog` 与 `replay.llmWeights`；同 seed + 同确定性 provider 两次运行动作序列与终局哈希一致（N2）；快照导出导入保留 `llmWeights`；摘要仅含公开字段且不含 seed/order/dice/rngCommitment；
  - **Observation 验收**：`@ts-expect-error` 类型测试（EnemyView 无 `order/activationStarted/aplSpent`，Observation 无 `seed/rng/rngDraws/dice/rolls`）+ 运行时注入敌方 order、嵌套骰子、顶层 seed/rng、种子原文均被 `assertObservationSafe` 拒绝；
  - **行为树**：setup→选边→部署首选动作可 commit；未部署敌方位置变化不改变部署排序；策略 roll/decide/gambit 分支与 TP2 让先手换 +2CP；Firefight `handled: false`；关闭行为树仍完赛（N1）；慢 LLM 场景 `llmLog.elapsedMs` 记录等待而 `maxDecisionMs < 500ms`（N3）；
  - **权重与提供商**：同动作换 `cp_conserve` 权重总分从 0.5 变为 0/10，评分不改状态；输出格式错误重试一次可成功；备选链主模型报错/超时由备选接管、全失败回退；OpenAI 兼容与 Anthropic 协议地址/请求头/模型/错误分类测试。
- **未做/边界**：未接入 `updateOrderBelief` 历史更新（`enemyOrderBelief` 仍为先验；Stage 23（§27）已接入）；未做前端 LLM 设置页、密钥加密存储与连通性测试 UI（v4 §5，工程接入面已由 provider 工厂与错误分类提供）；未做真实外部 LLM 联网测试（测试用可注入 mock/fetch）；开放对战无 objectives 所以 objective 权重不改变评分，任务 objective/VP 仍缺官方数据（§12）；行为树、LLM 意图与权重均不引入官方规则。

## 18. M6 切片：2D 棋盘界面与 Action 单入口实现口径（Stage 14，已实现）

依据：v4 §4.6（界面必须给到的信息：每枚干员 APL 余额/激活状态/order/当前伤口；测距工具拖线显示英寸距离并用颜色标出是否满足射程与视线；合法动作高亮（移动范围、可选目标、掩体状态）；激活序列提示（本 TP 剩余未激活干员）；阶段指示器（部署/侦察/第几 TP/终局）；部署区多边形高亮与逐模型部署合法性（拖动时实时标出能否放置）；侦察阶段先后手选择与侦察移动范围；常驻 VP 比分条与双方 CP 计数器）、§5（Next.js App Router + TypeScript、Zustand、Canvas 2D 主形态、英寸坐标渲染时换算像素、LLM 可插拔）、表 6-1 M6 行（能在界面上完成一整局；部署区高亮、测距线、合法动作高亮、VP/CP 条、阶段指示器齐全；UI 与引擎之间只有 Action 一个入口——代码审查断言）、N1–N6。**本阶段不新增规则取值**：所有合法动作与判定均来自引擎与 §1–§17 已核实的规则/口径；界面自身参数（画布边距 18px、布局宽 320–1200px、测距吸附 1.5″、日志上限 500 条等）都是工程参数，不是 Kill Team 规则值。

### 18.1 技术选型与目录

- Next.js 16.5.3（App Router：`src/app/layout.tsx`、`page.tsx`、`globals.css`）+ React 19.3.1 + TypeScript 7.0.2（strict、`jsx: react-jsx`）；状态管理 Zustand 5.1.0（`src/ui/gameStore.ts`）；棋盘 Canvas 2D（`src/ui/renderBoard.ts`、`BoardCanvas.tsx`）；3D 属 v4 可选项，本阶段未做。
- `package.json` 增加 `dev`/`build`/`start` 脚本；测试依赖 `@types/react`、`@types/react-dom`、`@testing-library/react`、`jsdom`；`pnpm build` 通过（`/` 静态预渲染）。
- 默认开局军表 `src/data/defaultRosters.ts`：双方 Legionaries（固定 id `a-*`/`b-*`，角色名取自 [LG] 数据卡 `LEGIONARY_DATASHEETS`，点数留空 `null`），默认种子 `killzone-local-demo`；只使用 §13 已核实的编成组合，不编造点数或任务数据。

### 18.2 Action 单入口（代码审查断言）

- `src/ui/engineBridge.ts` 是 UI 访问引擎/数据/AI/几何层的唯一桥：只有它 import `../engine/*`、`../data/*`、`../ai/candidates`；唯一写入口 `applyAction(state, replay, action, params)` 调用一次引擎 `commit(state, action, ctx)`，仅成功时返回新 state 与追加回放后的 replay（失败原样返回，不扣成本），其余导出全部是只读查询（`legalActionsFor`、`previewDeploy`、`previewMove`、`measureLine`、`edgeForPoint`、`insideBoard`、`inCounteractWindow`、`actionSpecOf`、`actionCostFor` 等）。
- `gameController.dispatchAction` 是唯一调用 `applyAction` 的位置；按钮、画布点击、鼠标拖动、干员卡拖放最终都构造正式 `Action` 走 `dispatchAction`。预览与测距只读调用桥接层查询（其中预览用正式动作工厂构造 Action 后经 `activationGate`/`canExecute` 校验），不写引擎状态。其余 UI 模块不直接 import 引擎/数据/AI/几何层；控制器只 import `./engineBridge` 与 `./viewModel`，`viewModel` 只 import `./engineBridge`。
- 静态断言 `tests/m6Architecture.test.ts`（6 项）：`src/ui` 只有 `engineBridge.ts` 可 import `../engine|ai|data|geometry`，其余文件的非本地依赖仅 `react`/`zustand`/`next`；`src/app` 只能 import `src/ui`、Next/React 与 CSS，且 `page.tsx` 只转出 `GameShell`；`src/ui` 内 `commit(` 只在 `engineBridge.applyAction` 出现一次，且不出现 `.apply(`；`applyAction(` 只在 `engineBridge` 定义与 `gameController.dispatchAction` 调用各一次；`gameStore.dispatch` 直接接 `dispatchAction` 且无 `.apply(`；`.tsx` 组件不得出现 `commit(`/`applyAction(`。
- 拒绝路径：非法 Action、非法部署/移动预览提交、非法画布点击落点由控制器 `rejectWithLog` 写入 `error` 日志并显示错误横幅，局面与回放引用保持不变（不产生新状态、不扣成本）；成功动作后清空临时预览/选中目标状态。

### 18.3 界面信息与 v4 §4.6 对照

- **干员卡（`OperativePanel.tsx` + `viewModel.ts`）**：显示 APL 余额/生效值/基础值（圆点与“剩 x/y”）、Order（Engage/Conceal/未指定）、激活状态（Ready 未激活 / Expended 已激活 / 激活中 / 反制中）、当前伤口/最大伤口条、Injured/On Guard/状态标签、未部署/失能；火拼阶段可激活干员提供 Engage / Conceal 激活按钮（取自合法 `activate` 动作），也可在动作面板激活。点击卡片选中/再次点击取消；部署阶段当前行动方未部署干员卡可拖到棋盘。拖拽修复：`onDragStart` 只在未选中该干员时调用 `selectOperative`，避免已选中干员被“切换取消”后拖放回退到默认第一名待部署干员。
- **测距工具（`MeasurePanel.tsx` + `engineBridge.measureLine`）**：独立“测距（拖线）”工具模式；按住拖动实时显示中心距 `x.xx″` 与基座边缘间距；颜色语义：`ok` 绿 `#2ecc71`（射程与视线都满足）、`partial` 黄 `#f1c40f`（仅满足其一）、`fail` 红 `#e74c3c`（都不满足）、`neutral` 灰蓝 `#9fb3c8`（仅测距/无攻击者）。起点/终点在 1.5″ 内自动吸附已部署存活干员，起点干员作为攻击者：按该干员远程武器（`rangeIn === null` 为无限制）检查基座间距射程，视线复用引擎 `isVisible`/`blockingWalls`，掩体复用 `coverInfo`/`coverageGrade`（终点非干员时用 `visibilityRatio` + `coverageGrade` 近似）；起点不在干员旁时明确显示“自由测距/仅测距”不做射程/视线判定。测距只读，不改对局状态与回放；1.5″ 吸附半径与颜色只是界面呈现参数。
- **合法动作高亮**：`ActionPanel.tsx` 按引擎合法动作分组（流程动作、指定 Order 并激活、反制窗口、Guard 打断、攻击目标、通用动作、剩余移动、结束激活；`skip_guard`/`skip_counteract` 归入对应窗口分组），按钮显示描述与成本，并可按目标筛选攻击/Guard 选项；移动方式用按钮列出并附 AP、最大距离、合法落点数。棋盘 Canvas 高亮当前焦点干员、合法移动射程圈（`moveRings`）与合法落点（`moveTargets`，按移动方式配色）、合法攻击目标（按掩体等级 none/light/heavy 配色并标“id · 无掩体/轻掩体/重掩体”等）、可选部署边与部署区、当前移动预览线与目标圈。
- **部署区与逐模型部署**：选边阶段（`dropZones` 为空）Canvas 高亮四条边缘部署带并有文字标签；选择后（`choose_drop_zone`，由部署先手 `initiative` 决定）按引擎 `dropZones` 绘制双方部署区多边形/边缘带并标当前部署方。悬停或拖动时 `previewDeployAt` 用正式 `deploy` 动作工厂 + 只读校验构造预览，实时显示合法基座圈（绿）/非法（红）与原因，`ActionPanel` 部署状态同时显示“当前部署/可放置/不可放置”；合法落点松开或拖放即提交 `deploy` Action（部署即自动 Conceal，§2），非法落点只记拒绝日志不提交。
- **移动预览**：火拼阶段选择移动方式（`reposition`/`dash`/`fall_back`/`charge`/`finish_move` 等）后在棋盘悬停、拖动或点击落点，`previewMoveAt` 经 `engineBridge.previewMove` 构造对应动作并只读校验，实时显示可移动/不可移动原因、距焦点干员距离与虚线预览；提交前不扣 AP；`pendingMove` 出现时自动进入 `finish_move` 模式。
- **激活序列提示**：`ActivationQueue` 在火拼阶段显示双方剩余未激活（Ready）干员、当前激活中干员及已激活（Expended）名单/数量；未进入火拼时提示尚未进入。
- **阶段指示器**：`PhaseBar` 显示 准备 → 部署/侦察映射 → 第 1–4 TP → 终局 的步骤条（当前/已完成/未来）、阶段标题/副标题与 notes，覆盖 setup、deploy 选边与逐模型落位、Strategy（roll/decide/gambits）、Firefight 与行动方、Guard/反制窗口提示、终局结果摘要。
- **常驻 VP 比分条与 CP 计数器**：`ScoreBar` 常驻显示 TP 进度与剩余 TP、双方 VP（无任务开放对战恒 0–0；任务 VP 钩子保留但无官方任务数据）、双方 CP（直接读 `state.cp`，初始与发放按 §6/[LR] p.1）、先手/决定权/行动方徽标、Ready 数与未部署数。
- **对局日志**：`EventLog` 倒序显示动作/拒绝/信息三类日志；`MAX_LOG_ENTRIES = 500` 仅截断最旧界面日志（引擎回放日志不受影响），开放对战完整一局约 127 步均保留在界面日志内，动作日志含 `describeAction` 与成本文本。

### 18.4 「侦察」映射口径（无 scout 阶段）

- 第 3 版没有独立 scout 阶段（§2：部署即带 Conceal order）。v4 §4.6 的「侦察阶段先后手选择与侦察移动范围」按实际阶段映射，不编造 scout 动作：
  - 部署先手由 `start_deployment` 的掷骰决定，`choose_drop_zone` 选边（边缘部署带/部署区高亮），随后双方按批次逐模型 `deploy`（自动 Conceal）；对应旧版“侦察先后手与侦察部署范围”。
  - 每 TP 的先后手选择在 Strategy 阶段由 `roll_initiative` → `choose_initiative` 完成（TP1 双方各 +1CP；TP2+ 先手 +1CP、让出先手 +2CP，§6/[LR] p.1）；界面显示决定权/先手徽标与 CP 变化。
  - 步骤条 deploy 步标为「部署 / 侦察映射」，页脚与阶段 notes 明确此口径。
- 战略诡计（gambits）因本地无 ploy 数据只开放 `pass_gambit`，界面不编造 ploy 效果。

### 18.5 棋盘绘制与交互口径（`renderBoard.ts` / `BoardCanvas.tsx`）

- 引擎/状态坐标一律为英寸；只在 `computeBoardLayout`/`worldToCanvas`/`canvasToWorld` 换算成 CSS 像素（边距 18px，宽度夹在 320–1200px，按 30×22″ 等比例），绘制时乘 devicePixelRatio；`renderBoard` 是接收 2D context 与 `GameView` 的纯绘制函数，分层画棋盘底与 1″/6″ 网格、部署区/部署带、地形/目标/舱门/破障点/传送垫、移动射程圈、部署候选点与预览、移动目标与预览、攻击目标与掩体色、干员（阵营色、Order E/C/? 徽标、伤口条、Ready/Expended 透明度、激活/Guard/选中环、名字）、测距线与标签。
- `BoardCanvas`：`ResizeObserver`（缺失时退回 window resize）；`getContext("2d")` 失败或返回 null 时安全跳过绘制；指针按下/移动/抬起支持部署与移动拖动实时预览、松开时仅在合法预览存在时提交（非法提交在控制器内记拒绝日志），悬停实时预览，HTML5 干员卡拖放（dragOver 预览、drop 提交），测距拖动；pointer capture 访问包 try/catch 以兼容测试环境；`touchAction: none`。

### 18.6 棋盘边界拦截口径（Stage 14 仅 UI；Stage 17 已统一到引擎）

- M6 阶段的历史口径：引擎移动的 `canExecute`/`placeable` 只检查基座重叠与移动距离，不校验 30×22″ 棋盘边界；M6 在 `engineBridge.previewMove` 中先于 `action.canExecute` 用 `insideBoard`（基座圆完全位于棋盘内，按 `params.board` 与干员 `baseRadius`）拦截并返回“基座超出棋盘边界”。该限制当时只在 UI 预览路径生效，直接经引擎 `commit`/回放仍可能产生越界落点。
- **Stage 17（§21）已统一**：新增 `src/engine/board.ts` 的 `pointOnBoard` / `circleFitsOnBoard`，引擎 `placeable`（Reposition/Dash/Fall Back/Charge/finish_move/deploy）与传送目标 pad 落点、界面 `previewMove` / `previewDeploy` 共用同一几何口径；冻结旧回放回归仍得到同一终局哈希。该缺口已关闭。

### 18.7 测试与验收对照

- `tests/m6.test.ts`（28 项）：默认军表与桥接幂等；`dispatchAction` 非法/伪造动作不改状态并记 error；reset 种子校验；视图模型覆盖 setup/deploy/firefight/TP2/终局/gambit/counteract/Guard 窗口；部署/移动预览（Reposition/Dash/Fall Back/Charge/finish_move、反制 2″、越界拦截）；测距颜色/文本/轻掩体；Canvas 布局换算与分层绘制；**完整一局** setup→选边→部署→TP1–4→`game_end` 并 `replayGame` 校验。
- `tests/m6Architecture.test.ts`（6 项）：见 §18.2 的静态代码审查断言。
- `tests/m6Ui.test.tsx`（4 项，jsdom + @testing-library/react）：页面首屏渲染（12 枚干员卡、阶段、VP/CP、动作面板、激活序列、测距工具、日志）；真实点击开始部署与非法 Action 错误横幅/日志；画布点边选部署区、悬停合法预览、从干员卡拖放指定干员落位（验证落位的是选中干员而非默认第一名）、非法落点被拒绝并记录日志；测距拖动显示 6.00″ 读数与颜色且不改对局状态、拖动后清除读数、新开一局表单与空种子校验。jsdom 缺 Canvas 2D 与 DragEvent，测试用 `getContext → null` 与最小 `PointerEvent`/`DragEvent` 垫片（验证组件空安全）；绘制本身由 `tests/m6.test.ts` 用假 context 断言。
- 全量：`pnpm typecheck`、`pnpm test`（21 文件 333 项，其中 M6 38 项）与 `pnpm build` 均通过。

### 18.8 缺口与未做项（截至 Stage 14）

- 任务包/objective/VP/部署区/任务图数据在本地 [KA]/[TW] 中缺失：仅支持 `mode: "open_play"` 无任务开放对战；终局按 `vp_comparison` 工程口径（开放对战恒 0–0 平局）；界面无任务选择或 VP 计分输入。
- 无 ploy 数据：Strategy gambits 只能 Pass；`spend_cp`/战略诡计效果与任务数据相关能力保持 §12/§15/§16 的缺口。数据卡专属动作 `unique` 的通用重建工厂已在 Stage 21（§25）补齐（生产能力注册表为空）。
- LLM：可插拔 provider、备选链、意图解析与行为树在库层已由 §17 完成；M6 界面只提供本地开放对战操作，未做 LLM 设置页（提供商/地址/密钥/模型配置）、密钥加密存储、连通性测试 UI 或界面内 AI 接管/自动推演控制（v4 §5 的界面配置项待后续阶段）；不写死任何密钥，测试不联网。
- 3D 棋盘是 v4 可选项，本阶段未做；仅 Canvas 2D 主形态。
- 界面回放/战报导出、快照导入导出尚未接到 UI（引擎/重放/战报/快照能力已分别在 Stage 10/11 完成），整局回放仅保存在内存 store。——**已于 Stage 19（§23）接入**：右侧栏新增复盘面板（战报刷新、只读逐步回放查看、快照导出文本/粘贴导入），`UiGameSession.initial` 记录初始状态供重放统计；覆盖范围与未做项见 §23.5。
- 引擎层棋盘边界校验未统一（§18.6）——已于 Stage 17（§21）关闭；`survivedTps`、伤害输出统计等 §15 既有缺口不变。

## 19. M8 切片：知识库校验台实现口径（Stage 15，已实现）

依据：v4 §4.2（五类资料五种比法、四类差异、三条硬约束、数据结构与报告样例）、表 6-1 M8 行（无定时任务、无自动写库；构造上游哈希变化能产出 pending 候选；采纳数值类生成新快照且旧快照可回退；规则类与军表类无采纳按钮）、R4（SQLite 仅在服务端，Windows 用 Node 内置 `node:sqlite` 替代 better-sqlite3）、R5（零 `NEXT_PUBLIC_`，服务端文件/密钥不进 Client Component）。本阶段**不新增任何 Kill Team 规则取值**：数据卡基线与版本标识全部来自既有已核实资料（rules-notes §8/§13 与官方 PDF 轻量指纹），页面/接口/测试参数均为工程口径。

### 19.1 模块边界与技术选型

- **纯领域层 `src/knowledge/`**：`types.ts`（数据类型、v4 表字段、`KnowledgeError` 错误码）、`hash.ts`（规范 JSON、SHA-256、字段表/数据集哈希）、`diff.ts`（字段级与版本级差异分类、`isAutoAppliableCandidate`）、`snapshot.ts`（不可变快照载荷构造、目录命名、运行时解析与数据哈希校验）、`report.ts`（由当前台账即时生成报告文本，纯函数不写库）、`catalog.ts`（种子源目录与 Legionaries 基线字段表，构造自 `src/data/legionaries.ts` 的 `LEGIONARY_DATASHEETS`/`LEGIONARY_WEAPONS`）。
- **服务端层 `src/server/`**：`knowledgeStore.ts`（Node 内置 `node:sqlite` 的 `DatabaseSync`，数据库 `<rootDir>/db/kz.db`）、`knowledgeSnapshots.ts`（`snapshots/{ts}_{source}_{hash}/snapshot.json` 只增不改文件层）、`knowledgeProbe.ts`（默认离线探针：只读本地文件，不联网）、`knowledgeService.ts`（种子、手动检测、采纳、忽略、回退编排，可注入 `rootDir`/`now`/`probe`）、`knowledgeHttp.ts`（JSON 响应与错误码映射：400/404/409/422/500）。
- **API Route Handlers `src/app/api/knowledge/`**（全部 `runtime = "nodejs"`、`dynamic = "force-dynamic"`，无 `"use client"`，只 import `src/server`）：
  - `GET /api/knowledge/state`：只读台账视图；
  - `POST /api/knowledge/detect`：手动触发检测，可选请求体 `{ probes: { [sourceId]: UpstreamProbeResult } }` 构造上游轻量标识变化；
  - `POST /api/knowledge/candidates/[id]/accept`：采纳数值类候选（服务端二次校验，拒绝时 422 `MANUAL_ONLY`）；
  - `POST /api/knowledge/candidates/[id]/ignore`：忽略候选（不生成快照、不改活动数据）；
  - `POST /api/knowledge/snapshots/[id]/rollback`：回退到旧快照（新建回退快照）。
- **校验台页面 `/knowledge`**：`src/app/knowledge/page.tsx` 只转出客户端组件 `KnowledgeConsole.tsx`；后者仅 import `react`，只通过 fetch 调同源 `/api/knowledge/*`，不直接接触 SQLite/文件系统/引擎/知识层。首页 `GameShell` 头部增加「知识库校验台 →」链接，校验台提供「← 返回棋盘」链接。
- 默认单例仅在 Route Handler 收到请求时创建（`<rootDir>` 取 `KZ_DATA_DIR` 或 `process.cwd()`），模块加载阶段不写库、不建表、不生成快照；`db/`、`snapshots/` 均已被 `.gitignore` 忽略。`sources/` 保持只读（检测只读取 PDF/清单指纹，不回写任何源文件）；`parsed/` 本阶段未使用。

### 19.2 五类资料检测口径（v4 表 4-2）

1. **干员数据卡（`datasheet`，字段级）**：`team_legionary` 的本地基线与快照数据集字段表由已核实数据卡生成（`operative.legionary.<role>.*` 与 `weapon.legionary.<id>.*` 的 APL/MOVE/SAVE/WOUNDS/ATK/HIT/DMG/射程/规则数组/编成等）；上游字段表来自显式 `probes`/注入探针或离线清单 `data/sources/upstream/<source_id>.json`。字段级 diff 输出四类候选：
   - 数值变更 `value_change`：旧值与新值均为数值且非规则文本路径 → `auto_appliable = 1`；
   - 新增条目 `added`：旧值为空、新值为数值且非规则文本路径 → `auto_appliable = 1`；
   - 移除条目 `removed`：新值为空 → `auto_appliable = 0`；
   - 规则文本变更 `text_change`：非数值文本（含 `rules/abilities/keywords` 等规则路径）→ `auto_appliable = 0`。
   - 社区 BattleScribe 第 3 版仓库 `bsdata_kt` 因仓库名与许可待确认（v4 附录 B / R2）只登记为 `unknown` 空台账，不编造社区数据。
2. **已保存军表（`roster`，字段级）**：每个军表源登记 `rosterRefs`（引用数据源 id、字段路径、保存时值）；检测时用本次上游最新字段表逐条比对，引用条目被改值或移除即产出 `roster_stale` 候选（`auto_appliable = 0`，路径 `<被引用源id>::<字段路径>`），同时把军表源标 `stale`；拒绝采纳。当前 `.ros` 导入流程尚未与校验台 UI 接通，军表源通过服务 `registerSource`（含 `rosterRefs`）登记，测试覆盖该路径。
3. **核心规则（`core_rules`，版本级）**：只比版本号、批次号、发布日期、页数、条款目录指纹、文件哈希（`IDENTITY_FIELDS.core_rules`）；任何变化产出 `text_change` 候选（`auto_appliable = 0`），报告提示「打开新 PDF 核对变更页，确认后手动更新引擎参数」。种子含 `kt_lite_rules`、`kt_core_rules_update`、`kt_universal_equipment` 三份官方免费 PDF 的本地路径/版本/实测页数（3/9/7；`[UL]` 版本戳对齐 `KT3_PARAMS.edition = kt3-ulog-2026-11`）。
4. **任务包（`mission_pack`，版本级）**：比对版本号、批次号、发布日期、页数、条款目录指纹、**任务数量与任务清单**（`missionCount`/`missions`）及文件哈希；任何变化产出 `text_change` 候选（`auto_appliable = 0`）。种子 `killzone_armageddon`（[KA] 6 页）与 `killzone_tomb_world`（[TW] 9 页）记录 `missionCount = 0, missions = []`，如实反映本地免费 PDF 不含任务图与计分数据（§12），不编造任务。
5. **背景书（`lore`，台账级）**：只查书名、版本、是否齐套（`title/version/complete/fileHash`），变更仅更新台账状态并写入 info/warn 提示；**不产生任何规则候选**，`diffVersionIdentity("lore", ...)` 恒为空；不参与规则校验。种子源未内置 lore（本地无背景书 PDF），测试以 `registerSource` 登记后验证。

- **按渠道取轻量标识**：本地 PDF 渠道/官方下载渠道——若存在 `data/sources/upstream/<source_id>.json` 清单则按清单读取标识/哈希/（数据卡）字段表；否则版本级源读取本地 PDF 的 **SHA-256 文件哈希 + 页数（`/Type /Page` 计数，回退 `/Count` 最大值）+ 已知版本号**，不解析正文、不下载全文；数据卡源无 manifest 时返回「未检测」提示（不伪造差异）；`official_download`/`app`/`community_repo` 的标题/日期/批次/提交哈希均通过 manifest 字段或显式 `probes` 注入，接口本身不发起任何网络请求。测试用临时目录覆盖 manifest 约定、伪 PDF 指纹变化、官方 PDF 缺失提示。
- **检测报告**（`report.ts`）：对齐 v4 §4.2 报告样例，按源列出标题、类型/渠道、版本迁移或哈希短码、候选数量与 pending/accepted/ignored 分布，候选行含 `[数值]/[新增]/[移除]/[规则]/[军表]` 标签、`[可采纳]/[需人工]` 与处理提示；背景书显示台账说明。报告由当前台账即时渲染，不单独落库。

### 19.3 数据结构与不可变快照

- **SQLite 表**（`knowledgeStore.ts`）：`knowledge_source`（v4 全部 11 列：id/kind/channel/title/local_path/local_version/upstream_version/local_hash/upstream_hash/checked_at/status）、`diff_candidate`（v4 全部 9 列：id/source_id/diff_type/path/old_value/new_value/auto_appliable/decision/detected_at）、`snapshot`（v4 必需 id/created_at/source_id/diff_ids/note，并扩展 snapshot_dir/data_hash/payload_hash/parent_id/rollback_of 用于定位与完整性校验）；附加台账表 `source_details`（local_meta/upstream_meta/roster_refs）与 `knowledge_meta`（schema_version、active_snapshot_id、最近检测提示）。`PRAGMA foreign_keys = ON`，写操作使用 `BEGIN IMMEDIATE` 事务。
- **不可变快照文件**：每次建快照写入 `snapshots/{UTC时间戳}_{sourceId}_{dataHash前8位}/snapshot.json`（冲突时追加 `_2`、`_3`…）；目录用**非递归** `mkdirSync(dir)` 独占创建，文件用 `writeFileSync(..., { flag: "wx" })` 独占新建，文件层不含删除/改名/覆盖代码。载荷格式 `{ format: "kz.knowledge.snapshot", version: 1, id, createdAt, sourceId, diffIds, appliedCandidateIds, parentId, rollbackOf, note, dataHash, dataset }`。读取时核对 `format/version`、数据集重算哈希 `dataHash`、与 SQLite 索引行（id/createdAt/dataHash）一致、载荷规范哈希 `payloadHash` 一致；任何被改写或缺失均抛 `KnowledgeError("INTEGRITY")`（测试覆盖篡改快照文件）。
- 初始基线快照在首次构造服务且无源时种子生成（`sourceId = "seed"`，含 `team_legionary` 已核实字段表）；空根目录下官方 PDF 不存在时，版本级源以登记元数据入账、`status = unknown`，放入本地 PDF 后种子/检测按其指纹对齐。

### 19.4 检测流程与「无自动写库」约束

- 只有用户点击「运行检测（手动）」按钮（`onClick -> POST /api/knowledge/detect`）或外部显式调用该接口/服务 `detect` 才触发检测；无定时器、无 cron、无启动自动检测、无自动下载、无自动采纳（静态断言 + UI mock 测试验证首屏只 GET 一次、点击序列外无额外请求）。
- `detect()` 的写入范围仅限：插入新的 `pending` 候选、更新 `knowledge_source` 的 `checked_at/upstream_version/upstream_hash/status`、更新 `source_details.upstream_meta`、记录最近检测提示；**绝不修改活动数据集、不插入 snapshot 行、不写快照文件、不改变候选裁决**（静态切片断言检测函数体不含 `writeImmutableSnapshot/insertSnapshot/setActiveSnapshotId/updateCandidateDecision/acceptCandidate`；测试对比检测前后活动数据集哈希、快照列表与 `snapshots/` 全部文件字节完全一致）。
- 重复检测去重：同一 `(source_id, diff_type, path, new_value)` 已有 `pending` 候选时不重复插入；上游哈希未再变化时提示「无变化」。若候选已被忽略，重复同一上游保持忽略、不反复提醒；上游标识再次变化才会生成新候选。
- 报告与候选顺序确定性：字段路径字典序，候选 id 由 `sha256(源/类型/路径/旧值/新值/检测时间)` 截取生成，碰撞追加序号。

### 19.5 采纳 / 忽略 / 回退口径

- **采纳（仅数值类）**：服务端 `acceptCandidate` 再次执行 `isAutoAppliableCandidate`——必须同时满足 `source.kind === "datasheet"`、`auto_appliable === 1`、`diff_type ∈ {value_change, added}` 且 `new_value` 非空；规则类、任务包类、背景书、军表类、移除条目、文本变更一律 `422 MANUAL_ONLY`（候选保持 pending，不建快照、不改活动数据）。数值变更还校验当前活动值仍等于候选 `old_value`（否则 409 `CONFLICT` 提示重新检测），新增条目校验路径尚不存在；随后从活动快照复制数据集应用单条候选，写入新不可变快照（`parentId` 指向原活动快照，`diffIds = [candidate.id]`，`appliedCandidateIds` 为累计已采纳集合，`dataHash` 为整份数据集哈希），并在同一事务中标记候选 `accepted`、更新源 `local_hash/local_version/status`（仅当 `local_hash === upstream_hash` 且该源无其他 pending 时转 `ok`，否则 `stale`）与活动快照指针。
- **忽略**：只把候选 `decision` 改为 `ignored`，不写快照、不改活动数据；已处理候选再次采纳/忽略返回 409 `CONFLICT`（数值候选已忽略后不能再采纳）。
- **回退（旧快照可回退，「全部检测结果都可回滚」口径）**：`rollbackToSnapshot(targetId)` 不修改/不删除任何旧快照，而是用目标快照数据集新建一条 `sourceId = "rollback"` 的不可变回退快照（`parentId = 当前活动快照`、`rollbackOf = targetId`、`appliedCandidateIds = 目标快照的已采纳集合`、`note` 注明回退目标），再切换活动快照指针。候选裁决按 `appliedCandidateIds` 对账：当前 `accepted` 但不在目标集合中的候选重开为 `pending`（撤销采纳）；当前 `pending` 但已在目标集合中的候选恢复为 `accepted`（重新前进到该快照）；数据卡源的 `local_hash/status/local_version` 同步重算。目标为当前活动快照返回 409 `CONFLICT`，快照不存在返回 404。旧快照文件保持可读且仍可再次被选为回退目标。
- 回退/采纳后活动数据集是知识台账中的「已采纳数据」；引擎运行时的编译期数据卡（`src/data/legionaries.ts`）与历史回放**不会**被快照自动改写——将采纳结果落到引擎/代码仍需按变更内容人工改数据并跑全量测试（M9 口径，避免自动改逻辑）。

### 19.6 校验台界面（`/knowledge`）

- 顶部标题 + 固定 `edition` 展示、返回棋盘链接；硬约束横幅（检测只出 pending、仅数值类可采纳、规则/军表无采纳按钮、旧快照只增不改可回退）；手工检测按钮（请求中禁用并显示「检测中…」），旁边明示无定时任务/无自动写库；计数卡：知识源、待裁决、已采纳、已忽略、stale 源、快照；活动快照 id；最近一次检测提示列表。
- 候选差异表列出来源、类型 chip、字段路径、旧值 → 新值、裁决 chip、操作列：仅 `decision === "pending"` 且 `source.kind === "datasheet"` 且 `autoAppliable && (value_change || added)` 的行渲染「采纳（数值类）」按钮（即使服务端载荷异常把规则源标成可采纳，界面也按来源 kind 隐藏）；规则类/任务包/背景书/军表失效/移除/文本行只显示「需人工 · 无采纳按钮」+「忽略」按钮（`data-testid` 便于测试断言）；已处理行只显示结果说明。
- 快照面板按时间倒序列出快照 id、时间、source、diffIds、rollbackOf、备注、`snapshots/...` 路径与数据哈希短码；当前活动快照标「当前活动」且无回退按钮，其余旧快照提供「回退到此快照」按钮；回退成功后界面切换到新回退快照且旧快照仍列出。
- 知识源台账表列出标题/id/localPath、类型/渠道、状态、本地版本、上游版本、本地/上游哈希短码、上次检测时间；报告面板 `<pre>` 展示当前报告；错误横幅显示接口错误（如 422 规则类拒绝文案）可关闭，状态不变；页脚记录口径与待确认缺口。

### 19.7 测试与 M8 验收对照

- `tests/m8.test.ts`（13 项）：五类差异分类与 `isAutoAppliableCandidate`；版本级 diff 与 lore 空候选；规范哈希与快照载荷非法格式/哈希拒绝；`parseProbeOverrides` 形状校验；种子 7 源 + 基线快照落盘；构造上游数据集变化产出 4 类 pending 候选且活动数据/快照/磁盘文件不变 + 重复检测去重 + 报告含四类标记与版本迁移；版本级源哈希变化只产 `text_change` 非自动候选；采纳数值变更/新增各生成新快照、父链与 appliedCandidateIds 正确、重复采纳 409；回退新建回退快照并重开候选、旧快照文件字节不变、再前进恢复 accepted、错误码 409/404；忽略不写库且不可再采纳、快照文件篡改报 `INTEGRITY`；规则/任务包/移除/军表候选一律 `MANUAL_ONLY`、背景书只记台账不产候选、上游建表变化使军表 stale；默认离线探针 manifest + 本地 PDF 页数/哈希变化；官方 PDF 缺失提示不伪造差异；HTTP Route Handler 全流程（200/422/404/400 与状态载荷）。
- `tests/m8Ui.test.tsx`（3 项，jsdom + mock fetch）：首屏仅 GET 一次且 6 个候选行中只有 2 个数值类数据卡候选出现采纳按钮（规则/军表/移除/文本/伪造自动标记均无采纳按钮、显示「需人工 · 无采纳按钮」与忽略按钮）；活动快照无回退按钮、旧快照有；检测/采纳/忽略/回退点击后的 URL、方法、body 与界面更新逐项核对（1 GET + 4 POST，无轮询）；422 拒绝显示错误横幅且台账/快照不变、横幅可关闭。
- `tests/m8Architecture.test.ts`（8 项）：M8 文件齐全；无定时器/cron/调度依赖，检测只由按钮 onClick 触发，`detect` 函数体不写快照/不改候选裁决；`node:sqlite` 仅在 `knowledgeStore.ts`，客户端组件只 import react、API 路由只 import `src/server` 且 `runtime=nodejs`/`dynamic=force-dynamic`；零 `NEXT_PUBLIC_`，服务端/知识层不发起网络请求，客户端只 fetch 相对接口；快照文件层非递归 mkdir + `flag: "wx"` 且无删除/改名/覆盖，采纳与回退写入路径静态断言；采纳策略源码断言与界面按来源 kind 隐藏；三张核心表必需列齐全；首页/校验台互通链接与 M6 页面单入口不变。
- `tests/m6Architecture.test.ts` 保留 M6 全部断言，仅新增精确例外：`src/app/api/**/route.ts` 可 import 解析后位于 `src/server/` 的模块，其余 `src/app` 文件仍只允许 `src/app`/`src/ui`/Next/React/CSS。
- **表 6-1 M8 验收**：① 无定时任务、无自动写库——静态断言无定时器/cron，UI 首屏只 GET 一次，`detect` 只插 pending 与源对照元数据（测试验证快照/活动数据字节不变）；② 构造上游哈希变化产出 pending 候选——数据卡字段表 probes、版本级标识 probes、本地 manifest 与本地 PDF 指纹变化均覆盖；③ 采纳数值类生成新快照且旧快照可回退——服务/API/UI 三层覆盖，回退新建快照且旧文件保留、候选重开；④ 规则类与军表类无采纳按钮——UI 断言按钮不存在且服务端 422 拒绝，规则/任务包/移除/文本/军表全部 `MANUAL_ONLY`。
- 全量：`pnpm typecheck`、`pnpm test`（24 文件 357 项，其中 M8 24 项）、`pnpm build`（新增 5 个动态 API 路由与静态 `/knowledge`）均通过。

### 19.8 缺口与未做项（截至 Stage 15）

- 知识库检测严格离线：官方下载页/App 的标题+日期+批次、社区仓库提交哈希没有在线抓取（测试与本地默认运行不联网）；需通过 `data/sources/upstream/<source_id>.json` 清单或 POST `/api/knowledge/detect` 的 `probes` 显式提供上游轻量标识。社区 BattleScribe 第 3 版仓库名与许可仍待确认，`bsdata_kt` 保持 `unknown` 空台账。
- 校验台 UI 未提供手工编辑 probes/manifest 的表单，也没有候选差异勾选批量采纳（当前为逐条采纳）；`.ros` 导入/重建尚未接入校验台，军表源与引用台账通过服务层 `registerSource` 登记；`parsed/` 可重建缓存本阶段未实现（无需重建）。
- 采纳生成的知识快照不会被引擎运行时自动加载（`src/data/legionaries.ts` 为编译期数据，历史回放与 `edition` 不接受跨版本知识变更，N6）；把采纳结果落到引擎数据/代码与回放兼容性验证属于 M9 数据扩充阶段。规则/任务包/背景书只做版本与台账提示，不含 OCR/全文语义比对（符合 v4「细读必须人来」）。
- 背景书未内置种子源（本地无背景书 PDF）；任务包本地免费 PDF 无任务图/计分（`missionCount = 0`，§12/§18 缺口不变）；多用户/权限/并发编辑未做（本地单用户）；`node:sqlite` 在当前 Node 26 可用但属 Node 内置较新 API，升级 Node 时需回归验证。

## 20. M9 首切片：数据驱动队伍注册表与旧回放回归实现口径（Stage 16，已实现）

依据：v4 表 6-1 M9「数据扩充与打磨」（持续型）验收「**每加一支队伍 / 任务包，引擎单测全绿、旧回放不破**」。本地官方 PDF 只有 Legionaries 一支队伍、且 [KA]/[TW] 没有任务数据（§12），本阶段不编造第二支官方队伍或任务包，而是先落地「数据扩充」的工程基础：把队伍从硬编码改为注册表驱动，并用**仅测试用**的合成队伍与冻结的旧回放验证验收口径。本阶段**不新增任何 Kill Team 规则取值**：合成队伍只存在于 `tests/m9.test.ts` 夹具，不进入生产注册表；Legionaries 的数值、武器、编成与 Mark 规则仍逐条来自既有 [LG] 数据（§13）。

### 20.1 通用队伍模型与注册表（`src/data/team.ts`、`src/data/teams.ts`、`src/data/roster.ts`）

- **Schema**：`TeamDefinition { id, name, aliases?, killTeamSize, leaderCount, operativeChoice, datasheets, weapons, weaponOptions, archetypes?, factionRules?, source? }`；`TeamDatasheet` 含 `role/name/aliases?/apl/moveIn/save/wounds/keywords/abilities/allowedLoadouts/leader/unique/forbiddenChoices?/source?`；`TeamChoiceSystem { name, choices } | null` 表示干员级阵营选项系统（Legionaries 为 `{ name: "Mark of Chaos", choices: LEGIONARY_MARKS }`，无该系统的队伍为 `null`）；`TeamWeaponOption { id, name, weaponIds }`。`RosterTeam` 放宽为 `string`，`Roster<R extends string = LegionaryRole>` / `RosterOperative<R extends string = LegionaryRole>` 以默认泛型参数保持既有 Legionaries 调用与测试的类型兼容；`mark` 字段通用化解释为「队伍阵营选项 id」（Legionaries 为 Mark of Chaos；无选项系统的队伍应省略，填了即报错）。
- **定义完整性校验 `validateTeamDefinition`**：校验必填字段、id 与键一致、killTeamSize/leaderCount 合法且可编满（Leader 数据卡数量足够；非 Leader 若无重复可编入的数据卡则 unique 数据卡数量必须够）、`operativeChoice` 名称与非空且不重复、每张数据卡 `allowedLoadouts` 非空/无重复选项且引用的 `weaponOptions` 存在、每个 `weaponOptions.weaponIds` 非空/无重复且引用的 `weapons` 存在、禁止选项必须在 `choices` 内、武器基本形状（id/name/kind/atk/hit/dmg/rangeIn/rules）、数据卡名称与别名规范化后不得冲突。`buildTeamRegistry(teams)` 组装并校验注册表，拒绝重复 id 并冻结返回值；`getTeamDefinition` 只查自有属性（`constructor`/`__proto__` 等原型键不会命中）。不核对官方数值本身（那属于人工读官方 PDF 的职责）。
- **Legionaries 注册**：`LEGIONARY_TEAM_DATASHEETS` 由 `LEGIONARY_DATASHEETS` 派生（保留原文 `[LG]` source，去掉 `Legionary ` 前缀生成 `.ros` 短名别名，`forbiddenMarks` 映射为 `forbiddenChoices`）；`LEGIONARIES_TEAM` 直接引用 `LEGIONARY_WEAPONS`/`LEGIONARY_WEAPON_OPTIONS`/`LEGIONARY_MARKS`；`TEAM_REGISTRY = buildTeamRegistry([LEGIONARIES_TEAM])` 只注册这支官方队伍。
- **军表层改造（`roster.ts`）**：`validateRoster(roster, registry = TEAM_REGISTRY)` 按 `roster.team` 解析队伍并做全部编成校验（人数、Leader 数、unique、装备组合、阵营选项/禁用项、非负点数、id 唯一）；错误文案保留既有可读关键词（不支持/恰好 N/Leader/未知/装备组合/Mark of Chaos 等）。新增通用导出 `canonicalTeamLoadout` / `teamLoadoutWeapons` / `teamOperativeToEngine`；既有 `canonicalLoadout` / `loadoutWeapons` / `rosterOperativeToEngine` 作为 Legionaries 兼容入口保留（默认按 `LEGIONARIES_TEAM` 解析，行为与旧测试一致）；`rosterToOperatives(roster, teamId, { teams })` 按注册表转换并把阵营选项追加到 `keywords`（无选项队伍不加）。`LEGIONARY_KILL_TEAM_SIZE` 仍从 `roster.ts` 导出（定义移到 `teams.ts`）。
- **开局接入（`openPlay.ts`）**：`OpenPlaySetup` 泛型化并增加可选 `teams?: TeamRegistry`（默认 `TEAM_REGISTRY`），双方军表校验与转换均使用同一注册表；若队伍未注册则在开局前以「不支持的队伍」拒绝。引擎（`src/engine/**`）与界面（`src/ui/**`）**零改动**。

### 20.2 旧回放冻结回归（`tests/fixtures/legacy-open-play-replay.json`）

- 在 Stage 16 改代码之前，用既有 Stage 11–15 代码生成一份完整开放对战（6+6 Legionaries、4 TP、`game_end`）的 `ReplayLog` 冻结为 JSON fixture：seed `legacy-m7-open-play-baseline`、edition `kt3-ulog-2026-11`、133 步、`rngDrawn = 16`、终局 `stateHash = 2f274979…f86f32`。
- 测试用当前代码按同一 seed + 既有 `alphaRoster()`/`betaRoster()` 重建初始状态，`parse` 读回冻结日志后 `replayGame` 逐步重放：校验步数、终局 phase/tp/rngDraws 与终局哈希全部吻合；重放两次逐点 `hashes` 相同；`createReplaySession` 单步跑到末尾同样得到该终局哈希。任何未来改动若破坏旧日志的 Actions 重建、队伍转换或状态哈希，该回归会立刻失败。

### 20.3 测试与 M9 验收对照（`tests/m9.test.ts`，6 项）

- 注册表/定义校验：Legionaries 与合成队伍 `validateTeamDefinition` 为空；`TEAM_REGISTRY` 仅 `legionaries`、冻结、原型键返回 null；漏引用装备/武器、名称别名冲突、Leader 数不足、无法编满、选项重复、禁止未知选项、重复队伍 id 均被拒绝。
- 合成队伍军表校验：合法 2 人军表通过；未注册队伍、人数不符、缺/多 Leader、unique 重复、装备组合非法、未知角色、无选项队伍填写 mark 均给出对应错误。
- 合成队伍转换：属性/武器档案/关键词正确带入引擎，武器为独立副本不污染定义；未知角色抛 `RosterValidationError`。
- M9 核心验收：仅加一份 `TeamDefinition` + 注册表覆盖，不改引擎即可开局并打完 4 TP（部署选边 → 双方部署 → 每 TP Strategy/Firefight → `game_end` 0–0 平局），`replayGame` 与 `createReplaySession` 复现同一终局哈希——对应「每加一支队伍，引擎单测全绿」；冻结旧回放回归对应「旧回放不破」。
- 全量：`pnpm typecheck`、`pnpm test`（25 文件 363 项，其中 M9 6 项）通过。（Stage 17/18 后为 27 文件 377 项。）

### 20.4 缺口与未做项（截至 Stage 16）

- 仍无第二支官方队伍数据（本地官方 PDF 仅 Legionaries）与任务包数据（[KA]/[TW] 无任务图/objective/VP）；下一支持续切片可补任务包数据模型/校验与合成任务包回归，或在获得官方 PDF 后按同一注册表接入真实队伍与任务包。
- `.ros` 导入导出仍按 Legionaries 单 force 实现（§13.2/§13.4）；新增队伍需同步扩展 `.ros` 队伍识别与字段映射（或后续改为按 `TeamDefinition` 通用解析）。
- 知识库采纳结果与编译期 `src/data/legionaries.ts` / `TEAM_REGISTRY` 仍未自动同步（§19.5 口径不变：采纳后按变更内容人工改数据并跑全量测试）。
- M9 其他打磨项（战报伤害输出与中途 `survivedTps`、`unique` 动作重建、`updateOrderBelief` 历史接入、前端 LLM 设置页、UI 回放/战报/快照接入、`.rosz` 等）仍列在 §12/§15/§18，留待后续 Stage；引擎层棋盘边界统一已在 Stage 17（§21）完成，战报伤害输出与中途 `survivedTps` 已在 Stage 18（§22）完成，UI 回放/战报/快照接入已在 Stage 18/19（§22/§23）完成，任务包数据模型与合成任务包回归已在 Stage 20（§24）完成，`unique` 通用重建工厂已在 Stage 21（§25）完成，`.rosz` 只读导入已在 Stage 22（§26）完成，`updateOrderBelief` 历史接入已在 Stage 23（§27）完成。

## 21. M9 打磨切片：引擎层棋盘边界统一实现口径（Stage 17，已实现）

依据：[LR] p.1「a killzone – 30" x 22" game board」与 §18.6 记录的 UI/引擎口径差异。本阶段**不新增任何规则取值**，只把既有「基座完全位于棋盘内、允许与棋盘边相切」的几何保护从界面预览下沉到引擎动作层，使人类、AI、回放与界面预览走同一约束。

### 21.1 棋盘几何模块（`src/engine/board.ts`）

- `pointOnBoard(point, params)`：点是否在 `[0, widthIn] × [0, depthIn]` 闭矩形内（含边界；非有限坐标因比较失败返回 false），供选边/界面渲染判定。
- `circleFitsOnBoard(point, baseRadius, params)`：基座圆完全位于棋盘矩形内——圆心到四边的距离均不小于 `baseRadius`（浮点容差 `EPS = 1e-9`，允许与棋盘边相切）；坐标或半径非有限、半径为负返回 false。
- 该模块为纯函数，不含阶段/行动规则判断；所有棋盘边界口径只此一处。

### 21.2 引擎动作接入（`src/engine/actions.ts`、`src/engine/teleport.ts`）

- `placeable(state, op, to, params)` 在基座重叠检查（`overlapsAt`）之前先执行 `circleFitsOnBoard(to, op.baseRadius, params)`；调用方覆盖 Reposition、Dash、Fall Back、Charge、`finish_move`（经 `canStopAt`）与 `deploy`（使用 `ctx.params`）。落点在棋盘外时 `canExecute` 为 false，`commit` 返回拒绝且不扣 AP/不改状态。
- `planTeleport`：目标 pad 无人、需要 set up 在 pad 圆心时，先校验圆心处基座是否完全在棋盘内；越界返回 `{ ok: false, reason: "目标 pad 圆心使基座超出棋盘边界" }`，对应 Reposition/Fall Back/Charge 的传送均因 `canExecute` 失败被拒。目标 pad 有人发生互换时沿用占位干员既有站位（其本身应已在棋盘内）。
- 其余动作/阶段/费用与 RNG 逻辑不变；旧冻结回放（`tests/fixtures/legacy-open-play-replay.json`）所有合法落点均在棋盘内，重放终局哈希不变（旧回放不破）。

### 21.3 界面桥接复用（`src/ui/engineBridge.ts`）

- 删除重复的 `insideBoard` 与本地 `pointOnBoard` 实现，改为从 `src/engine/board.ts` 导入 `circleFitsOnBoard` / `pointOnBoard` 并继续重导出 `pointOnBoard`（保持 `tests/m6.test.ts` 等既有导入兼容）。
- `previewDeploy` 与 `previewMove` 使用 `circleFitsOnBoard`，越界时仍返回可读原因「基座超出棋盘边界」；界面与引擎对同一点位给出相同合法性与拒绝原因。

### 21.4 测试与验收对照（`tests/board.test.ts`，10 项）

- 几何：`pointOnBoard` 含边界、越界/非有限坐标拒绝、界面重导出为同一函数；`circleFitsOnBoard` 四边相切通过、向内 0.01″ 即拒绝、半径 0.5″/0″ 与 NaN/负半径边界。
- 引擎动作：Reposition 左/底边界出界拒绝且不改状态/不扣 AP、相切合法；Dash、Fall Back、Charge（出界落点即使满足距离且能进入敌方 control range 仍拒绝）、`finish_move`（出界拒绝且保留 `pendingMove`）均覆盖出界拒绝与相切合法。
- 传送：目标 pad 圆心越界时 `planTeleport` 拒绝、传送动作 `commit` 返回 `illegal` 且状态不变；相切 pad 可正常传送。
- 界面一致性：`previewMove` 对越界点与引擎动作同样拒绝并给出「基座超出棋盘边界」原因，对相切点均合法。
- 全量：`pnpm typecheck`、`pnpm test`（26 文件 373 项，其中 Stage 17 棋盘边界 10 项、Stage 16 M9 6 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 21.5 缺口与未做项（截至 Stage 17）

- 快照导入/外部直接构造的 `GameState` 不按棋盘边界重校验点位（快照 schema 仅校验字段形状）；边界约束作用于所有 Action 落点、部署与传送。若后续需要快照层拒绝越界点位，可在不改变合法回放的前提下追加。
- 传送 pad 自身坐标/半径仍可落在棋盘外（只校验传送落点基座完整在棋盘内）；地形、部署区自定义坐标为数据/夹具职责。
- §20.4 所列其余 M9 打磨项仍待后续 Stage。

## 22. M9 打磨切片：战报伤害输出统计与中途 `survivedTps` 修复（Stage 18，已实现）

依据：v4 §4.7「战报在此之上做统计：双方伤害输出、objective 控制时长、CP 消耗曲线、每枚干员的存活回合数」与 §15.3 记录的未统计项。本阶段**不新增任何规则取值**，也不改变任何动作的结算与 `GameState` 形状（旧回放终局哈希必须不变，M9「旧回放不破」）。

### 22.1 伤害观察者（`src/engine/types.ts`、`combat.ts`、`actions.ts`）

- **`DamageEvent`**：`{ kind: "shoot" | "fight" | "devastating" | "breach" | "hot"; sourceOperativeId; sourceTeam; targetOperativeId; targetTeam; amount; rawAmount; weaponId? }`。`amount` 是**实际扣除**的伤口（不超过目标当前值），`rawAmount` 是规则名义值。
- **`Context.damageObserver?: DamageObserver`**：可选回调，动作 `apply` 期间每实际扣伤一次回调一次。缺省时 `combat.ts` 与 `actions.ts` 的全部路径走原有 `applyDamage`，行为与引入前逐字节一致（`GameState` 不新增字段 ⇒ `stateHash` 不变）。`Combat.ts` 的 `recordDamage` 仅在 `observer` 存在时读 `findOperative` 与上报，`applyDamage` 本身未改。
- **接入点**：`resolveShootSequence`（Shoot 攻击骰伤害，主目标与 Blast/Torrent 次要目标）、`resolveShoot` 的 Hot 自伤（`kind: "hot"`，来源与目标均为攻击者）、`applyDevastating`（`kind: "devastating"`，主目标与距离内其他可见干员）、`resolveFight` 的 Strike 伤害（`kind: "fight"`，双方各自作为来源）、`actions.ts` 的 `breach` 对目标 2 区伤害（`kind: "breach"`）。`shoot` / `fight` / `hatchway_fight` / `on_guard_interrupt` / `breach` 从 `ctx.damageObserver` 透传。友军被 Blast 次要目标或 Devastating 命中时，事件按来源/目标的 `team` 原样上报（不在此层归类）。

### 22.2 重放选项（`src/engine/replay.ts`）

- `ReplayOptions.onDamage?: DamageObserver` 透传给每步 `commit` 的 `Context`；不传时与引入前一致。
- **中途起步的随机数基线**：`replayGame` 的累计 `rngDraws` 现在从 `initial.rng.drawn` 起算（此前按 0 起算，导致从 `initial.rng.drawn > 0` 的中途状态回放时报「随机数序号漂移」）。对从头（`drawn = 0`）的旧回放无任何影响（冻结旧回放回归不变）。

### 22.3 战报（`src/engine/report.ts`）

- 新增字段：`damageOutput / damageTaken / friendlyFire / selfDamage`（`Record<TeamId, number>`）、`operativeDamage`（逐干员 `{ id, team, dealt, taken, friendlyFire, selfDamage }`）、`damageSource: "replay" | "unavailable"`。
- 归类口径：`sourceTeam !== targetTeam` → 计入 `damageOutput[sourceTeam]` 与 `damageTaken[targetTeam]`；`sourceTeam === targetTeam` 且（`kind === "hot"` 或来源与目标同一干员）→ `selfDamage`；其余同队不同干员 → `friendlyFire`。不臆造：无 `initial + log` 时 `damageSource = "unavailable"`，各阵营与逐干员值均为 0 占位。
- **`survivedTps` 基数修复**：新增 `completedTps(state)`（`turning_point` → `tp - 1` 下限 0；`game_end` → `tp`；`setup/deploy` → 0）。有回放日志时初始名单的存活回合数以 `completedTps(initial)` 为基数，再叠加重放中结束的 TP 边界；无回放日志时 `final_state` 口径也改用 `completedTps(state)`（此前用 `state.tp`，会把进行中的 TP 算作存活）。从中途状态继续回放不再少算 `initial` 之前的 TP。

### 22.4 测试与验收对照（`tests/m9Polish.test.ts`，4 项）

- 射击：扫描种子挑一枪实际扣伤，`replayGame(..., { onDamage })` 采集到一条 `kind: "shoot"` 事件，`amount` 与目标实际掉血一致；战报 `damageOutput/damageTaken` 与逐干员 `dealt/taken` 对齐，`friendlyFire` / `selfDamage` 为 0；无回放时 `damageSource = "unavailable"` 且全为 0。
- Hot 自伤：扫描种子挑「攻击者掉血、主目标未受伤」的一枪，事件为 `kind: "hot"`（来源=目标=攻击者），战报计入 `selfDamage.alpha`，`damageOutput/damageTaken` 仍为 0。
- Blast 次要目标命中友军：主目标与友军同时扣伤，确认 `damageOutput.alpha > 0` 与 `friendlyFire.alpha > 0` 并存且 `operativeDamage` 分别归因。
- 中途 `initial`：TP2 策略阶段起步、只保留余下步骤的日志，`replayGame` 不再报随机数漂移且终局哈希与完整对局一致；`survivedTps` 为 4（TP1 基数 1 + 重放覆盖 3 个边界）；`final_state` 在 TP2 中途为 1、终局为 4。
- 全量：`pnpm typecheck`、`pnpm test`（27 文件 377 项，其中 Stage 18 新增 4 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 22.5 缺口与未做项（截至 Stage 18）

- 伤害事件只由**回放重放**产生（`onDamage`）；实时对局中 `commit` 未自动记录流水，因此战报必须先有 `initial + log` 才能统计伤害，`GameState` 保持无战斗流水形状。
- 无 `initial` 时 `operativeDamage` 只列当前仍在场干员（失能者已不在 `state.operatives`），与 `operatives` 的 `final_state` 口径一致。
- 伤害统计不含被超杀（overkill）的名义伤害、护盾类减伤（规则中无）、`stun`/`aplPenalty` 等非伤害效果；`rawAmount` 仅随事件给出，未进战报字段。
- §20.4 所列其余 M9 打磨项（`unique` 动作重建、`updateOrderBelief` 历史接入、前端 LLM 设置页、UI 回放/战报/快照接入、`.rosz`、任务包数据模型）仍待后续 Stage。（UI 回放/战报/快照接入已在 Stage 19 完成，见 §23；`unique` 动作重建已在 Stage 21 完成，见 §25；`.rosz` 已在 Stage 22 完成，见 §26；`updateOrderBelief` 历史接入已在 Stage 23 完成，见 §27。）

## 23. M9 打磨切片：战报 / 回放查看 / 快照接入界面（Stage 19，已实现）

依据：v4 §4.7（战报与回放）与 §4.6（界面必须给到的信息）延伸出的 M9 打磨项；§18.8 记录的「界面回放/战报导出、快照导入导出尚未接到 UI」。本阶段**不新增任何规则取值**，也不改任何动作结算；界面只调用引擎已有的只读查询与快照/重放入口，仍保持「UI 与引擎之间只有 Action 一个入口」（`commit` 只在 `engineBridge.applyAction` 出现一次，静态断言见 §18.2）。

### 23.1 桥接层只读查询（`src/ui/engineBridge.ts`）

- **`UiGameSession.initial?: GameState`**：`createUiGame` 现在记录对局初始状态，供战报重放统计（§22）与逐步回放查看；缺省时所有查询自动退化到只读终局口径，不抛错。
- **`reportForSession(session)`**：有 `initial` 时调用 `buildReport(state, { initial, log, params })`（重放校验 + 存活/伤害统计）；重放校验失败（日志与初始状态不符等）不抛错，改为退化为 `buildReport(state, { params })` 并在 `error` 返回原因，让界面显式提示而非展示不可信统计。返回 `{ report, replayed, error }`。
- **`exportSessionSnapshot(session)` / `restoreSessionSnapshot(raw, params)`**：包一层引擎 `snapshot.exportSnapshot` / `importSnapshot`（N6 跨版本与篡改仍由引擎抛 `SnapshotError`）。恢复时尝试用同一种子重建开放对战初始状态、用 `replayGame` 重放到终局并与恢复状态哈希比对：一致则带上 `initial`（恢复后可继续出重放战报/逐步回放），不一致则不带 `initial`（战报退化终局口径）。
- **`replayFrameAt(session, index)`**：只读重放到第 `index` 步（`createReplaySession(...).runTo(index)`），返回 `{ index, total, phase, tp, subPhase, activeTeam, activeOperativeId, stateHash, casualties, operatives }` 摘要；缺 `initial`、序号非整数/越界或重放校验失败返回 `null`（不抛错，不改会话状态）。`replayStepLabel(session, index)` / `replayLength(session)` 供列表展示。

### 23.2 控制器与 store（`src/ui/gameController.ts`、`src/ui/gameStore.ts`）

- `UiState` 增加 `report: ReportPanelState`（`open / report / replayIndex / replayFrame / snapshotText / snapshotNote`），初值均为空（未展开）。
- 新增纯状态机函数（全部经 `engineBridge` 只读查询，除快照导入外不改会话）：
  - `toggleReportPanel`：展开/收起（展开不自动重放，按需刷新）；
  - `refreshReport`：调 `reportForSession` 填面板，记 info 日志；失败时置 `error` 并记 error 日志；
  - `seekReplay(index)` / `replayStepBy(delta)`：只读重放到某步，越界/缺 initial/重放失败均返回 `error` 与 error 日志且**不改对局状态**；
  - `exportSnapshotText`：生成确定性快照文本到面板（**不写文件、不下载**，仅提示复制保存）；
  - `importSnapshotText(raw)`：空文本/非法 JSON/跨版本/篡改被拒时原样保留当前对局并记 error；成功则替换会话、清空选择与预览（面板保持当前展开状态、内容清空待刷新）。
- `dispatchAction` 成功后把复盘面板的 `report / replayIndex / replayFrame / snapshotText` 清空（保留 `open`），避免展示过期统计；不做每次动作自动重放（重放成本高）。
- store 只把上述函数接成 action（与既有 `dispatch` 同形），不新增任何引擎写入口。

### 23.3 复盘面板组件（`src/ui/ReportPanel.tsx`、`GameShell.tsx`、`globals.css`）

- 面板位于右侧栏（激活序列与对局日志之间）：折叠时一行提示；展开后分三块——战报（终局/VP/CP 结余与曲线/伤害输出/承伤/友军误伤/Hot 自伤/objective/干员存活/失能名单，`damageSource = "unavailable"` 时显式写「不可用，不臆造」）、回放查看（⏮ 初始 / ◀ 上一步 / 下一步 ▶ / 末尾 ⏭ + 当前步数 + 该步后摘要与下一步标签）、快照（导出文本 + 粘贴导入）。组件只读 `useGameStore` 与 `operativeLabel/teamLabel`，不 import 引擎/数据层（`tests/m6Architecture.test.ts` 白名单加入 `ReportPanel`）。

### 23.4 测试与验收对照（`tests/m9ReportUi.test.ts` 5 项、`tests/m9ReportUi.test.tsx` 3 项）

- 桥接：完整开放对战会话 `reportForSession` 走 replay 口径（12 枚 `alive && survivedTps === 4`、`damageSource = "replay"`、`steps` 等于回放步数）；无 `initial` 退化 `final_state / unavailable`；用错种子初始状态时 `replayed = false` 且 `error` 提示、不抛错。
- 回放帧：第 0 步哈希等于初始状态哈希、末步等于终局哈希；中间步为 `turning_point`；负数/越界/非整数/缺 `initial` 均返回 `null`；`replayStepLabel` 边界。
- 快照：导出确定性（再导出逐字符一致）→ 导入恢复后仍能重放战报与回放帧；跨版本（N6）抛 `SnapshotError`。
- 控制器：展开/刷新/回放跳转/导出/导入全链路；越界与非法输入只记 error 不改会话；推进对局后面板统计清空；回放第 1 步状态哈希与实战一致；导入恢复会话并重置面板内容。
- 组件（jsdom）：面板展开提示→刷新出 `report-body`→点 `开始部署` 后统计清空→重新刷新显示「回放步数 1」→下一步显示 `deploy` 帧且对局状态不被回放查看改动；快照导出文本含 `killzone-local/session` 与 edition、导入恢复回 `setup`、空/非法文本被拒且会话对象不变、拒绝进日志；折叠后面板只余提示。
- 全量：`pnpm typecheck`、`pnpm test`（29 文件 385 项，其中 Stage 19 新增 8 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 23.5 缺口与未做项（截至 Stage 19）

- 界面回放是「只读跳到第 N 步看摘要」，不把历史状态渲染回棋盘/不提供播放器式的对象动画；也不支持从该历史帧分叉重写对局（分支对局）。
- 快照导出/导入只走界面内的文本框（无浏览器文件下载/上传对话框，也不自动写盘）；导入后是否带回放 `initial` 取决于能否用同种子重建开放对战初始状态（非默认军表/任务模式对局会退化终局口径）。
- 界面仍只开无任务开放对战（无任务包、无 ploy 数据、`.rosz` 未支持）——与 §18.8/§12 一致。（任务包数据模型已在 Stage 20 完成，见 §24；`unique` 重建工厂已在 Stage 21 完成，见 §25；`.rosz` 已在 Stage 22 完成，见 §26；前端 LLM 设置页已在 Stage 25 完成，见 §29；棋盘界面内 AI 推演已在 Stage 27 完成，见 §31；界面仍未接任务选择。）

## 24. M9 打磨切片：任务包数据模型与合成任务包回归（Stage 20，已实现）

依据：表 6-1 M9「每加一支队伍 / 任务包，引擎单测全绿、旧回放不破」的另一半，以及 §12 第 1 行「任务包 objective/VP/部署区/任务图本地免费 PDF 无法补齐」。本阶段**不引入任何规则取值、不编造任务数据**：只建立任务包的数据模型与校验，并用**测试专用合成任务包**验证数据驱动路径；生产任务注册表有意为空。

### 24.1 任务包数据模型（`src/data/mission.ts`）

- **`MissionDefinition`**：`{ id, name, source, note?, dropZones: { slot, polygon }[], objectives: { id, kind, zone, source? }[], terrain: TerrainFeature[] }`；部署区 `slot` 固定 `alpha` / `beta`（对局两方），objective `kind` 沿用引擎既有 `primary` / `secondary`，地形沿用既有 `TerrainFeature`（不新增类型）。
- **`validateMissionDefinition(mission)`**（纯校验，返回错误清单）：`id`/`name`/`source` 必填非空（`source` 强制给出页码或标注 `synthetic`）；`dropZones` 必须恰好覆盖 alpha 与 beta、不得重复/未知 slot、多边形至少 3 点且坐标为有限数值；`objectives` 可空但 id 不得重复、`kind` 合法、zone ≥ 3 点；`terrain` 可空但 id 不重复、`kind` 属于既有 `TerrainKind` 全集、outline ≥ 3 点。
- **`buildMissionRegistry(missions)` / `getMissionDefinition(id, registry)`**：与 `buildTeamRegistry` 同形（冻结注册表、拒绝重复 id 与非法定义、只查自有属性防原型键）；**`MISSION_REGISTRY` 为空**（本地无任务数据，绝不内置假任务）。
- **`missionToSetupData(mission)`**：把定义**深拷贝**翻译成引擎既有状态字段形状（`dropZones` / `objectives`（`controller: null`、`controlledTps: {}`）/ `terrain`），不判定任务控制、不结算 VP（§14 口径不变）。
- **`checkMissionDropZonesOnBoard(mission, params)`**：部署区顶点是否都在 30″×22″ 棋盘内（数据自检，不替代引擎落点校验）。

### 24.2 任务模式开局（`src/data/missionGame.ts`）

- **`createMissionGame({ seed, alpha, beta, mission, params?, baseRadiusIn?, teams? })`**：先 `validateMissionDefinition` + `checkMissionDropZonesOnBoard`，再复用 `createOpenPlayGame` 建基础状态，最后覆盖 `mode: "mission"`、`dropZones`（任务给定，`choose_drop_zone` 因 `mode !== "open_play"` 被引擎闸门拒绝）、`objectives`、`terrain`。
- **GameState 形状不变**（不新增字段）⇒ `stateHash`、快照 schema、旧回放完全不受影响；任务计分仍不臆造：`settleTurningPointVp` 保持空钩子，终局仍 `basis: "vp_comparison"`（§14）。

### 24.3 测试与 M9 验收对照（`tests/m9Mission.test.ts`，5 项）

- 注册表：`MISSION_REGISTRY` 为空、原型键返回 null、冻结；合成任务定义自洽可注册查询、部署区在棋盘内。
- 校验：缺 id/name/source、缺 beta 槽位、slot 重复、未知 slot、objective kind 非法/重复 id/zone 不足 3 点/NaN 坐标、terrain kind 非法、部署区越界、注册表重复 id 与非法定义均给出对应错误。
- `missionToSetupData` 深拷贝：修改返回数据不污染任务定义。
- 开局：`mode=mission`、部署区/目标/地形来自任务、12 枚干员、VP 0–0；`start_deployment` 后 `choose_drop_zone` 被拒并给出「只在无任务开放对战合法」；非法任务定义与越界部署区在开局即抛错。
- M9 核心验收（任务包侧）：合成任务包完整对局 4 TP → `game_end`（VP 0–0、`vp_comparison` 平局），`replayGame` 两次逐点哈希一致、快照往返哈希一致且保留 objectives/terrain、战报聚合任务 objective（`controlledTps` 全 0，不臆造）且 12 枚存活 4 TP、`damageSource = "replay"`——对应「每加一个任务包，引擎单测全绿」；冻结旧回放回归（§20.2）仍通过对应「旧回放不破」。
- 全量：`pnpm typecheck`、`pnpm test`（30 文件 390 项，其中 Stage 20 新增 5 项）、`pnpm build` 均通过；冻结旧回放回归仍为 133 步、终局哈希 `2f274979…f86f32`。

### 24.4 缺口与未做项（截至 Stage 20）

- 生产任务数据仍为空：本地 [KA]/[TW] 只有地形页，任务图 / objective 坐标 / 部署区多边形仍需官方任务包 PDF（Stage 28 §32 已从 Hivestorm 官方 2 页 PDF 登记规则数据并接 VP 结算，但该 PDF 不含地图/坐标；生产 `MISSION_REGISTRY` 仍为空）。
- 任务计分在 Stage 20 时未实现；Stage 28（§32）起 `settleTurningPointVp` 已按数据条件结算 VP（Hivestorm transmitting 两条条件），但 `ObjectiveState.controller` 与 `controlledTps` 仍无引擎写入路径，INITIATE TRANSMISSION 动作与 objective 控制判定仍缺官方核心规则口径。
- 任务模式的部署区只按 `alpha`/`beta` 槽位给定（不支持按阵营位互换/镜像选择），且不做任务专属部署规则（如分批顺序差异）。
- 界面仍只开无任务开放对战（无任务选择 UI）；`.ros` 导入导出、LLM 设置页等缺口与 §12/§18.8/§23.5 一致。（`unique` 重建工厂已在 Stage 21 完成，见 §25；`.rosz` ZIP 只读导入已在 Stage 22 完成，见 §26。）

## 25. M9 打磨切片：数据卡专属动作 `unique` 的通用重建工厂（Stage 21，已实现）

依据：§12「快照与重放边界」与 §15.1「`unique`（数据卡专属动作，无工厂）不在 ActionSpec 覆盖范围内」记录的最后一个引擎层回放缺口。本地官方 PDF 只印了数据卡专属能力的**名称与简介**（[LG] p.1–3），没有任何数值/效果规则，因此本阶段**不实现任何真实数据卡能力**：只提供可序列化动作形状与重建机制，生产注册表为空，用**测试专用合成能力**验证整条链路。

### 25.1 能力定义与注册表（`src/engine/unique.ts`）

- **`UniqueAbilityDefinition`**：`{ id, name, apCost, target: "none" | "operative" | "point", canExecute?(state, ctx, args), apply(next, ctx, args), source }`。`source` 强制给出页码（合成数据写 `synthetic`）；`apply` 收到的是引擎已克隆的新状态，返回 `{ aborted: true, reason }` 时引擎丢弃新状态、不扣 AP（与其它动作同一口径）。
- **`validateUniqueAbilityDefinition` / `buildUniqueAbilityRegistry` / `getUniqueAbility`**：与队伍/任务注册表同形（冻结、拒绝重复 id 与非法定义、只查自有属性）。
- **`UNIQUE_ABILITY_REGISTRY` 为空**（没有官方数据就不提供任何能力）。
- **`uniqueAction(actorId, abilityId, args, registry, id?)`**：构造 `kind: "unique"` 的 `Action` 与可序列化 `spec`（`abilityId` + 可选 `targetId`/`to`）；未注册能力、缺目标干员、缺落点（或落点非有限数）直接抛错。局面合法性仍由引擎闸门（APL、每次激活一次、是否在激活中、counteract 的 1AP 限制）+ 定义自带的 `canExecute` 判定。
- **费用只支持 AP**：CP 费用的数据卡能力需要新的 `CpReason` 取值（牵动 `CP_REASONS` 与 CP 台账审计），等有真实数据再一并加入，不先编理由。

### 25.2 动作参数与重建（`types.ts`、`actionSpec.ts`、`replay.ts`）

- `ActionSpec` 增加 `unique` 变体：`{ id, kind: "unique", actorId, abilityId, targetId?, to? }`；`checkActionSpec` 校验 `abilityId` 必填非空、`targetId` 非空（若给）、`to` 为有限坐标（若给）。
- **`actionFromSpec(raw, params, { uniqueAbilities? })`**：`unique` 分支需传入能力注册表——**不传则抛 `ReplayError`**（说明生产注册表为空、无官方数据），传空注册表则报「未注册的数据卡能力」，定义要求目标而 spec 缺目标也明确抛错；绝不静默跳过。
- **`ReplayOptions.uniqueAbilities`** 由 `replayGame` 与 `createReplaySession` 透传到 `actionFromSpec`；不传时行为与引入前完全一致（旧日志无 `unique` 步骤 ⇒ 不受影响，冻结旧回放回归不变）。`createReplaySession` 现在也接受 `ReplayOptions`（此前只有三个参数）。
- `GameState` 形状不变、`snapshot` schema 不变：含 `unique` 步骤的会话可正常导出/导入（`step.action` 按 `ActionSpec` 校验与步骤头比对）。

### 25.3 测试与验收对照（`tests/m9Unique.test.ts`，9 项）

- 注册表：生产 `UNIQUE_ABILITY_REGISTRY` 为空、原型键返回 null、冻结；三条合成能力定义自洽可注册查询。
- 校验：空 id/缺 name/缺 source/`apCost` 非整数或负/`target` 非法/缺 `apply`/`canExecute` 非函数、注册表重复 id 与非法定义均给出对应错误。
- 工厂：未注册能力、缺少目标干员、缺少落点（含 NaN 落点）均抛错；构造的 `Action`/`spec` 形状正确且 `spec` 为独立拷贝；`actionFromSpec` 用同一注册表重建等价动作。
- 无目标能力：`commit` 扣 1AP、写入 `actionsUsed`、状态生效、不消耗随机数（`rngDraws = 0`）；同一动作第二次被闸门拒绝且状态哈希不变；`replayGame`（带注册表）与 `createReplaySession` 重放得到同一终局哈希。
- 需目标能力：0AP 可提交，`canExecute` 敌友限制与目标不存在时的拒绝（不抛错）；重放一致。
- 需落点能力：spec 经 JSON 往返保留坐标；**不传注册表**重放抛 `ReplayError`（提示「需要能力注册表才能重建」）、传空注册表提示「未注册的数据卡能力」、spec 缺落点提示「需要落点」。
- `checkActionSpec`：缺 `abilityId`、空白 `targetId`、不完整 `to` 均拒绝；合法 spec 规范化输出。
- 快照：含 `unique` 步骤的会话导出/导入后状态哈希一致、`step.action` 保留 `abilityId`/`targetId`，导入后带注册表重放到同一状态。
- 候选枚举：生产空注册表下 `enumerateCandidates` 不产出 `unique`；手动提交合成能力仍走同一套引擎闸门。
- 全量：`pnpm typecheck`、`pnpm test`（31 文件 399 项，其中 Stage 21 新增 9 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 25.4 缺口与未做项（截至 Stage 21）

- 生产仍无任何真实数据卡专属动作（[LG] 只印名称/简介，无规则文本）：能力注册表为空，`unique` 只能在测试中通过合成能力使用。
- `unique` 费用只支持 AP；CP 费用能力、按数据卡区分「本激活限一次」例外（`repeatExceptions`）或反制限制差异目前由数据层/调用方负责，引擎不特判。
- AI 候选枚举不产出 `unique`（无数据），效用评分也不为 `unique` 打分（评分表有占位项但无候选）。
- 数据卡能力的持久化（能力定义随对局存盘）未做：快照只存 `abilityId`，重放需调用方提供同一注册表。
- 其余 M9 打磨项（`updateOrderBelief` 历史接入、前端 LLM 设置页、任务计分）仍待后续 Stage。（`.rosz` ZIP 只读导入已在 Stage 22 完成，见 §26；`updateOrderBelief` 历史接入已在 Stage 23 完成，见 §27。）

## 27. M9 打磨切片：`updateOrderBelief` 历史信念更新接入（Stage 23，已实现）

依据：v4 §4.5 的 `updateOrderBelief(obs, history): Record<string, OrderDist>` 接口与 §12/§16.1/§17.4 记录的「`enemyOrderBelief` 只用先验、历史更新未接入」。本阶段**不引入任何规则取值**：v4 只给了「对手上一轮在 objective 附近没开枪 → 更可能是 conceal」这一个示意，规则书（[LR] p.1 / §4）只给出「Conceal 不能 Shoot/Charge」「Guard 要求 Engage」，并没有概率模型；下面的更新规则是**工程启发式**，在 `rules-notes` 里显式标注，不宣称是官方规则，也不读敌方真实 order。

### 27.1 公开历史与更新函数（`src/ai/observation.ts`）

- **`OrderHistoryAction = { actorId, kind, tp }`** 与 **`OrderHistory = { actions: readonly OrderHistoryAction[] }`**：只含公开字段（行动者、动作种类、TP），不含 order、骰点、隐藏台账。`historyFromActions(actions, tp)` 辅助构造。
- **`updateOrderBelief(obs, history)`**（纯函数、确定性）：
  1. 基线取 `initialBeliefs`（普通敌方 `0.5/0.5`，`onGuard` 敌方 `0.9/0.1`）；
  2. 只看 **当前 `obs.tp`** 的敌方在场干员动作（order 每个 TP 重新分配，[LR] p.1 ⇒ 旧 TP 证据作废）；
  3. 敌方本 TP 做过 **Shoot / Charge / Guard**（Engage 专属：Conceal 不能 Shoot/Charge，[LR] p.1；Guard 要求 Engage，[TW] p.7）⇒ 记为 `{ engage: 0.95, conceal: 0.05 }`；
  4. 敌方本 TP 有动作但不含 Engage 专属动作 ⇒ 略偏 Conceal `{ engage: 0.4, conceal: 0.6 }`；
  5. 本 TP 未行动 / 不在场 ⇒ 保留基线；其他阵营与未知 id 的动作忽略；
  6. 概率夹在 `[0.05, 0.95]`（保留为分布，避免期望值乘成 0/1），保留 3 位小数。
- **`observe(state, perspective, legalActions, params, { history? })`**：传 `history` 时把 `enemyOrderBelief` 换成 `updateOrderBelief(obs, history)` 的结果；**不传时与引入前完全一致**（纯先验）。观测形状（顶层键集合）、防泄漏断言（`assertObservationSafe`）都不变。

### 27.2 评分接入（`src/ai/utility.ts`）

- **`threatAt`** 用 `enemyOrderBelief[enemy.id].engage` 缩放该敌方的远程威胁：Conceal order 不能 Shoot ⇒ 期望暴露按 `P(engage)` 折算。先验 0.5/0.5 时比引入前低一半（正是「敌方可能 Conceal」的保守估计）；`onGuard` 敌方 0.9 时更高。

### 27.3 驱动接入（`src/ai/driver.ts`）

- `GameRuntime` 增加 `history: OrderHistoryAction[]`：每次成功提交（`takeStep`）后追加 `{ actorId, kind, tp }`（来自公开的 `AiStepRecord.tp` 与所选动作，不含骰点/order）。
- `decide`、行为树取观测与 `prepareLlmIntent` 的观测都把 `{ history: { actions: runtime.history } }` 传给 `observe`；历史只增不改 ⇒ 同种子同权重仍确定性（N2 不受影响）。

### 27.4 测试与验收对照（`tests/m9Belief.test.ts`，8 项）

- 不传历史仍为纯先验；空历史与先验相同；`updateOrderBelief` 返回防御性拷贝（改结果不影响观测）。
- Shoot / Charge / Guard 线索 ⇒ `0.95/0.05`（多线索叠加仍夹上限）；`reposition / dash / fight / end_activation` ⇒ `0.4/0.6`。
- 旧 TP 证据作废、友方与未知 id 忽略；`onGuard` 先验 `0.9/0.1` 在本 TP 无动作时保留、有 Engage 线索时同为 `0.95/0.05`。
- `observe(..., { history })` 把更新值放进观测；顶层键集合与无历史时一致；`assertObservationSafe` 通过；观测 JSON 不含种子原文、敌方视图不含 `order`。
- 信念影响评分：`threatAt` 对 Engage 线索升高、Conceal 线索降低，且差值按 `P(engage)` 线性（`(engage−neutral)/(neutral−conceal) = 0.45/0.1`）。
- AI 对局：`runAiGame` 同种子两次动作序列与终局哈希一致、`replayGame` 重放一致（N2 不受历史接入影响）。
- 全量：`pnpm typecheck`、`pnpm test`（33 文件 412 项，其中 Stage 23 新增 8 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 27.5 缺口与未做项（截至 Stage 23）

- 信念更新是**工程启发式**，不是官方规则；规则书没有概率模型，权重（0.95 / 0.4 与夹取区间）是调参数，未经对局校准。
- 只使用「Engage 专属动作」这一类公开线索；未使用「敌方本 TP 结束激活却没开枪」「与 objective 的相对位置」「曾进入掩体」等更细线索（v4 示意里提到 objective 附近未开枪，暂无任务数据可用）。
- `updateOrderBelief` 不改变候选枚举与合法动作（引擎闸门不看信念）；也不写入 `ReplayLog`/`GameState`（纯派生数据，重放不需要）。
- 前端 LLM 设置页、密钥加密存储与连通性测试 UI（v4 §5）与任务计分仍待后续 Stage。（LLM 提供商配置/密钥台账/连通性测试领域层已在 Stage 24 完成，见 §28；设置页 UI、服务端密钥存储与路由已在 Stage 25 完成，见 §29。）

## 28. M9 打磨切片：LLM 提供商配置、密钥台账与连通性测试领域层（Stage 24，已实现）

依据：v4 §5「模型配置入口」——「设置页上半是提供商列表，每张卡片显示名称、协议、地址、密钥尾号、最后一次连通性测试的结果和时间；点开表单能改地址、换密钥、跑测试」「密钥单独存表：一个密文、一个尾号、一个指纹。指纹用于判断这次提交的和库里的是不是同一把，相同就跳过重写」「连通性测试按类别回传：连得上 / 密钥不对 / 模型名不存在 / 被限流 / 网络不通 / 超时」。本阶段只做**纯领域层**（`src/ai/providerConfig.ts`）：不做 I/O、不联网、不内置加密算法、不读环境变量；设置页 UI 与真实密钥存盘留给后续 Stage。

### 28.1 配置与脱敏视图

- **`LlmProviderConfig`**：`{ id, name, protocol: "openai_compatible" | "anthropic", baseUrl, model, timeoutMs, keyTail }`。`validateLlmProviderConfig` 校验 id 格式、name/baseUrl/model 非空、baseUrl 是 http/https URL、timeoutMs 为正整数、keyTail 为 1..4 位字母数字或 null（不联网、不验密钥）。
- **`buildProviderView(config, secret, lastTest)`** 产出设置页卡片视图：`{ id, name, protocol, baseUrl, model, timeoutMs, secret: { tail, fingerprint, fingerprintShort } | null, lastTest: { category, label, ok, testedAt, elapsedMs, message } | null }`——**永不含明文密钥与密文**（`redactSecret` 同）。`lastTest.label` 用 `CONNECTIVITY_LABELS` 中文类别名。

### 28.2 密钥台账（一个密文 / 一个尾号 / 一个指纹）

- **`SecretRecord = { ciphertext, tail, fingerprint }`**；`keyTailOf(apiKey)` 取末尾 4 位（空串 → null）；`keyFingerprint(apiKey) = hashJson({ apiKey })`（与快照/状态哈希同规范，SHA-256）。
- **`buildSecretRecord(apiKey, cipher)`**：明文字符串不能为空；`ciphertext` 由调用方注入的 `SecretCipher { encrypt, decrypt }` 生成（算法与密钥材料由调用方/服务端决定，本模块不内置、不读环境变量）；尾号与指纹一并算出。
- **`secretMatches(record, apiKey)`**：指纹相同 ⇒ 同一把密钥（v4「相同就跳过重写」）。尾号相同但指纹不同的新密钥视为不同（测试覆盖）。

### 28.3 连通性测试按类别回传

- **`classifyProviderError(error)`**：把 `LlmProviderErrorKind` 一一映射为 `ConnectivityCategory`（`auth→auth_failed`、`model_not_found→model_not_found`、`rate_limited→rate_limited`、`timeout→timed_out`、`network→network_error`、`bad_response→bad_response`、`unknown→unknown_error`；`AbortError` ⇒ `timed_out`；其他 ⇒ `unknown_error`）——**不吞类别**。
- **`testConnectivity({ complete, timeoutMs, now? })`**：丢一次最小探测（system/user 各一句），用 `AbortController` + 计时器控制超时；成功 ⇒ `{ category: "ok", ok: true }`；非字符串返回 ⇒ `bad_response`；错误按 `classifyProviderError` 归类；**从不抛错**，返回 `{ category, ok, message, elapsedMs }`。
- **`resolveFallbackOrder(providers, primaryId, fallbackIds)`**：主模型优先、按 id 去重、忽略 null、报告未知 id，不修改入参——供设置页「任务指派表（主模型 / 备选链）」使用。

### 28.4 测试（`tests/m9ProviderConfig.test.ts`，10 项）

- 配置校验：合法配置通过（含 `keyTail: null`、`anthropic` + `http://localhost`）；id 非法/空、缺 name/baseUrl/model、baseUrl 非 URL、非 http(s)、timeoutMs 为 0 或小数、keyTail 非 1..4 位均给出对应错误。
- 密钥台账：尾号取末 4 位/短串/空串；指纹 64 位十六进制且同密钥相同、异密钥不同；`buildSecretRecord` 密文不含明文、可逆；`secretMatches` 判同一把；空密钥抛 `LlmConfigError`。
- 脱敏：`redactSecret` 与 `buildProviderView` 序列化后都不含明文密钥与密文；无密钥/无测试记录时为 null。
- 错误归类：七种 `LlmProviderErrorKind` 全部映射正确 + `AbortError` + 普通错误/字符串；`CONNECTIVITY_LABELS` 中文标签齐全且对应「密钥不对 / 模型名不存在 / 被限流 / 网络不通 / 超时」。
- 备选链顺序：主模型优先、去重、未知 id 报告、null 主模型、空列表；入参不被修改。
- 连通性：成功文本 ⇒ `ok`；非字符串 ⇒ `bad_response`；六种错误类别原样回传并带 message；超时 ⇒ `timed_out` 且 `AbortSignal` 被触发（不悬挂）。
- 真实 `createOpenAiCompatibleProvider` + 注入 `fetchImpl`（**不联网**）：HTTP 200/401/404/429/503/畸形响应分别归到 `ok / auth_failed / model_not_found / rate_limited / network_error / bad_response`，fetch 抛错归 `network_error`。
- 台账记录 JSON 往返形状一致；同尾号新密钥指纹不同 ⇒ 判为新密钥。
- 全量：`pnpm typecheck`、`pnpm test`（34 文件 422 项，其中 Stage 24 新增 10 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 28.5 缺口与未做项（截至 Stage 24）

- **未做设置页 UI**：`/settings` 页面、提供商卡片、表单与连通性测试按钮尚未实现（本阶段只有领域层）——**已于 Stage 25（§29）实现 `/llm` 设置页**；
- **未做持久化**：没有 SQLite 表（`llm_provider` / `llm_secret`）与 API 路由；`SecretCipher` 只有接口，没有内置实现（真实加密算法与密钥材料待服务端阶段确定）——**已于 Stage 25 补齐**（`src/server/llmStore.ts` + `/api/llm/*` + AES-256-GCM `createLocalSecretCipher`）；
- **未做任务指派落盘与 AI 接管**：`assignments` 只有视图结构与 `resolveFallbackOrder` 解析，未接 `runAiGameAsync` 的 provider 装配（指派落盘已在 Stage 25 完成，AI 装配仍未接）；
- 连通性测试只做最小探测（发一句 ping 看 HTTP 是否成功/类别），不验证模型是否按意图 JSON 格式输出；
- 设置页不存在的现状下，AI 仍走 `runAiGame`（无 LLM）或由测试注入 provider（§17 口径不变）。

## 29. M9 打磨切片：LLM 设置页 UI、服务端密钥存储与连通性测试路由（Stage 25，已实现）

依据：v4 §5「模型配置入口」（设置页上半提供商列表 / 下半任务指派表；密钥单独存表：密文、尾号、指纹；连通性测试按类别回传）与 §28 的领域层。本阶段把领域层接到 SQLite、HTTP 路由与界面，**不引入任何规则取值、不联网**（连通性测试只在用户点击时发出；测试全部注入 `fetchImpl` 打桩）。

### 29.1 服务端存储（`src/server/llmStore.ts`，`node:sqlite`，仅服务端）

- 与知识库共用 `<rootDir>/db/kz.db`（同 `KZ_DATA_DIR`），表名独立：`llm_provider`（id/name/protocol/base_url/model/timeout_ms/最后一次测试五列/updated_at）、`llm_secret`（**provider_id → ciphertext / tail / fingerprint / updated_at**）、`llm_assignment`（purpose → primary_id / fallback_ids）。
- **`createLocalSecretCipher(rootDir)`**：AES-256-GCM 本地加密，主密钥取 `KZ_LLM_MASTER_KEY`（64 位十六进制）或首次生成 `<rootDir>/db/llm.key`（0600）；密文形如 `v1:<iv>:<tag>:<data>`，每次随机 IV（同明文密文不同，指纹用于判同一把）。明文只在服务端内存里短暂存在，**不入库、不出响应、不进日志**。
- 读写接口：`listProviders / getProvider / upsertProvider / saveSecret / clearSecret / deleteProvider / saveLastTest / listAssignments / saveAssignment`。`LlmProviderConfig.keyTail` 不单独落库（读数时由 `llm_secret.tail` 派生，避免两处不一致）。

### 29.2 服务编排（`src/server/llmService.ts`）

- **`LlmSettingsService`**（可注入 `rootDir / now / cipher / fetchImpl`）：
  - `getState()` 返回**脱敏**状态 `{ generatedAt, edition, providers: ProviderView[], assignments, notices }`——`ProviderView.secret` 只有 `tail` 与 `fingerprintShort`，**永不含密文与明文**；
  - `saveProvider(input)`：校验配置（`validateLlmProviderConfig`）→ upsert → 若给了 `apiKey`：与库里指纹相同则**跳过重写**（v4 §5）并在 `notices` 里写明「跳过重写」，否则写新密文/尾号/指纹；未给 `apiKey` 保留原密钥；
  - `clearSecret(id)` 只删密钥保留配置；`removeProvider(id)` 连配置带密钥一起删；
  - `testProvider(id)`：用存储配置 + 解密出的密钥经 `src/ai/llm.ts` 的 provider 工厂（`fetchImpl` 可注入）发一次最小探测，按 `ConnectivityCategory` 归类并把 `{ category, ok, testedAt, elapsedMs, message }` 写回 `llm_provider`；**所有失败都落类别、不抛错**（无密钥 ⇒ `auth_failed` 并提示先填密钥；解密失败 ⇒ `unknown_error`）；找不到 id 才抛 `LlmSettingsError("NOT_FOUND")`；
  - `saveAssignment(purpose, primaryId, fallbackIds)`：主模型与备选 id 必须都在提供商列表里，重复备选去重；
  - `resolveProvider(id)`：**仅供服务端 AI 装配**，解密出明文构造 `LlmProvider`（未接入 `runAiGameAsync`，见 §29.5）。
- **单例** `getDefaultLlmService()` / `resetDefaultLlmServiceForTests()`（与知识库同形：只在请求时创建，不在模块加载时写库）。
- `src/server/llmHttp.ts`：`llmJsonOk / llmJsonError / readLlmJsonBody`（`NOT_FOUND→404`、`BAD_INPUT→400`、`CONFLICT→409`、`INTERNAL→500`）。

### 29.3 API Route Handlers（`src/app/api/llm/`，全部 `runtime = "nodejs"` + `dynamic = "force-dynamic"`，只 import `src/server`）

| 路由 | 方法 | 作用 |
|---|---|---|
| `/api/llm/providers` | GET | 读脱敏状态 |
| `/api/llm/providers` | POST | 保存（新增/更新）提供商；`apiKey` 可缺省（保留原密钥） |
| `/api/llm/providers/[id]` | DELETE | 移除提供商（含密钥） |
| `/api/llm/providers/[id]/test` | POST | 跑连通性测试并按类别落库 |
| `/api/llm/providers/[id]/secret` | POST | 清除该提供商密钥 |
| `/api/llm/assignments` | POST | 保存任务指派（主模型 + 备选链） |

协议取值由路由先行校验（`openai_compatible` / `anthropic`），非法即 400 `BAD_INPUT`。

### 29.4 设置页 UI（`src/app/llm/LlmSettings.tsx` + `src/app/llm/page.tsx` + `globals.css`）

- 客户端组件只 import `react`（静态断言），只通过 `/api/llm/*` 读写，**从不接触密文、明文密钥或数据库**；无定时器（`setInterval`/`setTimeout` 静态断言为空）。
- 界面分三块：提供商卡片列表（名称、id、协议中文名、地址、模型、超时、`密钥尾号 + 指纹短码` 或「尚未登记密钥」、最后测试类别 chip + 时间 + 耗时 + 消息，以及**连通性测试 / 清除密钥 / 编辑 / 移除**按钮）、新增或修改表单（id/名称/协议/地址/模型/超时/API Key，Key 用 `type="password"` 且留空表示保留原密钥；编辑回填但不回填密钥）、任务指派表（用途 + 主模型 id + 备选链逗号分隔）。
- 顶栏加「LLM 设置 →」入口（`GameShell.tsx` `data-testid="llm-link"`）。所有写操作都只在按钮点击时触发；服务端 400/404 显示错误横幅且台账不变。

### 29.5 测试与验收对照（`tests/m9LlmSettings.test.ts` 8 项、`tests/m9LlmUi.test.tsx` 5 项、`tests/m8Architecture.test.ts` 追加断言）

- 服务端：保存写入 SQLite + 本地加密密钥表，响应与落库字节都不含明文；同密钥跳过重写、换密钥换尾号/指纹、缺省保留原密钥、清密钥/移除提供商；非法配置 `BAD_INPUT`、缺 id `NOT_FOUND`；**重开服务后配置/密钥/指派仍在**；任务指派校验（未知主模型/备用 id、空 purpose、去重）。
- 连通性：注入 `fetchImpl` 验 `200→ok`、`401→auth_failed`、`404→model_not_found`、`429→rate_limited`、`503→network_error`、fetch 抛错 `network_error`、永不响应 `timed_out`、无密钥 `auth_failed`、找不到 id 抛 `NOT_FOUND`；结果带 `testedAt/elapsedMs/message` 并写回台账；`resolveProvider` 能解密、清密钥后为 null。
- 路由：GET/POST/`[id]`/`test`/`secret`/`assignments` 全流程与 400/404 状态码；POST 非法协议与非法 JSON 都是 400。
- 界面（jsdom）：首屏只 GET 一次且 30ms 后无第二次请求；卡片渲染协议/地址/模型/超时/尾号/指纹短码且无 `sk-` 明文；点测试才 POST 并显示「密钥不对 + 耗时 + HTTP 401」；表单保存提交体含 `apiKey`，留空则不带该字段；400 显示错误横幅且卡片不变；指派保存后显示列表；空列表提示；编辑回填不回填密钥；移除发 DELETE。
- 架构断言（`m8Architecture.test.ts` 扩展）：`node:sqlite` 允许清单加入 `src/server/llmStore.ts`；API 路由由 5 条扩为 **10 条**（知识库 5 + LLM 5），全部 nodejs+dynamic、只 import `src/server`、不直接处理 `ciphertext/decrypt`、零 `NEXT_PUBLIC_`；`LlmSettings.tsx` 只依赖 `react`、无 FS/加密/定时器、只走 `/api/llm/*`；服务端 LLM 模块不依赖 UI/Next/React。
- 全量：`pnpm typecheck`、`pnpm test`（36 文件 435 项，其中 Stage 25 新增 13 项）、`pnpm build`（新增 `/llm` 页面与 5 条 `/api/llm/*` 路由）均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 29.6 缺口与未做项（截至 Stage 25）

- **AI 尚未自动使用已存配置**：`resolveProvider` 只供服务端装配；`runAiGameAsync` 的 provider 装配（按 `llm_assignment` 的 primary/fallback 顺序 + `resolveFallbackOrder` 组链）与界面「AI 接管 / 自动推演」按钮未接——**已于 Stage 26（§30）接通服务端装配与自演路由**，棋盘界面内的 AI 接管按钮仍未做。
- 任务指派表是单一用途的简单表单（未做拖拽排序、多用途下拉）；`llm_assignment` 只存 id，不校验删除提供商后留下的悬空引用（界面显示原样 id）。
- 连通性测试只发一句 ping 看 HTTP 成败/类别，不校验模型输出是否符合意图 JSON 格式；测试耗时依赖真实网络，测试用注入 fetch 或 20ms 超时。
- 密文主密钥 `KZ_LLM_MASTER_KEY` / `db/llm.key` 是本地自管方案（无 KMS/轮换）；`.gitignore` 已忽略 `db/`，主密钥文件不会入库。
- 任务计分仍缺官方数据（§12），3D 棋盘（可选）未做。（AI 使用已存配置已在 Stage 26 完成，见 §30。）

## 30. M9 打磨切片：AI 使用已保存的 LLM 配置与服务端自演（Stage 26，已实现）

依据：§29.6 的「AI 尚未自动使用已存配置」缺口——`LlmSettingsService.resolveProvider` 只供服务端装配，`runAiGameAsync` 没有从 `llm_assignment` 拿 provider 的路径。本阶段把「设置页存的配置 ⇒ 解密 ⇒ 备用链 ⇒ `runAiGameAsync` ⇒ `ReplayLog.llmWeights`」整条链路接通并端到端验证，**不新增规则取值、不联网**（测试注入 `fetchImpl`）。

### 30.1 就绪度与备用链装配（`src/server/llmService.ts`）

- **`LlmReadyRow = { purpose, ready, chain, skipped }`** 与 **`readinessFor(assignment)` / `listReadiness()`**：用 `resolveFallbackOrder` 按「主模型 → 备选链」排序去重后，有密钥台账记录（`llm_secret` 存在）的 id 进 `chain`（保持顺序），无密钥的进 `skipped`，未知 id 追加进 `skipped`；`ready = chain.length > 0`。只看配置与密钥台账，不发网络请求。`getState()` 新增 `readiness` 字段（与 `assignments` 一一对应）。
- **`resolveAssignmentProvider(purpose)`**：按 `readinessFor` 的 `chain` 逐个解密构造 provider；**解不开（密文损坏）的节点被跳过而不阻断后面的节点**；单个节点直接用，多节点用 `createFallbackChainProvider` 包成备用链（`requestBudget` 等于节点数，主模型超时/报错自动落到下一个备选，§17 口径）。没有任何可用节点返回 `{ provider: null, chain: [], skipped }`。

### 30.2 服务端 AI 自演（`src/server/llmAi.ts`）

- **`runServerAiGame({ service, seed, purpose?, llmTimeoutMs?, maxSteps?, behaviorTree? })`**
  1. `resolveAssignmentProvider(purpose ?? "firefight")` 拿 provider；
  2. 调 `runAiGameAsync`（`defaultAlphaRoster()` vs `defaultBetaRoster()`，`KT3_PARAMS`）：**有 provider 就带上 `llm`**，没有就按 N1 的无 LLM 路径跑完（**不发任何网络请求**）；
  3. 返回 `ServerAiGameSummary`：`{ seed, purpose, chain, skipped, llmUsed, hash, commits, decisions, fallbacks, llmFallbacks, phase, tp, llmLog, llmWeightTps }`（`llmWeightTps` 是 `ReplayLog.llmWeights` 的键升序，供核对每个 TP 的权重都落了盘）。
- **路由** `POST /api/llm/ai-game`（nodejs + force-dynamic，只 import `src/server`）：请求体 `{ seed, purpose?, llmTimeoutMs?, maxSteps?, behaviorTree? }`，`seed` 为空或非法 JSON ⇒ 400 `BAD_INPUT`；**没有任何可用提供商也返回 200**（`llmUsed: false`，按无 LLM 路径跑完）。显式触发，无定时任务。

### 30.3 设置页（`src/app/llm/LlmSettings.tsx`）

- 任务指派列表每行显示**就绪度**（`就绪 是/否 · 可用链 a → b · 跳过 c`）；新增「AI 自演（用已存配置）」面板：种子输入 +「跑一局 AI 自演」按钮，点击才 `POST /api/llm/ai-game`，展示终局/步数/兜底次数/提供商链/LLM 权重 TP/哈希前缀。
- 仍只依赖 `react`、只走 `/api/llm/*`、无定时器、不接触密文（既有架构断言继续覆盖）。

### 30.4 测试与验收对照（`tests/m9LlmAi.test.ts` 8 项、`tests/m9LlmUi.test.tsx` 新增 1 项、`tests/m8Architecture.test.ts` 路由数 10→11）

- 就绪度：有密钥的进 `chain`、无密钥/未知进 `skipped`；主模型无密钥但备选有 ⇒ 仍 ready；全无密钥 ⇒ not ready；多指派按 purpose 排序列出。
- 装配：单节点直接返回（名含模型）；双节点包成 `chain(...)` 且 `requestBudget = 2`；无指派/无可用节点 ⇒ `provider: null`；篡改密文后该节点被跳过、后面的备选仍可用（`readiness` 仍把它算在 chain 里，实际装配跳过）。
- 自演（带 LLM）：注入 200+合法意图 ⇒ 走到 `game_end`、`llmUsed = true`、`llmWeightTps = [1,2,3,4]`、`llmLog` 4 条均非 fallback、`llmFallbacks = 0`、`fallbacks = 0`、provider 调用恰好 4 次；**同种子再跑终局哈希一致（N2）**。
- 自演（无提供商）：**不发任何网络请求（调用次数 0）**，`llmUsed = false`，终局哈希与离线 `runAiGame` **完全一致**（无 LLM 路径未被改变）。
- 自演（LLM 返回非法 JSON）：整局仍到 `game_end`，`llmLog` 4 条全标 `fallback`、`llmFallbacks = 4`、`fallbacks = 0`、权重键仍记录（默认权重）。
- 重放：用 `resolveAssignmentProvider` 的 provider 直接跑 `runAiGameAsync`，`replayGame(start, replay)` 终局哈希与 `result.hash` 一致、`llmWeights` 键为 `[1,2,3,4]`。
- 路由：缺 seed / 非法 JSON ⇒ 400；无提供商 ⇒ 200 且 `llmUsed: false`；保存提供商 + 指派后 GET 状态带 `readiness`。
- 界面（jsdom）：显示「就绪 是 · gateway · 跳过 no-key」；点「跑一局 AI 自演」发 `POST /api/llm/ai-game` 并显示摘要（`game_end`、步数、提供商链、`LLM 权重 TP 1,2,3,4`、哈希前缀）。
- 全量：`pnpm typecheck`、`pnpm test`（37 文件 444 项，其中 Stage 26 新增 9 项）、`pnpm build`（新增 `/api/llm/ai-game` 路由）均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 30.5 缺口与未做项（截至 Stage 26）

- **仅服务端触发**：自演只在设置页点按钮（`POST /api/llm/ai-game`）时跑；**棋盘界面里没有「AI 接管 / 自动推演一局」按钮**，人类对局的 `session` 也没有接 `runAiGameAsync`——棋盘界面内的**无 LLM** AI 推演已在 Stage 27（§31）补上；「带 LLM 接管当前会话」仍未接。
- 自演只跑默认双方军表（`defaultAlphaRoster` / `defaultBetaRoster`）的开放对战，不接任务模式（§24）或自定义军表。
- 指派用途（purpose）是自由字符串，没有内置枚举（如 `firefight` / `deploy`）；自演固定按一个 purpose 取链。
- `resolveAssignmentProvider` 每次调用都重新解密构造 provider（无缓存），高频调用会有轻微开销；对局内是每 TP 一次调用，不构成问题。
- 任务计分仍缺官方数据（§12）；3D 棋盘（可选）未做。

## 31. M9 打磨切片：棋盘界面内的 AI 推演（Stage 27，已实现）

依据：§30.5 的「棋盘界面里没有 AI 接管 / 自动推演按钮」缺口。本阶段把 M4/M5 的 AI 决策层接到 2D 棋盘界面，**不新增规则取值**，也**不新增引擎写入口**：AI 只负责「挑一个动作」，提交仍走既有的 `dispatchAction → applyAction → commit` 单入口（`tests/m6Architecture.test.ts` 的静态断言继续成立）。

### 31.1 单步决策出口（`src/ai/driver.ts`）

- 新增 **`AiTurnState = { tpWeights, history }`**（`createAiTurnState(replay?)` 从回放日志取 `llmWeights` 作权重、历史为空）、**`AiChoice = { action, source, totalScore }`**、**`chooseAiAction(state, params, turn?, options?)`**（纯选动作：调用同一套 `decide`，无候选时返回 `fallbackAction`；不提交、不改状态、不掷骰）、**`recordAiHistory(turn, action, tp)`**。
- 与整局 `runAiGame` / `runAiGameAsync` 共用 `decide`、兜底策略、权重合并与 §27 公开历史，因此**决策口径完全一致**（测试里同种子终局哈希相同）。
- 顺手把 `driver.ts` 的 `node:perf_hooks` import 去掉，改用全局 `performance`（让 UI 侧经桥接层引用该模块时不再牵着 Node 内建）。

### 31.2 桥接层与控制器（`src/ui/engineBridge.ts`、`gameController.ts`、`gameStore.ts`）

- `engineBridge` 只导出只读包装：`aiNextAction(session, turn?)`（`chooseAiAction` 转发）、`newAiTurn(session)`、`extendAiTurn(turn, action, tp)`，并重导出 `AiChoice / AiTurnState / DecisionSource`。
- `UiState` 增加 `ai: AiTurnState`：`createInitialUiState` 用 `newAiTurn` 初始化；`dispatchAction` 成功后把该动作追加进公开历史（`extendAiTurn(state.ai, action, prev.tp)`）——**人类动作与 AI 动作同样进历史**（§27 的 order 信念口径）。
- 控制器新增两个纯状态机函数（每一步都经 `dispatchAction`）：
  - **`aiStep(state)`**：`aiNextAction` 挑动作 → `dispatchAction` 提交 → 追加一条「AI 推演」info 日志（含来源与评分）与 notice；对局已结束时拒绝并记 error；被引擎拒绝时把拒绝详情写进日志（不改状态）。
  - **`aiAutoPlay(state, maxSteps = AI_AUTO_MAX_STEPS)`**：循环 `aiStep` 到 `game_end`；若某步没有推进（状态未变）立即停下并报错避免死循环；到上限仍未结束则明确报错「超过步数上限 N」（不静默截断）；完成时记「AI 自动推演完成」info。
- `gameStore` 把 `aiStep` / `aiAutoPlay` 接成 action（与既有 action 同形）。

### 31.3 面板（`src/ui/AiPanel.tsx`、`GameShell.tsx`）

- 右侧栏在动作面板下方新增「AI 推演」面板：`AI 推演一步` / `AI 自动推演到终局` 两个按钮 + 一行提示（无 LLM；同种子同局面动作一致；每步仍经 Action 单入口）。对局结束时两按钮禁用、提示改为「对局已结束」。
- 组件只读 `useGameStore`，不 import 引擎；`tests/m6Architecture.test.ts` 的组件白名单加入 `AiPanel`。带 LLM 的自演仍在 `/llm` 设置页的 `POST /api/llm/ai-game`（§30），界面内不发起网络请求。

### 31.4 测试与验收对照（`tests/m9AiTakeover.test.ts` 7 项、`tests/m9AiUi.test.tsx` 2 项）

- `aiStep`：setup → deploy 一步，回放 1 步、日志有 action + 「AI 推演」info、公开历史记 `{actorId:"system", kind:"start_deployment", tp:0}`。
- `aiAutoPlay`：到 `game_end`（TP 4、有 result）、步数 > 50、历史长度 = 回放步数、`replayGame(initial, replay)` 终局哈希与实战一致（N2）。
- 与整局驱动同口径：`aiAutoPlay(createInitialUiState(seed))` 的终局哈希与 `runAiGame({seed, ...})` 的 `hash` **相同**，动作种类序列也相同。
- 确定性：同种子两次 `aiAutoPlay` 的 `actionId` 序列与终局哈希一致。
- 结束后：`aiStep` 拒绝（状态不变、error + error 日志）；`aiAutoPlay` 直接返回。
- 上限：`aiAutoPlay(ui, 3)` 停在非终局、error 含「超过步数上限 3」、回放恰 3 步；`AI_AUTO_MAX_STEPS > 500`。
- 新会话 `ai` 为 `{ history: [], tpWeights: {} }`。
- 组件（jsdom）：点「AI 推演一步」→ 进 deploy、回放 1 步、日志出现「AI 推演」；点「AI 自动推演到终局」→ `game_end`、日志出现「AI 自动推演完成」；结束后两按钮 `disabled` 且提示变更。
- 全量：`pnpm typecheck`、`pnpm test`（39 文件 453 项，其中 Stage 27 新增 9 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 31.5 缺口与未做项（截至 Stage 27）

- 界面内 AI 推演**不带 LLM**（只用默认权重 + 行为树 + 效用评分）；带 LLM 的意图层要经 `/llm` 设置页的 `POST /api/llm/ai-game`（服务端自演，不接当前会话）。
- AI 推演会替**当前行动方**做决定（不区分人类 / AI 阵营），没有「只接管某一阵营」的开关；也没有「暂停 / 单步回退到某步再从那里继续」（回放查看仍是只读的，§23.5）。
- 自动推演是同步循环跑完（一局约百步，实测在测试里 < 1s），没有分帧/进度条；超大步数会阻塞主线程（有 `AI_AUTO_MAX_STEPS` 上限兜底）。
- AI 仍不枚举 `unique` / `spend_cp` / `strategic_gambit`（无数据，§16.2）；任务计分仍缺官方数据（§12）；3D 棋盘（可选）未做。

## 26. M9 打磨切片：`.rosz`（ZIP）只读导入（Stage 22，已实现）

依据：v4 表 5-1「军表互通 BattleScribe `.ros` / `.rosz`（XML）导入导出」与 §12/§13.4 记录的「`.rosz`（ZIP）直接报错」。本阶段**不引入第三方依赖、不引入任何规则取值**：`.rosz` 只是容器，解出的 XML 仍走既有 `importRos` 的同一套解析与校验。

### 26.1 ZIP 只读解析（`src/data/rosz.ts`）

- **`importRosz(bytes: Buffer | Uint8Array): Roster`** 与 **`readZipEntries(bytes): RoszEntry[]`**、**`isZipArchive(bytes)`**。
- 解析路径：校验 `PK\x03\x04` 文件头 → 从文件末尾向前找 EOCD（`0x06054b50`，容许最多 64 KiB 注释）→ 读中央目录（`0x02014b50`，逐项读 flag/method/compressed/uncompressed/name/extra/comment/localOffset）→ 读本地文件头（`0x04034b50`，按 local name/extra 长度定位数据）→ 按压缩方式解出字节。
- **支持**：STORED（方式 0）与 DEFLATE（方式 8，Node 内置 `node:zlib` 的 `inflateRawSync`）；UTF-8 文件名；目录条目跳过；非 `.ros` 条目（如 `.gst` / `readme.txt`）允许存在但忽略。
- **拒绝（全部抛 `RosImportError`，不返回部分结果）**：空内容 / 非 ZIP 头 / 找不到 EOCD / 中央目录越界或签名非法 / 本地文件头签名非法 / 加密条目（flag bit 0）/ ZIP64（`0xffff`、`0xffffffff` 标记）/ 不支持的压缩方式 / 条目数 > 4096 / 单条目解压后 > 16 MiB / 解压长度与声明不符 / 绝对路径或含 `..` 的条目名 / 归档内 0 个 `.ros` 或 >1 个 `.ros`。
- 归档内唯一的 `.ros` 按 UTF-8 解码后交给 `importRos`（未知干员、未知装备、缺失/多个 Mark、重复 id、编成不合法、畸形 XML 等全部沿用既有拒绝口径）。

### 26.2 `.ros` 侧提示调整（`src/data/ros.ts`）

- `importRos` 收到 ZIP 字节（`PK` 头或含 NUL）时的报错改为指明「这是 `.rosz` 字节而不是 XML：请用 `importRosz` 读取压缩包，或先解压出 `.ros` XML」（原提示是「暂不支持」）。既有测试 `tests/ros.test.ts` 断言 `/rosz/` 仍通过。

### 26.3 测试（`tests/rosz.test.ts`，5 项）

- 往返：DEFLATE 与 STORED 两种归档导入结果都等于 `importRos(XML)`；`exportRos(importRosz(zip))` 与原始 XML 逐字符一致。
- 归档内夹带目录、`.gst`、`.txt`：只取唯一 `.ros`（大写 `.ROS` 也识别），`Uint8Array` 输入同样可用，`readZipEntries` 保持条目顺序。
- 拒绝：空内容 / 非 ZIP / 截断 / 无 `.ros`（错误里列出找到的条目名）/ 多个 `.ros`（错误里列出冲突文件名）。
- 畸形归档：中央目录签名被改、文件头被改、中央目录偏移越界、本地头偏移非法、不支持的压缩方式（12）、加密位、声明长度不符、路径穿越（`../evil.ros`、`/abs.ros`、`C:evil.ros`）。
- 归档内 XML 不合规仍按 `.ros` 口径拒绝（未知干员 / 畸形 XML）。
- 全量：`pnpm typecheck`、`pnpm test`（32 文件 404 项，其中 Stage 22 新增 5 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 26.4 缺口与未做项（截至 Stage 22）

- `.rosz` 只有**只读导入**：没有 `.rosz` 导出（`exportRos` 仍输出 `.ros` XML 文本）。——**已于 Stage 36（§41）补齐 `.rosz` 导出**（`exportRosz` / `writeZipEntries`）。
- 压缩方式只支持 STORED / DEFLATE；ZIP64、加密、分卷、data descriptor（flag bit 3，压缩长度写在数据之后）的归档直接拒绝——BattleScribe 实际导出的 `.rosz` 通常是标准单卷 DEFLATE，足够覆盖真实文件。
- 不校验 CRC32（只校验解压长度）；不解析 BattleScribe 的 `.gst` 建表文件（`importRos` 本就不读元数据）。
- 导入后仍只支持 Legionaries 单 force 子集（§13.2 口径不变），也不支持把 `.rosz` 内容直接转成任务模式军表或 UI 上传入口。

## 32. M9 官方任务规则数据（Hivestorm「The Great Gun Fires」）与数据驱动 VP 结算（Stage 28，已实现）

依据：§12 第 1 行 / [HG] 与 v4「任务包由数据描述、规则取值只来自官方 PDF 并标页码」。本阶段先把已查到的官方任务包来源整理清楚，再落地第一个可严格对齐官方文本的任务规则数据切片：**不编造地图/坐标/控制判定**，不改变开放对战与旧任务包的状态哈希。

### 32.1 官方任务包来源与本地留存（gitignored）

- 官方 Kill Team 下载页：`https://www.warhammer-community.com/en-gb/downloads/kill-team/`；其数据接口为 `POST https://www.warhammer-community.com/api/search/downloads/`，请求体 `{ "index": "downloads_v2", "searchTerm": "", "gameSystem": "kill-team", "language": "english", "page": 1, "hitsPerPage": 500 }`（共 72 条、`totalPages = 1`）。文件直链为 `https://assets.warhammer-community.com/<file>`（`file` 字段原样拼接；加 `/downloads/` 前缀会 403）。
- Mission Packs 分类共 16 份（含 2 份 Update Log）：Hivestorm The Great Gun Fires、Blood and Zeal、Tomb World Mission Pack、Typhon、Volkus Compound、Deadly Sniper、Lieutenant Titus、The Archivist、Ambull、Joint Ops: Shadowhunt、Joint Ops: Terror on Devlan、Ctesiphus Expedition、Killzone: Armageddon、Killzone: Tomb World、Mission Packs Update Log、Killzone: Tomb World Update Log。本阶段只把 Hivestorm 下载到 `data/sources/official/missions/killteam_missionpacks_hivestorm_eng_07.10.24.pdf`（`data/sources/` 已 gitignore，不入库、不分发；临时抽取结果在 gitignored `data/parsed/`）。
- 免费 PDF 文本可用 Node 内置 `node:zlib` 解压 `stream...endstream` 后抓 `Tj`/`TJ`，不需要第三方依赖；但**坐标/地图不来自文本抽取**。
- 抽查说明：Hivestorm 是 **2 页**任务 PDF（p.1 背景与声明、p.2 全部规则），**没有任务地图、objective marker 数量/坐标、部署区多边形**；p.1 明确「This mission is designed to be played using the game sequence and the Transmission crit op from the Team Core Book」——这两项在付费核心书，属于缺口。其它任务包（如 Tomb World、Blood and Zeal、Volkus Compound）多为 NPO/特殊任务包或仍缺核心书引用，本阶段未转成引擎数据。

### 32.2 [HG] p.2 官方规则数据（逐条登记于 `src/data/missions/hivestorm.ts`）

- **MISSION RULES · Facing the Firing**：在 Set up the Battle 步骤随机决定一条中立 killzone edge 同时作为 Massif Ballistus killzone edge。
- **MISSION RULES · The Great Gun**（每个 TP 应用不同规则）：
  - TP1 `Hymnals of Firing`：所有 operative Move +1" 直到本 TP 结束；SUPPORT 规则距离要求 +3" 直到本 TP 结束（例 6" → 9"）；不与 Comms Device 通用装备叠加。
  - TP2 `Calm Before`：No additional rules.
  - TP3 `Devastating Report`：Strategy phase 的 Ready step，对「与 Massif Ballistus killzone edge 之间在其 control range 内没有 intervening **Heavy** terrain」的每枚 operative 造成 D3+1 伤害（分别掷骰）；随后对「没有 intervening **Light or Heavy** terrain」的每枚 operative 给 1 个 Shockwave token；有 Shockwave token 的友方不能激活/行动，直到所有没有该 token 的友方都已 expended；带 token 的 operative expended 时移除其 token。
  - TP4 `Aftershock`：所有 operative Move −2"；每次执行 Dash 动作掷 1D6，出 1 则本次最多移动 1"；「The battle ends after four turning points have been completed.」
- **MISSION ACTION · INITIATE TRANSMISSION（1AP）**：主动干员控制的 1 个 objective marker 变为 transmitting，直到下个 TP 开始；不能在第 1 TP 执行，或处于敌方 operative 的 control range 内时执行。
- **VICTORY POINTS**：「At the end of each turning point after the first:」——(1) 己方 operative 控制任意 transmitting objective marker ⇒ 1VP；(2) 己方控制的 transmitting objective marker 数多于敌方 ⇒ 1VP（两条各自可叠加结算）。

### 32.3 数据模型与引擎接线

- **`MissionRulesDef`（`src/data/mission.ts`）**：`source` 强制非空；`vpFromTp` / `vpRules`（condition = `controls_any_transmitting` | `controls_more_transmitting_than_enemy`，vp 为正整数，每条带 `source`）；另登记 `missionActions`（ap、禁用 TP、敌方 control range 禁用、effect、source）、`turningPointRules`（move/support/ready-step damage/shockwave/dash stumble 的结构化字段与 source）、`setupRules`、`battleEndsAfterTp`、`note`。`validateMissionDefinition` 对全部字段做形状/取值/重复 id/source 校验；`missionRulesToRuntime` 只取运行时子集（Stage 28 为 `{ vpFromTp, vpRules }`；后续按 §33/§34/§35/§36/§37 逐步加入 `moveStatModifiers`、`dashStumble`、`randomMassifBallistusEdge`、`readyStepEffects`、`missionActions` 可选键，均为非空才写）。
- **`MissionDefinition.rules?`** 与 **`createMissionGame`**：只有 `mode === "mission"` 且任务定义带 `rules` 时，才写入可选键 `GameState.missionRules`（开放对战与不带 rules 的旧任务包不写该键 ⇒ 旧回放/旧状态哈希不变）。Stage 29（§33）起运行时子集还包含 `moveStatModifiers`（从 `turningPointRules` 的 `move_stat_modifier` 翻译）；Stage 30（§34）起含 `dashStumble`，Stage 31a（§35）起含 `randomMassifBallistusEdge`，Stage 31b（§36）起含 `readyStepEffects`，Stage 32（§37）起含 `missionActions`。
- **`ObjectiveState.transmitting?`**：可选布尔字段（缺省视为 false；旧状态/旧快照不写该键）。
- **`settleTurningPointVp`（`src/engine/engine.ts`）**：开放对战、无 objectives、无 `missionRules`、`tp < vpFromTp` 时直接返回；否则按 `state.teams` 顺序、`vpRules` 顺序判断，满足则 `addVp(..., "mission_objective")` 入账（VP 只增不减，进 `vpLedger`）。Hivestorm 数据 ⇒ TP2/TP3/TP4 结束时：控制任意 transmitting = +1VP；控制数严格多于敌方 = 再 +1VP（1 vs 0 得 2VP；1 vs 1 各 1VP；2 vs 1 时 2 与 1）。
- **`enterTurningPoint`**：进入下个 TP 时把 `objective.transmitting` 置 false（「until the start of the next turning point」）。
- **快照（`src/engine/snapshot.ts`）**：校验 `missionRules` 形状（仅 mission 模式允许、vpFromTp ≥ 1、规则 id 唯一、condition 合法、vp ≥ 1）与 `objective.transmitting` 布尔类型；`exportSnapshot` / `importSnapshot` 往返保留这两个字段；畸形值（重算 stateHash 后）仍被结构校验拒绝。
- **`HIVESTORM_GREAT_GUN_FIRES_RULES`（`src/data/missions/hivestorm.ts`）**：逐条带 `[HG] p.2` 出处；**不是完整任务定义**（没有坐标/部署区/地图），因此生产 `MISSION_REGISTRY` 仍为空，不内置假任务或假坐标。

### 32.4 测试与验收对照（`tests/m9HivestormMission.test.ts`，6 项）

- 规则数据完整性：Hivestorm 规则可校验/注册、每条含 `[HG] p.2`；生产注册表为空；VP 条件/VP 值/TP1–TP4 规则/mission action/setup rule 逐项断言。
- 畸形 rules 拒绝：缺/空 source、vpFromTp=0、battleEndsAfterTp=0、vpRules 重复 id、vp=0、非法 condition、action ap<0 / 非法 effect / 非法禁用 TP、TP 规则非法 kind/duration、setup 规则非法 pool；注册表重复 id 与非法定义抛错。
- 运行时接线：带 rules 的任务只写 `{vpFromTp, vpRules}`；不带 rules 的任务与开放对战**不存在 `missionRules` 键**。
- VP 结算条件：TP1 不结算；TP2 起 1 vs 0 ⇒ 2VP、1 vs 1 ⇒ 各 1VP、2 vs 1 ⇒ 2 与 1、非 transmitting / 无 controller 不计、旧无 rules 任务仍 0–0；`auditVpLedger` 对账通过。
- 整局流程：真实 Action 打到 TP2 结束触发 `endTurningPoint → settleTurningPointVp`（alpha 2VP、两条流水）；`replayGame` 从 TP2 初始状态重放终局哈希一致且两次逐点哈希一致（N2）；快照往返保留 `missionRules`/`transmitting`；进入 TP3 后 `transmitting` 被清除；`auditState` 通过。
- 快照拒绝：重算 stateHash 后的畸形 `vp`/`condition`/`transmitting` 与 `open_play` 携带 `missionRules` 均被拒绝。
- 全量：`pnpm typecheck`、`pnpm test`（40 文件 459 项，其中 Stage 28 新增 6 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 32.5 缺口与未做项（截至 Stage 32）

- **不是可玩的完整 Hivestorm 任务**：官方 2 页 PDF 不含任务地图 / objective marker 数量与坐标 / 部署区多边形，且引用的 `Transmission crit op` 与 `game sequence` 在付费 Team Core Book；因此无法生成完整 `MissionDefinition`，生产 `MISSION_REGISTRY` 仍为空，界面也还没有任务包选择/开局入口。
- **`ObjectiveState.controller` / `transmitting` 写入路径已在 Stage 32（§37）接入**：`refreshObjectiveControl` 按 [W-CR] APL contesting 口径刷新 controller（仅 mission + `missionRules`），`initiate_transmission` 动作在合法时写入 `transmitting`，`endTurningPoint` 累计 `controlledTps`；口径与几何近似见 §37。
- **每 TP 规则**：TP1 Move+1"、TP4 Move−2" 已在 Stage 29（§33）接入有效 Move，TP4 Dash 掷骰失误已在 Stage 30（§34）接入，Facing the Firing 随机边已在 Stage 31a（§35）接入，TP3 Ready step D3+1 伤害与 Shockwave token 已在 Stage 31b（§36）接入；TP1 的 SUPPORT+3" 仍作为官方结构化数据登记（引擎无 SUPPORT 规则族）。
- **其它 15 份 Mission Packs 未转数据**；Approved Ops 2026（地图/地形布局）与 Mission Packs Update Log 只抽查了存在性/勘误，未作为引擎取值来源。
- 终局仍按 `vp_comparison` 工程口径（`result.basis` 不变）；[W-CR] 的「VP 最多者胜、全平 draw」与既有 `vp_comparison` 一致，但 [HG] p.2 未给全灭/特殊终局细则。

## 33. M9 打磨切片：任务每 TP 规则的 Move 属性修正接入（Stage 29，已实现）

依据：§32.2 已登记的 [HG] p.2 每 TP 规则中，TP1「Add 1" to the Move stat of operatives until the end of the turning point」与 TP4「Subtract 2" from the Move stat of operatives」是无需额外几何/动作语义即可严格实现的确定性修正。本阶段**不新增规则取值**，只把已登记的 `move_stat_modifier` 翻译进运行时规则并接入有效 Move 计算。

### 33.1 数据与引擎接线

- **`MissionMoveStatModifier = { tp, deltaIn }`**：`MissionRuntimeRules.moveStatModifiers?`（可选；无该键兼容 Stage 28 状态与旧快照）。`missionRulesToRuntime` 从 `turningPointRules` 过滤 `kind === "move_stat_modifier"` 生成；Hivestorm 得到 `[{tp:1, deltaIn:1}, {tp:4, deltaIn:-2}]`。
- **`missionMoveDeltaIn(state)`**（`src/engine/actions.ts`）：仅当 `mode === "mission"` 且有 `missionRules.moveStatModifiers` 时，把当前 `state.tp` 匹配的 `deltaIn` 相加；其它情况恒 0。
- **`effectiveMoveIn(op, params, state?)`**：`max(0, op.moveIn + missionMoveDeltaIn(state) - (Injured ? injured.movePenaltyIn : 0))`。`state` 可选，缺省与旧调用完全一致；引擎的 Reposition / Dash / Fall Back / Charge / 嵌入移动额度与合法性全部传入 `state`（`moveAllowanceFor` / `canExecute` / `apply` 锁定额度）。
- **AI 与界面同口径**：`src/ai/candidates.ts` 的候选位置枚举与 `src/ui/engineBridge.ts` 的 `effectiveMoveFor(op, params, state?)` / 移动高亮上限都传 `state`（`viewModel.ts` 两处调用更新）；因此 AI 不会枚举超出 TP 修正后 Move 的落点，界面高亮不会与实际合法范围不一致。
- **快照**：`validateMissionRuntimeRules` 校验可选 `moveStatModifiers`（每项 `tp` 正整数、`deltaIn` 有限数值）；畸形/篡改（重算 stateHash 后）被拒绝；往返保留。
- **不影响旧口径**：开放对战、无 rules 的任务、以及 `missionMoveDeltaIn` 收到 `mode === "open_play"` / `undefined` 时恒 0 ⇒ 冻结旧回放与既有合成任务回归不受影响。

### 33.2 测试与验收对照（`tests/m9HivestormMission.test.ts` 追加，共 7 项；全量 40 文件 460 项）

- 运行时规则接线断言更新为 `{vpFromTp, vpRules, moveStatModifiers}`，且不把官方 `source`/`missionActions` 塞进状态。
- TP1：`missionMoveDeltaIn = +1`、有效 Move 7"；Reposition 7" 合法、7.01" 被引擎拒绝（`illegal`）。
- TP4：`-2`、有效 Move 4"；4" 合法、4.01" 非法；TP2/TP3 无修正仍为 6"。
- 无 `missionRules` 的旧任务保持 6"；`mode: "open_play"` 即使带字段也不生效；`undefined` 状态为 0。
- 与 Injured 叠加：TP1 `6+1−2=5"`、TP4 `6−2−2=2"`；Move 很低时下限 0。
- 快照：`missionRules.moveStatModifiers` 畸形项（重算 stateHash）被结构校验拒绝。
- 全量：`pnpm typecheck`、`pnpm test`（40 文件 460 项，其中 Stage 29 新增 1 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 33.3 缺口与未做项（截至 Stage 29）

- 仍未接引擎的 [HG] 每 TP 规则只剩 TP1 的 SUPPORT 规则距离 +3"（引擎无 SUPPORT 规则族）；TP4 Dash 掷骰失误在 Stage 30（§34）、Facing the Firing 随机中立边在 Stage 31a（§35）、TP3 Ready step 伤害与 Shockwave token 在 Stage 31b（§36）均已接入。
- `INITIATE TRANSMISSION` 动作与 objective 控制判定、任务地图/坐标、生产 `MISSION_REGISTRY` 仍未做（§32.5 不变；TP4 Dash 掷骰失误已在 Stage 30 §34 接入）。

## 34. M9 打磨切片：TP4 Aftershock 的 Dash 掷骰失误接入（Stage 30，已实现）

依据：[HG] p.2 Turning Point 4: Aftershock「Whenever an operative performs the **Dash** action, roll one D6: on a 1, they stumble and can only move up to 1" during that action.」。本阶段把已登记的 `dash_stumble` 规则翻译进运行时并接入 Dash 动作，**不引入新的规则取值**；掷骰走既有 `rng.ts` 的 `preRoll/resolve`，回放记入 `rngDraws`（N2）。

### 34.1 数据与引擎接线

- **`MissionDashStumbleModifier = { tp, onRoll, maxMoveIn }`**：`MissionRuntimeRules.dashStumble?`（可选；无该键兼容 Stage 28/29 状态与旧快照）；`missionRulesToRuntime` 从 `turningPointRules` 的 `dash_stumble` 翻译（Hivestorm: `[{tp:4, onRoll:1, maxMoveIn:1}]`）。
- **`dashStumbleFor(state)`**：仅 `mode === "mission"` 且 `missionRules.dashStumble` 存在、`tp` 匹配时生效；其它对局零变化。
- **`dash` 的 `apply`**：
  - 任何在 TP4 带规则的 Dash 动作开始时先掷 1D6（原标准 / `hatch` / `teleport` 变体都消耗 1 个 rng，记入 `ReplayStep.rngDraws`）；
  - 标准 Dash 出 `onRoll` 且声明距离 > `maxMoveIn` ⇒ 沿起点→声明终点方向截断到 `maxMoveIn`（1"）；若截断落点不满足原落点合法性（`canStopAt`：棋盘内/不重叠/不占 pad/不在敌方 control range），动作返回 `aborted`（整份丢弃新状态，不扣 AP、不消耗状态 rng）；
  - 声明距离 ≤1" 时即使出 1 也照常到达；
  - `hatch` 变体：出 1 且到 waypoint 距离 >1" 则动作 `aborted`（1" 内到不了 hatchway）；否则第一段正常执行，`pendingMove.allowanceIn` 取 `min(原额度, 1")`；
  - `teleport` 变体：仍按「每次 Dash 掷骰」消耗 1 rng，但传送是 remove & set up、不是移动，失误不改变传送结果（在 rules-notes 记为口径）。
- **AI/界面无需改候选枚举**：声明终点仍按 Dash 上限枚举；实际落点由确定性掷骰结算，回放按 `ActionSpec.to` 重建并复现同一结果。
- **快照**：`validateMissionRuntimeRules` 校验可选 `dashStumble`（`tp` 正整数、`onRoll` 1..6 整数、`maxMoveIn` 非负有限数值）；畸形/篡改（重算 stateHash 后）拒绝。

### 34.2 测试与验收对照（`tests/m9HivestormMission.test.ts` 追加，共 9 项；全量 40 文件 462 项）

- 运行时规则接线断言更新为 `{vpFromTp, vpRules, moveStatModifiers, dashStumble}`。
- 种子首掷 =1：Dash 声明 3" 只走 1"（x: 4→5），`rngDraws=1`、`rng.drawn=1`；声明 ≤1" 即使出 1 也到达且仍掷骰。
- 种子首掷 =2：走满 3" 且 `rngDraws=1`；TP2 无 dashStumble 不掷骰走满；无 rules 的旧任务 tp=4 也不掷骰走满。
- 回放：从初始状态用同一回放重放两步哈希一致且 `rng.drawn=1`、落点仍为截断后的 1"。
- 快照：畸形 `dashStumble.onRoll=7`（重算 stateHash）被结构校验拒绝。
- 全量：`pnpm typecheck`、`pnpm test`（40 文件 462 项，其中 Stage 30 新增 2 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 34.3 缺口与未做项（截至 Stage 30）

- 截断落点采用「沿起点→声明终点直线到 1"」的工程口径；若截断点不合法则动作中止（未实现「在 1" 内另选落点」的交互）。
- `hatch` 的 `pendingMove.allowanceIn` 降为 1" 后仍按既有 `finishMove` 直线剩余额度执行；`teleport` 变体掷骰但不影响传送（口径见 §34.1）。
- Stage 31a（§35）已接入随机 Massif Ballistus edge 与 TP3 几何工具；Stage 31b 继续 TP3 Ready step 伤害/Shockwave token 与 objective 控制（§32.5 其余缺口不变）。

## 35. M9 打磨切片：Facing the Firing 随机边与 TP3 地形几何工具（Stage 31a，已实现）

依据：[HG] p.2 MISSION RULES · Facing the Firing「In the Set up the Battle step, randomly determine one neutral killzone edge to also be the Massif Ballistus killzone edge.」与 Turning Point 3: Devastating Report 的「intervening Heavy / Light or Heavy terrain within its control range between it and the Massif Ballistus killzone edge」。本阶段只做**随机边选择 + 纯几何判定工具**，TP3 的实际伤害/Shockwave token 在 Stage 31b 接。

### 35.1 数据与状态（仅 mission 且带 rules 时写入，旧状态哈希不变）

- **`MissionRuntimeRules.randomMassifBallistusEdge?: boolean`**：由 `setupRules` 中 `random_massif_ballistus_edge` 翻译；Hivestorm 为 true。
- **`GameState.massifBallistusEdge?: "top" | "bottom" | "left" | "right"`**：仅 `startDeployment` 在启用该 setup rule 时写入；无 rules 任务与开放对战不写该键（旧回放/旧状态哈希不变）；快照校验其为合法边且仅 mission 模式允许，畸形值被拒。
- **`startDeployment(params = KT3_PARAMS, id?)`**：先掷部署 initiative（既有 `rollOffForInitiative`），再在 mission + 该 setup rule 下用 1D6 从中立边池随机选一条（`1D6` 经 `preRoll/resolve` 消耗并记入该步 `rngDraws`；1–3/4–6 均匀分成两条边）；选边顺序在同种子下确定（N2）。`choose_drop_zone`/开放对战路径不变。
- **中立边推导**：`neutralKillzoneEdges(dropZones, params)` 把「被任一方 drop zone 占据的棋盘边」排除，剩余即中立边；标准 top/bottom 部署区 ⇒ `["left","right"]`（left/right ⇒ `["top","bottom"]`）。无法推导（空池）时 `start_deployment` 返回 `aborted`，不改状态。

### 35.2 几何工具（`src/engine/missionGeometry.ts`，engineering 近似）

- `boardEdgeSegment(edge, params)`：四条 killzone edge 的端点（top y=0、bottom y=depth、left x=0、right x=width）。
- `hasInterveningTerrainToEdge(op, edge, terrain, kinds, params, samples=33)`：从 operative 中心向整条指定 edge 均匀取样 33 个目标点；每条射线只检查 `op.baseRadius + params.controlRangeIn`（默认 2"）以内的部分，若与指定 `kinds` 地形轮廓相交/落入其中则返回 true；任一方向命中即为 intervening。`hasInterveningHeavyTerrainToEdge`（kinds=["heavy"]）与 `hasInterveningLightOrHeavyTerrainToEdge`（kinds=["light","heavy"]）分别对应 TP3 第一/第二条。
- **`TerrainKind` 新增 `"light"`**：官方核心规则地形类型含 Light；此前引擎 `TerrainKind` 只有 blocking/heavy/... 没有 Light，无法表达 TP3 的 Light or Heavy。MissionDefinition 校验、快照 `TERRAIN_KINDS` 同步接受 `"light"`；UI 渲染给 Light 一个黄色虚线样式（仅呈现，不改规则判定）。旧状态无 light 地形，哈希不变。
- 该几何是**工程近似**（非官方三维 targeting lines）：射线只沿 edge 采样、control range 按 `baseRadius + controlRangeIn` 截断；在 rules-notes 明示，不宣称官方精确几何。

### 35.3 网上核查记录（objective 控制与核心规则口径，供后续 Stage 32 用）

- 通过 Web 检索在 Wahapedia（在线规则转录，**非官方 PDF 原页**）查到 Core Rules · Markers 口径：objective marker 直径 40mm；within control range 的 operative **contest** marker；某方控制 marker 当且仅当**其 contesting operatives 的总 APL 严格大于**敌方 contesting 总 APL；**control cannot change during an action**；carrying marker 的 operative contest/control 且唯一。D3 口径：掷 1D6 后结果除以 2 向上取整。终局：VP 最多者胜，全部平局为 draw。上述将作为 Stage 32 的数据口径来源，`[W-CR]` 标注为二手转录、待官方核心书 PDF 页码核对，不冒充官方 PDF。
- Wahapedia 的 Approved Ops 2026 → Crit Ops → `3. Transmission` 文案与 Hivestorm MISSION ACTION/VICTORY POINTS 一致；官方免费 Approved Ops 2026 Tournament Companion PDF 含 Armageddon/Volkus/Tomb World/Hivesprawl 各 6 张地图及 map key（objective marker / neutral edge 等），可作为后续地图坐标转译来源；Hivestorm 2 页 PDF 本身无地图，仍不编造坐标。

### 35.4 测试与验收对照（`tests/m9MissionGeometry.test.ts` 5 项 + `tests/m9HivestormMission.test.ts` 追加，共 15 项单文件相关；全量 41 文件 468 项）

- `boardEdgeSegment` 四条边端点；`neutralKillzoneEdges` top/bottom ⇒ left/right、left/right ⇒ top/bottom、空 dropZones ⇒ 四条全中立。
- Heavy 地形在 control range 内且朝 edge 方向 ⇒ heavy 与 lightOrHeavy 均为真；Light 地形 ⇒ heavy false、lightOrHeavy true；反方向/超出 control range ⇒ 均 false。
- MissionDefinition 接受 `kind:"light"` 地形，非法 kind 仍拒绝。
- `startDeployment`：带 Hivestorm rules ⇒ `massifBallistusEdge` 为 `left/right`、`rngDraws === rng.drawn`、同种子两次结果哈希一致；无 rules 任务与开放对战不写该字段。
- 快照：`massifBallistusEdge="diagonal"` 与 `randomMassifBallistusEdge="yes"`（重算 stateHash 后）被结构校验拒绝；VP 集成快照往返保留该字段。
- 全量：`pnpm typecheck`、`pnpm test`（41 文件 468 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 35.5 缺口与未做项（截至 Stage 31a）

- TP3 Ready step 的 D3+1 伤害与 Shockwave token 已在 Stage 31b（§36）接入；几何工具保持 Stage 31a 近似口径。
- 中立边从 drop zone 多边形推断（按边中点/半条边共线），非标准部署区可能推导不出；当前 Hivestorm 合成夹具用 top/bottom 标准部署区。
- `massifBallistusEdge` 目前只存储与供几何工具使用，UI 尚未显示；objective 控制/INITIATE TRANSMISSION/地图坐标仍缺（§32.5）。

## 36. M9 打磨切片：TP3 Devastating Report 的 Ready step 伤害与 Shockwave token（Stage 31b，已实现）

依据：[HG] p.2 Turning Point 3: Devastating Report「In the Ready step of the Strategy phase, inflict D3+1 damage on each operative that doesn't have intervening Heavy terrain within its control range between it and the Massif Ballistus killzone edge (roll separately for each). Then, each operative that doesn't have intervening Light or Heavy terrain within its control range between it and the Massif Ballistus killzone edge gains one Shockwave token. Friendly operatives with a Shockwave token cannot be activated or perform actions until each friendly operative without a Shockwave token is expended. Whenever an operative with a Shockwave token is expended, remove that token.」。本阶段把 [HG] p.2 已登记的结构化规则接入 `chooseInitiative` 的 Ready step 与激活闸门；**D3 口径**按官方核心规则（Wahapedia 转录核对）：掷 1D6 后结果除以 2 向上取整（`ceil(D6/2)`）。

### 36.1 运行时规则与 Ready step 结算

- **`MissionReadyStepEffect = { tp, heavyDamageDice?: "D3+1", shockwaveToken?: boolean }`**：`MissionRuntimeRules.readyStepEffects?`（可选；无该键兼容旧状态与旧快照）；`missionRulesToRuntime` 合并同一 TP 的 `ready_step_damage` 与 `shockwave_token` 为一条（Hivestorm: `[{tp:3, heavyDamageDice:"D3+1", shockwaveToken:true}]`）。快照校验其形状与取值。
- **`chooseInitiative` 的 Ready step**：在既有重置 ready / AP 台账后，若当前 TP 命中 `readyStepEffects`：
  1. 若配置 `heavyDamageDice:"D3+1"`：先取「已部署、存活、且与 Massif Ballistus edge 之间 control range 内无 intervening **Heavy** 地形」的 operative，按 **id 升序**逐个掷 1D6（`preRoll/resolve`，计入 `ReplayStep.rngDraws`），伤害 = `ceil(D6/2) + 1`，走 `applyDamage`，全部结算后 `removeIncapacitated`（失能者移出 `operatives`、记入 `casualties`）。
  2. 若配置 `shockwaveToken`：对伤害结算后仍存活且「无 intervening **Light or Heavy** 地形」的已部署 operative（id 升序）在 `statuses` 加 `shockwave_token`。
  - 若当前 TP 需要该效果但 `state.massifBallistusEdge` 缺失（例如未执行 Facing the Firing 的手工状态），动作返回 `aborted` 并明确报错，不静默跳过规则。
  - 伤害观察者接口（战报玩家伤害输出）不记录此环境伤害；这是规则环境伤害，不在双方玩家伤害输出统计内（§15 口径）。
- **几何判定**复用 Stage 31a（§35）的 `hasInterveningHeavyTerrainToEdge` / `hasInterveningLightOrHeavyTerrainToEdge`，沿用其工程近似声明，不声称官方三维 targeting lines 精确实现。

### 36.2 Shockwave token 激活/行动限制

- **`SHOCKWAVE_TOKEN = "shockwave_token"`**（`src/engine/engine.ts`）；**`shockwaveBlocks(state, op)`**：op 带 token 时，只要同队还存在「已部署、存活、不带 token 且 activationState !== 'expended'」的友方，就返回 true。
- **`activationGate`** 在 `activate`、`finish_move`、所有 operative actions（`isOperativeAction` 之后）以及 `counteract` 分支检查 `shockwaveBlocks`，返回含 “Shockwave token” 的明确原因；AI 候选过滤复用 `legalActions`，自动不会选择被阻止的激活/动作。
- **`endActivation`**：op 变 expended 时从 `statuses` 移除 `shockwave_token`（“Whenever an operative with a Shockwave token is expended, remove that token.”）。失能移除的 operative 自然不再带 token。
- 规则语义口径：若一方没有任何「不带 token」的 operative（全带 token），则条件空真 ⇒ 带 token 的 operative 可正常激活/行动（原文 “until each friendly operative without a Shockwave token is expended”）。

### 36.3 测试与验收对照（`tests/m9ReadyStepEffects.test.ts` 4 项；全量 42 文件 472 项）

- TP3 `chooseInitiative`：布置 Heavy/Light/无地形场景，a1 被 Heavy 保护（HP 14、无 token）、a2/b2 无地形受伤且得 token、b1 被 Light 只挡 token 仍受伤；伤害按 id 升序对应 `d6At(seed,0..2)` 的 `ceil(D6/2)+1`；`rngDraws=3`、`state.rng.drawn=3`；`replayGame` 重放终局哈希一致且两次逐点哈希一致（N2）。
- 失能：a2（2 伤）/b2（1 伤）在 Ready step 伤害后移出 operatives、记入 `casualties=["a2","b2"]`，不获 token；仍为 3 个受伤害目标掷骰。
- 缺少 `massifBallistusEdge`：`choose_initiative` 返回 `aborted`，detail 含 “Massif Ballistus”，不改状态。
- Shockwave token：a1（无 token）未 expended 时 a2（带 token）`setOrder` 被拒；a1 expended 后 a2 可激活；a2 `endActivation` 后 token 被移除；带 token active 且非 token 友方未 expended 时 `guard` 被拒，非 token 全部 expended 后 `guard` 合法。
- 快照：畸形 `readyStepEffects[0].heavyDamageDice="D6"`（重算 stateHash）被结构校验拒绝；`statuses` 的 token 作为字符串 Set 经既有往返机制保留。
- 全量：`pnpm typecheck`、`pnpm test`（42 文件 472 项，其中 Stage 31b 新增 4 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 36.4 缺口与未做项（截至 Stage 31b）

- Ready step 效果只在 `chooseInitiative` 的 Ready step 时结算一次；没有 `chooseInitiative` 之后再次触发的路径；TP3 若 Ready step 直接导致某方全部失能，现有引擎不做特殊胜负结算（仍按 4 TP/`vp_comparison` 口径，后续可与官方终局条件一起处理）。
- Shockwave token 状态只在 `operatives[i].statuses` 存储，UI 尚未有专门 token 图标/文字提示；`massifBallistusEdge` 同样未在界面显示。
- TP1 的 SUPPORT 距离 +3"（引擎无 SUPPORT 规则族）、真实任务地图/坐标、生产 `MISSION_REGISTRY` 仍未做；INITIATE TRANSMISSION 动作与 objective 控制判定已在 Stage 32（§37）接入（[W-CR] APL 口径见 §35.3/§37.1；§32.5 其余缺口不变）。

## 37. M9 打磨切片：objective 控制（APL contesting）与 `INITIATE TRANSMISSION` 任务动作（Stage 32，已实现）

依据：[HG] p.2 已登记的 MISSION ACTION · INITIATE TRANSMISSION 与 VICTORY POINTS（§32.2）；objective 控制口径在核心规则书（本地免费 PDF 不含），采用 Wahapedia 二手转录（`[W-CR]`，见 §35.3，**待官方核心书 PDF 页码核对**，不冒充官方 PDF）。本阶段落地可执行的 objective 控制判定、`controlledTps` 累计、`initiate_transmission` 动作与 AI/界面接线；Hivestorm 地图/坐标、`Transmission crit op`、`game sequence` 与生产 `MISSION_REGISTRY` 缺口不变。

### 37.1 规则口径（`[W-CR]`，二手转录待官方核对）

- objective marker 直径 40mm；
- 位于 marker control range（可见且在 control range 内）的 operative **contest** 该 marker；未部署/失能者不计；
- 某方 control 该 marker ⇔ 己方 contesting operatives 的**总 APL 严格大于**敌方 contesting 总 APL；相等（含 0 vs 0）⇒ 无人控制（`controller = null`）；
- **control cannot change during an action**：动作 `apply` 期间不重算，动作提交完成（以及 TP 结束时）才刷新；
- 终局 VP 最多者胜、全部相同为 draw（引擎既有 `vp_comparison` 已符合；`result.basis` 不变）；D3 = `ceil(D6/2)`（§36 已用于 Ready step 伤害）。
- 总 APL 按 `effectiveApl(op)` 计算（含 Stun −1 与临时 APL 惩罚如 Breach；下限 0），因此 `end_activation` 移除 Stun/APL 惩罚、`choose_initiative` 的 TP3 Ready step 造成失能或移除等都会改变 contest 结果。

### 37.2 数据与运行时规则

- **`MissionActionDef.name` / `source`**：留在数据层用于出处核对；运行时子集 **`MissionActionRuntime`** 只有 `{ id, ap, forbiddenTurningPoints, forbiddenInEnemyControlRange, effect }`（无 `name`/`source`），不把官方文本/元数据写进 `GameState`。
- **`MissionRuntimeRules.missionActions?`**：`missionRulesToRuntime` 从 `rules.missionActions` 翻译，且**仅在非空时写入该键**（开放对战、旧任务包、无 missionActions 的任务状态哈希不变）。Hivestorm 运行时为：
  `[{ id: "initiate_transmission", ap: 1, forbiddenTurningPoints: [1], forbiddenInEnemyControlRange: true, effect: "objective_transmitting_until_next_tp" }]`。
- **数据校验（`src/data/mission.ts`）**：校验 `missionActions` 为数组；每项 id 非空且唯一、name 非空、ap 非负整数、forbiddenTurningPoints 为正整数数组、forbiddenInEnemyControlRange 为布尔、effect ∈ `objective_transmitting_until_next_tp`、source 非空。
- **`ActionKind` / `ActionSpec`（`src/engine/types.ts`、`src/engine/actionSpec.ts`）**：新增 `"initiate_transmission"`；spec 变体 `{ id, kind, actorId, objectiveId }`；`actionSpec.ts` 校验 objectiveId 非空并可从 spec 重建动作（回放 N2 必需）；`initiateTransmission(actorId, objectiveId, params, id?)` 工厂的 `effectiveCost` 取运行时规则的 `ap`（非硬编码 1）。
- **快照（`src/engine/snapshot.ts`）**：`validateMissionRuntimeRules` 校验可选 `missionActions`（id 非空唯一、ap ≥ 0 整数、forbiddenTurningPoints 每项 ≥ 1 整数、布尔、effect 枚举）；`ObjectiveState.transmitting` 已有布尔校验；往返保留，畸形（重算 stateHash 后）被拒。

### 37.3 引擎实现

- **几何近似（明确的工程口径，非官方三维精确几何）**：
  - `OBJECTIVE_MARKER_DIAMETER_IN = 40 / 25.4`、`OBJECTIVE_MARKER_RADIUS_IN`（常量不写入 `RuleParams`/`GameState`，旧状态哈希不变）；仅用作 marker 基座模拟。
  - `objectiveCenter(objective)` 取 `zone` 顶点平均，近似 marker 位置。
  - `operativeContestsObjective(state, op, objective, _params)`：op 已部署且存活；op 基座与 `objective.zone` 相交（圆心在多边形内，或圆心到任一边距离 ≤ `baseRadius`）且 marker 中心到 op 的 `visibilityRatio > 0`（Blocking 墙遮挡则不计）。**注意**：这是以 `objective.zone` 充当 contest 区域的近似，未调用 `params.controlRangeIn` 做「marker 基座 control range 内」距离判定（官方 contest 条件待核心书页码核对后再校准）。
  - `refreshObjectiveControl(state, params)`：**仅当 `mode === "mission"` 且存在 `missionRules` 且 `objectives` 非空**时生效（否则返回 false 且完全不动状态 ⇒ 旧任务/开放对战/冻结旧回放哈希不变）；对每个 objective 按 `state.teams` 汇总 contesting 者的 `effectiveApl`，严格最大且唯一者成为 `controller`，平手或全 0 为 `null`；返回是否发生变化。
- **刷新时机（control cannot change during an action）**：
  - `commit` 在 `payCost` 之后且 `advanceTurn` 之前，对 `OBJECTIVE_CONTROL_ACTIONS` 中的动作调用 `refreshObjectiveControl`（`deploy`、`choose_initiative`、`reposition`、`dash`、`fall_back`、`charge`、`finish_move`、`shoot`、`fight`、`hatchway_fight`、`on_guard_interrupt`、`breach`、`operate_hatch`、`end_activation`、`unique`）；动作 `apply` 内部不刷新，因此单步动作中途（如 shoot 已移除目标后）controller 仍为动作前值。
  - `endTurningPoint`：在 mission + `missionRules` 下先 `refreshObjectiveControl`，再把每个非空 controller 的本 TP 计入 `objective.controlledTps[team] += 1`，随后才 `settleTurningPointVp`（确保 transmitting VP 使用刷新后的 controller），再进入下个 TP。旧任务（无 missionRules）不刷新、不累计。
  - `enterTurningPoint` 进入下个 TP 时把所有 `objective.transmitting` 置 false（既有 Stage 28 行为；「until the start of the next turning point」）。
- **`initiate_transmission`（`src/engine/actions.ts`）**：
  - `transmissionRuleFor(state)`：仅 `mode === "mission"` 且 `missionRules.missionActions` 中存在 `id === "initiate_transmission"` 且 `effect === "objective_transmitting_until_next_tp"` 的规则时生效。
  - `canExecute`：当前 active operative 且已部署存活；规则存在；`state.tp` 不在 `forbiddenTurningPoints`；`forbiddenInEnemyControlRange` 为 true 时 `enemiesInControlRange(...).length === 0`；目标 objective 存在、`controller === op.team`、尚未 `transmitting`。
  - `apply`：克隆状态并设 `objective.transmitting = true`（不在此刻结算 VP；VP 在 TP 结束的 `settleTurningPointVp` 按 transmitting + controller 结算）。
  - 已加入 `OPERATIVE_ACTIONS`（受每次激活限一次、APL 闸门、Shockwave token 激活闸门约束；反制窗口中作为免费 1AP 动作执行后自动结束反制）；无规则时 `canExecute` 拒绝（开放对战/旧任务不可执行）。
  - 引擎不额外检查「目标 objective 在 actor 附近」——按卡面文案「One objective marker the active operative controls」仅要求阵营控制；是否要求操作者本人在 marker 范围内待官方核心书/任务 FAQ 核对，当前按卡面口径保留。
- **AI 与界面接线**：
  - `enumerateCandidates`（`src/ai/candidates.ts`）：在运行时规则存在时对每名干员枚举其阵营控制且未 transmitting 的 objective（`initiateTransmission` 候选；合法性仍由 `legalActions` / `commit` 决定）。
  - `Observation.objectives[].transmitting: boolean` 必填公开字段（`observe` 映射 `o.transmitting === true`）；`TacticalSummary` 未改，保持既有脱敏摘要断言。
  - `scoreAction`（`src/ai/utility.ts`）：`initiate_transmission` 给 `objective += 1` 与 `addAplEfficiency`；`KIND_PRIORITY.initiate_transmission = 72`；不匹配/已 transmitting 的 objective 不加 objective 分。
  - `describeAction`（`src/ui/viewModel.ts`）：`发起传输：<actor> → <objectiveId>`。

### 37.4 测试与验收对照（`tests/m9ObjectiveControl.test.ts` 10 项 + `tests/m9HivestormMission.test.ts` 10 项；全量 43 文件 482 项）

- contest 几何：40mm 常量；zone 内/基座压边（0.8″ 内 vs 1.1″ 外）；未部署/失能不 contest；Blocking 墙遮挡 marker 中心可见性。
- 控制判定：平手 → null；2 枚 vs 1 枚 → 控制；按 effective APL 求和而非人数；双方 Stun 后平手 → null；未部署/失能者不计；无 contesting 者 → null。
- 刷新门控与 TP 边界：mission+rules 下 TP 结束刷新并累计 `controlledTps`（alpha → beta 换手累计各 1）；进入下个 TP 清除 transmitting；无 missionRules 旧任务与 `open_play` 调用 refresh 返回 false 且哈希不变、旧任务 TP 结束不刷新/不累计。
- 动作期间不变：shoot apply 后（b1 已被移除）controller 仍是动作前的 beta，commit 后刷新为 alpha；`end_activation` 移除 Stun 后刷新（beta → null）；`choose_initiative` 后刷新（beta → alpha）。
- `initiate_transmission` 合法性：TP1 拒绝（规则移除 TP1 限制后允许）；敌方进入 control range 拒绝（关闭规则开关后允许）；controller 为 null/beta、已 transmitting、objective 不存在、无 missionRules、`open_play`、无 missionActions、带 Shockwave token 被闸门拦截均拒绝；规则数据驱动。
- 执行：写入 transmitting、记录 `ReplayStep.action` 与 `cost.ap`、actor `aplSpent`/`actionsUsed`；同一激活第二次被限一次闸门拒绝；规则 `ap=2` 时 `actionCost`/界面成本文本/扣费均为 2；ActionSpec 空 objectiveId 被拒且合法 spec 可重建提交。
- 反制窗口：`counteract` 后执行 `initiate_transmission` 成功、成本记 1AP 但不扣 AP/不记 `actionsUsed`、自动结束反制并将回合交给 beta。
- Hivestorm 集成：规则数据/运行时子集含 `missionActions` 且不含 `source`/`name`；真实 TP2 流程（a3 Reposition + Dash 进入 ZONE_A → initiate_transmission → endTurningPoint）得 `vp {alpha:2,beta:0}`、`controller=alpha`、`controlledTps={alpha:1}`、进入 TP3 清除 transmitting，`auditState` 通过，TP2 回放哈希一致，TP2 开始/结束快照往返保真。
- 真实流程回放/快照（新文件）：从开局经真实部署与 TP1 到 TP2，`setOrder` + `initiate_transmission`；`replayGame(initial, tp2Replay)` 终局哈希一致且两次逐点哈希一致；`exportSnapshot`/`importSnapshot` 往返保留 transmitting 与 `missionActions` 运行时键集合（无 name/source）；重算 stateHash 后畸形 `missionActions`（重复 id、空 id、负 ap、forbiddenTurningPoints 含 0、非布尔、非法 effect）均被拒绝（`m9HivestormMission.test.ts` 同步补充同类断言）。
- AI/界面：候选只枚举己方控制且未 transmitting 的 objective（敌方/已 transmitting 不枚举；无 rules/无 missionActions 不枚举）；Observation 暴露公开 transmitting 且 `assertObservationSafe` 通过；scoreAction 有正向 objective 分/已 transmitting 为 0；`describeAction` 中文标签与 `buildActionBar` 的 common 分组/1AP 成本文本正确。
- 全量：`pnpm typecheck`、`pnpm test`（43 文件 482 项，其中 Stage 32 新增 10 项 + 扩充既有测试）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 37.5 缺口与未做项（截至 Stage 32）

- Hivestorm 地图 / objective marker 数量与坐标 / 部署区多边形仍缺（官方 2 页 PDF 不含），`Transmission crit op` 与 `game sequence` 在付费 Team Core Book；生产 `MISSION_REGISTRY` 仍为空，界面尚无任务包选择/开局入口。
- contest 几何为工程近似（用 `objective.zone` 区域 + marker 中心可见近似「control range of marker」），待官方核心规则书 PDF 页码核对后校准；多 objective `zone` 重叠的归属、marker 40mm 基座与地形的精确交互未建模。
- `INITIATE TRANSMISSION` 只实现 Hivestorm 登记的 `objective_transmitting_until_next_tp` 效果；`Transmission crit op` 的其它计分/连携与 `game sequence` 未接入；「actor 本人是否需在 objective 附近」按卡面口径未额外限制，待官方 FAQ/核心书核对。
- 界面尚未展示 objective controller/controlledTps/transmitting/`massifBallistusEdge` 与任务规则面板；战报已有 controlledTps 聚合但未在 UI 解释任务 VP 规则（Stage 33 已补齐，见 §38）。
- TP1 SUPPORT 距离 +3″（引擎无 SUPPORT 规则族）、其它 15 份 Mission Packs、Approved Ops 2026 地图坐标人工转译仍未做；终局仍按 `vp_comparison`（未单列全灭/特殊终局）。

## 38. M9 打磨切片：任务规则 / objective / VP / transmitting / Shockwave token / 随机边的界面与战报展示（Stage 33，已实现）

依据：规则数值来源沿用 §28–§37，不新增引擎规则或状态字段。本阶段只把既有 `GameState` / `missionRules` 派生到界面与战报，所有展示数值与文案由 `viewModel` / `ReportPanel` 从引擎状态与参数派生，不在组件内硬编码规则值；开放对战与旧任务（`mode === "mission"` 但无 `missionRules`）保持既有界面路径与文案，状态哈希与冻结旧回放不变。

### 38.1 视图模型（`src/ui/viewModel.ts`）

- **`GameView.mission: MissionViewVM | null`**：由 `buildGameView` 调 `buildMissionView(state)` 填充。`buildMissionView` 仅在 `state.mode === "mission" && state.missionRules !== undefined` 时返回 VM，否则返回 `null`（`open_play` 即使带规则也不展示）。
- **`MissionViewVM`**：
  - `objectives`：`id` / `kind` / `kindLabel` / `controller` / `controllerLabel` / `controlledTps` / `controlledTpsText` / `transmitting`（缺省视为 `false`）/ `boardLabel`；
  - `vpFromTp` / `vpFromTpText` / `scoringStatusText`；`vpRules`（`id` / `condition` / `conditionLabel` / `vp` / `text`）；
  - `currentTp` / `currentTpLines`（当前 TP 的 Move 修正、Dash 失误、Ready step 伤害/Shockwave token）与 `tpSchedule`（有规则的各 TP 一览）；`massifEdge`（`required` / `edge` / `text`；随机规则启用但边尚未确定时文本明示「尚未确定」，不编造）；
  - `actions`（`id` / `label` / `ap` / `costText` / `constraints` / `effectText`）；`shockwaveTokenRequired` / `shockwaveOperatives`（当前 `statuses` 含 `SHOCKWAVE_TOKEN` 的干员）。
- **派生辅助**：`statusLabel` / `statusDescription`（`stunned`、`shockwave_token`，未知状态原样返回）、`objectiveBoardLabel`（如「目标 center · Alpha · 传输中」）、`missionVpRuleText`、`missionTpRuleLines` / `missionTpRuleSchedule`、`missionActionLabel` / `missionActionEffectText` / `missionActionConstraintTexts` 等，全部为纯函数。
- **`buildPhaseIndicator` 终局文案**：`mode === "mission" && missionRules` 时 subtitle 用「任务模式按任务规则结算任务 VP」；开放对战与旧任务保持「无任务开放对战不结算任务 VP」。

### 38.2 组件与棋盘

- 新增 **`src/ui/MissionPanel.tsx`**（只消费 `MissionViewVM`，`mission === null` 返回 `null`）：展示任务 VP 条件与当前结算状态、objective kind/controller/controlledTps/transmitting、随机 Massif Ballistus 边、当前 TP 规则与全 TP 一览、Shockwave token 持有者、任务动作成本/限制/效果。`GameShell.tsx` 将棋盘与任务面板包入 `.center-column` 并在棋盘下方渲染；footer 说明新开一局默认为无任务开放对战、载入带 `missionRules` 的任务对局时展示任务信息（任务地图坐标仍不编造）。`tests/m6Architecture.test.ts` 组件白名单加入 `MissionPanel`。
- **`OperativePanel.tsx`**：状态 chip 展示 `statusLabel(status)` 并 `title={statusDescription(status)}`；`OperativeCardVM.statuses` 仍保留原始字符串数组（数据层不翻译，既有断言不变）。
- **`renderBoard.ts`**：objective 标签改用 `objectiveBoardLabel(objective)`（本地化控制方并标注「传输中」）；带 `SHOCKWAVE_TOKEN` 的干员绘制琥珀色点划线外环（半径 `r + 10`、`setLineDash([2, 3])`，在 `save/restore` 内并复位 dash）。
- **`ReportPanel.tsx`**：仅 `report.mission` 存在时渲染 `report-mission` 行（VP 起始 TP 与规则文案、VP 流水条数、随机边、任务动作、transmitting objective、Shockwave token 持有者、TP 规则一览）；`report-objectives` 行在同一条件下追加 controller/传输中与「无（本任务没有 objective）」。开放对战与旧任务文案保持不变。

### 38.3 战报（`src/engine/report.ts`）

- **`ObjectiveControlRow.transmitting?: boolean`** 与 **`BattleReport.mission?: MissionReportSummary`**：仅在 `state.mode === "mission" && state.missionRules` 时写入该键；开放对战与无 `missionRules` 的旧任务不写键（`tests/m7.test.ts` 的 objective 形状精确断言不变）。
- **`MissionReportSummary`**：`vpFromTp`、`vpRules` 副本、`vpLedger` 快照、`randomMassifBallistusEdge`、`massifBallistusEdge`（`null` = 未确定）、`moveStatModifiers`、`dashStumble`、`readyStepEffects`、`missionActions`（含 `forbiddenTurningPoints` 副本）、`transmittingObjectives`、`shockwaveOperatives`。所有数组/对象均复制，改报告不污染对局状态。
- `report.ts` 只读 `GameState`，不改变 `stateHash`；冻结旧回放回归（133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`）继续通过。

### 38.4 测试与验收对照（`tests/m9MissionDisplay.test.ts` 7 项 + `tests/m9MissionUi.test.tsx` 4 项；全量 45 文件 493 项）

- 展示 VM：状态/目标/VP/动作标签与约束；`buildMissionView` 对开放对战、旧任务（无 `missionRules`）与误带规则的开放对战均返回 `null`；任务态的 objectives / VP 规则 / 随机边（含未确定）/ TP 规则与 schedule / 任务动作 / Shockwave 持有者均按状态派生；终局阶段文案区分任务与开放对战。
- 只读性：`buildMissionView` / `buildGameView` / `buildReport` / `buildPhaseIndicator` 前后 `stateHash` 与状态深度相等。
- 战报：mission+rules 写入 `mission` 摘要与 objective `transmitting`；摘要为副本；开放对战与无规则旧任务无 `mission` / `transmitting` 键且 objective 形状与旧版一致。
- 棋盘：`renderBoard` 绘制「目标 center · Alpha · 传输中」/「目标 flank」标签；Shockwave token 干员出现 `[2, 3]` dash 外环，无 token 局面不出现。
- jsdom：`MissionPanel` 对 `null` 不渲染、任务态展示完整信息；`GameShell` 默认开放对战无任务面板、载入任务会话后显示面板且状态 chip 本地化（title 含说明）；`ReportPanel` 仅在 `report.mission` 存在时渲染任务行并显示 objective 控制/传输中；开放对战与无规则旧任务不出现任务行且开放对战文案不变。
- 全量：`pnpm typecheck`、`pnpm test`（45 文件 493 项，其中 Stage 33 新增 11 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979…f86f32`。

### 38.5 缺口与未做项（截至 Stage 33）

- 任务面板仅在载入带 `missionRules` 的任务会话（如快照导入/测试注入）时出现；生产 `MISSION_REGISTRY` 仍为空，界面仍无任务包选择/任务模式开局入口；真实任务地图与 objective/部署区坐标仍缺（不编造）。
- `Transmission crit op`、`game sequence` 在付费 Team Core Book；TP1 SUPPORT 距离 +3″ 无 SUPPORT 规则族；contest 几何仍为工程近似（§37.3）；其它 15 份 Mission Packs 与 Approved Ops 2026 地图坐标转译未做。
- LLM 尚未接管当前棋盘会话、AI 推演未区分只接管某一阵营、无暂停/单步回退；3D 棋盘（可选）未做。

## 39. M9 打磨切片：棋盘 AI 仅接管单一阵营（Stage 34，已实现）

依据：§31.5 的「AI 推演会替当前行动方做决定（不区分人类 / AI 阵营），没有只接管某一阵营的开关」缺口。本阶段**不新增任何规则取值、不新增 EngineState 字段、不改变 Action 合法性**：接管只是界面/控制器的编排层闸门，决定 AI 何时可以用 `dispatchAction` 单入口提交动作；关闭接管时（`"off"`）逐步保持 §31 的旧逻辑、文案、测试与确定性。

### 39.1 当前待行动阵营 `pendingTeam(state)`（`src/ui/engineBridge.ts`）

- 只读导出 **`pendingTeam(state: GameState): TeamId | null`** 与 **`AiControl = "off" | TeamId`**。归属口径与引擎闸门 `activationGate` 一致，仅用于限制 AI 推演，不放宽任何合法性：
  - `setup` / `game_end` → `null`；
  - `deploy`：尚无部署区（开放对战未选边）→ `initiative ?? activeTeam`（[LR] p.1 部署带给 initiative 方先选边）；已有部署区（任务模式预置或已选边）→ `activeTeam ?? initiative`；
  - `guardWindow !== null` → `guardWindow`（[TW] p.7 on guard 打断窗口归窗口持有方，优先于仍在激活中的敌方干员）；
  - `pendingMove !== null` → 该移动干员所属阵营（[TW] p.3 / [UL] p.9 剩余移动只能由该干员完成）；
  - `activeOperativeId !== null` → 该激活/反制干员所属阵营；
  - `subPhase === "strategy"`：`strategyStep === "roll"` → `null`（系统掷骰流程）；`strategyStep === "decide"` → `initiativeDecider`（[LR] p.1）；`strategyStep === "gambits"` → `activeTeam`；
  - 其余（Firefight 选择激活/反制窗口/Pass）→ `activeTeam`（交替激活与 Counteract 窗口均以 `activeTeam` 为当前行动方，[LR] p.1）。
- **系统流程动作**：setup 的 `start_deployment`、Strategy 的 `roll_initiative` 不属于任何阵营（`pendingTeam === null`），开启接管时 AI 仍可推进（否则会卡死在开局或每个 TP 的 Strategy roll）；它们不改写归属，之后仍由实际待行动阵营决定 AI 是否可继续。
- `aiNextAction(session, turn?, control = "off")`：`control !== "off"` 时给 `chooseAiAction` 传 `{ perspective: control }`，让 Observation 的己方/敌方视角跟被接管阵营走（守卫窗口/反制窗口等 `activeTeam` 可能不是受控方的场景仍只用受控方视角）；`src/ai/driver.ts` 的 `AiGameOptions.perspective` 只覆盖 `observe` 的 perspective，不改变合法动作集合与确定性；缺省（含 `"off"`）路径逐字不变。

### 39.2 控制器与状态（`src/ui/gameController.ts`、`gameStore.ts`）

- `UiState.aiControl: AiControl`：`createInitialUiState` / `resetGame` 初始化为 `"off"`；`importSnapshotText` 保留当前接管设置，但若导入会话的 `state.teams` 不含该阵营则回退 `"off"`。接管设置只是控制器 UI 状态，**不写入 GameState、快照或回放**，不影响状态哈希与 N2。
- 新增纯函数 **`setAiControl(state, control)`**：`control !== "off"` 且不在本局 `state.teams` 中时 `rejectWithLog`（error +「切换 AI 接管被拒绝」error 日志，不改 session）；与当前值相同时原样返回；否则写一条「切换 AI 接管」info 日志与中文 notice（关闭 / `AI 接管 Alpha：AI 只推进 Alpha 的回合，另一方由玩家操作`），清空 error。`gameStore.ts` 增加同名 action 接到 controller。
- **`aiStep(state)`**：
  - `phase === "game_end"` 仍先拒绝（旧文案不变）；
  - `aiControl !== "off"` 时取 `pendingTeam`；非 `null` 且不等于受控阵营 → `rejectWithLog`，detail 为「当前轮到 Beta（由玩家操作）；AI 只接管 Alpha」这类中文说明，不改 session / 回放；
  - 允许时仍由 `aiNextAction` 挑选 → `dispatchAction` 提交（Action 单入口不变）；接管模式日志 detail 前缀「接管 X · 来源：…」、notice 标注「AI 推演（接管 X · 来源）」；`"off"` 时日志/notice 与旧版逐字一致。
- **`aiAutoPlay(state, maxSteps)`**：
  - `"off"`：完全沿用 §31 循环到 `game_end`（含「AI 自动推演完成」「AI 自动推演超步数上限」文案与错误语义）；
  - 开启接管：`aiAutoPlayTakeover` 在每次推演前检查 `pendingTeam`，仅在 `phase !== "game_end"`、`steps < maxSteps` 且 `pendingTeam === null || pendingTeam === 受控阵营` 时调用 `aiStep`；遇到人类阵营立即停止，**不报错**（`error: null`），每条 AI 日志带受控阵营；
  - 停下时：已到 `game_end` → 记「AI 自动推演完成」info（`共 N 步（AI 接管 X） · 终局 game_end · TP …`）与 `AI 自动推演完成：N 步到终局（TP …）` notice；停在人类回合 → 记「AI 自动推演暂停」info（区分未推进/已推进 N 步后停在 Y 回合），notice 以 `AI 接管 X：…` 开头并点名等待的人类阵营；若受控方自己耗满 `maxSteps` 仍未到终局 → 沿用「AI 自动推演超步数上限」明确报错（不静默截断）；单步 `aiStep` 没有推进时立即报错防死循环（同旧逻辑）。
- **人类操作**：玩家仍通过既有棋盘/动作面板经 `dispatchAction → applyAction → commit` 操作另一方；本阶段未在 `dispatchAction` 对玩家手动操作被接管阵营增加拦截（需求只约束 AI 推演；引擎闸门与 Action 单入口保持不变）。

### 39.3 面板与展示（`src/ui/viewModel.ts`、`AiPanel.tsx`、`globals.css`）

- **`buildAiTakeoverVM(state, control)`**（只从 `GameState` / `teams` / `pendingTeam` 与接管设置派生，不硬编码规则值或阵营列表）：`control`、`controlLabel`、`pendingTeam`、`pendingLabel`、`controlledTurn`（仅接管开启且 `pendingTeam === control`）、`statusText` 与 `options`（值 `"off"` + 各 `state.teams`，标签「关闭」+ `teamLabel(team)` 即 Alpha / Beta）。状态文案区分：未开启接管、系统流程动作、轮到受控阵营 AI 可推演、轮到人类阵营 AI 不会替其行动、对局已结束。
- **`AiPanel.tsx`**：
  - 新增 `<label htmlFor="ai-control-select">AI 接管阵营</label>` 与 `<select id="ai-control-select" data-testid="ai-control-select">`，读 `useGameStore` 的 `aiControl` 并调 `setAiControl`（不引入引擎 import）；
  - 新增 `data-testid="ai-control-status"` 提示当前状态；
  - 接管开启时自动按钮文案改为「AI 自动推演到人类回合/终局」，提示改为「AI 接管 X：只推进 X 的回合，停在人类回合或终局；每一步仍经 Action 单入口提交」；关闭时保留旧文案「AI 自动推演到终局」与既有提示（含「Action 单入口」「对局已结束」）；
  - **不改 Action 单入口**：`tests/m6Architecture.test.ts` 的 import 白名单、`commit(` 仅 `engineBridge.ts:1`、`applyAction(` 仅在 `engineBridge` 定义与 `gameController.dispatchAction` 调用等断言继续通过。
- `globals.css` 增补 `.ai-control-row`、`.ai-actions`、`.ai-panel .panel-hint` 样式（仅布局/外观，无规则数值）。

### 39.4 测试与验收对照（`tests/m9AiControl.test.ts` 7 项 + `tests/m9AiUi.test.tsx` 追加 1 项；全量 46 文件 501 项）

- `pendingTeam`：setup→null；开放对战 deploy 未选边归 initiative、任务预置部署区归 activeTeam；Strategy roll→null、decide→initiativeDecider、gambits→activeTeam；guardWindow 优先于激活干员；activeOperativeId / pendingMove 取干员所属阵营；game_end→null。
- `setAiControl`：默认 `"off"`；相同值原样返回；切换写中文 info 日志/notice；非法阵营 `rejectWithLog`（不改 session、error + 中文 error 日志）；导出/导入快照保留合法接管；`resetGame` 归零。
- 接管 Beta：setup 的 `start_deployment` 系统流程被允许推进（若 Beta 先手可继续自己的部署），停在人类 Alpha 回合；`aiStep` 被拒（session/state 原样、error 含「当前轮到 Alpha」「AI 只接管 Beta」、最后一条为 error 日志）；玩家经 `dispatchAction` 操作 Alpha 若干步后轮到 Beta，`aiStep` 成功提交部署且日志/notice 带「接管 Beta」。
- 接管步数上限：从开局经 `dispatchAction(startDeployment)` 后接管 initiative 方，`aiAutoPlay(ui, 1)` 推进 1 步后明确报「超过步数上限 1」，日志「AI 自动推演超步数上限」，不静默截断。
- 任务模式：`makeState`（`mode:"mission"`、部署区预置、Beta 先手）接管 Beta，`aiStep` 成功部署 `b1`，随后轮到 Alpha 即被拒（证明任务模式与开放对战通用）。
- 接管整局（参数化 Alpha / Beta 两例）：初始接管受控阵营，循环中受控/系统流程交给 `aiAutoPlay`，人类阵营由测试策略经 `dispatchAction` 操作；断言 `aiAutoPlay` 每次返回无 error 且不替人类阵营行动（非终局时必停在人类回合），最终到 `game_end`（TP4 有 result），AI 日志全部标注受控阵营，逐步骤检查 AI 从未产生人类阵营的动作，`replayGame(initial, replay)` 终局哈希与实战一致（N2）。
- jsdom（`m9AiUi.test.tsx`）：接管控件默认 `off`，选项值与文案为 `off/关闭`、`alpha/Alpha`、`beta/Beta`；切换 Alpha 后写日志、状态提示含「AI 接管 Alpha」、自动按钮含「人类回合」；点自动推演停在 Beta 回合（error null、有「AI 自动推演暂停」日志、notice 含「AI 接管 Alpha」「Beta」、状态提示「当前轮到 Beta（由你操作）」）；Beta 回合点推演一步被拒（回放不变、error banner 显示「AI 只接管 Alpha」、error 日志「AI 推演被拒绝」）；切回关闭后错误清空、旧提示恢复「Action 单入口」「接管未开启」。
- 关闭模式回归：`tests/m9AiTakeover.test.ts` 7 项逐字通过（`aiAutoPlay` 打到终局、与 `runAiGame` 同种子终局哈希一致、确定性、超限报错、导入快照等）；全量 `pnpm typecheck`、`pnpm test`（46 文件 501 项，其中 Stage 34 新增 8 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。

### 39.5 缺口与未做项（截至 Stage 34）

- 接管仍只用内置无 LLM 决策（行为树 + 效用评分）；**带 LLM 接管当前棋盘会话**尚未实现（需服务端读取已保存配置、脱敏 Observation、权重写入 `ReplayLog.llmWeights` 且保持 Action 单入口，留待后续阶段）。
- 接管设置只存在 `UiState`，不随快照/回放保存或恢复（重开/重置归 `"off"`，导入快照仅保留调用方当前合法设置）；没有暂停/继续、单步回退到某步继续或「让 AI 接管到某事件」等更细粒度控制。
- 未拦截玩家手动操作被接管阵营（只约束 AI 推演）；`start_deployment` / `roll_initiative` 系统流程始终允许 AI 推进；自动推演与 §31 一样是同步循环（长局阻塞主线程，有 `AI_AUTO_MAX_STEPS` 上限兜底）。
- 任务模式开局入口、生产 `MISSION_REGISTRY`、真实任务地图坐标、TP1 SUPPORT 距离等 §38.5 所列缺口不变；3D 棋盘未做。

## 40. M9 打磨切片：LLM 战术意图接管当前棋盘会话（Stage 35，已实现）

依据：§39.5 的「带 LLM 接管当前棋盘会话尚未实现」缺口（v4 §4.5 / 表 6-1 M5）。本阶段**不新增官方规则取值、不新增引擎 `GameState` 字段、不改 Action 合法性与规则裁决**：LLM 只在每个 TP 开场（`turning_point / strategy / roll`，与 §17 整局驱动同窗口）给出意图文本与效用权重覆盖（沿用 §17 的 `LLM_WEIGHT_MIN=0`..`LLM_WEIGHT_MAX=5` 与 `DEFAULT_WEIGHTS`），AI 仍只从引擎合法动作里选择并经 Action 单入口提交；无 LLM / 无配置 / 超时 / 错误 / 非法响应一律按 N1 退回默认权重。失效/错误日志、摘要脱敏与权重落账均为工程与安全口径，不涉及官方规则页码。

### 40.1 脱敏摘要与服务端校验（`src/ai/intent.ts`）

- `TacticalSummary`（§17 已有）字段固定 10 项：`phase`（恒 `"turning_point"`）、`tp`、`turnsRemaining`、`perspective`、`teams`、`vp`、`cp`、`myOperatives[ {id,position,woundsCurrent,woundsMax} ]`、`enemyOperatives[...]`、`objectives[ {id,kind,center,controller,controlledTps} ]`；不含 seed、rng、骰点、敌方 order/隐藏台账、规则原文。
- 新增 **`parseTacticalSummary(raw)`**：
  1. 必须为纯对象且 `JSON.stringify` ≤ 20000 字符；先跑 `assertTacticalSummarySafe`，任意层级出现隐藏键（`order/seed/rng/drawn/rngDraws/dice/rolls/rollResults/activationStarted/aplSpent/actionsUsed/weaponsUsed/weaponUses`）即拒绝；
  2. 顶级/干员/objective/点对象必须**恰好**是约定键集合（未知字段也拒绝）；
  3. 限值：`tp`/`turnsRemaining` 0..99 整数；`teams` 1..8 项、非空 ≤64 字符、去重；`perspective` 必须属于 `teams`；`vp`/`cp` 恰好含全部阵营键、整数 0..1,000,000；`myOperatives`/`enemyOperatives` 各 ≤64 项，`woundsCurrent` 0..1000、`woundsMax` 1..1000 且 current≤max，位置坐标 −10000..10000；`objectives` ≤64 项，`kind` 仅 `primary|secondary`，`controller` 为 `null` 或本局阵营，`controlledTps` 键属本局阵营、整数 0..10000（可缺省）；
  4. 通过后**重建纯对象**并再次 `assertTacticalSummarySafe`，返回 `{ok:true,value}` 或 `{ok:false,error}`。
- 新增 **`BoardIntentResult`**（`ok,intent,weights,fallback,reason?,error?,attempts,llmUsed,provider,chain,skipped,tp,perspective,elapsedMs` 共 14 键）与 **`parseBoardIntentResult(raw)`**：只接受固定键；`weights` 只允许 `DEFAULT_WEIGHTS` 键与 0..5 有限数字；`intent` 非空 ≤500 字符且无控制字符；`ok=true` 必须带非空 `intent`、`fallback=false` 且不得带 `reason/error`；`ok=false` 必须 `intent=null`、`fallback=true`、`weights={}`；`llmUsed` 必须等于 `provider !== null`，`llmUsed=false` 时必须 `ok=false/fallback=true/attempts=0`；`attempts` 整数 0..10；`tp` 0..99 整数；`elapsedMs` 非负有限数；返回重建的纯对象。
- **`requestTacticalIntentFromSummary(provider, summary, options)`**：服务端入口；先 `assertTacticalSummarySafe` 再 `buildIntentPrompt`，复用既有超时（默认 4000ms）、输出格式错误丢弃重试（默认最多 2 次；超时/提供商错误不重试）与严格输出解析；`requestTacticalIntent(provider, obs, options)` 改为转调本函数（先 `buildTacticalSummary(obs)`），原行为不变。

### 40.2 服务端棋盘意图服务与路由（`src/server/llmBoard.ts`、`src/app/api/llm/board-intent/route.ts`）

- **`requestBoardIntent({service, summary, purpose?, timeoutMs?, maxAttempts?})`**：
  - 先用 `parseTacticalSummary` 校验/重建，失败抛 `LlmSettingsError("BAD_INPUT", "摘要校验失败：…")`（不联系任何提供商）；
  - 用 `service.resolveAssignmentProvider(purpose ?? "firefight")` 读取**已保存的** LLM 配置（主模型 + 备选链；密钥仅在服务端解密，永不下发/回显）；
  - `provider === null`（未配置/无密钥/解密失败）时**不发任何网络请求**，直接返回 `{ok:false,intent:null,weights:{},fallback:true,reason:"unavailable",error:"未配置可用的 LLM 提供商；按 N1 使用默认权重（未发网络请求）",attempts:0,llmUsed:false,provider:null,chain,skipped,tp:summary.tp,perspective:summary.perspective,elapsedMs:0}`；
  - 有提供商时 `performance.now()` 计时并 try/catch 调 `requestTacticalIntentFromSummary`；意图层任何意外异常都降级为 `provider_error` + `fallback:true`（N1）；成功/回退统一附带 `llmUsed:true`、`provider: provider.name`（备选链时为链名）、`chain`、`skipped`、`tp`、`perspective`、`elapsedMs`。
- **`POST /api/llm/board-intent`**（路由，`runtime="nodejs"`、`dynamic="force-dynamic"`）：`readLlmJsonBody`；缺 `summary` → 400；可选 `purpose`（去空白后 1..64 字符）、`timeoutMs`（有限数 0<ms≤60000）、`maxAttempts`（整数 1..5）非法 → 400；调用 `getDefaultLlmService()` + `requestBoardIntent`，返回 `llmJsonOk(result)` / `llmJsonError(error)`。无可用提供商仍是 **200** + `llmUsed:false/fallback:true`（不是错误）。路由不接触密文/解密、不直接 `fetch(`；测试用注入的 `fetchImpl`/stub `fetch`，不联网。

### 40.3 客户端摘要、请求与权重落账（`engineBridge.ts`、`gameController.ts`、`gameStore.ts`）

- `src/ui/engineBridge.ts`：
  - `llmIntentWindow(state)`：仅在 `turning_point / strategy / roll` 为 true（与整局驱动 `prepareLlmIntent` 同窗口）；
  - `boardTacticalSummary(session, turn?, control?)`：视角优先受控且合法的阵营，否则 `perspectiveTeam(state)`；经既有 `observe(state, perspective, legal, params, {history:{actions: turn.history}})` → `buildTacticalSummary` → `assertTacticalSummarySafe`，因此摘要与 Observation 同口径脱敏；
  - `mergeLlmWeights(weights?)`：只保留 `DEFAULT_WEIGHTS` 键且 0..5 有限数字，再 `mergeWeights`（不污染默认表）；
  - `parseBoardIntentResponse(raw)` 复用 `parseBoardIntentResult`；
  - `recordLlmWeightsForSession(session, tp, weights)` / `recordLlmWeightsForTurn(turn, tp, weights)`：不可变复制，把**生效权重**写入 `ReplayLog.llmWeights[tp]` 与 `AiTurnState.tpWeights[tp]`，不改 `GameState`、回放步骤与公开历史；
  - `AiLlmRecord`（`tp,perspective,ok,fallback,intent,reason,error,attempts,provider,llmUsed,weights`）只存 `UiState.aiLlmLast` 供展示/核对，不写入 `GameState`/快照/回放。
- `src/ui/gameController.ts`：`UiState` 新增 `aiLlmEnabled:boolean`（初始/重置 false；导入快照保留开关，重置 `ai` 从快照 `replay.llmWeights` 恢复并清空 pending/last）、`aiLlmPendingTp:number|null`、`aiLlmLast:AiLlmRecord|null`。
  - `prepareLlmIntentRequest(state)`（纯函数）拒绝码：`disabled | game_end | not_window | already_recorded | pending`；通过时构造 `AiLlmRequest { tp, perspective, summary, baseSeed, baseSteps }`；
  - `rejectLlmIntentRequest` 写中文 error 日志「LLM 意图请求被拒绝」；
  - `beginLlmIntent` 设 `aiLlmPendingTp`、清 error、写 info「请求 LLM 战术意图」（detail 说明仅发送脱敏摘要、服务端按已保存配置取意图）与 notice「正在请求…」；
  - `sendLlmIntentRequest(request, fetchImpl)`：**仅** `POST /api/llm/board-intent`，JSON 体固定为 `{ summary: request.summary }`（无 seed/steps/order/骰点）；网络异常/HTTP 非 2xx → `provider_error`（带服务端 `error` 文本），非 JSON → `invalid_schema`；
  - `finishLlmIntent(state, request, transport)`：若 `aiLlmPendingTp !== request.tp` 直接忽略（已被取消/重置/导入）；若种子/步数/TP/窗口变化 → 记 info「LLM 意图结果已过期」、清 pending，不写权重不提交动作；否则校验响应（`parseBoardIntentResponse` + `tp`/`perspective` 与请求一致）；**成功**用 `mergeLlmWeights` 得生效权重，记 info「LLM 战术意图生效」（detail 含意图、来源、`fallback=false` 与写入 `ReplayLog.llmWeights`）与 notice「LLM 意图（TP n）：…」；**失败/无配置/超时/不一致**按 N1 退回默认权重，记 info「LLM 战术意图回退默认权重」（含中文原因与「已按 N1 退回默认权重」）；两种结果都把生效权重（合并默认值）写入 `ReplayLog.llmWeights[tp]` 与 `ai.tpWeights[tp]`，更新 `aiLlmLast`、清 pending/error、清空战报面板 `snapshotText/snapshotNote`（旧快照文本已过期）；`error` 保持 null（LLM 失败不阻断对局，只记日志/notice）。
  - `setAiLlmEnabled(state, enabled)`：同值返回原引用；切换只改 UI 开关并写 info「切换 LLM 意图接管」与中文 notice，清 pending/error；关闭不发起任何网络请求。
  - `aiLlmStep(state, fetchImpl, onPending?, shouldContinue?)`：未开启时同步转调 `aiStep`（Stage 27/34 行为与文案逐字不变）；TP 开场且未记录权重时先 `beginLlmIntent → onPending → await fetch → finishLlmIntent`，再 `aiStep`（提交仍只经 `dispatchAction → applyAction → commit`）；`shouldContinue` 返回 false 时在等待后立即停止（不应用响应、不继续后续请求/步骤）。
  - `aiLlmAutoPlay(state, fetchImpl, maxSteps=AI_AUTO_MAX_STEPS, onPending?, shouldContinue?)`：未开启时转调 `aiAutoPlay`；开启时每个 TP 开场且 `replay.llmWeights` 未记录该 TP 时请求一次（成功后本 TP 不再重复请求），其余沿用 Stage 34 关闭/单阵营接管规则（只在受控阵营或系统流程回合推进，停在人类回合/终局/步数上限，文案不变）；失败/无配置回退默认权重后继续推进。
- `src/ui/gameStore.ts`：`getBoardIntentFetch()` 取全局 `fetch`（缺失时返回会抛错的实现）；新增 actions `setAiLlmEnabled`、`requestLlmIntent`、`aiLlmStep`、`aiLlmAutoPlay`（关闭时同步走原 `setAiLlmEnabled`/`aiStep`/`aiAutoPlay`，保持旧测试的同步语义）。并发防护：`llmRunEpoch` 在切换开关/发起请求时递增，迟到响应直接丢弃；`runWithLlmPending` 只在会话/回放/开关未被外部修改时发布等待态与最终结果，并保留等待期间用户改的 `aiControl`/`seedDraft`/复盘面板展开状态；等待期间 `aiLlmStep`/`aiLlmAutoPlay` 被拒绝并记中文错误，不并发发起第二个请求；取消/外部推进后 `shouldContinue` 使旧推演不再继续请求或提交。

### 40.4 面板与展示（`viewModel.ts`、`AiPanel.tsx`）

- `buildAiLlmVM(state, inputs)` 只从 `GameState` + 控制器开关/pending/last/已记录 TP 派生：`enabled`、`pending`、`pendingTp`、`inWindow`、`currentTp`、`currentTpRecorded`、`canRequest = enabled && !pending && !finished && inWindow && !currentTpRecorded`、中文 `statusText`（未开启 / 请求中 / 成功生效 / 回退默认权重与原因 / 已记录 / 已开启提示 / 对局结束）、`lastText`、`weightsText`（`ReplayLog.llmWeights` 已记录 TP 列表）。
- `AiPanel.tsx` 新增：`ai-llm-toggle`（开关，不触发网络）、`ai-llm-intent-btn`（「请求 LLM 意图」/「请求中…」，`disabled={!canRequest}`）、`ai-llm-status`、`ai-llm-last`、`ai-llm-weights`；`ai-step-btn`/`ai-auto-btn` 在 LLM 接管开启时调用异步 actions，关闭时同步旧 actions；等待中禁用推演按钮；对局结束后禁用。保留 Stage 34 的 `ai-control-select`/`ai-control-status` 与关闭模式旧文案；`ai-hint` 在开启时补充 N2/LLM 权重说明并继续包含「Action 单入口」。

### 40.5 测试与验收对照（`tests/m9LlmBoard.test.ts` 26 项 + `tests/m9LlmBoardUi.test.tsx` 8 项；全量 48 文件 535 项）

- 摘要/响应校验：合法摘要重建为纯对象；`seed/order/dice` 任意层级隐藏键、未知字段、`phase`/范围/重复阵营/非本局 perspective/缺失或负数 VP/CP/越界 wounds/越界坐标/非本局 controller/超大 JSON 均拒绝；响应校验覆盖成功/回退/无提供商、未知字段、ok/fallback/weights 自相矛盾、`ok=true` 带 reason/error、权重越界/未知键、provider/llmUsed 不一致等；`requestTacticalIntentFromSummary` 只发脱敏摘要（无 seed/order）。
- 服务端：无可用提供商不调用 `fetchImpl`（`llmUsed:false/fallback:true/reason:"unavailable"/attempts:0`）；已保存 provider + `llm_assignment` 走主模型/备选链并只发摘要；自定义 `purpose` 未配置时回退不联网；隐藏字段摘要抛 `BAD_INPUT` 不调提供商；输出非法 JSON 重试一次后 fallback（attempts=2）；超时不重试（attempts=1）；`POST /api/llm/board-intent` 覆盖 400（坏 JSON/缺 summary/隐藏字段/未知字段/坏 purpose/timeoutMs/maxAttempts）与 200（无配置回退不发网络；保存配置后成功、响应不含密钥/密文）。
- 引擎桥/控制器：`boardTacticalSummary` 只含公开字段、不含种子/order/dice/rng、视角随接管阵营；`mergeLlmWeights` 白名单与不污染默认表；`recordLlmWeightsForSession/ForTurn` 不可变且不改状态/步骤；`prepareLlmIntentRequest` 拒绝码；`sendLlmIntentRequest` 只 POST `{summary}`、HTTP/网络/非 JSON 失败分类；`finishLlmIntent` 成功写 `ReplayLog.llmWeights[tp]` 与 `ai.tpWeights[tp]`、不改状态哈希/步骤、导出导入快照保留权重且导入后不重复请求；回退写默认权重并记中文日志/notice；过期响应（等待期间经 `dispatchAction` 推进）不写权重、记「LLM 意图结果已过期」。
- AI 推演与 N1/N2：`aiLlmStep` 在 TP 开场请求一次后经 Action 单入口推一步，`replayGame(initial, replay)` 终局哈希与实战一致；无提供商/网络抛错/非 TP 开场/关闭开关各路径符合 N1 且关闭模式不发网络；`aiLlmAutoPlay` 4 个 TP 各请求一次、权重全部写入并打到 `game_end`，同种子 + 同确定性响应两次推演动作序列/权重/终局哈希完全一致（N2）；无提供商回退默认权重时与关闭 LLM 的自动推演动作序列与终局哈希一致；单阵营接管下只在受控 TP 取意图并停在人类回合；等待中拒绝并发推演。
- jsdom：开关默认关闭且切换不发网络；TP 开场显式请求只 POST `{summary}`（含顶层/摘要键断言，无 seed/order），成功后展示意图、来源、权重与日志，再推一步不重复请求；等待态禁用推演按钮并显示「请求中…」；无提供商回退默认权重并展示原因；等待中切换 AI 接管阵营不被旧响应覆盖；自动推演跨 4 个 TP 的等待态逐 TP 更新到终局；自动推演等待中关闭开关后迟到响应不推进对局/不写权重/不再发起后续请求；显式请求等待中关闭开关同样丢弃迟到响应。
- 架构回归：`tests/m8Architecture.test.ts` 路由数断言更新为 12（M8 知识库 5 + M9 LLM 设置 5 + §30 AI 自演 1 + §40 棋盘意图 1）；M6 单入口（`commit(` 仅 `engineBridge.ts:1`、`applyAction(` 仅 `engineBridge` 定义与 `gameController.dispatchAction` 调用一次、`dispatchAction` 切片内计数 1）与既有 Stage 34/关闭模式测试全部保持通过。
- 全量：`pnpm typecheck`、`pnpm test`（48 文件 535 项，其中 Stage 35 新增 34 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。

### 40.6 缺口与未做项（截至 Stage 35）

- LLM 意图只在每个 TP 开场 Strategy 掷骰前请求/生效；TP 中途不重新规划，不做对话式追问、流式输出或多轮协商；`purpose` 缺省固定 `firefight`（复用 §30 的任务指派），界面未暴露 `purpose/timeoutMs/maxAttempts` 选择。
- 请求取消是「丢弃迟到结果 + 旧推演不再继续请求/提交」，未给 HTTP 请求接 `AbortSignal` 中止底层网络调用；自动推演在两次 TP 等待之间仍是同步长循环（本地推演快，长局阻塞主线程，仍受 `AI_AUTO_MAX_STEPS` 上限保护）。——**底层 HTTP `AbortSignal` 已于 Stage 37（§42）接入**（关闭开关/重置/导入/新请求/推演开始时 abort）。
- `aiLlmEnabled` 与 `aiLlmLast` 只存 `UiState`：`resetGame` 归零关闭、导入快照保留开关但清空 pending/last（权重从快照 `replay.llmWeights` 恢复），不随快照/回放保存开关本身；真实在线提供商仅通过已保存配置与测试打桩验证，无联网集成测试（测试纪律要求不联网）。
- 任务模式开局入口、生产 `MISSION_REGISTRY`、真实任务地图坐标、TP1 SUPPORT 距离等 §38.5/§39.5 所列缺口不变；3D 棋盘未做。

## 41. M9 打磨切片：`.rosz`（ZIP）导出与读写往返（Stage 36，已实现）

依据：v4 表 5-1「军表互通 BattleScribe `.ros` / `.rosz`（XML）导入导出」与 §12/§26.4 记录的「`.rosz` 只有只读导入、没有导出」缺口。本阶段**不引入任何官方规则取值、不引入第三方依赖**：`.rosz` 只是 ZIP 容器，条目内容仍由既有 `exportRos` 生成规范 `.ros` XML（先 `assertValidRoster` 校验编成，非法军表抛 `RosterValidationError`）；导入侧口径（唯一 `.ros`、未知项拒绝、Legionaries 单 force 子集）完全不变。

### 41.1 导出实现（`src/data/rosz.ts`）

- **`writeZipEntries(entries: readonly RoszWriteEntry[]): Buffer`**：自行写 ZIP（不依赖第三方库）：逐个条目写 local file header（`0x04034b50`，version 20）+ 文件名（UTF-8）+ 数据，再写 central directory（`0x02014b50`）+ 文件名，最后写 EOCD（`0x06054b50`）；无 data descriptor、无 ZIP64、无加密、无 extra/comment。
  - 压缩：`deflate: true` 走 `node:zlib` 的 `deflateRawSync`（方式 8），否则 STORED（方式 0）；两种方式都写正确 CRC32（`node:zlib` 的 `crc32`）与压缩/未压缩长度。
  - **确定性**：DOS 时间戳固定为 1980-01-01 00:00（`time=0`、`date=(1<<5)|1`），条目顺序、文件名、字节内容决定唯一输出——同军表重复导出逐字节一致。
  - **拒绝（全部抛 `RosImportError`，不产生部分字节）**：空条目列表；条目数 > 4096；条目名空/含 NUL/绝对路径（`/`、`C:`）/含 `..`/以 `/` 结尾（目录条目——读取时会跳过，写出拒绝以保持往返一致）；条目名重复；单条目名 > 65535 字节；单条目 > 16 MiB；总偏移或中央目录 > 4 GiB（不支持 ZIP64）。
- **`exportRosz(roster, options?: { name?, deflate? }): Buffer`**：先 `exportRos(roster)`（校验编成并生成规范 XML），默认条目名 `ROSZ_DEFAULT_ENTRY_NAME = "killteam.ros"`（自定义名必须 `.ros` 结尾且通过同一路径安全检查），默认 DEFLATE；打包为单 `.ros` 条目。
- 模块保留既有只读能力（`readZipEntries` / `importRosz` / `isZipArchive`），从「只读导入」扩为读写；仍不写文件、不联网。

### 41.2 测试（`tests/rosz.test.ts` 新增 5 项，共 10 项）

- `exportRosz` 的 DEFLATE 与 STORED 两种归档都能被 `importRosz` 读回，条目名 `killteam.ros`、内容逐字符等于 `exportRos(roster)`，`importRosz(exportRosz(r))` 等于 `importRos(XML)`，再 `exportRos` 仍一致。
- 导出确定性：同军表重复导出（两种压缩方式）字节一致；压缩/非压缩解出内容一致；自定义条目名必须 `.ros` 结尾、拒绝路径穿越/绝对路径/空白名。
- ZIP 结构字段核对：local header 签名/方式/CRC32/长度/文件名长度/固定 DOS 时间与日期、central directory 签名/CRC32/长度/偏移 0、EOCD 条目数与中央目录偏移/大小。
- 非法军表导出前被拒绝（`RosterValidationError`：人数不符、未知队伍），不产生字节。
- `writeZipEntries` 拒绝：空归档、条目名重复、`../`、`C:` 绝对路径、空名、NUL、目录条目、单条目超 16 MiB；多条目（`.gst` + `.ros`）可读回且顺序保留。
- 全量：`pnpm typecheck`、`pnpm test`（48 文件 540 项，其中 Stage 36 新增 5 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。无引擎/UI 改动，M6 Action 单入口与 M8 架构断言（12 条 API 路由）保持不变。

### 41.3 缺口与未做项（截至 Stage 36）

- `.rosz` 仍只支持 Legionaries 单 force 子集与单 `.ros` 条目；不支持 `.gst`/多 force/多队伍导出（第二支官方队伍数据仍缺，§12）。
- 导出不写目录条目、不写 extra 字段、不写 UTF-8 文件名 flag（非 ASCII 军表名仍在 XML 内容里，文件名固定 ASCII 默认名）；ZIP64/分卷/加密仍不支持（与导入口径一致）。
- 界面仍未提供 `.ros` / `.rosz` 上传或下载入口（军表导入导出只在数据层与测试中可用）；导入不校验 CRC32、不解析 `.gst` 建表文件（§26.4 不变）。——**界面 `.ros` / `.rosz` 导入导出入口已于 Stage 50（§55）补齐（仍只支持 Legionaries 单 force）；导入不校验 CRC32、不解析 `.gst` 建表文件不变。**
- 任务模式开局入口、生产 `MISSION_REGISTRY`、真实任务地图坐标、TP1 SUPPORT 距离等 §38.5/§39.5 所列缺口不变；3D 棋盘未做。

## 42. M9 打磨切片：LLM 意图请求取消接入 `AbortSignal`（Stage 37，已实现）

依据：§40.6 记录的缺口「请求取消是『丢弃迟到结果 + 旧推演不再继续请求/提交』，未给 HTTP 请求接 `AbortSignal` 中止底层网络调用」。本阶段**不新增官方规则取值、不改引擎/状态/回放/Action 合法性**，只让等待中的棋盘 LLM 意图请求真正可被中止：取消/关闭开关/重置/导入新局时立即 `abort()` 底层 HTTP，且被中止的请求不写权重、不记回退。

### 42.1 控制器传输层（`src/ui/gameController.ts`）

- **`BoardIntentFetch`** 的 `init` 增加可选 `signal?: AbortSignal`（旧调用/旧测试不传 signal 时行为不变）。
- **`BoardIntentTransportResult`** 的错误分支新增可选 `aborted?: true`：表示请求**被调用方取消**，不是提供商/网络错误（`reason` 仍记 `provider_error` 以保持形状兼容，判定以 `aborted` 为准）。
- **`sendLlmIntentRequest(request, fetchImpl, signal?)`**：
  1. 调用前 `signal?.aborted` ⇒ **不发网络请求**，直接返回 `{ ok:false, reason:"provider_error", aborted:true, error:"LLM 意图请求已被调用方取消（AbortSignal）" }`；
  2. 把 `signal` 透传给 `fetchImpl` 的 `init.signal`；
  3. 底层抛错时若 `signal?.aborted` ⇒ 归为 `aborted`（不当作 `provider_error` 的网络失败）；`fetch` 返回后若 `signal?.aborted` 同样归为 `aborted`；
  4. 无 `signal` 时完全保持 §40 原行为（网络异常 ⇒ `provider_error`）。
- **`finishLlmIntent`**：收到 `aborted` 传输结果时（且 `aiLlmPendingTp === request.tp`）记 **info「LLM 意图请求已取消」**（detail：`TP n · 请求在等待期间被中止（AbortSignal），未写权重，AI 推演改用当前已记录/默认权重`），只清 `aiLlmPendingTp`、`notice`、`error` 归 null；**不写** `ReplayLog.llmWeights` / `ai.tpWeights`、**不更新** `aiLlmLast`、不记「回退默认权重」、不记「已过期」。
- **`aiLlmStep(state, fetchImpl, onPending?, shouldContinue?, signal?)`** 与 **`aiLlmAutoPlay(state, fetchImpl, maxSteps?, onPending?, shouldContinue?, signal?)`**：新增可选的 `signal` 并透传给 `sendLlmIntentRequest`；若传输结果为 `aborted` ⇒ 调一次 `finishLlmIntent`（记取消、清 pending）后**立即返回**：`aiLlmStep` 不替该 TP 推演一步，`aiLlmAutoPlay` 不再发起后续 TP 请求/推演。其余路径（成功、N1 回退、等待中拒绝、单阵营接管暂停、步数上限）逐字不变。

### 42.2 Store 层取消（`src/ui/gameStore.ts`）

- 模块级 `llmAbortController: AbortController | null` 与 `cancelLlmRequest()`（幂等：取出控制器、置 null、未中止则 `abort()`）。
- 触发中止的入口（同时递增 `llmRunEpoch`，迟到结果照旧丢弃）：
  - `setAiLlmEnabled` 值变化时；
  - `reset`（新开一局）与 `importSnapshotText`（导入快照替换会话）时；
  - `requestLlmIntent` 发起新请求前（若已有等待中的请求）；
  - `runWithLlmPending`（`aiLlmStep` / `aiLlmAutoPlay`）开始时。
- 每个进行中的异步操作各自持有自己的 `AbortController`，结束时只在仍是当前控制器时才清空引用（`finally`）；`signal` 经 `run(onPending, shouldContinue, signal)` 传给控制器层。旧请求若在 `abort()` 后仍迟到返回，`llmRunEpoch` 不匹配 ⇒ 照旧丢弃，不覆盖状态。
- 关闭开关后 `AbortSignal` 事件的拒绝不会产生 error 横幅、回退日志或权重（测试覆盖）。

### 42.3 测试（`tests/m9LlmBoard.test.ts` +2 项、`tests/m9LlmBoardUi.test.tsx` +2 项；全量 48 文件 544 项）

- 控制器：`sendLlmIntentRequest` 把 `AbortSignal` 透传给 `fetchImpl`；预先中止不发请求直接 `aborted`；请求进行中被中止（底层抛 `AbortError`）同样 `aborted`；不带 signal 时仍是 `provider_error` 且无 `aborted`。
- 控制器：`finishLlmIntent` 收到 `aborted` ⇒ 记「LLM 意图请求已取消」、`aiLlmPendingTp=null`、`error=null`、不写 `ReplayLog.llmWeights`/`ai.tpWeights`、`aiLlmLast` 不变；`aiLlmStep` 取消后不推演（步数不变）、`aiLlmAutoPlay` 只发起 1 次请求即停。
- jsdom：等待中的请求收到的 `init.signal` 是 `AbortSignal` 且未中止；关闭开关立刻 `signal.aborted === true` 且清 pending；重新开启再请求后用「新开一局」重置同样中止旧请求且新局归零。
- jsdom：底层 `fetch` 监听 `AbortSignal` 后以 `AbortError` 拒绝时，关闭开关不产生 error 横幅、不记回退/过期日志、不写权重。
- 架构回归：`tests/m6Architecture.test.ts` 的 Action 单入口断言（`commit(` 仅 `engineBridge.ts:1`、`applyAction(` 仅 `engineBridge` 定义与 `gameController.dispatchAction` 一次调用、`dispatchAction` 切片内计数 1）、`tests/m8Architecture.test.ts` 的 12 条 API 路由与无定时器断言全部保持通过；无新增 API 路由、无定时器（用 `AbortController`，未用 `setTimeout` 中止）。
- 全量：`pnpm typecheck`、`pnpm test`（48 文件 544 项，其中 Stage 37 新增 4 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。

### 42.4 缺口与未做项（截至 Stage 37）

- 取消只作用于客户端 HTTP 请求（`fetch` 的 `AbortSignal`）：服务端 `POST /api/llm/board-intent` 的提供商调用仍由 `timeoutMs`（缺省 4000ms）约束，不会因客户端断开提前中止（会话已结束的调用会白跑一次，但不影响客户端状态）；未给路由接 `request.signal`。——**已于 Stage 38（§43）打通**（路由 `request.signal` → `requestBoardIntent` → 意图层 `signal` → 提供商 `signal`，取消返回 `reason:"cancelled"`）。
- `AbortSignal` 只用于取消，不用于「切换为更长超时」等其它语义；`purpose/timeoutMs/maxAttempts` 仍未在界面暴露（§40.6 不变）。
- TP 中途重新规划、对话式追问、流式输出仍不做；`aiLlmEnabled`/`aiLlmLast` 仍只存 `UiState`。
- 任务模式开局入口、生产 `MISSION_REGISTRY`、真实任务地图坐标、TP1 SUPPORT 距离等 §38.5/§39.5 所列缺口不变；3D 棋盘未做。

## 43. M9 打磨切片：服务端 LLM 意图调用接入 `AbortSignal`（Stage 38，已实现）

依据：§42.4 记录的缺口「取消只作用于客户端 HTTP 请求，服务端 `POST /api/llm/board-intent` 的提供商调用仍由 `timeoutMs` 约束，不会因客户端断开提前中止；未给路由接 `request.signal`」。本阶段把 `AbortSignal` 端到端打通：客户端 `abort()` ⇒ 路由 `request.signal` ⇒ `requestBoardIntent` ⇒ `requestTacticalIntentFromSummary` ⇒ 提供商 `complete({ signal })`。**不新增官方规则取值、不改引擎/状态/回放/Action 合法性**。

### 43.1 意图层（`src/ai/intent.ts`）

- **`IntentCallFailureReason`** 新增 **`"cancelled"`**（`LlmFallbackReason` 随之扩展；`BOARD_INTENT_REASONS` 同步加入，允许服务端响应带 `reason: "cancelled"`）。
- **`IntentRequestOptions.signal?: AbortSignal`**：调用方取消信号。
- **`IntentCancelledError`**（内部类，`name = "IntentCancelledError"`）：与 `IntentTimeoutError` 区分；取消**不重试**、**不归为 timeout/provider_error**。
- **`requestTacticalIntentFromSummary(provider, summary, options)`**：
  - `options.signal` 预先已中止 ⇒ 不调用提供商，直接返回 `{ ok:false, fallback:true, reason:"cancelled", error:"LLM 意图请求已被调用方取消（AbortSignal）", attempts:0 }`；
  - 每次尝试都把 `controller.signal`（本地超时控制器）传给 `provider.complete`，并在 `callerSignal` 上挂 `abort` 监听：触发即 `controller.abort()` 并以 `IntentCancelledError` 结束该次 `Promise.race`（即使提供商忽略 signal 也能立刻返回）；
  - 捕获到 `IntentCancelledError` 或 `callerSignal.aborted` ⇒ 返回 `cancelled`（`attempts` 为已发起次数），**不重试**；
  - 循环每轮开始前也检查 `callerSignal?.aborted`（重试前取消 ⇒ 返回 `attempts - 1`）；
  - 每次尝试结束（成功或失败）都 `cleanup()`：清超时定时器、移除 `callerSignal` 的 `abort` 监听（不泄漏监听器）；
  - 无 `signal` 时行为与 §17/§48 原口径逐字不变（超时仍 `timeout`、提供商错误仍 `provider_error`、输出格式错误仍重试一次）。
- **`requestTacticalIntent(provider, obs, options)`** 经 `requestTacticalIntentFromSummary` 自动获得同样的取消能力（无需改签名）。

### 43.2 服务端与路由（`src/server/llmBoard.ts`、`src/app/api/llm/board-intent/route.ts`）

- **`BoardIntentOptions.signal?: AbortSignal`**：`requestBoardIntent` 把 `signal` 透传给 `requestTacticalIntentFromSummary`（仅在提供时写入 options）。取消时返回正常的 `BoardIntentResult`（`llmUsed:true`、`provider`、`chain`、`skipped`、`tp`、`perspective`、`elapsedMs` 照常），`ok:false / intent:null / weights:{} / fallback:true / reason:"cancelled"`，**不抛错**（`LlmSettingsError` 路径不变，隐藏字段仍是 400）。
- **`POST /api/llm/board-intent`**：调用 `requestBoardIntent` 时新增 `signal: request.signal`（Next.js Route Handler 的 `Request` 自带 `AbortSignal`；客户端断开/取消时触发）。无新增路由、无定时器、不接触密文/解密。
- 客户端 `llmFallbackReasonLabel`（`gameController.ts`）与 `llmReasonLabel`（`viewModel.ts`）补充 `"cancelled"` →「请求已被调用方取消」的中文文案（此前只在服务端响应里可能出现该 reason 的场景会落到原样字符串）。

### 43.3 测试（`tests/m9LlmBoard.test.ts` +3 项；全量 48 文件 547 项）

- 意图层：预先已取消不发提供商调用（`attempts:0`、`reason:"cancelled"`）；进行中取消让提供商 `signal.aborted` 为 true、结果 `cancelled` 且只尝试 1 次（`maxAttempts:2` 也不重试）；`parseBoardIntentResult` 接受 `reason:"cancelled"`；无 `signal` 时超时仍 `timeout`。
- 服务端：`requestBoardIntent` 收到已中止的 `signal` 返回 `llmUsed:true / reason:"cancelled" / attempts:0` 且可被 `parseBoardIntentResult` 通过。
- 路由：用真实 `Request` + `AbortController` 调 `POST`，验证 `fetchImpl` 收到的 `init.signal` 未中止；`controller.abort()` 后 `providerSignal.aborted === true`，路由以 200 返回 `{fallback:true, reason:"cancelled", llmUsed:true, provider:"openai:demo-model", attempts:1}`（密钥不出现在响应）。
- 架构回归：`tests/m8Architecture.test.ts`（12 条 API 路由、服务端/路由不直接 `fetch(`、无定时器）、`tests/m6Architecture.test.ts`（Action 单入口）保持通过；`tests/m5.test.ts`、`tests/m9LlmAi.test.ts` 等既有 LLM 测试不变。
- 全量：`pnpm typecheck`、`pnpm test`（48 文件 547 项，其中 Stage 38 新增 3 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。

### 43.4 缺口与未做项（截至 Stage 38）

- 取消依赖运行时把 HTTP 断开传播到 `request.signal`（Node 下 Next.js Route Handler 支持；单元测试用 `Request` + `AbortController` 显式验证，未做真实浏览器/网络断连集成测试）。`ai-game` 路由（§30 服务端自演）未接 `request.signal`（长跑自演不可取消）。
- `requestTacticalIntentFromSummary` 的取消是「立刻返回 + abort 提供商 signal」，不保证忽略 signal 的提供商进程内真正停止（其 Promise 可能继续跑完，但结果已被丢弃且不再占用调用方）。
- `purpose/timeoutMs/maxAttempts` 仍未在界面暴露（§40.6 不变）；TP 中途重新规划、对话式追问、流式输出仍不做。
- 任务模式开局入口、生产 `MISSION_REGISTRY`、真实任务地图坐标、TP1 SUPPORT 距离等 §38.5/§39.5 所列缺口不变；3D 棋盘未做。

## 44. M9 打磨切片：从回放第 N 步分叉继续对局（Stage 39，已实现）

依据：§31.5 / §40.6 / §43.4 反复列着的「无暂停/单步回退继续」缺口。本阶段把复盘面板的只读回放升级为「可从这里继续」：引擎纯函数 ⇒ 重放到第 N 步的状态与实战第 N 步后逐字节一致，因此可以截断回放前缀并从该局面继续对局。**不新增官方规则取值、不改引擎/Action/Counteract 等任何规则裁决、不改 `GameState` 字段；唯一写入口仍是 `dispatchAction → applyAction → commit`**。

### 44.1 桥接层（`src/ui/engineBridge.ts`）

- **`forkSessionAt(session, index): UiGameSession | null`**：
  - 缺 `initial`、序号非整数或越界（`0..steps.length`）⇒ 返回 `null`（不抛错）；
  - 用 `createReplaySession(initial, replay, params).runTo(index)` 重放出该步后的 `state`（与 `replayFrameAt` 同一重放口径与校验）；
  - 新回放：`steps` 只保留前 `index` 步并把 `seq` 重编为 `0..index-1`；`llmWeights` 只保留 `tp <= state.tp` 的记录，`index === 0` 时清空；其余回放字段原样；
  - 返回 `{ state, replay, params, seed, initial }`（`initial` 不变 ⇒ 分叉后仍可重放、可导出快照，N2/N6）；
  - 不改传入会话（不可变）；中间步骤重放失败时 `catch` 返回 `null`。
- **`aiHistoryFromReplay(session, index): OrderHistoryAction[]`**：用 `createReplaySession` 逐步推进，按「该步提交前的 `state.tp`」重建公开动作历史 `{ actorId, kind, tp }`——与 `dispatchAction` 里 `extendAiTurn(state.ai, action, prev.tp)` 的记录口径一致；因此分叉后 AI 的信念更新与 LLM 摘要视角与实战同一步完全相同。缺 `initial`/越界/重放失败返回 `[]`（或可用前缀）。
- **`replayStateAt(session, index): GameState | null`**：完整 `GameState` 只读查询（同上口径），供测试/调用方核对。

### 44.2 控制器与 store（`src/ui/gameController.ts`、`src/ui/gameStore.ts`）

- **`resumeFromReplay(state, index): UiState`**（纯函数）：
  - 缺 `initial` ⇒ 错误日志「从回放继续对局被拒绝」（detail：缺少可重放的初始状态）；
  - 序号越界 ⇒ 同日志（detail：`回放步数越界：N 不在 0..total`）；
  - `forkSessionAt` 失败 ⇒ 同日志（detail：`回放第 N 步重放失败，日志与初始状态不一致`）；三种情况都**原样保留当前对局**并 `error` 置该 detail；
  - 成功：替换 `session`，清空 `selectedOperativeId / selectedTargetId / moveMode / measureResult / deployPreview / movePreview`，`error=null`，`report` 重置为 `initialReportPanel()`（保留 `open`，视图重新展开），`ai` 设为 `{ tpWeights: forked.replay.llmWeights, history: aiHistoryFromReplay(...) }`，`aiLlmPendingTp=null`、`aiLlmLast=null`（`aiLlmEnabled` 与 `aiControl` 保留）；
  - 记 info 日志 **「从回放继续对局」**（detail：`回放到第 N / total 步并从这里继续：丢弃后续 D 步，历史 H 条，TP t`）与 notice **「已回退到第 N 步并从该处继续对局（丢弃 D 步）」**。
- **store action `resumeFromReplay(index)`**：先 `cancelLlmRequest()` 并递增 `llmRunEpoch`（与 `reset`/`importSnapshotText` 同口径：等待中的 LLM 请求被中止、迟到结果丢弃），再 `set(s => resumeFromReplay(s, index))`。
- `seekReplay` / `replayStepBy` 仍是**只读**查看，不改会话（既有行为与测试不变）。

### 44.3 复盘面板（`src/ui/ReportPanel.tsx`）

- 回看控件下方新增按钮 **`replay-resume`**：文案「从这里继续对局（丢弃后续 N 步）」；`disabled={frame === null}`（未查看回放帧、无 `initial` 或重放失败时不可用）；点击调用 `resumeFromReplay(frame.index)`。
- 旁注说明「以第 N 步后的局面为起点继续；后续步骤会被截断（引擎纯函数 ⇒ 可复现）」。
- 组件仍只 import `engineBridge` / `gameStore` / `viewModel`，不出现 `commit(` / `applyAction(`（M6 静态断言保持）。

### 44.4 测试（`tests/m9ResumeReplay.test.ts` 7 项 + `tests/m9ReportUi.test.tsx` +1 项；全量 49 文件 555 项）

- `forkSessionAt`：对 0/1/10/中段/末尾五种下标，分叉状态哈希等于 `replayFrameAt` 的 `stateHash`；`steps` 长度 = index 且 `seq` 连续；`initial`/`seed` 不变；前缀自身可 `replayGame` 重放并得到同一哈希；越界/非整数/缺 `initial` 返回 `null`。
- `llmWeights` 截断：第 0 步清空；处于 TP1 时只剩 `[1]`；处于 TP2 时剩 `[1,2]`；原会话未被修改。
- `aiHistoryFromReplay`：下标 0/1/5/末尾都与 `ai.history.slice(0, index)` 完全一致；越界取可用前缀。
- `resumeFromReplay`（控制器）：清空选择/预览/LLM pending/last，保留开关与接管设置；状态哈希与回放帧一致且与分叉前不同；`ai.history` 截断一致；分叉后可继续 `aiStep`；导出/导入快照后完整重放同哈希；边界三种拒绝（越界/缺 initial/篡改步骤导致重放失败）保留原会话并记错误日志。
- 分叉后 `aiAutoPlay` 仍能打到终局且可重放（N2）。
- `seekReplay` 只读对照（不改会话与回放）。
- jsdom：推 2 步 → 展开复盘 → 未查看回放帧时按钮禁用；点「初始」后文案含「丢弃后续 2 步」；「下一步」到第 1 步后文案变为「丢弃后续 1 步」；点击后回放截断为 1 步、阶段回到 deploy、AI 历史 1 条、日志含「从回放继续对局」、位置显示 `0 / 1`、按钮重新禁用；分叉后可再次选部署区推进。
- 架构回归：`tests/m6Architecture.test.ts`（Action 单入口、组件层 import 白名单、`viewModel` 与 `gameController` import 严格相等）与 `tests/m8Architecture.test.ts`（12 条 API 路由）保持通过。
- 全量：`pnpm typecheck`、`pnpm test`（49 文件 555 项，其中 Stage 39 新增 8 项）、`pnpm build` 均通过；冻结旧回放回归（§20.2）仍为 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

### 44.5 缺口与未做项（截至 Stage 39）

- 「暂停」是「回看 + 从这里继续」的语义，不是自动推演的运行中暂停：`aiLlmAutoPlay` 两次 TP 等待之间仍是同步长循环（事件循环不被打断，长局阻塞主线程；受 `AI_AUTO_MAX_STEPS` 保护）。
- 分叉会**丢弃**后续步骤（不可撤销地覆盖当前会话回放）；没有「保留分支树/多分支回放」或「分叉前自动导出快照」。分叉前想保留原局需先手动导出快照。
- `llmWeights` 按 `tp <= 分叉处 TP` 保留：若在同一 TP 内回退，该 TP 已记录的权重仍保留（回退到 TP 开场前则不会重复请求该 TP 的 LLM 意图——`prepareLlmIntentRequest` 认为该 TP 已记录）。这是「同 TP 权重一致」的保守选择，未做更细粒度（按步）的权重失效。
- `resumeFromReplay` 不恢复「截止到分叉步的战报/回放帧」（`report` 被清空待刷新，属预期）；`aiControl` 保持原设置（若分叉点归属与设置不一致，AI 推演会按 Stage 34 规则拒绝/暂停）。
- 任务模式开局入口、生产 `MISSION_REGISTRY`、真实任务地图坐标、TP1 SUPPORT 距离等 §38.5/§39.5 所列缺口不变；3D 棋盘未做。

## 45. M9 数据扩充：第二支官方队伍 Angels of Death（Stage 40，已实现）

依据：v4 表 6-1 M9「数据扩充与打磨：**每加一支队伍 / 任务包，引擎单测全绿、旧回放不破**」与 §12 长期缺口「仍无第二支官方队伍数据」。本阶段从官方下载渠道取得 **Angels of Death** 在线规则 PDF（`eng_26-08_killteam_angels_of_death_online_rules-1rwlnicmkz-qjtykwlybg.pdf`，2026-12 可下载，已存于 gitignored `data/sources/official/teams/`），登记为**第二支生产队伍**并注册到 `TEAM_REGISTRY`。**不新增引擎行为、不改引擎、不改旧队伍数据、不改冻结旧回放**；所有数值逐条出处为 [AOD] PDF 页码。

### 45.1 官方数据来源与抽取（离线工具，不入库）

- 官方下载索引：`POST https://www.warhammer-community.com/api/search/downloads/`（`gameSystem: "kill-team"`, `language: "english"`）共 72 条，含 **36 份 team-rules、22 份 mission-packs、6 份 key-downloads**。本轮下载到本地（`data/sources/` 已 gitignore，不入库、不分发）：
  - `teams/angels_of_death.pdf`（Angels of Death，14 页，2026-12 官方在线规则 PDF；第二支队伍数据来源）；
  - `missions/approved_ops_2026.pdf`（Approved Ops 2026 Tournament Companion，12 页，2025-06 版）；
  - `missions/volkus_compound.pdf`（Volkus Compound Mission Pack，14 页，2025-04 版）；
  - `missions/blood_and_zeal.pdf`（Blood and Zeal Mission Pack，11 页，2025-06 版；核对用）；
  - `missions/armageddon.pdf`（Killzone: Armageddon，6 页，2026-12 版；重下核对）。
- **抽取工具**：既有 `data/parsed/parse-pdf.mjs` 对使用**自定义字形编码（单字节 / 子集化字体 + ToUnicode CMap）**的官方 PDF 只能抽到乱码（如 `Chainswrd`、`3 + 15` 缺字）。本轮新增 `data/parsed/parse-pdf-unicode.mjs`（带 ToUnicode CMap 与嵌套资源字典解析，自研）并最终以 **pdfjs-dist**（装在系统临时目录 `%TEMP%/pdfx`，**不进入项目依赖**）抽取，得到可读全文（`[AOD] p.1–14` 已逐卡核对无误）。以上均为 gitignored 的离线分析产物，**不参与构建、不被应用读取**。

### 45.2 数据与口径（`src/data/angelsOfDeath.ts`，逐条 `[AOD]` 页码）

- **数据卡（`AOD_DATASHEETS`，9 张，[AOD] p.1–3 + 勘误 p.10）**：
  | role | APL | MOVE | SAVE | WOUNDS | Leader | unique | 出处 |
  |---|---|---|---|---|---|---|---|
  | `space_marine_captain` | 3 | 6" | 3+ | 15 | 是 | 是 | p.1, p.4, p.12 |
  | `assault_intercessor_sergeant` | 3 | 6" | 3+ | 15 | 是 | 是 | p.1, p.4, p.12 |
  | `intercessor_sergeant` | 3 | 6" | 3+ | 15 | 是 | 是 | p.1–2, p.4, p.12 |
  | `assault_intercessor_grenadier` | 3 | 6" | 3+ | 14 | 否 | 是 | p.2, p.4, p.12 |
  | `assault_intercessor_warrior` | 3 | 6" | 3+ | 14 | 否 | **否**（可重复） | p.2, p.4, p.12 |
  | `eliminator_sniper` | 3 | 7" | 3+ | 12 | 否 | 是 | p.3, p.4, p.12 |
  | `heavy_intercessor_gunner` | 3 | **5"**（勘误 p.10） | 3+ | 18 | 否 | 是 | p.2, p.4, p.12 |
  | `intercessor_gunner` | 3 | 6" | 3+ | 14 | 否 | 是 | p.3, p.4, p.12 |
  | `intercessor_warrior` | 3 | 6" | 3+ | 14 | 否 | **否**（可重复） | p.3, p.4, p.12 |
  - 关键词逐条按卡面原文（`ANGEL OF DEATH`, `IMPERIUM`, `ADEPTUS ASTARTES`, 角色词）。注意 [AOD] p.1 Intercessor Sergeant 卡面印的是 `APEPTUS ASTARTES`（官方拼写错误）；数据里统一按其它卡写法记 `ADEPTUS ASTARTES`，该处原样差异仅在此记录。
  - 专属能力只登记标识（`heroic_leader` / `iron_halo` / `doctrine_warfare` / `chapter_veteran` / `grenadier` / `camo_cloak` / `optics`），**未接入引擎**（`AOD_ABILITY_NAMES` 提供原文名）。
- **武器档案（`AOD_WEAPONS`，22 条，[AOD] p.1–3 + 勘误 p.10）**：NAME / ATK / HIT / DMG / WR 逐条录入；多档案武器拆成单档案 `Weapon`：`Plasma pistol`（standard / supercharge）、`Stalker bolt rifle`（heavy / mobile）、`Heavy bolter`（focused / sweeping）、`Auxiliary grenade launcher`（frag / krak）、`Bolt sniper rifle`（executioner / hyperfrag / mortis）。
  - 规则形状全部复用既有 `WeaponRule`：`Heavy (Dash only)` 记 `{ type: "heavy", only: ["dash"] }`（对照 §11 中 Legionaries 的 `Heavy (Reposition only)` 口径，**未改引擎**）；`Seek Light` 记 `{ type: "seek" }`（引擎已有 `seek` 规则）。
  - **勘误（[AOD] p.10）**：HEAVY INTERCESSOR GUNNER 补 `Bolt pistol` 武器档案并 Move 改为 5"；DUELLER / RESOLUTE / SHARPSHOOTER / SIEGE SPECIALIST / SPACE MARINE CAPTAIN Heroic Leader 与 TILTING SHIELDS 文案按勘误更新；「ELIMINATOR SNIPER 与 HEAVY INTERCESSOR GUNNER 不能同时编入」已删，故两者可同队编入（数据中两者都 `unique: true` 但无互斥）。
- **装备选项（`AOD_WEAPON_OPTIONS`，15 项）**：对应编成列表选择名（`Plasma pistol`, `Hand flamer`, `Heavy bolt pistol`, `Chainsword`, `Power fist`, `Power weapon`, `Thunder hammer`, `Auto bolt rifle`, `Bolt rifle`, `Stalker bolt rifle`, `Fists`, `Bolt pistol`, `Heavy bolter`, `Auxiliary grenade launcher`, `Bolt sniper rifle`）。
- **编成（[AOD] p.4, p.12）**：`killTeamSize = 6`、`leaderCount = 1`；1 名 Leader 池 = ASSAULT INTERCESSOR SERGEANT / INTERCESSOR SERGEANT / SPACE MARINE CAPTAIN；5 名 = ASSAULT INTERCESSOR GRENADIER / ASSAULT INTERCESSOR WARRIOR / ELIMINATOR SNIPER / HEAVY INTERCESSOR GUNNER / INTERCESSOR GUNNER / INTERCESSOR WARRIOR；`operativeChoice = null`（无 Mark 系统——填 `mark` 会被 `validateRoster` 拒绝）。装备组合逐条按 p.12：
  - Assault Intercessor Sergeant：`[Hand flamer | Heavy bolt pistol] + [Chainsword | Power fist | Power weapon | Thunder hammer]`，或 `Plasma pistol + Chainsword`（9 组）；
  - Intercessor Sergeant：`[Auto bolt rifle | Bolt rifle | Stalker bolt rifle] + [Chainsword | Fists | Power fist | Power weapon | Thunder hammer]`（15 组）；
  - Space Marine Captain：`Plasma pistol + Power fist`（1 组）；
  - Assault Intercessor Grenadier / Warrior：`Heavy bolt pistol + Chainsword`（各 1 组）；
  - Eliminator Sniper：`Bolt pistol + Bolt sniper rifle + Fists`（1 组）；
  - Heavy Intercessor Gunner：`Bolt pistol + Heavy bolter + Fists`（1 组；Bolt pistol 来自勘误）；
  - Intercessor Gunner：`Bolt pistol + Auxiliary grenade launcher + [Auto bolt rifle | Bolt rifle | Stalker bolt rifle] + Fists`（3 组）；
  - Intercessor Warrior：`[Auto bolt rifle | Bolt rifle | Stalker bolt rifle] + Fists`（3 组）。
- **Archetypes / Faction rules**：`["SECURITY", "SEEK & DESTROY"]`（[AOD] p.4, p.12）；`["astartes", "chapter_tactics"]`（[AOD] p.4–8，只登记不接入）。

### 45.3 注册与兼容性（`src/data/teams.ts`）

- 新增 `ANGELS_OF_DEATH_TEAM`（`id: "angels_of_death"`，别名 `Angel of Death` / `Astartes`，`source: "[AOD] p.1–14"`），`TEAM_REGISTRY = buildTeamRegistry([LEGIONARIES_TEAM, ANGELS_OF_DEATH_TEAM])`。**引擎零改动**：`TeamDefinition` 数据驱动路径此前已具备（§20），只需注册。
- 既有 `tests/m9.test.ts` 的「注册表只接受已注册队伍」断言中 `Object.keys(TEAM_REGISTRY)` 由 `["legionaries"]` 更新为 `["legionaries", "angels_of_death"]`，并新增 `getTeamDefinition("angels_of_death", …)` 断言；其余断言（旧队伍、合成队伍、`toString` 原型键等）原样通过。
- 旧队伍与冻结旧回放不变：Legionaries 数据未改动，开放对战默认双方仍是 Legionaries；冻结旧回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。

### 45.4 测试（`tests/m9AngelsOfDeath.test.ts` 5 项 + `tests/m9.test.ts` 更新；全量 50 文件 560 项）

- 数据卡逐项核对：9 张、APL/MOVE/SAVE/WOUNDS/Leader/unique 与 [AOD] p.1–3 + p.10 勘误一致（Heavy Intercessor Gunner Move 5"、Wounds 18；Eliminator Sniper Move 7"、Wounds 12；两个 WARRIOR 可重复、其余 unique）；Archetypes / Faction rules / 能力标识齐全。
- 武器档案逐项核对：22 条 NAME/ATK/HIT/DMG/Range/WR 与 [AOD] p.1–3 一致（含勘误补的 Bolt pistol）；每个 option 引用的档案都存在且每个档案都被引用；抽查 Heavy (Dash only) / Torrent / Piercing Crits / Devastating / Seek / Silent 等规则形状。
- 编成约束：`validateTeamDefinition` 通过；合法 6 人表通过；填 `mark` 被拒（无阵营选项系统）；重复 unique 角色被拒、两名 WARRIOR 可行、两个 Leader 被拒、不在 p.12 列表的装备组合被拒；`canonicalTeamLoadout` 对 Sergeant/Captain/Gunner 允许组合与顺序无关标准化正确；未注册队伍仍拒绝。
- 跨队开放对战：Legionaries vs Angels of Death 开局成功（12 名干员），属性/多档案武器按数据映射（Heavy Intercessor Gunner woundsMax 18 / moveIn 5；Bolt sniper rifle 3 档案；Heavy bolter 2 档案；Aux grenade launcher 2 档案；Plasma pistol 2 档案）；按引擎规则完成部署（全部落位且 conceal）进入 TP1 并走完 Strategy 流程（roll/decide/pass）；回放可完整重放且状态哈希一致（引擎纯函数）。
- `rosterToOperatives`：AOD 干员关键词含 `ANGEL OF DEATH` 与 `ADEPTUS ASTARTES`，未部署初始状态正确；非法军表抛 `RosterValidationError`。
- 旧回放回归：`tests/m9.test.ts` 冻结旧回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`；Legionaries 相关单测（`tests/legionaries.test.ts`、`tests/ros.test.ts`、`tests/rosz.test.ts`、`tests/openPlay.test.ts`）全部不变。
- 全量：`pnpm typecheck`、`pnpm test`（50 文件 560 项，其中 Stage 40 新增 5 项）、`pnpm build` 均通过；M6 Action 单入口与 M8 架构断言（12 条 API 路由、无定时器、零 `NEXT_PUBLIC_`）保持通过。

### 45.5 未接入 / 限制（截至 Stage 40）

- **只登记数据，未实现队伍规则**：Astartes（重复 Shoot/Fight：每次激活可做两次 Shoot 或两次 Fight，两次 Shoot 时至少一件为 bolt 武器，bolt sniper rifle / heavy bolter 第二次若都用需多花 1AP）、Chapter Tactics（8 项：AGGRESSIVE / DUELLER / RESOLUTE / STEALTHY / MOBILE / HARDY / SHARPSHOOTER / SIEGE SPECIALIST 的选择与效果）、Strategy/Firefight ploys——**Stage 42（§47）已接入 Astartes；Stage 43（§48）已接入 Chapter Tactics 承载与第一批 4 项（AGGRESSIVE / SHARPSHOOTER / SIEGE SPECIALIST 前半 Saturate / HARDY）及界面选择入口**；其余 4 项（DUELLER / RESOLUTE / STEALTHY / MOBILE）与 SIEGE SPECIALIST 的 assist 半边（**Stage 44/45 各项与 Stage 49 §54 assist 半边均已接入**）、以下 ploys/装备/专属能力仍缺：（COMBAT DOCTRINE / AND THEY SHALL KNOW NO FEAR / ADAPTIVE TACTICS / INDOMITUS / ADJUST DOCTRINE / TRANSHUMAN PHYSIOLOGY / SHOCK ASSAULT / WRATH OF VENGEANCE）与 Faction Equipment（PURITY SEALS / CHAPTER RELIQUARIES / TILTING SHIELDS / AUSPEX）、数据卡专属能力（Heroic Leader / Iron Halo / Doctrine Warfare / Chapter Veteran / Grenadier / Camo Cloak / OPTICS）均**未接入引擎**；`unique` 能力注册表仍为空。
- `Seek Light` 以既有 `{ type: "seek" }` 表示（引擎只有单一 `seek` 规则；`Seek Light` 的「仅忽略 Light 掩体」细分未建模）。
- 界面仍只开双方 Legionaries 开放对战（无队伍选择 UI，无 `.ros` 上传入口）；AOD 目前通过数据层/注册表与 `.ros` 子集口径使用（`importRos` 仍只认 Legionaries，不做 AOD 的 `.ros` 导入）。——**队伍选择 UI 已于 Stage 41（§46）补齐**；`.ros` 上传入口仍缺。
- 任务包数据（本轮下载的 Approved Ops 2026 / Volkus Compound / Blood and Zeal / Armageddon）**未登记**：mission 地图只有字母标记与图片、没有可文本抽取的坐标，仍不编造；`MISSION_REGISTRY` 仍为空（§12/§32.5 不变）。
- 其它既有缺口不变：TP1 SUPPORT 距离 +3″、contest 几何近似、3D 棋盘未做。

## 46. M9 打磨切片：界面可选对阵队伍（Stage 41，已实现）

依据：Stage 40（§45）把 Angels of Death 注册为第二支官方队伍后的直接缺口——**界面仍只开双方 Legionaries 的开放对战**，AOD 数据只能通过数据层/测试使用。本阶段在界面加「Alpha 队伍 / Beta 队伍」下拉，先选队伍、点「新开一局」按所选队伍生成对局。**不新增官方规则取值、不改引擎、不改 `GameState` 字段**（队伍差异已体现在 `operatives[].weapons/keywords/woundsMax` 里，不需要新状态字段 ⇒ 旧状态哈希不变）。

### 46.1 数据与桥接（`src/data/defaultRosters.ts`、`src/ui/engineBridge.ts`）

- **`defaultAodAlphaRoster()`**（[AOD] p.12 合法编成）：SPACE MARINE CAPTAIN（`plasma_pistol + power_fist`，该角色唯一合法组合）、ASSAULT INTERCESSOR GRENADIER（`heavy_bolt_pistol + chainsword`）、ELIMINATOR SNIPER（`bolt_pistol + bolt_sniper_rifle + fists`）、HEAVY INTERCESSOR GUNNER（`bolt_pistol + heavy_bolter + fists`，Bolt pistol 来自 p.10 勘误）、INTERCESSOR GUNNER（`bolt_pistol + auxiliary_grenade_launcher + auto_bolt_rifle + fists`）、ASSAULT INTERCESSOR WARRIOR（`heavy_bolt_pistol + chainsword`）。
- **`defaultAodBetaRoster()`**（[AOD] p.12）：ASSAULT INTERCESSOR SERGEANT（`heavy_bolt_pistol + chainsword`）、ASSAULT INTERCESSOR WARRIOR ×2、INTERCESSOR WARRIOR ×2（`bolt_rifle` / `stalker_bolt_rifle`）、INTERCESSOR GUNNER；干员 id 前缀 `a-aod-*` / `b-aod-*`，跨队唯一。
- **`defaultRosterForTeam(teamId, side)`**：按队伍 id 取默认军表；未知队伍抛 `未知队伍：<id>（无法生成默认军表）`。
- **`DEFAULT_OPERATIVE_LABELS`** 扩展为 Legionaries + Angels of Death 两张默认军表的 id → 数据卡名合并表；`defaultOperativeLabel` 语义不变（查不到回落 id）。
- `engineBridge` 新增：
  - **`DEFAULT_TEAM_ID = "legionaries"`**；
  - **`availableTeamIds()`**（`Object.keys(TEAM_REGISTRY)`，唯一白名单来源；`viewModel` 不能直接 import 数据层，必须经此转出）；
  - **`teamDisplayName(id)`** / **`matchTeamsLabel(alpha, beta)`**（如 `Angels of Death vs Legionaries`）；
  - **`CreateUiGameOptions.alphaTeam? / betaTeam?`**（缺省 `"legionaries"`）；`createUiGame` 校验两队都在 `TEAM_REGISTRY`（未知队伍抛 `未知队伍：<id>（可选：legionaries, angels_of_death）`），再按队伍调 `defaultRosterForTeam`；**不传时与旧行为逐位一致**；
  - **`inferTeamsFromState(state): TeamPair`**：按干员 `keywords`（`ANGEL OF DEATH` / `LEGIONARY`）推断两侧队伍，推不出回落默认；供导入快照回填与队伍选择器展示。
- **`restoreSessionSnapshot`** 改为先 `inferTeamsFromState(restored.state)` 再 `createUiGame({ seed, params, alphaTeam, betaTeam })` 做基线重放校验——AOD 快照也能重建 `initial`（战报/回放帧可用）；失败仍退化为无 `initial`（不阻塞恢复）。

### 46.2 控制器与状态（`gameController.ts`、`gameStore.ts`）

- `UiState` 新增 **`alphaTeam: string` / `betaTeam: string`**（初始/重置 `"legionaries"`；只存界面状态，不写 `GameState`/快照/回放）。
- `createInitialUiState(seed?, teams?: { alphaTeam?, betaTeam? })`（第二个参数可选，现有单参调用不变），新局日志为
  `新局开始：种子 <seed> · 无任务开放对战（<队伍 vs 队伍>）`（**保留** `新局开始：种子 <seed>` 前缀）。
- **`resetGame(state, seed?)`** 保留当前 `alphaTeam/betaTeam` 并用它们建新会话（「先选队伍 → 点新开一局生效」）；空种子拒绝仍保留原对局。
- **`setGameTeams(state, alphaTeam, betaTeam)`**：白名单校验（`availableTeamIds()`）→ 未知队伍 `rejectWithLog("切换对阵队伍被拒绝", …)` 且不改状态；同值返回原引用；变更写 info 日志「切换对阵队伍」（detail 含「点『新开一局』后生效（当前对局不受影响）」）与 notice；**不重开当前对局**。
- `importSnapshotText` 成功后按 `inferTeamsFromState(session.state)` 回填 `alphaTeam/betaTeam`（连同既有 `ai`/`aiLlmPendingTp`/`aiLlmLast` 重置）。
- `gameStore` 新增 action `setGameTeams(alpha, beta)`（只转发到控制器纯函数）；`reset` 已有 `cancelLlmRequest()`/`llmRunEpoch += 1` 无需改。

### 46.3 面板与展示（`viewModel.ts`、`GameShell.tsx`）

- `viewModel` 新增 **`buildTeamPickerVM(state, alphaTeam, betaTeam)`**：`teams`（来自 `availableTeamIds()`）、`alphaTeam/betaTeam`（非法回落第一个合法 id）、`alphaLabel/betaLabel`、`currentMatchLabel`（从干员关键词推断的当前对局队伍）、`pendingChange`、`statusText`（未变更：「当前对局：Legionaries vs Legionaries（点『新开一局』按当前选择重开）。」；已变更：「已选 A vs B：点『新开一局』后生效（当前对局仍是 …）。」）。`viewModel` 的 import 仍严格等于 `["./engineBridge"]`（M6 断言）。
- `GameShell.tsx` 的 `new-game-form` 新增 `alpha-team-select` / `beta-team-select` 两个 `<select>`（选项＝Legionaries / Angels of Death）与 `team-picker-status` 提示行；`seed-input` / `new-game-btn` testid 与提交行为不变。
- 干员卡/日志里的 AOD 干员名由 `defaultOperativeLabel` 扩展表提供（如 `a-aod-captain` → Space Marine Captain）。

### 46.4 数据比对（Stage 41 顺带复核，不新增数据）

- 用第三方建表站 **ktdash.app `/killteams/IMP-AOD`** 与官方 `eng_26-08_killteam_angels_of_death_online_rules`（2026-12 下载索引，updated 26/08/2026）复核 Stage 40 数据：**9 张数据卡属性、22 条武器档案的 ATK/HIT/DMG/射程/规则、编成组合、unique 规则全部一致**，无修正项。
- 新发现（未改数据、记为缺口）：官方数据卡右下角印的 `40` / `32` 是**基座直径 mm**（SPACE MARINE CAPTAIN、HEAVY INTERCESSOR GUNNER、ELIMINATOR SNIPER 为 40mm，其余 32mm）；引擎 `baseRadius` 仍是全体 1" 占位（§12 既有缺口，改动会动快照/旧哈希，留待单独阶段）。ktdash 还列有 AOD 的 3 个 TacOps（Seek & Destroy: Sweep & Clear / Dominate / Rout；Security: Plant Banner / Martyrs / Envoy）——超出本阶段范围，未登记。`wahapedia.ru` 返回 403，未能作为对照源。

### 46.5 测试（`tests/m9TeamPicker.test.ts` 11 项 + `tests/m9TeamPickerUi.test.tsx` 3 项；全量 52 文件 574 项）

- 桥接/默认值：默认 `createUiGame()` 仍是 Legionaries vs Legionaries（干员 id 列表与 `defaultAlphaRoster`/`defaultBetaRoster` 完全一致）；显式传 `"legionaries"` 与不传 `stateHash` 相同；`availableTeamIds()` = `["legionaries","angels_of_death"]`；`createUiGame({alphaTeam:"angels_of_death"})` 生成 12 名干员、AOD 侧 `keywords` 含 `ANGEL OF DEATH`、Heavy Intercessor Gunner woundsMax 18 / moveIn 5、Eliminator Sniper woundsMax 12 / moveIn 7；双方 AOD 也可开局且 id 唯一；未知队伍（含 `toString` 原型键）抛错；`defaultOperativeLabel` 覆盖 AOD 干员并保留未知 id 回落；`inferTeamsFromState` 正反例。
- 控制器：`createInitialUiState("seed")` 默认队伍与日志；`createInitialUiState("seed", {alphaTeam, betaTeam})` 生效；`setGameTeams` 未知队伍被拒（不改 `session` 引用、写「切换对阵队伍被拒绝」error）、合法变更保留原 `session` 引用并写「切换对阵队伍」info + notice、同值返回原引用；`resetGame` 保留队伍并生成对应军表、空种子仍被拒；**AOD vs Legionaries 用 `aiAutoPlay` 跑到 `game_end` 且 `replayGame` 重放终局哈希一致、同种子同队伍再跑哈希一致（N2）**；AOD 对局可 `aiStep` / `seekReplay` / `resumeFromReplay`；导出 AOD 快照后导入回填 `alphaTeam="angels_of_death"`、`initial` 重建且重放同哈希。
- jsdom：默认下拉值 `legionaries`、选项值/文案正确、状态提示含 `Legionaries vs Legionaries`、状态哈希等于默认开局基线；只改下拉不重开（`session` 引用不变、写「切换对阵队伍」、提示「新开一局」）→ 点「新开一局」生成 AOD 对局（12 张干员卡、AOD 干员卡显示角色名、日志含 `Angels of Death vs Legionaries`）→ 切回 Legionaries 再开哈希回到基线；对局推进后改选队伍不影响当前 `session`；注入 AOD 状态后下拉显示 `angels_of_death`。
- 回归：`tests/m6.test.ts`、`tests/m6Ui.test.tsx`（`seed-input`、「新局开始：种子 m6-ui-jsdom」前缀等）、`tests/m6Architecture.test.ts`（`viewModel` import 严格等于 `["./engineBridge"]`、Action 单入口）、`tests/m8Architecture.test.ts`（12 条 API 路由、无定时器）全部通过；冻结旧回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。
- 全量：`pnpm typecheck`、`pnpm test`（52 文件 574 项，其中 Stage 41 新增 14 项）、`pnpm build` 均通过。

### 46.6 缺口与未做项（截至 Stage 41）

- 只支持两支已注册队伍（Legionaries / Angels of Death）的**默认军表**；界面无 `.ros` 上传、无军表编辑/选择干员/装备（`.ros` 导入仍只认 Legionaries，§26.4/§45.5 不变）。——**界面 `.ros` / `.rosz` 导入导出入口已于 Stage 50（§55）补齐，可把导入军表用于下一局；仍无军表编辑/选择干员/装备，导入仍只认 Legionaries。**
- 队伍选择不写入 `GameState`/快照/回放：导入快照按干员 `keywords` 推断回填（若快照含自定义/合成队伍则回落 `legionaries`，`initial` 重建可能失败但不阻塞恢复）。
- AOD 队伍规则（Astartes 重复 Shoot/Fight、Chapter Tactics、ploys、专属能力）仍未接入引擎（§45.5，下一阶段 B）；`baseRadius` 仍 1" 占位（官方 32/40mm 未落地）。——**Astartes 已于 Stage 42（§47）接入**；**Chapter Tactics 第一批 4 项（AGGRESSIVE / SHARPSHOOTER / SIEGE SPECIALIST 前半 / HARDY）与选择入口已于 Stage 43（§48）接入**；DUELLER / RESOLUTE / STEALTHY / MOBILE、SIEGE SPECIALIST 的 assist 半边、ploys / 专属能力仍缺。——**DUELLER / RESOLUTE / MOBILE 已于 Stage 44（§49）接入；STEALTHY 已于 Stage 45（§50）接入（8 项全部接入）**；仅剩 ploys / 专属能力（SIEGE SPECIALIST 的 assist 半边已于 Stage 49 §54 接入）。**Seek Light 细分已于 Stage 47（§52）接入；官方基座 32/40mm 已于 Stage 48（§53）落地**。
- 任务包数据、真实地图坐标、`MISSION_REGISTRY` 仍缺（§12/§32.5 不变）；TP1 SUPPORT 距离 +3″、contest 几何近似、3D 棋盘未做。

## 47. M9 打磨切片：Angels of Death 的 Astartes 规则（Stage 42，已实现）

依据：§45.5 的「只登记数据，未实现队伍规则」缺口；[AOD] p.5 的 **Astartes**：
「During each friendly ANGEL OF DEATH operative's activation, it can perform either two Shoot actions or two Fight actions. If it's two Shoot actions, a bolt weapon must be selected for at least one of them, and if it's a bolt sniper rifle or heavy bolter, 1 additional AP must be spent for the second action if both actions are using that weapon. Each friendly ANGEL OF DEATH operative can counteract regardless of its order.」本阶段只接入这一条；Chapter Tactics / ploys / 专属能力仍不做（§45.5）。**不改 `GameState` 既有字段语义、不写旧状态新键**（新字段只在 AOD 干员上出现）⇒ 冻结旧回放哈希不变。

### 47.1 引擎字段（`src/engine/types.ts`）

- `Operative.astartes?`（可选）：`{ repeat: "shoot_fight_max2"; shootBoltRequired: boolean; bothShootExtraApWeapons: string[] }` —— 由数据层在 `team.id === "angels_of_death"` 时写入；其它队伍不写（缺省 = 无 Astartes）。
- `Operative.astartesRepeatUsed?`（可选）：`{ shoot: number; fight: number; firstShootWeaponId?: string }` —— 本次激活已执行的 Shoot/Fight 次数与第一次 Shoot 用的武器 id；**首次行动后才写入**（新激活、反制开始、Ready step 时 `delete`），缺省等价 `{ shoot: 0, fight: 0 }`。
- 两键都在 AOD 干员上才出现；Legionaries / 合成队伍 / 冻结旧回放的状态完全不写 ⇒ **旧状态哈希逐位不变**。

### 47.2 引擎规则（`src/engine/engine.ts`、`src/engine/actions.ts`）

- **`canRepeat(op, kind)`**：除 `repeatExceptions` 外，`op.astartes?.repeat === "shoot_fight_max2"` 时 `shoot` 允许到 `astartesKindCount(op,"shoot") < 2`、`fight` 允许到 `< 2`（**各至多 2 次，不能 2+2**：Shoot+Shoot 后不能 Fight 两次、Fight+Fight 后不能 Shoot 两次；仍受 APL 与 `actionsUsed` 一次性规则约束）。
- 新增导出 **`astartesKindCount(op, kind)`**、**`astartesSecondShootRule(op, weaponName)`**、**`astartesExtraShootAp(op, weaponId)`**：
  - `astartesSecondShootRule`：仅当 `shootBoltRequired` 且本次激活已射过 1 次时生效——第二次 Shoot 的武器名不含 `bolt`（大小写不敏感）且**第一次用的也不是 bolt 武器**（`firstShootWeaponId` 查武器名）⇒ 返回拒绝理由（`shoot.canExecute` 据此返回 false）；
  - `astartesExtraShootAp`：武器在 `bothShootExtraApWeapons`（bolt sniper rifle 三个档案 + heavy bolter 两个档案）且已射过一次且**第一次用的是同一把**（`firstShootWeaponId === weaponId`）⇒ 返回 1，否则 0。
- **`shoot` 的 `effectiveCost`**：非反制时，若第二次同用加分武器 ⇒ `ap = params.apCost.shoot + astartesExtraShootAp(...)`（= 2AP）；`canExecute` 加 `astartesSecondShootRule` 校验。反制不适用（反制只有 1 个 1AP 动作）。
- **`payCost`**：`actor.astartes?.repeat === "shoot_fight_max2"` 时在既有 `aplSpent/actionsUsed` 记录后递增 `astartesRepeatUsed.shoot`（`shoot` 动作；`guard` 视为 Shoot 但它是零移动守卫动作，按 Astartes 文本「two Shoot actions」不计入 — 详见 §47.5）或 `.fight`（`fight` / `hatchway_fight`）；第一次 Shoot 时用 `action.spec.weaponId ?? weaponsUsed 末位` 记 `firstShootWeaponId`（未显式指定 weaponId 时 `apply` 已把实际选中武器写入 `weaponsUsed`）。
- **重置点**：`setOrder`（新激活）、`counteract`（开始反制）、Ready step（`chooseInitiative` 里的 `next.operatives.forEach`）都 `delete op.astartesRepeatUsed`；`endActivation` 不清（由下一次 `setOrder` / Ready step 清）。
- **`counteractAnyOrder`**：数据层对 AOD 干员写 `true`（`roster.ts`）——引擎既有 `hasEligibleCounteract` / `activationGate` 的 `order === "engage" || counteractAnyOrder` 分支自然生效（无新代码）。
- 快照校验（`snapshot.ts`）：可选 `astartes`（`repeat` 必须 `"shoot_fight_max2"`、`shootBoltRequired` 布尔、`bothShootExtraApWeapons` 字符串数组）与 `astartesRepeatUsed`（`shoot`/`fight` 整数 0..2、可选 `firstShootWeaponId` 非空字符串）；畸形被拒。
- Observation（`src/ai/observation.ts`）：`OperativeView` 增加可选 `astartesRepeatUsed`（AI 看得到自己本次激活剩余次数）；`FORBIDDEN_ENEMY_KEYS` 加入 `"astartesRepeatUsed"`（敌方视图不得含该隐藏台账）。

### 47.3 数据层（`src/data/roster.ts`）

- `teamOperativeToEngine` 对 `team.id === "angels_of_death"` 写入 `astartes`（`repeat: "shoot_fight_max2"`、`shootBoltRequired: true`、`bothShootExtraApWeapons: ["bolt_sniper_rifle_executioner", "bolt_sniper_rifle_hyperfrag", "bolt_sniper_rifle_mortis", "heavy_bolter_focused", "heavy_bolter_sweeping"]`）与 `counteractAnyOrder: true`。Legionaries 仍写 `counteractAnyOrder: false`、无 `astartes`（旧行为不变）。

### 47.4 测试（`tests/m9Astartes.test.ts` 11 项；全量 53 文件 585 项）

- 数据转换：AOD 干员带 `astartes` / `counteractAnyOrder=true` / 无 `astartesRepeatUsed`；Legionaries 干员无 `astartes`、`counteractAnyOrder=false`。
- 两次 Shoot（第一次 bolt、第二次任意）：两次合法、各 1AP、`astartesRepeatUsed.shoot` 递增、`firstShootWeaponId` 记录；第三次 Shoot 被拒。
- bolt 武器限制：第一次 Plasma pistol（非 bolt）→ 第二次也非 bolt 被拒；第二次换 Bolt rifle 合法；`astartesSecondShootRule` 直接断言。
- 两次都用 bolt sniper rifle / heavy bolter：第二次成本 `{ap: 2}`、`aplSpent` 1+2=3、第三次被 APL 拒绝；heavy bolter 同理；
- 两次不同武器（auto bolt rifle→bolt rifle；sniper→bolt rifle）第二次仍 `{ap: 1}`。
- 两次 Fight 合法、第三次被拒。
- 非 Astartes 干员（Legionaries 夹具）第二次 Shoot 仍被拒；新激活 `setOrder` 重置计数（Astartes 新激活后可再做两次）。
- 旧状态哈希不变：Legionaries 夹具干员没有 `astartes` / `astartesRepeatUsed` 键；`stateHash` 与旧一致。
- 默认 AOD 军表转换后 `astartes.bothShootExtraApWeapons` 含 heavy bolter / bolt sniper rifle 各档案。
- 全量：`pnpm typecheck`、`pnpm test`（53 文件 585 项，其中 Stage 42 新增 11 项）、`pnpm build` 均通过；冻结旧回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。

### 47.5 口径说明与缺口（截至 Stage 42）

- **Guard 不计入 Astartes 的 Shoot 计数**：`Guard` 视为 Shoot（[TW] p.7）用于「每次激活限一次」，但 Astartes 文本是「two Shoot actions」；本阶段 `payCost` 只对 `action.kind === "shoot"` 递增 `astartesRepeatUsed.shoot`（`guard` 的 `actionsUsed` 仍加上 `"shoot"`，因此 Guard 后仍不能再 Shoot，符合一次性规则）。如按官方 FAQ 需把 Guard 计入 Shoot 次数，只需在 `payCost` 的 shoot 分支加入 `"guard"` 并同步计数（已留注释）。
- **第二次 Shoot 的 `effectiveCost` 用 `firstShootWeaponId` 判定「同一把」**：首射未显式给 `weaponId`（走 `shoot` 默认取第一把可用武器）时，用 `apply` 后写进 `weaponsUsed` 末位的实际武器回填；若首次因其它原因未写入 `weaponsUsed`（如 `aborted` 不会发生，因 `payCost` 只在成功后跑），则 `firstShootWeaponId` 缺省、第二次不 +1AP（保守）。
- **未接入**：Chapter Tactics 8 项（——**AGGRESSIVE / SHARPSHOOTER / SIEGE SPECIALIST 前半 / HARDY 已于 Stage 43（§48）接入**；DUELLER / RESOLUTE / STEALTHY / MOBILE 与 SIEGE SPECIALIST 的 assist 半边仍缺，§48.6——**Stage 44/45 已完成 8 项；SIEGE SPECIALIST assist 半边与 Fight assist 已于 Stage 49 §54 接入**）、Combat Doctrine / ploys / Faction Equipment、数据卡专属能力（Heroic Leader / Iron Halo / Doctrine Warfare / Chapter Veteran / Grenadier / Camo Cloak / OPTICS）、`Seek Light` 细分（仍为单一 `seek`）、基座 32/40mm（仍 1" 占位）——**Seek Light 已于 Stage 47（§52）接入；官方基座 32/40mm 已于 Stage 48（§53）落地**；界面不显示 `astartesRepeatUsed`（仅引擎/AI 使用）。
- 任务包数据、真实地图坐标、`MISSION_REGISTRY`、TP1 SUPPORT 距离 +3″、contest 几何近似、3D 棋盘等既有缺口不变。

## 48. M9 打磨切片：Angels of Death 的 Chapter Tactics 第一批（Stage 43，已实现）

依据：§45.5/§47.5 的「Chapter Tactics 未接入」缺口；[AOD] p.4–5 与 p.9–10 勘误。本章程只接入**承载 + 第一批四项**（AGGRESSIVE / SHARPSHOOTER / SIEGE SPECIALIST 前半 Saturate / HARDY）并加**界面/开局选择入口**；其余四项（DUELLER / RESOLUTE / STEALTHY / MOBILE）与 assist 半边留待 Stage 44/45（§48.6）。**不改 `GameState` 字段语义、不写旧状态新键**：`chapterTactics` 只写 AOD 干员且只在选了至少一项时写 ⇒ 未选战规的 AOD 对局与 Stage 42 逐位一致，冻结旧回放哈希不变。

### 48.1 规则原文（[AOD] p.4–5，p.9–10 勘误）

- **AGGRESSIVE**（p.4）：「This operative's melee weapons have the Rending weapon rule.」
- **DUELLER**（p.4；p.10 勘误版）：「Whenever this operative is fighting or retaliating, each of your normal successes can block one unresolved critical success (unless the enemy operative's weapon has the Brutal weapon rule).」
- **RESOLUTE**（p.4；p.10 勘误版）：「You can ignore any changes to this operative's APL stat and it isn't affected by enemy operatives' Shock weapon rule.」
- **STEALTHY**（p.5）：「Whenever an operative is shooting this operative, if you can retain any cover saves, you can retain one additional cover save, or you can retain one cover save as a critical success instead. This isn't cumulative with improved cover saves from Vantage terrain.」
- **MOBILE**（p.5）：「This operative can perform the Fall Back action for 1 less AP.」「This operative can perform the Charge action while within control range of an enemy operative, and can leave that operative's control range to do so (but then normal requirements for that move apply).」
- **HARDY**（p.5；p.9 勘误：回退到 p.5 文本，不再替换成「retaliating 时首次 Normal Dmg ≥3 减 1」）：「Whenever an operative is shooting this operative, defence dice results of 5+ are critical successes.」
- **SHARPSHOOTER**（p.5；p.10 勘误版）：「Whenever this operative is shooting during an activation in which it hasn't performed the Charge, Fall Back or Reposition action, its bolt weapons have the Accurate 1 and Severe weapon rules.」bolt 武器定义（p.4）：名字含 "bolt" 的远程武器。
- **SIEGE SPECIALIST**（p.5；p.10 勘误加第二句）：「This operative's ranged weapons have the Saturate weapon rule. Whenever this operative is fighting or retaliating, enemy operatives cannot assist.」
- 选择规则（p.4）：「When selecting your kill team, select a primary and secondary CHAPTER TACTIC for friendly ANGEL OF DEATH operatives to gain for the battle. Multiple instances of the same CHAPTER TACTIC aren't cumulative.」
- 数据表登记在 `src/data/angelsOfDeath.ts` 的 **`AOD_CHAPTER_TACTICS`**（8 项：`{ id, name, text, source, implemented }`，`implemented` = 是否已接入引擎）与 **`AOD_IMPLEMENTED_CHAPTER_TACTIC_IDS`**（当前 4 项：`aggressive` / `hardy` / `sharpshooter` / `siege_specialist`）；`src/data/teams.ts` 的 **`TEAM_CHAPTER_TACTICS`** 只登记 `angels_of_death`。

### 48.2 引擎承载与四项规则（`src/engine/chapterTactics.ts`、`src/engine/combat.ts`、`src/engine/types.ts`）

- 新增 `src/engine/chapterTactics.ts`：`CHAPTER_TACTIC_IDS`（8 个 id 全集，含未接入项，供快照白名单校验）、`isChapterTacticId`、`hasChapterTactic(op, id)`、四个已接入项的判定函数：
  - **`tacticGrantsRending(op, weapon)`**：近战武器 + AGGRESSIVE ⇒ `rollAttackDice` 把 normal 转 critical（走既有 Rending 分支，与自带 Rending 同口径：只转「掷出的」normal）。
  - **`tacticGrantsSharpshooter(op, weapon)`**：SHARPSHOOTER + 远程 + 武器名含 `bolt`（大小写不敏感）+ `actionsUsed` 不含 `charge` / `fall_back` / `reposition`（本次激活未做这三类移动）⇒ `rollAttackDice` 视为带 Accurate 1 与 Severe。
  - **`effectiveAccurateRetain(op, weapon)`**：合并 SHARPSHOOTER 的 Accurate 1 与武器自带 Accurate——无自带 ⇒ 1；有自带 ⇒ `max(自带, 2)`（[LR] p.3「多个 Accurate 视为 Accurate 2」；自带 Accurate 3 不变差）。
  - **`tacticGrantsSaturate(op, weapon)`**：远程武器 + SIEGE SPECIALIST ⇒ `resolveShootSequence` 计算 `mods.saturate` 时按「武器自带 Saturate 或战术赋予」传入（有 Saturate 时防守方不能直接保留 cover save，`rollDefenceDice` 既有分支生效）。
  - **`tacticHardyCritOnFive(op)`**：`rollDefenceDice` 里目标带 HARDY 时防御骰 `≥ 5` 即 critical（1 仍失败；其余仍按 SAVE 判 normal；cover 直接保留的那枚不受影响）。
- `Operative.chapterTactics?: string[]`（`types.ts`）：只写 AOD 干员、且只在选了至少一项时写键；数据层规范化为**去重 + 排序**（主/副顺序不参与引擎判定；同组不同顺序 ⇒ 同一状态哈希）。缺省 = 无战规。
- 快照校验（`snapshot.ts`）：可选 `chapterTactics` 必须为字符串数组、每项在 `CHAPTER_TACTIC_IDS` 白名单内、不得重复；畸形被拒（导出与导入同一口径）。
- Observation（`src/ai/observation.ts`）：`OperativeView` 与 `EnemyView` 都带 `chapterTactics: string[]`（未选为空数组）——这是公开的队伍选择信息（双方开局即知），不是隐藏台账，**不进** `FORBIDDEN_ENEMY_KEYS`。

### 48.3 数据层与桥接（`src/data/roster.ts`、`src/data/defaultRosters.ts`、`src/ui/engineBridge.ts`）

- `Roster.chapterTactics?`（可选，仅 Angels of Death）：`validateRoster` 校验为字符串数组、只允许 AOD、每项在白名单、不得重复、至多 2 项；非 AOD 填写报「队伍 X 没有 CHAPTER TACTIC」。
- `normalizeChapterTactics(ids)`（roster.ts 导出）：去空串、白名单校验（未知抛 `RosterValidationError`）、去重、排序。
- `RosterOperativeOptions.chapterTactics?`；`teamOperativeToEngine` 只对 AOD 干员写 `chapterTactics`（非 AOD 传了抛 `RosterValidationError`）；`rosterToOperatives` 从 `roster.chapterTactics` 透传。
- `defaultAodAlphaRoster(chapterTactics?)` / `defaultAodBetaRoster(chapterTactics?)` / `defaultRosterForTeam(teamId, side, chapterTactics?)`：只在非空时写入军表 `chapterTactics`；Legionaries 忽略该参数（没有 Chapter Tactic）。
- `engineBridge` 新增：`chapterTacticsForTeam(teamId)`（转出数据层选项表）、`implementedChapterTacticIds()`、`chapterTacticName(id)`、`inferChapterTacticsFromState(state)`（按侧取首名带战规的干员）、`CreateUiGameOptions.alphaChapterTactics? / betaChapterTactics?`（经 `defaultRosterForTeam` 写入；空数组/不传等价）；`restoreSessionSnapshot` 重建 `initial` 时同时带上推断出的队伍与战规。

### 48.4 界面与控制器（`gameController.ts`、`gameStore.ts`、`viewModel.ts`、`GameShell.tsx`）

- `UiState` 新增 `alphaChapterTactics / betaChapterTactics: ChapterTacticSelection`（`{ primary: string; secondary: string }`，`""` = 未选）——只存界面状态，不写入 `GameState`/快照/回放；与队伍选择同样「先选 → 点『新开一局』生效」。
- `createInitialUiState(seed, options?)` 的 `InitialUiOptions` 增 `alphaChapterTactics? / betaChapterTactics?`（数组：第 1 项作主、第 2 项作副）；`resetGame` 保留当前战规槽位；`importSnapshotText` 按 `inferChapterTacticsFromState` 回填槽位。
- `setGameChapterTactics(state, side, slot, tacticId)`：白名单 = `implementedChapterTacticIds()`（`""` 清空槽位）；未知/未接入 ⇒ `rejectWithLog("切换 CHAPTER TACTIC 被拒绝", …)`；主/副选同一项 ⇒ 拒绝（「主、副 CHAPTER TACTIC 不能相同（不叠加，[AOD] p.4）」）；同值返回原引用；变更写 info 日志「切换 CHAPTER TACTIC」与 notice（含「点『新开一局』后生效（当前对局不受影响）」）。`gameStore` 增 action `setChapterTactic(side, slot, tacticId)`。
- `viewModel.buildTeamPickerVM(state, alphaTeam, betaTeam, alphaTactics?, betaTactics?)` 增 `chapterTactics: { options, alpha: {enabled, primary, secondary}, beta: {...}, statusText }`：`options` 只列当前两侧所选队伍可用的**已接入**战规（Angels of Death 4 项，经 `chapterTacticsForTeam` 转出，不在 UI 硬编码）；任一侧有战规时才给 `statusText`（如「Alpha 主 AGGRESSIVE · 副 HARDY；Beta 无可选（点「新开一局」后生效）」）。`viewModel` 的 import 仍严格等于 `["./engineBridge"]`。
- `GameShell.tsx` 在队伍选择下方按侧显示 `alpha-primary-tactic` / `alpha-secondary-tactic` / `beta-primary-tactic` / `beta-secondary-tactic` 四个 `<select>`（仅该侧所选队伍有 Chapter Tactics 时渲染）与 `chapter-tactics-status` 摘要行；选项来自 `teamPicker.chapterTactics.options`。

### 48.5 测试（`tests/m9ChapterTactics.test.ts` 10 项 + `tests/m9ChapterTacticsUi.test.tsx` 3 项；全量 55 文件 598 项）

- 数据与承载：8 项 id 与引擎白名单一致、名称/出处正确、已接入 4 项；默认 AOD 军表无 `chapterTactics` 键；选了写入且去重排序；`createUiGame` 空数组/不传状态哈希一致；AOD 侧战规写入干员、Legionaries 侧忽略；未知战规抛错；军表校验拒绝未知/重复/超过 2 项/非 AOD 队伍；`defaultRosterForTeam` 透传。
- 规则：AGGRESSIVE（chainsword 骰面 [6,4,2,2,1]：无战规 1 crit + 1 normal；有战规 2 crit + 0 normal + `rendingCrits=1`；远程武器无效）；SHARPSHOOTER（bolt rifle 只掷 3 颗 + Severe 1 + `accurateNormals=1`；无战规掷 4 颗；Charge/Fall Back/Reposition 后失效；非 bolt/近战无效；Accurate 合并 1+1→2、自带 3 不变）；SIEGE SPECIALIST（`resolveShootSequence` 掩体里：无战规 `coverNormals=1`、掷 2 颗；有战规 `coverNormals=0`、掷 3 颗）；HARDY（[5,2,1]：5 为 critical；对照无 Hardy 1 normal；[6,5,4] 2 crit + 1 normal）。
- 快照/观测：带战规快照导出导入往返、`restoreSessionSnapshot` 能重建带战规的 `initial`；非法值/重复值导出校验被拒；Observation 双方视图都带公开 `chapterTactics`（未选为空数组）。
- jsdom：默认 Legionaries 不显示选择器；切 AOD 后出现 4 个已接入选项；选主/副（同项被拒、同值不变）、只改选择不重开、点「新开一局」后干员带规范化战规（Beta Legionaries 不写键）；切回 Legionaries 隐藏选择器且新局不带战规；导入带 HARDY 的 AOD 快照后下拉按快照回填。
- 回归：`tests/m9TeamPicker*.test.*`、`tests/m9Astartes.test.ts`、`tests/m9AngelsOfDeath.test.ts`、`tests/m6Architecture.test.ts`、`tests/m8Architecture.test.ts` 全部通过；冻结旧回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。
- 全量：`pnpm typecheck`、`pnpm test`（55 文件 598 项，其中 Stage 43 新增 13 项）、`pnpm build` 均通过。

### 48.6 口径说明与缺口（截至 Stage 43）

- **SIEGE SPECIALIST 前半（Saturate）于 Stage 43 接入，后半（assist 阻挡）于 Stage 49（§54）随 Fight assist 机制接入**：当时后半「Whenever this operative is fighting or retaliating, enemy operatives cannot assist」因引擎尚无 assist 机制暂无效果位，现已由 `tacticBlocksEnemyAssist` + `combat.ts` 接入。
- **未接入的 4 项**：DUELLER（1 normal 挡 1 crit）、RESOLUTE（`effectiveApl` 与 `resolveFight` 的 Shock）、STEALTHY（掩体多保留/保留为 critical）、MOBILE（Fall Back −1AP 与在敌方 control range 内 Charge）；它们已在 `AOD_CHAPTER_TACTICS` 登记且快照白名单接受。——**DUELLER / RESOLUTE / MOBILE 已于 Stage 44（§49）接入**；**STEALTHY 已于 Stage 45（§50）接入**（8 项全部接入）。
- **主/副无机制差异**：引擎只按集合判定两项都生效；规范化排序后同一组选择得到同一状态哈希。主/副选同一项在界面/控制器被拒（不叠加），但手工构造的快照若同侧只含一项仍合法。
- **写键条件**：`chapterTactics` 只写 AOD 干员且只在非空时写 ⇒ 未选战规的 AOD 干员与 Stage 42 逐位一致；Legionaries 干员永不写该键。切换队伍到非 AOD 时界面槽位保留但不生效（新局军表不带战规）。
- **AI 评分未计入战规加成**：`src/ai/utility.ts` 的 `attackExpectation` 等仍只按武器自带规则估算；对带 SHARPSHOOTER / AGGRESSIVE / SIEGE SPECIALIST / HARDY 的对局只是估值偏差（不影响引擎合法性与结算）。
- **其余缺口不变**：ploys / Faction Equipment / 数据卡专属能力 / `Seek Light` 细分（**Stage 47 §52 已实现**）/ 基座 32/40mm / 任务包数据 / TP1 SUPPORT 距离 +3″ / contest 几何近似 / 3D 棋盘 / `.ros` 上传入口 / 界面不显示 `astartesRepeatUsed`。

## 49. M9 打磨切片：Angels of Death 的 Chapter Tactics 第二批（Stage 44，已实现）

依据：§48.6 的缺口；[AOD] p.4–5 与 p.10 勘误版的 **DUELLER / RESOLUTE / MOBILE**。数据表 `AOD_CHAPTER_TACTICS` 中这三项 `implemented` 置 `true`（已接入 **7/8**，仅剩 STEALTHY 与 SIEGE SPECIALIST 的 assist 半边，§49.3）。**不改 `GameState` 字段、不写旧状态新键** ⇒ 未选战规的干员行为与状态哈希不变，冻结旧回放哈希不变。

### 49.1 规则原文（[AOD] p.4–5，p.10 勘误）

- **DUELLER**：「Whenever this operative is fighting or retaliating, each of your normal successes can block one unresolved critical success (unless the enemy operative's weapon has the Brutal weapon rule).」
- **RESOLUTE**：「You can ignore any changes to this operative's APL stat and it isn't affected by enemy operatives' Shock weapon rule.」
- **MOBILE**：「This operative can perform the Fall Back action for 1 less AP.」「This operative can perform the Charge action while within control range of an enemy operative, and can leave that operative's control range to do so (but then normal requirements for that move apply).」

### 49.2 实现（`src/engine/chapterTactics.ts`、`actions.ts`、`combat.ts`、`engine.ts`、`src/ai/utility.ts`）

- `chapterTactics.ts` 新增 `tacticGrantsDueller(op)`、`tacticIgnoresAplChanges(op)`、`tacticReducesFallBackAp(op)`、`tacticAllowsChargeInControlRange(op)`（均为 `hasChapterTactic` 的语义化包装）。`effectiveAccurateRetain` 从 `chapterTactics.ts` 移到 `combat.ts`（避免 `engine.ts → chapterTactics.ts → weapons.ts → engine.ts` 循环依赖；`chapterTactics.ts` 现只 import types）。
- **MOBILE**：
  - `fallBack` 新增 `effectiveCost(state, prm)`：`tacticReducesFallBackAp(op)` 时 `ap = max(0, params.apCost.fallBack − 1)`（2 → 1）；`actionCost` / 闸门 / 扣费 / 回放步成本统一走解析后成本（同 Breach 减费机制）。
  - `charge.canExecute`：「起始不能在敌方 control range 内」的检查在 `tacticAllowsChargeInControlRange(op)` 时跳过；落点仍须满足 Charge 的通常要求（`Move + 2"` 上限、可放置、且停在至少一名敌方 control range 内）——因此可以离开原敌方的 control range，但必须停进某名敌方的 control range。
- **DUELLER**（`resolveFight` 的固定策略，`allocateDefence` 不改——DUELLER 只适用 fighting/retaliating，不适用 Shoot）：
  - `selfDueller = tacticGrantsDueller(当前行动方)`；`canBlockTarget("critical")` 对 DUELLER 额外允许 `selfN > 0 && !oppBrutal`（1 个 normal 挡 1 个未解决 critical；敌方武器带 Brutal 时无效）。
  - 能挡且可选用 normal 时**优先用 normal 挡**（`selfN > 0 && !oppBrutal && (target === "normal" || selfDueller)`），保留 critical。
  - 攻击方（fighting）与防守方（retaliating）都按各自 `chapterTactics` 判定（对称代码路径）。
- **RESOLUTE**：
  - `effectiveApl(op)`：`tacticIgnoresAplChanges(op)` 时直接 `max(0, op.aplBase)`——Stun（−1）与 `aplPenalties`（如 Breach APL −1）都不扣；`aplRemaining` 仍减去实际 `aplSpent`。Stun 状态本身仍会被施加并显示（只是不影响该干员 APL）。
  - `resolveFight` 的 Shock 弃骰分支要求 `!oppResolute`：敌方武器带 Shock 时（如 Thunder hammer）不会弃掉 RESOLUTE 方的攻击骰。
  - AI `utility.ts` 的 `effectiveAplOf` 同步按 `OperativeView.chapterTactics.includes("resolute")` 处理。
- 数据表：`AOD_CHAPTER_TACTICS` 的 `dueller` / `resolute` / `mobile` 标 `implemented: true`；`AOD_IMPLEMENTED_CHAPTER_TACTIC_IDS` 自动变为 7 项（界面选择器与 `setGameChapterTactics` 白名单随之扩展，无需改 UI 代码）。

### 49.3 测试（`tests/m9ChapterTacticsAdv.test.ts` 6 项；Stage 43 的 2 个测试文件同步已接入选项；全量 56 文件 604 项）

- MOBILE：Fall Back 无战规 `actionCost` 2AP / 提交后 `cost {ap:2}`、`aplSpent 2`；有战规 `actionCost` 1AP / `cost {ap:1}`、`aplSpent 1`、位置到位；control range 内 Charge 无战规被拒、有战规可离开 b1 停进 b2 control range（`cost {ap:1}`）；落点不在任何敌方 control range 内仍被拒。
- DUELLER：攻击方 DUELLER 用 1 normal 挡掉防守方 killer critical（`log[0] = {actor:"attacker", action:"block", die:"normal", blocked:"critical"}`、双方 0 伤）；同场景无战规不能挡（先打 3 伤，随后被 5 伤 critical 击杀：`damageToAttacker 5`、`damageToDefender 3`）；敌方 Power fist（Brutal）时 DUELLER 不能挡 critical（`log` 为两次 strike、`damageToAttacker 7`）。
- RESOLUTE：Stun + `aplPenalties 1` 下无战规 `effectiveApl 1` / `aplRemaining(已花 1)=0`；有战规 `effectiveApl 3` / `aplRemaining(已花 1)=2`、`(已花 3)=0`；Thunder hammer 的 Shock 对无 RESOLUTE 防守方弃掉其 normal（`log[0].shockDiscard="normal"`、`damageToAttacker 0`），对有 RESOLUTE 的防守方不弃（`log[0]` 无 `shockDiscard`、防守方反击 3 伤、`log[1] = {actor:"defender", action:"strike", die:"normal", damage:3}`）。
- 数据与 UI 同步：已接入 7 项、仅 `stealthy` 为 `implemented:false`；jsdom 选择器选项扩为 7 个（`AGGRESSIVE / DUELLER / RESOLUTE / MOBILE / HARDY / SHARPSHOOTER / SIEGE SPECIALIST`）。
- 回归：其余测试全部通过；冻结旧回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。
- 全量：`pnpm typecheck`、`pnpm test`（56 文件 604 项，其中 Stage 44 新增 6 项）、`pnpm build` 均通过。

### 49.4 口径说明与缺口（截至 Stage 44）

- **DUELLER 与固定 Fight 策略**：引擎的确定性 Fight 策略「能击杀优先 Strike」，因此攻击方首手若持有可击杀的 critical 会直接击杀，防守/反击方通常没有机会用 normal 去挡对手的 killer critical；DUELLER 在实测中最直接生效的是攻击方用 normal 挡反击方的 killer critical（§49.3 用例）。反击方的挡骰分支是对称代码路径，口径一致。
- **RESOLUTE 的 Stun 状态**：`statuses` 里仍会记 `"stunned"`（状态标记与 UI 显示不变、`stunTurns` 照常计时），只是 `effectiveApl` 忽略它；引擎中 Stun 的其它效果目前只有 APL −1，因此没有遗漏的效果位。若未来加入「Stun 影响其它判定」的规则，需要按 RESOLUTE 文本再审。
- **MOBILE 的 Charge 落点**：仍必须停在至少一名敌方 control range 内（Charge 的通常要求「but then normal requirements for that move apply」）；传送型 Charge 与既有口径一致（在传送后最终站位判定）。
- **剩余缺口**：STEALTHY（掩体多保留 1 枚或把 1 枚保留为 critical；**Stage 45 已接入，见 §50**）、SIEGE SPECIALIST 的「敌方不能 assist」半边（**Stage 49 §54 已接入，与 Fight assist 机制同期**）、ploys / Faction Equipment / 数据卡专属能力 / `Seek Light` 细分 / 基座 32/40mm / 任务包数据 / TP1 SUPPORT 距离 +3″ / contest 几何近似 / 3D 棋盘 / `.ros` 上传入口；AI 效用估值仍未计入 Chapter Tactics 对骰面的加成（仅 `effectiveAplOf` 已同步 RESOLUTE）。

## 50. M9 打磨切片：Angels of Death 的 Chapter Tactics 收尾 —— STEALTHY（Stage 45，已实现）

依据：§49.4 缺口；[AOD] p.5 **STEALTHY**：「Whenever an operative is shooting this operative, if you can retain any cover saves, you can retain one additional cover save, or you can retain one cover save as a critical success instead. This isn't cumulative with improved cover saves from Vantage terrain.」数据表 `stealthy` 标 `implemented: true`（8 项全部接入；界面选项自动扩为 8 项）。**不改 `GameState` 字段、不写新状态键** ⇒ 未选战规的状态哈希与冻结旧回放哈希不变。

### 50.1 实现（`src/engine/chapterTactics.ts`、`src/engine/combat.ts`）

- `tacticStealthyCoverSave(op)`：`hasChapterTactic(op, "stealthy")`。
- `rollDefenceDice`：有掩体（`mods.inCover`）且未 Saturate 且骰池 `pool > 0` 时：
  - 目标带 STEALTHY ⇒ 保留 **1 枚 critical success**（`criticals` 初始 +1）且少掷 1 颗（`toRoll = pool - 1`），`coverNormals = 0`；其余骰照常掷并按 6 = critical / ≥ SAVE = normal 判定（HARDY 的 5+ 判定照常叠加）。
  - 否则与旧行为一致：敌方武器带 Brutal 时全部掷出；不带 Brutal 时保留 1 枚 normal cover save（`coverNormals = 1`）。
  - STEALTHY 与 Brutal 的交互：Brutal 只让 normal success 不能挡，因此旧的普通 cover save 在 Brutal 下改为全部掷出；STEALTHY 保留的 critical 可以挡 critical，所以 Brutal 时 STEALTHY 仍保留为 critical。
  - Saturate 时不能保留 cover save（STEALTHY 也不保留），全部掷出。
  - Piercing / Piercing Crits 先减少骰池 `pool`：`pool = 1` 时 STEALTHY 保留 1 枚 critical 且不掷骰；`pool = 0` 时无骰可保留。
- 未改 `isValidShootTarget`（Conceal + 掩体的目标合法性不变；STEALTHY 只影响被射击时的防御骰）。
- `DefenceDiceResult` 字段不变：`coverNormals` 在 STEALTHY 保留 critical 时为 0；保留的 critical 计入 `criticals`、不写入 `rolls`。
- 数据表 `AOD_CHAPTER_TACTICS` 8 项 `implemented: true`；界面选项扩为 8 项（`AGGRESSIVE / DUELLER / RESOLUTE / STEALTHY / MOBILE / HARDY / SHARPSHOOTER / SIEGE SPECIALIST`），`setGameChapterTactics` 白名单（`implementedChapterTacticIds()`）自动同步，无需改 UI 代码。

### 50.2 测试（`tests/m9ChapterTacticsStealthy.test.ts` 6 项；Stage 43 测试同步；全量 57 文件 610 项）

- 有掩体 + STEALTHY：掷 2 颗 [2,2] → `criticals=1`（保留）、`coverNormals=0`、`normals=0`、`rolls=[2,2]`；对照无 STEALTHY 为 `coverNormals=1`、`normals=1`；掷 [6,4] → `criticals=2`（保留 + 掷出 6）、`normals=1`（4）。
- 不在掩体 → 掷 3 颗无保留；Saturate → 3 颗无保留（有无 STEALTHY 一致）。
- Piercing：池 1（Piercing 2）→ 保留 1 枚 critical 且不掷骰；池 0（Piercing 3）→ 无保留；池 2（Piercing 1）→ 保留 critical + 掷 1 颗（[6] → `criticals=2`）。
- Brutal：STEALTHY 保留 1 枚 critical + 掷 2 颗；无 STEALTHY 时全部掷 3 颗、无保留。
- `resolveShootSequence` 集成（`coverOverride: true`，全 2 骰）：无 STEALTHY 防御 `coverNormals=1`、rolls 2；STEALTHY 防御 `criticals=1`、`coverNormals=0`、rolls 2。
- 数据表：8 项全部 `implemented: true`；STEALTHY 名称/出处 `[AOD] p.5`；jsdom 选择器选项同步为 8 项。
- 回归：全量 57 文件 610 项通过；冻结旧回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。
- 全量：`pnpm typecheck`、`pnpm test`、`pnpm build` 均通过。

### 50.3 固定策略与口径说明（截至 Stage 45）

- **固定策略取「保留为 critical success」**：[AOD] p.5 给出二选一（多保留一枚 cover save，或把一枚 cover save 保留为 critical success）；引擎取后者——critical 可挡 normal 或 critical、在敌方 Brutal 下仍有效，且仍只少掷 1 颗骰（`pool - 1`）。该选择不影响规则合法性，只影响防守方的确定性策略。
- **Vantage 不叠加**：引擎未建模 Vantage 的改进掩体（`inCover` 只有布尔值，§10/§45），故「不与 Vantage 改进掩体叠加」无交互位；`inCover` 为真即按上述口径保留 1 枚 critical。
- **Conceal 目标合法性**：STEALTHY 不改变 `isValidShootTarget`（Conceal + 在掩体中仍不可被射击，除非武器带 Seek）。

### 50.4 Chapter Tactics 总体状态（Stage 43–45，收尾）

- **8 项全部接入引擎**：AGGRESSIVE / DUELLER / RESOLUTE / STEALTHY / MOBILE / HARDY / SHARPSHOOTER / SIEGE SPECIALIST；界面可选主/副各一（已接入白名单 = 全部 8 项）。
- Stage 49（§54）已接入 SIEGE SPECIALIST 后半「敌方不能 assist」与 Fight assist 机制；仍缺：ploys（COMBAT DOCTRINE / AND THEY SHALL KNOW NO FEAR / ADAPTIVE TACTICS / INDOMITUS / ADJUST DOCTRINE / TRANSHUMAN PHYSIOLOGY / SHOCK ASSAULT / WRATH OF VENGEANCE）/ Faction Equipment / 数据卡专属能力、`Seek Light` 细分、基座 32/40mm、任务包数据等既有缺口（§45.5/§48.6/§49.4）。
- AI 效用估值仍未计入 Chapter Tactics 的对骰面加成（仅 `effectiveAplOf` 同步 RESOLUTE）。——**Stage 46（§51）已补齐**。

## 51. M9 打磨切片：AI 效用估值计入 Chapter Tactics（Stage 46，已实现）

依据：§50.4 的「AI 效用估值未计入 Chapter Tactics」缺口。本阶段只改 `src/ai/utility.ts` 的评分近似与 `src/engine/chapterTactics.ts` 的参数类型；**不改引擎结算/合法性/状态字段**（合法性仍由引擎 `legalActions`/`commit` 决定；状态哈希与冻结旧回放不变）。

### 51.1 改动（`src/engine/chapterTactics.ts`、`src/ai/utility.ts`）

- `chapterTactics.ts`：判定函数的参数放宽为结构类型 **`ChapterTacticSubject = { chapterTactics?: string[]; actionsUsed?: ReadonlySet<ActionKind> | readonly ActionKind[] }`**，新增 `hasUsedAction` 同时兼容 Set（引擎 `Operative`）与数组/缺省（AI 观测视图）。引擎与 AI 共用同一份判定口径，不在 AI 侧复制规则。`tacticGrantsSharpshooter` 在 `actionsUsed` 缺省（敌方视图没有该隐藏台账）时按「未做过 Charge/Fall Back/Reposition」处理（轻度高估）。
- `utility.ts`：导出 `CombatantView` 并增加可选 `chapterTactics?: string[]`、`actionsUsed?: ActionKind[]`（`OperativeView` 两者都有、`EnemyView` 带公开的 `chapterTactics`；结构类型直接兼容）：
  - **攻击期望 `attackExpectation`**：`effectiveAccurateRetainView` 合并 SHARPSHOOTER 的 Accurate 1（无自带→1；有自带→`max(自带, 2)`，与引擎同口径）；`tacticGrantsRending` 使近战按 Rending 转化；SHARPSHOOTER 使 bolt 远程视为 Severe。
  - **既有 Severe 期望分支修正**：原写法 `criticals === 0` 在小数期望下几乎永不成立，改为 `normals > 0` 且按 `pNoCrit = toRoll > 0 ? (1 - pCrit)^toRoll : 1` 加权（武器自带 Severe 与 SHARPSHOOTER 赋予的 Severe 都走此分支；`toRoll = 0` 全 Accurate 时无掷出 critical ⇒ pNoCrit=1）。
  - **防御期望 `defenceExpectation(target, weapon, params, inCover, attackerCriticals, attacker?)`**：新增可选 `attacker`（由 `expectedShootDamage` 传入）；`saturate = 武器自带 || tacticGrantsSaturate(attacker, weapon)`；HARDY 时 normal 只计骰面 2..4、critical 概率 2/6；STEALTHY 时有掩体且非 Saturate 保留 1 枚 critical 且少掷 1 颗（Brutal 下仍保留；Saturate 时不保留）。
  - **Fight 期望 `simulateExpectedFight(..., tactics)`**：DUELLER 允许 normal 挡 critical（`canBlockTarget("critical")`），可选用 normal 时优先用 normal；RESOLUTE 使敌方 Shock 不弃骰；`expectedFightDamage` 传入双方的 dueller/resolute 标志（攻击/防御期望已自动带各自战规）。
  - **MOBILE**：`apCostOf` 对 `fall_back` 且带 MOBILE 的干员按 1AP 计（`max(0, action.cost.ap - 1)`）——Observation 层不能调用 `effectiveCost`，与引擎 `fallBack.effectiveCost` 同口径；静态 `action.cost.ap` 不变（结算仍由引擎决定）。

### 51.2 测试（`tests/m9AiChapterTactics.test.ts` 8 项；全量 58 文件 618 项）

- AGGRESSIVE：近战期望 critical 升高 / normal 降低；远程武器无影响。
- SHARPSHOOTER：未移动的 bolt 步枪 critical 与总成功数高于无战规，成功+失败总数仍守恒（= Atk）；Charge / Fall Back / Reposition 后、非 bolt 远程（Plasma pistol）、近战武器均与无战规一致。
- SIEGE SPECIALIST：有掩体时防御期望从「1 枚 cover normal + 掷 2 颗」变为「3 颗全掷」；无掩体与近战武器无差异。
- HARDY：normal 3×(2/6)、critical 3×(2/6)，总成功数与无战规相同。
- STEALTHY：有掩体为 1 枚保留 critical + 2 颗期望；Brutal 下普通目标不保留而 STEALTHY 仍保留 critical；Saturate 与无掩体时与普通目标一致。
- DUELLER：低骰数场景下用 normal 挡 killer critical 并保留自己的 critical 输出（`toTarget` 高于无战规）；敌方 Brutal（Power fist）时与无战规结果完全一致。
- RESOLUTE：对手 Thunder hammer 的 Shock 不再弃 RESOLUTE 方 normal ⇒ 攻击方期望受伤更高。
- MOBILE：`scoreAction` 的 `apl` 项对 Fall Back 由 `2/3` 变为 `1/3`；静态 `action.cost.ap` 仍为 2。
- 回归：全量 58 文件 618 项通过；`pnpm typecheck`、`pnpm build` 通过；冻结旧回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。

### 51.3 口径说明（截至 Stage 46）

- 期望模型仍是评分近似：Severe 按「无 crit 概率」加权；防御分配仍用 `expectedAllocatedDamage` 贪心近似；Fight 用连续期望骰数模拟引擎确定性策略。
- AI 只看 `Observation`：`actionsUsed` 是己方视图的私有台账，敌方视图没有，故对敌方 SHARPSHOOTER 按「未移动」估算（轻度高估）；其余战规（`chapterTactics`）在双方视图均为公开信息。
- 引擎/状态/回放零改动：本阶段不改 `GameState`、不改 `resolveFight`/`rollAttackDice` 等结算函数；冻结旧回放与旧状态哈希不变。
- 仍缺项同 §50.4：SIEGE SPECIALIST 的 assist 半边（**Stage 49 §54 已实现**）、ploys / Faction Equipment / 数据卡专属能力、`Seek Light` 细分（**Stage 47 §52 已实现**）、基座 32/40mm（**Stage 48 §53 已实现**）、任务包数据等。

## 52. M9 打磨切片：Seek Light 细分 + Light 地形掩体（Stage 47，已实现）

依据：§50.4/§51.3 的「`Seek Light` 仍以单一 `seek` 表示」缺口；[LR] p.3：
「Seek: When selecting a valid target, operatives with a Conceal order cannot use terrain for cover. If the rule is Seek Light, they cannot use Light terrain for cover. While this can allow operatives to be targeted (assuming they're visible), it doesn't remove their cover save (if any).」

### 52.1 实现（`types.ts` / `snapshot.ts` / `engine.ts` / `combat.ts` / `angelsOfDeath.ts` / `ai/utility.ts`）

- `WeaponRule` 新增 `{ type: "seek_light" }`；`snapshot.ts` 的 `WEAPON_RULE_TYPES` 加入 `"seek_light"`（**保留 `"seek"`**：旧快照/旧数据里的 `seek` 仍合法且保持原义——忽略所有掩体，不自动改写）。
- 数据：`angelsOfDeath.ts` 的 `bolt_sniper_rifle_executioner` 由 `{type:"seek"}` 改为 `{type:"seek_light"}`（[AOD] p.3 数据卡印「Seek Light」）。
- `engine.ts` 新增导出 **`coverProfile(state, from, target, params): CoverProfile = { inCover, light, heavy }`**：
  - **Heavy 来源**：`blocking` / `heavy` 地形轮廓 + `accessPoints` 墙（`accessPointWalls`，关闭/打开的 hatch/breach 墙，同既有口径）；
  - **Light 来源**：`light` 地形轮廓；
  - `inCover = heavy || light`——**补齐此前漏掉的 Light 地形掩体**（此前 `inCover` 只统计 blocking/heavy 墙，`light` 地形完全不给 cover，与 [LR] p.2「intervening terrain」不一致）；
  - 基座间距 ≤ `coverExemptIn`（2"）仍无掩体；用 `visibilityRatio < 1` 近似「有部分基座被挡」，与既有口径一致（Vantage 例外仍缺）；`inCover()` 改为直接返回 `coverProfile(...).inCover`。
- `combat.ts` `isValidShootTarget`：Conceal 目标若 `coverProfile.inCover`：
  - `seek` → 忽略所有来源的掩体（原行为）；
  - `seek_light` 且 `!cover.heavy`（掩体**仅**来自 Light 来源）→ 可选中；
  - 否则不能选中（Heavy + Light 混合掩体仍需 `seek`）。
  - `resolveShootSequence` 的 `cover = inCover(...)` 不变 ⇒ **Seek / Seek Light 只影响能否被选为目标，不取消目标被射击时的 cover save**。
- AI `utility.ts`：`wallsOf` 拆成 `coverWallsOf` 的 `{ heavy, light }` 缓存；`inCoverAt` 同时统计 light 墙（`heavy` 或 `light` 被部分阻挡即 inCover）；可见性 `visibleBetween` / `inControlRangeAt` 仍只用 heavy 墙（`blocking`/`heavy` + access point），与引擎既有 `blockingWalls` 近似一致。

### 52.2 测试（`tests/m9SeekLight.test.ts` 6 项 + `tests/m9AngelsOfDeath.test.ts` 同步；全量 59 文件 624 项）

- `coverProfile`：仅 Light 墙 → `{inCover:true, light:true, heavy:false}`（`inCover` 也为真）；仅 Heavy 墙 → `{true,false,true}`；两者 → `{true,true,true}`；无地形 → 全 false；基座间距 ≤2" → 全 false。
- `isValidShootTarget`（Conceal 目标）：仅 Light 掩体——普通武器 false、`seek_light` true、`seek` true；仅 Heavy——`seek_light` false、`seek` true；Light+Heavy——`seek_light` false、`seek` true；无地形普通武器 true；Engage 目标不受限制。
- `resolveShootSequence`：`seek_light` 武器射 Conceal + Light 掩体目标，`inCover=true`、`defence.coverNormals=1`、`rolls` 2 颗（cover save 未被取消）。
- 数据：executioner 规则含 `seek_light` 且不含 `seek`；对 Light 掩体目标合法、对 Heavy 掩体目标不合法。
- 快照：AOD 默认军表（含 sniper 的 executioner）导出/导入往返保留 `seek_light`；把规则改回旧 `seek` 仍可导出；未知规则 `bogus` 抛 `SnapshotError`。
- AI：`inCoverAt` 对 Light / Heavy 墙均为 true、无地形 false。
- 回归：59 文件 624 项全通过；typecheck/build 通过；冻结旧回放不变（旧回放无地形/无战斗）。

### 52.3 口径与仍缺（截至 Stage 47）

- Seek / Seek Light 不改变 cover save；Vantage 改进掩体未建模；`inCover` 现状只有「有/无掩体」一档，`rollDefenceDice` 的 cover save 也不分 Light/Heavy 档位（无 Vantage/obscured 模型）；这些仍是既有工程近似。
- `blocking` 地形既作为 Heavy 来源掩体、也作为 `blockingWalls` 阻挡视线（既有口径），本阶段未改。
- 其余缺口同 §51.3：assist 半边（**Stage 49 §54 已实现**）、ploys / Faction Equipment / 专属能力、基座 32/40mm（**Stage 48 §53 已实现**）、任务数据等。

## 53. M9 打磨切片：官方基座 32/40mm 落地（Stage 48，已实现）

依据：§50.4/§51.3 的「`baseRadius` 仍为全员 1" 占位（官方数据卡印 32/40mm 未落地）」缺口。

**数据来源（官方数据卡右下角印刷的基座直径 mm，非二手）**：
- [AOD] p.1–3：**40mm** = Space Marine Captain / Heavy Intercessor Gunner / Eliminator Sniper；其余 6 角色（Assault Intercessor Sergeant / Intercessor Sergeant / Assault Intercessor Grenadier / Assault Intercessor Warrior / Intercessor Gunner / Intercessor Warrior）**32mm**；p.10 勘误未改基座尺寸；ktdash 页面（`[W-CR]` 二手对照）一致。
- [LG] p.1–3：全部 10 张数据卡 **32mm**（`[LG]` 数据卡文本末尾印 `32`）。

### 53.1 实现（`team.ts` / `legionaries.ts` / `angelsOfDeath.ts` / `teams.ts` / `roster.ts`）

- `TeamDatasheet.baseMm?: number`（可选；`validateTeamDefinition` 校验为正数）；`LegionaryDatasheet.baseMm`（全员 32）与 `AodDatasheet.baseMm`（40 / 32 按上表）；`teams.ts` 的 `TeamDatasheet` 映射带出 `baseMm`。
- `roster.ts` `teamOperativeToEngine`：`baseRadius = options.baseRadiusIn ?? (ds.baseMm / 25.4 / 2)`（40mm → 20/25.4 ≈ 0.7874"；32mm → 16/25.4 ≈ 0.6299"）；`baseRadiusIn` 显式覆盖仍生效（含旧 1" 占位）；未登记 `baseMm` 的数据卡（合成测试队伍）回落 1" 旧占位。
- **冻结旧回放**：`tests/m9.test.ts` 的旧回放测试改为显式 `baseRadiusIn: 1`（注明该夹具回放录制于 1" 占位基座的历史几何）⇒ 终局哈希仍 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。
- 旧快照自带 `baseRadius`（1" 或 0.75" 等）仍可导入（快照校验只要求 `baseRadius > 0`）；新开局干员 `baseRadius` 为官方值 ⇒ 新开局状态哈希与旧版本不同（同一版本内仍 N2 可复现）。
- 既有 `tests/legionaries.test.ts` 的 `lead.baseRadius` 断言更新为 `32 / 25.4 / 2`；其余既有测试（默认军表部署/流程/AI 自动推演、`m9TeamPicker` 全流程等）全部通过未改：`baseRadius` 变小通常放宽落点约束，部署/移动合法性始终读 `op.baseRadius`。
- UI/引擎几何均从 `op.baseRadius` 取值（`circleFitsOnBoard`、`overlapsAt`、`baseGap`、`renderBoard`、部署/移动预览），无需硬编码改动。

### 53.2 测试（`tests/m9BaseSizes.test.ts` 5 项；全量 60 文件 629 项）

- 数据：AOD `baseMm=40` 的 3 个角色与其余 32mm；Legionaries 全员 32mm；`TeamDatasheet` 映射与 `validateTeamDefinition` 通过。
- 转换：AOD 默认 Alpha 军表 captain/sniper/heavy 半径 ≈ 0.7874"、其余 ≈ 0.6299"；AOD Beta 全员 32mm；Legionaries 全员 32mm；`baseRadiusIn: 1 / 0.75` 覆盖仍生效。
- 合成数据卡无 `baseMm` → 回落 1"；`baseMm: 0` 被 `validateTeamDefinition` 拒绝。
- `createUiGame`（AOD vs Legionaries 与默认双方 Legionaries）干员带官方半径；新快照往返保留官方半径；旧 1" 快照仍可导入。
- 几何差异：圆心距棋盘左边界 0.7" 时 32mm 可放、40mm（与 1"）不可放。
- 回归：60 文件 629 项全绿；typecheck/build 通过；冻结旧回放（显式 1"）仍 133 步、终局哈希不变。

### 53.3 口径（截至 Stage 48）

- 旧快照与新开局的 `baseRadius` 可以不同：快照保留其录制时的 `baseRadius`；混用时按各自干员 `baseRadius` 判定（引擎一直按 per-operative 半径处理）。
- 旧回放（Stage 11–15 冻结夹具）必须用 1" 才能复现原终局哈希；新对局默认官方尺寸。
- 其余缺口同 §52.3：assist 半边（**Stage 49 §54 已实现**）、ploys / Faction Equipment / 专属能力、任务数据、TP1 SUPPORT 距离 +3″ 等。

## 54. M9 打磨切片：Fight assist 内核（Stage 49，已实现）

依据：§50.4/§51.3/§52.3/§53.3 的「assist 机制缺失 / SIEGE SPECIALIST 后半未接入」缺口，以及 [LG] Butcher · Devastating Onslaught 第一条「敌方不能 assist」。

**规则依据**

- 核心规则：Wahapedia KT3 `Core Rules › Fight › 3. Roll Attack Dice`（`[W-CR]` **二手转录，待官方核心书 PDF 页码核对**；官方无免费完整 Core Book PDF，本地 `data/parsed/` 亦未含该段完整正文）：
  > "While a friendly operative is assisted by other friendly operatives, improve the Hit stat of its melee weapons by 1 for each doing so. For a friendly operative to assist them, it must be within control range of the enemy operative in that fight and not within control range of another enemy operative."
- [AOD] p.5 SIEGE SPECIALIST 后半：「Whenever this operative is fighting or retaliating, enemy operatives cannot assist.」
- [LG] p.2 Legionary Butcher · Devastating Onslaught 第一条：「Whenever this operative is fighting or retaliating, enemy operatives cannot assist.」；后半免费 Charge 仍缺（§8.2）。

### 54.1 口径

- **助手条件**：与受助者同队、已部署、未失能（`woundsCurrent > 0`）、在本次 Fight 的敌方参战者 control range 内、且不在任何其他敌方干员 control range 内；不看 order / activationState / 是否 expended（规则原文未设此类限制）。
- **control range**：复用引擎既有 `inControlRange`（基座间距 ≤ 1″ 且可见，含 teleport pad 特例）；AI 侧复用 `inControlRangeAt` 近似（不含 teleport pad，与既有 AI 控制范围口径一致）。
- **叠加**：攻击方与防守方各自独立统计；每名助手令受助者近战武器 Hit 改善 1，规则原文未设上限；与 Injured（Hit 变差 1）线性叠加：`hit = weapon.hit + injuredPenalty + extraWorsen − extraImprove`。Shoot 不参与 assist。
- **反 assist**：若本次 Fight 的对手是 SIEGE SPECIALIST（既有 `chapterTactics`）或 Butcher（既有 `keywords` 含 `BUTCHER`，大小写不敏感），该方 assist 数强制 0；阻挡方自己一方的助手不受影响。`FightResult.attackerAttack.hitStat` / `defenderAttack.hitStat` 反映改善后的 Hit。
- **状态零新增字段**：不给 `Operative` 新增 `abilities` 等字段；Butcher 从既有 `keywords` 派生，SIEGE SPECIALIST 从既有 `chapterTactics` 派生。理由：冻结旧回放（Stage 11–15，`tests/fixtures/legacy-open-play-replay.json`）军表含 `a-butcher`，新增字段会改变其初始状态哈希；该回放 133 步无 Fight/Shoot 动作，故 assist 规则改动本身不影响其终局哈希（仍 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`）。
- **AI 同口径**（沿用 Stage 46 做法）：`observation.ts` 的 `EnemyView` 增加公开字段 `keywords`；`utility.ts` 的 `CombatantView` 增加可选 `keywords` / `deployed`；`effectiveHitView` / `attackExpectation` 增加 `hitImprove` 参数；`expectedFightDamage` 用双方视图与 `inControlRangeAt` 调用 `countAssistingOperatives` 计算双方 assist 数。

### 54.2 实现（`src/engine/assist.ts` 新 / `chapterTactics.ts` / `weapons.ts` / `combat.ts` / `ai/observation.ts` / `ai/utility.ts` / `data/angelsOfDeath.ts` / `tests/m9Assist.test.ts` 新）

- `assist.ts`：`AssistSubject`、`blocksEnemyAssist`、`countAssistingOperatives`（几何判定由调用方注入，引擎与 AI 共用同一计数口径）；`chapterTactics.ts` 新增 `tacticBlocksEnemyAssist`。
- `weapons.ts`：`effectiveHitStat` 增加第 5 可选参数 `extraImprove = 0`。
- `combat.ts`：`rollAttackDice` 增加第 6 可选参数 `extraHitImprove = 0`；`resolveFight` 开头用 `inControlRange` 注入几何计算双方 assist 数并传入掷骰（含 `defenderCannotRetaliate` 分支的 `hitStat`）。
- 无快照 schema / `GameState` / `ReplayStep` 形状改动；无 assist 时所有旧调用行为逐项一致。

### 54.3 测试（`tests/m9Assist.test.ts` 9 项；全量 61 文件 638 项）

- 攻击方 1 名助手：Hit 4+ → 3+，掷出 3 由失败变为 normal success，`hitStat` 为 3。
- 防守方（retaliating）同样获得 assist：Hit 4+ → 3+，伤害改由防守方造成。
- 2 名助手线性叠加：Hit 4+ → 2+，掷出 2 成功。
- 助手资格排除：在另一名敌方 control range 内 / 不在 Fight 敌方 control range 内 / 未部署 / 已失能均不计；`countAssistingOperatives` 纯函数边界（恰好 1″ 间隙计入，超过不计）。
- SIEGE SPECIALIST 双向阻挡（自己 fighting 或 retaliating 时挡住敌方 assist），同时己方助手仍有效。
- Legionary Butcher（`keywords` 含 `BUTCHER`）双向阻挡；`teamOperativeToEngine` 转换出的 Butcher 无新增状态键（`"abilities" in butcher === false`）。
- AI：有攻击方/防守方助手时 `expectedFightDamage` 的期望伤害上升；对手为 SIEGE SPECIALIST / Butcher 时回落至无助手基线。
- 回归：冻结旧回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`；全量 61 文件 638 项、`pnpm typecheck`、`pnpm build` 通过。

### 54.4 口径与仍缺（截至 Stage 49）

- 核心规则原文来自 `[W-CR]` 二手转录，待官方核心书 PDF 页码核对；规则未设 Hit 改善上限，引擎按线性叠加实现（与既有「未设上限按原文」口径一致）。
- Butcher 判定用既有 `keywords` 含 `BUTCHER` 代表「该干员是 Legionary Butcher」，避免新增状态字段破坏旧回放初始状态哈希；若未来 `Operative` 正式登记 `abilities`，可平滑改为按能力 id 判定。
- 其余缺口同 §53.3：ploys / Faction Equipment / 数据卡专属能力、Butcher 免费 Charge、任务数据、TP1 SUPPORT 距离 +3″ 等。

## 55. M9 打磨切片：`.ros` / `.rosz` 军表界面导入导出（Stage 50，已实现）

依据：v4 §5 表 5-1「军表互通 BattleScribe `.ros` / `.rosz`（XML）导入导出」与 §46/§45 的缺口记录（界面无 `.ros` 上传入口、界面只能选择默认军表）。本阶段**不新增任何规则取值**、不改引擎结算与 `GameState` 形状；军表内容全部来自导入文件，界面上展示的军表名称/队伍/干员数/点数由引擎状态或会话记录经 `viewModel` 派生，不硬编码任何数值。

### 55.1 实现（`src/data/rosz.ts` / `src/ui/engineBridge.ts` / `gameController.ts` / `gameStore.ts` / `viewModel.ts` / `GameShell.tsx` / `globals.css`）

- **`rosz.ts` 改为浏览器可用（去掉 `node:zlib` 依赖）**：
  - 导入：纯 TypeScript 实现 raw DEFLATE 解码（支持 STORED / fixed Huffman / dynamic Huffman 块，含长度与输出上限 16 MiB 防御 zip bomb）、IEEE CRC32 校验表（仅用于写出；导入仍不校验 CRC32）与中央目录/local header 解析；
  - 导出：`deflate: true`（缺省）写出合法的 DEFLATE 方式 8（stored blocks，按 65535 字节切片），不压缩但确定性、可被标准 ZIP 工具读取；`deflate: false` 仍为 STORED；固定条目名 `killteam.ros` 与 1980-01-01 DOS 时间戳、CRC32 与长度，同输入逐字节一致；
  - Node 下检测到 `Buffer` 时仍返回 Buffer 兼容值、浏览器下返回 `Uint8Array`；拒绝 ZIP64、加密、分卷、目录条目、`..`/绝对路径、空归档、重复条目名、超限条目/条目数/4 GiB 的限制与既有测试口径不变；
  - 仍只支持 Legionaries 单 force 子集（解出的 XML 交给 `importRos`；无 `.ros`/多个 `.ros` 明确拒绝）。
- **桥接层（`engineBridge.ts`）**：
  - 新增 `summarizeRoster` / `rosterSummaryText`（点数只显示 `.ros` 声明值，未声明写「点数未声明」，不推算点数）；
  - `importRosterFile(fileName, bytes)`：按 ZIP 头（`PK\x03\x04`）优先识别 `.rosz`，否则扩展名 `.rosz` 也交给 ZIP 解析（给出明确 ZIP 错误）；`.ros` 按 UTF-8 XML 交给 `importRos`；返回 `{ ok: true, roster, summary, source }` 或 `{ ok: false, error }`，不抛异常；
  - `exportRosterRosText` / `exportRosterRoszBytes`：只允许 Legionaries（其他队伍明确拒绝并写中文错误）；非法军表由 `exportRos` 抛 `RosterValidationError`；
  - `CreateUiGameOptions.alphaRoster` / `betaRoster` 可选自定义军表（校验所属队伍与所选队伍一致）；缺省仍用 `defaultRosterForTeam`，默认开局与状态哈希逐位不变；
  - `UiGameSession.rosters?: { alpha, beta }` 只在界面会话保存建立本会话时的军表定义，**不写入 `GameState` / 快照 / 回放**；从快照恢复的会话没有该字段（无法反推军表定义）。
- **控制器 / store（`gameController.ts` / `gameStore.ts`）**：
  - `UiState.alphaCustomRoster` / `betaCustomRoster`（默认 null）保存「下一局待用」自定义军表，只存界面状态，不写对局/快照/回放；
  - `createInitialUiState(seed, { alphaRoster?, betaRoster? })` 接受自定义军表；`resetGame` 把待用军表带入新会话；`setGameTeams` 在切换队伍后清除不匹配的待用军表并在日志/notice 说明；
  - `importRosterForSide(state, side, fileName, bytes)`：导入成功只保存该侧待用军表并把该侧队伍选择切到军表所属队伍，**不立刻重开当前对局**（点「新开一局」才生效）；失败只写中文错误日志与 `error`，不改当前会话、已选队伍与已有待用军表；`rejectRosterFileRead` 记录浏览器读文件失败；`clearCustomRoster` 恢复默认军表选择；
  - `exportSessionRoster(state, side, format)`：只读取 `session.rosters`，纯函数返回 `RosterExportFile`（`.ros` 文本或 `.rosz` 字节、清理非法字符后的文件名），由组件在点击事件内触发浏览器下载（不自动写盘）；无军表定义（快照恢复会话）或非 Legionaries 明确拒绝；
  - `gameStore.importRosterFile(side, file)` 异步读字节（`file.arrayBuffer()`，不可用时回退 `FileReader`）后调用控制器；导入不取消/不触碰当前对局会话。
- **视图与界面（`viewModel.ts` / `GameShell.tsx`）**：
  - `buildRosterPickerVM(session, alphaCustomRoster, betaCustomRoster)` 派生两侧待用军表摘要、当前会话军表摘要、是否可导出与「待用」提示（按军表字段指纹判断待用军表是否与当前会话不同）；只经 `engineBridge` 读取摘要，不硬编码军表规则数值；
  - `GameShell` 新开一局区新增两侧 `.ros / .rosz` 文件选择、清除待用军表、导出 `.ros` / 导出 `.rosz` 按钮（无会话军表定义时禁用）与状态提示；不新增组件文件，M6 `.tsx` 导入白名单与 Action 单入口约束不变。
- **兼容性**：`GameState` / 快照 schema / 回放步骤形状 / 动作结算均未改动；`src/ui` 其他文件仍不直接 import 数据层；服务端 API 路由数仍为 12；无定时器、零 `NEXT_PUBLIC_`。

### 55.2 测试（`tests/m9RosterFile.test.ts` 8 项 + `tests/m9RosterUi.test.tsx` 4 项；全量 63 文件 650 项）

- 桥接层：`.ros` XML 与 `.rosz` ZIP 解析、ZIP 头优先于扩展名、摘要与「点数未声明」文案；坏 XML / 非 ZIP 的 `.rosz` / 多 force / 非 Legionaries（AOD 干员）均返回 `ok: false` 中文错误；`.ros`/`.rosz` 导出确定性、非 Legionaries 拒绝、非法军表抛 `RosterValidationError`。
- 控制器：导入只改界面待用状态与队伍选择，不改当前会话引用与状态哈希，失败保持原选择；导入后 `resetGame` 新开局的干员与 `rosterToOperatives(custom, ...)` 完全一致、同种子可复现、默认开局哈希不变；清除/切换队伍清掉不匹配军表；导出文件名清理非法字符、`.ros`/`.rosz` 字节与数据层一致、导出 `.ros` 可再导入、快照恢复会话缺军表定义拒绝、AOD 导出拒绝。
- jsdom 界面：上传 `.ros` → 待用提示与状态文案、当前会话不变 → 点「新开一局」后干员一致且导出按钮可用；上传 `.rosz` → 清除 → 新开回到默认编成；坏 XML / 多 force / 非 Legionaries 拒绝并显示错误横幅、不改当前会话与待用军表；导出按钮写中文日志并触发下载（mock `URL.createObjectURL` / anchor click），无 `rosters` 的快照恢复会话导出按钮禁用。
- 既有 `tests/ros.test.ts` / `tests/rosz.test.ts` 全部保持不变并通过（含 node:zlib 真压缩 DEFLATE 导入、STORED/DEFLATE 往返、确定性 ZIP 结构字段、CRC32、路径穿越与上限拒绝）；冻结旧回放回归仍为 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`；`pnpm typecheck`、`pnpm test`（63 文件 650 项）、`pnpm build` 通过。

### 55.3 口径与仍缺（截至 Stage 50）

- `.rosz` 的 DEFLATE 写出使用 stored blocks：合法、确定性、无第三方依赖，但**没有压缩率收益**；纯 TS inflate 能读取其他工具生成的 fixed/dynamic Huffman 压缩归档（测试已覆盖）。
- `.ros` / `.rosz` 导入仍只支持 Legionaries 单 force 子集，Angels of Death 军表导入/导出仍明确拒绝；无军表编辑器、无选择/移除干员或装备的界面；`.rosz` 导入仍不校验 CRC32、不解析 `.gst`，导出不写目录条目/extra/UTF-8 文件名 flag（§26.4/§41.3 不变）。
- 自定义军表只在建立当前会话时记录在 `session.rosters`（不写入快照/回放）；从快照恢复的会话无法反推军表定义，导出按钮禁用；自定义军表对局从快照恢复时若默认军表无法重建初始状态，战报/回看按既有口径退化为终局口径。
- 新开一局的状态哈希因自定义军表内容而不同（这是预期：干员与装备来自导入文件）；未提供自定义军表的默认开局哈希与旧版本保持一致，冻结旧回放哈希不变。

## 56. M9 打磨切片：S2 Ploy 框架 + 首批效果（Stage 51，已实现）

依据：`[LR] p.1`「Ploys cost 1CP each」与每 TP 每方每种限一次（Command Re-roll 除外）；`[LG] p.6–8` Legionaries STRATEGY / FIREFIGHT PLOYS 原文，勘误 `[LG] p.10–11`。本阶段新增 `firefight_ploy` 动作种类与 `firefightPloysUsed` 可选状态键，并接入两条 Strategy ploy 的各一段效果；不改 `spend_cp` 旧语义，不改开放对战与旧回放状态哈希。

### 56.1 数据模型（`src/data/ploys.ts`、`src/data/team.ts`、`src/data/teams.ts`）

- 新增 `LEGIONARY_PLOYS` 共 8 条（4 Strategy + 4 Firefight），逐条保存官方名、`kind`、`faction`、`cpCost`（均为 1）、`phase`（使用时机原文摘要）、`text`（官方英文原文）、`source` 与 `implemented` / `effects`：
  - Strategy：`blood_for_the_blood_god`（`[LG] p.6, p.11`）、`implacable`（`[LG] p.6, p.11`）、`quicksilver_speed`（`[LG] p.7, p.11`）、`fickle_fates`（`[LG] p.7, p.11`）；
  - Firefight：`unending_bloodshed`（`[LG] p.7`）、`mutability_and_change`（`[LG] p.7, p.11`）、`malignant_aura`（`[LG] p.8`）、`sickening_captivation`（`[LG] p.8`）。
- `TeamDefinition` 新增可选 `ploys?: readonly TeamPloy[]`；`validateTeamDefinition` 校验数组形状、id 非空唯一、`name`/`phase`/`text`/`source` 非空、`kind` ∈ strategy/firefight、`cpCost` 正整数、`implemented` 布尔、`effects` 字符串数组且无空值；`LEGIONARIES_TEAM` 挂载 8 条，Angels of Death 暂未登记 ploy。
- `implemented` 仅对已接入引擎的效果为 `true`：Stage 51 当时仅 `blood_for_the_blood_god`（`khorne_melee_dmg_plus_1_cap_7`）与 `fickle_fates`（`grant_balanced_or_relentless_vs_ready`）两条；Stage 52/53 已补齐其余两条 Strategy ploy 及其余段落（见 §57、§58），4 条 Firefight ploy 仍为 `false`、`effects: []`，界面显式标注「（效果未接入）」，不伪造效果。

### 56.2 框架（`types.ts` / `actions.ts` / `engine.ts` / `actionSpec.ts` / `snapshot.ts` / `ai/utility.ts`）

- `ActionKind` 新增 `firefight_ploy`；`ActionSpec` 联合新增 `{ id, kind: "firefight_ploy", actorId, ployId }`，`checkActionSpec` / `actionFromSpec` / `SPEC_KINDS` 与快照动作白名单同步接入。
- 新增动作工厂 `firefightPloy(teamId, ployId, params, id?)`：`actorId` 为阵营 id（玩家在使用 ploy，不是某枚干员做动作）；成本 `{ ap: 0, cp: params.ployCostCp }`，`cpReason: "firefight_ploy"`（扣 CP 理由沿用旧 `firefight_ploy` 条目，台账一致）；`canExecute` 要求本局含该阵营、处于 `turning_point` 的 `firefight` 子阶段、本 TP 该阵营未用过该 ployId、CP 足够；`apply` 只写 `firefightPloysUsed` 的全队记录并追加该 id。闸门由 `activationGate` / `payCost` 统一保证，只有 `commit` 成功才扣 CP。
- 既有 `strategicGambit` 语义不变：仍只在 `strategy` 的 `gambits` 轮次由 `activeTeam` 使用，记入既有 `gambitsUsed`（每 TP 重置），同样走 `params.ployCostCp` 与 `cpReason: "strategic_gambit"`。本阶段**未新增** Strategy ploy 的额外触发窗口校验，也不改 `spend_cp`。
- `GameState.firefightPloysUsed?: Record<TeamId, string[]>` 为**条件写入**的可选键：只在一方首次使用 firefight ploy 后写入（写全队键，避免半截 record）；`enterTurningPoint` 与 `chooseInitiative` 的 Ready step 仅在键存在时 `delete`，旧状态/旧回放不含该键 ⇒ 状态哈希不变。`snapshot.ts` 校验该键为恰好包含本局全部阵营键的 record，且每队为字符串数组，非法形状抛 `SnapshotError`。
- 引擎不 import 数据层：`firefight_ploy` 目前接受任意非空 `ployId`，是否属于该队伍由界面候选与数据层保证；`firefight_ploy` 目前在整个 Firefight 子阶段对双方开放（仅做框架占位，不校验各 ploy 的具体触发条件/目标/次数限制，也不做 Command Re-roll 豁免）。
- `AI/candidates.ts` 不生成 `firefight_ploy`（AI 候选与旧回放顺序/哈希不变）；`ai/utility.ts` 仅为该动作补齐 CP 扣分与 `KIND_PRIORITY = 1`。

### 56.3 首批效果（`src/engine/combat.ts`）

- **Fickle Fates 第一段**（`[LG] p.7, p.11`）：友方 LEGIONARY 干员用远程武器射击 ready 敌方干员时，本次攻击骰视为武器额外拥有 Balanced；若武器原本已有 Balanced（如 reaper chaincannon），则改为拥有 Relentless（已同时有 Relentless 则不重复追加）。实现为传给 `rollAttackDice` 的临时武器副本，不修改武器数据、不写状态；未使用该 ploy / 目标非 ready / 非远程 / 非 LEGIONARY 时不改变骰序与 rng 消耗。判定条件：`gambitsUsed[attacker.team]` 含 `"fickle_fates"`、攻击者 `keywords` 含 `"LEGIONARY"`、目标为敌方且 `activationState === "ready"`。
- **Blood for the Blood God 第二段**（`[LG] p.6, p.11`）：友方 LEGIONARY KHORNE 干员的近战武器两值 Dmg 各 +1，上限 7（如 4/5 → 5/6、6/7 → 7/7）；在近战结算中用于击倒/格挡判定、实际伤害、战报日志与 `DamageObserver`。判定条件：`gambitsUsed[operative.team]` 含 `"blood_for_the_blood_god"`、干员 `keywords` 同时含 `"LEGIONARY"` 与 `"KHORNE"`、武器 `kind === "melee"`；远程武器、非 KHORNE、非 LEGIONARY 不触发。
- **补全与勘误**：本段原列的 Blood for the Blood God 第一段与 Fickle Fates 第二段已于 **Stage 53（§58）** 接入；旧版解析曾把 `In all cases for this ploy, this isn't cumulative with being injured.` 误并入 Fickle Fates 第二段，系 p.7 双栏抽取串栏——该句实为左栏 **Quicksilver Speed** 第三段（已在 §57.1 记录），Stage 53 已从 `fickle_fates.text` 删除，Fickle Fates 无「不与 Injured 叠加」段落。仍缺：Unending Bloodshed、Mutability and Change、Malignant Aura、Sickening Captivation 的全部效果与 Firefight ploy 具体触发时机/目标校验；Command Re-roll 与 Angels of Death ploys；Marks of Chaos 被动、Faction Equipment、数据卡专属能力（§8.3 / §53.3 / §56.6）。

### 56.4 界面派生（`src/ui/engineBridge.ts`、`viewModel.ts`、`GameShell.tsx`）

- `engineBridge.ts` 新增 `TeamPloyChoice`、`ploysForTeam`、`findTeamPloy`、`ployDisplayName`、`ployDisplayNameForSide` 与内部 `ployCandidates`：`legalActionsFor` 在 AI 候选之后追加 ploy 候选（Strategy 轮次为 `activeTeam` 未用的 strategy ploy；Firefight 子阶段为双方未用的 firefight ploy）；按 `inferTeamsFromState` 的公开关键词把 alpha/beta 映射到队伍定义 id；CP 是否足够仍由引擎 `legalActions` 统一过滤。AI 候选顺序、旧回放与冻结哈希不受影响。
- `describeAction` 为 `strategic_gambit` / `firefight_ploy` 生成「Alpha 使用战略诡计 / 火拼诡计：<ploy 名>」，ploy 名由数据层经 `ployDisplayNameForSide` 派生，未接入效果追加「（效果未接入）」；未登记 id 回落 id 本身。
- `buildActionBar` 将两类 ploy 归入 `ploy` 分组「使用 Ploy」，成本文案由 `actionCostFor` / `params.ployCostCp` 派生；Strategy 轮次提示补充「可使用战略诡计（Strategy ploy）或 Pass（连续两次 Pass 进入火拼阶段）」，Firefight 轮次提示 Firefight ploy；`GameShell` 页脚同步更新。`ActionPanel` 自动渲染该分组按钮（`data-testid="action-strategic_gambit"` / `action-firefight_ploy"`）。

### 56.5 测试（`tests/m9Ploys.test.ts` 20 项 + `tests/m9PloysUi.test.tsx` 2 项；`tests/m6.test.ts` 同步文案断言；全量 65 文件 672 项）

- 数据与校验：8 条 id/kind/来源/成本、`implemented` 与 `effects` 一致、`validateTeamDefinition(LEGIONARIES_TEAM)` 为空、非法 ploy 形状被拒；
- 框架：strategy/firefight 子阶段闸门、CP 不足拒绝且状态/哈希不变、扣 CP 与 `cpLedger` 记账、同 TP 同方同 ploy 限一次且双方独立、首选后写全队键、`enterTurningPoint` / `chooseInitiative` 条件清除、`ActionSpec` 往返、快照往返与非法 `firefightPloysUsed` 拒绝；
- 效果：Fickle Fates 的 Balanced / Relentless（含已有 Balanced 武器、非 ready 目标、非 LEGIONARY、敌方使用、无 ploy 对照）与 Blood for the Blood God 的 KHORNE 近战 +1/上限 7/非 KHORNE/非 LEGIONARY/敌方对照；
- UI：数据/桥接名与「效果未接入」标注、Strategy/Firefight 动作栏分组与参数成本、jsdom 点击 `strategic_gambit` / `firefight_ploy` 按钮经 `ActionPanel → gameStore → gameController → engineBridge` 扣 CP、写记录与回放；
- 回归：冻结旧回放 133 步终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变；`pnpm typecheck`、`pnpm test`（65 文件 672 项）、`pnpm build` 通过。

### 56.6 口径与仍缺（截至 Stage 51）

- 引擎侧 `firefight_ploy` 的 `canExecute` 不做 ploy 归属校验、具体触发窗口校验与目标合法性校验；界面候选只列出已登记的 Legionaries ploy，但策略/火拼动作若手工携带任意 `ployId` 仍会按通用费用执行（待后续各 ploy 效果接入时逐步加严，或由动作参数扩展）。
- 除 Command Re-roll 外的限次口径目前按每 TP 每方每种 ploy 一次实现；Command Re-roll 尚未作为 ploy 登记/接入豁免。
- Angels of Death 的 ploys 尚未登记；Marks of Chaos 被动、Faction Equipment 仍缺（既有缺口不变）。

## 57. M9 打磨切片：Legionaries 其余 Strategy ploy 效果第一批（Stage 52，已实现）

依据：`[LG] p.6–7` Legionaries STRATEGY PLOYS 原文与 `[LG] p.11` 勘误；本阶段接入 **Implacable** 两段与 **Quicksilver Speed** 两段，不改 ploy 数据文本/费用，不改 Strategy/Firefight 动作框架。新增条件写入的可选状态键 `movedThisTp`，记录本 TP 做过移动动作的干员，供 Quicksilver Speed 使用；旧状态、开放对战与冻结旧回放不含该键，状态哈希不变。

### 57.1 规则原文与口径（`[LG] p.6–7, p.11`）

- **IMPLACABLE**（`[LG] p.6, p.11`；p.11 勘误把 `NURGLE` 关键词移到其他段落、重排段落，并把第一段改为）：
  - 第一段：「Whenever an operative is shooting a friendly LEGIONARY operative, weapons with the Piercing 1 weapon rule have the Piercing Crits 1 weapon rule instead.」→ 仅把攻击方武器规则中 `x === 1` 的 `piercing` 换成 `piercing_crits`；`Piercing 2+` 与既有 `Piercing Crits x` 保持不变。仅当目标为敌方（`target.team !== attacker.team`）、目标方本 TP 的 `gambitsUsed` 含 `implacable`、目标 `keywords` 含 `LEGIONARY` 时生效；Blast/Torrent 的次要目标按各自目标逐一结算。
  - 第二段：「You can ignore any changes to the stats of friendly LEGIONARY NURGLE operatives from being injured (including their weapons' stats).」→ 干员 `keywords` 同时含 `LEGIONARY` 与 `NURGLE`、且其阵营本 TP 的 `gambitsUsed` 含 `implacable` 时，Injured 不再带来 Hit 与 Move 惩罚（武器 Hit 走 `effectiveHitStat`，Move 走 `effectiveMoveIn`）。只忽略 Injured 的属性变化，不取消 `isInjured` 状态本身。
- **QUICKSILVER SPEED**（`[LG] p.7, p.11`；勘误重写前两段）：
  - 第一段：「Whenever a friendly LEGIONARY operative that performed an action in which it moved during this turning point is fighting or retaliating, worsen the Hit stat of the enemy operative's melee weapons by 1.」→ 本 TP 做过移动动作的友方 LEGIONARY 在近战中作为攻击方（fighting）或防守方（retaliating）时，对方近战武器 Hit 变差 1。
  - 第二段：「Whenever an operative is shooting a friendly LEGIONARY SLAANESH operative more than 6" from it that performed an action in which it moved during this turning point, worsen the Hit stat of the enemy operative's weapons by 1.」→ 本 TP 做过移动动作的友方 LEGIONARY SLAANESH 被基座边缘距离 **> 6"** 的敌方射击时，敌方武器 Hit 变差 1（恰好 6" 不触发）。
  - 第三段：「In all cases for this ploy, this isn't cumulative with being injured.」→ 被变差方若已 Injured，只保留 Injured 本身的 +1，不再额外叠加 +1（不会成为 5+ 再叠加）。

### 57.2 实现（`src/engine/ploys.ts` 新、`types.ts`、`weapons.ts`、`actions.ts`、`combat.ts`、`engine.ts`、`snapshot.ts`、`src/data/ploys.ts`）

- 新增纯函数模块 `src/engine/ploys.ts`（引擎仍不 import 数据层，按 ploy id 查状态）：
  - `teamUsedStrategyPloy`（从 `combat.ts` 移入共用）；
  - `markMovedThisTp` / `quicksilverMoved`：只在阵营本 TP 已用 `quicksilver_speed` 时记录并读取移动过的干员 id，同 id 不重复追加；
  - `quicksilverWorsensMeleeHit`：对 `kind === "melee"` 的敌方武器与含 `LEGIONARY` 的已移动友方返回 true；
  - `implacableIgnoresInjured`：判定 `LEGIONARY` + `NURGLE` + 本队本 TP 已用 `implacable`；
  - `implacableDefenceMods`：按规则逐条把 `piercing x=1` 改为等值 `piercing_crits`，同时保留其他 `piercing` 与既有 `piercing_crits` 的总值。
- `GameState.movedThisTp?: Record<TeamId, string[]>`：**条件写入**可选键（仅使用 `quicksilver_speed` 的阵营发生移动动作后才出现，写全队键）；`snapshot.ts` 校验为恰好覆盖本局全部阵营键且值为字符串数组，非法形状抛 `SnapshotError`。`enterTurningPoint` 与 `chooseInitiative` 的 Ready step 仅在键存在时 `delete`；旧状态/旧回放不含该键 ⇒ 状态哈希不变。
- 移动动作追踪：`commit` 在 `apply` 成功并 `payCost` 之后，对 `reposition` / `dash` / `fall_back` / `charge`（由干员执行的动作）调用 `markMovedThisTp`；反制期间的同名动作同样记录；不改变 `ActionSpec`、成本、RNG 消耗或 AI 候选顺序。
- Implacable 接入：`effectiveHitStat` 新增可选 `state` 参数（`rollAttackDice` 同步透传），Injured 惩罚在 `implacableIgnoresInjured` 为真时置 0；`effectiveMoveIn` 同样跳过 Injured 的 Move 惩罚；`resolveShootSequence` / `resolveFight`（含 `defenderCannotRetaliate` 分支）/ `resolveShoot` Hot 判定均传入 `state`。`resolveShootSequence` 防御修正改用 `implacableDefenceMods`，其余伤害/骰序逻辑不变。
- Quicksilver Speed 接入：`resolveFight` 双方分别用 `quicksilverWorsensMeleeHit` 与 `!isInjured(...)` 计算对方近战 Hit 的 `worsen`；`resolveShootSequence` 用 `quicksilverShootWorsen`（关键词 + 已移动 + `baseGap > 6` + 攻击方未 Injured）叠加到 `hitWorsen`，`resolveShoot` 的 Hot 判定使用同一修正；与已有 Fickle Fates / Blood for the Blood God 逻辑并存。
- 数据与界面：`src/data/ploys.ts` 把 `implacable`（`piercing_1_to_piercing_crits_1_vs_legionary`、`nurgle_ignore_injured`）与 `quicksilver_speed`（`moved_friendly_worsen_enemy_melee_hit`、`moved_slaanesh_far_worsen_enemy_shoot_hit`）标为 `implemented: true`；因此 4 条 Strategy ploy 在界面均不再显示「效果未接入」，4 条 Firefight ploy 仍显式标注未接入。无需改 `ActionSpec`/快照动作白名单。

### 57.3 口径与仍缺（截至 Stage 52）

- 「本 TP 做过移动动作」按引擎移动动作种类 `reposition` / `dash` / `fall_back` / `charge` 记录（`finish_move` 是嵌入移动动作的收尾，不再重复记录）；带 `teleport` 变体的移动动作也按动作种类记录。规则原文未给出传送是否算「moved」的专项 FAQ，此处为工程口径，待官方 FAQ 核对。
- 为保旧状态哈希，`movedThisTp` 仅在该阵营本 TP 已使用 `quicksilver_speed` 后才写入；正常流程里 Strategy ploy 在 Strategy phase 的 gambit 轮次先于任何激活移动，因此不会漏记。若手工构造状态在 ploy 使用前已有移动，则不追溯记录。
- 「不与 Injured 叠加」按结算时 `isInjured` 判定：被变差方 Injured 时不再追加 ploy 的 Hit 变差；Implacable 只取消 Injured 的属性变化，不改变 `isInjured` 判定，供其他仍以 Injured 为条件的规则（若有）读取。
- AI 启发式不建模这两条 Strategy ploy（AI 候选不生成 `strategic_gambit`；人类经界面使用 ploy 后 AI 的期望估值不读取 ploy 状态，与既有 Fickle Fates / Blood for the Blood God 口径一致）。
- **仍缺**：4 条 Firefight ploy（Unending Bloodshed / Mutability and Change / Malignant Aura / Sickening Captivation）及其触发时机/目标校验；Command Re-roll 与 Angels of Death ploys；Marks of Chaos 被动、Faction Equipment、数据卡专属能力（§56.6 / §53.3 不变）。Blood for the Blood God 第一段与 Fickle Fates 第二段已于 Stage 53（§58）补齐。

### 57.4 测试（新增 `tests/m9PloysLegionaries.test.ts` 16 项；更新 `tests/m9Ploys.test.ts` / `tests/m9PloysUi.test.tsx`；全量 66 文件 688 项）

- Implacable 第一段：无 critical 时 Piercing 1 不再减防御骰（3 颗 vs 2 颗、伤害 3 vs 6）；有 critical 时 Piercing Crits 1 生效；Piercing 2 保持不变；非 LEGIONARY 目标或非目标方使用 ploy 不替换。
- Implacable 第二段：受伤 LEGIONARY NURGLE 在友方使用 ploy 时 Move 6" / Hit 3+ 且射击全中；非 NURGLE、非 LEGIONARY、敌方使用或未使用时仍受 Injured 惩罚（Move 4" / Hit 4+）。
- Quicksilver Speed：commit Reposition/Dash 写 `movedThisTp`（去重）、未使用 ploy 不写键；移动过的友方近战使敌方近战 Hit 3+ → 4+；防守方移动时反向恶化攻击方近战 Hit；未移动/未用 ploy/非 LEGIONARY/远程均不触发；敌方 Injured 时不叠加（只 4+）；移动过的 LEGIONARY SLAANESH 被 >6" 射击时 Hit 3+ → 4+，关键词/恰好 6"/6" 内/未移动/未用 ploy 不触发，攻击方 Injured 不叠加；`enterTurningPoint` / `chooseInitiative` 仅在键存在时清除；快照往返、旧状态无键哈希不变、非法 `movedThisTp` 形状被拒。
- 数据/回归：4 条 Strategy ploy 均 `implemented` 且其余 4 条仍显式未接入；冻结旧回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变且不含 `movedThisTp`；`pnpm typecheck`、`pnpm test`（66 文件 688 项）、`pnpm build` 通过。

## 58. M9 打磨切片：Legionaries Strategy ploy 剩余两段（Stage 53，已实现）

依据：`[LG] p.6–7` STRATEGY PLOYS 原文与 `[LG] p.11` 勘误；本阶段补齐 **Blood for the Blood God 第一段** 与 **Fickle Fates 第二段**，至此 4 条 Legionaries Strategy ploy 的全部段落均已接入引擎。同时修正 `src/data/ploys.ts` 中 Fickle Fates 原文误并入 Quicksilver Speed 第三段的解析串栏错误。不新增 `GameState` 字段、不改 `ActionSpec` / 快照 / UI / 成本与动作框架；无 ploy 状态的结算与冻结旧回放哈希不变。

### 58.1 规则原文与口径（`[LG] p.6–7, p.11`）

- **BLOOD FOR THE BLOOD GOD 第一段**（`[LG] p.6, p.11`）：
  - 原文：「Whenever a friendly LEGIONARY operative (excluding KHORNE) is fighting, the first time you strike during that sequence, inflict 1 additional damage (to a maximum of 7).」
  - 资格：行动干员 `keywords` 含 `LEGIONARY` 且不含 `KHORNE`，所属阵营本 TP 的 `gambitsUsed` 含 `blood_for_the_blood_god`，且作为攻击方以近战武器发起本次 Fight。
  - **仅覆盖攻击方（fighting），不覆盖 retaliating**：本条原文只写 `is fighting`；同页 Quicksilver Speed 等需要同时覆盖近战攻击与反击的规则明确写 `fighting or retaliating`。因此防守方在本次序列中即使满足 `LEGIONARY`、非 KHORNE 与已用 ploy 也不获得加成。
  - 效果：该玩家在**本次 Fight 序列中首次实际 Strike**（normal 或 critical 均可）伤害取 `min(7, 基础伤害 + 1)`；首次 Strike 之后所有 Strike 回到基础伤害。若首次行动选择 Block，不消耗该加成，之后第一次实际 Strike 仍 +1。
  - 加成反映到固定策略的击倒/格挡判定、实际扣除伤害、日志 `damage`、`damageToDefender` / `damageToAttacker` 与 `DamageObserver`（名义伤害）；不改变 Devastating / Stun / Shock / Block 规则、武器数据或 RNG 消耗。
  - 与第二段互斥：含 `KHORNE` 者不满足第一段，只按第二段把近战武器两值 Dmg +1（上限 7），不会两段叠加。
- **FICKLE FATES 第二段**（`[LG] p.7`）：
  - 原文：「Whenever an operative is shooting a ready friendly LEGIONARY TZEENTCH operative, in the Roll Defence Dice step, if you retain any critical successes, you can retain one of your fails as a normal success instead of discarding it.」
  - 资格：防御目标为射击方敌方（即使用目标方自己的 ploy）、`target.activationState === "ready"`、`target.keywords` 同时含 `LEGIONARY` 与 `TZEENTCH`、目标阵营本 TP 的 `gambitsUsed` 含 `fickle_fates`。
  - 在 Roll Defence Dice 步骤（cover 直接保留、HARDY / STEALTHY 等既有判定之后）检查：若最终防御骰结果同时有至少 1 个 critical success 与至少 1 个 fail，把 1 个 fail 保留为 normal success（`normals +1`、`fails -1`）；`rolls` 与 `coverNormals` 不变。
  - 因保留 fail 为 normal success 严格不劣于弃掉，固定策略取「满足条件时总是转换」（对方武器带 Brutal 时 normal success 不能用于格挡，但转换本身无额外代价）。无 critical、无 fail、目标非 ready、缺 `LEGIONARY` 或 `TZEENTCH`、仅敌方使用或未使用 ploy 时均不转换；Blast / Torrent 的每个目标分别按其防御骰结果结算。
- **数据原文勘误（`src/data/ploys.ts`）**：解析抽取 `data/parsed/legionaries.txt` 第 287–288 行将左栏 Quicksilver Speed 第三段「In all cases for this ploy, this isn't cumulative with being injured.」误并入右栏 Fickle Fates 第二段之后（`[LG] p.7` 为双栏排版）。该句仅属于 Quicksilver Speed（§57.1），Fickle Fates 原文只有两段；已从 `fickle_fates.text` 删除该句，保留 `quicksilver_speed.text` 的第三段，并修正 §56.3 旧说明。

### 58.2 实现（`src/engine/ploys.ts`、`src/engine/combat.ts`、`src/data/ploys.ts`）

- `src/engine/ploys.ts` 新增纯读取谓词（引擎仍不 import 数据层，按 ploy id 查状态）：
  - `bloodForBloodGodFirstStrike(state, operative)`：`keywords` 含 `LEGIONARY`、不含 `KHORNE`，且本队本 TP 已用 `blood_for_the_blood_god`；
  - `fickleFatesDefenceRetain(state, target)`：目标 `activationState === "ready"`、`keywords` 含 `LEGIONARY` 与 `TZEENTCH`，且目标队本 TP 已用 `fickle_fates`。
- `src/engine/combat.ts`：
  - `DefenceDiceResult` 新增 `fails: number`（最终失败骰数，含 1 与未达 Save 的非 critical 骰，不含被 Fickle Fates 保留者）；`rollDefenceDice` 新增可选第 5 参数 `state?: GameState`，遍历骰面时同步统计失败数，满足 `fails > 0 && criticals > 0 && fickleFatesDefenceRetain(state, target)` 时执行一次 `normals++` / `fails--`。不传 `state` 的既有调用 `normals` / `criticals` / `coverNormals` / `rolls` 数值不变。
  - `resolveShootSequence` 调用 `rollDefenceDice` 时传入 `state`；Blast / Torrent 的次要目标逐目标自然生效。
  - `resolveFight` 计算一次性 `firstStrikePending`（要求 `attackerWeapon.kind === "melee"` 且 `bloodForBloodGodFirstStrike(state, attacker)`）；加成为 `Math.min(7, 基础 + 1)`。攻击方自身 strike 与防守方对来袭 strike 的击倒/格挡判断均使用加成后的攻击方伤害；防守方自身 strike 仍用 `defenderDamage`（不获得加成）。攻击方每次实际 `strike` 后清除标记，`block` 分支不清除。`recordDamage` 使用实际伤害，日志与观察者同口径。
- `src/data/ploys.ts`：
  - `blood_for_the_blood_god.effects` 为 `["non_khorne_first_strike_dmg_plus_1_cap_7", "khorne_melee_dmg_plus_1_cap_7"]`；
  - `fickle_fates.effects` 为 `["grant_balanced_or_relentless_vs_ready", "tzeentch_retain_fail_as_normal_on_crit"]`；删除 `fickle_fates.text` 中误归入的 injured 句；
  - 4 条 Firefight ploy 维持 `implemented: false`、`effects: []`。
- 不新增 `GameState` 字段，不改 `ActionSpec`、`actions.ts`、`engine.ts`、`snapshot.ts`、`src/ui/*` 或 `src/ai/*`；开放对战与旧状态/冻结旧回放哈希不变。

### 58.3 口径与仍缺（截至 Stage 53）

- Blood for the Blood God 第一段「is fighting」按字面只覆盖攻击方，不覆盖 retaliating；若后续官方 FAQ 明确延伸至反击，再单独调整并与 §57.1 Quicksilver Speed 的 fighting or retaliating 口径对照。
- 「首次 strike」按实际造成伤害的 strike 计：Block 不消耗加成；每次 `resolveFight` 序列独立重置。该加成只影响 strike 伤害与固定策略的击倒/格挡威胁判断，不改变 Devastating 的附带伤害等其它规则。
- Fickle Fates 第二段的转换发生在防御骰全部判定之后，因此 cover 直接保留与 HARDY / STEALTHY 的 critical 均可作为「retain any critical successes」条件；转换不改变原始 `rolls`。
- AI 启发式不建模这两段（AI 候选不生成 `strategic_gambit`；人类经界面使用 ploy 后 AI 的期望估值不读取 ploy 状态，与既有 Strategy ploy 口径一致）。
- **仍缺**：4 条 Firefight ploy（Unending Bloodshed / Mutability and Change / Malignant Aura / Sickening Captivation）全部效果及其触发时机/目标校验；Command Re-roll 与 Angels of Death ploys；Marks of Chaos 被动、Faction Equipment、数据卡专属能力（§56.6 / §57.3 / §53.3 不变）。

### 58.4 测试（新增 `tests/m9PloysStage53.test.ts` 13 项；更新 `tests/m9Ploys.test.ts`；全量 67 文件 701 项）

- Blood for the Blood God 第一段：非 KHORNE LEGIONARY 攻击方首次 normal strike +1、后续回到基础伤害，日志与 `damageToDefender` / `DamageObserver` 一致；首次 critical strike +1 且结果上限 7（不出现 8）；首次行动 Block 不消耗加成、随后首次 strike 仍 +1；固定策略按加成后伤害判定击倒（5 血目标用 normal 5 而非 critical 5）；仅攻击方触发、防守方即使符合条件且本队已用 ploy 也不加成；排除 KHORNE / 非 LEGIONARY / 未使用 / 仅敌方使用；KHORNE 只按第二段 +1 不与第一段叠加。
- Fickle Fates 第二段：`[6,1,1]`（Save 3+）由 critical 1 / fail 2 转为 critical 1 / normal 1 / fail 1，且不传 `state` 时保持原结果；无 critical（`[5,1,1]`、仅 cover normal）不转换；无 fail（`[6,5,4]`）不转换；目标非 ready、缺 `LEGIONARY` / `TZEENTCH`、未用 ploy 或仅敌方使用时均不转换；端到端射击（攻击骰 2 normal、防御骰 `[6,1,1]`）由受 3 伤害变为全部挡下 0 伤害。
- 数据与兼容：两条 Strategy ploy 的 `effects` 标签更新；`fickle_fates.text` 仅两段且不含 injured 句、`quicksilver_speed.text` 保留该句；4 条 Strategy ploy 均 `implemented: true`、4 条 Firefight ploy 仍显式未接入；冻结旧回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变；`pnpm typecheck`、`pnpm test`（67 文件 701 项）、`pnpm build` 通过。

## 59. M9 打磨切片：Legionaries Firefight ploy 第一批（Stage 54，已实现）

依据：`[LG] p.7–8` Legionaries FIREFIGHT PLOYS 原文与 `[LG] p.11` 勘误；本阶段接入 **Mutability and Change** 与 **Sickening Captivation**，并为这两条 ploy 补上触发窗口/目标校验与 `firefight_ploy` 可选 `targetId`。不改变 Strategy ploy、其余两条未接入 Firefight ploy 的框架占位口径、成本与动作框架；新增可选状态键仅在使用对应 ploy 时写入，旧状态、开放对战与冻结旧回放状态哈希不变。

### 59.1 规则原文与口径（`[LG] p.7–8, p.11`）

- **MUTABILITY AND CHANGE**（`[LG] p.7, p.11`）：
  - 勘误后原文：「Use this firefight ploy when a friendly LEGIONARY TZEENTCH operative is activated. Until the end of that operative's activation, add 1 to its APL stat, but it cannot perform the same action more than once. If it's a WARRIOR operative, that operative's Marks of Chaos keyword cannot be changed during this turning point (see Infernal Pact additional rule).」
  - 触发条件（引擎 `firefightPloyTriggerError` 与 `firefightPloy.canExecute` 共用）：处于 `turning_point` 的 `firefight` 子阶段；无 `guardWindow`、无 `pendingMove`、非 `counteracting`；当前激活干员属于使用方，`activationStarted === true`、`activationState === "ready"`、`order !== null`，且 `keywords` 同时含 `LEGIONARY` 与 `TZEENTCH`；尚未执行任何动作（`actionsUsed.size === 0`、`aplSpent === 0`、`weaponsUsed.length === 0`）。即按「选定 order 开始激活之后、第一个动作之前」的时点使用。
  - 效果：写入当前激活干员 `aplBonusThisActivation += 1` 与 `repeatLockedThisActivation = true`。`effectiveApl` 把加成计入 APL（`aplBase + bonus - Stun - aplPenalties`，下限 0），本次激活可花费到原本 APL +1 的 AP；`canRepeat` 在干员已经做过该动作时优先于 `repeatExceptions` 与 Astartes 的 Shoot/Fight 限次返回 `false`（即不能重复任何同一动作；尚未做过的动作不受影响）。
  - **WARRIOR 的 Marks of Chaos 关键词保护**：依赖尚未接入的 Marks of Chaos / Infernal Pact（S5），当前不实现；`src/data/ploys.ts` 以 `warrior_marks_of_chaos_lock_pending_s5` effect 显式挂起，待 S5 接入后补上，不伪造行为。
  - RESOLUTE（`[AOD] p.4`）按既有口径忽略任何 APL 属性改动，因此 +1 也不计入生效 APL（但状态字段仍如实写入、重复锁仍生效）。
  - 生命周期：`aplBonusThisActivation` / `repeatLockedThisActivation` 为可选键，只在使用时写入；在 `endActivation`、`counteract`、`setOrder`（新激活）、`chooseInitiative` 的 Ready step、`enterTurningPoint`、`endTurningPoint` 的 `game_end` 分支均**仅在键存在时删除**。旧状态与旧快照不含这些键 ⇒ 哈希不变。
- **SICKENING CAPTIVATION**（`[LG] p.8`）：
  - 原文：「Use this firefight ploy during a friendly LEGIONARY SLAANESH operative's activation, before or after it performs an action. Select one enemy operative visible to and within 4" of that friendly operative. Until the end of that enemy operative's next activation, subtract 1 from its APL stat.」
  - 触发条件：与 Mutability 相同的子阶段/无 `guardWindow`/无 `pendingMove`/非 `counteracting`/当前激活干员属于使用方且处于激活中；当前激活干员 `keywords` 同时含 `LEGIONARY` 与 `SLAANESH`。动作前或动作后均可使用（不要求 `actionsUsed` / `aplSpent` / `weaponsUsed` 为空）。
  - 目标校验：必须通过 ActionSpec / 工厂显式提供 `targetId`；目标须存在、属于敌方、已部署、存活（`woundsCurrent > 0`）、对当前激活干员可见（`isVisible`，走 Blocking 地形/access point 墙的既有视线口径）、且基座边缘距离 `baseGap(active, target) <= 4"`（恰为 4" 合法）。目标在 4" 外、不可见、未部署、失能、友方或缺少 `targetId` 均被引擎拒绝且不扣 CP、不改状态。
  - 效果：调用既有 `applyAplPenalty(next, targetId, 1)` 给目标追加 `{ amount: 1, activationsRemaining: 1 }`（该 ploy 使用于友方激活中，敌方目标不属于自身激活，故为 1；惩罚保留至目标下一次激活结束，由 `expireAplPenaltiesOnActivationEnd` 递减/移除）。若目标本 TP 已 expended，惩罚保留到下个 TP 其下次激活结束；RESOLUTE 目标按 `effectiveApl` 忽略该 −1（惩罚仍登记）。
  - **on guard 窗口口径**：`activationGate` 在 `guardWindow !== null` 时只放行 `skip_guard` 与 `on_guard_interrupt`，因此友方干员动作后若触发敌方 on guard 打断窗口，Sickening Captivation 在该窗口期间不可用；须待窗口处理完后使用（若激活仍在进行）。这是既有全局窗口闸门的工程口径，未为 Sickening 单独开口子。

### 59.2 实现（`types.ts`、`data/ploys.ts`、`engine.ts`、`actions.ts`、`actionSpec.ts`、`snapshot.ts`、`ui/engineBridge.ts`、`ui/viewModel.ts`、`ai/observation.ts`、`ai/utility.ts`）

- 状态字段（`src/engine/types.ts`）：`Operative` 新增可选 `aplBonusThisActivation?: number`、`repeatLockedThisActivation?: boolean`；`ActionSpec` 的 `firefight_ploy` 新增可选 `targetId?: string`。均只在有值时写入，旧状态/旧动作不含这些键。
- 数据（`src/data/ploys.ts`）：`mutability_and_change` 与 `sickening_captivation` 改为 `implemented: true`，`effects` 分别为 `["tzeentch_apl_plus_1_no_repeat", "warrior_marks_of_chaos_lock_pending_s5"]` 与 `["slaanesh_enemy_visible_within_4_apl_minus_1"]`；`unending_bloodshed`、`malignant_aura` 维持 `implemented: false`、`effects: []` 与框架占位（任意 Firefight 时点可用，界面仍标注「效果未接入」）。
- 引擎（`src/engine/engine.ts`）：
  - 导出 `firefightPloyTriggerError(state, teamId, ployId, targetId?)`：只对 `mutability_and_change` / `sickening_captivation` 校验触发窗口与目标，其余 ploy 返回 `null` 维持框架兼容；`activationGate` 的 `firefight_ploy` 分支与 `firefightPloy.canExecute` 共用它，保证闸门、动作与界面候选同口径（非法提交在 `apply` 前被拦，不扣 CP）。
  - `effectiveApl` 计入 `aplBonusThisActivation`；`canRepeat` 在 `actionsUsed.has(kind)` 后先检查 `repeatLockedThisActivation`，再走 `repeatExceptions` / Astartes；`OBJECTIVE_CONTROL_ACTIONS` 加入 `firefight_ploy`，任务模式下 APL 变动（+1 / −1）后触发 `refreshObjectiveControl`；`enterTurningPoint` / `endTurningPoint` 的 `game_end` 清理新键。
- 动作（`src/engine/actions.ts`）：`FirefightPloyOptions` 支持 `targetId?` 与 `id?`，`firefightPloy` 兼容旧 `(team, ploy, params, id?)` 与 `(team, ploy, params, { targetId?, id? })` 两种调用；带目标时默认 id 为 `flow:firefightPloy:<team>:<ploy>:<targetId>`；`spec` 仅在提供 `targetId` 时写入该键。`apply` 中 Mutability 写当前激活干员的 APL +1 与重复锁，Sickening 调用 `applyAplPenalty(..., 1)`；`endActivation` / `counteract` / `setOrder` / Ready step 清理两个新键。
- 动作参数与快照（`src/engine/actionSpec.ts`、`src/engine/snapshot.ts`）：`checkActionSpec` 的 `firefight_ploy` 接受可选非空字符串 `targetId`，`actionFromSpec` 重建时透传；`validateOperative` 校验 `aplBonusThisActivation` 为 ≥1 的整数、`repeatLockedThisActivation` 为布尔（非法形状抛 `SnapshotError`）。
- 界面（`src/ui/engineBridge.ts`、`src/ui/viewModel.ts`）：`ployCandidates` 对 `sickening_captivation` 枚举敌方已部署存活干员（按 id 排序）各生成一个带 `targetId` 的候选，由引擎合法集过滤；不新增地图点选目标模式。`describeAction` 对带 `targetId` 的 `firefight_ploy` 追加「（目标：<干员名>）」，无目标候选不加后缀。
- AI（`src/ai/observation.ts`、`src/ai/utility.ts`）：`OperativeView` 条件复制两个新可选字段；`FORBIDDEN_ENEMY_KEYS` 加入两键防止己方私有信息泄漏到敌方视图；`effectiveAplOf` 计入 `aplBonusThisActivation`（与引擎 `effectiveApl` 同口径，RESOLUTE 仍直接返回 `aplBase`）。AI 候选仍不生成 `firefight_ploy`，旧 AI 对局与回放不变。

### 59.3 口径与仍缺（截至 Stage 54）

- Mutability 的「激活时」按引擎流程取「`setOrder` 选定 order 后、首个动作前」：`activationStarted`、`activationState === "ready"`、`order !== null` 且尚未消耗 AP/动作/武器；若官方 FAQ 对未来出现「激活前/部署时」类窗口另有解释，再单独评估。
- Mutability 与 Astartes / `repeatExceptions` 的冲突按「不能重复同一动作」更具体且为本 ploy 限制，优先于 Astartes 与一般重复例外；尚未做过的动作不受限。
- Mutability 的 WARRIOR 条款（本 TP Marks of Chaos 关键词不能改）依赖 S5 Marks of Chaos；当前以 effect 标签挂起，不实现关键词变更阻断。
- Sickening 的「next activation」沿用既有 `applyAplPenalty` 时长口径（与 Stun / Breach 相同：目标不在自身激活中时为 1 次激活结束；若在自身激活中施加则为 2，但本 ploy 的目标是敌方，实际不会进入该分支）；目标已 expended 时惩罚跨 TP 保留至其下次激活结束。RESOLUTE 忽略 APL 改动仍登记惩罚对象。
- Sickening 的 4" 按 `baseGap`（基座边缘间距）判定，恰好 4" 合法；可见性沿用 `isVisible`（Blocking 地形与 access point 墙），不引入 3D 瞄准线。
- on guard 窗口期间按既有 `activationGate` 口径拦截 Sickening（见 §59.1）；未为 Sickening 单独放宽。
- 框架仍缺：**Unending Bloodshed**（`[LG] p.7`）与 **Malignant Aura**（`[LG] p.8`）两条 Firefight ploy 尚未接入效果，也无各自触发窗口/目标校验（仍为任意 Firefight 时点可用的框架占位，界面显式标注「效果未接入」）；Command Re-roll 与 Angels of Death ploys 未接入；S5 Marks of Chaos 被动与 Infernal Pact、Faction Equipment、数据卡专属能力未接入（§56.6 / §57.3 / §58.3 / §53.3 的旧缺口除已接入部分外仍适用）。

### 59.4 测试（新增 `tests/m9PloysStage54.test.ts` 11 项；更新 `tests/m9Ploys.test.ts`、`tests/m9PloysLegionaries.test.ts`、`tests/m9PloysStage53.test.ts`、`tests/m9PloysUi.test.tsx`；全量 68 文件 712 项）

- Mutability：TZEENTCH 激活前使用扣 1CP、写 `firefightPloysUsed` 与 APL +1 / 重复锁，用后候选消失且重复提交被拒；APL +1 可花到第 4 点 AP，第 4 点 AP 的 1AP 动作无加成时被 APL 闸门拒绝；重复动作被拦且状态哈希不变；`canRepeat` 中重复锁优先于 `repeatExceptions` 与 Astartes 限次；非 LEGIONARY/TZEENTCH、已做动作（`actionsUsed` / `aplSpent` / `weaponsUsed`）、`pendingMove`、`counteracting`、未激活、敌方激活、`guardWindow`、Strategy 子阶段、CP 不足均拒绝且不扣费；RESOLUTE 忽略 +1；`setOrder` / `endActivation` / `counteract` / `chooseInitiative` Ready step / `enterTurningPoint` / `game_end` 仅删已有键，旧状态无键。
- Sickening：必须显式 `targetId`（缺省拒绝）；友方、未部署、失能、Blocking 地形不可见、距离 >4" 拒绝且不扣 CP，恰好 4" 合法；动作前后均可用；关键词、`counteracting`、`pendingMove`、`guardWindow`、CP 不足、每 TP 限一次、敌方激活等拒绝；目标写 `aplPenalties: [{ amount: 1, activationsRemaining: 1 }]` 且 `effectiveApl` −1，`a1` 结束激活后保留、`b1` 激活结束后清除恢复；RESOLUTE 目标忽略 −1；`firefight_ploy` spec `targetId` 往返重放与快照；ActionSpec 非法 `targetId` 形状被拒。
- 数据/桥接/AI/任务：数据两条 `implemented: true` 与 `effects` 标签、另两条仍未接入；`ployCandidates` 为每个合法敌方目标生成带 `targetId` 候选、`describeAction` 追加目标名、无目标候选不加；Mutability 状态字段在快照/重放中往返，非法 `aplBonusThisActivation` / `repeatLockedThisActivation` 形状被快照拒绝；AI 己方视图带新字段、敌方视图不含且通过 `assertObservationSafe`，`scoreAction` 的 APL 效率计入 +1、RESOLUTE 不计；任务模式 `firefight_ploy` 触发 controller 刷新（Mutability +1 与 Sickening −1 均使 objective 控制权由平手变己方控制）。
- 兼容与验收：开放对战与旧状态不含新键、哈希不变；冻结旧回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变；`pnpm typecheck`、`pnpm test`（68 文件 712 项）、`pnpm build` 通过。

## 60. M9 打磨切片：Marks of Chaos 静态被动（Stage 55，已实现）

依据：`[LG] p.4–5` Marks of Chaos 原文；本阶段接入 KHORNE / TZEENTCH / SLAANESH / UNDIVIDED 四条纯读取被动，NURGLE Disgusting Vigour 与 Infernal Pact 留待 Stage 56 / 57（NURGLE 已在 Stage 56 §61 接入）。不新增任何 `GameState` / `Operative` 字段，不改 `ActionSpec`、快照、AI 或 UI 协议；旧状态与冻结旧回放哈希不变。

### 60.1 规则原文与口径（`[LG] p.4–5`）

- **通用前提**：只有 `keywords` 同时含 `LEGIONARY` 与对应 Mark 关键词的干员获得被动；非 LEGIONARY 即使带 Mark 关键词也不生效。`src/engine/marks.ts` 的 `markOfChaos(op)` 只读取关键词，多个 Mark 关键词并存时取 `keywords` 中第一个出现的 Mark（正常军表恰好一个；Infernal Pact 接入时负责替换为单一 Mark）。
- **KHORNE — Wrathful Onslaught**（`[LG] p.4`）：近战武器获得 Severe。`markAttackWeapon(op, weapon, target)` 在 `weapon.kind === "melee"` 时向**临时武器副本**追加 `{ type: "severe" }`，已有 Severe 则不重复追加。
- **TZEENTCH — Empyreal Guidance**（`[LG] p.5`）：远程武器获得 Severe，同样只在 `weapon.kind === "ranged"` 时追加且不重复。
- **SLAANESH — Unnatural Agility**（`[LG] p.5`）：Move +1"。并入 `effectiveMoveIn(op, params, state)`：`op.moveIn + missionMoveDeltaIn(state) + markMoveBonusIn(op) - injured`（下限 0）；与任务每 TP Move 修正、Injured −2" 及 Implacable 无视 Injured 的既有口径叠加；自动影响 Reposition / Dash / Charge / Fall Back 合法性、AI 移动候选与 UI `effectiveMoveFor` 派生值。
- **UNDIVIDED — Vicious Reavers**（`[LG] p.5`）：对 6" 内（`baseGap(op, target) <= 6"`，恰好 6" 生效）的敌方干员射击、战斗或反击时，自身武器获得 Ceaseless，已有则不重复追加。每次射击序列按对手逐个判断：主目标与 Blast / Torrent 次要目标各自检查与攻击者的距离；Fight / Retaliate 双方各自检查与对方的距离。
- **统一落点**：`src/engine/combat.ts` 的 `resolveShootSequence` 对每个目标（含次要目标）调用 `markAttackWeapon(attacker, fickleFatesAttackWeapon(...), target)` 后再掷攻击骰；`resolveFight` 分别对攻击方与防守方（反击方）的武器调用 `markAttackWeapon`。只改攻击骰武器副本，不改武器数据、`hasRule(weapon, ...)` 的后续防御/伤害判定（Severe 在 `rollAttackDice` 既有的 Rending/Punishing 之后按原顺序生效）。
- **不改状态**：全部为纯函数读取与临时副本，无新增状态字段，生命周期无清理逻辑。

### 60.2 实现与测试（新增 `src/engine/marks.ts`；修改 `src/engine/combat.ts`、`src/engine/actions.ts`；新增 `tests/m9Marks.test.ts` 8 项；全量 69 文件 720 项）

- `marks.ts` 导出 `MARK_OF_CHAOS_KEYWORDS`、`MarkOfChaosKeyword`、`markOfChaos`、`markAttackWeapon`、`markMoveBonusIn`。
- 测试覆盖：
  - `markOfChaos` / `markMoveBonusIn` 对非 LEGIONARY、无 Mark 与单个 Mark 的判定；
  - KHORNE 近战 Severe（全 normal 骰转 1 critical）、远程不获得；TZEENTCH 远程 Severe、近战不获得；非 LEGIONARY 不生效；Severe 不重复追加；
  - UNDIVIDED：基座间距恰好 6" 生效、>6" 不生效；Blast 主目标 5.8"（生效）与次要目标 8"（不生效）分别判断；Ceaseless 不重复追加；
  - SLAANESH：Move 6→7、Injured 叠加（7−2=5）、非 LEGIONARY 不生效；Reposition 7" 在引擎合法、UI `moveModes.maxIn` 由 `effectiveMoveFor` 派生为 7；
  - 既有 ploy 测试更新：`tests/m9PloysStage53.test.ts` 与 `tests/m9Ploys.test.ts` 中 KHORNE 近战攻击骰按 Severe 修正期望（Severe 使 crit 出现、伤害序列与击倒所需 strike 数变化）；`tests/m6.test.ts` 整局测试的远距离非法移动点从 7" 调到 8"（默认 SLAANESH 干员 Move 已为 7"）。
- 兼容与验收：旧回放 133 步终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变；`pnpm typecheck`、`pnpm test`（69 文件 720 项）、`pnpm build` 通过。

## 61. M9 打磨切片：NURGLE Disgusting Vigour（Stage 56，已实现）

依据：`[LG] p.5` Marks of Chaos › NURGLE — Disgusting Vigour 原文：「Whenever Normal Dmg of 3 or more is inflicted on this operative, roll one D6: on a 5+, subtract 1 from that inflicted damage.」。本阶段补齐 Marks of Chaos 最后一条被动；不新增任何 `GameState` / `Operative` 字段，不改 `ActionSpec`、快照、AI 或 UI 协议；旧状态与冻结旧回放哈希不变。

### 61.1 规则原文与口径（`[LG] p.5`）

- **通用前提**：只有 `markOfChaos(target) === "NURGLE"`（`LEGIONARY` 关键词 + `NURGLE` Mark，取关键词顺序第一个 Mark）的干员具有 Disgusting Vigour；非 LEGIONARY 或带其他 Mark 不生效。
- **触发条件**：每次受到 **Normal Dmg ≥3** 时单独掷 1D6，5+ 该次伤害 −1（6 同样只 −1，1–4 不减）。射击为每枚未被挡住的 normal 命中各掷一次；近战为每次 normal strike 各掷一次（含攻击方与防守方/反击方）。每次掷骰消耗 1 个 `state.rng` 序号，经 `stateDiceRoller` 记录进 `ReplayStep.rngDraws`，保持 N2 种子可复现。
- **不影响**：critical 命中 / critical strike、Devastating 伤害、Hot 自伤、Breach 伤害均不是 Normal Dmg，不触发也不减伤；Normal Dmg ≤2 不触发且不掷骰。Devastating 仍在防御骰前结算；若 Devastating 已使目标失能，则跳过后续防御骰与该序列的 normal 命中（既有流程）。
- **射击结算**：`resolveShootSequence` 在 `allocateDefence` 后对全部未挡住 normal 命中逐枚掷骰并减伤（同一 Shoot 序列的全部未挡住命中同时结算，即使目标会因此失能也为每枚 normal 命中掷骰）；Blast / Torrent 次要目标各自按自身 Mark 判定。`damageFromAttackDice`、`totalDamageToTarget` 与 `DamageObserver` 的 `rawAmount` 均采用减伤后的实际伤害；可选结果字段 `disgustingVigour: { rolls: { roll, reduced }[], reduced }` 仅在触发时写入。
- **近战结算**：`resolveFight` 在每次 normal strike 时对目标判定并掷骰，减伤后的数值写入 `damageToAttacker` / `damageToDefender`、`DamageObserver` 与 `FightStepLog` strike 分支的可选 `disgustingVigour` 字段（仅触发时写入）。
- **Fight 固定策略**：§7.4 的确定性策略在判断「用一颗骰直接击倒对方」与「对方下一手有致命骰、必须格挡」时，若目标为 NURGLE 且 Normal Dmg ≥3，按减伤后的下限（Dmg−1）判断，避免把可能被 −1 的 normal 骰误判为必杀；无 NURGLE 时策略与旧结果完全一致。
- **与 Unleash Daemon 的关系**：`[LG] p.11` 的「This isn't cumulative with the Disgusting Vigour rule」属于 Anointed 数据卡专属能力 Unleash Daemon（S4 未接入）；接入时需按二者不叠加处理，当前仅实现 Disgusting Vigour 本身。

### 61.2 实现与测试（修改 `src/engine/combat.ts`；`tests/m9Marks.test.ts` 新增 10 项；全量 69 文件 730 项）

- `combat.ts` 导出 `DisgustingVigourRoll`、`DisgustingVigourRecord`、`disgustingVigourApplies`；`ShootSequenceResult` 新增可选 `disgustingVigour?`，`FightStepLog` strike 分支新增可选 `disgustingVigour?`（均只在有触发时写入，旧结果形状兼容）。
- 测试覆盖：
  - 射击逐枚 1D6：DmgNormal=3 两枚未挡住 normal（roll 5 / 4）分别减/不减，伤害、观察者 `rawAmount` 与状态伤口同口径；6 也减 1；1–4 不减；DmgNormal=2 不触发不掷骰；非 NURGLE、非 LEGIONARY 不触发；仅 critical 不触发；crit + normal 仅 normal 掷骰；
  - Blast：主目标无 Mark、次要目标 NURGLE 时仅次要目标逐枚掷骰减伤；
  - 目标低血量（2 伤口）时同一序列两枚 normal 仍各掷骰；Devastating + critical + normal 时只减 normal，Devastating 与 critical 伤害不变；
  - Fight：每次 normal strike 单独掷骰、critical 不触发、日志/伤害/伤口一致；固定策略两处边界（不把可被 −1 的 normal 骰当作必然击倒 / NURGLE 防守方不把敌方 normal 误判为必须格挡的致命骰），无 Mark 对照组保持旧策略；
  - 同种子（`nurgle-repro-23`）两次 `stateDiceRoller` 结果一致，`rng.drawn = 7`（2 攻击骰 + 3 防御骰 + 2 枚 Disgusting Vigour 掷骰）。
- 兼容与验收：旧状态/开放对战字段与哈希不变；冻结旧回放 133 步终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变；`pnpm typecheck`、`pnpm test`（69 文件 730 项）、`pnpm build` 通过。

## 62. M9 打磨切片：Infernal Pact + Mutability 的 WARRIOR Mark 锁（Stage 57，已实现）

依据：`[LG] p.3, p.11` WARRIOR 数据卡规则（含勘误）Infernal Pact 原文：「Once per battle, when a friendly LEGIONARY WARRIOR operative is activated, you can use this rule. If you do, change that operative's Marks of Chaos keyword.」；`[LG] p.7, p.11` Mutability and Change 第二句：「If it's a WARRIOR operative, that operative's Marks of Chaos keyword cannot be changed during this turning point (see Infernal Pact additional rule).」。本阶段补齐 §59.3 挂起的 Mutability WARRIOR 条款（数据标签由 `warrior_marks_of_chaos_lock_pending_s5` 替换为 `warrior_marks_of_chaos_lock_this_tp`），并接入 Infernal Pact；不新增规则数值来源。

### 62.1 规则原文与口径

- **Infernal Pact 归属**：WARRIOR 数据卡规则（`src/data/legionaries.ts` 的 `warrior.abilities` 已含 `infernal_pact`），不是 ploy；0AP / 0CP，不扣 CP、不写 CP 流水；`ActionSpec` 携带 `mark` 供回放重建。
- **触发窗口**：Firefight 子阶段、当前激活的正是该干员、`activationStarted && activationState === "ready" && order !== null`、非 `counteracting`、无 `guardWindow` / `pendingMove`、且尚未执行任何动作（`actionsUsed.size === 0 && aplSpent === 0 && weaponsUsed.length === 0`）——即 `setOrder` 选定 order 后、第一个动作前，与 Mutability 的「when ... is activated」同一窗口口径。
- **关键词要求**：该干员 `keywords` 同时含 `LEGIONARY` 与 `WARRIOR`（Angels of Death 的 WARRIOR 无 LEGIONARY，不适用）；且须已部署。
- **Mark 要求**：目标 `mark` 必须是 `MARK_OF_CHAOS_KEYWORDS` 五者之一，且不同于当前 `markOfChaos(op)`；同 Mark 被拒；当前无 Mark 的异常状态允许追加（正常军表必有一个 Mark）。
- **每队每场一次**：`GameState.infernalPactUsed?: Record<TeamId, boolean>` 只在某队首次使用时写入，写时覆盖本局所有阵营 key；不随 TP 清除；对方阵营仍可使用自己的那一次。
- **效果**：把该干员 `keywords` 中所有 Mark 关键词替换为单一新 Mark（保留其余关键词顺序与首个 Mark 的位置；异常多 Mark 时其余旧 Mark 删除）；替换后 `markOfChaos` 与 Marks of Chaos 被动（`markAttackWeapon` / `markMoveBonusIn`）立即按新 Mark 生效。
- **不是干员动作**：`infernal_pact` 不在 `OPERATIVE_ACTIONS`，不写 `actionsUsed` / `aplSpent` / `weaponsUsed`，不计入重复动作限次与 Astartes 计数；`payCost` 仅处理 0AP/0CP。
- **Mutability 的 WARRIOR 锁**：`firefight_ploy("mutability_and_change")` 结算时若当前激活干员关键词含 `WARRIOR`，写 `Operative.marksLockedThisTp = true`；该干员在本 TP 内使用 Infernal Pact 会被拒绝。锁只作用于被使用 Mutability 的那一名干员；在新 TP 开始（`enterTurningPoint`）、Ready step（`chooseInitiative`）、`game_end`（`endTurningPoint`）仅键存在时清除；激活结束（`endActivation`）与开始新激活（`setOrder`）不清理，因为规则持续「本 TP」而非「本次激活」。非 WARRIOR 使用 Mutability 不写该键。
- **两条规则的互斥**：同一 WARRIOR 的激活开始窗口内，先使用 Mutability（要求 TZEENTCH）则 Mark 被锁、Infernal Pact 被拒；先使用 Infernal Pact 改成非 TZEENTCH 则 Mutability 不再满足关键词。两条都逆序可验证。
- **可选字段**：`infernalPactUsed` 与 `marksLockedThisTp` 只在有内容时写入；旧状态/旧快照/开放对战不含这些键，状态哈希不变。

### 62.2 实现（`types.ts`、`actions.ts`、`engine.ts`、`actionSpec.ts`、`snapshot.ts`、`data/ploys.ts`、`ui/engineBridge.ts`、`ui/viewModel.ts`、`ai/observation.ts`、`ai/utility.ts`）

- 状态与动作参数（`src/engine/types.ts`）：`ACTION_KINDS` 新增 `infernal_pact`；`ActionSpec` 新增 `{ id, kind: "infernal_pact", actorId, mark }`；`GameState.infernalPactUsed?: Record<TeamId, boolean>`；`Operative.marksLockedThisTp?: boolean`。
- 动作（`src/engine/actions.ts`）：新增 `infernalPact(actorId, mark, id?)` 工厂（默认 id `rule:infernalPact:<actorId>:<mark>`，0AP，`apply` 就地替换全部 Mark 关键词并写 `infernalPactUsed` 全队记录）；`firefightPloy("mutability_and_change").apply` 对 WARRIOR 写 `marksLockedThisTp = true`；`chooseInitiative` Ready step 清除 `marksLockedThisTp`。
- 引擎闸门（`src/engine/engine.ts`）：`activationGate` 的 `infernal_pact` 分支校验上文窗口、WARRIOR/LEGIONARY、首动作前、每队一次、Mutability 锁、Mark 白名单与同 Mark；`enterTurningPoint` 与 `endTurningPoint` 的 `game_end` 分支仅键存在时清除 `marksLockedThisTp`。`infernal_pact` 不列入 `OPERATIVE_ACTIONS` / `OBJECTIVE_CONTROL_ACTIONS`（不改变 APL contest，不是动作台账）。
- 动作参数与快照（`src/engine/actionSpec.ts`、`src/engine/snapshot.ts`）：`SPEC_KINDS`、`checkActionSpec`（`action.mark` 走 `MARK_OF_CHAOS_KEYWORDS` 白名单）、`actionFromSpec` 重建 `infernalPact`；`validateOperative` 校验 `marksLockedThisTp` 为 boolean；`validateState` 校验 `infernalPactUsed` 覆盖全队 key 且值为 boolean。
- 数据（`src/data/ploys.ts`）：`mutability_and_change.effects` 的挂起标签改为 `warrior_marks_of_chaos_lock_this_tp`；`unending_bloodshed` / `malignant_aura` 仍为 `implemented: false`、`effects: []`。
- 界面（`src/ui/engineBridge.ts`、`src/ui/viewModel.ts`）：`ployCandidates` 在 Firefight 子阶段为当前激活的 LEGIONARY WARRIOR（未用过且未锁）按其余 Mark 各生成一个 `infernal_pact` 候选，由引擎 `legalActions` 过滤；`describeAction` 输出「<干员> 使用 Infernal Pact：Mark → <MARK>」；`buildActionBar` 归入「通用动作」区，成本显示「免费」。
- AI（`src/ai/observation.ts`、`src/ai/utility.ts`）：`OperativeView` 己方视图条件带 `marksLockedThisTp?`，敌方视图不带且 `FORBIDDEN_ENEMY_KEYS` 列入该键；`KIND_PRIORITY` 与 `scoreAction` 补 `infernal_pact`（0CP 不产生 CP 惩罚）。AI 候选枚举器保持不生成 `infernal_pact`，旧 AI 对局与冻结回放不变。

### 62.3 测试（新增 `tests/m9InfernalPact.test.ts` 11 项；更新 `tests/m9PloysStage54.test.ts` 的 Mutability effects 断言；全量 70 文件 741 项）

- 数据与入口：WARRIOR 数据卡 `keywords` 含 LEGIONARY/WARRIOR、`abilities` 含 `infernal_pact`；Mutability effects 标签已替换。
- 合法使用：UI 候选按其余 4 个 Mark 生成且 `enumerateCandidates`（AI）不生成；提交后关键词就地替换、`infernalPactUsed` 全队记录、CP/CP 流水/AP/动作台账均不变、原状态与新可选键不污染；用后候选消失、重复提交被拒且哈希不变；`describeAction` 与 `buildActionBar` 文案/免费成本正确。
- 被动生效：TZEENTCH → KHORNE 后近战 Severe / 远程不再 Severe；→ SLAANESH 后 Move +1；异常多 Mark 时只保留单个新 Mark 且其余关键词顺序不变；同首个 Mark 拒绝。
- 每队每场一次：Alpha 用后 Alpha 其他 WARRIOR 被拒，Beta 仍可用；`infernalPactUsed` 跨 TP 保留。
- 拒绝矩阵：0CP 仍可用；非 WARRIOR / 非 LEGIONARY、未激活 / 未选 order / expended、`actionsUsed` / `aplSpent` / `weaponsUsed` 非空、反制、guard 窗口、`pendingMove`、Strategy 子阶段、非当前激活者、已用、`marksLockedThisTp`、未部署、同 Mark、非 Mark 关键词（闸门与 ActionSpec 双重拒绝）均不扣成本不改哈希；先改 Mark 后 Mutability 被关键词拒绝。
- Mutability 锁：WARRIOR 写入锁并拒绝 Infernal Pact（非 WARRIOR 不写键）；锁只作用于该干员；`endActivation` / 新 `setOrder` 不清除，`enterTurningPoint(2)` / Ready step `chooseInitiative` / `game_end` 清除且仅删已有键。
- 快照/回放/AI：`checkActionSpec` 合法与非法 `mark`；`actionFromSpec`、快照导出导入、`replayGame` 往返哈希一致；非法 `marksLockedThisTp` 类型与 `infernalPactUsed` 缺阵营/非布尔/未知阵营被 `SnapshotError` 拒绝；旧状态无新键、哈希不变；AI 己方视图带锁、敌方不泄漏且手动注入被 `assertObservationSafe` 拦截；旧观测无键；效用 `infernal_pact` 0CP。
- 兼容与验收：旧状态/开放对战哈希不变；冻结旧回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变；`pnpm typecheck`、`pnpm test`（70 文件 741 项）、`pnpm build` 通过。

## 63. M9 打磨切片：Malignant Aura（Stage 58，已实现）

依据：`[LG] p.8` MALIGNANT AURA 原文：「Use this firefight ploy when a friendly LEGIONARY NURGLE operative is performing the Shoot action, when you select a valid target. Until the end of that action, whenever that friendly operative is shooting an enemy operative within 3" of it (i.e. including secondary targets, if any), that friendly operative's ranged weapons have the Piercing 1 weapon rule.」。本阶段只接入该原文效果，不引入新的规则数值来源。

### 63.1 规则口径与动作模型

- **Shoot 可选变体**：不生成独立的 `firefight_ploy("malignant_aura")`；该独立动作被引擎明确拒绝。实际入口为 `shoot(actorId, targetId, params, id, { malignantAura: true, ... })`，`ActionSpec` 的 `malignantAura?: true` 只在使用该变体时写入，`checkActionSpec` 拒绝 `false`、数字、字符串等其他形状，回放经 `actionFromSpec` 调同一工厂重建。
- **成本与记录**：变体除 Shoot 的 AP 外另付 `params.ployCostCp`（当前 1CP），`cpReason: "firefight_ploy"`；`activationGate` 与 `canExecute` 同口径校验，只有 `apply` 成功后才由 `payCost` 扣 CP、写 CP 流水。`apply` 同时把 `malignant_aura` 写入既有 `GameState.firefightPloysUsed`，首次使用才写全队键；每 TP 每方一次，沿用 Ready step / 新 TP 的既有清理。
- **触发前提**：Firefight 子阶段，当前 `activeOperativeId` 就是该干员，且同时含 `LEGIONARY` / `NURGLE`；无 `guardWindow` / `pendingMove`，本 TP 尚未使用且 CP 足够。正常激活与 **counteracting 中的 Shoot 均可**（反制仍只付 CP、不扣 AP）；on guard 打断窗口、Strategy 子阶段、非当前激活者、非 NURGLE、已用与 CP 不足均拒绝且不扣成本。
- **逐目标效果**：仅本次 Shoot 动作内，对每个敌方目标分别判断 `baseGap(attacker, target) <= 3"`；主目标与 Blast / Torrent 次要目标各自测距。主目标不在 3" 内不妨碍符合条件的次要目标获得效果，反之亦然。恰好 3" 生效，超过不生效。
- **武器规则处理**：符合条件时为该序列构造临时武器副本并追加 `{ type: "piercing", x: 1 }`，再复用 `implacableDefenceMods` 的规则扫描；因此目标方 Implacable 仍把 Piercing 1 转为 Piercing Crits 1（攻击方保有 critical 时才减防御骰）。与武器已有 Piercing 的叠加沿用该扫描器逐项累加的既有口径；原文没有另给本 ploy 的叠加例外。武器数据与干员状态不被永久修改；`ShootSequenceResult.malignantAura?: true` 仅在该序列实际施加时写入。

### 63.2 实现与界面

- `src/engine/types.ts` / `actionSpec.ts`：Shoot spec 增加可选 `malignantAura?: true`，校验、重建与回放元数据沿用既有 Action 单入口。
- `src/engine/actions.ts` / `engine.ts`：`ShootActionOptions` 增加 `malignantAura`；动作成本、CP 检查、每 TP 记录与结算透传；新增共用的 `malignantAuraTriggerError`，并在 `activationGate` 的正常激活/反制分支执行；`firefightPloyTriggerError` 对独立 Malignant Aura 返回明确拒绝。
- `src/engine/combat.ts`：`ShootSequenceOptions` / `ShootResolutionOptions` 增加光环选项；`resolveShoot` 把选项传给主目标与每个次要目标，`resolveShootSequence` 逐目标追加 Piercing 1 并走既有防御骰/Implacable 流程。
- `src/data/ploys.ts`：`malignant_aura` 标为 `implemented: true`，登记 `effects: ["nurgle_shoot_within_3_piercing_1"]`；`unending_bloodshed` 仍是唯一未接入的 Legionaries ploy。
- `src/ui/engineBridge.ts` / `viewModel.ts`：为当前激活/反制中的 LEGIONARY NURGLE 干员按「目标 × 远程武器」追加带光环 Shoot 候选，与普通 Shoot 并存；不再生成独立 Malignant Aura ploy。`describeAction` 追加由数据层经 `ployDisplayNameForSide` 派生的官方名，成本由动作与 `params` 派生为「1AP + 1CP」。AI `enumerateCandidates` 保持不生成该变体，旧 AI 对局顺序不变。

### 63.3 测试与验收（新增 `tests/m9MalignantAura.test.ts` 9 项；全量 71 文件 750 项）

- 数据、UI 双选项、官方名/成本、独立 ploy 拒绝、AI 不生成；合法提交扣 1CP、写 `firefight_ploy` 台账与 `firefightPloysUsed`、记 Shoot 的 AP/动作/武器台账，原状态不变。
- 关键词、非当前激活者、Strategy、guardWindow、pendingMove、CP 不足与每 TP 重复均拒绝且哈希不变；反制 Shoot 合法，扣 CP 但不扣 AP。
- `baseGap` 恰好 3" 与 3" 内减 1 防御骰，3.01" 不生效；Torrent 主目标在 3" 内、次要目标在 3" 外时分别结算；已有 Piercing 累加与 Implacable 的 Piercing Crits 交互均有骰池断言。
- ActionSpec 非法形状拒绝、旧 Shoot spec 不写新键；快照导出导入与整步 `replayGame` 哈希一致。更新既有 ploy 数据/占位数量断言（`m9Ploys*`、`m9PloysUi`）。
- `pnpm typecheck`、`pnpm test`（71 文件 750 项）、`pnpm build` 全部通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。


## 64. M9 打磨切片：Unending Bloodshed（Stage 59，已实现）

依据：`[LG] p.7` UNENDING BLOODSHED 原文：「Use this firefight ploy when a friendly LEGIONARY KHORNE operative is incapacitated while fighting or retaliating. You can strike the enemy operative in that sequence with one of your unresolved successes before it's removed from the killzone.」。本阶段只接入该原文效果，不引入新的规则数值来源；Legionaries 8 条 ploy 至此全部接入。

### 64.1 规则口径与响应窗口

- **真实中途响应窗口**：不生成预声明变体；Fight 结算中若有友方 LEGIONARY KHORNE 失能，则在移出战场前暂停并写入可选状态 `GameState.pendingUnendingBloodshed`。窗口保存公开的双方攻击骰、尚未结算的 normal / critical success 数、Shock 已用标记、Devastating 累计、Stun、累计 `FightStepLog`、双方承伤、原动作类型（`fight` / `hatchway_fight` / `on_guard_interrupt`）与收尾所需干员/阵营，失能者暂不移出战场。
- **打开条件**：仅当失能者同时含 `LEGIONARY` 与 `KHORNE`、该阵营本 TP 尚未用过 `unending_bloodshed`、CP 至少 1、且该失能者仍有未结算的 normal 或 critical success 时打开。任一条件不满足则不打开，按原规则立即移除失能者。只有实际 Fight 动作（正常激活 Fight、Hatchway Fight、on guard 免费 Fight）传入 `pauseForUnendingBloodshed: true`；直接调用 `resolveFight` 的既有单测/旧调用缺省保持一次性结算。
- **双方同时失能**：按 attacker → defender 顺序依次响应；一方使用或放弃后排除该干员，若另一方仍符合条件则保留失能者并继续打开下一窗口；全部响应结束才统一调用 `removeIncapacitated`。已响应过的失能者不会因 CP / 已用记录在 `apply` 之后才落账而重复打开同一窗口。
- **窗口内合法动作**：`activationGate` 仅放行窗口所属阵营的 `firefight_ploy("unending_bloodshed", { success })` 与 `skip_unending_bloodshed`；其他任何动作（含对方动作）均被拒绝且不改状态哈希。`success` 必须为 `"normal" | "critical"` 且该干员对应未结算成功数大于 0，缺省、非本窗口阵营、已用、CP 不足等均拒绝。独立于窗口使用或未带 `success` 一律拒绝。
- **成本与记录**：`firefight_ploy` 走既有成本口径——仅在 `apply` 成功执行反击后由 `payCost` 扣 `params.ployCostCp`（当前 1CP）、写 `cpReason: "firefight_ploy"` 台账并写入 `firefightPloysUsed`（每 TP 每方一次，新 TP / Ready step 清空）；放弃动作 `skip_unending_bloodshed` 为 0AP / 0CP，不写台账与已用记录。原 Fight 动作自身的 AP / 武器台账已在原动作 `commit` 时入账；响应步骤不重掷骰（`rngDraws = 0`）。
- **反击结算**：用所选的一枚未结算 success 执行一次 Strike：normal 取 `dmgNormal`、critical 取 `dmgCrit`（按既有 `fightWeaponDamage` / Marks 口径）；critical 反击且武器带 Shock 时沿用首次 Shock 口径（弃对方一枚 normal，无则 critical，已在之前步骤用过的 Shock 不重复触发）；目标为 LEGIONARY NURGLE 且 normal 伤害满足 Disgusting Vigour 条件时照常掷 1D6、5+ 该次 −1；伤害写入 `DamageObserver`、`damageToAttacker/Defender` 与追加的 strike 日志（含 `shockDiscard` / `disgustingVigour`）。响应本身不推进回合、不执行普通 Strike/Block 交替。
- **窗口关闭与收尾**：响应后先删除或保留下一窗口；全部关闭时由 `commit` 统一执行原 Fight 被延后的收尾：刷新目标控制权，然后按原动作类型继续——普通激活中 `counteracting` 则标 `counteractedThisTp` 并 `advanceTurn`，当前激活者已失能则 `advanceTurn`，否则按既有规则尝试打开 on guard 窗口；on guard 打断中若被打断的原激活干员已失能则 `advanceTurn`。窗口存在或本步刚关闭时，`commit` 不提前执行目标控制刷新/激活结束/守卫窗口收尾。`enterTurningPoint`、`endTurn`（`advanceTurn`）与 `endTurningPoint`（game_end）均仅在键存在时清除 `pendingUnendingBloodshed`，防止悬挂；旧状态不含该键、哈希不变。
- **快照与动作规格**：`firefight_ploy` 的 `ActionSpec` 新增条件可选 `success`（仅 `unending_bloodshed` 允许，其他 ploy 携带被 `checkActionSpec` 拒绝）；新增 `skip_unending_bloodshed` 动作类型与 spec；`actionFromSpec` 经同一工厂重建，回放/快照往返哈希一致。快照 `validateState` 校验 `pendingUnendingBloodshed` 的完整形状：动作类型、所引用干员存在且属于对应阵营、等待者必须为攻防之一且已失能（`woundsCurrent <= 0`）、`enemyId` 对应、四类成功数非负整数、AttackDice 形状、日志条目、可选打断元数据等。
- **数据**：`src/data/ploys.ts` 的 `unending_bloodshed` 标为 `implemented: true`，登记 `effects: ["khorne_incapacitated_fight_strike_before_removal"]`。

### 64.2 实现与界面

- `src/engine/types.ts` / `actionSpec.ts`：新增 `PendingUnendingBloodshedState` 与 `GameState.pendingUnendingBloodshed?`、`skip_unending_bloodshed` ActionKind、`firefight_ploy` 的 `success?`。
- `src/engine/combat.ts`：`resolveFight` 新增 `FightResolutionOptions`（`pauseForUnendingBloodshed` 与收尾元数据），新增 `openUnendingBloodshedResponse` / `settleUnendingBloodshed`；`FightResult` 在暂停时为 `incapacitated: []`，窗口关闭时才移除失能者。
- `src/engine/actions.ts` / `engine.ts`：`applyFightWeapons` 透传暂停选项与 on guard 被打断干员；`firefightPloy` 校验并执行 Unending Bloodshed，新增 `skipUnendingBloodshed` 工厂；`firefightPloyTriggerError` 增加窗口/成功骰校验；`activationGate` 在窗口存在时独占放行本窗口响应；`commit` 增加 `finishUnendingBloodshedResponse` 并延后收尾；`OBJECTIVE_CONTROL_ACTIONS` 纳入 `skip_unending_bloodshed`。
- `src/engine/snapshot.ts`：新可选字段校验与往返。
- `src/data/ploys.ts`：`implemented: true` 与 effects 标签。
- `src/ui/engineBridge.ts` / `viewModel.ts`：窗口期间 `ployCandidates` 按可用未结算成功数生成 normal / critical 的 `firefight_ploy` 候选（不生成独立占位），普通候选枚举产生放弃动作；`describeAction` 输出「使用火拼诡计：UNENDING BLOODSHED（用 normal success 反击）」与「放弃 Unending Bloodshed 失能前反击」；`buildPhaseIndicator` 显示窗口说明与剩余成功数，`buildActionBar` 归入诡计区、提示「失能前响应」并聚焦失能干员。
- `src/ai/candidates.ts` / `driver.ts` / `utility.ts`：窗口期间 `enumerateCandidates` 只生成确定性的 `skip_unending_bloodshed`（AI 不主动花费 CP，人类经 UI / 动作入口使用），`fallbackAction` 同样优先放弃窗口，`KIND_PRIORITY` 补该项；旧 AI 对局与冻结回放不变。

### 64.3 测试与验收（新增 `tests/m9UnendingBloodshed.test.ts` 10 项 + `tests/m9UnendingBloodshedUi.test.tsx` 2 项；全量 73 文件 762 项）

- 数据与暂停：数据已接入；Fight 使 KHORNE 失能时暂停在移出战场前，不预扣 CP，保留日志与未结算成功；使用正常/关键成功扣 1CP、记台账与每 TP 记录并移除失能者；放弃 0CP、不写记录并交接。
- 拒绝路径：独立使用、缺 `success`、错误 success、非窗口阵营、重复使用、无 CP 已用、非 KHORNE 或无未结算成功均不打开/拒绝且哈希不变；错误类型 ActionSpec 被拒。
- 结算交互：critical + Shock 弃对方成功；normal 对 NURGLE 目标触发 Disgusting Vigour 减伤；反制与 on guard 中失能仍等响应结束再收尾；双 KHORNE 依次响应后才移除。
- 规格/快照/AI/重放：`success` 仅 Unending 可用并可重建；AI 窗口中只确定性放弃；完整 Fight 提交进入窗口、响应步与快照导出导入、整段 `replayGame` 哈希一致；旧状态与冻结旧回放（133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`）保持不变。
- UI（jsdom）：窗口提供 normal success 按钮与免费放弃按钮；点击 ploy 按钮扣 1CP、写 `firefightPloysUsed`/台账并移除失能者；点击放弃不扣 CP、不写已用记录并完成交接。
- 同步更新既有 ploy 数据/占位断言（`m9Ploys*`、`m9PloysUi`）；`tests/repro.test.ts` 的 1000 次可复现重任务显式给 20s 超时，避免全量并行 worker 下的调度抖动误报（测试口径不变）。
- `pnpm typecheck`、`pnpm test`（73 文件 762 项）、`pnpm build` 全部通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 65. M9 打磨切片：Angels of Death ploys 数据 + Shock Assault（Stage 60，已实现）

**前置资料核查（S3 首张任务地图暂缓）**：渲染核对 `data/sources/official/missions/approved_ops_2026.pdf`（12 页）：p.10–12 的 6 张 MISSION MAP 全部是 Killzone: Hivesprawl，仅以图片 + 1″ 网格与字母标记给出，无可文本抽取的坐标；Hivesprawl 的 Electrified / Obscuring / Manufactorum Ruin / Vantage 等特殊地形尚未在引擎建模。按「不编造坐标」纪律不注册近似生产任务，S3 任务模式开局与首张地图延后至取得可复核坐标数据后；Stage 60 转为已具备本地官方来源（[AOD] p.6–7）的 Angels of Death ploys 首批。

依据：`[AOD] p.7` SHOCK ASSAULT 原文：「Use this firefight ploy when a friendly ANGEL OF DEATH operative is performing the Fight action during an activation in which it performed the Charge action, at the start of the Resolve Attack Dice step. Until the end of that action: • Its melee weapon has the Shock weapon rule. • The first time you strike during that sequence, inflict 1 additional damage (to a maximum of 7).」。本阶段只接入该原文效果以及 [AOD] p.6–7 的 ploy 数据登记，不引入新的规则数值来源。

### 65.1 数据登记（[AOD] p.6–7）

- `src/data/ploys.ts` 新增 `ANGEL_OF_DEATH_PLOYS`，按原文登记 8 条：Strategy 4 条（`combat_doctrine` COMBAT DOCTRINE、`and_they_shall_know_no_fear` AND THEY SHALL KNOW NO FEAR、`adaptive_tactics` ADAPTIVE TACTICS、`indomitus` INDOMITUS），Firefight 4 条（`adjust_doctrine` ADJUST DOCTRINE、`transhuman_physiology` TRANSHUMAN PHYSIOLOGY、`shock_assault` SHOCK ASSAULT、`wrath_of_vengeance` WRATH OF VENGEANCE）；`faction: "angels_of_death"`、`cpCost: 1`、来源 `[AOD] p.6` 或 `[AOD] p.7`。
- 仅 `shock_assault` 标 `implemented: true`、`effects: ["charged_activation_fight_shock_and_first_strike_plus_1_cap_7"]`；其余 7 条 `implemented: false`、`effects: []`，界面按既有 `ployDisplayName` 标注「（效果未接入）」，不伪造效果。
- `src/data/teams.ts` 将 `ANGEL_OF_DEATH_PLOYS` 挂到 `ANGELS_OF_DEATH_TEAM.ploys`；队伍定义校验与 `ploysForTeam` / `findTeamPloy` / `ployDisplayNameForSide` 自动生效。Legionaries 数据不变。

### 65.2 Shock Assault 规则口径与动作模型

- **Fight 可选变体**：不生成独立 `firefight_ploy("shock_assault")`（引擎明确拒绝）；入口为 `fight(actorId, targetId, params, id, { weaponId?, defenderWeaponId?, shockAssault: true })`。`ActionSpec` 的 fight 新增条件可选 `shockAssault?: true`，`checkActionSpec` 仅接受缺省或 `true`，`actionFromSpec` 经同一工厂重建。
- **触发条件**（`shockAssaultTriggerError`，`activationGate` 与 `canExecute` 共用）：Turning Point 的 Firefight 子阶段；无 `guardWindow` / `pendingMove` / 失能响应窗口；非 `counteracting`（必须是激活）；当前 `activeOperativeId` 为该干员；关键词含 `ANGEL OF DEATH`；本次激活 `actionsUsed` 已含 `"charge"`；该阵营本 TP 未用过 `shock_assault`；CP 不少于 `params.ployCostCp`。任一不满足拒绝且不改状态哈希。
- **成本与记录**：成本为 Fight AP + `params.ployCostCp`（当前 1AP + 1CP），`cpReason: "firefight_ploy"`；`apply` 成功时把 `shock_assault` 写入 `firefightPloysUsed`（首次使用时写全队键），沿用每 TP 每方一次与新 TP / Ready step 清理。原 Charge 的 AP / `actionsUsed` 记录保留，Fight 正常记 AP、`actionsUsed`、`weaponsUsed`。
- **序列内效果**（`resolveFight` 的 `shockAssault` 选项）：为攻击方构造本序列临时近战武器副本，若原本无 Shock 则追加 Shock；不永久修改干员武器或状态。攻击方首次实际 Strike（normal 或 critical）在 `fightWeaponDamage` 基础上 +1、上限 7，随后失效；Block 或未实际 Strike 不消耗该加伤。Shock 只在该序列攻击方以 critical 实际 Strike 且尚未触发过时生效一次，弃防守方一枚 normal（无则 critical）；目标有 RESOLUTE 仍免疫 Shock。加伤后的伤害继续走既有 Disgusting Vigour、伤害观察者与 `FightStepLog` 口径；停在任何位置均不额外掷骰。
- **与 Unending Bloodshed 的交互**：Shock Assault 只作用于攻击方的本次 Fight 攻击序列；若途中因 LEGIONARY KHORNE 失能打开响应窗口，窗口结算按既有 `settleUnendingBloodshed` 执行，不重新开始序列。
- **界面**：`src/ui/engineBridge.ts` 的 `ployCandidates` 在 Firefight 子阶段为已 Charge 且未用过 Shock Assault 的当前激活 ANGEL OF DEATH 干员，按「control range 内敌方目标 × 攻击方近战武器 × 防守方近战武器」追加带 `shockAssault: true` 的 Fight 候选，与普通 Fight 并存；合法性与成本仍由引擎同一套闸门过滤。`describeAction` 在近战文案后追加「· SHOCK ASSAULT」，成本由 `actionCostText` 派生为「1AP + 1CP」。`ployCandidates` 不再为 `shock_assault` 生成独立占位。
- **AI**：`enumerateCandidates` 保持不生成 Shock Assault 变体（AI 不主动使用 ploy），旧 AI 对局顺序与结果不变；新增校验不改变旧快照字段。
- **兼容**：`firefightPloysUsed` 仅在首次实际使用时写入；未使用时旧状态与旧回放哈希不变；新 `ActionSpec` 字段仅在使用变体时写入。

### 65.3 实现与测试（新增 `tests/m9AodPloys.test.ts` 8 项 + `tests/m9AodPloysUi.test.tsx` 1 项；全量 75 文件 771 项）

- 实现文件：`src/data/ploys.ts`、`src/data/teams.ts`、`src/engine/types.ts`、`src/engine/actionSpec.ts`、`src/engine/actions.ts`、`src/engine/combat.ts`、`src/engine/engine.ts`、`src/ui/engineBridge.ts`、`src/ui/viewModel.ts`。
- 数据：AOD 8 条 ploy 的 id/kind/费用/来源/文本与仅 Shock Assault 已接入；Legionaries 8 条不回归。
- 合法与拒绝：Charge 后合法提交扣 1AP + 1CP、`firefight_ploy` 台账、`firefightPloysUsed` 与 `actionsUsed`；独立 ploy、未 Charge、非 AOD、反制、非当前激活、已用、CP 不足、guardWindow、pendingMove 全部拒绝且哈希不变；新 TP 清理 `firefightPloysUsed`。
- 效果：critical 首次 Strike +1 并触发 Shock 弃对方 normal；无变体对照保留对方反击；临界伤害 +1 封顶 7；Block 不消耗首次 Strike 加伤（随后 normal Strike 仍 +1）。
- 规格/AI/UI/快照：`shockAssault` ActionSpec 校验与重建、非法形状拒绝；AI 不生成变体；UI（`legalActionsFor` 与 jsdom ActionPanel）显示「1AP + 1CP」的 SHOCK ASSAULT 近战按钮，点击扣 CP 并写记录，独立占位不出现；快照导出导入与 `replayGame` 往返哈希一致，旧状态/旧 Fight spec 不含新键。
- 同步更新 `tests/m9Ploys.test.ts` 的 ploysForTeam 断言（AOD 8 条、未接入标注）。
- `pnpm typecheck`、`pnpm test`（75 文件 771 项）、`pnpm build` 全部通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 66. M9 打磨切片：Command Re-roll + Shoot 掷骰窗口（Stage 61A，已实现）

依据：`[LR] p.1` Command Re-roll：「Use this firefight ploy when you are rolling your attack or defence dice. You can re-roll one of your dice.」；核心规则（Wahapedia 二手转录，抓取日期 2026-12-22，与本地 Lite Rules 互证；需官方核心书最终复核）：掷骰总则与 Ploy 总则——任何骰子不得重掷超过一次、必须接受新结果、重掷发生在保留/弃置之前；除 Command Re-roll 外 firefight ploy 每 TP 每种一次；多名玩家都可重掷时从有 initiative 的一方开始交替；掷骰前自动保留的骰子（cover save / Accurate 等无骰面骰子）不能重掷。本阶段只接入该通用 ploy 与以免具「掷骰后响应窗口」为基础设施的 Shoot 两段窗口；不引入新的数值来源。

### 66.1 数据与状态/动作模型

- `src/data/ploys.ts` 新增通用数据 `COMMAND_RE_ROLL`（id `command_re_roll`、`faction: "universal"`、1CP、firefight、`[LR] p.1`、`implemented: true`、`effects: ["reroll_one_own_attack_or_defence_die"]`）与 `UNIVERSAL_PLOYS`；不挂在任何队伍的 `ploys` 列表上（不作为队伍占位，也不写入 `firefightPloysUsed`）。`src/ui/engineBridge.ts` 的 `ployDisplayName` 兼容通用表回落。
- `src/engine/types.ts` 新增可选状态 `GameState.pendingRollWindow?: PendingRollWindowState`（旧状态不含该键，哈希不变；与 `pendingUnendingBloodshed`、`pendingMove`、`guardWindow` 互斥，快照校验强制）。按 kind 区分：
  - `shoot_attack`：`attackPool`（`dice[]` 骰面/分类/`rerolled`、`accurate`、`hitStat`、`lethal`、`rolledValues`）、当前序列信息（attacker/target/weaponId/inCover/hitWorsen/malignantAura）、`remainingTargets`（后续次要目标队列与原 coverOverride）、`hotWorsen`（整次动作末尾 Hot 修正，开窗时锁定）、收尾元数据（actionKind/actionId/actorTeam/counteracting/interrupted*）与轮次字段（`turn`/`passed`）。
  - `shoot_defence`：在 shoot_attack 基础上保存 `attackResult`（攻击骰窗口关闭后的最终攻击骰结果）与 `defencePool`（`dice[]`、`coverNormals`、`coverCriticals`）；不含 cover 直接保留的骰子。
- 新增动作 `command_re_roll`（spec：`actorId`(阵营)、`pool: "attack" | "defence"`、`dieIndex`）与 `pass_command_reroll`（spec：`actorId`(阵营)）；均已纳入 `ActionKind`、`ActionSpec`、`checkActionSpec`、`actionFromSpec` 与快照/回放校验。`command_re_roll` 成本为 1CP（`cpReason: "command_re_roll"`，复用已预留的 `CP_REASONS`），`pass_command_reroll` 为 0AP/0CP。
- 合法性与门禁：窗口存在时 `activationGate` 仅放行窗口 `turn` 阵营的 `command_re_roll` / `pass_command_reroll`，其他动作（含对手动作、Unending、射击/近战等）一律拒绝且不改哈希；窗口不存在时两个窗口动作被拒。`command_re_roll.canExecute` 额外校验 CP、池存在、`pool` 与窗口类型/所属阵营匹配、`dieIndex` 界内、该骰未 `rerolled`；独立或错误参数一律拒绝。

### 66.2 掷骰池与 Shoot 分段结算

- `src/engine/combat.ts` 新增可序列化骰池基础设施：
  - `rollAttackDiceWithPool` / `attackResultFromPool`：原 `rollAttackDice` 改为调用前者；掷骰与自动重掷（Relentless → Ceaseless → Balanced，固定策略）在掷骰时完成并标 `rerolled`，Rending / Punishing / Severe 等「掷骰后转换」每次由 `attackResultFromPool` 从**原始骰面状态**重算（不原地改骰子状态，避免 CR 后重复转换）。
  - `rollDefenceDiceWithPool` / `defenceResultFromPool`：裸掷骰 + cover 直接保留骰（不进入骰池）进入池；Fickle Fates 第二段的「保有 critical 时将 fail 保留为 normal」按原文属于保留阶段，改在**防御骰窗口关闭后**由 `defenceResultFromPool` 计算（因此重掷掉唯一 fail 后不再触发转换）。原 `rollDefenceDice` / `rollAttackDice` 输出保持不变，旧直接调用方与测试不受影响。
- 暂停顺序：所有效果都移到「窗口关闭、骰面最终确定」之后：攻击骰窗口关闭后才执行 `applyDevastating` / `applyStun`；防御骰窗口关闭后才执行分配、Disgusting Vigour 掷骰、扣伤与 `removeIncapacitated`；Hot 仍在整次动作末尾只掷一次（使用开窗时锁定的 `hotWorsen`）。Accurate 与 cover 直接保留骰从一开始就不进入骰池，因此没有可重掷候选。
- Shoot 分段：`resolveShootWithRollWindows` 构建与原 `resolveShoot` 相同的主目标/Blast/Torrent 队列与 coverOverride；每个目标序列依次「掷攻击骰 →（可暂停攻击窗口）→ Devastating/Stun → 掷防御骰 →（可暂停防御窗口）→ 分配/伤害」；主目标与每个次要目标各自独立开窗，窗口关闭后按原顺序继续，已失能/移除的次要目标跳过。原 `resolveShoot` / `resolveShootSequence` 保持一次性结算供直接调用与旧测试使用。
- 开窗条件：仅在 `turning_point`/`firefight`、当前可行动方 CP ≥ `params.ployCostCp`、且其骰池至少有一颗未 `rerolled` 骰子时写入 `pendingRollWindow`；否则按原逻辑一次性结算（因此 CP=0 等旧路径状态与哈希不变）。Shoot 攻击窗口只服务攻击方、防御窗口只服务防守方。

### 66.3 CP/轮次、收尾与环境

- 同一窗口可对不同骰子多次使用；每枚骰只能重掷一次；每次 `command_re_roll` 由 `applyRollWindowReroll` 掷 1D6（消耗 1 个随机数）、按池重新分类（攻击骰用 `hitStat`/`lethal`；防御骰用目标 Save 与 HARDY 5+）并标 `rerolled`；攻击骰池的 `rolledValues` 追加新骰面。扣 1CP 由 `payCost` 记账（`cpReason: "command_re_roll"`），不写 `firefightPloysUsed`；`apply` 会先在克隆状态扣同一数值，以便窗口关闭后的继续结算（下一目标 / 防御骰）按真实剩余 CP 决定是否再次开窗——`payCost` 之后以原 `before.cp` 覆盖为同一数值并写台账，不重复扣。
- 轮次：Shoot 窗口只有一名骰子所有者；`pass` 即关闭；CP 用尽或无未重掷骰子时窗口在该响应动作内自动关闭并继续。窗口关闭时清除 `pendingRollWindow`，调用 `resumeRollWindow` 继续原结算；若继续结算再次开窗，新窗口写入状态并由本步 `commit` 保留。
- `commit`：窗口存在或刚关闭时延后目标控制刷新、激活结束/交接与 on guard 收尾（与 Unending 同一暂停模式）。关闭最后一道掷骰窗口且未打开新窗口/失能窗口时，由 `finishRollWindowAction` 按原动作元数据补做收尾：普通 shoot 走统一干员动作收尾（刷新 objective 控制、离 on guard、反制结束/失能交接/可能打开 on guard 窗口）；`on_guard_interrupt` 刷新 objective 控制并在被打断的原激活干员已失能时交接回合。原动作的 AP、武器台账、AOD/Malignant 等变体记录仍在原 `commit` 记一次。
- 与 Unending Bloodshed 衔接：掷骰窗口在 Strike 交替之前；窗口关闭后才进入 Strike，可能再打开失能前窗口；两者校验互斥。

### 66.4 界面、AI 与兼容

- `src/ui/engineBridge.ts`：`ployCandidates` 在窗口期间为 `turn` 阵营生成每枚未重掷骰子的 `command_re_roll` 候选；`pass_command_reroll` 候选由 `enumerateCandidates` 提供；`pendingTeam` 优先返回 `pendingRollWindow.turn`（以及 `pendingUnendingBloodshed.team`），保证单阵营 AI 接管与人类窗口响应不串台。
- `src/ui/viewModel.ts`：`describeAction` 输出「使用 Command Re-roll：重掷攻击骰/防御骰 #N（当前 X · 状态）」与「放弃 Command Re-roll」；阶段指示器与 Ploy 区提示显示掷骰响应窗口、骰面与 CP 口径；动作面板归入 Ploy 区，成本显示「1CP」/「免费」。
- AI：`enumerateCandidates` 在窗口期间只生成确定性 `pass_command_reroll`（AI 不主动花费 CP）；`fallbackAction` 同样优先 pass；`utility.ts` 补两项 `KIND_PRIORITY` 与 switch 分支。旧 AI 对局与冻结回放不变，AI 自演多出确定性 pass 步骤但可复现完赛。
- 兼容：新字段/新动作只在实际使用时写入；未触发窗口的状态哈希不变；仓库冻结旧回放 133 步不含 Shoot/Fight，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。旧格式（Stage 61 之前录制）含 Shoot/Fight 的回放没有窗口步骤，未做自动 pass 兼容，重放会被拒绝（仓库内无此类存档）。

### 66.5 测试与验收（Stage 61A 部分）

- 新增 `tests/m9CommandReRoll.test.ts` 覆盖数据常量、ActionSpec、Shoot 攻击/防御窗口、精确 RNG 重掷（种子搜索）、更差结果接受、同一骰二次拒绝、多次使用/不写已用、非法矩阵、Accurate/cover 保留骰不进池、多目标 Blast 连续窗口与 CR 用尽不误开窗、快照往返与畸形拒绝、重放一致、AI 确定性 pass。
- 既有测试适配：新增 `tests/rollWindowHelpers.ts`（`commitSettled` / `commitSettledWithSteps`）用于自动 pass 掷骰窗口；受影响的 14 个既有测试文件改为经 helper 提交，个别重放/伤害统计/`apply` 语义测试改为收集完整步骤或显式关闭窗口（CP=0）。冻结旧回放相关断言未改。
- 验收：`pnpm typecheck`、`pnpm test`、`pnpm build` 通过（最终计数见 §67.4 / PROGRESS）。

## 67. M9 打磨切片：Fight 掷骰窗口与 Command Re-roll 全路径（Stage 61B，已实现）

依据同上（`[LR] p.1` + 核心规则掷骰/重掷口径）。本阶段把 Stage 61A 的通用窗口扩展到 Fight 双方攻击骰，并完成 Hatchway Fight / on guard 打断 / 反制中的全路径衔接。

### 67.1 Fight 分段与开窗

- `src/engine/combat.ts` 将原 `resolveFight` 拆为 `rollFightPools`（按原顺序掷攻/防双方攻击骰并保留骰池；`defenderCannotRetaliate` 时防守方不掷骰、池为空）与 `resolveFightFromAttackDice`（从最终攻击骰结果继续 Devastating/Stun、Strike/Block 交替、Unending 暂停/移除）；原 `resolveFight` 组合两者保持一次性结算，输出不变。
- 新入口 `resolveFightWithRollWindows`：掷完双方攻击骰后，若任一可行动方 CP ≥ `params.ployCostCp` 且其骰池有未 `rerolled` 骰子，则在 Firefight 子阶段写入 `pendingRollWindow`（kind `fight_attack`，保存双方攻击骰池、武器 id、`shockAssault`、`defenderCannotRetaliate`、原动作元数据与 interrupted 信息），否则直接继续结算。
- 起始方：双方都有资格时从 `state.initiative` 方开始；initiative 方无资格时从唯一有资格的一方开始（若双方都无资格则不开窗）。`defenderCannotRetaliate` 且其无 CP/无骰时防守方不参与窗口。

### 67.2 交替响应与继续结算

- Fight 窗口内双方只能重掷自己的攻击骰（`pool` 固定 `"attack"`，`actorId` 决定攻击方/防守方骰池）。`command_re_roll` 后清空连续 pass 并优先把行动权交给另一方（仍合格时）；`pass_command_reroll` 记录本方 pass，当所有仍有资格的阵营（CP 足够且尚有未重掷骰）都已连续 pass 时关闭窗口。每枚骰只能重掷一次；CP 用尽后无资格方自动被排除，剩余合格方 pass 即关闭。`apply` 内同样先扣 CP 再决定轮次/继续，避免继续结算误判。
- 窗口关闭后 `resumeRollWindow` 调 `resumeFightAttack`：由已重掷骰池 + 标记后的有效近战武器（含 Shock Assault 临时 Shock、Marks、Berserker 等既有口径）重算双方 `AttackDiceResult`（Devastating/Stun 此时才生效），再调 `resolveFightFromAttackDice` 继续 Strike/Block 交替，并按既有 `pauseForUnendingBloodshed: true` 在失能时打开 Unending Bloodshed 窗口。若继续结算打开 Unending 窗口，本步 `commit` 因 `pendingUnendingBloodshed !== undefined` 延后收尾，由后续 Unending 响应关闭时按既有 `finishUnendingBloodshedResponse` 接续。
- 动作路径：`shoot`、`onGuardInterrupt`(shoot) 改用 `resolveShootWithRollWindows`；`fight`、`hatchwayFight`、`onGuardInterrupt`(fight/hatchway_fight) 通过 `applyFightWeapons` 传 `FightApplyMeta`（actionKind/actorId/actorTeam/counteracting/interrupted*）改用 `resolveFightWithRollWindows`。`onGuardInterrupt` 在窗口存在时不在 `apply` 内提前交接回合；窗口关闭后 `finishRollWindowAction` 补做 objective 刷新与被打断激活失能交接。反制中的 Shoot/Fight 在窗口关闭后仍按原收尾设置 `counteractedThisTp` 并交接回合。
- 与 Unending Bloodshed 互斥：两者不会同时存在（快照校验与动作闸门保证）；Fight 先经过掷骰窗口，关闭后才进入 Strike 交替并可能打开失能前窗口。

### 67.3 界面、AI、快照与回放

- 窗口候选/文案/阶段提示对 `fight_attack` 同样生效（`turn` 方的攻击骰池；重掷按钮含当前骰面与分类；放弃按钮）；`pendingTeam` 返回窗口 `turn`，保证 AI 单阵营接管不替人类阵营 pass。
- AI 在双方任一方窗口期间仍只生成当前 `turn` 的确定性 `pass_command_reroll`，AI 自演按 initiative 方先 pass、另一方 pass 后关闭，可复现完赛；不主动花费 CP。
- 快照 `validateState` 校验 `pendingRollWindow` 形状、枚举/阵营/骰面/骰池/剩余目标/互相引用与窗口类型一致性；中途快照导出导入与 `replayGame` 逐步重放哈希一致；畸形窗口（骰面越界、未知阵营、非法 kind/pool 等）被拒绝。
- 回归：既有 14 个受影响测试改为 helper 自动 pass；Fight 中途快照/重放测试改为记录完整窗口步骤；冻结旧回放 133 步哈希不变。

### 67.4 测试与验收（Stage 61 合计）

- 新增 `tests/m9CommandReRoll.test.ts`（21 项）与 `tests/m9CommandReRollUi.test.tsx`（3 项 jsdom）；新增测试辅助 `tests/rollWindowHelpers.ts`。
- `pnpm typecheck` 通过；`pnpm test` **77 文件 / 795 项全部通过**；`pnpm build` 通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 68. M9 打磨切片：Angels of Death AND THEY SHALL KNOW NO FEAR（Stage 62，已实现）

依据：`[AOD] p.6` AND THEY SHALL KNOW NO FEAR 原文：「You can ignore any changes to the stats of friendly ANGEL OF DEATH operatives from being injured (including their weapons' stats).」；Injured 定义 `[LR] p.2`：剩余伤口少于起始值一半时，Move −2″、武器 Hit +1（变差 1）。不引入新的数值来源。

### 68.1 规则口径

- **Strategy ploy 框架**：1CP，在 Strategy phase 的 gambit 轮次由 `strategic_gambit` 选择；`gambitsUsed` 记录本 TP 每方每种一次，`enterTurningPoint` 清空；与既有 Legionaries Strategy ploy 同一套记录与 CP 台账（`cpReason: "strategic_gambit"`）。效果持续到本 TP 结束（由 `gambitsUsed` 生命周期决定，不写额外状态字段）。
- **生效范围**：`aodIgnoresInjured(state, op)` 要求 `op.keywords` 含 `ANGEL OF DEATH` 及该方 `gambitsUsed` 含 `and_they_shall_know_no_fear`；`ignoresInjuredStats` 合并 IMPLACABLE 与本题 ploy。忽略 Injured 带来的全部属性变化：
  - Move：`effectiveMoveIn` 不再扣 `params.injured.movePenaltyIn`（-2″）；其余来源（任务每 TP 修正、Mark、SLAANESH +1″）照常叠加；
  - Hit：`effectiveHitStat` 不再加 `params.injured.hitPenalty`（含 Shoot / Fight / Hot / Overwatch 等所有走该函数的路径）；Fight assist 与额外修正照常；
  - 不与 QUICKSILVER SPEED 的非叠加口径冲突：`quicksilverShootWorsen` 与 `rollFightPools` 的「已 Injured 则不再额外变差」改为「实际承受 Injured 惩罚时」才不叠加——无视 Injured 的一方仍可被 QUICKSILVER 变差 1。
- **不涉及**：非 Injured 来源的属性修正（Stun、APL 减少、任务修正等）；敌方或未使用该 ploy 的 AOD 干员照常承受 Injured。

### 68.2 实现与界面/AI

- `src/data/ploys.ts`：`and_they_shall_know_no_fear` 置 `implemented: true`、`effects: ["aod_ignore_injured_stat_changes"]`。
- `src/engine/ploys.ts`：新增 `aodIgnoresInjured` 与 `ignoresInjuredStats`；`src/engine/actions.ts`（`effectiveMoveIn`）、`src/engine/weapons.ts`（`effectiveHitStat`）、`src/engine/combat.ts`（QUICKSILVER 两处非叠加判定）改用合并判定。
- `src/ui/engineBridge.ts`：`ployCandidates` 跳过 `implemented: false` 的 ploy（Strategy 与 Firefight 两分支），未接入效果不再作为可选动作出现；已接入项描述/成本沿用既有 `ployDisplayName` / `describeAction` / `actionCostText`。`and_they_shall_know_no_fear` 描述为「Alpha 使用战略诡计：AND THEY SHALL KNOW NO FEAR」，成本「1CP」。
- AI：`src/ai/observation.ts` 在 `observe` 时为每个干员计算 `ignoresInjured`，仅在生效时写入视图（`OperativeView`/`EnemyView` 可选字段；旧观测无该键、哈希不变）；`src/ai/utility.ts` 的 `CombatantView.ignoresInjured` 使 `isInjuredView` 返回 false，Hit 期望与引擎同口径。AI 候选枚举仍不生成 `strategic_gambit`（AI 不主动使用 Strategy ploy），旧 AI 对局不变。
- 兼容：不新增 `GameState` 字段；旧状态、旧快照、旧回放与冻结 133 步回放哈希不变。

### 68.3 测试与验收（新增 `tests/m9AodNoFear.test.ts` 6 项；全量 78 文件 801 项）

- 数据/候选：`implemented`、effects、`ployDisplayName`；AOD Strategy gambit 候选只含已接入的 `and_they_shall_know_no_fear`（`combat_doctrine` / `adaptive_tactics` 未接入不出现），成本 1CP、描述含名称。
- 使用：`strategicGambit` 提交扣 1CP、写 `strategic_gambit` 台账与 `gambitsUsed`、交换 `activeTeam`；同 TP 重复使用被拒且哈希不变。
- 效果：Injured AOD 使用后 Move 4→6、Hit 4→3（`effectiveHitStat` 与 `rollAttackDice` 的 `hitStat`）；未传 state 保持旧值；敌方 LEGIONARY 与未使用 ploy 的敌方 AOD 仍受罚；进入下一 TP `gambitsUsed` 清空后惩罚恢复。
- AI：`observe` 仅给生效干员标 `ignoresInjured`；`attackExpectation` 的 normal 期望提升到与健康干员一致。
- 快照/重放：提交后导出导入哈希一致、`replayGame` 一致；新夹具不含 `ignoresInjured`。
- 同步更新 `tests/m9AodPloys.test.ts` 的 AOD `implemented` 列表断言（加入 `and_they_shall_know_no_fear`）。
- `pnpm typecheck`、`pnpm test`（78 文件 801 项）、`pnpm build` 全部通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 69. M9 打磨切片：Angels of Death INDOMITUS + TRANSHUMAN PHYSIOLOGY（Stage 63，已实现）

依据（本地官方 PDF）：`[AOD] p.6` INDOMITUS 原文（**Strategy ploy** 左栏）：「Whenever an operative is shooting a friendly ANGEL OF DEATH operative, if you roll two or more fails, you can discard one of them to retain another as a normal success instead.」；`[AOD] p.7` TRANSHUMAN PHYSIOLOGY 原文（**Firefight ploy** 右栏）：「Use this firefight ploy when an operative is shooting a friendly ANGEL OF DEATH operative, in the Roll Defence Dice step. You can retain one of your normal successes as a critical success instead.」。**与 PLAN.md 的差异**：PLAN 把两条都列为防御窗口 Firefight 反应；核对 PDF 双栏后确认 INDOMITUS 属 **Strategy ploy**（在 Strategy phase gambit 轮次使用、持续本 TP），因此按 PDF 实现：INDOMITUS 走 `strategic_gambit` + 防御结算自动转换，TRANSHUMAN PHYSIOLOGY 走 Stage 61 防御骰响应窗口的 `firefight_ploy`。

### 69.1 INDOMITUS（Strategy，[AOD] p.6）

- 数据：`src/data/ploys.ts` 的 `indomitus`（`kind: "strategy"`）置 `implemented: true`、`effects: ["defence_fails_ge_2_retain_one_fail_as_normal"]`；通过既有 `strategic_gambit` 候选出现（`gambitsUsed` 每 TP 每方一次，1CP，`cpReason: "strategic_gambit"`）。
- 效果：`src/engine/ploys.ts` 新增 `aodIndomitusRetain(state, target)`（目标关键词含 `ANGEL OF DEATH` 且其阵营本 TP `gambitsUsed` 含 `indomitus`）。在 `defenceResultFromPool` 的保留阶段（重掷完成、Fickle Fates 之前）结算：按骰池分类统计后若 `fails >= 2`，则 `fails -= 1; normals += 1`（弃 1 枚 fail，把另 1 枚保留为 normal success；cover 自动保留的骰子不计入「掷出 fail」）。按既有「can」自动生效口径（与 Fickle Fates 一致），不消耗额外次数。

### 69.2 TRANSHUMAN PHYSIOLOGY（Firefight，[AOD] p.7）

- 数据：`transhuman_physiology` 置 `implemented: true`、`effects: ["defence_convert_one_normal_to_critical"]`。
- 响应窗口：复用 `pendingRollWindow`（`kind: "shoot_defence"`），不新增状态类型。窗口开放条件扩展为 `shootDefenceWindowCanOpen`：防守方 CP ≥ `params.ployCostCp` 且（有未重掷骰子可 CR，或防守干员为 AOD、本 TP 未用该 ploy 且池中有 normal success）。`eligibleRollWindowTeams` 对 `shoot_defence` 同口径判断是否继续开窗（CR 可用 **或** TRANSHUMAN 仍可用）。
- 动作：`firefight_ploy("transhuman_physiology")`；`firefightPloyTriggerError` 校验：Firefight 子阶段、当前处于 `shoot_defence` 响应窗口、`window.defenderTeam === 队伍`、目标干员为 `ANGEL OF DEATH`、本 TP 未用（`firefightPloysUsed`）、至少 1 枚 normal success（含掩体自动保留的 normal；**口径待官方 FAQ**，见下）。独立于窗口或错误阵营/条件均拒绝且哈希不变。成本 1CP（`cpReason: "firefight_ploy"`），使用后写 `firefightPloysUsed`（每 TP 每方一次）。
- 转换：`applyTranshumanDefenceConversion`：优先消耗 `coverNormals`（−1）并 +1 `coverCriticals`；否则取池中第一枚 `state === "normal"` 的骰子改为 `critical` 并标 `converted: true`（`RollWindowDie.converted?`，可选字段，仅使用时写入）。`defenceResultFromPool` 对 `converted` 骰子直接读取其 `state`；`applyRollWindowReroll`、窗口候选生成与 `commandReRoll.canExecute` 均排除 `converted` 骰（已保留的骰子不能再被重掷）。
- 窗口续行：与 `command_re_roll` 同口径，`firefight_ploy.apply` 在转换后先从克隆状态扣除 CP，再按 `eligibleRollWindowTeams` 判断继续开窗或删除窗口并 `resumeRollWindow`；`payCost` 以同一数值覆盖并写 `firefight_ploy` 台账（不重复扣）。
- 口径（显式标注，待官方 FAQ）：`normal success` 同时包含掷出的成功骰与掩体自动保留的 normal success（规则文字为 “retain one of your normal successes… instead”，且仅禁止重掷自动保留骰）；若官方将来限定仅限掷出骰，可在 `applyTranshumanDefenceConversion` 单点收紧。被转换的骰子视为已保留，不再可被 Command Re-roll 重掷。
- 界面：`engineBridge.ployCandidates` 在 `shoot_defence` 窗口为防守方 AOD 追加 `firefight_ploy("transhuman_physiology")` 候选；CR 候选排除 `converted` 骰；`describeAction` 走既有 firefight_ploy 文案（官方名）、成本 1CP。AI 窗口期仍只生成确定性 `pass_command_reroll`。
- 快照：`validateRollWindowDiceListAt` 校验可选 `converted` 布尔值。

### 69.3 测试与验收（新增 `tests/m9AodDefencePloys.test.ts` 7 项 + `tests/m9AodDefencePloysUi.test.tsx` 1 项；全量 80 文件 809 项）

- 数据：两条均 `implemented`、effects 与显示名正确；INDOMITUS 为 strategy、TRANSHUMAN 为 firefight。
- INDOMITUS：Strategy gambit 候选与提交（扣 CP、写 gambitsUsed）；`defenceResultFromPool` 在 2 fail 时 normals 2→3、fails 2→1；1 fail 不变；非 AOD 不生效；敌方使用不影响；`resolveShoot` 完整流程（2 命中 vs 3 防守 fail）：未用受 6 伤、使用后 3 伤。
- TRANSHUMAN：种子搜索到防御窗口并验证候选/提交（扣 1CP、`firefight_ploy` 台账、`firefightPloysUsed`、骰子 `converted`、二次使用拒绝、`converted` 骰不出现在 CR 候选且 CR 提交被拒、pass 关闭并完成结算）；掩体 normal 转换（`coverNormals`−1/`coverCriticals`+1）；拒绝矩阵（非 AOD、无 normal、已用、无 CP、非窗口、错误阵营，均哈希不变）；窗口中途快照往返、逐步 `replayGame` 一致、畸形 `converted` 被拒。
- UI（jsdom）：防御骰窗口显示 1CP 的 TRANSHUMAN PHYSIOLOGY 按钮，点击后扣 CP、写 `firefightPloysUsed`、转换骰子。
- 同步更新 `tests/m9AodPloys.test.ts` 的 implemented 列表与 `tests/m9AodNoFear.test.ts` 的 AOD Strategy 候选期望（追加 `indomitus`）。
- `pnpm typecheck`、`pnpm test`（80 文件 809 项）、`pnpm build` 通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 70. M9 打磨切片：Angels of Death COMBAT DOCTRINE / ADJUST DOCTRINE / ADAPTIVE TACTICS（Stage 64，已实现）

依据：`[AOD] p.6` 左栏三条 ploy 原文：
- COMBAT DOCTRINE（Strategy，1CP）：「Select one COMBAT DOCTRINE from those presented below. Whenever a friendly ANGEL OF DEATH operative is X, its weapons have the Balanced weapon rule. X is the COMBAT DOCTRINE you selected. • Devastator Doctrine: Shooting an operative more than 6\" from it. • Tactical Doctrine: Shooting an operative within 6\" of it. • Assault Doctrine: Fighting or retaliating.」
- ADJUST DOCTRINE（Firefight，1CP）：「Use this firefight ploy during a friendly ANGEL OF DEATH operative's activation, before or after it performs an action. If you've used the Combat Doctrine strategy ploy during this turning point, change the COMBAT DOCTRINE you selected.」
- ADAPTIVE TACTICS（Strategy，1CP）：「Change your secondary CHAPTER TACTIC. Note this ploy only lasts until the end of the turning point, at which point your original secondary CHAPTER TACTIC returns.」

### 70.1 状态与动作模型

- `src/engine/types.ts`：新增 `COMBAT_DOCTRINE_IDS = ["devastator","tactical","assault"]`、`CombatDoctrineId`、`AdaptiveTacticSwap`；`GameState` 新增可选 `combatDoctrine?: Record<TeamId, CombatDoctrineId>` 与 `adaptiveTactics?: Record<TeamId, { from, to }>`（旧状态不含键，哈希不变）。
- `ActionSpec`：`strategic_gambit` 新增条件可选 `doctrine?: CombatDoctrineId`（仅 `combat_doctrine` 可用）与 `tacticFrom?/tacticTo?`（仅 `adaptive_tactics` 可用，须成对且为合法 Chapter Tactic 且不相同）；`firefight_ploy` 新增条件可选 `doctrine?: CombatDoctrineId`（仅 `adjust_doctrine` 可用）。`checkActionSpec` / `actionFromSpec` 全接入；`strategicGambit` / `firefightPloy` 工厂支持选项对象并生成带后缀的动作 id。
- 行动效果：
  - `strategic_gambit("combat_doctrine", { doctrine })`：写 `gambitsUsed`（每 TP 每方一次）、`combatDoctrine[team] = doctrine`；缺 Doctrine 被闸门/canExecute 拒绝。
  - `strategic_gambit("adaptive_tactics", { tacticFrom, tacticTo })`：`adaptiveTacticsError` 校验（from 为队伍 AOD 干员当前拥有且其战规数 ≥ 2 的项——即副战规；to 为合法且未拥有的战规；双方 AOD 干员均有 from、均不含 to），通过后由 `applyAdaptiveTacticsSwap` 改写该阵营所有 AOD 干员的 `chapterTactics`（from → to，排序）并记录 `adaptiveTactics[team] = { from, to }`。
  - `firefight_ploy("adjust_doctrine", { doctrine })`：`firefightPloyTriggerError` 校验 Firefight 子阶段、非 guardWindow/pendingMove/counteracting、当前激活者为该阵营 AOD 干员、本 TP 已用 `combat_doctrine` 且 `combatDoctrine[team]` 存在、本 TP 未用过调整、doctrine 合法且不同于当前值；成功扣 1CP（`cpReason: "firefight_ploy"`）、写 `firefightPloysUsed` 并更新 `combatDoctrine[team]`。
- TP 结束（`enterTurningPoint`）：`revertAdaptiveTactics` 把 `adaptiveTactics` 记录的 `to` 还原为 `from`（排序）后删除该键；`combatDoctrine` 删除。旧状态无键时不改写。

### 70.2 Balanced 效果（[AOD] p.6）

- 统一临时副本追加 Balanced（`withBalancedRule`，不改武器数据、不改状态），只在本次攻击掷骰生效：
  - 射击（`doctrineAppliesToShoot`）：友方 AOD 干员 `Shoot` 时，Devastator 且 `baseGap > 6″`，或 Tactical 且 `baseGap <= 6″` → 本次远程武器副本追加 Balanced；接入 `shootEffectiveWeapons`（窗口/分段路径）与 `resolveShootSequence`（一次性路径）。
  - 近战（`doctrineAppliesToFight`）：Assault 且友方 AOD 干员作为攻击方 fighting 或防守方 retaliating 时，其近战武器副本追加 Balanced；接入 `rollFightPools`（一次与窗口路径共用的掷骰阶段）。
- 与其它规则：`fickleFatesAttackWeapon` 先结算（Balanced/Relentless 判定不受 Doctrine 影响）；Doctrine 追加在 Fickle Fates 之后且仅当武器尚无 Balanced；`markAttackWeapon`（Marks）在后照常。AI 不主动选择 Strategy/Firefight ploy，AI 效用未建模 Doctrine（与既有「AI 不主动用 ploy」口径一致，记录为已知简化）。

### 70.3 界面与快照

- `src/ui/engineBridge.ts`：`ployCandidates` 的 Strategy 分支为 `combat_doctrine` 生成三种 Doctrine 候选；为 `adaptive_tactics` 生成「当前可替换战规 × 未持有的其它合法战规」候选（缺副战规时不生成）；Firefight 分支为 `adjust_doctrine` 生成与当前 Doctrine 不同的候选。
- `src/ui/viewModel.ts`：`describeAction` 对 strategic_gambit 追加「（选择 Devastator Doctrine）」/「（副 Chapter Tactic：HARDY → MOBILE）」；对 adjust_doctrine 追加「（改选为 Tactical Doctrine）」；成本均为 1CP。
- `src/engine/snapshot.ts`：`validateState` 校验 `combatDoctrine`（键为已知阵营、值为三种 Doctrine 之一）与 `adaptiveTactics`（键为已知阵营、from/to 为合法且不同的 Chapter Tactic）；畸形快照被拒绝。

### 70.4 测试与验收（新增 `tests/m9AodDoctrines.test.ts` 8 项 + `tests/m9AodDoctrinesUi.test.tsx` 1 项；全量 82 文件 818 项）

- 数据：三条 ploy implemented；AOD Strategy 候选提供 3 种 Doctrine 变体与 12 条 adaptive 变体（成本/描述）；ActionSpec 校验与重建（缺/非法 doctrine、错误 ploy 携带 doctrine、adaptive 缺一参数/相同/非法战规均拒绝）。
- COMBAT DOCTRINE：提交扣 1CP、写台账与 `gambitsUsed`/`combatDoctrine`、交换行动方、重复拒绝、缺 Doctrine 拒绝且哈希不变。
- 效果：Devastator 远射（≥7″）获 Balanced（多 1 次失败重掷，`rolledValues` 5 颗）而近距离不生效、非 AOD 不生效；Tactical 近距离生效远距离不生效；Assault 攻击方 fighting 与防守方 retaliating 均获 Balanced（伤害/骰序断言 + 无 Doctrine 对照）。
- ADJUST DOCTRINE：合法改选扣 CP、写 `firefight_ploy` 台账/`firefightPloysUsed`、更新 `combatDoctrine`、候选与描述/成本；未用 Combat Doctrine、反制中、非 AOD 激活、已用、同 Doctrine、缺 Doctrine、CP 不足、错误阵营均拒绝且哈希不变。
- ADAPTIVE TACTICS：提交改写全部 AOD 干员 `chapterTactics` 并记录原值；进入下一 TP 还原并清除 `adaptiveTactics`/`combatDoctrine`；非法 from/to/同值/缺副战规/非 AOD 均拒绝且哈希不变。
- 快照/重放：含 `combatDoctrine` 与 `adaptiveTactics` 的窗口状态导出导入哈希一致、逐步 `replayGame` 一致；畸形状态被拒；旧状态不含新键。
- UI（jsdom）：Strategy 轮次显示 COMBAT DOCTRINE 三变体与 ADAPTIVE TACTICS，点击 Devastator Doctrine 扣 1CP 并写入 `combatDoctrine` 与回放。
- `pnpm typecheck`、`pnpm test`（82 文件 818 项）、`pnpm build` 通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 70. M9 打磨切片：Angels of Death COMBAT DOCTRINE / ADJUST DOCTRINE / ADAPTIVE TACTICS（Stage 64，已实现）

依据：`[AOD] p.6` 左栏三条 ploy 原文：
- COMBAT DOCTRINE（Strategy，1CP）：「Select one COMBAT DOCTRINE from those presented below. Whenever a friendly ANGEL OF DEATH operative is X, its weapons have the Balanced weapon rule. X is the COMBAT DOCTRINE you selected. • Devastator Doctrine: Shooting an operative more than 6\" from it. • Tactical Doctrine: Shooting an operative within 6\" of it. • Assault Doctrine: Fighting or retaliating.」
- ADJUST DOCTRINE（Firefight，1CP）：「Use this firefight ploy during a friendly ANGEL OF DEATH operative's activation, before or after it performs an action. If you've used the Combat Doctrine strategy ploy during this turning point, change the COMBAT DOCTRINE you selected.」
- ADAPTIVE TACTICS（Strategy，1CP）：「Change your secondary CHAPTER TACTIC. Note this ploy only lasts until the end of the turning point, at which point your original secondary CHAPTER TACTIC returns.」

### 70.1 状态与动作模型

- `src/engine/types.ts`：新增 `COMBAT_DOCTRINE_IDS = ["devastator","tactical","assault"]`、`CombatDoctrineId`、`AdaptiveTacticSwap`；`GameState` 新增可选 `combatDoctrine?: Record<TeamId, CombatDoctrineId>` 与 `adaptiveTactics?: Record<TeamId, { from, to }>`（旧状态不含键，哈希不变）。
- `ActionSpec`：`strategic_gambit` 新增条件可选 `doctrine?: CombatDoctrineId`（仅 `combat_doctrine` 可用）与 `tacticFrom?/tacticTo?`（仅 `adaptive_tactics` 可用，须成对且为合法 Chapter Tactic 且不相同）；`firefight_ploy` 新增条件可选 `doctrine?: CombatDoctrineId`（仅 `adjust_doctrine` 可用）。`checkActionSpec` / `actionFromSpec` 全接入；`strategicGambit` / `firefightPloy` 工厂支持选项对象并生成带后缀的动作 id。
- 行动效果：
  - `strategic_gambit("combat_doctrine", { doctrine })`：写 `gambitsUsed`（每 TP 每方一次）、`combatDoctrine[team] = doctrine`；缺 Doctrine 被闸门/canExecute 拒绝。
  - `strategic_gambit("adaptive_tactics", { tacticFrom, tacticTo })`：`adaptiveTacticsError` 校验（from 为队伍 AOD 干员当前拥有且其战规数 ≥ 2 的项——即副战规；to 为合法且未拥有的战规；双方 AOD 干员均有 from、均不含 to），通过后由 `applyAdaptiveTacticsSwap` 改写该阵营所有 AOD 干员的 `chapterTactics`（from → to，排序）并记录 `adaptiveTactics[team] = { from, to }`。
  - `firefight_ploy("adjust_doctrine", { doctrine })`：`firefightPloyTriggerError` 校验 Firefight 子阶段、非 guardWindow/pendingMove/counteracting、当前激活者为该阵营 AOD 干员、本 TP 已用 `combat_doctrine` 且 `combatDoctrine[team]` 存在、本 TP 未用过调整、doctrine 合法且不同于当前值；成功扣 1CP（`cpReason: "firefight_ploy"`）、写 `firefightPloysUsed` 并更新 `combatDoctrine[team]`。
- TP 结束（`enterTurningPoint`）：`revertAdaptiveTactics` 把 `adaptiveTactics` 记录的 `to` 还原为 `from`（排序）后删除该键；`combatDoctrine` 删除。旧状态无键时不改写。

### 70.2 Balanced 效果（[AOD] p.6）

- 统一临时副本追加 Balanced（`withBalancedRule`，不改武器数据、不改状态），只在本次攻击掷骰生效：
  - 射击（`doctrineAppliesToShoot`）：友方 AOD 干员 `Shoot` 时，Devastator 且 `baseGap > 6″`，或 Tactical 且 `baseGap <= 6″` → 本次远程武器副本追加 Balanced；接入 `shootEffectiveWeapons`（窗口/分段路径）与 `resolveShootSequence`（一次性路径）。
  - 近战（`doctrineAppliesToFight`）：Assault 且友方 AOD 干员作为攻击方 fighting 或防守方 retaliating 时，其近战武器副本追加 Balanced；接入 `rollFightPools`（一次与窗口路径共用的掷骰阶段）。
- 与其它规则：`fickleFatesAttackWeapon` 先结算（Balanced/Relentless 判定不受 Doctrine 影响）；Doctrine 追加在 Fickle Fates 之后且仅当武器尚无 Balanced；`markAttackWeapon`（Marks）在后照常。AI 不主动选择 Strategy/Firefight ploy，AI 效用未建模 Doctrine（与既有「AI 不主动用 ploy」口径一致，记录为已知简化）。

### 70.3 界面与快照

- `src/ui/engineBridge.ts`：`ployCandidates` 的 Strategy 分支为 `combat_doctrine` 生成三种 Doctrine 候选；为 `adaptive_tactics` 生成「当前可替换战规 × 未持有的其它合法战规」候选（缺副战规时不生成）；Firefight 分支为 `adjust_doctrine` 生成与当前 Doctrine 不同的候选。
- `src/ui/viewModel.ts`：`describeAction` 对 strategic_gambit 追加「（选择 Devastator Doctrine）」/「（副 Chapter Tactic：HARDY → MOBILE）」；对 adjust_doctrine 追加「（改选为 Tactical Doctrine）」；成本均为 1CP。
- `src/engine/snapshot.ts`：`validateState` 校验 `combatDoctrine`（键为已知阵营、值为三种 Doctrine 之一）与 `adaptiveTactics`（键为已知阵营、from/to 为合法且不同的 Chapter Tactic）；畸形快照被拒绝。

### 70.4 测试与验收（新增 `tests/m9AodDoctrines.test.ts` 8 项 + `tests/m9AodDoctrinesUi.test.tsx` 1 项；全量 82 文件 818 项）

- 数据：三条 ploy implemented；AOD Strategy 候选提供 3 种 Doctrine 变体与 12 条 adaptive 变体（成本/描述）；ActionSpec 校验与重建（缺/非法 doctrine、错误 ploy 携带 doctrine、adaptive 缺一参数/相同/非法战规均拒绝）。
- COMBAT DOCTRINE：提交扣 1CP、写台账与 `gambitsUsed`/`combatDoctrine`、交换行动方、重复拒绝、缺 Doctrine 拒绝且哈希不变。
- 效果：Devastator 远射（≥7″）获 Balanced（多 1 次失败重掷，`rolledValues` 5 颗）而近距离不生效、非 AOD 不生效；Tactical 近距离生效远距离不生效；Assault 攻击方 fighting 与防守方 retaliating 均获 Balanced（伤害/骰序断言 + 无 Doctrine 对照）。
- ADJUST DOCTRINE：合法改选扣 CP、写 `firefight_ploy` 台账/`firefightPloysUsed`、更新 `combatDoctrine`、候选与描述/成本；未用 Combat Doctrine、反制中、非 AOD 激活、已用、同 Doctrine、缺 Doctrine、CP 不足、错误阵营均拒绝且哈希不变。
- ADAPTIVE TACTICS：提交改写全部 AOD 干员 `chapterTactics` 并记录原值；进入下一 TP 还原并清除 `adaptiveTactics`/`combatDoctrine`；非法 from/to/同值/缺副战规/非 AOD 均拒绝且哈希不变。
- 快照/重放：含 `combatDoctrine` 与 `adaptiveTactics` 的窗口状态导出导入哈希一致、逐步 `replayGame` 一致；畸形状态被拒；旧状态不含新键。
- UI（jsdom）：Strategy 轮次显示 COMBAT DOCTRINE 三变体与 ADAPTIVE TACTICS，点击 Devastator Doctrine 扣 1CP 并写入 `combatDoctrine` 与回放。
- `pnpm typecheck`、`pnpm test`（82 文件 818 项）、`pnpm build` 通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 71. M9 打磨切片：Angels of Death WRATH OF VENGEANCE（Stage 65，已实现）

依据：`[AOD] p.7` 右栏 WRATH OF VENGEANCE 原文：「Use this firefight ploy when a friendly ANGEL OF DEATH operative is counteracting. It can perform an additional 1AP action for free during that counteraction, but both actions must be different.」至此 Angels of Death 8 条 ploy 全部接入。

### 71.1 状态、窗口与动作

- `src/engine/types.ts`：新增 `PendingWrathOfVengeanceState { team, operativeId, firstActionKind }`；`GameState` 新增可选 `pendingWrathOfVengeance?`（反制首动作后的响应窗口）与 `wrathExtraAction?`（已付费后授予的额外免费 1AP 动作），两者互斥、仅在条件满足时写入；`ActionKind` 与 `ActionSpec` 新增 `skip_wrath_of_vengeance`（`actorId` 为阵营）。
- **窗口打开（`finishCounteractionAction`，engine.ts）**：反制中的 1AP 动作完成后（普通 `commit` 收尾、掷骰窗口关闭后的 `finishRollWindowAction`、Unending Bloodshed 响应结束三处统一走它）：
  - 若 `wrathExtraAction` 存在（本动作即额外动作）：清除授予、标记 `counteractedThisTp`、`advanceTurn` 结束反制，不再开新窗口；
  - 否则若仍在反制、干员存活且含 `ANGEL OF DEATH`、本 TP 未用过 `wrath_of_vengeance`、CP ≥ `params.ployCostCp`：写入 `pendingWrathOfVengeance { team, operativeId, firstActionKind: action.kind }` 并保持反制状态（不标记已反制、不交接回合）；
  - 否则按原规则标记 `counteractedThisTp` 并 `advanceTurn`（非 AOD / 无 CP / 已用 / 干员已失能均不打开，旧行为逐位不变）。
- **窗口内合法动作**：`activationGate` 仅放行该阵营的 `firefight_ploy("wrath_of_vengeance")` 与 `skip_wrath_of_vengeance`，其余动作（含普通反制动作、对方动作）一律拒绝且不改哈希；窗口外这两个入口均被拒。
- **使用 ploy**：`firefight_ploy`（1CP，`cpReason: "firefight_ploy"`），`firefightPloyTriggerError` 校验 Firefight、窗口存在且属于该阵营、未用过、反制中、干员存在且为 AOD；`apply` 将 `pendingWrathOfVengeance` 转为 `wrathExtraAction` 并写 `firefightPloysUsed`（每 TP 每方一次）。不使用 `transhuman` 等窗口的提前扣 CP 续算；CP 由 `payCost` 正常扣除。
- **放弃**：`skip_wrath_of_vengeance`（0AP/0CP）清除窗口、标记 `counteractedThisTp`、`advanceTurn` 结束反制并交接回合；不写 `firefightPloysUsed`、不写台账。
- **额外免费 1AP 动作**：`wrathExtraAction` 存在且反制中时，`activationGate` 沿用反制限制（当前反制干员、1AP 动作、不能 Guard、残障/变体校验等）并新增「`action.kind` 不得等于 `firstActionKind`」（按 ActionKind 判定，同一 kind 的不同武器/目标仍视为相同动作）；`payCost` 对反制中的干员动作不扣 AP、不记入 `actionsUsed`（既有反制口径），因此该动作为 0AP 免费；完成后由 `finishCounteractionAction` 结束反制，不能再获得第二次额外动作。带 CP/变体成本的动作（如 Malignant Aura）仍按原成本支付 CP，仅免除其 AP 约束。
- **清理**：`advanceTurn` 与 `enterTurningPoint` 仅在键存在时清除 `pendingWrathOfVengeance` / `wrathExtraAction`，防止悬挂；旧状态、旧快照与冻结回放哈希不变。

### 71.2 界面、AI 与快照

- `src/data/ploys.ts`：`wrath_of_vengeance` 置 `implemented: true`、`effects: ["counteract_extra_free_1ap_action_different_kind"]`（AOD 8 条全部接入）。
- `src/ui/engineBridge.ts`：`ployCandidates` 在 `pendingWrathOfVengeance` 窗口生成 `firefight_ploy("wrath_of_vengeance")` 候选（未用过时）；通用 firefight ploy 循环跳过 `wrath_of_vengeance`（不允许独立使用）；`pendingTeam` 返回窗口阵营。
- `src/ui/viewModel.ts`：阶段指示器显示 Wrath 响应窗口（首个动作 kind）与反制额外动作提示；`describeAction` 输出「使用火拼诡计：WRATH OF VENGEANCE（获得一个额外免费 1AP 动作，须与首个动作不同）」与「放弃 Wrath of Vengeance 额外动作」；Ploy 区提示、成本（1CP/免费）、聚焦反制干员；`skip_wrath_of_vengeance` 归入 Ploy 区。
- AI：`enumerateCandidates` 在窗口期只生成确定性 `skip_wrath_of_vengeance`（AI 不主动花 CP）；`fallbackAction` 优先放弃；`utility.KIND_PRIORITY`/switch 补该项。与掷骰窗口衔接：反制 Fight 经 CR 窗口 pass 后由 `finishRollWindowAction → completeOperativeActionTail` 打开 Wrath 窗口。
- 快照：`validateState` 校验可选 `pendingWrathOfVengeance` / `wrathExtraAction` 形状（互斥、阵营与干员一致、干员为 ANGEL OF DEATH、`firstActionKind` 非空、必须处于该干员反制中、不能与掷骰/失能窗口共存）；畸形拒绝。

### 71.3 测试与验收（新增 `tests/m9WrathOfVengeance.test.ts` 6 项 + `tests/m9WrathUi.test.tsx` 1 项；全量 84 文件 825 项）

- 数据/窗口：8 条 AOD ploy 全部 implemented；独立使用被拒且哈希不变；反制首个 Reposition 后打开窗口（不标记已反制、保持反制）；候选仅 ploy + 放弃，成本/描述正确，`skip_wrath_of_vengeance` ActionSpec 校验与重建。
- 使用/放弃：使用扣 1CP、写 `firefight_ploy` 台账与 `firefightPloysUsed`、转为 `wrathExtraAction`、窗口关闭不可重复使用；放弃 0CP、不写已用、标记已反制并交接。
- 额外动作：同 kind（reposition）被拒且哈希不变；不同 kind（dash）免费执行（不扣 AP、不记激活台账），完成后结束反制、清除授予、不能再获得第二次额外动作。
- 条件：CP 不足 / 非 AOD / 本 TP 已用均不打开窗口并直接结束反制；窗口期间其他动作与错误阵营被拒且哈希不变。
- 衔接与 AI：反制 Fight 先停在掷骰窗口，双方 pass 后结算并打开 Wrath 窗口；`enumerateCandidates` 只生成确定性放弃。
- 快照/重放：窗口中途与使用后快照往返哈希一致、`replayGame` 逐步重放一致；畸形窗口（不存在干员、未处于反制、阵营不符）被拒；旧状态不含新键。
- UI（jsdom）：窗口显示 1CP 的 WRATH OF VENGEANCE 与免费放弃按钮，点击 ploy 扣 CP、写已用并授予额外动作。
- 同步更新既有 AOD implemented/显示断言（`tests/m9AodPloys.test.ts`、`tests/m9AodDoctrines.test.ts`、`tests/m9AodNoFear.test.ts`、`tests/m9Ploys.test.ts`）。
- `pnpm typecheck`、`pnpm test`（84 文件 825 项）、`pnpm build` 通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 71. M9 打磨切片：Angels of Death WRATH OF VENGEANCE（Stage 65，已实现）

依据：`[AOD] p.7` 右栏 WRATH OF VENGEANCE 原文：「Use this firefight ploy when a friendly ANGEL OF DEATH operative is counteracting. It can perform an additional 1AP action for free during that counteraction, but both actions must be different.」至此 Angels of Death 8 条 ploy 全部接入。

### 71.1 状态、窗口与动作

- `src/engine/types.ts`：新增 `PendingWrathOfVengeanceState { team, operativeId, firstActionKind }`；`GameState` 新增可选 `pendingWrathOfVengeance?`（反制首动作后的响应窗口）与 `wrathExtraAction?`（已付费后授予的额外免费 1AP 动作），两者互斥、仅在条件满足时写入；`ActionKind` 与 `ActionSpec` 新增 `skip_wrath_of_vengeance`（`actorId` 为阵营）。
- **窗口打开（`finishCounteractionAction`，engine.ts）**：反制中的 1AP 动作完成后（普通 `commit` 收尾、掷骰窗口关闭后的 `finishRollWindowAction`、Unending Bloodshed 响应结束三处统一走它）：
  - 若 `wrathExtraAction` 存在（本动作即额外动作）：清除授予、标记 `counteractedThisTp`、`advanceTurn` 结束反制，不再开新窗口；
  - 否则若仍在反制、干员存活且含 `ANGEL OF DEATH`、本 TP 未用过 `wrath_of_vengeance`、CP ≥ `params.ployCostCp`：写入 `pendingWrathOfVengeance { team, operativeId, firstActionKind: action.kind }` 并保持反制状态（不标记已反制、不交接回合）；
  - 否则按原规则标记 `counteractedThisTp` 并 `advanceTurn`（非 AOD / 无 CP / 已用 / 干员已失能均不打开，旧行为逐位不变）。
- **窗口内合法动作**：`activationGate` 仅放行该阵营的 `firefight_ploy("wrath_of_vengeance")` 与 `skip_wrath_of_vengeance`，其余动作（含普通反制动作、对方动作）一律拒绝且不改哈希；窗口外这两个入口均被拒。
- **使用 ploy**：`firefight_ploy`（1CP，`cpReason: "firefight_ploy"`），`firefightPloyTriggerError` 校验 Firefight、窗口存在且属于该阵营、未用过、反制中、干员存在且为 AOD；`apply` 将 `pendingWrathOfVengeance` 转为 `wrathExtraAction` 并写 `firefightPloysUsed`（每 TP 每方一次）。不使用 `transhuman` 等窗口的提前扣 CP 续算；CP 由 `payCost` 正常扣除。
- **放弃**：`skip_wrath_of_vengeance`（0AP/0CP）清除窗口、标记 `counteractedThisTp`、`advanceTurn` 结束反制并交接回合；不写 `firefightPloysUsed`、不写台账。
- **额外免费 1AP 动作**：`wrathExtraAction` 存在且反制中时，`activationGate` 沿用反制限制（当前反制干员、1AP 动作、不能 Guard、残障/变体校验等）并新增「`action.kind` 不得等于 `firstActionKind`」（按 ActionKind 判定，同一 kind 的不同武器/目标仍视为相同动作）；`payCost` 对反制中的干员动作不扣 AP、不记入 `actionsUsed`（既有反制口径），因此该动作为 0AP 免费；完成后由 `finishCounteractionAction` 结束反制，不能再获得第二次额外动作。带 CP/变体成本的动作（如 Malignant Aura）仍按原成本支付 CP，仅免除其 AP 约束。
- **清理**：`advanceTurn` 与 `enterTurningPoint` 仅在键存在时清除 `pendingWrathOfVengeance` / `wrathExtraAction`，防止悬挂；旧状态、旧快照与冻结回放哈希不变。

### 71.2 界面、AI 与快照

- `src/data/ploys.ts`：`wrath_of_vengeance` 置 `implemented: true`、`effects: ["counteract_extra_free_1ap_action_different_kind"]`（AOD 8 条全部接入）。
- `src/ui/engineBridge.ts`：`ployCandidates` 在 `pendingWrathOfVengeance` 窗口生成 `firefight_ploy("wrath_of_vengeance")` 候选（未用过时）；通用 firefight ploy 循环跳过 `wrath_of_vengeance`（不允许独立使用）；`pendingTeam` 返回窗口阵营。
- `src/ui/viewModel.ts`：阶段指示器显示 Wrath 响应窗口（首个动作 kind）与反制额外动作提示；`describeAction` 输出「使用火拼诡计：WRATH OF VENGEANCE（获得一个额外免费 1AP 动作，须与首个动作不同）」与「放弃 Wrath of Vengeance 额外动作」；Ploy 区提示、成本（1CP/免费）、聚焦反制干员；`skip_wrath_of_vengeance` 归入 Ploy 区。
- AI：`enumerateCandidates` 在窗口期只生成确定性 `skip_wrath_of_vengeance`（AI 不主动花 CP）；`fallbackAction` 优先放弃；`utility.KIND_PRIORITY`/switch 补该项。与掷骰窗口衔接：反制 Fight 经 CR 窗口 pass 后由 `finishRollWindowAction → completeOperativeActionTail` 打开 Wrath 窗口。
- 快照：`validateState` 校验可选 `pendingWrathOfVengeance` / `wrathExtraAction` 形状（互斥、阵营与干员一致、干员为 ANGEL OF DEATH、`firstActionKind` 非空、必须处于该干员反制中、不能与掷骰/失能窗口共存）；畸形拒绝。

### 71.3 测试与验收（新增 `tests/m9WrathOfVengeance.test.ts` 6 项 + `tests/m9WrathUi.test.tsx` 1 项；全量 84 文件 825 项）

- 数据/窗口：8 条 AOD ploy 全部 implemented；独立使用被拒且哈希不变；反制首个 Reposition 后打开窗口（不标记已反制、保持反制）；候选仅 ploy + 放弃，成本/描述正确，`skip_wrath_of_vengeance` ActionSpec 校验与重建。
- 使用/放弃：使用扣 1CP、写 `firefight_ploy` 台账与 `firefightPloysUsed`、转为 `wrathExtraAction`、窗口关闭不可重复使用；放弃 0CP、不写已用、标记已反制并交接。
- 额外动作：同 kind（reposition）被拒且哈希不变；不同 kind（dash）免费执行（不扣 AP、不记激活台账），完成后结束反制、清除授予、不能再获得第二次额外动作。
- 条件：CP 不足 / 非 AOD / 本 TP 已用均不打开窗口并直接结束反制；窗口期间其他动作与错误阵营被拒且哈希不变。
- 衔接与 AI：反制 Fight 先停在掷骰窗口，双方 pass 后结算并打开 Wrath 窗口；`enumerateCandidates` 只生成确定性放弃。
- 快照/重放：窗口中途与使用后快照往返哈希一致、`replayGame` 逐步重放一致；畸形窗口（不存在干员、未处于反制、阵营不符）被拒；旧状态不含新键。
- UI（jsdom）：窗口显示 1CP 的 WRATH OF VENGEANCE 与免费放弃按钮，点击 ploy 扣 CP、写已用并授予额外动作。
- 同步更新既有 AOD implemented/显示断言（`tests/m9AodPloys.test.ts`、`tests/m9AodDoctrines.test.ts`、`tests/m9AodNoFear.test.ts`、`tests/m9Ploys.test.ts`）。
- `pnpm typecheck`、`pnpm test`（84 文件 825 项）、`pnpm build` 通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 72. M9 打磨切片：装备系统地基 + Angels of Death Faction Equipment（Stage 66，部分实现）

依据：`[AOD] p.7–8` FACTION EQUIPMENT 四项原文（p.10 勘误说明 TILTING SHIELDS 的时点为「after your opponent rolls their attack dice, but before re-rolls」）。本阶段完成装备框架与其中两项效果；**AUSPEX 与 TILTING SHIELDS 只登记数据并显式标注未接入及原因**（不伪造效果，见下）。

### 72.1 装备框架

- 数据 `src/data/equipment.ts`：`EquipmentOption`、`ANGEL_OF_DEATH_EQUIPMENT`（4 项：purity_seals / chapter_reliquaries 已接入；auspex / tilting_shields `implemented: false` 并带 `unimplementedReason`）、`MAX_EQUIPMENT_SELECTIONS = 4`、`equipmentForTeam`（仅 AOD 有 Faction Equipment）、`normalizeEquipmentForTeam`（未知/重复/非本队装备拒绝；至多 4 项）。
- 状态 `GameState` 新增可选 `equipment?: Record<TeamId, string[]>`（仅至少一方选择时写入，未选旧状态不写键）与 `equipmentUsedThisTp?: Record<TeamId, string[]>`（「每 TP 一次」装备使用记录，首次使用时写全队键，`enterTurningPoint` 清除）。
- 开局：`OpenPlaySetup.equipment?: { alpha?, beta? }` 校验后写入；`createUiGame` 新增 `alphaEquipment` / `betaEquipment` 选项透传。**缺口**：新开一局表单 UI 尚无装备选择控件（仅 API/状态层支持），记入 PROGRESS。
- 快照：`validateState` 校验 `equipment`（全队键、字符串数组、最多 4 项、无重复、非空）与 `equipmentUsedThisTp`（全队键字符串数组）；畸形拒绝。
- 引擎侧判定在 `src/engine/equipment.ts`（引擎不 import 数据层，按装备 id 读取状态）：`teamHasEquipment`、`equipmentUsedThisTp`、`markEquipmentUsedThisTp`、`applyPuritySealsToAttackPool`、`wrathOfVengeanceCpCost`。

### 72.2 PURITY SEALS（[AOD] p.7，已接入）

- 原文：「Once per turning point, when a friendly ANGEL OF DEATH operative is shooting, fighting or retaliating, if you roll two or more fails, you can discard one of them to retain another as a normal success instead.」
- 口径：仅友方 ANGEL OF DEATH 干员；0CP；每队每 TP 一次（写入 `equipmentUsedThisTp`）；攻击骰最终确定（CR 窗口关闭后 / 一次性结算）时若骰池 fail ≥ 2，自动弃 1 fail 并把另 1 fail 保留为 normal（骰子 `state: "normal"` + `converted: true`，与 Indomitus / Transhuman 口径一致）；仅作用于攻击骰（Shoot 攻击骰、Fight 攻击方 fighting / 防守方 retaliating 的攻击骰），不影响防御骰。
- 接入点：Shoot `startShootSequence`（无窗口分支）、`resumeShootAttack`（CR 窗口关闭后）、`resolveShootSequence`（一次性路径，改用 `rollAttackDiceWithPool` + `finalizeAttackPool`）；Fight `resolveFight` / `resolveFightWithRollWindows`（无窗口分支）/ `resumeFightAttack`，通过 `finalizeFightAttackResults` 在重算双方攻击骰前结算。

### 72.3 CHAPTER RELIQUARIES（[AOD] p.8，已接入）

- 原文：「You can use the Wrath of Vengeance firefight ploy for 0CP if the specified friendly operative has any Engage order.」
- 口径：仅在 Wrath of Vengeance 的 `pendingWrathOfVengeance` 响应窗口内，若该阵营装备 `chapter_reliquaries` 且反制干员 `order === "engage"`，则该次 `firefight_ploy("wrath_of_vengeance")` 成本为 0CP（`effectiveCost` 返回 `cp: 0`）；仍写 `firefightPloysUsed`、仍受每 TP 每方一次限制；不扣 CP、不写 CP 台账。Conceal（如通过 counteractAnyOrder）不减免。`actionCostText` 显示「免费」。

### 72.4 未接入项（显式缺口）

- **AUSPEX**（[AOD] p.8）：效果为「Shoot 选合法目标时使用，直至本次激活/反制结束，该干员 8″ 内敌方干员不能被 obscured」。引擎当前没有 Obscured（遮挡/遮蔽）判定与「持续到激活/反制结束的临时效果」状态（地形模型仅 2D 轮廓，Obscuring 规则族未建模），无法产生真实效果，故仅登记数据并标 `implemented: false`。
- **TILTING SHIELDS**（[AOD] p.8, p.10）：效果为「AOD 干员 fighting/retaliating 时，对手掷攻击骰后、重掷前，直到该序列结束对手不能用 <6 的结果作为 critical success（如 Lethal / Rending / Severe）」。需要「掷骰后、任何自动重掷/CR 之前」的独立响应窗口（当前掷骰窗口在自动重掷之后才打开）并需临时禁用 Lethal/Rending/Severe 的 <6 转 critical，工程量与风险较大，本阶段未接入；仅登记数据并标 `implemented: false`。

### 72.5 测试与验收（新增 `tests/m9Equipment.test.ts` 8 项；全量 85 文件 833 项）

- 数据与框架：4 项装备登记与 implemented 标记/未接入原因；合法/未知/重复/非本队选择校验；`createUiGame` 写入 `equipment`、未选不写键。
- Purity Seals：Shoot 一次性路径（2 fail → 3 normal，使用记录；同 TP 第二次不生效；未装备/非 AOD/仅 1 fail 不生效）；Shoot 掷骰窗口路径（窗口期间未结算，pass 关闭后写入使用记录）；Fight fighting 与 retaliating 均可触发；与 Shoot 共用每 TP 一次；下一 TP 清除记录后可再次生效。
- Chapter Reliquaries：装备且 Engage → Wrath 0CP、无 CP 台账、仍写 firefightPloysUsed、授予额外动作；未装备仍 1CP；Conceal order 不减免。
- 快照/重放：含装备与使用记录的状态导出导入哈希一致、逐步 `replayGame` 一致；重复装备/未知阵营字段被拒；旧状态不含新键。
- `pnpm typecheck`、`pnpm test`（85 文件 833 项）、`pnpm build` 通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 72. M9 打磨切片：装备系统地基 + Angels of Death Faction Equipment（Stage 66，部分实现）

依据：`[AOD] p.7–8` FACTION EQUIPMENT 四项原文（p.10 勘误说明 TILTING SHIELDS 的时点为「after your opponent rolls their attack dice, but before re-rolls」）。本阶段完成装备框架与其中两项效果；**AUSPEX 与 TILTING SHIELDS 只登记数据并显式标注未接入及原因**（不伪造效果，见下）。

### 72.1 装备框架

- 数据 `src/data/equipment.ts`：`EquipmentOption`、`ANGEL_OF_DEATH_EQUIPMENT`（4 项：purity_seals / chapter_reliquaries 已接入；auspex / tilting_shields `implemented: false` 并带 `unimplementedReason`）、`MAX_EQUIPMENT_SELECTIONS = 4`、`equipmentForTeam`（仅 AOD 有 Faction Equipment）、`normalizeEquipmentForTeam`（未知/重复/非本队装备拒绝；至多 4 项）。
- 状态 `GameState` 新增可选 `equipment?: Record<TeamId, string[]>`（仅至少一方选择时写入，未选旧状态不写键）与 `equipmentUsedThisTp?: Record<TeamId, string[]>`（「每 TP 一次」装备使用记录，首次使用时写全队键，`enterTurningPoint` 清除）。
- 开局：`OpenPlaySetup.equipment?: { alpha?, beta? }` 校验后写入；`createUiGame` 新增 `alphaEquipment` / `betaEquipment` 选项透传。**缺口**：新开一局表单 UI 尚无装备选择控件（仅 API/状态层支持），记入 PROGRESS。
- 快照：`validateState` 校验 `equipment`（全队键、字符串数组、最多 4 项、无重复、非空）与 `equipmentUsedThisTp`（全队键字符串数组）；畸形拒绝。
- 引擎侧判定在 `src/engine/equipment.ts`（引擎不 import 数据层，按装备 id 读取状态）：`teamHasEquipment`、`equipmentUsedThisTp`、`markEquipmentUsedThisTp`、`applyPuritySealsToAttackPool`、`wrathOfVengeanceCpCost`。

### 72.2 PURITY SEALS（[AOD] p.7，已接入）

- 原文：「Once per turning point, when a friendly ANGEL OF DEATH operative is shooting, fighting or retaliating, if you roll two or more fails, you can discard one of them to retain another as a normal success instead.」
- 口径：仅友方 ANGEL OF DEATH 干员；0CP；每队每 TP 一次（写入 `equipmentUsedThisTp`）；攻击骰最终确定（CR 窗口关闭后 / 一次性结算）时若骰池 fail ≥ 2，自动弃 1 fail 并把另 1 fail 保留为 normal（骰子 `state: "normal"` + `converted: true`，与 Indomitus / Transhuman 口径一致）；仅作用于攻击骰（Shoot 攻击骰、Fight 攻击方 fighting / 防守方 retaliating 的攻击骰），不影响防御骰。
- 接入点：Shoot `startShootSequence`（无窗口分支）、`resumeShootAttack`（CR 窗口关闭后）、`resolveShootSequence`（一次性路径，改用 `rollAttackDiceWithPool` + `finalizeAttackPool`）；Fight `resolveFight` / `resolveFightWithRollWindows`（无窗口分支）/ `resumeFightAttack`，通过 `finalizeFightAttackResults` 在重算双方攻击骰前结算。

### 72.3 CHAPTER RELIQUARIES（[AOD] p.8，已接入）

- 原文：「You can use the Wrath of Vengeance firefight ploy for 0CP if the specified friendly operative has any Engage order.」
- 口径：仅在 Wrath of Vengeance 的 `pendingWrathOfVengeance` 响应窗口内，若该阵营装备 `chapter_reliquaries` 且反制干员 `order === "engage"`，则该次 `firefight_ploy("wrath_of_vengeance")` 成本为 0CP（`effectiveCost` 返回 `cp: 0`）；仍写 `firefightPloysUsed`、仍受每 TP 每方一次限制；不扣 CP、不写 CP 台账。Conceal（如通过 counteractAnyOrder）不减免。`actionCostText` 显示「免费」。

### 72.4 未接入项（显式缺口）

- **AUSPEX**（[AOD] p.8）：效果为「Shoot 选合法目标时使用，直至本次激活/反制结束，该干员 8″ 内敌方干员不能被 obscured」。引擎当前没有 Obscured（遮挡/遮蔽）判定与「持续到激活/反制结束的临时效果」状态（地形模型仅 2D 轮廓，Obscuring 规则族未建模），无法产生真实效果，故仅登记数据并标 `implemented: false`。
- **TILTING SHIELDS**（[AOD] p.8, p.10）：效果为「AOD 干员 fighting/retaliating 时，对手掷攻击骰后、重掷前，直到该序列结束对手不能用 <6 的结果作为 critical success（如 Lethal / Rending / Severe）」。需要「掷骰后、任何自动重掷/CR 之前」的独立响应窗口（当前掷骰窗口在自动重掷之后才打开）并需临时禁用 Lethal/Rending/Severe 的 <6 转 critical，工程量与风险较大，本阶段未接入；仅登记数据并标 `implemented: false`。

### 72.5 测试与验收（新增 `tests/m9Equipment.test.ts` 8 项；全量 85 文件 833 项）

- 数据与框架：4 项装备登记与 implemented 标记/未接入原因；合法/未知/重复/非本队选择校验；`createUiGame` 写入 `equipment`、未选不写键。
- Purity Seals：Shoot 一次性路径（2 fail → 3 normal，使用记录；同 TP 第二次不生效；未装备/非 AOD/仅 1 fail 不生效）；Shoot 掷骰窗口路径（窗口期间未结算，pass 关闭后写入使用记录）；Fight fighting 与 retaliating 均可触发；与 Shoot 共用每 TP 一次；下一 TP 清除记录后可再次生效。
- Chapter Reliquaries：装备且 Engage → Wrath 0CP、无 CP 台账、仍写 firefightPloysUsed、授予额外动作；未装备仍 1CP；Conceal order 不减免。
- 快照/重放：含装备与使用记录的状态导出导入哈希一致、逐步 `replayGame` 一致；重复装备/未知阵营字段被拒；旧状态不含新键。
- `pnpm typecheck`、`pnpm test`（85 文件 833 项）、`pnpm build` 通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 72A. M9 打磨补齐：Obscured + AUSPEX + TILTING SHIELDS + 装备选择 UI（Stage 66 补齐，已实现）

依据：`[LR] p.2–3`（Visibility / Obscured / Intervening / Cover）；`[AOD] p.8, p.10` FACTION EQUIPMENT（AUSPEX、TILTING SHIELDS 原文与勘误时点）。全网检索仅用于交叉核对二手转录（官方中文 v10.1 核心规则摘录、orderofgamers / canishoot.it 对 Core Book p.47/53/55 的摘录）：确认——(1) Obscured = 目标与攻击方之间存在 intervening heavy terrain，且该部分地形不位于任一干员 1″ 内；(2) 被遮蔽：攻击方必须舍弃 1 个成功，全部 critical 按 normal 保留且不能改为 critical（优先于其他规则）；(3) 同一地形特征同时提供掩体与遮蔽时，防御方在选目标时二选一（更新 1.2）；(4) Blast 次要目标「in cover and obscured if the primary target was」；(5) AUSPEX 持续到 activation/counteraction 结束、8″ 内敌方不能被 obscured；(6) TILTING SHIELDS 时点为对手掷 attack dice 之后、rerolls 之前，且 <6 结果不能保留为 critical（Lethal/Rending/Severe 等）。本节补齐 §72.4 的两项缺口，**取代 §72.4「未接入」结论**；§72 的装备框架 / PURITY SEALS / CHAPTER RELIQUARIES 说明继续有效。

### 72A.1 Obscured（[LR] p.2–3）

- 参数：`RuleParams.obscuredExemptIn = 1`（1″ 例外；加入 `assertComplete`；`KT3_PARAMS` 与 Tomb World 派生参数共享）。
- 判定：`src/engine/engine.ts` 导出 `isObscured(state, attacker, target, params)`：
  - 重地形来源与既有 `coverProfile` 的 heavy 来源一致：`terrain.kind === "heavy"` / `"blocking"` 的轮廓边 + `accessPointWalls(ap)`（关闭的 access point 与开放的两侧墙；`sideWalls` 也计入）；
  - 每条轮廓边切成 ≤ `0.5″` 的短段，逐段以与掩体相同的 `visibilityRatio`（从攻击方中心到目标基座 32 点采样）判断是否 intervening；仅当该段到**双方基座边缘**距离都严格 > `obscuredExemptIn` 时才可造成遮蔽；
  - 同一地形特征若存在「intervening 且在目标 1″ 内」的短段（掩体）同时又有可遮蔽短段，按固定策略**取掩护**（引擎没有防御方二选一交互；见 §72A.5 限制）；不同特征分别提供时掩体与遮蔽同时生效；
  - `state.auspexEffect` 生效且目标为 AUSPEX 持有者敌方且 `baseGap(auspexOperative, target) <= 8″` 时直接返回 false。
- 结算：`attackResultFromPool` 对 `pool.obscured === true`：先将全部 critical 按 normal 计（不产生 critical）、跳过 Rending / Severe / Punishing 等转化与 Chapter Tactic 转化；然后攻击方舍弃 1 个成功（固定策略从 normal 成功中弃 1，含 Accurate 保留的成功）；结果带可选 `AttackDiceResult.obscured: true`。`pool.obscured` 同时使 Lethal 分类在初始骰与 Command Re-roll 重掷时停用（`lethal = null` 口径）。
- Shoot 路径：`resolveShootSequence`（一次性路径）、`resolveShoot` / `resolveShootWithRollWindows`（主目标计算 `primaryObscured`，Blast 次要目标写入 `obscuredOverride` 继承主目标；Torrent 次要目标按各自视线/地形独立计算）；`PendingShootRollWindow` 增必填 `obscured` 字段，`RollWindowPendingTarget` 增可选 `obscuredOverride`，攻击骰池写入 `obscured: true`；防御骰窗口沿用已结算的攻击结果。结果对象可选 `ShootSequenceResult.obscured?: true` 仅在触发时写入（旧结果形状不变）。
- 快照：`state.pendingRollWindow.obscured`、`remainingTargets[].obscuredOverride`、`RollWindowAttackPool.obscured` / `noCritConversion` 均校验；旧状态不含新键，哈希不变。

### 72A.2 AUSPEX（[AOD] p.8，已接入；每 TP 一次，0CP / 不额外耗 AP）

- 原文：「Once per turning point, when a friendly ANGEL OF DEATH operative performs the Shoot action and you're selecting a valid target, you can use this rule. If you do, until the end of the activation (or counteraction), enemy operatives within 8″ of that friendly operative cannot be obscured.」
- 数据：`src/engine/equipment.ts` 增 `AUSPEX_RANGE_IN = 8`；`src/data/equipment.ts` 的 `auspex` 置 `implemented: true`、`effects: ["shoot_target_within_8in_cannot_be_obscured_until_activation_or_counteraction_end_once_per_tp"]`，删除 `unimplementedReason`。
- 状态/动作：`GameState.auspexEffect?: { team, operativeId }`（可选，仅使用时写入）；Shoot 动作可选 `auspex?: true`（`ShootActionOptions.auspex`、`ActionSpec` 条件字段、`actionSpec.ts` 校验/重建）；`auspexTriggerError(state, actorId)` 要求 Firefight、无 guardWindow/pendingMove、`activeOperativeId === actorId`（激活或反制中）、干员含 `ANGEL OF DEATH`、阵营已装备且本 TP 未用；未满足时闸门拒绝（不写入状态）。`shoot.apply` 使用前在克隆状态写 `equipmentUsedThisTp` 与 `auspexEffect`，再进入 Shoot 结算（因此本动作及该激活/反制内后续 Shoot 的 `isObscured` 已生效）。
- 清理：`advanceTurn`（激活/反制结束、失能交接、cancel counteraction）、`enterTurningPoint`、`endTurningPoint`（game_end）、`chooseInitiative`（Ready step）仅在键存在时删除 `auspexEffect`；`equipmentUsedThisTp` 仍由 `enterTurningPoint` 清除。
- 交集口径：`auspex` 非 ploy，不写 `firefightPloysUsed`、不扣 CP、不产生 CP 台账；动作描述追加 ` · AUSPEX`；UI `ployCandidates` 为当前激活/反制中的 AOD 干员生成每个敌方目标 × 远程武器的 Shoot 变体（与普通 Shoot 并存）；AI 候选枚举器不生成该变体（AI 不主动用装备）；旧 Shoot/状态/回放不写新键。

### 72A.3 TILTING SHIELDS（[AOD] p.8, p.10，已接入；每 TP 一次，0CP）

- 原文：「Once per turning point, when a friendly ANGEL OF DEATH operative is fighting or retaliating, after your opponent rolls their attack dice, but before re-rolls, you can use this rule. If you do, your opponent cannot retain attack dice results of less than 6 as critical successes during that sequence (e.g. as a result of the Lethal, Rending or Severe weapon rules).」
- 数据：`src/data/equipment.ts` 的 `tilting_shields` 置 `implemented: true`、`effects: ["fight_opponent_attack_dice_below_6_cannot_be_critical_until_sequence_end_once_per_tp"]`，删除 `unimplementedReason`。
- 窗口：`GameState.pendingTiltingShields?: PendingTiltingShieldsState`（可选）保存原 Fight 动作收尾元数据、双方武器 id、`shockAssault` / `defenderCannotRetaliate`、双方**初始**（未分类、未自动重掷）攻击骰面、`eligibleTeams` / `resolvedTeams` / `blockedAttackTeams` / `turn`。与 `pendingRollWindow` / `pendingUnendingBloodshed` / `pendingWrathOfVengeance` / `wrathExtraAction` / `pendingMove` / `guardWindow` 互斥（快照校验）。
- 触发（`tiltingShieldsEligibleTeams`）：Firefight 子阶段；若 `defenderCannotRetaliate` 则无人可触发（对手不掷攻击骰）；AOD 攻击方（fighting）在防守方有攻击骰（`defenderWeapon.atk > 0`）、AOD 防守方（retaliating）在攻击方有攻击骰时分别可触发；各自要求已装备、本 TP 未用。顺序：攻击方阵营优先，其次防守方（双方均 AOD 时依次响应，与前一方使用/放弃无关）。
- 动作：`use_tilting_shields` / `decline_tilting_shields`（actorId 为阵营，0AP/0CP）。窗口存在时 `activationGate` 只放行 `turn` 阵营的这两个动作，其他动作被拒；使用写 `equipmentUsedThisTp` 并把对手阵营加入 `blockedAttackTeams`；放弃不写使用记录。一方决定后若还有未决定的合格阵营则移交 `turn`，全部决定后清窗口并继续结算。
- 骰池：`RollWindowAttackPool` 增可选 `noCritConversion: true`（Tilting Shields 封锁）与 `obscured`。被封锁的对手骰池在初始分类与 Command Re-roll 重掷时 Lethal 阈值按 null 处理（结果 <6 即使达到 Lethal 也只按 Hit 判 normal/fail；6 仍为 critical），`attackResultFromPool` 跳过 Rending / Severe 及 Chapter Tactic 的 Rending / Severe 转化（**Punishing 仍可用**——它把 fail 保留为 normal 而非 <6 转 critical；6 的 critical 仍可触发它）。
- 流程：`resolveFightWithRollWindows` 在满足条件时**先掷双方初始攻击骰并暂停**（重掷前），未触发时完全走原 `rollFightPools` 顺序与随机数消耗（旧回放/旧测试不变）。`resumeFightAfterTiltingShields` 从窗口初始骰面继续自动重掷（Relentless → Ceaseless → Balanced）、标记 `noCritConversion`，随后按原口径可能打开 `pendingRollWindow`（Fight CR 窗口），否则 `finalizeFightAttackResults`（Purity Seals、Marks/Shock Assault）并进入 `resolveFightFromAttackDice`（Strike/Block、Unending Bloodshed、反制收尾）。一次性 `resolveFight` 不暂停、不自动使用该可选装备响应（与 Unending Bloodshed 同口径；实际 Fight 动作走 commit 窗口路径）。
- 收尾：`commit` 在 `pendingTiltingShields` 仍存在或刚开启其它窗口时延后原动作收尾；最后窗口关闭且无其它窗口时由 `finishTiltingShieldsAction` 补做（含 on_guard_interrupt 分支）。`advanceTurn` / `enterTurningPoint` / `endTurningPoint`（game_end）清理可选键；快照校验窗口形状并拒绝畸形（`turn` 不属于 eligible、初始骰面越界、并列窗口等）。
- 交互：`pendingTeam` 优先返回 `pendingTiltingShields.turn`；`viewModel` 阶段提示/Ploy 区/焦点干员/动作描述同步；UI `ployCandidates` 生成 `use_tilting_shields`，AI/候选枚举器只生成确定性 `decline_tilting_shields`；`ActionSpec` 校验与重建、`KIND_PRIORITY`/效用 switch 补齐。

### 72A.4 装备选择 UI

- `engineBridge`：`equipmentForTeamUI` / `maxEquipmentSelections` / `equipmentName`（来自 `data/equipment.ts`，仅已接入项可选）。
- `UiState` 增 `alphaEquipment` / `betaEquipment` 草稿（只存界面状态，不入 GameState/快照/回放），`createInitialUiState` 把它们过滤到当前队伍已接入装备后传入 `createUiGame`（非 AOD 自动忽略但保留草稿，切回 AOD 仍勾选），`resetGame` 保留，`importSnapshotText` 从 `state.equipment` 回填；`toggleGameEquipment` / store `toggleEquipment` 校验队伍白名单与至多 4 项、切换项并写中文日志（「切换装备」/「切换装备被拒绝」）。
- `viewModel.buildTeamPickerVM(..., alphaEquipment?, betaEquipment?)` 增 `equipment: EquipmentPickerVM`（已接入选项、两侧 enabled/selected、上限、状态摘要）；`GameShell` 在任一侧可用时渲染 `equipment-picker` 复选框（`${side}-equipment-${id}`）与 `equipment-status`，标题含装备原文/来源提示。未选装备时新局仍不写 `state.equipment`（旧行为/旧哈希不变）。

### 72A.5 口径与已知近似

- Obscured 几何沿用引擎既有 2D 俯视与 `visibilityRatio` 32 点采样近似（不建模 3D 高度、Vantage、精确掩护线起点；`coverProfile` 既有口径不变）；轮廓切 ≤0.5″ 短段以尽量贴近「只按位于 1″ 内的那部分地形排除遮蔽」的官方注释，但仍是工程近似，记入后续待核对项。
- 同一地形特征同时给掩体与遮蔽时，因无防御方二选一交互，固定取「掩护」；不同特征时两者可叠加。
- Obscured 舍弃的 1 个成功按固定策略从 normal 成功中弃（若池内存在）；全部成功已先由 critical 降为 normal，因此等价于总成功数 −1。
- AUSPEX 是「可选」规则但引擎未提供单独确认窗口：使用与否体现为是否选择带 `auspex` 的 Shoot 变体；不选则不消耗。UI 生成该变体不要求目标当前确实被遮蔽（规则允许在任意选目标时使用）；AI 不主动选择。
- TILTING SHIELDS 是可选响应：UI 提供使用/放弃按钮；AI 确定性放弃；非装备或已用时不打开窗口。窗口在双方初始骰都掷出后打开（KT3 Fight 双方同时掷骰，故先展示双方初始骰）；若 AOD 为防守方，引擎仍按攻击方初始骰→防守方初始骰的顺序消耗随机数并在之后暂停，不改变无装备时的旧顺序。

### 72A.6 测试与验收（新增 21 项：`tests/m9EquipmentAuspexTilting.test.ts` 15 + `tests/m9EquipmentAuspexTiltingUi.test.tsx` 3 + `tests/m9EquipmentPickerUi.test.tsx` 3；全量 88 文件 854 项）

- Obscured：重地形墙距双方 >1″ → 遮蔽（弃 1 成功、critical 全 normal、Lethal/Rending/Severe/Punishing 停用）；1″ 例外对目标/攻击方均生效且走 `RuleParams`；Blast 次要目标继承主目标 `obscured` 即使自身不遮蔽。
- AUSPEX：AOD+装备+未用 → 候选生成、描述含 AUSPEX、使用写 `auspexEffect` 与 `equipmentUsedThisTp`、8″ 内敌人 `isObscured` 为 false、8″ 外仍遮蔽；激活结束/新 TP 清理；纯结算对比无/有 AUSPEX 的成功数与 critical；未装备/非 AOD/非当前激活干员被拒；`ActionSpec` 校验/重建及非法值拒绝。
- TILTING SHIELDS：`rollAttackDiceWithPool` 口径（Lethal 5+ → normal、Rending/Severe 停用、6 仍 critical、Punishing 照常）；AOD fighting 与 retaliating 两侧窗口归阵营/初始骰/使用与放弃对照（同种子下使用结果与对手武器无 Lethal 基线逐伤一致，放弃则更高伤害）；使用后进入 Fight CR 窗口且对手骰池带 `noCritConversion`；每 TP 一次、新 TP 重置、未装备/非 AOD/不能 retaliate 不打开；双方 AOD 依次响应与抢答拒绝；窗口快照往返、逐步 `replayGame` 一致、畸形窗口字段被拒、旧状态不含新键。
- 装备选择 UI：默认双方 Legionaries 不显示；切到 AOD 显示 4 项已接入装备，勾选只改草稿并写日志，点「新开一局」写入 `state.equipment`；切回 Legionaries 隐藏且新局不带装备、草稿保留；非法装备被拒；导入快照回填。
- 既有测试同步：`tests/combat.test.ts` 掩体墙夹具改为整段位于目标 1″ 内（原长墙在正确遮蔽规则下会同时造成遮蔽）；`tests/m9Equipment.test.ts` 4 项均 `implemented`、无 `unimplementedReason`。
- `pnpm typecheck`、`pnpm test`（88 文件 854 项）、`pnpm build` 通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 73. M9 打磨：Angels of Death 数据卡专属能力 7 项（Stage 67，已实现）

依据：本地官方 PDF `data/sources/official/teams/angels_of_death.pdf`（gitignored）p.1–3 数据卡原文与 p.10 勘误（`data/parsed/aod-pdfjs.txt` 人工校录；`aod-unicode.txt` 仅作字形交叉核对）与 `eng_02-12_kt_key_downloads_universal_equipment-*.pdf` p.2 EXPLOSIVE GRENADES（`data/parsed/universal-equipment.txt`）。本地官方 PDF 为最高可信度来源，本阶段未依赖二手转录。

口径总则：
- **不新增 `Operative.abilities` 状态键**（沿用 BREACH 的 GRENADIER 词、Fight assist 的 BUTCHER 同口径）：能力归属由数据卡印刷关键词推导，旧状态/旧快照/旧回放不写任何新键，状态哈希不变；引擎不 import 数据层。
- 关键词映射（`src/engine/abilities.ts` `hasAodAbility`）：Heroic Leader / Iron Halo = `ANGEL OF DEATH` + `SPACE MARINE CAPTAIN`；Doctrine Warfare / Chapter Veteran = `ANGEL OF DEATH` + `LEADER` + `SERGEANT`；Grenadier = `ANGEL OF DEATH` + `GRENADIER`；Camo Cloak / OPTICS = `ANGEL OF DEATH` + `ELIMINATOR` + `SNIPER`。9 张数据卡中这些组合唯一确定角色（与 `AOD_DATASHEETS[].abilities` 一一对应）。
- 数据登记：`src/data/angelsOfDeath.ts` 新增 `AOD_ABILITY_RULES`（7 项 `{id,name,text,source,implemented:true,effects}`，原文按 p.1–3 与 p.10 勘误校录）与 `AOD_IMPLEMENTED_ABILITY_IDS`；`AOD_ABILITY_NAMES` 保留。
- 新增可选状态（仅实际使用时写入，快照校验形状并拒绝畸形）：`opticsEffects?: {team,operativeId}[]`、`heroicLeaderUsedThisTp?: Partial<Record<TeamId, "firefight_ploy"|"combat_doctrine"|"adjust_doctrine">>`、`doctrineWarfareUsed?: Partial<Record<TeamId, CombatDoctrineId[]>>`、`ironHaloUsed?: Partial<Record<TeamId, boolean>>`。前两者按 TP 清理（`enterTurningPoint` / Ready step，`opticsEffects` 仅在对应干员下次激活开始时清除、跨 TP 保留），后两者整场保留（`game_end` 清 `optimicsEffects`/`heroicLeaderUsedThisTp` 以外不回滚）。

### 73.1 67a：GRENADIER（[AOD] p.2；[UE] p.2）

- 原文：「This operative can use frag and krak grenades (see universal equipment). Doing so doesn't count towards any limited uses you have (i.e. if you also select those grenades from equipment for other operatives). Whenever it's doing so, improve the Hit stat of that weapon by 1.」
- 数据：新建 `src/data/universalEquipment.ts` 登记 `[UE] p.2` 两枚手雷印刷值——Frag grenade：ATK 4 / HIT 4+ / DMG 2/4 / Range 6"、Blast 2"、Saturate；Krak grenade：ATK 4 / HIT 4+ / DMG 4/5 / Range 6"、Piercing 1、Saturate；`grenadierGrenadeWeapons()` 返回 HIT 3+（4+ 改善 1）的新副本。
- 接入：`roster.ts` `teamOperativeToEngine` 对 `ds.abilities.includes("grenadier")` 的 Angels of Death 干员在武器表末尾追加两枚手雷（默认武器顺序不变，旧状态/非该角色不受影响）。
- **口径与限制**：通用装备的整队战前选择与「整队合计有限次数」台账尚未建模（项目仅有 AOD Faction Equipment 4 项系统）；引擎把 GRENADIER 的手雷视为该干员固有可用武器（每激活仍受「每件远程武器 Shoot 一次」与 Astartes 两次 Shoot 限制，不模拟 Team 级次数池）。

### 73.2 67a：CAMO CLOAK（[AOD] p.3）

- 原文：「Whenever an operative is shooting this operative, ignore the Saturate weapon rule. This operative has the Stealthy CHAPTER TACTIC. If you selected that CHAPTER TACTIC, you can do both of its options (i.e. retain two cover saves – one normal and one critical success).」
- 忽略 Saturate：`camoCloakIgnoresSaturate` 在两条射击防御骰调用点（`resolveShootSequence`、`finishShootAttackStage`）把有效 `saturate` 折算为 false（含手雷/Saturate 武器与 SIEGE SPECIALIST）；AI `defenceExpectation` 同口径。
- 视为拥有 STEALTHY：`tacticStealthyCoverSave` 改为 `hasChapterTactic("stealthy") || camoCloakGrantsStealthy`，所有调用点（防御骰池、AI 估值）自动生效。
- 同时选 STEALTHY 可两项都用：`rollDefenceDiceWithPool` 与 AI 在 `camoCloakDoublesStealthyCoverSave`（拥有 CAMO CLOAK 且 `chapterTactics` 含 `stealthy`）时额外保留 1 枚 normal cover save、少掷 1 枚（`poolCount >= 2` 且非 Brutal；Brutal 下 normal 不能格挡只保留 1 critical；池不足 2 枚只保留 critical）。固定策略口径记于此。

### 73.3 67a：OPTICS（[AOD] p.3；1AP 专属动作）

- 原文：「1AP. Until the start of this operative's next activation, whenever it's shooting, enemy operatives cannot be obscured. This operative cannot perform this action while within control range of an enemy operative.」
- 新增 ActionKind `optics`（`ActionSpec {id,kind:"optics",actorId}`；可重建/校验；非 `unique` 注册表路径）。动作工厂 `opticsAction`：1AP（`OPTICS_AP_COST`）；`canExecute` 要求当前激活/反制中的 ANGEL OF DEATH + ELIMINATOR + SNIPER 干员、Firefight、未处于敌方 control range、该干员当前无生效 OPTICS；引擎闸门按 `OPERATIVE_ACTIONS` 约束「每次激活一次」与 APL。
- 效果：`GameState.opticsEffects`（可多名干员同时存在，如双方各有 Eliminator Sniper）；`isObscured` 对生效持有者作为攻击方直接返回 false（仅射击路径调用 isObscured；与 AUSPEX 叠加时任一即豁免遮蔽）。清除时点：该干员 `setOrder`（下次激活开始）时 `clearOpticsEffectForOperative`；失能移除时 `pruneOpticsEffects`；`game_end` 清理；**不**在 TP 切换时清除（可跨 TP 持续到其下次激活）。反制不是激活，不触发清除。
- 种子/候选：AI 候选枚举器 `addOperativeActions` 为拥有 OPTICS 且当前未生效的激活干员追加候选（UI `legalActionsFor` 共用同一枚举器并过滤合法性）；`KIND_PRIORITY.optics = 6`，AI 可能选择（无 CP 成本、纯收益，不属于「AI 不主动花 CP」限制）。`describeAction` 输出「使用 OPTICS（至其下次激活开始前，射击时敌方不能被遮蔽）」。

### 73.4 67b：DOCTRINE WARFARE（[AOD] p.1–2, p.10）

- 原文（p.10 勘误版）：ASSAULT INTERCESSOR SERGEANT——Assault / Tactical 两项各可每场一次 0CP；INTERCESSOR SERGEANT——Devastator / Tactical 两项各可每场一次 0CP；条件均为「if this operative is in the killzone」。
- 实现：`combatDoctrineCpCost(state, team, doctrine, params)` 查找该阵营**已部署且未失能**的对应军士（关键词推导），若其可折扣 Doctrine 匹配且 `doctrineWarfareUsed[team]` 未含该 Doctrine ⇒ `cp 0, doctrineWarfare: true`；否则 `params.ployCostCp`。`strategicGambit("combat_doctrine")` 增加 `effectiveCost`、`canExecute` 按有效成本校验 CP、`apply` 在 0CP 来自 Doctrine Warfare 时写 `doctrineWarfareUsed`（每项每场一次）；0CP 不写 CP 台账。`heroicLeaderCombatDoctrine` 同样可叠加使用该折扣（优先于消耗 Heroic Leader，见 73.5）。
- 口径：ASSAULT INTERCESSOR 关键词区分两军士；「in the killzone」= `deployed && woundsCurrent > 0`。

### 73.5 67b：HEROIC LEADER（[AOD] p.1, p.10）

- 原文（p.10 勘误版）：「Once per turning point, you can do one of the following: • Use a firefight ploy for 0CP if this is the specified ANGEL OF DEATH operative (excluding Command Re-roll). • Use the Combat Doctrine strategy ploy when you activate a friendly ANGEL OF DEATH operative if this operative is in the killzone and isn't within control range of enemy operatives (pay its CP cost as normal). Note that you cannot do so if you've already used that ploy during this turning point. • Use the Adjust Doctrine firefight ploy for 0CP if this operative is in the killzone and isn't within control range of enemy operatives.」
- 记录：`heroicLeaderUsedThisTp[team]` 三选一（每 TP 一次）；`enterTurningPoint` 与 Ready step 清除。
- 选项 1（specified operative 即 Captain 的 firefight ploy 0CP）：`firefightPloyCpCost` 在既有 CHAPTER RELIQUARIES（Wrath 0CP，优先且不消耗 Heroic Leader）之后判断 `heroicLeaderFirefightDiscount`：Wrath of Vengeance（`pendingWrathOfVengeance.operativeId`）、Transhuman Physiology（`pendingRollWindow(shoot_defence).targetId`）、Adjust Doctrine（当前激活者即 Captain）、Shock Assault（`fight` 变体当前激活者即 Captain）均按「指定干员是 Captain 且在战场」给 0CP。`firefight_ploy` 全部走 `effectiveCost`；`canExecute` 按有效 CP；`apply` 在折扣来自 Heroic Leader 时登记已用并仅扣除实际 CP（Transhuman 的窗口前预扣同步改为有效成本，0CP 不扣）；`Shock Assault` 在 `fight` 工厂内提供 `effectiveCost` 与 apply 登记。0CP 不写 CP 台账。
- 选项 2（激活时使用 Combat Doctrine）：新增 ActionKind `heroic_leader_combat_doctrine`（`ActionSpec {actorId(阵营), doctrine}`；`cpReason:"strategic_gambit"`；`effectiveCost` 走 `combatDoctrineCpCost`）。`canExecute`：Firefight、非反制、`activeTeam===team`、`activeOperativeId` 为友方 AOD 干员且已 `setOrder` 开始激活、**尚未执行任何动作**（`actionsUsed.size===0 && aplSpent===0 && weaponsUsed.length===0`，对齐原文「when you activate」）、本 TP 未用过 Combat Doctrine（`gambitsUsed`）与 Heroic Leader、Captain 已部署且未失能且不在敌方 control range 内、CP 足够。`apply`：写 `combatDoctrine`、向 `gambitsUsed` 追加 `combat_doctrine`（阻断本 TP 再次使用与 Adjust Doctrine 前置一致）、登记 `heroicLeaderUsedThisTp = "combat_doctrine"`；若 `combatDoctrineCpCost` 给出 Doctrine Warfare 0CP 则同步登记 `doctrineWarfareUsed`。UI 在 `engineBridge.ployCandidates` 为满足前置形状的当前激活生成三种 Doctrine 候选（合法性由引擎闸门与 canExecute 过滤）；AI 不生成。
- 选项 3（Adjust Doctrine 0CP）：当前激活者为 Captain 时按选项 1；否则若 Captain 在战场且不在敌方 control range 内，`firefightPloyCpCost` 返回 `heroicLeaderOption:"adjust_doctrine"`（Adjust Doctrine 自身触发条件不变）。
- 与既有 ploy 交互：Wrath 同时满足 CHAPTER RELIQUARIES 与 Heroic Leader 时只取 CHAPTER RELIQUARIES（不消耗 Captain 每 TP 一次）；Combat Doctrine 同时满足 Doctrine Warfare 与 Heroic Leader 时只取 Doctrine Warfare（不消耗 Heroic Leader，仍消耗 Heroic Leader 选项 2 吗？——**口径**：选项 2 是「用 Heroic Leader 的这次机会去使用 Combat Doctrine」，因此无论 CP 是否被 Doctrine Warfare 降为 0，该次使用都会消耗本 TP 的 Heroic Leader 选项并写 `gambitsUsed`；Doctrine Warfare 仅决定 CP 成本）。

### 73.6 67c：IRON HALO（[AOD] p.1）

- 原文：「Once per battle, when an attack dice inflicts Normal Dmg on this operative, you can ignore that inflicted damage.」
- 实现（按既有「can」自动口径：触发该能力的第一枚 Normal Dmg 攻击骰自动被无视）：`ironHaloAvailable(state, op)` = Captain 能力 + `ironHaloUsed[team] !== true`；`ironHaloUsed` 每场一次（每阵营一条，不随 TP 重置）。
- 射击：`resolveShootSequence` 与 `finishShootDefenceStage` 在防御分配后、伤害结算前，若有至少 1 枚未挡住 normal 攻击骰且可触发 ⇒ 伤害减去该武器 `dmgNormal`（下限 0），登记 `ironHaloUsed`；`ShootSequenceResult.ironHalo?: true` 仅触发时写入。仅 critical / Devastating / Hot / Breach 不触发（非 Normal Dmg 攻击骰）；未挡住的 normal 骰多于 1 枚时只无视其中 1 枚。
- Fight：`resolveFightFromAttackDice` 与 Unending Bloodshed 结算 `settleUnendingBloodshed` 的 normal strike 命中 Captain 时，该次 `dmg = 0` 并登记 `ironHaloUsed`，`FightStepLog` 增加可选 `ironHaloIgnored?: true`（与 Disgusting Vigour 互斥：被无视则不再掷 Vigour 骰）。省略了既有固定策略对 Iron Halo 的预判（仍按名义伤害选择 Strike/Block，属工程近似，见 73.8）。

### 73.7 67c：CHAPTER VETERAN（[AOD] p.1–2）

- 原文：「At the end of the Select Operatives step, if this operative is selected for deployment, select one additional CHAPTER TACTIC for it to have for the battle. Unlike primary and secondary CHAPTER TACTICS, you don't have to select the same one for each battle in a campaign or tournament.」
- 数据/军表：`Roster.veteranChapterTactic?: string`（可选，仅 AOD；`validateRoster` 校验白名单、不得与 `roster.chapterTactics` 主/副重复、军表须含拥有 `chapter_veteran` 能力的干员）；`defaultAodAlphaRoster / defaultAodBetaRoster / defaultRosterForTeam` 增加可选 `veteranChapterTactic` 参数；`rosterToOperatives` / `teamOperativeToEngine` 仅把额外战规追加给 `ds.abilities.includes("chapter_veteran")` 的干员（规范化排序去重后写入其 `chapterTactics`，允许 3 项；其它干员仍为主/副 2 项）。快照现有 `chapterTactics` 白名单/去重校验天然接受 3 项。
- UI/会话：`CreateUiGameOptions.alphaVeteranTactic / betaVeteranTactic`；`UiState.alphaVeteranTactic / betaVeteranTactic` 草稿 + `setGameVeteranTactic`（校验该侧默认军表含 Chapter Veteran 干员、白名单、不得与主/副重复；写「切换 CHAPTER VETERAN」/「切换 CHAPTER VETERAN 被拒绝」日志），store `setVeteranTactic`；`buildTeamPickerVM` 按 `teamDefaultHasChapterVeteran` 暴露 `veteranEnabled/veteran`，`GameShell` 为 Beta AOD（默认含 ASSAULT INTERCESSOR SERGEANT；Alpha 默认军表为 Captain 领队无军士）显示 `beta-veteran-tactic` 下拉；主/副选择与已选额外战规冲突时自动清除额外战规；`resetGame` 带入新局；导入快照时 `inferChapterTacticsFromState` 优先取 ≤2 项干员的战规避免第三项污染主/副，`inferVeteranTacticsFromState` 以全队交集差推断额外战规并回填。
- **口径**：默认 AOD Beta 军表（含 Chapter Veteran）之外，ASSAULT INTERCESSOR SERGEANT 可选 Assault/Tactical 的 Doctrine Warfare 折扣、Alpha 默认无军士但自定义导入军表（若包含 INTERCESSOR/ASSAULT INTERCESSOR SERGEANT）同样按关键词生效。

### 73.8 口径与已知近似

- 能力归属按关键词推导（不新增 `Operative.abilities` 键）：若未来出现非标准关键词组合的自定义数据卡，需要同步扩展 `hasAodAbility` 映射（已在代码注释标明）。
- GRENADIER 的手雷为固有武器（不模拟通用装备整队选择/次数池）；如未来接入通用装备系统，应改为由装备次数台账约束（当前口径与「不需要占用你的有限次数」一致但默认总会携带）。
- IRON HALO 固定策略未预判（按既有伤害选 Strike/Block 后再无视首枚 Normal Dmg），且「can ignore」按自动首个 Normal Dmg 口径；若官方 FAQ 或玩家需要选择时机，可改为窗口动作。
- CAMO CLOAK + STEALTHY 双 cover save 在 Brutal 下只保留 critical；池不足 2 枚时只保留 critical（固定策略）。
- OPTICS 与 AUSPEX 均按固定自动豁免遮蔽实现（前者动作、后者 Shoot 变体）；`opticsEffects` 跨 TP 持续到下次激活，期间若该干员在 TP 结束前未再激活则保留到下一 TP（符合原文「Until the start of this operative's next activation」）。
- HEROIC LEADER 选项 1 对「specified ANGEL OF DEATH operative」的认定限定为本项目已接入的 AOD firefight ploy 变体（Wrath / Transhuman / Adjust / Shock Assault）；Legionaries ploy 不在范围内。Command Re-roll 明确排除（不折扣）。
- HEROIC LEADER 选项 2 的「when you activate」按「已 setOrder 且尚未执行任何动作」实现；反制不是激活，不可用。
- 所有新状态键可选且仅触发时写入；旧状态/旧快照/旧回放（未使用能力时）哈希不变；冻结 133 步回放终局哈希不变。

### 73.9 测试与验收（新增 23 项：`tests/m9AodAbilities.test.ts` 21 + `tests/m9AodAbilitiesUi.test.tsx` 2；全量 90 文件 877 项）

- 数据：`AOD_ABILITY_RULES` 7 项全部 implemented、原文/来源/effects 完整，覆盖全部数据卡 abilities。
- GRENADIER：军表转换追加两枚手雷（HIT 3+、ATK 4、Range 6"、Blast 2"/Saturate 与 Piercing 1/Saturate），非 GRENADIER 不追加。
- CAMO CLOAK：视为 STEALTHY；忽略 Saturate 并保留 critical cover save；同时选 STEALTHY 双保留（含 Brutal 只留 critical、池不足/未选 STEALTHY 不双保留）；实际射击序列掩体保留。
- OPTICS：候选/成本/描述；敌方 control range 内不可用；拒绝不改状态；ActionSpec 校验/重建；使用写 `opticsEffects` + AP + actionsUsed；射击不再遮蔽（其他干员仍遮蔽）；`resolveShootSequence` 保留 critical；快照往返哈希一致；重复使用被拒；跨 TP 保留、下次 `setOrder` 清除；畸形/空/重复 `opticsEffects` 被拒。
- DOCTRINE WARFARE：IS（Devastator/Tactical 0CP、Assault 1CP）与 AIS（Assault/Tactical 0CP、Devastator 1CP）；每项每场一次；未部署/失能/非军士不折扣；1CP 台账。
- HEROIC LEADER：选项 1（Wrath 0CP、每 TP 仅一次、CP 重用时 1CP 台账；Transhuman 0CP 真实窗口；Shock Assault 0CP 与已用后 1CP）；选项 2（正常 1CP、写 gambitsUsed/combatDoctrine/heroicLeaderUsedThisTp；动作后/已用 Combat Doctrine/Captain 在敌方 control range/已用 Heroic Leader/反制中均被拒；ActionSpec 校验重建；TP 清理）；选项 3（Adjust Doctrine 0CP 并登记；敌方靠近/Captain 失能不折扣）。
- IRON HALO：射击路径（首枚 normal 减 dmgNormal、多发只减一枚、第二次不复触发、仅 critical 不触发、非 Captain 不触发）；掷骰窗口关闭后路径（减伤、`ironHaloUsed`、伤害 0）；Fight normal strike 无视与日志 `ironHaloIgnored`、已用后恢复；快照往返与畸形拒绝。
- CHAPTER VETERAN：Beta 默认军表 + veteran ⇒ 军士 3 项、其余 2 项，第三项 STEALTHY 在防御骰生效；`validateRoster` 拒绝重复/未知/非 AOD/无军士；非 Chapter Veteran 干员不追加、非 AOD 传入抛错；快照往返保留 3 项。
- UI（jsdom）：Beta 切 AOD 显示额外战规下拉（Alpha 默认无）；只改草稿、日志/notice；与主/副重复被拒；点「新开一局」军士 3 项；导入快照回填额外战规且主/副不被第三项污染。
- `pnpm typecheck`、`pnpm test`（90 文件 877 项）、`pnpm build` 通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 74. S3 任务模式线 · S3-0 设计探针与 go/no-go（只分析，不改引擎；2026-12-23）

来源：
- **本地官方 PDF**（最高可信度，gitignored）：`data/sources/official/missions/approved_ops_2026.pdf` 与 `data/parsed/approved-ops.txt`（12 页 Tournament Companion）——仅含赛事框架、Killzone: Hivesprawl 全部地形规则（p.5–7）、地图键（p.8–9）、6 张 Hivesprawl 地图页（p.10–12，**图片 + 1″ 网格 + 字母件号，无文本坐标**）。parsed 文本在 p.10–12 只抽出字母与标题，证实坐标必须从图像标定。
- **二手转录（待官方卡包核对）**：Wahapedia `https://wahapedia.ru/kill-team3/the-rules/approved-ops-2026`（抓取日期 2026-12-23）——Approved Ops 2026 的 Set Up / Kill Op / 9 Crit Ops / 12 Tac Ops / Primary Op / 6VP 上限 / initiative 卡规则；该页 Kill Op 等级表在原网页列头串联，抓取结果的等级列顺序为还原推断，**必须用官方卡包核对**。
- 本地 `data/sources/official/` 中**没有** Approved Ops 2026 实体卡包/地图折页原文；`core-rules-update-log.txt` 不含任务规则。

### 74.1 Approved Ops 2026 规则台账（二手摘要，供 S3-1/S3-2 数据草案）

**Set Up（5 步）**：① 选择 Kill Team、killzone/地形、**共同 Crit Op** 并布置 objective markers（除 Bheta-Decima 外均在地面；坐标系/归属按中线与领地划分为「己方目标标记 / 中央目标标记 / 对手目标标记」）；roll-off 胜者决定 initiative；先手者选 drop zone，对手获得 **Re-roll initiative 卡**。② Select Operatives：同时揭示；各选至多 4 项装备；双方起始 **2CP**；各从**己方 Kill Team 的 archetype** 中秘密选 1 项 **Tac Op**。③ Set Up Operatives：先手开始交替布置战前装备与 1/3 干员（Conceal）。④ Play the Battle：每 TP 掷先手（平手不重掷），**败者**从 TP2 起获得等于 TP 数的 initiative 卡（TP2 = +2/-2，TP3 = +3/-3，TP4 无卡；TP1 先手选 drop zone 后对手得 Re-roll 卡），从败者开始交替使用先手卡或 pass 直至连续 pass；修正可超出 1–6；Re-roll 取代此前全部修正；平手时「当前没有先手的一方」视为胜者；TP1 作为必需 STRATEGIC GAMBIT 双方秘密选择 **Primary Op**（Crit / Kill / Tac 三选一）；每项行动（Crit / Kill / Tac）每名玩家**至多 6VP**。⑤ End：同时揭示 Primary Op，按该 Op 已得分值**一半向上取整**追加 VP；VP 多者胜、平局 draw；一方场上无干员时另一方逐个打完剩余 TP。

**Kill Op**：起始 kill grade 0；敌方干员失能累计达到阈值升到 1–5 级，每次升级 +1VP，终局时 kill grade 高于对手再 +1VP。等级阈值按**敌方初始干员数** 5–14 行（二手还原表见 §74.5，待官方核对；本项目现有两队初始均为 6 人 ⇒ 等级 1/2/3/4/5 阈值 1/2/3/5/6）。

**9 个 Crit Ops**（每个含 1AP 任务动作与每 TP/终局 VP；任务动作通用限制：注明「第一回合内不可」「敌方 control range 内不可」按原文逐项）：
1. **Secure**：Secure(1AP, 控制目标标记、TP1 不可、敌方 control range 内不可)；TP1 后每 TP 末：控制任意目标标记 +1VP，控制数多于对手再 +1VP。
2. **Loot**：Loot(1AP, 控制、TP1 不可、敌方 control range 内不可、该标记本 TP 已被 loot 不可)；每次 Loot +1VP（每 TP 上限 2VP）。
3. **Transmission**：Initiate Transmission(1AP, 控制、TP1 不可、敌方 control range 内不可)；每 TP 末：控制任意 transmitting 标记 +1VP、多于对手再 +1VP（注：核心引擎已实现 TRANSMISSION 任务动作与 transmitting VP 规则，S3-1 需按「每 TP 上限 6VP + 新标记规则」对齐）。
4. **Align Data-Spirits**：TP1 后每 TP Ready step 己方控制标记 aligned；Convert Data-Spirit(1AP, 控制、TP1 不可、敌方 control range 内不可)：取消敌方 aligned 或使未 aligned 本 TP 己方 aligned；每 TP 末每个己方 aligned 标记 +1VP，上限 2VP/TP。
5. **Sacred Ground**：TP1 后每 TP 末己方控制且未奉献的标记被奉献；Desecrate(1AP, 控制敌方已奉献标记、TP1 不可、敌方争夺该标记不可、敌方 control range 内不可)；每 TP 末每个己方奉献且控制的标记 +1VP，每次 Desecrate +1VP。
6. **Key Extraction**：Extract Key(1AP, 控制**对手目标标记**、TP1 不可、敌方 control range 内不可、整场一次)：己方持有 Key 任务标记；携带者不能 Dash、不能被移出并重置于 >6″；VP：TP1 后每 TP 末控制标记多于对手 +1VP；每次 Extract Key +1VP；终局若己方争夺己方 Key 标记（未执行则对手目标标记）+1VP、控制则 +2VP。
7. **Signal Pulse**：Direct Signal(1AP, 控制、TP1 不可、敌方 control range 内不可、本 TP 己方已执行过不可、该标记已被 activated 不可)；每次 Direct Signal：控制 2 个目标标记 +1VP、控制 3 个改为 +2VP；TP1 后每 TP 末控制任意 activated 标记 +1VP。
8. **Unlock Archeotech**：开局各玩家目标标记带 Unlock token；Input Code(1AP, 控制**己方目标标记**、TP1 不可、敌方 control range 内不可)：己方 Unlock token 移到中央或**对手目标标记**；VP：TP1 后每 TP 末控制标记多于对手 +1VP；整场首次 Input Code：置中央 +1VP、置对手标记 +2VP；终局控制带己方 Unlock token 的标记：中央 +2VP、对手标记 +3VP。
9. **Sequence Code**：TP1 后每 TP Ready step 从先手开始各自为己方目标标记分配 1–6 代码数字（本 TP 不能重复已分配数字），先手为中央标记分配；每 TP 末己方控制标记上的代码数字进入己方 Code Sequence，其余清除；终局去重排序后最长连续段长度 = VP。

**12 个 Tac Ops（按 archetype 4×3；先接现有两队可用 6 项：Security 3 + Seek & Destroy 3）**：Infiltration—Sabotage / Place Devices / Intercept Enemy Plans；Recon—Scout Ahead / Flare Signal / Scan Enemy Position；**Security—Seekers / Secure Perimeter / Ritual**；**Seek & Destroy—Targeted for Elimination / Blood Rites / Trophies**。各自含 Reveal 时机、附加规则（任务标记/Strategic Gambit 选择对象/放置限制）与 VP 条件（详见 §74.5 台账，待官方卡包核对全文）。

**Primary Op**：TP1 必需 Strategic Gambit 秘密三选一；终局揭示并 +⌈该 Op 得分 / 2⌉ VP（该 Op 得分受 6VP 上限约束）。**6VP 上限**：每项行动（Crit / Kill / Tac）每名玩家独立 6VP 上限；Primary Op 追加 VP 不占该上限（原文「additional VP from that op」口径按原文，待官方 FAQ 确认）。

### 74.2 地形模型扩展最小方案（面向 Hivesprawl，向后兼容）

官方 Companion p.5–7（本地 PDF，可信）列出 Hivesprawl 11 类件与规则：
- Manufactorum ruin（4）：A 上层 = Vantage + Ceiling；B 门 = Accessible + Heavy（control range 判定可见性时忽略门）；C 上层城墙 = Light（其余 Heavy）；D A/C 的 Vantage 边缘破损矮墙 = Insignificant + Exposed；上层地板小缺口 = Blocking。
- Capacitor cluster：Heavy；Generator shrine：Heavy + Electrified；Shock array：Electrified + Obscuring，**既非 Light 也非 Heavy、不提供 cover**；Galvanic pylon（2）：塔间管线 = Ceiling，其余 Heavy；Rockcrete barricade（2）：Light（脚 Exposed + Insignificant）；Ruin corner（4）：Light。
- 新规则族：**Electrified**（攀爬该地形时受 D3+1 伤害）；**Obscuring**（射击时若该地形**完全 intervening**，目标被 obscured）。

建议最小扩展（不改既有 `TerrainFeature` 必填字段；新增全部可选）：
1. `TerrainFeature.parts?: TerrainPart[]`：每个 part 含 `id`、`kind`（沿用/扩展 kind：light/heavy/blocking/vantage/ceiling/exposed/insignificant/accessible/obscuring/electrified）、`elevationIn?`、`level?`、`outline`（兼容现有多边形）、`traits?`（如 `door`、`vantageEdgeLight`、`floorGapBlocking`、`feetInsignificant`）、`blocksLineOfSight?`；无 `parts` 的旧地形按现有单 kind 逻辑处理（旧状态哈希不变）。
2. 规则判定扩展点：`coverProfile` 按 part 汇聚 Heavy/Light 来源（Shock array 不参与）；`isObscured` 增加 Obscuring「wholly intervening」判定（可用整件轮廓所有采样视线均穿过该件为近似，注意与既有 1″ 例外区分——Obscuring 无 1″ 豁免，待核对原文/FAQ）；`climb` 类移动（若未来有攀爬动作/垂直距离模型）触发 Electrified D3+1；Ceiling 仅作为上层遮挡/高度参考，不进入 2D 现有视线时按文档声明简化。
3. 依赖评估：**Electrified 需先有攀爬/垂直移动模型**（当前引擎无攀爬动作与高度；疑似仅在「攀爬」动作/地形规则下触发，Hivesprawl 现有移动动作是否触发需官方核对）；**Obscuring** 可复用 `isObscured` 管线但需新增「整件完全 intervening」判定；**Vantage/Ceiling/门/地板缺口** 需要区分 part 的 LOS 与 cover 来源，影响 `visibilityRatio`、`coverProfile` 与移动合法性（少量改动集中在 engine.ts / combat.ts，测试面大）。
4. 不做出其它 killzone 泛化（PLAN §6 R5）；所有新字段可选、仅新地图数据写入，旧开放对战/旧任务状态哈希不变。

### 74.3 地图转译样本评估（Hivesprawl Map 1）

- 本地官方 PDF p.10–12 的 6 张地图为**图片 + 1″ 网格 + A–M 字母件号 + objective/drop zone/territory 色带**；`approved-ops.txt` 仅抽出标题与字母（如 `K C A M E I L J F M H G B D K MISSION MAP 2`），**无坐标、无多边形**；本地环境当前无 `pdftoppm`/`mutool`/`pdfjs-dist`/PIL 等渲染与图像工具，未在本轮执行栅格标定，也未产出叠加校验图（PLAN §6 S3-0 交付物 3 未完成）。
- 建议流程（待执行）：临时目录安装/调用 pdfjs-dist 渲染 p.10 → 以 1″ 网格标定（棋盘 30″×22″，目标 0.25″ 精度）→ 人工/视觉辅助读件号位置与轮廓 → 输出 `{mapKey, sourcePage, sourceVersion, grid: {cellIn:1}, terrain: [{letter, kind, parts}], objectives: [{x,y}], dropZones, territories, centreline}` 派生 JSON（**图片不入库**）→ 生成叠加对照图人工复核并签字记录到 rules-notes。
- 现状结论：地图数据管线**未就绪**；不得编造坐标（G4/G5）。

### 74.4 go/no-go 判据与结论（按 PLAN §6 S3-0）

| 判据 | 结论 | 说明 |
|---|---|---|
| ① 地图标定可复现且人工复核通过 | **NO-GO（本轮）** | 本地无渲染工具链；地图为图片、无文本坐标；样本未产出；需要专用渲染 + 人工复核阶段 |
| ② 地形扩展可在 ≤2 个阶段内落地且不破坏既有规则测试 | **有条件可行** | `TerrainPart` 可选扩展 + Obscuring 判定可复用既有管线；但 Electrified 依赖缺失的攀爬/垂直模型，Vantage/Ceiling/门/地板缺口需改 LOS/cover 并做大回归，实际工作量接近/超过 2 个阶段 |
| ③ 官方/二手规则差异在可接受范围 | **未满足（待核）** | Approved Ops 规则全文来自 Wahapedia 二手转录（本地无卡包原文）；Kill Op 表存在列头串联需还原；Primary Op 是否占 6VP 上限、Sequence Code 分配细节、Tac Op 全文均待官方卡包/FAQ 核对 |

**S3-0 结论：整体 NO-GO（暂停 S3 引擎与地图实现，等待资料与工具链）。** 按 PLAN G7：若后续确认接受「仅做 S3-1/S3-2 ops 框架（合成地图测试），暂缓真实地图」，可基于 §74.1 台账启动 S3-1（Kill Op / Crit Op 1–3 / Primary Op / 6VP 上限），但须先把待核项用官方卡包核对并记录；S3-3（真实地图）在拿到可复核坐标前不启动。

### 74.5 待核清单（进入 S3-1 前必须确认）

1. 官方 Approved Ops 2026 卡包/规则卡原文：Kill Op 5–14 人阈值表逐格核对（尤其 7–14 人行与列头）、9 Crit Op / 12 Tac Op 全文（关键词如「first turning point」的判定、任务动作限制、每 TP 上限）、Primary Op 是否受 6VP 上限与终局追加口径、initiative 卡发卡/否决/平手规则。
2. 地图 1–6 的 1″ 栅格标定样本与人工复核记录（图片不入库）。
3. Hivesprawl 特殊地形规则与现有引擎动作集的对应：攀爬/Electrified 触发条件、Obscuring「wholly intervening」的精确判定、Vantage/Ceiling/门/地板缺口对 visibility/cover/移动的影响；是否需先实现攀爬/高度模型。
4. 现有两队（Legionaries / Angels of Death）archetype：Security、Seek & Destroy 各 3 张 Tac Op 可先接；Recon/Infiltration 留数据占位。
5. 现有引擎 `missionRules` 的 Hivestorm 口径与 Approved Ops 的差异（Transmission 标记规则、VP 上限、Primary Op 追加、kill grade 触发时点与失能顺序、双方同时失能/平局）。

## 75. M9 打磨：LEGIONARIES 数据卡专属能力（Stage 68，已实现）

依据：本地官方 PDF `data/sources/official/teams/legionaries.pdf`（gitignored）p.1–3 数据卡——**能力文本框使用自定义字体，`data/parsed/legionaries*.txt` 抽出为乱码**；能力原文经 Warhammer Community 官方团队规则页 `eng_kt_teamrules_legionaries_jan25`（含 Update 1.0 勘误）与 BattleScribe 数据（newrecruit / ktdash）交叉转录，标注为二手转录、待官方卡包核对。本节补全 §54 的 Butcher 条款与整体缺口清单。

### 75.1 口径总则

- **能力归属按数据卡印刷关键词推导**（`src/engine/abilities.ts` `hasLegionaryAbility`，与 Stage 67 AOD 同口径）：ASPIRING CHAMPION → In the Eyes of the Gods；CHOSEN → Daemonic Aura / Soul Gorge；ANOINTED → Unleash Daemon；BALEFIRE ACOLYTE → Siphon Life；BUTCHER → Devastating Onslaught；ICON BEARER → Icon Bearer / Favoured of the Dark Gods；SHRIVETALON → Vicious Reflexes / Horrifying Dismemberment / Grisly Mark；WARRIOR → Infernal Pact（Stage 57 已接入）。9 张数据卡中这些关键词组合唯一确定角色。
- **门控**：`GameState.legionaryAbilities?: true`（可选键）。`OpenPlaySetup.legionaryAbilities` 缺省启用 ⇒ `createOpenPlayGame` 写入 true（UI `createUiGame`、`createMissionGame`、AI `runAiGame`、`playGame` 等新对局构建器同口径）；冻结旧回放等历史口径显式传 `false` 时不写键（与 `baseRadiusIn: 1` 的显式历史覆盖同惯例）⇒ 所有被动能力不触发、动作不可用，**旧状态 / 旧快照 / 冻结 133 步回放哈希不变**。导入 Stage 68 之前的旧快照不含该键 ⇒ 能力不生效；`restoreSessionSnapshot` 的 initial 重建因此哈希不一致时按既有口径退化为终局快照口径（与 Stage 66 `equipment` 的可选键门控一致）。
- **数据登记**：`src/data/legionaries.ts` 新增 `LEGIONARY_ABILITY_RULES`（12 项 `{id,name,text,source,implemented,unimplementedReason?,effects}`）与 `LEGIONARY_IMPLEMENTED_ABILITY_IDS`（8 项）。
- **中央击杀钩子**：`combat.ts` `handleKillTriggers(state, killerId, victimId, kind)` 由 `recordDamage` 在目标刚扣到 0 伤时调用（任何伤害来源：shoot / fight / devastating / hot / breach；双方位姿仍可读，随后才 `removeIncapacitated`）。Eyes of the Gods 任何来源触发；Horrifying Dismemberment 仅 `kind === "fight"`。

### 75.2 IN THE EYES OF THE GODS（Aspiring Champion，每 TP 一次）

- 原文（官方 Jan-25 团队规则页口径；ktdash 等转写为「每次激活」版本，按官方版实现）：「Once per Turning Point, if this operative incapacitates an enemy operative, add 1 to its APL stat until the end of the Turning Point.」
- 状态：`eyesOfTheGodsUsed?: Partial<Record<TeamId, true>>`（TP 级，`enterTurningPoint` / Ready step / `game_end` 清理）+ `Operative.aplBonusThisTp?: number`（可选键；RESOLUTE 经 `effectiveApl` 既有口径忽略）。
- 结算：击杀钩子中 Champion 阵营未用 → 写使用记录、`aplBonusThisTp += 1`；`effectiveApl = base + aplBonusThisActivation + aplBonusThisTp − Stun − penalties`（下限 0）。

### 75.3 DAEMONIC AURA（Chosen）

- 原文：「Whenever an enemy operative performs the Fall Back action while within control range of this operative, you can use this rule. If you do, roll one D6: on a 3+, that enemy operative cannot perform that action during that activation/counteraction (the AP spent on it is refunded).」
- 实现：`fallBack.apply` 开头（传送与非传送两分支前）检查「敌方 CHOSEN 在场、Fall Back 者在其 control range 内」→ 掷 1D6，3+ 时返回 `{aborted, reason}`。`commit` 对 aborted 的语义是「什么都不做」：动作未发生、AP 未消耗、RNG 消耗随克隆状态一并丢弃。
- **口径（工程近似，记入待核对）**：确定性引擎下同一局面重试得到同一掷点——即「该局面的 aura 掷骰」是状态的确定函数；玩家改变局面（或被其他效果移动）后才会重新掷。`canExecute` 不预掷（候选仍出现，提交时以 detail 说明）。

### 75.4 SOUL GORGE（Chosen，Update 1.0）

- 原文（Update 1.0）：「After this operative fights or retaliates, if it isn't incapacitated, but it incapacitated an enemy operative or inflicted Critical Dmg during that sequence, it regains up to D3+1 lost wounds.」
- 实现：`maybeSoulGorge` 在 Fight 序列**完全结束**的两条收尾路径结算（`resolveFightFromAttackDice` 最终返回前、`settleUnendingBloodshed` 最终返回前；Unending Bloodshed 暂停点不结算）。条件：Chosen 未失能 且（对手在本次移除的失能名单中 或 本序列 log 中 Chosen 有 critical strike）。固定策略：回复 `min(已损伤口, D3+1)`（D3 = ceil(D6/2)）。
- 击杀归属口径：对「对手」的全部伤害都来自对手的战斗打击（Chosen 的 strikes / devastating-to-target），故「对手在失能名单」即 Chosen 击杀；对第三方的 Devastating 击杀不纳入（近似，见 75.8）。

### 75.5 UNLEASH DAEMON（Anointed，每场一次）

- 原文（Update 1.0 后合并）：「Once per battle, when this operative is activated, you can use this rule. If you do, until the end of the battle: this operative cannot perform the Pick Up Marker or mission actions (excluding Operate Hatch); Normal and Critical Dmg of 4 or more inflicts 1 less damage on this operative (NURGLE：单枚攻击骰的伤害合计至多 −1)；its daemonic claw has the Ceaseless and Lethal 5+ weapon rules.」
- 动作：新 ActionKind `unleash_daemon`（0AP；`activationGate` 要求 Firefight、非反制、当前激活者即使用者；`canExecute` 另查 ANOINTED 关键词、每场一次、门控）。写 `unleashDaemonUsed` / `unleashDaemonActive`（按干员 id；整场保留）。任务 marker 禁令在开放对战引擎无效果（未建模，见 75.7）。
- 伤害减免：`unleashDaemonReduceDamage` 覆盖射击主/次要目标（`resolveShootSequence`、`finishShootDefenceStage`）、Fight strike（`resolveFightFromAttackDice` 循环、`settleUnendingBloodshed`）、Devastating（toTarget 与 toOthers）。NURGLE 与 Disgusting Vigour 的「合计至多 −1」：strike 路径按该枚骰的 vigour 结果精确判定；射击路径 vigour 为整段合计，按「任一枚被 vigour 减过则跳过 daemon 减免」整段近似（见 75.8）。
- 武器增强：`withDaemonClawRules` 在 Fight 掷骰武器准备（`prepareFightRolls`，经 `markAttackWeapon` 后）为 `daemonic_claw` 追加 Ceaseless + Lethal 5+（去重）；仅影响掷骰阶段（分类/重掷），结果与伤害武器不变。

### 75.6 SIPHON LIFE（Balefire Acolyte）

- 原文：「When you select this weapon, you can use this rule. If you do, at the start of the Resolve Attack Dice step, select one friendly LEGIONARY operative visible to and within 6" of this operative. For each attack die you resolve during that step that inflicts damage, that friendly operative regains 1 lost wound, or D3 lost wounds if it was a critical success. You cannot use this weapon rule more than once per Turning Point.」
- **不改数据武器档案**（`siphon_life` 不写入 `life_siphon` / `fell_dagger` 的 rules 数组，避免冻结回放的武器哈希变化）；引擎按 `isSiphonLifeWeapon`（门控 + BALEFIRE ACOLYTE 关键词 + 固定武器 id）推导。快照武器规则白名单仍登记 `siphon_life` 以备未来数据驱动。
- 目标选择固定策略：可见、基座间距 ≤6″、未满血的友方 LEGIONARY（含 Acolyte 自己）中缺伤口最多者，并列取 id 最小；无候选时**不使用**（不消耗每 TP 一次）。
- 结算：`siphonLifeUsedThisTp`（TP 级）——射击两条路径按未挡住骰计数（normal 各回 1、critical 逐骰掷 D3）；Fight 按 Acolyte 的每次造成伤害的 strike（normal 回 1、critical 回 D3）。生命回复直接改 `woundsCurrent`（上限 `woundsMax`），不进 FightStepLog。

### 75.7 显式未接入（implemented:false，含原因）

> 2026-12-24 更新（Stage 69 §77 / Stage 70 §78）：下列 `DEVASTATING ONSLAUGHT` 第二条已按本地官方 [LG] p.2 全文核实并接入；随后 Stage 70 按同一官方 p.2 原文接入 `ICON BEARER` 与 `FAVOURED OF THE DARK GODS`（AO marker 控制与 Ready step 已接通，见 §78）。三项均从显式未接入清单移出，现仅剩：
- `GRISLY MARK`（2AP 放置 Grisly marker；敌方 Pick Up Marker/任务动作额外 1AP；控制判定敌方 contest APL −1）：依赖 marker 系统。

### 75.8 口径与已知近似

- 击杀归属：`recordDamage` 层只保留「刚扣到 0」时点与来源 id；Soul Gorge 的击杀判定用「对手在失能名单」近似（对手的全部伤害都来自对手的战斗打击）；第三方 Devastating 击杀不计入 Chosen 的 Soul Gorge 条件。
- Unleash Daemon 伤害减免与 Vigour 的 NURGLE 合计口径：Fight/UB strike 逐枚精确；射击整段近似（多骰 vigour 部分命中时可能少减或多减 1，见 75.5）。
- Siphon Life 的「开始时选择目标」被合并进结算时点（固定策略无行为差异：同一目标贯穿该步骤）；射击的 heal 不写 `ShootSequenceResult`、Fight 的 heal 不写 `FightStepLog`（伤口变化即可见，避免日志形状变更）。
- Daemonic Aura 的 abort 掷骰不可重放观测（aborted 步骤不入回放；同一局面重试同掷点），见 75.3。
- `OpticsEffectState`/AUSPEX 式的「持续效果」状态未引入新键——`aplBonusThisTp` 挂在干员上、其余记录挂在 GameState；快照校验：`legionaryAbilities` 存在时必须为 true；`unleashDaemonUsed`/`unleashDaemonActive` 键必须是存在的干员 id 且值布尔；TP 级记录键必须为已知阵营布尔。

### 75.9 测试与验收（新增 12 项：`tests/m9LegionaryAbilities.test.ts`；全量 91 文件 889 项）

- 数据：12 项登记（8 项 implemented / 4 项显式未接入含原因）与关键词推导。
- Eyes of the Gods：射击击杀 → 使用记录 + `aplBonusThisTp` + `effectiveApl`/`aplRemaining` +1；每 TP 一次；TP 清理；门控关闭与非 Champion 不触发（Astartes 两次 Shoot 经测试夹具显式开启）。
- Horrifying Dismemberment：近战击杀 → 3″ 内可见另一敌方 APL −1（复用 aplPenalties 生命周期）；门控关闭/射击击杀/无候选均不触发。
- Soul Gorge：击杀回复 D3+1（封顶缺口）；Update 1.0 的 critical 条款；无 crit 无击杀不回复。
- Vicious Reflexes：反击时防守方先结算第一枚攻击骰；非 Shrivetalon / 门控关闭仍攻击方先。
- Daemonic Aura：3+ 取消（aborted、哈希与 RNG 不变、AP 不消耗）；掷点不足照常执行；门控关闭不掷。
- Unleash Daemon：0AP、每场一次、ActionSpec 校验/重建、门控关闭不可用；Claw Lethal 5+（掷 5 → critical，未启用时 normal）；受伤 Dmg ≥4 −1 与未启用对照。
- Siphon Life：射击（normal 逐骰 +1 确定性）回复、每 TP 一次、无候选不消耗、门控关闭不回复；Fell Dagger 近战逐 strike 回复；快照往返含全部新键、畸形（未知阵营/未知干员/空对象/false 门控）被拒。
- `pnpm typecheck`、`pnpm test`（91 文件 889 项）、`pnpm build` 通过；冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。

## 76. S3-1 · Approved Ops 2026 P0 来源与核验台账（二手转录，待官方原文；2026-12-23）

本节为 Approved Ops 2026 规则数据的 P0 来源/核验底账：固定官方材料实际覆盖范围、二手证据链、相对 §74 的校正与尚未决的工程假设。**截至 2026-12-23 未取得官方免费完整卡牌规则全文、官方 FAQ/errata 或实体卡包原件；不得把 Wahapedia、GitHub 社区数据或本节的转录与推断称为「官方规则」。** §74 历史记录保持原样，本节只追加校正与补充。AO 规则引擎只在**合成地图/测试夹具**上落地与验证，不对 Hivesprawl 等真实地图的地形、坐标、几何、部署区或可见性作任何结论。

### 76.1 来源分级与证据边界

| 来源 | 定位 | 可确认内容 | 限制（不能据此主张） |
|---|---|---|---|
| 本地官方 `data/sources/official/missions/approved_ops_2026.pdf`（12 页，gitignored；解析 `data/parsed/approved-ops.txt`） | 官方一手文件，非卡牌全文 | 赛事/任务包框架；Killzone: Hivesprawl 地形规则 p.5–7；地图键 p.8–9；6 张地图 p.10–12（图片、1″ 网格、字母件号） | **不含 9 Crit Ops / 12 Tac Ops / Primary Op / Kill Op 卡牌规则全文**；p.10–12 解析文本只有字母与标题、无坐标；不能用于核定卡牌 VP、阈值或任务动作 |
| 官方预览 `https://www.warhammer-community.com/en-gb/articles/kgxjgcwa/shake-up-your-games-with-kill-team-approved-ops-2026/`（2026-12-04） | 官方发布文章/预览，非规则正文或勘误 | 确认 6 个新 Crit Ops、12 个新 Tac Ops、四 archetype 各 3；仅 Secure、Loot、Transmission 三张经典 Crit Op 保留（合计 9 Crit Ops）；给出 Sequence Code、Blood Rites 等示例，Blood Rites 段使用 "ceremony mission markers" | 只有数量、概览与举例，**无完整规则文本**，不覆盖全部 VP/阈值/回合细节；不能单独作为卡文依据 |
| 二手全文转录 `https://wahapedia.ru/kill-team3/the-rules/approved-ops-2026`（访问 2026-12-23） | **二手社区转录**，P0 规则文本主要参考 | Set Up、initiative 发卡/使用/平手；Kill Op 阈值表与 +1VP；9 Crit Ops、12 Tac Ops；Primary Op 与每 op 6VP 上限；四张 initiative 卡及 12 个 Tac Op 等内容 | 非官方，无原文影印对照；Kill 表列头串联、行序系还原推断；全部卡文待官方核对；不得称为官方 |
| GitHub `https://github.com/xDavidLeon/killteamjson/pull/19` `en/packs/ops_2026.json`，blob sha `c83504a65c9b1db76f6f90f1adef3edff420eb04`，ref `f962872198122ac077e8de3e25758a39bf6180f0`（PR 2026-12-10 合并） | 社区二手结构化转录（PR 称据卡手录） | 9 Crit / 12 Tac 的名称、actions、VP 文本；PR 正文明确写 Transmission 删除 2025 的 "max 2VP per turning point"；明确注明 Blood Rites 印文 Ritual/Ceremony 混用且保留原文 | 非官方；与 Tabletop Battles 在 Transmission 上冲突；Blood Rites 内部矛盾无法据此裁决；Kill Op 阈值不在社区 ops 数组内（当前取自 Wahapedia） |
| 本地 `data/sources/ops_2026.community.json`（gitignored） | 上述 PR 数据的本地核对快照（`ops[]` + `actions[]`，558 行） | 可直接检索 Transmission 无每 TP 2VP 上限句、Blood Rites 的 Ceremony/Ritual 文本；与上游文件内容一致，仅末尾换行差异（本地保存无末尾 LF，所以本地 `git hash-object` 为 `29193d9a8e596ba28168af98824b3acbb69ac1ef`，PR blob sha 为 `c83504...`） | 非官方；上游版本定位以 PR/ref/blob sha 为准；本地 hash 不替代上游指纹；不作官方证据 |
| Tabletop Battles 评测 `https://www.tabletopbattles.com/tabletop-battles-reviews-kill-team-approved-ops-2026`（2026-12-05） | 二手社区评测，非规则文本 | 独立佐证 **6 人队 Kill grade 3 阈值=3**（2025 为 4）；并称 Crit Ops 1–3（Secure、Loot、Transmission）与旧版大体相同 | 无逐条规则原文、无裁决力；不能证明其余 Kill 阈值；其 Transmission 评价与新版转录冲突，只能作线索 |

证据强度：官方一手仅覆盖框架/地形/地图；数量结构有官方预览与二手转录互证；**所有逐条卡牌规则（动作、VP、Kill 阈值细目、Primary 上限）目前均为二手转录或工程推断**。

### 76.2 关键校正与已固定口径

- **Initiative 卡（校正 §74.1）**：Set Up 的 roll-off 决定谁有 initiative，有 initiative 者选 drop zone，其对手获得 `Re-roll initiative card`。之后**每个 TP（包括 TP1）**都 roll-off 定 initiative，平手不重掷；修正可超出 1–6；若在修正后使用 Re-roll，新结果取代此前修正；平手时当前无 initiative 的一方为胜者。**除 TP4 外，roll-off 败者获得等于 TP 数的 initiative 卡：TP1 `+1/-1`、TP2 `+2/-2`、TP3 `+3/-3`；TP4 不发卡。** 所以不是「TP1 没有 TP 卡、只有 Re-roll」：开局未获 initiative 的玩家已持有 Re-roll 卡，TP1 roll-off 的败者**另得** `+1/-1`；四张卡为 Re-roll、`+1/-1`、`+2/-2`、`+3/-3`。发卡对象是 roll-off 败者，不是「没有 initiative 的玩家」。
- **Kill Op 结算时点（校正「只在 TP4」的误读）**：Kill grade 从 0 起，按敌方初始干员数阈值升至 1–5 级，每次升级 +1VP。**终局时**若己方 kill grade 严格高于对手，再 +1VP；该 +1VP 只做一次终局比较，**不是 TP4 专属、也不在每 TP 末重复触发**。即使因一方场上无干员而继续打完剩余 TP，仍按最终 grade 做终局比较。当前两队均为 6 人：等级 1–5 的累计失能阈值为 **1/2/3/5/6**（全表转录见 §74.5）。阈值表只有 Wahapedia 单一二手来源；**唯独「6 人队 grade 3 = 3」获 Tabletop Battles 独立交叉**，其余格（尤其 7–14 人行）均待官方卡包确认。
- **卡池结构（交叉一致）**：9 Crit Ops 为 Secure、Loot、Transmission、Align Data-Spirits、Sacred Ground、Key Extraction、Signal Pulse、Unlock Archeotech、Sequence Code；12 Tac Ops 为 Infiltration / Recon / Security / Seek & Destroy 各 3（名称见 §74.1 台账与社区 JSON）。Wahapedia 与 GitHub 数据逐项名称一致；官方预览确认「6 新 Crit + 3 保留」与「12 新 Tac、四 archetype 各 3」。**名称/数量核过，不代表各卡细文已核。**
- **Primary Op / 6VP 上限（仅确认二手文本）**：每名玩家从每项常规 op（Crit / Kill / Tac）至多获得 6VP；TP1 必需 STRATEGIC GAMBIT 从三轨秘密指定 primary；终局揭示后按该 op 已得分的半数向上取整追加 VP。上限交互与终局顺序见 §76.3 的工程假设，**不能写成官方 FAQ 结论**。

### 76.3 未决冲突与工程假设（待官方）

- **Transmission 每 TP 2VP 上限（冲突未决；暂按新版转录）**：
  - GitHub PR #19 正文明确 "Transmission no longer has the 2025 'max 2VP per turning point' line"；`ops_2026.json`/本地快照的 Transmission VP 仅两条（控制任意 transmitting marker +1VP；控制数多于对手 +1VP），无每 TP 上限句；Wahapedia 2026 同样无上限句。
  - Tabletop Battles 评测却称 Crit Ops 1–3（含 Transmission）与旧版大体相同；2025 版有每 TP 2VP 上限，因此二手来源存在张力。
  - **当前工程假设**：AO2026 Transmission **不施加每 TP 2VP 上限**，只按 2026 转录的 VP 条件结算。若官方卡文/errata 表明沿用旧上限，须修正并补回归。
- **Blood Rites 的 Ritual / Ceremony 混用（原文内部冲突；不猜）**：
  - 同一转录的 additionalRules 是「place your three **Ceremony** mission markers」；Blood Ritual action 文本也指 blooded **Ceremony** mission marker；但 VP 行写「for each of your **Ritual** mission markers that is blooded」及 anointed 加分。GitHub PR 注明 VP 行印作 Ritual（probably meant Ceremony）并保留原文；本地快照一致。WarComm 预览使用 "ceremony mission markers"，但预览不是勘误，不能据此改写卡文。
  - **处置**：Blood Rites 规则数据保持 **`implemented:false`**，不执行、也不把 Ritual 猜改为 Ceremony；待官方卡包/errata/FAQ 明确后再实现并更新台账。
- **Primary Op 终局追加（工程假设，非官方定论）**：
  - 二手文本只写到：每 op 最多 6VP；终局揭示后 "additional VP equal to half of what they scored from that op (rounding up)"。无法由现有材料确定追加 VP 是否仍受该 6VP 上限约束，也无官方 FAQ/errata。
  - **当前工程假设**：Primary **不是第四条计分轨道**，而是从所选常规轨道派生的终局奖励；以该轨道**结算完上限后的最终常规 VP** 为基数，奖励 = `ceil(final regular VP / 2)`，并在常规 6VP 上限**之外**追加（不占/不回算该 6VP）。**「上限外追加」未经官方确认，是临时实现口径，须优先向官方规则/勘误复核。**
- **终局结算顺序（工程固定，非官方步骤）**：
  - 同一终局窗口固定为：① 当前时点的 Kill Op 击杀升级 VP 先入账 → ② 终局 kill grade 比较，严格高者 +1VP → ③ 按所选 primary 轨道最终 regular VP 计算并追加 Primary Op 奖励。
  - 因此若 Primary 选 Kill Op，半额基数取包含终局比较 +1VP 后的最终常规 Kill VP；若选 Crit/Tac，则取各自最终常规 VP。该先后关系是当前引擎的工程约定，官方未给多事件终局顺序的 FAQ，待核。

### 76.4 范围声明与待核清单

- **仅合成地图**：本轮 AO2026 规则引擎仅在合成地图/测试夹具验证任务规则与计分；未转译或声称复现 Hivesprawl/Armageddon/Volkus/Tomb World 的真实地图，不对任何真实地图的地形件、轮廓、坐标、部署区、掩体、可见性或几何关系下结论。§74.2–74.5 的地形/地图待核项保持有效，不被本节视为已核。
- **待官方核对**：
  1. Kill Op 5–14 人完整阈值表、Kill grade 升级/比较原文与终局时点；当前仅 6 人队 grade 3=3 有独立二手佐证。
  2. Transmission AO2026 是否删除每 TP 2VP 上限，以及 9 Crit / 12 Tac 的完整卡文、任务动作限制、VP 时点与每 TP/整场上限。
  3. Blood Rites 的 Ceremony/Ritual 用词与 VP 计算；澄清前保持 `implemented:false`。
  4. Primary Op 追加 VP 是否在 6VP 上限之外、基数是否包含终局 Kill 比较 +1VP、终局结算顺序；官方 FAQ/errata 或实体卡包原文。
  5. Initiative 四卡的发卡/使用/持有及平手细节；目前均为 Wahapedia 二手转录（四卡内容由公开卡表/转录一致印证）。
- **版本纪律**：后续拿到官方全文或勘误时，在本节追加修订日期与官方定位，并同步规则数据/测试；不把 `implemented:true` 或二手来源写成「官方已认证」。

### 76.5 S3-1/S3-2 合成规则内核实现与验收（2026-12-23）

- **实现边界与入口**：在用户明确接受二手规则的工程基线并批准按 P0→P4 推进后，落地独立 `approved_ops` 模式与可选 `GameState.approvedOps` 命名空间；`createApprovedOpsGame` 仅创建合成地图夹具（不进入生产 `MISSION_REGISTRY`，不修改旧 Hivestorm 任务数据/流程）。规则数据集中于 `src/data/approvedOps2026.ts`，标记 `official:false`、`sourceStatus:"secondary-unverified"`；4 项来源校正与 5 项待核假设见 §76.2–76.4，本处不重复宣称官方规则。
- **已接通规则**：
  - **Crit Op 9/9**（`implemented:true`）：Secure、Loot、Transmission、Align Data-Spirits、Sacred Ground、Key Extraction、Signal Pulse、Unlock Archeotech、Sequence Code。各自独立的任务动作 / 标记 / 每 TP 或终局结算 / 对象归属与次数限制进入 AO 命名空间；没有复用或改写旧 Hivestorm 的 `transmitting` 状态。
  - **Kill Op 与 Primary**：按敌方初始人数快照（5–14 人表）累计失能升级、每级 +1VP、严格更高 grade 的终局 +1VP；TP1 秘密选择所选常规轨道，终局揭示后按 §76.3 的假设追加 `ceil(final regular VP/2)`。每方 Crit/Kill/Tac 轨经统一计分网关独立封顶 6VP；Primary 不是第四条常规轨。
  - **Tac Op 5/12 可执行**：Security 的 Seekers、Secure Perimeter、Ritual；Seek & Destroy 的 Targeted for Elimination、Trophies。按双方军表 archetype 校验战前选择；支持揭示、选取/回应、标记、计分、终局或每 TP 时机。**Blood Rites 因 §76.3 未决文本保持 `implemented:false`；其余六张待对应 archetype 的 Tac 也是 `implemented:false`（仅数据占位，绝不静默给分）**。
  - **流程**：设置阶段的 Tac 选择 / roll-off / drop zone 决定 / 部署；每 TP 的 initiative roll-off、TP1–3 败者修正卡、开局 Re-roll 卡、交替使用/连续 pass、不夹到 1–6 的数值修正与取代修正的 Re-roll、平手归上一轮非 initiative 方；TP 的 Ready、CP、先手选择、Primary 秘密选择、Sequence、策略 Gambit、Firefight、每 TP / 终局结算与清理。引擎 `approved_ops` 单一 ActionSpec/重建/审计路径支持运营门槛（TP2+、敌 control range、AP、每次激活/每反制窗口命名动作、每 TP/全场限制），AI 候选只枚举合法动作。
- **记录为工程假设而非官方结论的剩余口径**：Trophies 的可选放置被确定性自动化（优先击杀者、取敌方阵亡点与其友方 control range 内的最近合法点；无合法点则不放/不揭示）；Ritual site 搜索使用 1″ 标记半径近似、neutral 边距只量横向棋盘边；AO 击杀触发用默认 `KT3_PARAMS` 的 control range；敌 control range 竞争/几何沿用合成地图的既有近似。**未完整建模**：某些规则之外的 ignored-for-kill-op 选择限制；Key marker 的 Pick Up Marker、携运时冲刺/重部署等细则；旧 Hivestorm 及真实地图地形/LOS/坐标；其它队伍或未实现 Tac。不得把这些缺口表述为全规则覆盖。
- **界面**：合成 AO 测试台可从 UI 选 Crit + 当前可用 Tac 开局，`ApprovedOpsPanel` 展示三条轨道与 6VP 上限/终局 Primary、flow、标记/limit/合法任务动作入口；赛前／揭示前不泄露对手秘密 Primary，只有终局揭示后才展示奖励；既有棋盘渲染/操作桥/撤销/快照恢复/战报/回放接 AO 状态。
- **验收（最终本地执行）**：`pnpm typecheck` 通过；`pnpm test` **98 文件 / 951 项全部通过**（既有 889 项加 AO 62 项：数据 14、规则内核 35、引擎/UI 冒烟 1、AI 1、UI 5、快照 3、自然四 TP 验收 3）；`pnpm build` 生产构建通过。AO 覆盖含阈值/多级跃升/终局比较、九 Crit、五 Tac、initiative 全流程、重复限制/反制、非法/未实现拒绝、秘密信息隐藏、快照/回放/报告与合法候选四 TP 完赛。独立脚本候选 seed `ao-acceptance-full4` 经 188 步合法候选自然打到 TP4 终局（双轨各 3VP + Primary 各 2VP，5–5 和局；步数含全部 12 次/TP 激活等），重放/中途恢复一致；简化 AI seed `ao-lead-ai-probe` 274 步终局哈希固定为 `9d698ad8c0ecd34769b229c4ac0f248cba2ecb8358c7ef7a7e38d4fd3e717df2`。
- **兼容回归**：冻结旧回放仍 133 步，终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变；旧 Hivestorm 任务测试全绿；旧状态不写 AO 键，旧任务/开放对战流程未切换。新 AO 哈希只证明此冻结合成基线的确定性，不证明官方规则正确性或真实地图适配。

## 77. Stage 69：Legionaries BUTCHER · DEVASTATING ONSLAUGHT 第二段（2026-12-24）

### 77.1 官方来源与范围

- **官方原文核实**：本地 `[LG]` Legionaries 队伍规则 PDF（Last Updated 28/10/2026）**p.2** 的 BUTCHER 数据卡完整印有第二条：「At the end of each enemy operative's activation or counteraction, you can select an enemy operative within 2" of this operative. This operative can perform a free Charge action (you can change its order to Engage to do so), but it cannot move more than 2" and must end that move within control range of that selected operative.」旧 §75.7 的「字形乱码 B/C 级二手转录」是本地解析文本的口径，不是官方文件缺文；同册勘误 **p.10–11** 未改写该段。`src/data/legionaries.ts` 的 `devastating_onslaught` 因此改为官方已核 `implemented:true`，保留原 `enemy_cannot_assist_while_fighting_or_retaliating` 并新增第二段效果标识。
- **范围**：只接通第二段；第一段敌方不能 assist 早已由 Stage 49 §54 按 BUTCHER 关键词接入。规则仅在 `legionaryAbilities === true`（开放对战默认开启、AO 沿用）并可确认该干员带 BUTCHER 关键词且具备此能力时生效；冻结旧回放的显式关闭路径不改。不扩张到其他队伍能力、地图、Tac 或 Stage 70。

### 77.2 规则口径与状态机

- **触发**：每名敌方干员真正完成一次激活或反制后，在回合交接前检查。响应方须有已部署、存活、带 BUTCHER 关键词及本能力的干员；目标为 2″ 内已部署存活的敌方干员，按 `baseGap <= 2` 判定，**不要求可见**。同刻多枚合格 BUTCHER 时按干员列表取首名真正有目标的响应者，一次只开一个窗口（正常军表每队一名 BUTCHER）。
- **唯一合法动作**：`onslaught_charge`（0AP 独立免费 Charge）或 `skip_devastating_onslaught`（0AP/0CP 放弃）。窗口暂停原交接并写 `pendingDevastatingOnslaught`；成功后关闭窗口、刷新 objective control 并完成原交接；放弃只关闭并继续交接，不刷新控制/不产生移动或动作记录。窗口与 `skipCounteract` 的取消不同：**仅真正激活/反制结束触发**；`skipCounteract` 走 `advanceTurnWithoutOnslaught`，不会开门。普通结束激活/反制、`on_guard` 打断后实际结束、`skipWrathOfVengeance` 及 AO 的 `aoAfterCounteractionAction` 交接都走统一 `advanceTurn`。
- **独立 Charge 的约束**：不能继承该 BUTCHER 自己上次激活/反制的 `movedThisActivation` / 已 Charge / Heavy / Breach 减费 / `actionsUsed` 等限制；仍按 Charge 本体检查起点不可在敌方 control range（既有允许 Charge 入内的 tactic 例外保留）、终点可放置且未占 pad、普通移动直线位移硬上限 2″（`DEVASTATING_ONSLAUGHT_RANGE_IN + 1e-9` 仅浮点容差）、最终位于**所选目标** control range；普通 `Charge` 的 2D6 距离与费用不参与。
- **传送路径**：沿用既有 Teleport pad 计划（恰好两个 pad、起点 on pad、每次激活/反制限一次、占用交换、pad 赋予的 control range）；传送是完整落点分支，不叠加“最多 2″”的普通位移上限，但传送后仍须位于所选目标 control range。传送落点不可被占用，最终目标须仍存活、已部署且为敌方。
- **成功写回**：只移动位置，0AP、不写激活/反制动作台账；Conceal 可改为 Engage（持久写回 `order`），清除 `onGuard`，随后在关闭窗口时刷新 objective control。窗口不继承也不改写 `.activatedThisTp` 等正常激活记录；真实响应者在交接完成后按既有回合逻辑行动。
- **快照/回放**：`PendingDevastatingOnslaughtState` 仅含 `{ team, operativeId, lastActorTeam }`，是可选键。`commit` 在延迟清理前保留窗口、窗口刚关闭时避免重复清理；`ActionSpec` 增加 `onslaught_charge`（id/kind/actorId/targetId/to/可选 teleport）与 `skip_devastating_onslaught`（id/kind/actorId），未知字段拒绝并可从 spec 重建动作。快照校验窗口与 `wrathExtraAction`、`pendingWrathOfVengeance` 等互斥形状，并作为可回放确定性状态哈希的一部分。

### 77.3 实现、界面与验收

- **实现落点**：`src/engine/types.ts`、`actions.ts`（两动作与免费 Charge 校验/写回）、`engine.ts`（触发、暂停/恢复交接及互斥过滤）、`actionSpec.ts`、`snapshot.ts`、`src/data/legionaries.ts`；AI 的 `candidates.ts` / `driver.ts` / `utility.ts` 认识窗口的合法 Charge/放弃；候选枚举以 `canExecute` 排除起点受敌方 control range 限制或传送 pad 不合法的选项，不把不可执行动作交给评分；UI 的 `viewModel.ts`、`engineBridge.ts`、`gameController.ts`、`BoardCanvas.tsx`、`ActionPanel.tsx` 提供选目标、落点预览、执行入口与放弃按钮。无新依赖、无生产数据/任务注册表修改。
- **UI 已知边界**：普通落点预览/点击只枚举可达的普通移动落点；合法 Teleport pad 落点可经 `onslaught_charge` 的 `teleport:true` ActionSpec 直接重建执行并有引擎/UI 控制器验收，但当前棋盘预览不给独立 teleport 选项，不声称拥有完整传送点击体验。
- **验收（最终本地执行）**：`pnpm typecheck` 通过；`pnpm test` **100 文件 / 1004 项全部通过**（Stage 69 新增 `tests/stage69DevastatingOnslaught.test.ts` 31 项、`tests/stage69OnslaughtUi.test.tsx` 22 项，其余 951 项回归）；`pnpm build` 通过。引擎验收覆盖门控/官方数据、真实激活与反制结束、跳过反制不触发、其他交接路线、0AP/Conceal→Engage/不继承旧限制、2″ 边界/互斥/地形 mutual control range、占用 pad、传送/错误原因、`previewMove`、ActionSpec 非法字段/往返、快照与损坏窗口、回放/确定性、AI 候选及多 BUTCHER 选择等。
- **冻结回归不变**：旧冻结回放仍 133 步、终局哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32` 不变。AO 简化 AI 同一 seed `ao-lead-ai-probe` 由 274 步变为 **276 步**（新增合法 `skipDevastatingOnslaught` 窗口动作后由候选/驱动自然推进；实际 pending 状态中 skip 种类与 charge 种类由测试验证），终局哈希仍为 `9d698ad8c0ecd34769b229c4ac0f248cba2ecb8358c7ef7a7e38d4fd3e717df2`；`tests/approvedOpsAi.test.ts` 仅更新步数期望 274→276。AO/旧流程确定性未被本窗口改写，不表示官方全规则认证。

## 78. Stage 70：Legionaries ICON BEARER / FAVOURED OF THE DARK GODS（2026-12-24）

### 78.1 官方来源、范围与登记

- **来源补正**：本地官方 [LG] PDF（Last Updated 28/10/2026）p.2 的 ICON BEARER 与 FAVOURED OF THE DARK GODS 文本框可直接抽出，保留英文原文与印刷的弯引号；历史上 §75 的“字形乱码 / 二手转录待核”是 `data/parsed/legionaries*.txt` 的解析限制，并非官方缺文或需要猜改。`src/data/legionaries.ts` 两项改为本地官方 p.2 来源（p.10–11 勘误未改写 ICON BEARER；p.11 先前勘误的 FAVOURED 版本与现行原文相同）。
- **范围**：只补这两项的 AO 规则落地；`implemented:true` 并删除原未接入原因，登记 12 项中已接入 11 项，唯一 `implemented:false` 为 GRISLY MARK（2AP Grisly marker、Pick Up Marker / 敌任务动作加价另属 marker/task 系统，本轮不做）。§75 的登记数量与验收数字是 Stage 68 历史快照，不回写为现在时。两项均仅在 `GameState.legionaryAbilities === true` 且有对应数据卡能力关键词时生效；显式关闭或旧状态不产生加成、污化或 CP，旧开放回放不变。
- **效果标识**：ICON BEARER 记为 `approved_ops_objective_marker_control_total_plus_1_not_apl_stat_change`；FAVOURED 记为 `approved_ops_ready_step_taint_controlled_untainted_objective_for_battle_gain_1cp`。均不是新的动作或可花费资源。

### 78.2 ICON BEARER：仅控制判定的 +1

- `src/engine/approvedOps.ts` 的 `aoObjectiveTotals` 逐名已部署、存活、通过关键词过滤且在 AO marker control 范围内的己方干员累计 `aoEffectiveApl(op)`；若门控开且 `hasLegionaryAbility(op, 'icon_bearer')`，同一名再 +1。即判定控制时该 marker 的该方总值为参与者的有效 APL 之和 + 合格 Icon Bearer 人数修正。
- 该 +1 与既有 APL 修正可累加，但**只进入控制判定总值**：不写 `operatives[].aplBase` / `aplBonusThisTp` / `aplBonusThisActivation`，不改变 `aoEffectiveApl`、实际 APL、可用 AP、动作限制，也不参与 `aoRitualControl` 的 APL 对照或其他 marker 之外的规则。禁用时不加；失能、未部署或在 marker control 范围外均不贡献。实现不新增状态字段。

### 78.3 FAVOURED OF THE DARK GODS：Ready step 污化与 +1CP

- `src/engine/approvedOps.ts` 的 `aoReadyStep(state, params)` 经 `tp_decide` 在策略阶段 CP 发放后、`afterApprovedOpsInitiative` 之前运行。门控为真时逐项检查 `state.objectives`：没有 AO marker、已被污化（`taintedBy !== undefined`）或当前无 controller 者跳过。
- 合格条件：当前控制方有 `aoAliveOnBoard` 的已部署存活成员，具备 FAVOURED 关键词，并且该成员在**这个** marker 的 control 范围内（`aoWithinMarkerControl`，用当前开局的基座/半径与距离参数）。满足则写该 marker 的 `taintedBy = controller`，并给该控制方 +1CP。一个 marker 只查看是否存在合格干员，多名 FAVOURED 不重复给分；不同未污化的己方控制 marker 分别满足时每个各给一次，因此一次 Ready 可以大于 1CP。
- 污化按 marker **整场保留**：`enterApprovedOpsTurningPoint` 不清理 `taintedBy`；任一队先前留下污化后，即使控制方变为对方也不再触发或再次给 CP，只能等待本轮未能首次触发的那枚未污化 marker 条件成立。Ready 前控制权按当前模型刷新（`applyApprovedOpsSpec` 开局更新）；"范围内但对方控制"、"控制但范围内没有 FAVOURED"、禁用、已污化均不触发。验收还覆盖 TP2 换控仍保留旧 `taintedBy`。

### 78.4 状态、CP 台账、快照与界面

- **CP**：`src/engine/types.ts` 的正向 `CP_REASONS` 增加 `approved_ops_ability`；`SpendCpReason` 排除它，不能作为 CP 花费。`grantApprovedOpsAbilityCp` 增加对应阵营 CP 并写 ledger `{tp: state.tp, team, delta: 1, reason: 'approved_ops_ability'}`；`src/engine/audit.ts` 的 `POSITIVE_CP_REASONS` 同步纳入，审计仍核对 CP 余额/流水。
- **状态与快照**：`ApprovedOpsObjectiveState` 新增可选 `taintedBy?: TeamId`（位于 `sequenceCode` 后，仅由规则写入）；`src/engine/approvedOpsSnapshot.ts` 对存在值做阵营合法性校验，旧快照没有可选键仍接受，未知值（如 `charlie`、`null`）即使重算哈希也被拒。状态哈希覆盖该字段，合法污化经导出→导入保持。
- **界面**：`src/ui/ApprovedOpsPanel.tsx` 的 marker 文案在已污化目标行追加 `Favoured：Alpha 已污化` 或 Beta 对应文案；只展示该目标自身状态，中心/其它目标不误标。
- **顺带修复历史击杀引用（approvedOpsSnapshot.ts）**：全流程完赛导出合法状态时发现原校验用仅现存干员 id 的集合验证 `creditedKillIds` / `seekers` / `targets`，但失能后离开 `state.operatives` 的干员仍会是 `state.casualties` 与该场击杀的合法历史目标（此验收为 `ao-beta-butcher`）。新增 `referencedIds = 现存 operative id ∪ state.casualties` 仅用于这三类历史引用；归属、当前选择、key carrier 与待选等仍只允许现存 id，不在阵亡名单的 `ao-ghost` 仍被拒。该修改不涉及真实地图或规则项目范围扩张。

### 78.5 测试与验收

- 新增 `tests/stage70LegionaryAbilities.test.ts` **8 项**：官方两项原文/来源/`implemented`/登记与门控；ICON 仅改变控制判定总值（平局在开/关之间改变 controller，实际 APL/AP 与 Ritual 对照不变，叠加已有 APL Bonus、失能/离范围/未部署/开关/参数边界）；真实合法 `tp_decide` 的污化、CP 增加、ledger 与 `auditState` 成功；门控关、只敌方有 FAVOURED、此前已污化（任一方）均不重复触发；多未污化己方控制 marker 同回合各 +1CP；TP2 换控仍保留旧污化且不再给 CP；合法 AI 四 TP 全流程、导出导入/重放/战报、非法 `taintedBy` 与未知历史引用拒绝；阵亡但有来源 creditedKillIds 仍可导出。
- 新增 `tests/stage70FavouredUi.test.tsx` **1 项**：从 AO 合成对局进入面板，且只能在 `ao-objective-ao-alpha` 行看到 `Favoured：Alpha 已污化`，其余目标不误标。
- **验收（最终本地执行）**：`pnpm typecheck` 通过；`pnpm test` **102 个测试文件 / 1013 项全部通过**（Stage 70 新增 9 项，既有 1004 项回归保留）；`pnpm build` 通过（Next.js 16.5.3）；`git diff --check` 通过。
- **固定种子与兼容基线**：新增验收军表为双方各把一名 WARRIOR 换成 ICON BEARER（其余军表、seed `ao-lead-ai-probe`、Crit `OP-CRIT-2026-01`、Alpha Tac `OP-TAC-2026-SECURITY-01`、Beta Tac `OP-TAC-2026-SEEKANDDESTROY-01` 不变），`legionaryAbilities:true` 下合法 AI **276 步**到 TP4 `game_end`，终局哈希 **`e449a2006b81da26ee79bbdf00ef623f4ee225256e96c5557280f71d8bae115c`**；自然在 TP2 由 Alpha 触发一次 FAVOURED（唯一 ledger entry）且仅己方 `ao-alpha` 污化，终局 `auditState` 无错误，导出导入往返及重放 276 步报告一致。默认无 ICON/Favoured 的合成军表仍 **276 步 / `9d698ad8c0ecd34769b229c4ac0f248cba2ecb8358c7ef7a7e38d4fd3e717df2`**，旧开放冻结回放仍 **133 步 / `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`**，均不替换；这里的终局哈希仅证明该确定性与合法流程，不构成对真实地图的验证。

## 79. Stage 71：3D 全灭决斗（2026-12-26）

### 79.1 范围、版本和兼容

- **本轮产品范围**：默认入口为玩家整队对本地规则 AI 的单局 3D 决斗，仅 Warhammer 40,000 同人展示与 Kill Team 第 3 版基础战斗；两支已有队伍 Angels of Death、Legionaries 沿用已登记数据。唯一胜负是全灭；不创建任务卡、目标、VP 计分、剧情、营地或成长。旧开放/任务/AO 与旧 LLM 浏览器入口留在 `/legacy`，不是新默认流程的一部分。
- **显式 opt-in 规则**：`OpenPlaySetup.eliminationRules?: { version: number }` 只在显式传入 `version:1` 时开启并由 `createOpenPlayGame` 写 `GameState.eliminationRules:{version:1}`；与可选 `eliminationArena` 同时嵌入。旧调用省略字段时连键都不写，模式/数值/终局口径/哈希保持。旧模式带 arena、非 `open_play` 带 eliminationRules、未知版本或非法 arena 都拒绝；`snapshot.ts` 不因重算哈希而跳过这些检查。
- **两个新可选状态键**：`eliminationRules` 与 `eliminationArena` 均仅属于新模式；arena 的 `id/version/widthIn/depthIn/obstacles` 都参与状态哈希与导出恢复。结果用 `basis:"elimination"` 和 `eliminationRuleVersion:1`，不把 VP 作为胜负依据；兼容报告中的旧数值字段保留语义为空转。旧开放冻结回放仍 133 步、哈希 `2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32`。

### 79.2 全灭判定和完成时机

- **存活口径**：`eliminationSurvivors` 统计 `deployed && woundsCurrent > 0`；expended/无 ready 不意味着失能。`eliminationRosterSurvivors`（名册中 `woundsCurrent>0`，含未部署）只给状态条显示，不参与判定。双方均至少一名存活则 `null` 不封存；两名存活方变为一方时该方胜；双方都为零则 `draw/winner:null`，不把同时归零误判给先结算的一方。仅双队且恰一队有存活时封存 win。
- **无回合数上限**：`endTurningPoint` 对 elimination 状态不在 TP4 进入 game_end；标准 TP 重置、先手与新回合继续。`audit.ts` 的 `effectiveTpLimit` 在 elimination 取 `state.tp`，审计 TP5+ 的 CP/VP 流水范围、按 TP 发放与报告曲线，不删除旧模式的 1..4 限制。
- **完整动作后统一结算**：`commit` 成功并在原有延迟清理、交接完成之后调用 `settleElimination`；若 `pendingDevastatingOnslaught`、`pendingRollWindow`、`pendingUnendingBloodshed`、`pendingTiltingShields`、`pendingWrathOfVengeance`、`wrathExtraAction`、`pendingMove` 或 `guardWindow` 尚存则不封存。`settleElimination` 不处理 setup/deploy 的零部署假象；已有其他模式终局/Hash 不进入该分支。测试含真实 `skip_guard` 等窗口关闭后才终局的回归。
- **AI 与保护**：AI 仍只经同合法 `ActionSpec`/`canExecute` 候选和 `commit` 提交。导航效用、部署/移动/Charge 过滤共享 arena 几何；步数保护超过后只报错交还，不用作胜负。`runAiGame` 新规则默认 16000 步上限，旧模式旧上限与行为不动。

### 79.3 首版中性实心竞技场

- **数据**：`src/data/duelArena.ts` 的 `echo-foundry-neutral-v1` 为 30×22″ 原创 neutral arena，5 个 heavy、2 个 blocking，180° 旋转对称；完全原创几何，不复用 Hivesprawl/G0 视野图或旧任务数据。`src/engine/eliminationArena.ts` 检查有限坐标、在场内、顶点数、边长度、简单多边形/面积、唯一 id、kind/height 范围；克隆后入状态，几何只在同一处维护。
- **移动几何**：新规则下 `placeable` 先校验整个基座在场内且不进多边形；Reposition/Dash/Fall Back/Charge/response Charge/finish_move 的 `canExecute`、`apply`、预览与 AI 候选共用 `eliminationPathClear`（整段基座扫线与障碍边距离，防隧穿），不只看终点。新竞技场禁用 hatch/teleport 特例，避免越过单层实心边界；旧模式仍走原本规则。
- **视线、掩体、遮蔽**：`isVisible` 改读 arena 的 32 点目标基座轮廓可见性；掩体在近端掩体豁免外按 Heavy/Blocking 遮挡与近旁控制范围给 heavy-only；遮蔽按视线被隔且障碍不紧贴攻击/目标的口径。它们是新模式共享的程序化几何口径，用于保持引擎/预览/AI/测距一致，**不是对完整核心书边界/全部示例的官方认证**。首版不含 Light 地形、门窗、Vantage、上下层、攀爬、特殊地形效果或掩体几何微调。
- **测距与 AI**：`coverInfo`/`measureLine` 对 elimination 用 arena 轮廓，不依赖空 `state.terrain`；AI observation/utility 在模式分支使用同一几何、不推断敌方隐藏信息；导航绕障仅在 arena/elimination 分支启用。不能把这一分支表述成旧模式也改用统一物理几何。

### 79.4 3D 界面、本地零 token 和报告

- **默认入口**：`src/app/page.tsx` 挂 `EliminationShell`；`src/app/legacy/page.tsx` 保留旧 `GameShell` 实验台。表单使用已有队伍/合法预设名册与已接入主副/老兵战术、装备选项；`startEliminationDuelGame` 才创建新规则会话，旧初始 UI/旧测试不动。新局 `aiControl:"beta"`、`aiLlmEnabled:false`；LLM 控件不渲染，`prepareLlmIntentRequest`/`setAiLlmEnabled`/`aiLlmStep`/`aiLlmAutoPlay` 对 elimination 明确禁用或回落本地 aiStep/aiAutoPlay，旧保存配置不被调用。`gameStore.startEliminationDuel` 先取消 pending LLM 并增 epoch。
- **Three.js 展示**：唯一新增运行依赖 `three@0.188.0`，仅 `EliminationBoard3D` 及其数学/测试模块使用。3D 直接读取 `state.eliminationArena` 的轮廓与高度和 `GameView` 的现有合法高亮/候选/预览；为显示层，不写几何规则也不以贴图/画面点击绕过引擎。镜头旋转/平移/缩放/全桌/聚焦/重置只存本地视图态，不入状态哈希。选中、激活、射程、骰值、失能、可达/不可达与测距提示可呈现；jsdom 无 WebGL 时显示可控 fallback。
- **战报与快照**：ReportPanel 在 elimination 下用『全灭决胜』与 `elimination v1` 摘要，隐藏任务/目标字段和 VP 胜负文案但保留 CP、伤害、失能、CP 曲线；新的结果/状态由既有快照与 replay 重建。`restoreSessionSnapshot` 为 elimination 重建 initial 时复制 arena、已选装备/老兵战术，再校验初态重放哈希，避免把新模式重放错当旧 4 TP 无装备局。首版开局表单仍只收预设名册，不提供自由军表编辑。

### 79.5 验收、实测和边界

- **自动检查**：`pnpm typecheck`、`pnpm build` 通过；`pnpm test -- --reporter=dot` 为 106 文件 / 1062 项全部通过（Stage70 基线 102/1013，新增 4 文件 49 项：eliminationCore 18、elimination3dMath 27、eliminationGame 1、eliminationShellUi 3）。固定种子 `arena-probe-1` 的规则 AI 对局实际越过标准 TP4 到 `game_end`，winner beta、`basis:"elimination"`，回放末哈希与导出一致、fetch spy 零调用；历史开放冻结回放 hash 保持。
- **真实浏览器实测**：Chrome SwiftShader WebGL2 打开默认页看到 3D 棋盘与七障碍、无 fallback/JS exception；表单开局、真实点选部署/激活、3D 地面坐标悬停/移动 Reposition 提交后 APL 减一；Alpha 实际操作与 Beta 本地 AI 步骤均走 UI。最终第 37 行动轮 Alpha 0 / Beta 6，`elimination-result` 显示本地 AI 获胜，战报刷新回放到 1203 步且显示 Beta 总伤害 85，无 VP 或 `/4 TP` 胜负文案。属手工证据而非新增自动浏览器 suite，测试局/截图/日志只保存在 gitignored `.workbuddy`，不进入仓库。
- **首版边界**：无剧情/营地/成长，无新队/自由军表/完整任务包/官方地形生态，无新增 LLM/联网对战；旧实验台中的 AO、任务与通用装备历史债务不借此宣称完成。几何采样和遮蔽/掩体口径已诚实标为近似，未完成完整官方规则认证；任何未接入规则不用于暗中计分或判胜。

## 80. Stage 72：3D 远征《静默舱段》第一版（2026-12-26）

### 80.1 规则与数值：官方战斗基线 + 原创、有界、冻结的远征层

- **范围**：保留 Stage 71 的完整 KT3 行动、响应/反击链和全灭唯一胜负；没有任务目标、任务行动或 VP。远征为玩家可选进入的章节体验，仅 AOD 为玩家队、Legionaries 为 CSM 敌军。新章节/事件/角色带队名均属同人原创文案，不宣称官方剧情；没有新增泰伦虫族、基因窃取者或黑暗灵族单位数据。
- **显式规则/来源版本**：新局通过可选 `OpenPlaySetup.campaign` 与 `GameState.campaign` 关联 `CampaignBattleContext`，仅用于 `open_play` + elimination v1。版本、`chapterId/nodeId/battleId/rank/bonus/roles/armor/paint` 进入状态与哈希；自由决斗及旧状态不含该键、不获得成长加值。快照校验版本、有限军阶加值、角色合法解锁、职责与甲型一致以及名册引用（含已失能 id 的冻结 roles 核对），非法或未知值显式拒绝；不能通过重算哈希绕过。
- **原创军阶表**：`src/data/expeditionRules.ts` 明记这是原创成长而非官方圣典数值表。战功阈值 0/60/150/280/360 对应战斗修士/老兵修士/战术军士/资深军士/连长；累计加值按 R1→R5：最大伤口 0/+1/+1/+2/+2，主武器命中修正 0/0/+1/+1/+1，主武器攻击修正 0/0/0/0/+1。只应用于 Alpha 的新局有效干员/选定主武器（无射程限制的 ranged 优先，否则最长射程；同一武器适用档案同步），不改原始 datasheet 或他队；APL、移动、豁免、武器其他属性、骰子、基座和行动规则不变。命中目标值下限沿用规则下限（2+）。
- **职责、动力甲与武器**：R1 仲裁者战士/军士；R2 突击仲裁者战士/掷弹兵/军士；R3 歼灭者狙击手；R4 仲裁者枪手/重型仲裁者枪手；R5 连长。原铸职责固定对应甲型：突击/标准/枪手/连长为战术甲 Tacticus，歼灭者狙击手为潜行甲 Phobos，重型仲裁者枪手为重型甲 Gravis；不可随意全职责任意穿甲。编成仅从该职责官方 `allowedLoadouts` 枚举选择，必须保留六人、一领袖与唯一职责限制；职务解锁由军阶，未解锁/非法组合拒绝更新或开战。涂装只改变 3D 色板与甲型轮廓配件，不改规则数值、基座或判定。

### 80.2 章节、成长账本与持久化幂等

- **章节数据**：`src/data/expedition.ts` 的手写节点为 entry/断开的登船舱（初访 20）、cryo/低温舱（首胜 70）、archive/旧档案室（首胜 70）、junction/甲板十字枢纽（初访 30）、armory/废弃军械库（初访 30）、medicae/沉没的医务室（初访 30）、bridge/舰桥守关（首胜 140）、epilogue/第一章终幕。entry 分岔 cryo/archive 后都汇入 junction；junction 分岔 armory/medicae 后都通往 bridge；首次访问节点时加初访战功，首次胜利加一次胜利战功并自动前往该节点 winNext（也会给其首次初访）；例：entry20→低温舱胜并初访 junction 共 +100→120（R2）→armory +30→150（R3）→bridge +140→290（R4）。重走路线、败局后重试、刷新、重放、导入导出回看均不重发已奖节点；负/平不加战功不扣名册/军阶/奖励并 active 清空回 entry，胜则首奖后进 winNext。
- **持久化与校验**：`src/ui/campaignStorage.ts` 使用本机键 `killzone-local.expedition.v1`；档案保存 version/rulesVersion/chapterId/merit/current/roster/paint/visited/completed/rewarded/completedBattles/attempts 及可选 activeBattle（battleId/nodeId/seed/createdRank/enemyName/full snapshot）。开战前写入完整快照与 battleId，原生存档在 setup、每一步与终局前更新；仅本地，无账户/联网同步。`assertProfile` 校验已知版本/节点、准确六人开局体系、军阶合法职责/官方配装、邻接路线、访问/完成/奖励集合和战功恒等式、battleId 与 attempts/seed 关联及 active 状态。未知/缺节点/坏档保留原文可导出，显式确认前不重建；未知规则/损坏 active 不降级为普通或合成局。
- **一次结算与恢复**：`settleExpeditionBattle` 以 active battleId/节点及结果一次写入首胜奖励与完成 ledger；UI 先保存新档成功后才更新成功/失败结算界面，重渲染不再发奖。`startExpeditionBattleGame` 继续经 createOpenPlayGame→合法 open_play/elimination v1；恢复活动战从持久化快照导入并按远征自定义名册/敌方名册及 campaign 冻结字段重建初态校验哈希，恢复 UI 的 campaign、名册与同一 battleId。默认自由决斗、旧快照与旧回放路径不变。

### 80.3 干员主视角与中文显示边界

- **主视角纯本地 UI**：`eliminationBoard3DMath.ts` 的 `PovView` 仅 fov/operativeId/pitch/yaw；镜头位于活着已部署干员的头部高度，按 team/side 朝对手半场，拖动转头、滚轮调 FOV 并在范围 clamp。`preparePovView` 作为 store 入口清除未提交的选点/目标/移动/测距/部署/移动预览与错误提示，但不改 session、stateHash、replay、AI 或持久化。进入时保存原俯视 rig；视角输入独占左/右/中键及滚轮，只操作相机，隐藏自身 body/头与叠层，不能借此误触 Action。显式退出/Esc、失能/撤退、终局、新局或卸载自动退出并恢复缓存 rig（不会复位到默认镜头）。模型可见遮挡只是画面，不是规则 LOS 结论；双方均可看，不自动选择。
- **中文专名仅显示边界**：`src/ui/zhTerms.ts` 的术语/多档案映射服务棋盘、干员操作、报告/日志、战报与远征；覆盖现有两队角色/装备/能力/策略/状态/行动与部署选项，并修正固定面板的指令/掩体/阻挡标签。内部英文 id、快照键、ActionSpec 及规则代码不翻译；纯展示副本用于战报以免污染输入。无统一官方译名者用常见译名并记作显示约定，名称翻译不改变规则的官方/二手/近似证据等级。

### 80.4 验收、实测和边界

- **自动检查（最终本地结果）**：`npm run typecheck` 与生产 `npm run build` 通过；`npm test -- --reporter=dot` **110 文件 / 1077 项全部通过**（新增 4 文件 15 项，旧 106/1062 全回归）。`expeditionCampaign.test.ts` 覆盖初始/合法路线/同级加值/幂等/负与平/非法档与输入；固定种子 `exp-ai-probe-1` 合法 AI 到全灭、fetch 0 调用、无 LLM 日志，导出恢复 campaign/哈希/回放一致并验证缺名册时不伪造可重放初态。`expeditionPov.test.ts` 验证 POV 相机/角度/FOV、display-only VM 及 preparePovView 不动 session/hash/replay。`expeditionStorage` 与 `expeditionLocalization` 覆盖本机档原子/坏档保留与术语不变规则。冻结旧开放回放仍 133 步/原哈希，自由决斗官方路径未改。
- **真实 UI 实测（非自动套件）**：隔离 Chrome SwiftShader WebGL2 对最终生产构建；主视角实际切换/拖动/变焦/退出，截图差分及退出几乎原样。真实 DOM/3D 指针完成远征：首场低温舱胜（部分 Beta 选项初版脚本代点，仅作界面/结算证据）到 R2 并持久化修改职责/装备/涂装；R3 舰桥胜局中 Beta 所有可决选项仅通过 UI「AI 自动推演」由本地规则 AI 处理，Alpha 由验收脚本使用合法按钮/地面坐标操作，TP5 Alpha3/Beta0，150→290 到 R4；随后主动验收败局，Alpha 仅结束激活，Beta 仍本地 AI，TP22 Alpha0/Beta6，战功保持 290 回 entry，进度未扣且回舱刷新不重奖。败局重试用新 battleId，中途刷新恢复同 battleId、同 stateHash 与 deploy 阶段；最终构建重启后仍恢复同一 active battle。日志/档案/截图仅存 gitignored `.workbuddy/expedition-check`，不充当自动浏览器覆盖。
- **边界/遗留**：继承 Stage 71 的单层封闭实心 Heavy/Blocking 地形与近似 LOS/掩体采样；尚无 Light 地形、门窗/高差/攀爬/特殊地形；未完成核心书全部边界认证。远征目前是手写线性两分岔而非随机地牢；新敌军数据包、多章节、自由军表、职业树/物品经济、联网/新 LLM 未做。官方既有数值债务（如历史 GRISLY MARK 未接入、通用装备整队选择等）不因本阶段视为已全部补齐。
