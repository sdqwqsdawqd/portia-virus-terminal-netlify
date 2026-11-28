import type { Metadata } from "next";
import { Golos_Text, IBM_Plex_Mono, IBM_Plex_Serif } from "next/font/google";
import { accentBootScript } from "@/lib/accent-boot";
import "./globals.css";
import "./portia.css";
import "./portia-promotion-editor.css";

// Self-hosted at build time; every loaded face carries Cyrillic for the Russian-only audience.
const golos = Golos_Text({ subsets: ["latin", "cyrillic"], variable: "--font-golos", display: "swap" });
// Weights 400/600/700: the editor offers 400/600/800 and Plex Serif tops out at 700. No italic: rich text has none.
const plexSerif = IBM_Plex_Serif({ subsets: ["latin", "cyrillic"], weight: ["400", "600", "700"], variable: "--font-plex-serif", display: "swap" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin", "cyrillic"], weight: ["400", "500", "600", "700"], variable: "--font-plex-mono", display: "swap" });

export const metadata: Metadata = {
  title: "PORTIA — вирусный архив",
  description: "PORTIA — некоммерческое веб-приложение игрового сообщества: вымышленный архив вирусов, справочник, заявки на доступ и редактор. PORTIA is a non-commercial community web app: a fictional virus archive, a guide, access requests and an editor.",
  icons: {
    icon: "/assets/portia-virus-icon.png",
    shortcut: "/assets/portia-virus-icon.png",
  },
  // The site is already dark; this tells Dark Reader to leave it alone instead of rewriting the HTML.
  // Content must be non-empty: Next drops metas with empty content, so "" never rendered.
  other: { "darkreader-lock": "true" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // SSR default for data-motion is full: without the head script (extension, CSP) the interface stays in «Включены» (D-10).
  return (
    <html lang="ru" data-motion="full" data-scroll-behavior="smooth" className={`${golos.variable} ${plexSerif.variable} ${plexMono.variable}`} suppressHydrationWarning>
      <head>
        {/* Owner 2026-11-22, item 3: a plain inline script that the browser runs itself while parsing <head>, before the static access gate.
            The former next/script form only queued it in self.__next_s until Next's chunks loaded, so a slow first load painted the gate teal.
            React hydrates this element from the server HTML and never creates it on the client. The string is build-time constants only (D-11). */}
        <script id="portia-accent-boot" dangerouslySetInnerHTML={{ __html: accentBootScript }} suppressHydrationWarning />
      </head>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
