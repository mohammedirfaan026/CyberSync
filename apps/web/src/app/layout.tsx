import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "PharmaLead | Healthcare Inquiry & Sales Workspace",
  description: "Capture healthcare inquiries, review matches, balance team assignments, and stay on top of follow-ups.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={plusJakarta.className}>
      <body className="min-h-screen bg-[#F6F8FA] text-[#0F172A]">{children}</body>
    </html>
  );
}
