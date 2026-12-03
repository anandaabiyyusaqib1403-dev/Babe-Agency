"use client";

import { useLayoutEffect } from "react";
import { useLocale } from "@/components/locale-provider";

export function UserTheme({ storageKey }: { storageKey: string }) {
  const { locale } = useLocale();
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = "light";
    root.dataset.themePreference = "light";
    root.style.colorScheme = "light";
    try {
      window.localStorage.removeItem(storageKey);
      window.localStorage.removeItem("babe-theme:default");
      document.cookie = "babe-theme=light; Path=/; Max-Age=31536000; SameSite=Lax";
    } catch {
      // The light theme remains enforced if browser storage is unavailable.
    }
    root.lang = locale;
    return () => { root.style.colorScheme = "light"; };
  }, [locale, storageKey]);

  return null;
}
