"use client";

import type { UiLogEntry } from "./gameController";
import { zhText } from "./zhTerms";

export function EventLog({ log }: { log: UiLogEntry[] }) {
  const entries = [...log].reverse();
  return (
    <section className="panel log-panel" aria-label="对局日志" data-testid="event-log">
      <div className="panel-head">
        <h3>对局日志</h3>
        <span className="panel-hint">回放步数 {log.filter((e) => e.kind === "action").length}</span>
      </div>
      <ol className="log-list">
        {entries.map((entry) => (
          <li key={entry.id} className={`log-entry log-${entry.kind}`}>
            <span className="log-kind">
              {entry.kind === "error" ? "拒绝" : entry.kind === "action" ? "动作" : "信息"}
            </span>
            <span className="log-text">
              {zhText(entry.text)}
              {entry.detail ? <span className="log-detail"> · {zhText(entry.detail)}</span> : null}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
