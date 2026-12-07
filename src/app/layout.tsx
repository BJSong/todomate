import type { Metadata } from "next";
import "./weekly.css";
export const metadata: Metadata = {
  title: "나의 일주일",
  description: "내 손으로 계획하고 하나씩 완성하는 일주일",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
