import type { Metadata, Viewport } from "next";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export const metadata: Metadata = {
  title: "Meow",
  description: "Meow — Calm AI assistant with live web search and memory.",
  icons: {
    icon: "/icon.svg",
  },
};

const THEME_INIT_SCRIPT = `
(function () {
  try {
    localStorage.removeItem('meow-theme');
    var now = new Date();
    var h = now.getHours();
    var autoTheme = (h >= 6 && h < 18) ? 'light' : 'dark';
    var y = now.getFullYear();
    var m = String(now.getMonth() + 1).padStart(2, '0');
    var d = String(now.getDate()).padStart(2, '0');
    var slot = y + '-' + m + '-' + d + '-' + (autoTheme === 'dark' ? 'night' : 'day');
    var finalTheme = autoTheme;
    var raw = localStorage.getItem('meow-theme-override');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (parsed && parsed.slot === slot && (parsed.theme === 'light' || parsed.theme === 'dark')) {
        finalTheme = parsed.theme;
      } else {
        localStorage.removeItem('meow-theme-override');
      }
    }
    if (finalTheme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }

    var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var introSeen = sessionStorage.getItem('meow-intro-seen') === '1';
    if (!reducedMotion && !introSeen) {
      document.documentElement.setAttribute('data-meow-intro', 'pending');
      window.setTimeout(function () {
        if (document.documentElement.getAttribute('data-meow-intro') === 'pending') {
          document.documentElement.removeAttribute('data-meow-intro');
        }
      }, 2800);
    }
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,600;12..96,700&family=JetBrains+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="h-full overflow-hidden bg-[#F9FAFB] text-[#0F172A] dark:bg-[#0B1120] dark:text-[#F8FAFC] font-sans antialiased selection:bg-[#C67D2E]/20 dark:selection:bg-[#E5A95C]/25 transition-colors duration-200">
        {children}
      </body>
    </html>
  );
}
