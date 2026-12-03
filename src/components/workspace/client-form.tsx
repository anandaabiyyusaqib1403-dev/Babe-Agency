"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useFormStatus } from "react-dom";

import { Button, Input, Select, Textarea } from "@/components/ui";
import { stripFixtureMetadata } from "@/lib/client-detail-presentation";
import { normalizeClientPhone } from "@/lib/client-form-validation.mjs";

type Client = {
  client_name?: string | null;
  brand_name?: string | null;
  contact_person?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  industry?: string | null;
  notes?: string | null;
  status?: string | null;
};

type ClientFormProps = {
  action: (formData: FormData) => Promise<void>;
  client?: Client;
  submitLabel?: string;
  onCancel?: () => void;
  cancelHref?: string;
  enhanced?: boolean;
};

type FieldErrors = Record<string, string>;

const PHONE_ERROR = "Gunakan 7–15 digit dan awali dengan + bila perlu.";
const REQUIRED_ERROR = "Wajib diisi minimal 2 karakter.";
const EMAIL_ERROR = "Masukkan alamat email yang valid.";

function getFieldError(input: HTMLInputElement | HTMLTextAreaElement) {
  if (input.name === "phone") {
    if (!input.value.trim()) return "";
    return normalizeClientPhone(input.value).valid ? "" : PHONE_ERROR;
  }

  if (input.required && input.value.trim().length < 2) {
    return REQUIRED_ERROR;
  }

  if (
    input instanceof HTMLInputElement &&
    input.type === "email" &&
    input.value.trim() &&
    input.validity.typeMismatch
  ) {
    return EMAIL_ERROR;
  }

  return "";
}

export function ClientForm({
  action,
  client,
  submitLabel = "Simpan client",
  onCancel,
  cancelHref,
  enhanced = false,
}: ClientFormProps) {
  const [errors, setErrors] = useState<FieldErrors>({});

  function validate(event: FormEvent<HTMLFormElement>) {
    const target = event.target;

    if (
      !(target instanceof HTMLInputElement) &&
      !(target instanceof HTMLTextAreaElement)
    ) {
      return;
    }

    const message = getFieldError(target);
    target.setCustomValidity(message);

    setErrors((current) => ({
      ...current,
      [target.name]: target.validationMessage,
    }));
  }

  function clearFieldError(event: FormEvent<HTMLFormElement>) {
    const target = event.target;

    if (
      !(target instanceof HTMLInputElement) &&
      !(target instanceof HTMLTextAreaElement)
    ) {
      return;
    }

    target.setCustomValidity("");
    setErrors((current) => ({
      ...current,
      [target.name]: "",
    }));
  }

  function fieldError(name: string) {
    if (!enhanced || !errors[name]) return null;

    return (
      <small className="client-field-error" id={`client-error-${name}`}>
        {errors[name]}
      </small>
    );
  }

  function fieldAccessibility(name: string) {
    if (!enhanced) return {};

    return {
      "aria-invalid": Boolean(errors[name]),
      "aria-describedby": errors[name] ? `client-error-${name}` : undefined,
    };
  }

  return (
    <form
      action={action}
      className={`workspace-form client-form${
        enhanced ? " client-form-enhanced" : ""
      }`}
      onBlur={enhanced ? validate : undefined}
      onInvalid={enhanced ? validate : undefined}
      onInput={enhanced ? clearFieldError : undefined}
    >
      <div className="client-form-body">
        <fieldset>
          <legend>
            <span className="client-form-section-number">01</span>
            Informasi Dasar
          </legend>
          <p className="client-form-section-note">
            Identitas client dan status kerja sama saat ini.
          </p>

          <label>
            <span className="client-field-label">
              Nama client <span aria-hidden="true">*</span>
            </span>
            <Input
              name="client_name"
              required
              minLength={2}
              maxLength={120}
              placeholder="Nama perusahaan atau usaha"
              defaultValue={stripFixtureMetadata(client?.client_name)}
              {...fieldAccessibility("client_name")}
            />
            {fieldError("client_name")}
          </label>

          <label>
            <span className="client-field-label">
              Nama brand <span aria-hidden="true">*</span>
            </span>
            <Input
              name="brand_name"
              required
              minLength={2}
              maxLength={120}
              placeholder="Nama brand yang dikenal publik"
              defaultValue={stripFixtureMetadata(client?.brand_name)}
              {...fieldAccessibility("brand_name")}
            />
            {fieldError("brand_name")}
          </label>

          <label>
            <span className="client-field-label">Industri</span>
            <Input
              name="industry"
              maxLength={100}
              placeholder="Contoh: Makanan dan minuman"
              defaultValue={client?.industry ?? ""}
            />
          </label>

          <label>
            <span className="client-field-label">Status client</span>
            <Select name="status" defaultValue={client?.status ?? "lead"}>
              <option value="lead">Prospek</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
              <option value="archived">Diarsipkan</option>
            </Select>
          </label>
        </fieldset>

        <fieldset>
          <legend>
            <span className="client-form-section-number">02</span>
            Informasi Kontak
          </legend>
          <p className="client-form-section-note">
            Simpan kontak utama client agar mudah dijangkau.
          </p>

          <label>
            <span className="client-field-label">Nama kontak</span>
            <Input
              name="contact_person"
              maxLength={120}
              placeholder="Nama orang yang dapat dihubungi"
              autoComplete="name"
              defaultValue={client?.contact_person ?? ""}
            />
          </label>

          <label>
            <span className="client-field-label">Email</span>
            <Input
              type="email"
              name="email"
              maxLength={254}
              placeholder="nama@perusahaan.com"
              autoComplete="email"
              defaultValue={client?.email ?? ""}
              {...fieldAccessibility("email")}
            />
            {fieldError("email")}
          </label>

          <label>
            <span className="client-field-label">Nomor telepon</span>
            <Input
              type="tel"
              name="phone"
              inputMode="tel"
              pattern="\\+?[0-9\\s().-]{7,24}"
              title="Gunakan 7–15 digit, boleh diawali +"
              placeholder="+62 812 3456 7890"
              autoComplete="tel"
              defaultValue={client?.phone ?? ""}
              {...fieldAccessibility("phone")}
            />
            {fieldError("phone")}
          </label>

          <label>
            <span className="client-field-label">Alamat</span>
            <Input
              name="address"
              maxLength={500}
              placeholder="Alamat usaha (opsional)"
              autoComplete="street-address"
              defaultValue={client?.address ?? ""}
            />
          </label>
        </fieldset>

        <fieldset className="field-wide client-form-additional">
          <legend>
            <span className="client-form-section-number">03</span>
            Informasi Tambahan
          </legend>
          <p className="client-form-section-note">
            Catatan ini hanya untuk kebutuhan internal tim.
          </p>

          <label className="field-wide">
            <span className="client-field-label">Catatan internal</span>
            <Textarea
              name="notes"
              maxLength={4000}
              rows={3}
              placeholder="Informasi yang perlu diketahui tim tentang client ini…"
              defaultValue={stripFixtureMetadata(client?.notes)}
            />
          </label>
        </fieldset>
      </div>

      <ClientFormActions
        label={submitLabel}
        onCancel={onCancel}
        cancelHref={cancelHref}
      />
    </form>
  );
}

