"use client";

import { useEffect, useRef } from "react";
import { Input } from "@/components/ui";

export function PublishingSearch({ value }: { value: string }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return <Input
    id="publishing-search"
    type="search"
    name="q"
    defaultValue={value}
    placeholder="Cari judul konten atau Content ID..."
    onChange={event => {
      if (timer.current) clearTimeout(timer.current);
      const form = event.currentTarget.form;
      timer.current = setTimeout(() => {
        if (form?.isConnected) form.requestSubmit();
      }, 400);
    }}
  />;
}
