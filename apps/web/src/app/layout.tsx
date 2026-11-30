import type { Metadata } from "next";
import { IBM_Plex_Sans, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "PharmaLead | Commercial Operations & Field Assistant",
  description:
    "Role-focused pharmaceutical commercial operations for inquiry capture, smart team assignments, follow-up tracking, and compliant sales guidance.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${plusJakarta.variable} ${ibmPlexSans.variable}`}>
      <body className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)] font-sans">
        {children}
      </body>
    </html>
  );
}
