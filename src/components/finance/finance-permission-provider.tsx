"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/env";
import type { WorkspaceRole } from "@/lib/workspace-navigation";

type PermissionSnapshot =
  | { status: "loading"; userId: string | null }
  | { status: "error"; userId: string | null; message: string }
  | {
      status: "ready";
      userId: string | null;
      role: WorkspaceRole | null;
      permissions: readonly string[];
      financeAvailable: boolean;
      leaderHub: boolean;
      features: Readonly<Record<string, boolean>>;
    };

export type FinanceCapabilityState = "loading" | "error" | "authorized" | "unauthorized";
type PermissionRequirement = string | readonly string[];

type FinancePermissionContextValue = {
  snapshot: PermissionSnapshot;
  getCapabilityState: (required: PermissionRequirement) => FinanceCapabilityState;
  refreshFinancePermissions: () => Promise<void>;
};

type PermissionResponse = {
  userId: string;
  role: WorkspaceRole;
  permissions: string[];
  financeAvailable: boolean;
  leaderHub: boolean;
  features: Record<string, boolean>;
};
type PermissionInvalidation = { type: "finance-permission-invalidated"; memberId: string; capability: string };
const invalidationChannelName = "babe-finance-permissions";

const FinancePermissionContext = createContext<FinancePermissionContextValue | null>(null);

export function invalidateFinancePermissionCache(memberId: string, capability: string) {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(invalidationChannelName);
  channel.postMessage({ type: "finance-permission-invalidated", memberId, capability } satisfies PermissionInvalidation);
  channel.close();
}

function isPermissionResponse(value: unknown): value is PermissionResponse {
  if (typeof value !== "object" || value === null) return false;
  const response = value as Record<string, unknown>;
  return typeof response.userId === "string"
    && (response.role === "owner" || response.role === "admin" || response.role === "member")
    && Array.isArray(response.permissions)
    && response.permissions.every((permission) => typeof permission === "string")
    && typeof response.financeAvailable === "boolean"
    && typeof response.leaderHub === "boolean"
    && typeof response.features === "object"
    && response.features !== null
    && !Array.isArray(response.features)
    && Object.values(response.features).every((available) => typeof available === "boolean");
}

function isPermissionInvalidation(value: unknown): value is PermissionInvalidation {
  if (typeof value !== "object" || value === null) return false;
  const invalidation = value as Record<string, unknown>;
  return invalidation.type === "finance-permission-invalidated"
    && typeof invalidation.memberId === "string"
    && typeof invalidation.capability === "string"
    && invalidation.capability.startsWith("finance.");
}

