"use client";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui";
export function WorkflowSubmit({ children = "Save", confirm }: { children?: React.ReactNode; confirm?: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" variant="primary" disabled={pending} aria-busy={pending} onClick={event => { if (confirm && !window.confirm(confirm)) event.preventDefault(); }}>{pending ? "Menyimpan…" : children}</Button>;
}
export function WorkflowOpen({ target, children, className = "" }: { target: string; children: React.ReactNode; className?: string }) {
  return <Button variant="primary" className={className} data-opens={target} aria-controls={target} onClick={() => { const panel = document.getElementById(target); if (panel instanceof HTMLDetailsElement) { panel.open = true; (panel.querySelector<HTMLElement>("input:not([type=hidden]),select,textarea") ?? panel.querySelector<HTMLElement>("summary"))?.focus(); } }}>{children}</Button>;
}
export function WorkflowClose({ target, children, className = "", ...props }: { target: string; children: React.ReactNode; className?: string; "aria-label"?: string; tabIndex?: number }) {
  return <button type="button" className={className} aria-label={props["aria-label"]} onClick={() => {
    const panel = document.getElementById(target);
    if (panel instanceof HTMLDetailsElement) {
      panel.open = false;
      const opener = document.querySelector<HTMLElement>(`[data-opens="${target}"]`);
      const summary = panel.querySelector<HTMLElement>("summary");
      (opener ?? (summary && getComputedStyle(summary).display !== "none" ? summary : null))?.focus();
    }
  }} tabIndex={props.tabIndex}>{children}</button>;
}
