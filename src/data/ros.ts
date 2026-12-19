import {
  LEGIONARY_DATASHEETS,
  LEGIONARY_MARKS,
  LEGIONARY_WEAPON_OPTIONS,
  type LegionaryDatasheet,
  type MarkOfChaos,
} from "./legionaries";
import {
  assertValidRoster,
  canonicalLoadout,
  validateRoster,
  type Roster,
  type RosterOperative,
} from "./roster";

/**
 * BattleScribe `.ros`（XML）导入 / 导出 —— 当前支持 Legionaries 单队军表子集。
 *
 * 口径（rules-notes §12）：
 * - `.ros` 是 XML；`.rosz`（ZIP）暂不支持，遇到 ZIP 头直接报错；
 * - 导入只认 `roster → forces → 单个 force → selections` 下的干员 selection，
 *   每名干员的子 selection 为「装备选项名」与「Mark of Chaos」；
 * - 干员按数据卡名映射（接受 "Legionary X" 或去掉 Legionary 前缀的 "X"），
 *   装备按数据卡 NAME 列选项名映射（大小写与标点不敏感）；
 * - 其他 BattleScribe 元数据（entryId、categoryLinks、profiles、rules 等）忽略；
 *   未知 operative / 装备 / Mark / 额外 selection 一律拒绝而不是静默丢弃；
 * - 点数只读取并原样保留 `.ros` 声明的 pts（`null` = 文件未声明）；
 *   官方点数不在 [LG] 免费 PDF 中，不在此推算或校验上限；
 * - 导出为本模块的确定性规范 XML（含 `battleScribeVersion="2.03"` 与 roster/force/
 *   selection 结构），`importRos(exportRos(r))` 在支持子集内往返一致。
 */

export class RosImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RosImportError";
  }
}

interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  text: string;
}

function decodeEntities(raw: string): string {
  if (/&(?!(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);)/.test(raw)) {
    throw new RosImportError(`XML 含非法或未闭合的实体引用：${raw.slice(0, 80)}`);
  }
  return raw.replace(/&([^;]*);/g, (_match, body: string) => {
    if (body === "amp") return "&";
    if (body === "lt") return "<";
    if (body === "gt") return ">";
    if (body === "quot") return "\"";
    if (body === "apos") return "'";
    const hex = body.startsWith("#x") || body.startsWith("#X");
    const code = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
    if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) {
      throw new RosImportError(`非法 XML 字符实体 &${body};`);
    }
    return String.fromCodePoint(code);
  });
}

class XmlReader {
  private i = 0;

  constructor(private readonly src: string) {}

  private eof(): boolean {
    return this.i >= this.src.length;
  }

  private peek(): string {
    return this.src[this.i] ?? "";
  }

  private startsWith(s: string): boolean {
    return this.src.startsWith(s, this.i);
  }

  private fail(message: string): never {
    throw new RosImportError(`XML 解析失败（位置 ${this.i}）：${message}`);
  }

  private skipWs(): void {
    while (!this.eof() && /\s/.test(this.src[this.i]!)) this.i++;
  }

  private skipUntil(terminator: string, what: string): void {
    const idx = this.src.indexOf(terminator, this.i);
    if (idx < 0) this.fail(`${what}未闭合`);
    this.i = idx + terminator.length;
  }

  /** 跳过空白、注释、处理指令与 DOCTYPE 声明（不加载外部资源）。 */
  private skipMisc(): void {
    for (;;) {
      this.skipWs();
      if (this.startsWith("<!--")) {
        this.i += 4;
        this.skipUntil("-->", "注释");
      } else if (this.startsWith("<?")) {
        this.i += 2;
        this.skipUntil("?>", "处理指令");
      } else if (this.startsWith("<!DOCTYPE")) {
        this.i += 9;
        this.skipUntil(">", "DOCTYPE 声明");
      } else {
        break;
      }
    }
  }

  parseDocument(): XmlElement {
    if (this.src.charCodeAt(0) === 0xfeff) this.i = 1;
    this.skipMisc();
    if (this.eof()) this.fail("文档为空");
    const root = this.parseElement();
    this.skipMisc();
    if (!this.eof()) this.fail("根元素之后存在多余内容");
    return root;
  }