export function FinancePermissionProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<PermissionSnapshot>({ status: "loading", userId: null });
  const userIdRef = useRef<string | null>(null);
  const sessionInitializedRef = useRef(false);
  const requestSequenceRef = useRef(0);
  const inFlightRef = useRef<{ userId: string; promise: Promise<void> } | null>(null);
  const accessRequestedRef = useRef(false);

  const loadPermissions = useCallback(async (userId: string) => {
    if (inFlightRef.current?.userId === userId) return inFlightRef.current.promise;
    const requestSequence = ++requestSequenceRef.current;
    setSnapshot((current) => current.status === "ready" && current.userId === userId
      ? current
      : { status: "loading", userId });

    const request = (async () => {
      try {
        const response = await fetch("/api/navigation/access", { cache: "no-store" });
        if (!response.ok) throw new Error("Permission endpoint returned an error.");
        const contentType = response.headers.get("content-type") ?? "";
        if (!contentType.toLowerCase().includes("application/json")) {
          throw new Error(`Permission endpoint returned an unexpected content type (${contentType || "unknown"}).`);
        }
        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          throw new Error("Permission endpoint returned invalid JSON.");
        }
        if (!isPermissionResponse(payload) || payload.userId !== userId) {
          throw new Error("Permission response did not match the authenticated session.");
        }
        if (requestSequence !== requestSequenceRef.current || userIdRef.current !== userId) return;
        setSnapshot({
          status: "ready",
          userId,
          role: payload.role,
          permissions: payload.permissions,
          financeAvailable: payload.financeAvailable,
          leaderHub: payload.leaderHub,
          features: payload.features,
        });
      } catch (error) {
        if (requestSequence !== requestSequenceRef.current || userIdRef.current !== userId) return;
        console.error("[finance] permission refresh failed", error);
        setSnapshot({
          status: "error",
          userId,
          message: "Izin keuangan gagal dimuat. Periksa koneksi lalu coba lagi.",
        });
      } finally {
        if (inFlightRef.current?.promise === request) inFlightRef.current = null;
      }
    })();
    inFlightRef.current = { userId, promise: request };
    return request;
  }, []);

  const refreshFinancePermissions = useCallback(async () => {
    accessRequestedRef.current = true;
    const userId = userIdRef.current;
    if (userId) await loadPermissions(userId);
  }, [loadPermissions]);

  useEffect(() => {
    let mounted = true;
    if (!isSupabaseConfigured()) {
      setSnapshot({
        status: "error",
        userId: null,
        message: "Izin keuangan belum tersedia karena Supabase belum dikonfigurasi.",
      });
      return () => {
        mounted = false;
      };
    }
    const supabase = createClient();

    function setSessionUser(userId: string | null) {
      if (!mounted || (sessionInitializedRef.current && userIdRef.current === userId)) return;
      sessionInitializedRef.current = true;
      userIdRef.current = userId;
      requestSequenceRef.current += 1;
      if (!userId) {
        inFlightRef.current = null;
        setSnapshot({ status: "ready", userId: null, role: null, permissions: [], financeAvailable: false, leaderHub: false, features: {} });
        return;
      }
      accessRequestedRef.current = true;
      setSnapshot({ status: "loading", userId });
      void loadPermissions(userId);
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSessionUser(session?.user.id ?? null);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) {
        console.error("[finance] session restoration failed", error);
        if (!sessionInitializedRef.current || userIdRef.current === null) {
          setSnapshot({
            status: "error",
            userId: null,
            message: "Sesi tidak dapat diverifikasi. Muat ulang atau masuk kembali.",
          });
        }
        return;
      }
      setSessionUser(data.session?.user.id ?? null);
    }).catch((error: unknown) => {
      if (!mounted) return;
      console.error("[finance] session restoration failed", error);
      setSnapshot({
        status: "error",
        userId: null,
        message: "Sesi tidak dapat diverifikasi. Muat ulang atau masuk kembali.",
      });
    });

    const channel = typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel(invalidationChannelName);
    if (channel) {
      channel.onmessage = (event: MessageEvent<unknown>) => {
        if (!isPermissionInvalidation(event.data)) return;
        if (event.data.memberId === userIdRef.current && accessRequestedRef.current) {
          void refreshFinancePermissions();
        }
      };
    }

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible" && accessRequestedRef.current) {
        void refreshFinancePermissions();
      }
    };
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    const refreshInterval = window.setInterval(() => {
      if (document.visibilityState === "visible" && accessRequestedRef.current) {
        void refreshFinancePermissions();
      }
    }, 60_000);

    return () => {
      mounted = false;
      subscription.unsubscribe();
      channel?.close();
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.clearInterval(refreshInterval);
    };
  }, [loadPermissions, refreshFinancePermissions]);

  const getCapabilityState = useCallback((required: PermissionRequirement): FinanceCapabilityState => {
    if (snapshot.status === "loading") return "loading";
    if (snapshot.status === "error") return "error";
    if (snapshot.userId === null) return "unauthorized";
    if (!snapshot.financeAvailable) return "error";
    const requiredCapabilities = typeof required === "string" ? [required] : required;
    return requiredCapabilities.some((capability) => snapshot.permissions.includes(capability))
      ? "authorized"
      : "unauthorized";
  }, [snapshot]);

  const value = useMemo(() => ({
    snapshot,
    getCapabilityState,
    refreshFinancePermissions,
  }), [snapshot, getCapabilityState, refreshFinancePermissions]);
  return <FinancePermissionContext.Provider value={value}>{children}</FinancePermissionContext.Provider>;
}

export function useFinancePermissions() {
  const context = useContext(FinancePermissionContext);
  if (!context) throw new Error("useFinancePermissions must be used inside FinancePermissionProvider.");
  return context;
}
