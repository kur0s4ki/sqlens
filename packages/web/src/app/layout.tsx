import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SQLens — Interactive Query Performance Analyzer",
  description:
    "Paste a PostgreSQL query and schema, get instant performance analysis with AI-powered optimization suggestions.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col bg-gray-950 text-gray-100 antialiased">
        {children}
      </body>
    </html>
  );
}
