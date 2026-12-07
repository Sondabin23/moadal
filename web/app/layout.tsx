import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "모아달 MOADAL | 우리 팀의 일정과 순간",
  description: "함께하는 일정을 계획하고 소중한 사진을 나누는 팀 공간, 모아달",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
    apple: "/moadal-app-icon-192.png",
  },
  manifest: "/manifest.webmanifest",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className="antialiased">{children}</body>
    </html>
  );
}
