"use client";

import { useEffect, useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import Image from "next/image";
import { Save } from "lucide-react";
import { Button, Input, Select, Textarea } from "@/components/ui";
import InvoiceWorkspaceLayout from "@/components/invoices/invoice-workspace-layout";
import { InvoicePackageDetails } from "@/components/documents/invoice-package-details";
import { InvoiceSignatureImage, InvoiceSignatureUpload } from "@/components/documents/invoice-signature-upload";
import { invoicePackageQuotaDetails } from "@/lib/invoice-package-details";
import { invoiceSignatureImageDataUrl, type InvoiceSignatureImage as InvoiceSignatureImageData } from "@/lib/invoice-signature";

type ClientOption = { id: string; brand_name: string };
type Quota = { content_type: string; quota: number; used: number };
type Assignment = { id: string; package_name_snapshot: string; package_description_snapshot: string; package_price_snapshot: number; start_date: string; end_date: string | null; quotas: Quota[] };
type InvoiceItem = { description: string; quantity: string; unit_price: string };
type InvoiceSeed = { invoice_id?: string; invoice_number?: string; client_id?: string; client_package_id?: string; invoice_date?: string; due_date?: string; service_period?: string; service_period_start?: string; service_period_end?: string; discount?: number; tax_rate?: number; notes?: string; signature_image?: InvoiceSignatureImageData | null; signature_error?: boolean; items?: Array<{ description: string; quantity: number; unit_price: number }> };
type BillingProfile = { agency_name?:string|null; address?:string|null; email?:string|null; phone?:string|null; bank_name?:string|null; bank_account_number?:string|null; bank_account_holder?:string|null; authorized_signatory?:string|null; signatory_title?:string|null; default_payment_terms?:string|null };
type ClientData = { client: { client_name: string | null; brand_name: string; contact_person: string | null; email: string | null; phone: string | null; address: string | null }; assignments: Assignment[] };
type ClientDataState = { clientId: string; data: ClientData } | { clientId: string; error: string };

function InvoiceDraftSaveButton({ canSave }: { canSave: boolean }) {
  const { pending } = useFormStatus();

  return (
    <Button
      variant="primary"
      className="invoice-primary-button"
      type="submit"
      disabled={!canSave}
      loading={pending}
    >
      <Save size={15} aria-hidden="true" />
      {pending ? "Menyimpan..." : "Simpan draft"}
    </Button>
  );
}

export function InvoiceDraftForm({ clients, action, initialDate, seed, billingProfile, defaultTaxRate = 0 }: { clients: ClientOption[]; action: (formData: FormData) => void | Promise<void>; initialDate: string; seed?: InvoiceSeed; billingProfile?:BillingProfile|null; defaultTaxRate?: number }) {
  const [clientId,setClientId]=useState(seed?.client_id??"");
  const [clientDataState,setClientDataState]=useState<ClientDataState|null>(null);
  const [selectedPackage,setSelectedPackage]=useState(seed?.client_package_id??"");
  const [items,setItems]=useState<InvoiceItem[]>(seed?.items?.map(item=>({description:item.description,quantity:String(item.quantity),unit_price:String(item.unit_price)}) )??[{description:"",quantity:"1",unit_price:"0"}]);
  const [signaturePreview,setSignaturePreview]=useState<string|null>(()=>seed?.signature_image?invoiceSignatureImageDataUrl(seed.signature_image):null);
  const [discount,setDiscount]=useState(String(seed?.discount??0));
  const [taxPercent,setTaxPercent]=useState(String(Number(seed?.tax_rate??defaultTaxRate)*100));
  const [invoiceDate,setInvoiceDate]=useState(seed?.invoice_date??initialDate);
  const [dueDate,setDueDate]=useState(seed?.due_date??initialDate);
  const [servicePeriod,setServicePeriod]=useState(seed?.service_period??"");
  const subtotal=useMemo(()=>items.reduce((sum,item)=>sum+(Number(item.quantity)||0)*(Number(item.unit_price)||0),0),[items]);
  const discountValue=Math.min(Number(discount)||0,subtotal);
  const taxValue=Math.round(Math.max(0,subtotal-discountValue)*(Number(taxPercent)||0))/100;
  const total=Math.round((Math.max(0,subtotal-discountValue)+taxValue)*100)/100;
  const money=new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:2});
  const clientData=clientDataState?.clientId===clientId&&"data" in clientDataState?clientDataState.data:null;
  const loadError=clientDataState?.clientId===clientId&&"error" in clientDataState?clientDataState.error:"";

  useEffect(()=>{
    if(!clientId)return;
    const controller=new AbortController();
    const requestedClientId=clientId;
    fetch(`/api/documents/invoice-client?client_id=${encodeURIComponent(requestedClientId)}`,{signal:controller.signal,cache:"no-store"}).then(async response=>{const data=await response.json();if(!response.ok)throw new Error(data.error??"Client data unavailable.");setClientDataState({clientId:requestedClientId,data});}).catch(error=>{if(error.name!=="AbortError")setClientDataState({clientId:requestedClientId,error:error instanceof Error?error.message:"Client data unavailable."});});
    return ()=>controller.abort();
  },[clientId]);

  const addItem=()=>setItems(current=>current.length>=50?current:[...current,{description:"",quantity:"1",unit_price:"0"}]);
  const patchItem=(index:number,key:keyof InvoiceItem,value:string)=>setItems(current=>current.map((item,itemIndex)=>itemIndex===index?{...item,[key]:value}:item));
  const moveItem=(index:number,direction:-1|1)=>setItems(current=>{const target=index+direction;if(target<0||target>=current.length)return current;const next=[...current];[next[index],next[target]]=[next[target],next[index]];return next;});
  const activeAssignment=clientData?.assignments.find(item=>item.id===selectedPackage);
  const packageDetails=activeAssignment?invoicePackageQuotaDetails(activeAssignment.quotas):[];
  const packageItemExists=activeAssignment&&items.some(item=>item.description===activeAssignment.package_name_snapshot&&Number(item.quantity)===1&&Number(item.unit_price)===Number(activeAssignment.package_price_snapshot));
  const addPackageItem=()=>{if(!activeAssignment||packageItemExists)return;setItems(current=>current.length>=50?current:[...current,{description:activeAssignment.package_name_snapshot,quantity:"1",unit_price:String(activeAssignment.package_price_snapshot)}]);};

  const canSave = Boolean(clientId && clientData && items.every(item => item.description.trim()));
  const preview = (
    <div className="invoice-print-preview">
      <header>
        <div>
          <Image
            className="invoice-brand-logo"
            src="/images/babe-agency-primary.png"
            alt="BABE AGENCY"
            width={1280}
            height={720}
            sizes="160px"
          />
          <small>{billingProfile?.address || "Alamat agency belum diatur"}</small>
          <small>{[billingProfile?.email, billingProfile?.phone].filter(Boolean).join(" · ")}</small>
        </div>
        <div>
          <h2>INVOICE</h2>
          <strong>{seed?.invoice_number || "Nomor dibuat saat disimpan"}</strong>
        </div>
      </header>

      <div className="invoice-preview-client">
        <section>
          <h3>Ditagihkan kepada</h3>
          <strong>{clientData?.client.brand_name ?? "Pilih client"}</strong>
          {clientData?.client.address && <span>{clientData.client.address}</span>}
          {clientData?.client.contact_person && <span>{clientData.client.contact_person}</span>}
          {clientData?.client.email && <span>{clientData.client.email}</span>}
          {clientData?.client.phone && <span>{clientData.client.phone}</span>}
        </section>
        <dl>
          <div><dt>Tanggal invoice</dt><dd>{invoiceDate || "-"}</dd></div>
          <div><dt>Jatuh tempo</dt><dd>{dueDate || "-"}</dd></div>
          <div><dt>Periode layanan</dt><dd>{servicePeriod || "-"}</dd></div>
        </dl>
      </div>

      <table>
        <thead>
          <tr><th>Deskripsi</th><th>Jumlah</th><th>Harga satuan</th><th>Nilai</th></tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={index}>
              <td>{item.description || "Deskripsi layanan"}</td>
              <td>{item.quantity || "0"}</td>
              <td>{money.format(Number(item.unit_price) || 0)}</td>
              <td>{money.format((Number(item.quantity) || 0) * (Number(item.unit_price) || 0))}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {activeAssignment && <InvoicePackageDetails
        packageName={activeAssignment.package_name_snapshot}
        description={activeAssignment.package_description_snapshot}
        details={packageDetails}
      />}

      <dl className="invoice-preview-totals">
        <div><dt>Subtotal</dt><dd>{money.format(subtotal)}</dd></div>
        <div><dt>Diskon</dt><dd>− {money.format(discountValue)}</dd></div>
        {taxValue > 0 && <div><dt>Pajak</dt><dd>{money.format(taxValue)}</dd></div>}
        <div className="invoice-total-line"><dt>Total</dt><dd>{money.format(total)}</dd></div>
      </dl>

      {billingProfile?.bank_name && (
        <section className="invoice-payment-details">
          <h3>Informasi pembayaran</h3>
          <p>{billingProfile.bank_name} · {billingProfile.bank_account_number || ""}</p>
          <p>{billingProfile.bank_account_holder || ""}</p>
          {billingProfile.default_payment_terms && <p>{billingProfile.default_payment_terms}</p>}
        </section>
      )}

      {(billingProfile?.authorized_signatory || signaturePreview) && (
        <footer className="invoice-signature">
          <span>Disahkan oleh</span>
          <InvoiceSignatureImage src={signaturePreview} />
          <strong>{billingProfile?.authorized_signatory || "Nama pengesah belum diatur"}</strong>
          {billingProfile?.signatory_title && <span>{billingProfile.signatory_title}</span>}
        </footer>
      )}
    </div>
  );
  const editor = (
    <div className="invoice-draft-fields">
      <fieldset>
        <legend>Informasi client</legend>
        <label>
          Client *
          <Select
            name="client_id"
            value={clientId}
            onChange={event => {
              setClientId(event.target.value);
              setClientDataState(null);
              setSelectedPackage("");
            }}
            required
          >
            <option value="">Pilih client</option>
            {clients.map(client => <option key={client.id} value={client.id}>{client.brand_name}</option>)}
          </Select>
        </label>
        {loadError && <p className="workspace-inline-error" role="alert">{loadError}</p>}
        {clientId && clientData && (
          <dl className="invoice-client-facts">
            <div><dt>Narahubung</dt><dd>{clientData.client.contact_person || "-"}</dd></div>
            <div><dt>Email</dt><dd>{clientData.client.email || "-"}</dd></div>
            <div><dt>Alamat</dt><dd>{clientData.client.address || "-"}</dd></div>
            <div><dt>Telepon</dt><dd>{clientData.client.phone || "-"}</dd></div>
          </dl>
        )}
        <label>
          Paket aktif (opsional)
          <Select
            name="client_package_id"
            value={selectedPackage}
            onChange={event => setSelectedPackage(event.target.value)}
            disabled={!clientData}
          >
            <option value="">Tanpa tautan paket</option>
            {clientData?.assignments.map(assignment => (
              <option key={assignment.id} value={assignment.id}>
                {assignment.package_name_snapshot} · {assignment.start_date}
                {assignment.end_date ? ` – ${assignment.end_date}` : " (aktif)"}
              </option>
            ))}
          </Select>
        </label>
        {activeAssignment && (
          <div className="invoice-package-summary">
            <strong>{activeAssignment.package_name_snapshot}</strong>
            <p>{activeAssignment.package_description_snapshot || "Paket layanan"} · {money.format(Number(activeAssignment.package_price_snapshot))}</p>
            {activeAssignment.quotas.length > 0 && (
              <ul>
                {activeAssignment.quotas.map(quota => (
                  <li key={quota.content_type}>{quota.content_type}: {quota.used} / {quota.quota}</li>
                ))}
              </ul>
            )}
            <Button
              type="button"
              onClick={addPackageItem}
              disabled={Boolean(packageItemExists) || items.length >= 50}
            >
              Tambahkan paket ke invoice
            </Button>
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend>Informasi invoice</legend>
        <div className="workspace-toolbar">
          <label>Tanggal invoice *<Input type="date" name="invoice_date" value={invoiceDate} onChange={event => setInvoiceDate(event.target.value)} required /></label>
          <label>Jatuh tempo *<Input type="date" name="due_date" value={dueDate} onChange={event => setDueDate(event.target.value)} required /></label>
          <label>Periode layanan<Input name="service_period" value={servicePeriod} onChange={event => setServicePeriod(event.target.value)} placeholder="mis. 1–30 November 2026" maxLength={120} /></label>
        </div>
        <div className="workspace-toolbar">
          <label>Awal periode layanan<Input type="date" name="service_period_start" defaultValue={seed?.service_period_start ?? ""} /></label>
          <label>Akhir periode layanan<Input type="date" name="service_period_end" defaultValue={seed?.service_period_end ?? ""} /></label>
        </div>
        <p className="workspace-note">Nomor invoice dibuat oleh database saat draft disimpan.</p>
      </fieldset>

      <fieldset>
        <legend>Rincian layanan</legend>
        <div className="invoice-items-editor">
          {items.map((item, index) => (
            <article className="invoice-item-editor" key={index}>
              <div className="invoice-item-title">
                <strong>Item {index + 1}</strong>
                <div>
                  <Button type="button" onClick={() => moveItem(index, -1)} disabled={index === 0} aria-label={`Pindahkan item ${index + 1} ke atas`}>Naik</Button>
                  <Button type="button" onClick={() => moveItem(index, 1)} disabled={index === items.length - 1} aria-label={`Pindahkan item ${index + 1} ke bawah`}>Turun</Button>
                  <Button type="button" onClick={() => setItems(current => current.length > 1 ? current.filter((_, row) => row !== index) : current)} disabled={items.length === 1}>Hapus</Button>
                </div>
              </div>
              <label>Deskripsi *<Input value={item.description} onChange={event => patchItem(index, "description", event.target.value)} required maxLength={500} /></label>
              <div className="workspace-toolbar">
                <label>Jumlah *<Input type="number" value={item.quantity} onChange={event => patchItem(index, "quantity", event.target.value)} min="0.01" step="0.01" required /></label>
                <label>Harga satuan (IDR) *<Input type="number" value={item.unit_price} onChange={event => patchItem(index, "unit_price", event.target.value)} min="0" step="0.01" required /></label>
                <strong className="invoice-item-subtotal">{money.format((Number(item.quantity) || 0) * (Number(item.unit_price) || 0))}</strong>
              </div>
            </article>
          ))}
        </div>
        <Button type="button" onClick={addItem} disabled={items.length >= 50}>Tambah item layanan</Button>
      </fieldset>

      <fieldset>
        <legend>Perhitungan dan pembayaran</legend>
        <div className="invoice-calculation-grid">
          <label>Diskon (IDR)<Input type="number" name="discount" value={discount} onChange={event => setDiscount(event.target.value)} min="0" step="0.01" /></label>
          <label>Tarif pajak (%)<Input type="number" value={taxPercent} onChange={event => setTaxPercent(event.target.value)} min="0" max="100" step="0.01" /><small>Default 0%. Pajak tidak dikenakan kecuali dikonfigurasi.</small></label>
          <label className="field-wide">Instruksi pembayaran dan catatan<Textarea name="notes" defaultValue={seed?.notes ?? ""} maxLength={2000} rows={3} /></label>
          <dl className="invoice-calculation-summary">
            <div><dt>Subtotal</dt><dd>{money.format(subtotal)}</dd></div>
            <div><dt>Diskon</dt><dd>− {money.format(discountValue)}</dd></div>
            <div><dt>Pajak</dt><dd>{money.format(taxValue)}</dd></div>
            <div className="invoice-total-line"><dt>Total</dt><dd>{money.format(total)}</dd></div>
          </dl>
        </div>
      </fieldset>

      <fieldset>
        <legend>Tanda tangan</legend>
        <p className="workspace-note">Unggah file PNG atau JPG. File ini tersimpan pada draft dan invoice final.</p>
        <InvoiceSignatureUpload
          existing={seed?.signature_image ?? null}
          hasInvalidExisting={seed?.signature_error ?? false}
          signatoryName={billingProfile?.authorized_signatory ?? ""}
          signatoryTitle={billingProfile?.signatory_title ?? ""}
          onPreviewChange={setSignaturePreview}
        />
      </fieldset>
    </div>
  );

  return (
    <form action={action} className="workspace-form invoice-draft-form">
      <input type="hidden" name="invoice_id" value={seed?.invoice_id ?? ""} />
      <input
        type="hidden"
        name="items_json"
        value={JSON.stringify(items.map(item => ({
          description: item.description,
          quantity: Number(item.quantity),
          unit_price: Number(item.unit_price),
        })))}
      />
      <input type="hidden" name="tax_rate" value={String((Number(taxPercent) || 0) / 100)} />
      <InvoiceWorkspaceLayout
        preview={preview}
        editor={editor}
        saveAction={<InvoiceDraftSaveButton canSave={canSave} />}
        backHref="/documents/invoices"
        title={seed?.invoice_id ? "Edit draft invoice" : "Buat invoice"}
        description={seed?.invoice_id
          ? "Perbarui informasi dan rincian draft invoice."
          : "Susun invoice profesional untuk klien BABE AGENCY."}
        draftLabel={seed?.invoice_number ? `Draft · ${seed.invoice_number}` : "Draft baru"}
      />
    </form>
  );
}
