"use client";

import type { ActionBarVM, GameView } from "./viewModel";

/**
 * 玩家显示边界的专名表。内部 id、规则判定和旧存档永不经过这里；
 * 官方有通行简中时优先采用；暂无统一官方译名的军团变体使用常见译名并在 docs 标注。
 */
const TERMS: Record<string, string> = {
  "Angels of Death": "死亡天使", Legionaries: "军团战士", "Mark of Chaos": "混沌印记",
  "Alpha Angels of Death": "死亡天使·玩家", "Beta Angels of Death": "死亡天使·敌军",
  "Alpha Legionaries": "军团战士·玩家", "Beta Legionaries": "军团战士·敌军",
  "Assault Intercessor Sergeant": "突击仲裁者军士", "Intercessor Sergeant": "仲裁者军士",
  "Space Marine Captain": "星际战士连长", "Assault Intercessor Grenadier": "突击仲裁者掷弹兵",
  "Assault Intercessor Warrior": "突击仲裁者战士", "Eliminator Sniper": "歼灭者狙击手",
  "Heavy Intercessor Gunner": "重型仲裁者枪手", "Intercessor Gunner": "仲裁者枪手", "Intercessor Warrior": "仲裁者战士",
  "Legionary Aspiring Champion": "军团战士·渴望冠军", "Legionary Chosen": "军团战士·神选者",
  "Legionary Anointed": "军团战士·受膏者", "Legionary Balefire Acolyte": "军团战士·灾焰侍僧",
  "Legionary Butcher": "军团战士·屠夫", "Legionary Gunner": "军团战士·枪手",
  "Legionary Heavy Gunner": "军团战士·重型枪手", "Legionary Icon Bearer": "军团战士·圣像携带者",
  "Legionary Shrivetalon": "军团战士·枯刃", "Legionary Warrior": "军团战士·战士",
  "Plasma pistol": "等离子手枪", "Hand flamer": "手持火焰喷射器", "Heavy bolt pistol": "重型爆弹手枪",
  Chainsword: "链锯剑", "Power fist": "动力拳套", "Power weapon": "动力武器", "Thunder hammer": "雷霆锤",
  "Auto bolt rifle": "自动爆弹步枪", "Bolt rifle": "爆弹步枪", "Stalker bolt rifle": "潜行者爆弹步枪",
  Fists: "徒手近战", "Bolt pistol": "爆弹手枪", "Heavy bolter": "重型爆弹枪",
  "Auxiliary grenade launcher": "辅助榴弹发射器", "Bolt sniper rifle": "爆弹狙击步枪", Boltgun: "爆弹枪",
  "Tainted bolt pistol": "腐化爆弹手枪", "Power maul": "动力权杖", "Tainted chainsword": "腐化链锯剑",
  "Daemon blade": "恶魔之刃", "Daemonic claw": "恶魔爪", Fireblast: "烈焰爆裂", "Life siphon": "生命虹吸",
  "Fell dagger": "邪异匕首", "Double-handed chainaxe": "双手链锯斧", Flamer: "火焰喷射器",
  Meltagun: "热熔枪", "Plasma gun": "等离子枪", "Missile launcher": "导弹发射器",
  "Reaper chaincannon": "收割者链炮", "Flensing blades": "剥皮刃",
  // 同一武器的多份档案名（引擎原文），仅替换显示；判断与旧状态仍用英文原名/内部 id。
  "选择部署区：上边（top，对边归对手）": "选择部署区：上边（对边归对手）",
  "选择部署区：下边（bottom，对边归对手）": "选择部署区：下边（对边归对手）",
  "选择部署区：左边（left，对边归对手）": "选择部署区：左边（对边归对手）",
  "选择部署区：右边（right，对边归对手）": "选择部署区：右边（对边归对手）",
  "Plasma pistol (standard)": "等离子手枪（标准）", "Plasma pistol (supercharge)": "等离子手枪（超载）",
  "Plasma gun (standard)": "等离子枪（标准）", "Plasma gun (supercharge)": "等离子枪（超载）",
  "Stalker bolt rifle (heavy)": "潜行者爆弹步枪（重型）", "Stalker bolt rifle (mobile)": "潜行者爆弹步枪（机动）",
  "Heavy bolter (focused)": "重型爆弹枪（聚焦）", "Heavy bolter (sweeping)": "重型爆弹枪（扫射）",
  "Auxiliary grenade launcher (frag)": "辅助榴弹发射器（破片）", "Auxiliary grenade launcher (krak)": "辅助榴弹发射器（爆破）",
  "Bolt sniper rifle (executioner)": "爆弹狙击步枪（行刑者）", "Bolt sniper rifle (hyperfrag)": "爆弹狙击步枪（超破片）", "Bolt sniper rifle (mortis)": "爆弹狙击步枪（终亡）",
  "Missile launcher (frag)": "导弹发射器（破片）", "Missile launcher (krak)": "导弹发射器（爆破）",
  "Reaper chaincannon (focused)": "收割者链炮（聚焦）", "Reaper chaincannon (sweeping)": "收割者链炮（扫射）",
  "Heroic Leader": "英雄领袖", "Iron Halo": "铁光环", "Doctrine Warfare": "战规作战", "Chapter Veteran": "战团老兵",
  Grenadier: "掷弹兵", "Camo Cloak": "迷彩披风", OPTICS: "光学瞄具",
  AGGRESSIVE: "侵略", DUELLER: "决斗者", RESOLUTE: "坚毅", STEALTHY: "隐匿", MOBILE: "机动", HARDY: "坚韧",
  SHARPSHOOTER: "神射手", "SIEGE SPECIALIST": "攻城专家",
  "In the Eyes of the Gods": "众神瞩目", "Daemonic Aura": "恶魔灵光", "Soul Gorge": "灵魂吞噬", "Unleash Daemon": "释放恶魔",
  "Siphon Life": "汲魂", "Devastating Onslaught": "毁灭猛攻", "Icon Bearer": "圣像携带者", "Favoured of the Dark Gods": "暗黑诸神眷宠",
  "Vicious Reflexes": "凶残反射", "Horrifying Dismemberment": "骇人肢解", "Grisly Mark": "血腥印记", "Infernal Pact": "地狱契约",
  "PURITY SEALS": "纯洁封印", "CHAPTER RELIQUARIES": "战团圣物", AUSPEX: "鸟卜仪", "TILTING SHIELDS": "冲阵盾",
  "Frag grenade": "破片手榴弹", "Krak grenade": "爆破手榴弹",
  "BLOOD FOR THE BLOOD GOD": "血祭血神", IMPLACABLE: "不可阻挡", "QUICKSILVER SPEED": "迅银疾速",
  "FICKLE FATES": "命运无常", "UNENDING BLOODSHED": "无尽流血", "MUTABILITY AND CHANGE": "变异与变化",
  "MALIGNANT AURA": "恶毒灵光", "SICKENING CAPTIVATION": "骇人魅惑", "COMBAT DOCTRINE": "战斗教条",
  "AND THEY SHALL KNOW NO FEAR": "他们无所畏惧", "ADAPTIVE TACTICS": "适应战术", INDOMITUS: "不屈",
  "ADJUST DOCTRINE": "调整教条", "TRANSHUMAN PHYSIOLOGY": "超人体魄", "SHOCK ASSAULT": "冲击突击",
  "WRATH OF VENGEANCE": "复仇之怒", "COMMAND RE-ROLL": "指挥重掷",
  "Devastator Doctrine": "毁灭者教条", "Tactical Doctrine": "战术教条", "Assault Doctrine": "突击教条",
  "Engage（交战）": "交战", "Conceal（隐蔽）": "隐蔽", "Ready（未激活）": "未激活", "Expended（已激活）": "已激活",
  "移动 Reposition": "重新部署", "冲刺 Dash": "冲刺", "后撤 Fall Back": "后撤", "冲锋 Charge": "冲锋",
  "冲锋（Devastating Onslaught）": "冲锋（毁灭猛攻）",
  stunned: "眩晕", Stunned: "眩晕", "Shockwave token": "冲击波标记",
};

