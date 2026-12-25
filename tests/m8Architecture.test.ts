import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * M8 静态架构与安全边界断言（v4 §4.2 / 表 6-1 M8 / R4 / R5）：
 * 1. 无定时任务、无自动写库：知识库 / API / 页面不出现 setInterval/setTimeout/cron；
 *    检测入口只在用户点击检测按钮的 onClick 里；检测逻辑不写快照或活动数据。
 * 2. SQLite 只在服务端（node:sqlite 仅 knowledgeStore.ts）；客户端组件不接触服务端文件/密钥/引擎。
 * 3. 零 NEXT_PUBLIC_；测试与运行路径不发起网络请求（探针只读本地文件或注入）。
 * 4. 快照目录只增不改：mkdir 非递归 + 文件写入 flag "wx"，无删除/改名/覆盖旧快照的代码。
 * 5. 采纳策略：只有数据卡数值变更/新增可采纳；服务端二次校验 MANUAL_ONLY；界面按来源 kind 同样隐藏。
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(ROOT, "src");

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listSourceFiles(full));
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts")) out.push(full);
  }
  return out.sort();
}

function rel(file: string): string {
  return relative(ROOT, file).replaceAll("\\", "/");
}

function read(relPath: string): string {
  return readFileSync(join(ROOT, relPath), "utf8");
}

