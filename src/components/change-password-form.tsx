"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/env";
import { validatePasswordChange } from "@/lib/password-change-validation";

type PasswordFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  visible: boolean;
  onToggle: () => void;
  minLength?: number;
};

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  visible,
  onToggle,
  minLength,
}: PasswordFieldProps) {
  return (
    <div className="settings-password-field">
      <label htmlFor={id}>{label}</label>
      <div className="settings-password-input-wrap">
        <input
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          minLength={minLength}
          required
        />
        <button
          type="button"
          className="settings-password-toggle"
          onClick={onToggle}
          aria-label={visible ? "Sembunyikan password" : "Tampilkan password"}
        >
          {visible ? "Sembunyikan" : "Lihat"}
        </button>
      </div>
    </div>
  );
}

export function ChangePasswordForm({ email }: { email: string }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const configured = isSupabaseConfigured();
  const passwordsMatch = confirmation.length > 0 && newPassword === confirmation;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);

    const validationError = validatePasswordChange(
      currentPassword,
      newPassword,
      confirmation,
    );
    if (validationError) {
      setError(validationError);
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const { error: reauthError } = await supabase.auth.signInWithPassword({
        email,
        password: currentPassword,
      });
      if (reauthError) {
        throw new Error("Password saat ini tidak benar.");
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updateError) {
        throw new Error("Password baru gagal diperbarui.");
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmation("");
      setMessage("Password berhasil diperbarui.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Terjadi kesalahan. Silakan coba kembali.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="settings-password-form"
      onSubmit={submit}
      aria-label="Form ubah password"
    >
      <PasswordField
        id="current-password"
        label="Password saat ini"
        value={currentPassword}
        onChange={setCurrentPassword}
        autoComplete="current-password"
        visible={showCurrent}
        onToggle={() => setShowCurrent((value) => !value)}
      />

      <div className="settings-password-field">
        <PasswordField
          id="new-password"
          label="Password baru"
          value={newPassword}
          onChange={setNewPassword}
          autoComplete="new-password"
          visible={showNew}
          onToggle={() => setShowNew((value) => !value)}
          minLength={8}
        />
        <p className="settings-password-hint">Gunakan minimal 8 karakter.</p>
      </div>

      <div className="settings-password-field">
        <PasswordField
          id="confirm-password"
          label="Konfirmasi password baru"
          value={confirmation}
          onChange={setConfirmation}
          autoComplete="new-password"
          visible={showConfirmation}
          onToggle={() => setShowConfirmation((value) => !value)}
          minLength={8}
        />
        {confirmation.length > 0 && (
          <p
            className={
              passwordsMatch
                ? "settings-password-match is-valid"
                : "settings-password-match is-invalid"
            }
          >
            {passwordsMatch
              ? "Password sudah sesuai."
              : "Password belum sesuai."}
          </p>
        )}
      </div>

      {error && (
        <div className="settings-feedback is-error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="settings-feedback is-success" role="status">
          {message}
        </div>
      )}
      {!configured && (
        <div className="settings-feedback is-error" role="status">
          Supabase belum dikonfigurasi. Fitur ubah password belum tersedia.
        </div>
      )}

      <div className="settings-password-actions">
        <button
          className="ui-button ui-button-primary"
          type="submit"
          disabled={busy || !configured}
          aria-busy={busy || undefined}
        >
          {busy ? "Memperbarui..." : "Perbarui password"}
        </button>
      </div>
    </form>
  );
}
