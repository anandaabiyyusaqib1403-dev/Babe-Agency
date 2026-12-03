"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { archiveWorkspaceClient } from "@/app/actions/workspace-actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { getClientBrandMark } from "@/lib/client-brand-mark";

export type PortfolioClient = {
  id: string;
  brand_name: string;
  client_name: string | null;
  industry: string | null;
  status: string;
  package_name: string | null;
  recent_content: string | null;
  last_activity: string | null;
  description: string;
  cover_document_id: string | null;
  published_count: number | null;
  contact_person?: string | null;
  logo_document_id?: string | null;
  activity_label?: string;
};

export function ClientPortfolioGrid({
  clients,
}: {
  clients: PortfolioClient[];
}) {
  return (
    <div className="client-directory-grid">
      {clients.map((client) => (
        <article className="client-identity-card" key={client.id}>
          <div className="client-identity-art">
            <BrandMark
              name={client.brand_name}
              documentId={client.cover_document_id}
            />
            <span
              className={`client-directory-status status-${client.status}`}
            >
              {statusName(client.status)}
            </span>
          </div>

          <div className="client-identity-body">
            <div className="client-identity-heading">
              <BrandMark
                name={client.brand_name}
                documentId={client.logo_document_id}
                compact
              />
              <ClientActions client={client} />
            </div>

            <h3>
              {/* Nama client membuka ruang kerja; portofolio tetap tersedia di menu aksi. */}
              <Link
                className="client-card-profile-link"
                href={`/clients/${client.id}`}
              >
                {client.brand_name}
              </Link>
            </h3>

            {client.client_name &&
              client.client_name !== client.brand_name && (
                <p className="client-identity-company">
                  {client.client_name}
                </p>
              )}

            <p className="client-identity-industry">
              {client.industry || "Industri belum diisi"}
            </p>

            {client.description && (
              <p className="client-identity-description">
                {client.description}
              </p>
            )}

            <div className="client-identity-footer">
              {client.contact_person && (
                <p>
                  <span>Kontak</span>
                  {client.contact_person}
                </p>
              )}
              {client.last_activity && (
                <p>
                  <span>
                    {client.activity_label || "Aktivitas terakhir"}
                  </span>
                  {client.last_activity}
                </p>
              )}
              {client.published_count !== null && (
                <p>
                  <span>Konten tayang</span>
                  {client.published_count} konten
                </p>
              )}
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

export function BrandMark({
  name,
  documentId,
  compact = false,
  className,
}: {
  name: string;
  documentId?: string | null;
  compact?: boolean;
  className?: string;
}) {
  const [failedDocumentId, setFailedDocumentId] = useState<string | null>(null);
  const normalizedDocumentId = documentId?.trim() || null;

  useEffect(() => {
    setFailedDocumentId(null);
  }, [normalizedDocumentId]);

  const failed = Boolean(
    normalizedDocumentId && failedDocumentId === normalizedDocumentId,
  );
  const presentation = getClientBrandMark(name, normalizedDocumentId, failed);
  const classes = [
    compact ? "client-brand-avatar" : "client-brand-art",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes}>
      {presentation.type === "image" ? (
        <img
          src={presentation.src}
          width={compact ? 48 : 640}
          height={compact ? 48 : 320}
          alt={compact ? presentation.alt : `${name} brand image`}
          loading="lazy"
          onError={() => setFailedDocumentId(normalizedDocumentId)}
        />
      ) : (
        <span aria-label={presentation.label}>{presentation.text}</span>
      )}
    </div>
  );
}

function statusName(status: string) {
  return (
    {
      lead: "Prospek",
      active: "Aktif",
      inactive: "Nonaktif",
      archived: "Diarsipkan",
    } as Record<string, string>
  )[status] ?? status;
}

export function ClientActions({
  client,
}: {
  client: Pick<PortfolioClient, "id" | "brand_name" | "status"> &
    Partial<PortfolioClient>;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;

    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !ref.current?.contains(event.target)
      ) {
        if (ref.current) ref.current.open = false;
      }
    };

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !ref.current) return;

      event.preventDefault();
      ref.current.open = false;
      ref.current.querySelector("summary")?.focus();
    };

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <details
      className="client-context-menu"
      ref={ref}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary
        aria-label={`Aksi untuk ${client.brand_name}`}
        title={`Aksi untuk ${client.brand_name}`}
      >
        <svg
          aria-hidden="true"
          width="20"
          height="20"
          viewBox="0 0 20 20"
          fill="currentColor"
        >
          <circle cx="4" cy="10" r="1.5" />
          <circle cx="10" cy="10" r="1.5" />
          <circle cx="16" cy="10" r="1.5" />
        </svg>
      </summary>

      <div className="client-context-panel">
        <Link href={`/clients/${client.id}`}>Buka ruang kerja client</Link>
        <Link href={`/clients/${client.id}/portfolio`}>Lihat portofolio</Link>
        <Link href={`/clients/${client.id}/edit`}>Ubah data client</Link>

        {client.package_name && <p>Layanan: {client.package_name}</p>}
        {client.recent_content && (
          <p>Konten terbaru: {client.recent_content}</p>
        )}

        {client.status !== "archived" && (
          <form action={archiveWorkspaceClient.bind(null, client.id)}>
            <ConfirmSubmitButton
              className="client-archive-action"
              prompt={`Arsipkan ${client.brand_name}? Pekerjaan sebelumnya tetap bisa dilihat.`}
            >
              Arsipkan client
            </ConfirmSubmitButton>
          </form>
        )}
      </div>
    </details>
  );
}