/** 只改显示文本，绝不把译文写回状态或参与规则判断。 */
export function zhText(text: string): string {
  const exact = TERMS[text] ?? TERMS[text.trim()];
  if (exact) return exact;
  let out = text;
  for (const [en, zh] of Object.entries(TERMS).sort((a, b) => b[0].length - a[0].length)) {
    if (en.length > 2 && out.includes(en)) out = out.split(en).join(zh);
  }
  return out;
}

function localizeActions(bar: ActionBarVM): ActionBarVM {
  return { ...bar, sections: bar.sections.map((section) => ({ ...section, title: zhText(section.title), hint: section.hint ? zhText(section.hint) : undefined, options: section.options.map((option) => ({ ...option, label: zhText(option.label) })) })), moveModes: bar.moveModes.map((mode) => ({ ...mode, label: zhText(mode.label) })) };
}

/** 仅转换构建后的展示 VM；不改 session、StateHash、回放或任何合法动作。 */
export function localizeGameView(view: GameView): GameView {
  return {
    ...view,
    actionBar: localizeActions(view.actionBar),
    operatives: view.operatives.map((op) => ({ ...op, label: operativeZh(op.label), teamLabel: zhText(op.teamLabel), orderLabel: zhText(op.orderLabel), activationLabel: zhText(op.activationLabel), statuses: op.statuses.map(zhText), weapons: op.weapons.map((w) => ({ ...w, name: zhText(w.name) })) })),
    activationQueue: { ...view.activationQueue, teams: view.activationQueue.teams.map((t) => ({ ...t, label: zhText(t.label), ready: t.ready.map((o) => ({ ...o, label: operativeZh(o.label) })), expended: t.expended.map((o) => ({ ...o, label: operativeZh(o.label) })) })) },
    deployPreview: view.deployPreview ? { ...view.deployPreview, reason: view.deployPreview.reason ? zhText(view.deployPreview.reason) : view.deployPreview.reason } : view.deployPreview,
    movePreview: view.movePreview ? { ...view.movePreview, reason: view.movePreview.reason ? zhText(view.movePreview.reason) : view.movePreview.reason } : view.movePreview,
  };
}

/** 引擎里的 op id 会作为显示标签；只在此处把前缀换为中文，查找仍使用原 id。 */
export function operativeZh(label: string): string {
  let out = zhText(label);
  out = out.replace(/^Alpha\s*/, "").replace(/^Beta\s*/, "");
  return out.replace(/^AOD\s+/i, "死亡天使·").replace(/^Legionary\s+/i, "军团战士·");
}

/** 只用于战报/日志等纯展示数据的显示副本；不做规则输入。 */
export function zhDeep<T>(value: T): T {
  if (typeof value === "string") return zhText(value) as T;
  if (Array.isArray(value)) return value.map((item) => zhDeep(item)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, zhDeep(item)])) as T;
  return value;
}
