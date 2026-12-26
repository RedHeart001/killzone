import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * M6 架构静态断言（v4 §4.6「UI 与引擎之间只有 Action 一个入口」）：
 * 1. src/ui 下只有 engineBridge.ts 可以接触引擎 / AI / 数据 / 几何层；
 * 2. src/app 只能接触 src/ui 与 Next/React 外壳；
 * 3. 写入口 commit 只在 engineBridge.applyAction 中出现；
 * 4. 桥接层的 applyAction 只在 gameController.dispatchAction 中被调用；
 * 5. UI 不直接调用 Action.apply / Action.canExecute 来改状态（预览由桥接层统一处理）。
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const UI_DIR = join(ROOT, "src", "ui");
const APP_DIR = join(ROOT, "src", "app");

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      out.push(...listSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out.sort();
}

function rel(file: string): string {
  return relative(ROOT, file).replaceAll("\\", "/");
}

function resolveLocalImport(fromFileRel: string, spec: string): string {
  return posix.normalize(posix.join(posix.dirname(fromFileRel), spec));
}

/** 去掉块注释与行注释（保留字符串内容；测试代码足够用）。 */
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

function countMatches(source: string, re: RegExp): number {
  return [...source.matchAll(re)].length;
}

function sliceBetween(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  expect(start, `找不到 ${startMarker}`).toBeGreaterThanOrEqual(0);
  const end = source.indexOf(endMarker, start + startMarker.length);
  expect(end, `找不到 ${endMarker}`).toBeGreaterThan(start);
  return source.slice(start, end);
}

const uiFiles = listSourceFiles(UI_DIR);
const appFiles = listSourceFiles(APP_DIR);

