import { parseExpeditionProfile, type ExpeditionProfile } from "./engineBridge";
export const EXPEDITION_SAVE_KEY = "killzone-local.expedition.v1";
export type ExpeditionLoad = { kind: "empty" } | { kind: "ok"; profile: ExpeditionProfile; raw: string } | { kind: "bad"; raw: string; error: string };
export function loadExpeditionSave(): ExpeditionLoad {
  if (typeof window === "undefined") return { kind: "empty" };
  const raw = window.localStorage.getItem(EXPEDITION_SAVE_KEY);
  if (raw === null) return { kind: "empty" };
  const parsed = parseExpeditionProfile(raw);
  return parsed.ok ? { kind: "ok", profile: parsed.profile, raw } : { kind: "bad", raw, error: parsed.error };
}
export function saveExpeditionProfile(profile: ExpeditionProfile): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(EXPEDITION_SAVE_KEY, JSON.stringify(profile));
}
export function clearExpeditionSave(): void {
  if (typeof window !== "undefined") window.localStorage.removeItem(EXPEDITION_SAVE_KEY);
}
export function downloadRawBackup(raw: string, name = "killzone-expedition-damaged.txt"): void {
  const blob = new Blob([raw], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob); const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
