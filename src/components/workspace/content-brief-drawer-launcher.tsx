"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ContentBriefDrawer from "@/components/ContentBriefDrawer";
import { createPlannerContentFromDrawer } from "@/app/actions/workspace-actions";
import {
  createContentBriefFormData,
  type ContentBriefAction,
  type ContentBriefSubmission,
} from "@/lib/content-brief-form-data";

type Props = {
  clients: { id: string; name: string }[];
  pillars: { id: string; clientId: string; name: string }[];
  members: { id: string; name: string }[];
  assignments: {
    id: string;
    clientId: string;
    packageName: string;
    startDate: string;
    endDate: string | null;
  }[];
  quotas: {
    clientPackageId: string;
    contentType: string;
    quota: number;
    used?: number;
  }[];
  initialClientId?: string;
  initialOpen?: boolean;
  errorMessage?: string;
};

type PendingUpload = {
  contentId: string;
  clientId: string;
  file: File;
};

export function ContentBriefDrawerLauncher({
  clients,
  pillars,
  members,
  assignments,
  quotas,
  initialClientId = "",
  initialOpen = false,
  errorMessage = "",
}: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen);
  const [pendingUpload, setPendingUpload] = useState<PendingUpload | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const initialData = useMemo(
    () => ({ clientId: initialClientId }),
    [initialClientId],
  );

  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (initialOpen) setOpen(true);
  }, [initialOpen, errorMessage]);

  const uploadDocument = useCallback(
    async ({ contentId, clientId, file }: PendingUpload) => {
      const uploadForm = new FormData();
      uploadForm.set("category_id", "clients");
      uploadForm.set("asset_category", "other_files");
      uploadForm.set("client_id", clientId);
      uploadForm.set("related_content_id", contentId);
      uploadForm.set("document_name", file.name);
      uploadForm.set("description", "Dokumen pendukung brief konten");
      uploadForm.set("file", file);

      const response = await fetch("/api/documents/upload", {
        method: "POST",
        headers: { Accept: "application/json" },
        body: uploadForm,
      });

      const result = await response.json().catch(() => null);

      if (!response.ok || !result?.ok) {
        throw new Error(
          result?.error || "Upload gagal. Periksa koneksi dan coba kembali.",
        );
      }

      setPendingUpload(null);
      router.push(`/content/${contentId}?saved=1`);
    },
    [router],
  );

  const onSubmit = useCallback(
    async (
      data: ContentBriefSubmission,
      action: ContentBriefAction,
      file?: File | null,
    ) => {
      // Konten sudah dibuat sebelumnya: retry hanya mengulang upload.
      if (pendingUpload) {
        try {
          await uploadDocument(pendingUpload);
        } catch (uploadError) {
          throw new Error(
            `Konten sudah tersimpan. Upload belum berhasil. ${
              uploadError instanceof Error
                ? uploadError.message
                : "Silakan coba kembali."
            }`,
          );
        }
        return;
      }

      const result = await createPlannerContentFromDrawer(
        createContentBriefFormData(data, action),
      );

      if (!result.ok) {
        throw new Error(result.error);
      }

      if (file) {
        const pending = {
          contentId: result.contentId,
          clientId: result.clientId,
          file,
        };

        setPendingUpload(pending);

        try {
          await uploadDocument(pending);
        } catch (uploadError) {
          throw new Error(
            `Konten berhasil dibuat, tetapi file belum terunggah. ${
              uploadError instanceof Error
                ? uploadError.message
                : "Silakan coba upload kembali."
            }`,
          );
        }

        return;
      }

      router.push(`/content/${result.contentId}?saved=1`);
    },
    [router, uploadDocument, pendingUpload],
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="ui-button ui-button-primary"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        + Konten baru
      </button>

      <ContentBriefDrawer
        open={open}
        onClose={close}
        clients={clients}
        pillars={pillars}
        members={members}
        assignments={assignments}
        quotas={quotas}
        onSubmit={onSubmit}
        initialData={initialData}
        initialError={errorMessage}
        uploadPending={!!pendingUpload}
      />
    </>
  );
}