"use client";

import { useRouter } from "next/navigation";

export function FinanceRetryButton() {
  const router = useRouter();
  return <button className="finance-button" type="button" onClick={() => router.refresh()}>Coba lagi</button>;
}
