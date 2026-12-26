import { afterEach, describe, expect, it, vi } from "vitest";
import { clearExpeditionSave, EXPEDITION_SAVE_KEY, loadExpeditionSave, saveExpeditionProfile } from "../src/ui/campaignStorage";
import { createExpeditionProfile } from "../src/data/expedition";

function memoryWindow() {
  const data = new Map<string, string>();
  const localStorage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, String(value)); }, removeItem: (key: string) => { data.delete(key); } };
  vi.stubGlobal("window", { localStorage });
  return { data, localStorage };
}
afterEach(() => { vi.unstubAllGlobals(); });
describe("本机远征档：失败绝不偷偷重建", () => {
  it("空存储不创建档；保存后可读回同一份合法档案；只有显式清除才删除", () => {
    const { data } = memoryWindow();
    expect(loadExpeditionSave()).toEqual({ kind: "empty" });
    const p = createExpeditionProfile();
    saveExpeditionProfile(p);
    expect(loadExpeditionSave()).toMatchObject({ kind: "ok", profile: p });
    clearExpeditionSave(); expect(data.size).toBe(0);
  });
  it("损坏 JSON 与未知版本返回坏档和完整原文，不覆盖原存储", () => {
    const { data } = memoryWindow();
    for (const raw of ["{broken", JSON.stringify({ ...createExpeditionProfile(), version: 99 }), JSON.stringify({ ...createExpeditionProfile(), merit: -1 })]) {
      data.set(EXPEDITION_SAVE_KEY, raw);
      const loaded = loadExpeditionSave();
      expect(loaded).toMatchObject({ kind: "bad", raw });
      expect(data.get(EXPEDITION_SAVE_KEY)).toBe(raw);
    }
  });
  it("配额或隐私设置抛错时保存失败会上抛，不以空档替换", () => {
    const { data, localStorage } = memoryWindow();
    localStorage.setItem = () => { throw new Error("quota"); };
    expect(() => saveExpeditionProfile(createExpeditionProfile())).toThrow("quota");
    expect(data.size).toBe(0);
  });
});
