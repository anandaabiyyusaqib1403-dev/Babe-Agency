"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { syncLocaleCookieAction } from "@/app/actions/locale-actions";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/env";
import { defaultLocale, isLocale, translate, type Locale } from "@/lib/locale";

type LocaleContextValue = { locale: Locale; t: (message: string) => string };
const LocaleContext = createContext<LocaleContextValue | null>(null);

function storedLocale(email: string | null, fallback: Locale): Locale {
  try {
    const saved = email ? window.localStorage.getItem(`babe-language:${email}`) : null;
    return isLocale(saved) ? saved : fallback;
  } catch (error) {
    console.error("[locale] could not read saved language preference", error);
    return fallback;
  }
}

export function LocaleProvider({ children, initialLocale = defaultLocale }: { children: ReactNode; initialLocale?: Locale }) {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const pathname = usePathname();
  const isPublicRoute = pathname === "/" || pathname === "/login" || pathname.startsWith("/auth/");

  const applyStoredLocale = useCallback(() => {
    setLocale(current => storedLocale(userEmail, current));
  }, [userEmail]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    window.addEventListener("babe-language-change", applyStoredLocale);
    return () => window.removeEventListener("babe-language-change", applyStoredLocale);
  }, [applyStoredLocale]);

  useEffect(() => {
    if (isPublicRoute) {
      setUserEmail(null);
      setLocale(initialLocale);
      return;
    }
    if (!isSupabaseConfigured()) return;
    const supabase = createClient();
    let active = true;
    let lastUserId: string | null = null;

    async function syncUser(user: { id: string; email?: string } | null) {
      if (!active || user?.id === lastUserId) return;
      lastUserId = user?.id ?? null;
      const email = user?.email ?? null;
      setUserEmail(email);
      if (!user) {
        setLocale(defaultLocale);
        return;
      }

      const fallback = storedLocale(email, initialLocale);
      setLocale(fallback);
      const { data, error } = await supabase.from("user_preferences").select("language").eq("member_id", user.id).maybeSingle();
      if (!active || lastUserId !== user.id) return;
      if (error) {
        console.error("[locale] could not load account language preference", error);
        return;
      }
      if (isLocale(data?.language)) {
        setLocale(data.language);
        if (data.language !== initialLocale) {
          const synced = await syncLocaleCookieAction(data.language);
          if (!synced) console.error("[locale] could not synchronize the account language cookie");
        }
      }
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      void syncUser(session?.user ?? null);
    });
    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        console.error("[locale] could not restore authenticated session", error);
        return;
      }
      return syncUser(data.session?.user ?? null);
    }).catch(error => {
      console.error("[locale] could not restore authenticated session", error);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [initialLocale, isPublicRoute]);

  const t = useCallback((message: string) => translate(locale, message), [locale]);
  const value = useMemo(() => ({ locale, t }), [locale, t]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const value = useContext(LocaleContext);
  if (!value) throw new Error("useLocale must be used inside LocaleProvider.");
  return value;
}