  private parseName(what: string): string {
    const start = this.i;
    while (!this.eof() && /[A-Za-z0-9_.:-]/.test(this.src[this.i]!)) this.i++;
    const name = this.src.slice(start, this.i);
    if (!name || !/^[A-Za-z_:]/.test(name)) this.fail(`${what}名称非法`);
    return name;
  }

  private parseElement(): XmlElement {
    if (this.peek() !== "<") this.fail("期望 <");
    this.i++;
    const name = this.parseName("元素");
    const attrs: Record<string, string> = {};
    for (;;) {
      this.skipWs();
      if (this.startsWith("/>")) {
        this.i += 2;
        return { name, attrs, children: [], text: "" };
      }
      if (this.peek() === ">") {
        this.i++;
        break;
      }
      if (this.eof()) this.fail(`开始标签 <${name}> 未闭合`);
      const attrName = this.parseName("属性");
      this.skipWs();
      if (this.peek() !== "=") this.fail(`属性 ${attrName} 缺少 =`);
      this.i++;
      this.skipWs();
      const quote = this.peek();
      if (quote !== "\"" && quote !== "'") this.fail(`属性 ${attrName} 的值缺少引号`);
      this.i++;
      const end = this.src.indexOf(quote, this.i);
      if (end < 0) this.fail(`属性 ${attrName} 的值未闭合`);
      const rawValue = this.src.slice(this.i, end);
      this.i = end + 1;
      if (Object.prototype.hasOwnProperty.call(attrs, attrName)) this.fail(`属性 ${attrName} 重复`);
      attrs[attrName] = decodeEntities(rawValue);
    }

    const node: XmlElement = { name, attrs, children: [], text: "" };
    for (;;) {
      if (this.eof()) this.fail(`元素 <${name}> 未闭合`);
      if (this.startsWith("</")) {
        this.i += 2;
        const closeName = this.parseName("结束标签");
        this.skipWs();
        if (this.peek() !== ">") this.fail(`结束标签 </${closeName}> 未闭合`);
        this.i++;
        if (closeName !== name) this.fail(`结束标签 </${closeName}> 与 <${name}> 不匹配`);
        return node;
      }
      if (this.startsWith("<!--")) {
        this.i += 4;
        this.skipUntil("-->", "注释");
        continue;
      }
      if (this.startsWith("<?")) {
        this.i += 2;
        this.skipUntil("?>", "处理指令");
        continue;
      }
      if (this.startsWith("<![CDATA[")) {
        this.i += 9;
        const end = this.src.indexOf("]]>", this.i);
        if (end < 0) this.fail("CDATA 未闭合");
        node.text += this.src.slice(this.i, end);
        this.i = end + 3;
        continue;
      }
      if (this.startsWith("<!")) this.fail("元素内容中不支持 <! 声明");
      if (this.peek() === "<") {
        node.children.push(this.parseElement());
        continue;
      }
      const textEnd = this.src.indexOf("<", this.i);
      const rawText = textEnd < 0 ? this.src.slice(this.i) : this.src.slice(this.i, textEnd);
      node.text += decodeEntities(rawText);
      this.i = textEnd < 0 ? this.src.length : textEnd;
    }
  }
}

function childrenNamed(node: XmlElement, name: string): XmlElement[] {
  return node.children.filter((c) => c.name === name);
}

