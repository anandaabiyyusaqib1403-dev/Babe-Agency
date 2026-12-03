import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Button, EmptyState, Input, Select, Table, Textarea } from "@/components/ui";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { WorkspaceShell } from "@/components/workspace-shell";
import { SetupNotice } from "@/components/setup-notice";
import { cancelInvoiceAction, cancelInvoiceDraftAction, createInvoiceRevisionAction, finalizeInvoiceAction, queueInvoicePdfAction, recordInvoicePaymentAction } from "@/app/actions/document-actions";
import { getAuthorizedFinancePageContext } from "@/lib/finance";
import { InvoicePackageDetails } from "@/components/documents/invoice-package-details";
import { InvoiceSignatureImage } from "@/components/documents/invoice-signature-upload";
import { invoicePackageQuotaDetails } from "@/lib/invoice-package-details";
import { invoiceSignatureImageDataUrl, invoiceSignatureImageSchema } from "@/lib/invoice-signature";

type Params=Record<string,string|string[]|undefined>;
const one=(p:Params,k:string)=>typeof p[k]==="string"?String(p[k]):"";
type RelatedMember={full_name:string}|{full_name:string}[]|null;
type RelatedDocument={id:string;name:string;mime_type:string}|{id:string;name:string;mime_type:string}[]|null;

