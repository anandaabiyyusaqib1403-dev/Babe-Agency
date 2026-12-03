"use client";

import { createPortal } from "react-dom";
import { useEffect, useState, type ReactNode } from "react";

type Props = {
  children: ReactNode;
};

export function ProductionDrawerPortal({ children }: Props) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  return createPortal(children, document.body);
}