function ClientFormActions({
  label,
  onCancel,
  cancelHref,
}: {
  label: string;
  onCancel?: () => void;
  cancelHref?: string;
}) {
  const { pending } = useFormStatus();

  return (
    <div className="form-actions">
      {onCancel && (
        <Button type="button" disabled={pending} onClick={onCancel}>
          Batal
        </Button>
      )}

      {cancelHref && (
        <Link className="ui-button" href={cancelHref}>
          Batal
        </Link>
      )}

      <Button type="submit" variant="primary" loading={pending}>
        {pending ? "Menyimpan client…" : label}
      </Button>
    </div>
  );
}

export function WorkspaceSubmitButton({
  children,
  pendingLabel,
  variant = "secondary",
  className = "",
  formAction,
}: {
  children: ReactNode;
  pendingLabel: string;
  variant?: "primary" | "secondary" | "quiet";
  className?: string;
  formAction?: (formData: FormData) => Promise<void>;
}) {
  const { pending } = useFormStatus();

  return (
    <Button
      type="submit"
      variant={variant}
      className={className}
      formAction={formAction}
      loading={pending}
    >
      {pending ? pendingLabel : children}
    </Button>
  );
}

function normalizeFeedbackMessage(value?: string | string[]) {
  if (!value) return "";
  return Array.isArray(value) ? value.filter(Boolean).join(", ") : value;
}

export function Feedback({
  saved,
  error,
}: {
  saved?: string | string[];
  error?: string | string[];
}) {
  const errorMessage = normalizeFeedbackMessage(error);
  const savedMessage = normalizeFeedbackMessage(saved);

  if (!errorMessage && !savedMessage) return null;

  return (
    <p
      className={`workspace-feedback${
        errorMessage ? " workspace-feedback-error" : ""
      }`}
      role={errorMessage ? "alert" : "status"}
    >
      {errorMessage || savedMessage || "Perubahan berhasil disimpan."}
    </p>
  );
}