describe("M6 架构：UI 与引擎之间只有 Action 一个入口（v4 §4.6）", () => {
  it("src/ui 下只有 engineBridge.ts 可以 import 引擎 / AI / 数据 / 几何层", () => {
    expect(uiFiles.length).toBeGreaterThanOrEqual(10);
    const forbidden = /^\.\.\/(engine|ai|data|geometry)(\/|$)/;
    for (const file of uiFiles) {
      const specifiers = importSpecifiers(readFileSync(file, "utf8"));
      if (rel(file) !== "src/ui/engineBridge.ts") {
        const bad = specifiers.filter((s) => forbidden.test(s));
        expect(bad, `${rel(file)} 不得直接依赖引擎/AI/数据/几何层`).toEqual([]);
        const external = specifiers.filter((s) => !s.startsWith("./") && !s.startsWith("../ui/"));
        for (const spec of external) {
          expect(
            ["react", "zustand", "next", "three"].some((allowed) => spec === allowed || spec.startsWith(`${allowed}/`)),
            `${rel(file)} 出现了意外的外部依赖 ${spec}`,
          ).toBe(true);
        }
      }
    }
    const bridgeSpecs = importSpecifiers(readFileSync(join(UI_DIR, "engineBridge.ts"), "utf8"));
    expect(bridgeSpecs.some((s) => s === "../ai/candidates")).toBe(true);
    expect(bridgeSpecs.some((s) => s === "../data/openPlay")).toBe(true);
    expect(bridgeSpecs.some((s) => s.startsWith("../engine/"))).toBe(true);
  });

  it("src/app 只 import src/ui 与 Next/React/CSS，不触碰引擎与数据层（M8 API 路由仅额外允许 src/server）", () => {
    expect(appFiles.length).toBeGreaterThanOrEqual(2);
    for (const file of appFiles) {
      const fileRel = rel(file);
      const isApiRoute = /^src\/app\/api\/.+\/route\.ts$/.test(fileRel);
      const specifiers = importSpecifiers(readFileSync(file, "utf8"));
      for (const spec of specifiers) {
        const localTarget = spec.startsWith(".") ? resolveLocalImport(fileRel, spec) : null;
        const m8ServerImport =
          isApiRoute && localTarget !== null && localTarget.startsWith("src/server/");
        const allowed =
          spec.startsWith("./") ||
          spec.startsWith("../ui/") ||
          (localTarget !== null && localTarget.startsWith("src/ui/") && spec.startsWith("../../ui/")) ||
          m8ServerImport ||
          spec === "next" ||
          spec.startsWith("next/") ||
          spec === "react" ||
          spec.startsWith("react/") ||
          spec.endsWith(".css");
        expect(allowed, `${fileRel} 不得 import ${spec}`).toBe(true);
        expect(
          localTarget === null ||
            localTarget.startsWith("src/app/") ||
            localTarget.startsWith("src/ui/") ||
            (isApiRoute && localTarget.startsWith("src/server/")),
          `${fileRel} 不得跨层 import ${spec}（解析为 ${localTarget}）`,
        ).toBe(true);
      }
    }
    const page = readFileSync(join(APP_DIR, "page.tsx"), "utf8");
    expect(page).toMatch(/from\s+["']\.\.\/ui\/ExpeditionRoot["']/);
    const legacy = readFileSync(join(APP_DIR, "legacy", "page.tsx"), "utf8");
    expect(legacy).toMatch(/from\s+["']\.\.\/\.\.\/ui\/GameShell["']/);
  });

  it("引擎 commit 只在 engineBridge.applyAction 中出现一次，且 UI 不直接调用 Action.apply", () => {
    const commitFiles: string[] = [];
    for (const file of uiFiles) {
      const clean = stripComments(readFileSync(file, "utf8"));
      const count = countMatches(clean, /\bcommit\s*\(/g);
      if (count > 0) commitFiles.push(`${rel(file)}:${count}`);
      expect(countMatches(clean, /\.apply\s*\(/g), `${rel(file)} 不得直接调用 Action.apply`).toBe(0);
    }
    expect(commitFiles).toEqual(["src/ui/engineBridge.ts:1"]);

    const bridge = stripComments(readFileSync(join(UI_DIR, "engineBridge.ts"), "utf8"));
    const applyActionBody = sliceBetween(bridge, "export function applyAction(", "export function actionCostFor(");
    expect(applyActionBody).toMatch(/const result = commit\(state, action, ctx\);/);
    expect(countMatches(applyActionBody, /\bcommit\s*\(/g)).toBe(1);
    expect(applyActionBody).toMatch(/action:\s*Action/);
    // 失败原样返回 state/replay（不产生新状态、不扣成本）
    expect(applyActionBody).toMatch(/if\s*\(!result\.ok\)/);
  });

  it("桥接层 applyAction 只在 gameController.dispatchAction 中被调用一次", () => {
    const callsByFile = new Map<string, number>();
    for (const file of uiFiles) {
      const clean = stripComments(readFileSync(file, "utf8"));
      const count = countMatches(clean, /\bapplyAction\s*\(/g);
      if (count > 0) callsByFile.set(rel(file), count);
    }
    // engineBridge 的 export function applyAction( 是定义；gameController 的调用是唯一写入口
    expect(callsByFile.get("src/ui/engineBridge.ts")).toBe(1);
    expect(callsByFile.get("src/ui/gameController.ts")).toBe(1);
    expect([...callsByFile.keys()].sort()).toEqual([
      "src/ui/engineBridge.ts",
      "src/ui/gameController.ts",
    ]);

    const controller = stripComments(readFileSync(join(UI_DIR, "gameController.ts"), "utf8"));
    const dispatchBody = sliceBetween(controller, "export function dispatchAction(", "export function resetGame(");
    expect(dispatchBody).toMatch(/applyAction\(session\.state, session\.replay, action, session\.params\)/);
    expect(countMatches(dispatchBody, /\bapplyAction\s*\(/g)).toBe(1);
    expect(dispatchBody).toMatch(/const result = applyAction/);
  });

  it("控制器只通过 engineBridge / viewModel 工作，store 只把 dispatch 接到 controller", () => {
    const controller = readFileSync(join(UI_DIR, "gameController.ts"), "utf8");
    const specs = importSpecifiers(controller);
    expect(specs.sort()).toEqual(["./engineBridge", "./viewModel"]);

    const store = stripComments(readFileSync(join(UI_DIR, "gameStore.ts"), "utf8"));
    expect(store).toMatch(/from\s+["']zustand["']/);
    expect(store).toMatch(/dispatch:\s*\(action\)\s*=>\s*set\(\(s\)\s*=>\s*dispatchAction\(s,\s*action\)\)/);
    expect(store).not.toMatch(/\.apply\s*\(/);

    const viewModel = readFileSync(join(UI_DIR, "viewModel.ts"), "utf8");
    expect(importSpecifiers(viewModel)).toEqual(["./engineBridge"]);
  });

  it("组件层只能从 viewModel / engineBridge 取只读数据，不出现写状态的引擎调用", () => {
    for (const file of uiFiles) {
      const name = rel(file);
      if (!name.endsWith(".tsx")) continue;
      const clean = stripComments(readFileSync(file, "utf8"));
      expect(clean, `${name} 不得出现 commit(`).not.toMatch(/\bcommit\s*\(/);
      expect(clean, `${name} 不得出现 applyAction(`).not.toMatch(/\bapplyAction\s*\(/);
      for (const spec of importSpecifiers(clean)) {
        const fromBridgeOrView = spec === "./engineBridge" || spec === "./viewModel";
        const localUi =
          spec === "./gameStore" ||
          spec === "./gameController" ||
          spec === "./renderBoard" ||
          /^\.\/(ActionPanel|AiPanel|ApprovedOpsPanel|BoardCanvas|EliminationBoard3D|EliminationShell|ExpeditionRoot|ExpeditionShell|EventLog|GameShell|MeasurePanel|MissionPanel|OperativePanel|ReportPanel|StatusBars|eliminationBoard3DMath|campaignStorage|zhTerms)$/.test(
            spec,
          );
        const threeRendererOnly = spec === "three" && name === "src/ui/EliminationBoard3D.tsx";
        expect(fromBridgeOrView || localUi || spec === "react" || threeRendererOnly, `${name} 不得 import ${spec}`).toBe(true);
      }
    }
  });
});
