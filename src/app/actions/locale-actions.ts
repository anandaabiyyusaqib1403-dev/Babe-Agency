"use server";

import { cookies } from "next/headers";
import { isLocale, localeCookieName } from "@/lib/locale";

export async function syncLocaleCookieAction(value: unknown) {
  if (!isLocale(value)) return false;
  (await cookies()).set(localeCookieName, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return true;
}
