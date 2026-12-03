"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

export function LeaderHubRetryButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function retry() {
    if (pending) return;
    startTransition(() => router.refresh());
  }

  return <button className="button button-primary" type="button" onClick={retry} disabled={pending} aria-busy={pending}>
    {pending ? "Memeriksa akses..." : "Coba verifikasi lagi"}
  </button>;
}