/** 去掉块注释与行注释（保留字符串内容；静态审查足够用）。 */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function importSpecifiers(source: string): string[] {
  const clean = stripComments(source);
  const specs: string[] = [];
  for (const re of [
    /\bfrom\s+["']([^"']+)["']/g,
    /\bimport\s+["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ]) {
    for (const match of clean.matchAll(re)) {
      if (match[1]) specs.push(match[1]);
    }
  }
  return specs;
}

function sliceBetween(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  expect(start, `找不到 ${startMarker}`).toBeGreaterThanOrEqual(0);
  const end = source.indexOf(endMarker, start + startMarker.length);
  expect(end, `找不到 ${endMarker}`).toBeGreaterThan(start);
  return source.slice(start, end);
}

const knowledgeFiles = listSourceFiles(join(SRC, "knowledge"));
const serverFiles = listSourceFiles(join(SRC, "server"));
const apiFiles = listSourceFiles(join(SRC, "app", "api"));
const knowledgeUiFiles = listSourceFiles(join(SRC, "app", "knowledge"));
const m8Files = [...knowledgeFiles, ...serverFiles, ...apiFiles, ...knowledgeUiFiles];

describe("M8 架构：无定时任务 / 无自动写库 / SQLite 只在服务端", () => {
  it("核心 M8 文件齐全", () => {
    const required = [
      "src/knowledge/types.ts",
      "src/knowledge/diff.ts",
      "src/knowledge/hash.ts",
      "src/knowledge/snapshot.ts",
      "src/knowledge/report.ts",
      "src/knowledge/catalog.ts",
      "src/server/knowledgeStore.ts",
      "src/server/knowledgeSnapshots.ts",
      "src/server/knowledgeProbe.ts",
      "src/server/knowledgeService.ts",
      "src/server/knowledgeHttp.ts",
      "src/app/api/knowledge/state/route.ts",
      "src/app/api/knowledge/detect/route.ts",
      "src/app/api/knowledge/candidates/[id]/accept/route.ts",
      "src/app/api/knowledge/candidates/[id]/ignore/route.ts",
      "src/app/api/knowledge/snapshots/[id]/rollback/route.ts",
      "src/app/knowledge/page.tsx",
      "src/app/knowledge/KnowledgeConsole.tsx",
    ];
    for (const file of required) {
      expect(existsSync(join(ROOT, file)), `缺少 ${file}`).toBe(true);
    }
  });

  it("M8 代码不出现定时器 / cron / 自动调度；检测只由按钮 onClick 手动触发", () => {
    for (const file of m8Files) {
      const clean = stripComments(readFileSync(file, "utf8"));
      const bad = clean.match(/\b(setInterval|setTimeout|setImmediate|requestAnimationFrame|node-cron|CronJob|cron)\b/g);
      expect(bad, `${rel(file)} 不得包含定时任务/自动调度`).toBeNull();
    }
    const pkg = JSON.parse(read("package.json")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
    const deps = Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) });
    expect(deps.filter((name) => /cron|schedule|agenda|bull/i.test(name))).toEqual([]);
    expect(Object.values(pkg.scripts ?? {}).filter((script) => /cron|schedule/i.test(script))).toEqual([]);

    const consoleSource = read("src/app/knowledge/KnowledgeConsole.tsx");
    const cleanConsole = stripComments(consoleSource);
    expect(cleanConsole.match(/useEffect\s*\(/g) ?? []).toHaveLength(1);
    expect(cleanConsole.match(/run\("detect",\s*"\/api\/knowledge\/detect"\)/g) ?? []).toHaveLength(1);
    expect(cleanConsole).toMatch(
      /onClick=\{\(\)\s*=>\s*void run\("detect",\s*"\/api\/knowledge\/detect"\)\}/,
    );
    // 页面挂载时只 GET 只读状态，不调用检测 / 采纳 / 回退
    const loadBody = sliceBetween(cleanConsole, "const load = useCallback(", "}, []);");
    expect(loadBody).toContain('requestState("/api/knowledge/state", { method: "GET" })');
    expect(loadBody).not.toMatch(/detect|candidates|snapshots|method:\s*"POST"/);
    const effectBody = sliceBetween(cleanConsole, "useEffect(() => {", "}, [load]);");
    expect(effectBody.replace("useEffect(() => {", "").trim()).toBe("void load();");

    const service = read("src/server/knowledgeService.ts");
    const detectBody = sliceBetween(
      service,
      "detect(options: DetectOptions = {}): DetectionOutcome {",
      "acceptCandidate(candidateId: string): AcceptOutcome {",
    );
    expect(detectBody).not.toMatch(/writeImmutableSnapshot\s*\(/);
    expect(detectBody).not.toMatch(/insertSnapshot\s*\(/);
    expect(detectBody).not.toMatch(/setActiveSnapshotId\s*\(/);
    expect(detectBody).not.toMatch(/updateCandidateDecision\s*\(/);
    expect(detectBody).not.toMatch(/\.acceptCandidate\s*\(/);
    expect(detectBody).toMatch(/decision:\s*"pending"/);
    expect(detectBody).toMatch(/this\.store\.insertCandidate\(candidate\)/);
  });

  it("node:sqlite 只在服务端 knowledgeStore.ts 使用；客户端组件与 API 路由边界正确", () => {
    const allSrc = listSourceFiles(SRC);
    for (const file of allSrc) {
      const specs = importSpecifiers(readFileSync(file, "utf8"));
      if (specs.some((s) => s === "node:sqlite" || s.startsWith("node:sqlite/"))) {
        // M8 知识库存储 + M9 LLM 设置存储（同为服务端 SQLite 持久层）
        expect(
          ["src/server/knowledgeStore.ts", "src/server/llmStore.ts"],
          "node:sqlite 只允许出现在 src/server/*Store.ts",
        ).toContain(rel(file));
      }
    }
    expect(importSpecifiers(read("src/server/knowledgeStore.ts"))).toContain("node:sqlite");
    expect(importSpecifiers(read("src/server/llmStore.ts"))).toContain("node:sqlite");

    // 客户端校验台组件只依赖 react，不直接碰服务端 / 数据库 / 引擎 / 知识层
    const consoleSpecs = importSpecifiers(read("src/app/knowledge/KnowledgeConsole.tsx"));
    expect(consoleSpecs).toEqual(["react"]);
    const pageSpecs = importSpecifiers(read("src/app/knowledge/page.tsx"));
    expect(pageSpecs).toEqual(["./KnowledgeConsole"]);
    const consoleClean = stripComments(read("src/app/knowledge/KnowledgeConsole.tsx"));
    expect(consoleClean).not.toMatch(/node:sqlite|node:fs|DatabaseSync|better-sqlite3/);
    expect(consoleClean).not.toMatch(/\b(commit|applyAction)\s*\(/);
    expect(consoleClean).toMatch(/fetch\(\s*url/);

    // API 路由：全部 nodejs 运行时 + 动态；不写 "use client"；只 import src/server 的辅助模块
    const routeFiles = apiFiles.filter((file) => file.endsWith("route.ts"));
    expect(routeFiles).toHaveLength(12); // M8 知识库 5 个 + M9 LLM 设置 5 个 + §30 AI 自演 1 个 + §40 棋盘意图 1 个
    for (const file of routeFiles) {
      const fileRel = rel(file);
      const source = readFileSync(file, "utf8");
      expect(source).toMatch(/export const runtime = "nodejs";/);
      expect(source).toMatch(/export const dynamic = "force-dynamic";/);
      expect(source.startsWith('"use client"')).toBe(false);
      for (const spec of importSpecifiers(source)) {
        expect(spec.startsWith("."), `${fileRel} 不应 import 外部模块 ${spec}`).toBe(true);
        const resolved = posix.normalize(posix.join(posix.dirname(fileRel), spec));
        expect(resolved.startsWith("src/server/"), `${fileRel} 只能 import src/server：${spec}`).toBe(true);
      }
      // 路由不直接接触密文/解密逻辑（密钥台账只在服务端 service/store 里），也不得用 NEXT_PUBLIC_
      expect(stripComments(source), `${fileRel} 不得直接处理密文/解密`).not.toMatch(/ciphertext|decrypt/i);
      expect(source.includes("NEXT_PUBLIC_")).toBe(false);
    }
    const acceptRouteSource = read("src/app/api/knowledge/candidates/[id]/accept/route.ts");
    expect(acceptRouteSource).toMatch(/service\.acceptCandidate\(decodeURIComponent\(id\)\)/);
    const detectRouteSource = read("src/app/api/knowledge/detect/route.ts");
    expect(detectRouteSource).toMatch(/service\.detect\(\{ probes \}\)/);

    // M9 LLM 设置页：客户端组件只依赖 react，不碰服务端模块/密钥/数据库；接口只走 /api/llm
    const llmClientSource = read("src/app/llm/LlmSettings.tsx");
    expect(importSpecifiers(llmClientSource)).toEqual(["react"]);
    expect(importSpecifiers(read("src/app/llm/page.tsx"))).toEqual(["./LlmSettings"]);
    const llmClientClean = stripComments(llmClientSource);
    expect(llmClientClean).not.toMatch(/node:sqlite|node:fs|DatabaseSync|node:crypto/);
    expect(llmClientClean).not.toMatch(/ciphertext|createCipheriv/);
    expect(llmClientClean).not.toMatch(/setInterval|setTimeout/);
    expect(llmClientClean).toMatch(/\/api\/llm\/providers/);
    for (const file of [llmClientSource, read("src/server/llmStore.ts"), read("src/server/llmService.ts")]) {
      expect(file.includes("NEXT_PUBLIC_")).toBe(false);
    }
    // 服务端 LLM 模块不依赖 UI / React / Next
    for (const relPath of ["src/server/llmService.ts", "src/server/llmHttp.ts", "src/server/llmStore.ts"]) {
      const specs = importSpecifiers(read(relPath));
      expect(
        specs.filter((spec) => spec === "react" || spec.startsWith("next") || spec.startsWith("../ui") || spec.startsWith("../app")),
        `${relPath} 服务端不得依赖 UI/Next/React`,
      ).toEqual([]);
    }

    // 知识层纯模块不碰服务端 / 文件系统；服务端不碰 UI/React
    for (const file of knowledgeFiles) {
      const specs = importSpecifiers(readFileSync(file, "utf8"));
      for (const spec of specs) {
        expect(
          spec.startsWith("./") ||
            spec === "node:crypto" ||
            spec === "../data/legionaries",
          `${rel(file)} 知识层出现意外依赖 ${spec}`,
        ).toBe(true);
      }
    }
    for (const file of serverFiles) {
      const specs = importSpecifiers(readFileSync(file, "utf8"));
      expect(
        specs.filter((spec) => spec === "react" || spec.startsWith("next") || spec.startsWith("../ui") || spec.startsWith("../app")),
        `${rel(file)} 服务端不得依赖 UI/Next/React`,
      ).toEqual([]);
    }
    const service = read("src/server/knowledgeService.ts");
    expect(service).toMatch(/import \{ KT3_PARAMS \} from "\.\.\/engine\/params"/);
    expect(service).toMatch(/edition: KT3_PARAMS\.edition/);
  });

  it("零 NEXT_PUBLIC_ 、M8 运行时不发起网络请求（探针只取本地轻量标识 / 注入）", () => {
    const allSrc = listSourceFiles(SRC);
    for (const file of allSrc) {
      const source = readFileSync(file, "utf8");
      expect(source.includes("NEXT_PUBLIC_"), `${rel(file)} 不得使用 NEXT_PUBLIC_`).toBe(false);
    }
    // 服务端 / 知识层不得发起出站请求；客户端校验台只允许 fetch 同源 /api/knowledge/* 接口
    for (const file of [...knowledgeFiles, ...serverFiles]) {
      const clean = stripComments(readFileSync(file, "utf8"));
      expect(clean, `${rel(file)} 不得发起网络请求`).not.toMatch(/\bfetch\s*\(/);
      expect(clean).not.toMatch(/from\s+["'](node:https?|undici|axios|node-fetch)["']/);
      expect(clean).not.toMatch(/XMLHttpRequest/);
    }
    const consoleClean = stripComments(read("src/app/knowledge/KnowledgeConsole.tsx"));
    expect(consoleClean.match(/\bfetch\s*\(/g) ?? []).toHaveLength(1);
    expect(consoleClean).toMatch(/fetch\(\s*url\s*,/);
    expect(consoleClean).not.toMatch(/https?:\/\//);
    for (const file of apiFiles) {
      const clean = stripComments(readFileSync(file, "utf8"));
      expect(clean, `${rel(file)} 不得发起网络请求`).not.toMatch(/\bfetch\s*\(/);
      expect(clean).not.toMatch(/from\s+["'](node:https?|undici|axios|node-fetch)["']/);
    }
  });
});

describe("M8 架构：快照只增不改 / 采纳策略 / 数据表字段", () => {
  it("快照文件层只新建目录与 wx 文件，不删除、不改名、不覆盖旧快照", () => {
    const snapshots = stripComments(read("src/server/knowledgeSnapshots.ts"));
    expect(snapshots).toMatch(/mkdirSync\(dir\)/);
    expect(snapshots).toMatch(/flag:\s*"wx"/);
    expect(snapshots).not.toMatch(/\b(rmSync|unlinkSync|rmdirSync|renameSync|copyFileSync|truncateSync|appendFileSync)\b/);
    expect((snapshots.match(/writeFileSync\s*\(/g) ?? []).length).toBe(1);
    const snapshotPure = read("src/knowledge/snapshot.ts");
    expect(snapshotPure).toMatch(/`\$\{ts\}_\$\{safeSource\}_\$\{dataHash\.slice\(0, 8\)\}`/);

    const service = read("src/server/knowledgeService.ts");
    expect(service).not.toMatch(/\b(writeFileSync|mkdirSync|appendFileSync|rmSync|unlinkSync)\s*\(/);
    const acceptBody = sliceBetween(
      service,
      "acceptCandidate(candidateId: string): AcceptOutcome {",
      "ignoreCandidate(candidateId: string): IgnoreOutcome {",
    );
    expect(acceptBody).toMatch(/isAutoAppliableCandidate\(\{/);
    expect(acceptBody).toMatch(/KnowledgeError\(\s*"MANUAL_ONLY"/);
    expect(acceptBody).toMatch(/writeImmutableSnapshot\(this\.rootDir, payload\)/);
    expect(acceptBody).toMatch(/this\.store\.insertSnapshot\(/);
    expect(acceptBody).toMatch(/setActiveSnapshotId\(payload\.id\)/);
    expect(acceptBody).toMatch(/updateCandidateDecision\(candidate\.id, "accepted"\)/);

    const rollbackBody = sliceBetween(
      service,
      "rollbackToSnapshot(snapshotId: string): RollbackOutcome {",
      "export function createKnowledgeService(",
    );
    expect(rollbackBody).toMatch(/sourceId: "rollback"/);
    expect(rollbackBody).toMatch(/rollbackOf: targetRow\.id/);
    expect(rollbackBody).toMatch(/writeImmutableSnapshot\(this\.rootDir, payload\)/);
    expect(rollbackBody).toMatch(/updateCandidateDecision\(id, "pending"\)/);
    expect(rollbackBody).toMatch(/updateCandidateDecision\(id, "accepted"\)/);
  });

  it("采纳策略：仅数据卡数值变更 / 新增条目自动可采纳；界面按来源 kind 二次隐藏", () => {
    const diffSource = read("src/knowledge/diff.ts");
    const policyBody = sliceBetween(
      diffSource,
      "export function isAutoAppliableCandidate(input: {",
      "export const DIFF_TYPE_LABELS",
    );
    expect(policyBody).toMatch(/input\.sourceKind === "datasheet"/);
    expect(policyBody).toMatch(/input\.autoAppliable === true/);
    expect(policyBody).toMatch(/input\.diffType === "value_change" \|\| input\.diffType === "added"/);

    const consoleSource = stripComments(read("src/app/knowledge/KnowledgeConsole.tsx"));
    const canAcceptBody = sliceBetween(consoleSource, "function canAccept(", "function manualReason(");
    expect(canAcceptBody).toMatch(/source\?\.kind === "datasheet"/);
    expect(canAcceptBody).toMatch(/candidate\.autoAppliable === true/);
    expect(canAcceptBody).toMatch(/candidate\.diffType === "value_change" \|\| candidate\.diffType === "added"/);
    expect(consoleSource).toMatch(/accept \? \(/);
    expect(consoleSource).toMatch(/manual-only-\$\{candidate\.id\}/);
    expect(consoleSource).toMatch(/需人工 · 无采纳按钮/);
  });

  it("SQLite 表结构包含 v4 §4.2 必需列，快照索引扩展定位与哈希字段", () => {
    const store = read("src/server/knowledgeStore.ts");
    const sourceTable = sliceBetween(store, "CREATE TABLE IF NOT EXISTS knowledge_source (", ");");
    for (const column of [
      "id",
      "kind",
      "channel",
      "title",
      "local_path",
      "local_version",
      "upstream_version",
      "local_hash",
      "upstream_hash",
      "checked_at",
      "status",
    ]) {
      expect(sourceTable, `knowledge_source 缺列 ${column}`).toMatch(new RegExp(`\\b${column}\\b`));
    }
    const candidateTable = sliceBetween(store, "CREATE TABLE IF NOT EXISTS diff_candidate (", ");");
    for (const column of [
      "id",
      "source_id",
      "diff_type",
      "path",
      "old_value",
      "new_value",
      "auto_appliable",
      "decision",
      "detected_at",
    ]) {
      expect(candidateTable, `diff_candidate 缺列 ${column}`).toMatch(new RegExp(`\\b${column}\\b`));
    }
    const snapshotTable = sliceBetween(store, "CREATE TABLE IF NOT EXISTS snapshot (", ");");
    for (const column of [
      "id",
      "created_at",
      "source_id",
      "diff_ids",
      "note",
      "snapshot_dir",
      "data_hash",
      "payload_hash",
      "parent_id",
      "rollback_of",
    ]) {
      expect(snapshotTable, `snapshot 缺列 ${column}`).toMatch(new RegExp(`\\b${column}\\b`));
    }
  });

  it("首页与校验台互通入口；默认首页为全灭壳，旧 GameShell 保留在实验入口", () => {
    const shell = read("src/ui/GameShell.tsx");
    expect(shell).toMatch(/href="\/knowledge"/);
    const consoleSource = read("src/app/knowledge/KnowledgeConsole.tsx");
    expect(consoleSource).toMatch(/href="\/"/);
    const page = read("src/app/page.tsx");
    expect(importSpecifiers(page)).toEqual(["../ui/EliminationShell"]);
    const legacy = read("src/app/legacy/page.tsx");
    expect(importSpecifiers(legacy)).toEqual(["../../ui/GameShell"]);
    const layout = read("src/app/layout.tsx");
    expect(importSpecifiers(layout).sort()).toEqual(["./globals.css", "next", "react"]);
  });
});
