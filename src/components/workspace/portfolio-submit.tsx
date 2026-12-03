"use client";
import { useFormStatus } from 'react-dom';
export function PortfolioSubmit({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return <div className="form-actions"><button className="ui-button ui-button-primary" type="submit" disabled={pending} aria-busy={pending || undefined}>{pending ? 'Menyimpan…' : children}</button></div>;
}