export default async function InvoiceDetailPage({params,searchParams}:{params:Promise<{invoiceId:string}>;searchParams:Promise<Params>}){
  const ctx=await getAuthorizedFinancePageContext("finance.read");if(!ctx)return <SetupNotice/>;
  const [{invoiceId},query]=await Promise.all([params,searchParams]);
  const {data:invoice,error}=await ctx.supabase.from("invoices").select("id,invoice_number,client_id,client_package_id,status,invoice_date,due_date,service_period,service_period_start,service_period_end,agency_snapshot,client_snapshot,package_snapshot,totals_snapshot,payment_snapshot,template_version,discount,tax_rate,notes,created_by,issued_at,created_at,updated_at,supersedes_invoice_id,pdf_drive_file_id,clients(brand_name)").eq("id",invoiceId).maybeSingle();
  if(error||!invoice)notFound();
  const [{data:items},{data:payments},{data:documents},{data:revisions},{data:activities},{data:pdfJob},{data:sourceInvoice}]=await Promise.all([
    ctx.supabase.from("invoice_items").select("id,description,quantity,unit_price,subtotal,sort_order").eq("invoice_id",invoiceId).order("sort_order").limit(50),
    ctx.supabase.from("invoice_payments").select("id,paid_at,amount,method,notes,proof_document_id,recorded_by,created_at,agency_members(full_name),agency_documents(id,name,mime_type)").eq("invoice_id",invoiceId).order("paid_at",{ascending:false}).limit(100),
    ctx.supabase.from("agency_documents").select("id,name,mime_type,uploaded_at,archived_at").eq("invoice_id",invoiceId).order("uploaded_at",{ascending:false}).limit(50),
    ctx.supabase.from("invoice_revisions").select("id,version,snapshot,created_by,created_at").eq("invoice_id",invoiceId).order("version",{ascending:false}).limit(30),
    ctx.supabase.from("invoice_activity_events").select("id,event_type,details,created_at,agency_members(full_name)").eq("invoice_id",invoiceId).order("created_at",{ascending:false}).limit(50),
    ctx.supabase.from("report_pdf_jobs").select("id,status,file_path,last_error,created_at,updated_at").eq("invoice_id",invoiceId).maybeSingle(),
    invoice.supersedes_invoice_id?ctx.supabase.from("invoices").select("id,invoice_number,status").eq("id",invoice.supersedes_invoice_id).maybeSingle():Promise.resolve({data:null}),
  ]);
  const agency=snapshot(invoice.agency_snapshot),client=snapshot(invoice.client_snapshot),packageSnapshot=snapshot(invoice.package_snapshot),totals=snapshot(invoice.totals_snapshot),payment=snapshot(invoice.payment_snapshot);
  const packageDetails=invoicePackageQuotaDetails(packageSnapshot.content_quotas??[]);
  const signatureResult=invoiceSignatureImageSchema.safeParse(agency.signature_image);
  const signatureImage=signatureResult.success?signatureResult.data:null;
  const signatureError=agency.signature_image!=null&&!signatureResult.success;
  const signatoryName=typeof agency.authorized_signatory==="string"?agency.authorized_signatory:"";
  const lineItems=items??[];const subtotal=Number(totals.subtotal??lineItems.reduce((sum,item)=>sum+Number(item.quantity)*Number(item.unit_price),0));const discount=Number(totals.discount??invoice.discount);const taxNilai=Number(totals.tax_amount??0);const total=Number(totals.total??Math.max(0,subtotal-discount)+taxNilai);const paid=Number(payment.amount_paid??0);const remaining=Math.max(0,total-paid);
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const displayStatus=invoice.status!=="paid"&&invoice.status!=="cancelled"&&invoice.due_date<today&&remaining>0?"overdue":invoice.status;
  const result=one(query,"result"),errorMessage=one(query,"error");
  const todayLocal=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const ownDraft=invoice.status==="draft"&&invoice.created_by===ctx.user.id;
  const canWrite=ctx.permissions.includes("finance.transaction.write");
  const canEditDraft=ctx.permissions.includes("finance.transaction.edit_draft");
  const canPost=ctx.permissions.includes("finance.transaction.post");
  const canVoid=ctx.permissions.includes("finance.transaction.void");
  const canExport=ctx.permissions.includes("finance.report.export");
  const canRevise=canVoid&&["issued","overdue"].includes(invoice.status)&&(payments?.length??0)===0&&invoice.created_by===ctx.user.id;
  const formatMoney=(amount:number)=>money(amount),clientName=String(client.brand_name??client.client_name??relatedClient(invoice.clients));
  return <WorkspaceShell title={invoice.invoice_number} section={`Documents / Invoice Keluar / ${invoice.invoice_number}`} memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
    <div className="workspace-page invoice-detail-page"><header className="workspace-page-intro"><div><p><Link href="/documents/invoices">Invoice Keluar</Link> / {clientName}</p><h2>{invoice.invoice_number}</h2><span className={`workspace-status-badge workspace-status-${displayStatus}`}>{title(displayStatus)}</span></div><div className="documents-header-actions"><Link className="ui-button" href="/documents">Arsip dokumen</Link>{canExport&&pdfJob?.status==="completed"&&<a className="ui-button ui-button-primary" href={`/api/invoice-pdf/${invoice.id}?download=1`}>Unduh PDF</a>}</div></header>
      {errorMessage&&<p className="workspace-inline-error" role="alert">{errorMessage}</p>}{result&&<p className={result.includes("queue-error")?"workspace-inline-error":"workspace-inline-success"} role="status">{feedback(result)}</p>}
      {invoice.status==="draft"&&<p className="workspace-note">Draft invoice · Nomor {invoice.invoice_number} sudah dialokasikan dan tidak berubah saat draft diperbarui.</p>}
      {invoice.status!=="draft"&&pdfJob?.status!=="completed"&&<section className="workspace-panel invoice-pdf-status"><div><h2>PDF invoice</h2><p>{pdfJob?.status==="processing"?"PDF sedang dibuat oleh proses latar.":pdfJob?.status==="queued"?"PDF berada dalam antrean.":pdfJob?.status==="failed"?`Pembuatan PDF gagal: ${pdfJob.last_error??"kesalahan tidak diketahui"}`:"PDF belum dibuat."} {pdfJob?.status!=="completed"&&"Proses PDF memerlukan Chromium dan akses ke penyimpanan laporan privat."}</p></div>{canExport&&(!pdfJob||pdfJob.status==="failed")&&<form action={queueInvoicePdfAction}><input type="hidden" name="invoice_id" value={invoice.id}/><Button type="submit">{pdfJob?.status==="failed"?"Coba lagi":"Buat PDF"}</Button></form>}</section>}
      {canExport&&pdfJob?.status==="completed"&&<section className="workspace-panel invoice-pdf-status"><div><h2>PDF invoice siap</h2><p>PDF berhasil dibuat{invoice.pdf_drive_file_id?" dan salinannya disimpan di Google Drive.":" File tersimpan di penyimpanan laporan privat."}</p>{pdfJob.last_error&&<p className="workspace-inline-error" role="status">Salinan Google Drive belum terkonfirmasi: {pdfJob.last_error}</p>}</div><a className="ui-button ui-button-primary" href={`/api/invoice-pdf/${invoice.id}`}>Pratinjau PDF</a></section>}
      <div className="invoice-detail-layout">
        <section className="workspace-panel invoice-document-panel">
          <div className="invoice-print-preview">
            <header>
              <div>
                <Image className="invoice-brand-logo" src="/images/babe-agency-primary.png" alt="BABE AGENCY" width={1280} height={720} sizes="160px"/>
                <small>{String(agency.address??"")}</small>
                <small>{String(agency.email??"")}{agency.phone?` · ${String(agency.phone)}`:""}</small>
              </div>
              <div><h2>INVOICE</h2><strong>{invoice.invoice_number}</strong></div>
            </header>
            <div className="invoice-preview-client">
              <section>
                <h3>Ditagihkan kepada</h3>
                <strong>{clientName}</strong>
                <span>{String(client.address??"")}</span>
                <span>{String(client.contact_person??"")}</span>
                <span>{String(client.email??"")}</span>
              </section>
              <dl>
                <div><dt>Tanggal invoice</dt><dd>{date(invoice.invoice_date)}</dd></div>
                <div><dt>Jatuh tempo</dt><dd>{date(invoice.due_date)}</dd></div>
                <div><dt>Periode layanan</dt><dd>{invoice.service_period||period(invoice.service_period_start,invoice.service_period_end)}</dd></div>
                <div><dt>Templat</dt><dd>v{invoice.template_version}</dd></div>
              </dl>
            </div>
            <Table label="Rincian layanan invoice">
              <thead><tr><th>Deskripsi</th><th>Jumlah</th><th>Harga satuan</th><th>Nilai</th></tr></thead>
              <tbody>{lineItems.map(item=><tr key={item.id}><td>{item.description}</td><td>{Number(item.quantity)}</td><td>{formatMoney(Number(item.unit_price))}</td><td>{formatMoney(Number(item.subtotal??Number(item.quantity)*Number(item.unit_price)))}</td></tr>)}</tbody>
            </Table>
            {invoice.client_package_id&&<InvoicePackageDetails packageName={String(packageSnapshot.package_name??"Paket layanan")} description={String(packageSnapshot.description??"")} details={packageDetails}/>}
            <dl className="invoice-preview-totals">
              <div><dt>Subtotal</dt><dd>{formatMoney(subtotal)}</dd></div>
              <div><dt>Diskon</dt><dd>− {formatMoney(discount)}</dd></div>
              {Number(invoice.tax_rate)>0&&<div><dt>Pajak ({(Number(invoice.tax_rate)*100).toFixed(2)}%)</dt><dd>{formatMoney(taxNilai)}</dd></div>}
              <div className="invoice-total-line"><dt>Total</dt><dd>{formatMoney(total)}</dd></div>
              <div><dt>Jumlah dibayar</dt><dd>{formatMoney(paid)}</dd></div>
              <div><dt>Sisa tagihan</dt><dd>{formatMoney(remaining)}</dd></div>
            </dl>
            {agency.bank_name&&<section className="invoice-payment-details"><h3>Informasi pembayaran</h3><p>{String(agency.bank_name)} · {String(agency.bank_account_number??"")}</p><p>{String(agency.bank_account_holder??"")}</p><p>{String(agency.payment_terms??"")}</p></section>}
            {invoice.notes&&<section className="invoice-payment-details"><h3>Catatan</h3><p>{invoice.notes}</p></section>}
            {(signatoryName||signatureImage||signatureError)&&<footer className="invoice-signature">
              <span>Disahkan oleh</span>
              {signatureImage
                ? <InvoiceSignatureImage src={invoiceSignatureImageDataUrl(signatureImage)}/>
                : signatureError&&<span className="workspace-inline-error">File tanda tangan tidak dapat ditampilkan.</span>}
              {signatoryName?<strong>{signatoryName}</strong>:signatureImage&&<span>Nama pengesah belum diatur</span>}
              {typeof agency.signatory_title==="string"&&<span>{agency.signatory_title}</span>}
            </footer>}
          </div>
        </section>
        <aside className="invoice-detail-sidebar"><section className="workspace-panel"><h2>Informasi invoice</h2><dl className="document-detail-list"><div><dt>Tanggal invoice</dt><dd>{date(invoice.invoice_date)}</dd></div><div><dt>Jatuh tempo</dt><dd>{date(invoice.due_date)}</dd></div><div><dt>Periode layanan</dt><dd>{invoice.service_period||period(invoice.service_period_start,invoice.service_period_end)}</dd></div><div><dt>Dibuat</dt><dd>{dateTime(invoice.created_at)}</dd></div><div><dt>Diterbitkan</dt><dd>{invoice.issued_at?dateTime(invoice.issued_at):"Belum diterbitkan"}</dd></div><div><dt>Diperbarui</dt><dd>{dateTime(invoice.updated_at)}</dd></div>{sourceInvoice&&<div><dt>Revisi dari</dt><dd><Link href={`/documents/invoices/${sourceInvoice.id}`}>{sourceInvoice.invoice_number} · {title(sourceInvoice.status)}</Link></dd></div>}</dl></section>
          {ownDraft&&(canEditDraft||canPost||canWrite)&&<section className="workspace-panel"><h2>Tindakan draft</h2><div className="form-actions">{canEditDraft&&<Link className="ui-button" href={`/documents/invoices/${invoice.id}/edit`}>Edit draft</Link>}{canPost&&<form action={finalizeInvoiceAction}><input type="hidden" name="invoice_id" value={invoice.id}/><ConfirmSubmitButton className="ui-button ui-button-primary" prompt="Terbitkan invoice ini? Data client, agency, paket, harga, pajak, dan rincian akan dikunci dalam snapshot.">Terbitkan invoice</ConfirmSubmitButton></form>}</div>{canWrite&&<form action={cancelInvoiceDraftAction} className="workspace-form"><input type="hidden" name="invoice_id" value={invoice.id}/><label>Alasan pembatalan draft *<Textarea name="reason" required minLength={3} maxLength={500} rows={2}/></label><ConfirmSubmitButton className="workspace-text-button" prompt={`Batalkan draft ${invoice.invoice_number}? Nomor invoice dan riwayatnya tetap tersimpan.`}>Batalkan draft</ConfirmSubmitButton></form>}</section>}
          {canRevise&&<section className="workspace-panel"><h2>Revisi invoice</h2><p>Revisi membatalkan invoice saat ini dan membuat draft baru dengan nomor baru. Invoice yang sudah memiliki pembayaran tidak dapat direvisi.</p><details><summary className="workspace-summary">Buat draft revisi</summary><form action={createInvoiceRevisionAction} className="workspace-form"><input type="hidden" name="invoice_id" value={invoice.id}/><label>Alasan revisi *<Textarea name="reason" required maxLength={500} rows={3}/></label><ConfirmSubmitButton className="ui-button ui-button-primary" prompt="Buat draft revisi dan batalkan invoice yang belum dibayar ini? Snapshot dan dokumen invoice lama tetap tersimpan.">Buat revisi</ConfirmSubmitButton></form></details></section>}
          {canWrite&&invoice.status!=="draft"&&invoice.status!=="cancelled"&&remaining>0&&<section className="workspace-panel"><h2>Catat pembayaran</h2><p>Total {formatMoney(total)} · Dibayar {formatMoney(paid)} · Sisa {formatMoney(remaining)}</p><form action={recordInvoicePaymentAction} className="workspace-form"><input type="hidden" name="invoice_id" value={invoice.id}/><label>Tanggal pembayaran *<Input type="date" name="paid_at" defaultValue={todayLocal} required/></label><label>Nilai (IDR) *<Input type="number" name="amount" min="0.01" max={remaining} step="0.01" required/></label><label>Metode pembayaran *<Input name="method" maxLength={80} placeholder="Transfer bank, tunai…" required/></label><label>Bukti pembayaran<Select name="proof_document_id" defaultValue=""><option value="">Tanpa lampiran bukti</option>{documents?.filter(doc=>doc.archived_at===null).map(doc=><option key={doc.id} value={doc.id}>{doc.name}</option>)}</Select></label><label>Catatan<Textarea name="notes" maxLength={2000} rows={2}/></label><Link className="workspace-text-link" href={`/documents?category=invoices&client_id=${invoice.client_id}&invoice_id=${invoice.id}#upload-document`}>Unggah bukti pembayaran</Link><ConfirmSubmitButton className="ui-button ui-button-primary" prompt="Catat pembayaran ini? Saldo invoice akan diperbarui dan pembayaran tidak dapat dihapus dari riwayat.">Catat pembayaran</ConfirmSubmitButton></form></section>}
          {canVoid&&invoice.created_by===ctx.user.id&&invoice.status!=="draft"&&invoice.status!=="cancelled"&&(payments?.length??0)===0&&<section className="workspace-panel"><h2>Batalkan invoice</h2><form action={cancelInvoiceAction} className="workspace-form"><input type="hidden" name="invoice_id" value={invoice.id}/><label>Alasan<Textarea name="reason" maxLength={500} rows={2}/></label><ConfirmSubmitButton className="workspace-text-button" prompt="Batalkan invoice ini? Catatan asli tetap tersimpan dan tidak dapat diterbitkan ulang.">Batalkan invoice</ConfirmSubmitButton></form></section>}
        </aside></div>
      <div className="invoice-history-grid"><section className="workspace-panel"><div className="workspace-panel-header"><div><h2>Riwayat pembayaran</h2><p>{payments?.length??0} pembayaran tercatat</p></div></div>{payments?.length?<Table label="Pembayaran invoice"><thead><tr><th>Tanggal pembayaran</th><th>Nilai</th><th>Metode</th><th>Dicatat oleh</th><th>Bukti</th><th>Catatan</th></tr></thead><tbody>{payments.map(row=><tr key={row.id}><td>{date(row.paid_at)}</td><td>{formatMoney(Number(row.amount))}</td><td>{row.method}</td><td>{memberName(row.agency_members)}</td><td>{documentLink(row.agency_documents)}</td><td>{row.notes||"-"}</td></tr>)}</tbody></Table>:<EmptyState title="Belum ada pembayaran">Unggahan bukti saja tidak mengubah status menjadi lunas.</EmptyState>}</section>
        <section className="workspace-panel"><div className="workspace-panel-header"><div><h2>Dokumen invoice</h2><p>Lampiran dan salinan yang dibuat</p></div>{canWrite&&<Link href={`/documents?category=invoices&client_id=${invoice.client_id}&invoice_id=${invoice.id}#upload-document`}>Unggah bukti</Link>}</div>{documents?.length?<ul className="workspace-compact-list">{documents.map(doc=><li key={doc.id}><Link href={`/documents/${doc.id}`}>{doc.name}</Link><span>{doc.mime_type}{doc.archived_at?" · Diarsipkan":""}</span></li>)}</ul>:<EmptyState title="Belum ada lampiran">Unggah bukti pembayaran atau lampirkan dokumen terkait invoice ini.</EmptyState>}</section>
        <section className="workspace-panel"><h2>Riwayat versi invoice</h2>{revisions?.length?<ol className="document-activity-list">{revisions.map(revision=>{const data=snapshot(revision.snapshot);return <li key={revision.id}><strong>Versi {revision.version}</strong><time>{dateTime(revision.created_at)}</time><span>{String(data.revision_reason??"Diterbitkan snapshot")}</span>{typeof data.revision_invoice_id==="string"&&<Link href={`/documents/invoices/${data.revision_invoice_id}`}>Buka draft revisi</Link>}</li>})}</ol>:<p className="workspace-note">Belum ada snapshot invoice. Snapshot pertama dibuat saat draft diterbitkan.</p>}</section>
        <section className="workspace-panel"><h2>Riwayat aktivitas</h2>{activities?.length?<ol className="document-activity-list">{activities.map(activity=><li key={activity.id}><strong>{title(activity.event_type)}</strong><time>{dateTime(activity.created_at)}</time><span>{activitySummary(activity.details)}</span><span>{memberName(activity.agency_members)}</span></li>)}</ol>:<p className="workspace-note">Aktivitas invoice akan muncul di sini.</p>}</section></div>
    </div>
  </WorkspaceShell>;
}

