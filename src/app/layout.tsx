import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "KillZone Local · Kill Team 第 3 版数字对战台",
  description:
    "Kill Team 第 3 版纯本地数字对战台：无任务开放对战、确定性引擎、Action 单入口与 2D 棋盘界面。",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
