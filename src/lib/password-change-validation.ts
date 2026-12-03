export function validatePasswordChange(
  currentPassword: string,
  newPassword: string,
  confirmation: string,
): string | null {
  if (newPassword.length < 8) {
    return "Password baru harus memiliki minimal 8 karakter.";
  }
  if (newPassword !== confirmation) {
    return "Konfirmasi password belum sesuai.";
  }
  if (currentPassword === newPassword) {
    return "Gunakan password baru yang berbeda dari password saat ini.";
  }
  return null;
}
