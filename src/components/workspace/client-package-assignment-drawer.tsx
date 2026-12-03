"use client";

import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Button, Input, Select } from "@/components/ui";
import { Drawer } from "@/components/ui-overlays";
import { formatIdr } from "@/lib/client-detail-presentation";

type PackageChoice = {
  id: string;
  package_name: string;
  description: string;
  base_price: number;
  quotas: { content_type: string; quota: number }[];
};

function AssignmentSubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return <Button type="submit" variant="primary" disabled={disabled || pending} loading={pending}>
    {pending ? "Menyimpan paket…" : "Simpan paket"}
  </Button>;
}

export function ClientPackageAssignmentDrawer({
  action,
  brandName,
  clientName,
  packages,
  today,
}: {
  action: (formData: FormData) => Promise<void>;
  brandName: string;
  clientName: string;
  packages: PackageChoice[];
  today: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [packageId, setPackageId] = useState("");
  const [startDate, setStartDate] = useState(today);
  const selectedPackage = packages.find((item) => item.id === packageId);

  function closeDrawer() {
    setOpen(false);
    setPackageId("");
    setStartDate(today);
    formRef.current?.reset();
  }

  return <>
    <Button variant="primary" onClick={() => setOpen(true)} disabled={!packages.length}>+ Tambah Paket</Button>
    {!packages.length && <p className="client-package-catalog-empty">Belum ada paket aktif di katalog Packages.</p>}
    <Drawer open={open} title="Tambah Paket ke Client" onClose={closeDrawer} closeLabel="Tutup">
      <form ref={formRef} action={action} className="workspace-form client-package-assignment-form">
        <section className="client-package-client-summary" aria-label="Client tujuan">
          <span>Client tujuan</span>
          <strong>{brandName}</strong>
          <p>{clientName}</p>
        </section>

        <label>Pilih paket
          <Select name="package_id" required value={packageId} onChange={(event) => setPackageId(event.target.value)}>
            <option value="" disabled>Pilih paket aktif</option>
            {packages.map((item) => <option key={item.id} value={item.id}>{item.package_name} · {currency(item.base_price)}</option>)}
          </Select>
        </label>

        {selectedPackage && <section className="client-package-selection-details" aria-live="polite">
          <div>
            <h3>{selectedPackage.package_name}</h3>
            <strong>{currency(selectedPackage.base_price)}</strong>
          </div>
          <p>{selectedPackage.description || "Deskripsi paket belum tersedia."}</p>
          <div>
            <h4>Kuota konten yang akan disalin</h4>
            {selectedPackage.quotas.length ? <ul>{selectedPackage.quotas.map((quota) => <li key={quota.content_type}><span>{quota.content_type}</span><strong>{quota.quota} konten</strong></li>)}</ul> : <p>Paket ini belum memiliki kuota konten.</p>}
          </div>
        </section>}

        <label>Tanggal mulai layanan
          <Input type="date" name="start_date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} />
        </label>
        <label>Tanggal berakhir <span>(opsional)</span>
          <Input type="date" name="end_date" min={startDate || undefined} />
        </label>
        <p className="client-package-assignment-note">Status awal layanan: <strong>Aktif</strong>. Harga dan kuota diambil dari katalog saat paket disimpan; kuota assignment dapat disesuaikan setelah dibuat.</p>
        <div className="form-actions">
          <Button type="button" onClick={closeDrawer}>Batal</Button>
          <AssignmentSubmitButton disabled={!selectedPackage} />
        </div>
      </form>
    </Drawer>
  </>;
}

function currency(value: number) { return formatIdr(value); }
