"use client";

import { useState } from "react";
import { Input } from "@/components/ui";

type PriceInputProps = {
  name: string;
  defaultValue: number | string | null | undefined;
};

export function PriceInput({ name, defaultValue }: PriceInputProps) {
  const [rawValue, setRawValue] = useState(
    String(defaultValue ?? "").replace(/\D/g, "")
  );

  const formattedValue = rawValue
    ? Number(rawValue).toLocaleString("id-ID")
    : "";

  return (
    <>
      <Input
        type="text"
        inputMode="numeric"
        value={formattedValue}
        onChange={(event) => {
          setRawValue(event.target.value.replace(/\D/g, ""));
        }}
        placeholder="Contoh: 20000000"
        aria-label="Harga paket"
      />
      <input type="hidden" name={name} value={rawValue} />
    </>
  );
}
