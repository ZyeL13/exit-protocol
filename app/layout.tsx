import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EXIT PROTOCOL | Liquidity Intelligence",
  description: "Evidence-based liquidity inspection for Solana tokens."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
