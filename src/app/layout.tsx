import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Temporal-Aware Search Agent | Elite Hiring Challenge",
  description:
    "A state-of-the-art ReAct AI search agent engineered with timestamped memory injection and dynamic temporal reasoning.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#09090b] text-[#f4f4f5] antialiased selection:bg-indigo-500/30 selection:text-indigo-200">
        {children}
      </body>
    </html>
  );
}