function normalizeName(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

const DATASHEET_BY_NAME: ReadonlyMap<string, LegionaryDatasheet> = (() => {
  const map = new Map<string, LegionaryDatasheet>();
  for (const ds of Object.values(LEGIONARY_DATASHEETS)) {
    map.set(normalizeName(ds.name), ds);
    map.set(normalizeName(ds.name.replace(/^Legionary\s+/i, "")), ds);
  }
  return map;
})();

function matchOption(ds: LegionaryDatasheet, rawName: string): string | null {
  const wanted = normalizeName(rawName);
  const optionIds = new Set(ds.allowedLoadouts.flat());
  for (const id of optionIds) {
    const opt = LEGIONARY_WEAPON_OPTIONS[id];
    if (opt && normalizeName(opt.name) === wanted) return id;
  }
  return null;
}

const MARK_TOKENS: ReadonlySet<string> = new Set(LEGIONARY_MARKS);

/** 接受 "Khorne"、"Mark of Chaos: KHORNE" 等写法；必须恰好含一个 Mark 且无其他实词。 */
function matchMark(rawName: string): MarkOfChaos | null {
  const tokens = normalizeName(rawName).split(" ").filter(Boolean);
  const marks = tokens.filter((t) => MARK_TOKENS.has(t));
  const rest = tokens.filter((t) => !MARK_TOKENS.has(t));
  if (marks.length !== 1) return null;
  if (!rest.every((t) => t === "MARK" || t === "OF" || t === "CHAOS")) return null;
  return marks[0] as MarkOfChaos;
}

function selectionName(node: XmlElement): string {
  const name = node.attrs.name;
  if (name === undefined || name.trim() === "") {
    throw new RosImportError(`selection 缺少 name 属性（id=${node.attrs.id ?? "?"}）`);
  }
  return name;
}

function parsePointsFromCosts(costsNodes: XmlElement[]): number | null {
  let found = false;
  let sum = 0;
  for (const costs of costsNodes) {
    for (const cost of childrenNamed(costs, "cost")) {
      const name = normalizeName(cost.attrs.name ?? "");
      if (name !== "PTS" && name !== "PT" && name !== "POINTS") continue;
      const raw = cost.attrs.value;
      const value = Number(raw);
      if (raw === undefined || raw.trim() === "" || !Number.isFinite(value) || value < 0) {
        throw new RosImportError(`点数 cost 的 value 非法：${raw ?? "(缺失)"}`);
      }
      found = true;
      sum += value;
    }
  }
  return found ? sum : null;
}

function readPoints(root: XmlElement, forces: XmlElement[]): number | null {
  const rootPoints = parsePointsFromCosts(childrenNamed(root, "costs"));
  if (rootPoints !== null) return rootPoints;
  // roster 层没有声明点数（或只有空 <costs/>）时，回退到 force 层声明的点数。
  return parsePointsFromCosts(forces.flatMap((f) => childrenNamed(f, "costs")));
}

function parseOperativeSelection(sel: XmlElement, index: number, usedIds: Set<string>): RosterOperative {
  const rawName = selectionName(sel);
  const ds = DATASHEET_BY_NAME.get(normalizeName(rawName));
  if (!ds) {
    throw new RosImportError(`未知干员 "${rawName}"：只支持 Legionaries 数据卡（[LG] p.1–3）`);
  }

  const explicitId = (sel.attrs.id ?? "").trim();
  let id: string;
  if (explicitId) {
    if (usedIds.has(explicitId)) throw new RosImportError(`干员 selection id 重复：${explicitId}`);
    id = explicitId;
  } else {
    let n = index + 1;
    while (usedIds.has(`op-${n}`)) n++;
    id = `op-${n}`;
  }
  usedIds.add(id);

  const childSelections = childrenNamed(sel, "selections").flatMap((s) => childrenNamed(s, "selection"));
  const options: string[] = [];
  let mark: MarkOfChaos | null = null;

  for (const child of childSelections) {
    const childName = selectionName(child);
    const optionId = matchOption(ds, childName);
    if (optionId !== null) {
      if (options.includes(optionId)) {
        throw new RosImportError(`干员 ${id}（${ds.name}）重复选择了装备 "${childName}"`);
      }
      options.push(optionId);
      continue;
    }
    const childMark = matchMark(childName);
    if (childMark !== null) {
      if (mark !== null) {
        throw new RosImportError(`干员 ${id}（${ds.name}）选择了多个 Mark of Chaos（${mark} / ${childMark}）`);
      }
      mark = childMark;
      continue;
    }
    throw new RosImportError(
      `干员 ${id}（${ds.name}）含不支持的 selection "${childName}"：只支持数据卡装备选项与 Mark of Chaos`,
    );
  }

  if (mark === null) {
    throw new RosImportError(`干员 ${id}（${ds.name}）缺少 Mark of Chaos selection（[LG] p.4）`);
  }

  return { id, role: ds.role, loadout: options, mark };
}

/**
 * 导入 `.ros` XML 文本。结构 / 选项 / 编成 / Mark 不合法时抛 `RosImportError`。
 * 成功返回的军表已通过 `validateRoster`，loadout 按数据卡顺序规范化。
 */
export function importRos(xml: string): Roster {
  if (typeof xml !== "string" || xml.trim() === "") {
    throw new RosImportError("空的 .ros 内容");
  }
  if (xml.includes("\u0000") || xml.slice(0, 2) === "PK" || /^\s*PK/.test(xml)) {
    throw new RosImportError(
      "输入是 .rosz（ZIP 压缩包）字节而不是 XML：请用 importRosz 读取压缩包，或先解压出 .ros XML",
    );
  }

  const root = new XmlReader(xml).parseDocument();
  if (root.name !== "roster") {
    throw new RosImportError(`.ros 根元素应为 <roster>，收到 <${root.name}>`);
  }
  const name = (root.attrs.name ?? "").trim() || "Unnamed Roster";
  const forces = childrenNamed(root, "forces").flatMap((f) => childrenNamed(f, "force"));
  if (forces.length !== 1) {
    throw new RosImportError(`.ros 必须恰好包含 1 个 <force>（一支 kill team），收到 ${forces.length} 个`);
  }
  const points = readPoints(root, forces);
  const force = forces[0]!;
  const selections = childrenNamed(force, "selections").flatMap((s) => childrenNamed(s, "selection"));
  if (selections.length === 0) {
    throw new RosImportError("force 下没有干员 <selection>");
  }

  const usedIds = new Set<string>();
  const operatives = selections.map((sel, index) => parseOperativeSelection(sel, index, usedIds));
  const roster: Roster = { team: "legionaries", name, operatives, points };
  const errors = validateRoster(roster);
  if (errors.length > 0) {
    throw new RosImportError(`.ros 编成不合法：\n- ${errors.join("\n- ")}`);
  }
  return {
    ...roster,
    operatives: roster.operatives.map((op) => ({
      ...op,
      loadout: canonicalLoadout(op.role, op.loadout)!,
    })),
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * 导出为确定性 `.ros` 规范 XML（UTF-8、2 空格缩进）。
 * 先校验军表；loadout 按数据卡顺序写出。往返保证见文件头。
 */
export function exportRos(roster: Roster): string {
  assertValidRoster(roster);
  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
  lines.push(
    `<roster id="killzone-local-roster" name="${escapeXml(roster.name)}" battleScribeVersion="2.03" generatedBy="KillZone Local">`,
  );
  if (roster.points === null) {
    lines.push("  <costs/>");
  } else {
    lines.push("  <costs>");
    lines.push(`    <cost name="pts" typeId="points" value="${roster.points}"/>`);
    lines.push("  </costs>");
  }
  lines.push("  <forces>");
  lines.push('    <force id="force-1" name="Kill Team" catalogueName="Legionaries">');
  lines.push("      <selections>");
  for (const op of roster.operatives) {
    const ds = LEGIONARY_DATASHEETS[op.role];
    const loadout = canonicalLoadout(op.role, op.loadout)!;
    lines.push(
      `        <selection id="${escapeXml(op.id)}" name="${escapeXml(ds.name)}" type="model" number="1">`,
    );
    lines.push("          <selections>");
    for (const optionId of loadout) {
      const option = LEGIONARY_WEAPON_OPTIONS[optionId]!;
      lines.push(
        `            <selection id="${escapeXml(`${op.id}:${optionId}`)}" name="${escapeXml(option.name)}" type="upgrade" number="1"/>`,
      );
    }
    lines.push(
      `            <selection id="${escapeXml(`${op.id}:mark`)}" name="${escapeXml(`Mark of Chaos: ${op.mark}`)}" type="upgrade" number="1"/>`,
    );
    lines.push("          </selections>");
    lines.push("        </selection>");
  }
  lines.push("      </selections>");
  lines.push("    </force>");
  lines.push("  </forces>");
  lines.push("</roster>");
  return `${lines.join("\n")}\n`;
}
