import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "DescentForge", template: "%s · DescentForge" },
  description: "A private family tree your family builds together.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#1C1A19", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark">
      <body>{children}</body>
    </html>
  );
}
