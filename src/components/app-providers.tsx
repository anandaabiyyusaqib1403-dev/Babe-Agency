"use client";

import type { ReactNode } from "react";
import { LocaleProvider } from "@/components/locale-provider";
import { ToastProvider } from "@/components/ui-overlays";
import { AppShellStateProvider } from "@/components/app-shell-state";
import { defaultLocale, type Locale } from "@/lib/locale";

export function AppProviders({ children, initialLocale = defaultLocale }: { children: ReactNode; initialLocale?: Locale }) {
  return <AppShellStateProvider>
    <LocaleProvider initialLocale={initialLocale}>
      <ToastProvider>{children}</ToastProvider>
    </LocaleProvider>
  </AppShellStateProvider>;
}
