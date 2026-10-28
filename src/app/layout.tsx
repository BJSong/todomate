import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import "./playmore-theme.css";
export const metadata: Metadata = {
  title: "나의 용 성장 기록서",
  description: "나의 용과 함께 쌓아 가는 하루의 시간표",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>
        <div className="journal-shell">
          <header className="journal-header">
            <Link href="/tablet" className="journal-brand">
              <i className="journal-brand-mark" aria-hidden="true" />
              <strong>dragon journal</strong>
              <span>
                나의 용과 함께
                <br />
                쌓아 가는 하루
              </span>
            </Link>
            <nav aria-label="주 메뉴">
              <Link href="/tablet">오늘의 시간표</Link>
              <Link href="/parent">보호자 공간 ↗</Link>
            </nav>
          </header>
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