function snapshot(value:unknown):Record<string,unknown>{return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};}
function relatedClient(value:{brand_name:string}|{brand_name:string}[]|null){return Array.isArray(value)?value[0]?.brand_name??"Client":value?.brand_name??"Client"}
function memberName(value:RelatedMember){return Array.isArray(value)?value[0]?.full_name??"Agency member":value?.full_name??"Agency member"}
function documentLink(value:RelatedDocument){const doc=Array.isArray(value)?value[0]:value;return doc?<Link href={`/documents/${doc.id}`}>{doc.name}</Link>:"-"}
function title(value:string){return ({draft:"Draft",issued:"Terbit",partially_paid:"Dibayar sebagian",paid:"Lunas",overdue:"Terlambat",cancelled:"Dibatalkan",created:"Dibuat",payment_recorded:"Pembayaran dicatat",revision_created:"Revisi dibuat"} as Record<string,string>)[value]??value}
function date(value:string){return new Intl.DateTimeFormat("id-ID",{dateStyle:"medium",timeZone:"Asia/Jakarta"}).format(new Date(`${value}T00:00:00+07:00`))}
function dateTime(value:string){return new Intl.DateTimeFormat("id-ID",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Jakarta"}).format(new Date(value))}
function period(start:string|null,end:string|null){return start&&end?`${date(start)} – ${date(end)}`:start?`Mulai ${date(start)}`:end?`Sampai ${date(end)}`:"-"}
function money(value:number){return new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:2}).format(value)}
function activitySummary(value:unknown){const details=snapshot(value);if(details.reason)return String(details.reason);if(details.amount)return `Pembayaran ${money(Number(details.amount))} · ${String(details.method??"")}`;if(details.from||details.to)return `${String(details.from??"")} → ${String(details.to??"")}`;return String(details.invoice_number??details.revision_invoice_number??"")}
function feedback(value:string){return ({"draft-saved":"Draft invoice tersimpan.","invoice-issued":"Invoice diterbitkan dan snapshot dikunci. PDF masuk antrean untuk dibuat.","invoice-issued-pdf-queue-error":"Invoice diterbitkan, tetapi PDF belum dapat masuk antrean.","pdf-queued":"PDF masuk antrean.","payment-recorded":"Pembayaran dicatat dan sisa tagihan diperbarui.","invoice-cancelled":"Invoice dibatalkan. Snapshot dan lampirannya tetap tersimpan.","revision-created":"Draft revisi dibuat dan invoice sebelumnya dibatalkan.","draft-cancelled":"Draft invoice dibatalkan. Nomor, rincian, dan riwayatnya tetap tersimpan."} as Record<string,string>)[value]??value.replaceAll("-"," ")}
