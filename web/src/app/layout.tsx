import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Navbar } from "@/components/Navbar";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "ClinicalLens — Clinical Note NLP Extractor",
  description:
    "Extract diseases, symptoms, medications, allergies, and treatment recommendations from clinical note images.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${inter.className} min-h-screen bg-slate-50 text-slate-900`}>
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-center text-xs font-medium text-amber-900">
          Demo only - use synthetic notes, not real patient data
        </div>
        <Navbar />
        {children}
      </body>
    </html>
  );
}
