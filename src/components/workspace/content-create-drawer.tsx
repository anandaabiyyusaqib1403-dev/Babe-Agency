"use client";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { ContentCreateForm, type ContentCreateFormProps } from "@/components/workspace/content-create-form";

type Props = Omit<ContentCreateFormProps, "onCancel"> & {
  initialOpen?: boolean;
  errorMessage?: string;
};

export function ContentCreateDrawer({ initialOpen = false, errorMessage, ...formProps }: Props) {
  const [open, setOpen] = useState(initialOpen);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    try { sessionStorage.removeItem("babe-content-create-draft"); } catch { }
    requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (initialOpen) setOpen(true);
  }, [initialOpen, errorMessage]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const firstField = panelRef.current?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea");
    (firstField ?? panelRef.current?.querySelector<HTMLElement>("button"))?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]");
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, close]);

  return <>
    <button ref={triggerRef} type="button" className="ui-button ui-button-primary" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>+ Tambah konten</button>
    {mounted && open && createPortal(<div className="content-drawer-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="content-drawer" role="dialog" aria-modal="true" aria-labelledby="content-create-title" ref={panelRef}>
        <header className="content-drawer-header">
          <div className="content-drawer-heading">
            <p className="content-drawer-eyebrow">CONTENT CALENDAR</p>
            <h2 id="content-create-title">Buat Konten</h2>
            <p>Buat dan kelola brief konten untuk tim.</p>
          </div>
          <Button className="content-drawer-close" type="button" aria-label="Tutup form konten" onClick={close}>×</Button>
        </header>
        {formProps.clients.length
          ? <ContentCreateForm {...formProps} errorMessage={errorMessage} onCancel={close} />
          : <div className="content-drawer-empty"><p>Tambahkan client dulu sebelum membuat konten.</p><Button type="button" onClick={close}>Batal</Button></div>}
      </div>
    </div>, document.body)}
  </>;
}
