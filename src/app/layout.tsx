import type { Metadata } from "next";
import { cookies } from "next/headers";
import { AppProviders } from "@/components/app-providers";
import { defaultLocale, isLocale, localeCookieName } from "@/lib/locale";
import "./globals.css";
import "./app.css";
import "./shell.css";
import "./editorial.css";
import "@/styles/invoice-workspace.css";

export const metadata: Metadata = {
  title: { default: "BABE AGENCY", template: "%s · BABE AGENCY" },
  description: "Ruang kerja tim BABE AGENCY untuk mengelola client, content, dan pekerjaan studio.",
  icons: {
    icon: [
      { url: "/favicon.png", type: "image/png", sizes: "64x64" },
      { url: "/images/babe-agency-monogram-512.png", type: "image/png", sizes: "512x512" },
    ],
    shortcut: "/favicon.png",
    apple: "/apple-touch-icon.png",
  },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const savedLocale = (await cookies()).get(localeCookieName)?.value;
  const locale = isLocale(savedLocale) ? savedLocale : defaultLocale;
  const themeBootstrap = `(function(){document.documentElement.dataset.theme='light';document.documentElement.dataset.themePreference='light';try{localStorage.removeItem('babe-theme:default')}catch(_){}})()`;
  return <html lang={locale} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeBootstrap }} /></head><body suppressHydrationWarning><AppProviders initialLocale={locale}>{children}</AppProviders></body></html>;
}
