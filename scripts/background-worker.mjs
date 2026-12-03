import { createClient } from "@supabase/supabase-js";
import { createCipheriv, createECDH, createHmac, createPrivateKey, createSign, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { googleDriveOAuthFailureCode } from "../src/lib/google-drive-errors.mjs";
import { nextQuietEnd, quietNow, shouldDeferForQuietHours } from "../src/lib/web-push-schedule.mjs";
import { isPushDeliveryEnabled } from "../src/lib/web-push-policy.mjs";
import { createValidatedWorkerClient } from "./worker-environment.mjs";
import {
  createFinanceReportCsv,
  createFinanceReportWorkbook,
  reportExportRows,
} from "../src/lib/finance-report-exports.mjs";
import {
  completeReportPdfJob,
  reportPdfDriveCategory,
  resolveReportPdfDriveFolder,
  saveInvoicePdfDriveFileId,
  uploadReportPdfThenComplete,
  uploadReportPdfToDrive,
} from "./report-pdf-drive.mjs";

const { config: workerEnv, environment: workerEnvironment, projectRef, client: supabase } = createValidatedWorkerClient({
  selection: process.env.BABE_WORKER_ENV,
  createClient,
});
const pollIntervalMs = Math.max(2_000, Number(workerEnv.WORKER_POLL_INTERVAL_MS) || 10_000);
const appUrl = workerEnv.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
const driveRefreshToken = workerEnv.GOOGLE_DRIVE_REFRESH_TOKEN_NEXT || workerEnv.GOOGLE_DRIVE_REFRESH_TOKEN;
const sheetsEnabled = Boolean(workerEnv.GOOGLE_SHEETS_SPREADSHEET_ID && workerEnv.GOOGLE_DRIVE_CLIENT_ID && workerEnv.GOOGLE_DRIVE_CLIENT_SECRET && workerEnv.GOOGLE_DRIVE_REFRESH_TOKEN);
const driveEnabled = Boolean(workerEnv.GOOGLE_DRIVE_ROOT_FOLDER_ID && workerEnv.GOOGLE_DRIVE_CLIENT_ID && workerEnv.GOOGLE_DRIVE_CLIENT_SECRET && driveRefreshToken);
const pushEnabled = true;
let leaderAnnouncementSchedulerWarningLogged = false;
const invoiceLogoDataUrl = `data:image/png;base64,${readFileSync(new URL("../public/images/babe-agency-primary.png", import.meta.url)).toString("base64")}`;

function base64url(value) { return Buffer.from(value).toString("base64url"); }
function hkdf(salt, ikm, info, length) {
  const prk = createHmac("sha256", salt).update(ikm).digest(); let out = Buffer.alloc(0), prev = Buffer.alloc(0), counter = 1;
  while (out.length < length) { prev = createHmac("sha256", prk).update(Buffer.concat([prev, info, Buffer.from([counter++])])).digest(); out = Buffer.concat([out, prev]); }
  return out.subarray(0, length);
}
function encryptPush(payload, p256dh, auth) {
  const clientKey = Buffer.from(p256dh, "base64url"), clientAuth = Buffer.from(auth, "base64url");
  if (clientKey.length !== 65 || clientAuth.length !== 16) throw new Error("invalid_push_subscription_keys");
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys(); const serverKey = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(clientKey);
  const authPrk = createHmac("sha256", clientAuth).update(shared).digest();
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), clientKey, serverKey]);
  const ikm = createHmac("sha256", authPrk).update(Buffer.concat([info, Buffer.from([1])])).digest();
  const salt = randomBytes(16), cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16), nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(JSON.stringify(payload)), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([serverKey.length]), serverKey, encrypted]);
}
function vapidToken(endpoint) {
  const privateKey = workerEnv.WEB_PUSH_VAPID_PRIVATE_KEY, publicKey = workerEnv.WEB_PUSH_VAPID_PUBLIC_KEY, subject = workerEnv.WEB_PUSH_SUBJECT;
  const key = createPrivateKey({ key: Buffer.concat([Buffer.from("30310201010420","hex"),Buffer.from(privateKey,"base64url"),Buffer.from("a00a06082a8648ce3d030107","hex")]),format:"der",type:"sec1" });
  const header = base64url(Buffer.from(JSON.stringify({typ:"JWT",alg:"ES256"}))), payload = base64url(Buffer.from(JSON.stringify({aud:endpoint.origin,exp:Math.floor(Date.now()/1000)+3600,sub:subject})));
  const unsigned = `${header}.${payload}`, sig = createSign("SHA256").update(unsigned).sign({key,dsaEncoding:"ieee-p1363"});
  return `vapid t=${unsigned}.${base64url(sig)}, k=${publicKey}`;
}

async function updatePushQueue(queueId, stage, values) {
  const { error } = await supabase.from("push_notification_queue").update(values).eq("id", queueId);
  if (error) log("push_queue_update_failed", { queueId, stage, code: error.code, message: error.message });
  return !error;
}

async function processWebPushBatch() {
  if (!pushEnabled) return;
  const { data: batch, error } = await supabase.rpc("claim_due_web_push", { p_batch_size: 30 });
  if (error) { log("push_queue_claim_failed", { code: error.code, message: error.message }); return; }
  for (const item of batch ?? []) {
    try {
      const [preferenceResult, accountPreferenceResult] = await Promise.all([
        supabase.from("notification_preferences").select("push_enabled,approval_updates,task_assignment,task_status_updates,collaborator_updates,deadline_reminders,quiet_hours_enabled,quiet_hours_start,quiet_hours_end,quiet_hours_days,allow_critical_during_quiet_hours,push_high_priority,push_normal_priority,push_low_priority,category_invoice,category_purchase_order,category_sales,category_inventory,category_system,category_announcements").eq("member_id",item.member_id).maybeSingle(),
        supabase.from("user_preferences").select("timezone").eq("member_id",item.member_id).maybeSingle(),
      ]);
      if (preferenceResult.error) throw new Error(`push_preferences_lookup_${preferenceResult.error.code}`);
      if (accountPreferenceResult.error) throw new Error(`push_timezone_lookup_${accountPreferenceResult.error.code}`);
      const pref = preferenceResult.data, accountPref = accountPreferenceResult.data;
      if (!isPushDeliveryEnabled(pref, item.category, item.priority)) {
        await updatePushQueue(item.id,"preferences_disabled",{status:"cancelled",locked_until:null,last_error:"Recipient preferences disabled delivery."});
        log("push_delivery_cancelled",{queueId:item.id,reason:"recipient_preferences_disabled"});
        continue;
      }
      const zone = accountPref?.timezone ?? "Asia/Jakarta", now = new Date();
      try { new Intl.DateTimeFormat("en",{timeZone:zone}).format(now); } catch { throw new Error("invalid_recipient_timezone"); }
      if (pref.quiet_hours_enabled && shouldDeferForQuietHours(item.priority,pref.allow_critical_during_quiet_hours,quietNow(now,zone,pref.quiet_hours_start,pref.quiet_hours_end,pref.quiet_hours_days ?? [0,1,2,3,4,5,6]))) {
        const scheduledAt=nextQuietEnd(now,zone,pref.quiet_hours_end);
        await updatePushQueue(item.id,"quiet_hours_deferred",{status:"pending",scheduled_at:scheduledAt,locked_until:null});
        log("push_delivery_deferred",{queueId:item.id,reason:"quiet_hours",timezone:zone,scheduledAt});
        continue;
      }
      const {data: devices,error:deviceError}=await supabase.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("member_id",item.member_id);
      if(deviceError)throw new Error(`push_subscription_lookup_${deviceError.code}`);
      let notificationImage;
      if(item.image_path){
        try{
          const signedImage=await supabase.storage.from("announcement-media").createSignedUrl(item.image_path,30*24*60*60);
          if(signedImage.error)log("push_notification_image_unavailable",{queueId:item.id});
          else notificationImage=signedImage.data?.signedUrl;
        }catch{log("push_notification_image_unavailable",{queueId:item.id});}
      }
      const deliveredIds=new Set(item.delivered_subscription_ids ?? []);
      let accepted=deliveredIds.size, pendingDevices=0, permanentFailures=0, retry=false; const details=[];
      for(const device of devices ?? []) {
        if(deliveredIds.has(device.id))continue;
        try {
          const endpoint=new URL(device.endpoint); if(endpoint.protocol!=="https:")throw new Error("invalid_push_endpoint");
          const host=endpoint.hostname.toLowerCase();
          const allowed=host==="fcm.googleapis.com"||host==="web.push.apple.com"||host.endsWith(".push.services.mozilla.com")||host.endsWith(".notify.windows.com")||host.endsWith(".push.apple.com");
          if(!allowed)throw new Error("unsupported_push_service_host");
          const response=await fetch(endpoint,{method:"POST",headers:{Authorization:vapidToken(endpoint),"Content-Encoding":"aes128gcm","Content-Type":"application/octet-stream",TTL:"86400",Urgency:item.priority==="high"?"high":item.priority==="low"?"low":"normal"},body:encryptPush({id:item.id,title:item.title,body:item.message,url:item.destination_url,timestamp:Date.now(),...(notificationImage?{image:notificationImage}:{})},device.p256dh,device.auth),signal:AbortSignal.timeout(10000)});
          details.push({subscriptionId:device.id,status:response.status});
          let result="permanent_failure";
          if(response.status===404||response.status===410) {
            result="expired";
            const {error:deleteError}=await supabase.from("push_subscriptions").delete().eq("id",device.id);
            if(deleteError)log("push_subscription_cleanup_failed",{queueId:item.id,code:deleteError.code});
            else log("push_subscription_expired",{queueId:item.id,status:response.status});
            permanentFailures++;
          }
          else if(response.ok) { result="accepted"; accepted++; deliveredIds.add(device.id); }
          else if(response.status===429||response.status>=500) { result="retryable_failure"; retry=true; pendingDevices++; }
          else permanentFailures++;
          const {error:attemptError}=await supabase.from("push_delivery_attempts").insert({queue_id:item.id,subscription_id:device.id,attempt_number:item.attempt_count,result,provider_status:response.status,error_code:response.ok?null:`provider_http_${response.status}`});
          if(attemptError)log("push_attempt_log_failed",{queueId:item.id,code:attemptError.code});
        }catch(e){
          const errorCode=e instanceof Error?e.message:"push_send_error";
          const permanent=/^(invalid_push_endpoint|unsupported_push_service_host|invalid_push_subscription_keys|invalid_vapid_key_length|invalid_vapid_private_key|vapid_key_pair_mismatch|invalid_vapid_subject|web_push_vapid_configuration_required)$/.test(errorCode);
          if(permanent)permanentFailures++;else{retry=true;pendingDevices++;}
          details.push({error:errorCode});
          const {error:attemptError}=await supabase.from("push_delivery_attempts").insert({queue_id:item.id,subscription_id:device.id,attempt_number:item.attempt_count,result:permanent?"permanent_failure":"retryable_failure",error_code:errorCode.slice(0,120)});
          if(attemptError)log("push_attempt_log_failed",{queueId:item.id,code:attemptError.code});
        }
      }
      if(accepted>0&&retry&&item.attempt_count<5) await updatePushQueue(item.id,"retry_remaining_subscriptions",{status:"pending",delivered_subscription_ids:[...deliveredIds],scheduled_at:new Date(Date.now()+Math.min(60,2**item.attempt_count)*60_000).toISOString(),locked_until:null,last_error:"Some devices accepted the push; retrying remaining devices."});
      else if(accepted>0) await updatePushQueue(item.id,"delivery_accepted",{status:"delivered",delivered_at:new Date().toISOString(),delivered_subscription_ids:[...deliveredIds],locked_until:null,last_error:pendingDevices||permanentFailures?"Some devices did not accept the push.":null});
      else if(retry&&item.attempt_count<5) await updatePushQueue(item.id,"retry_temporary_failure",{status:"pending",scheduled_at:new Date(Date.now()+Math.min(60,2**item.attempt_count)*60_000).toISOString(),locked_until:null,last_error:"Temporary Web Push provider failure."});
      else await updatePushQueue(item.id,"permanent_or_exhausted_failure",{status:devices?.length?"failed":"cancelled",locked_until:null,last_error:devices?.length?"No push endpoint accepted delivery.":"No active push subscriptions."});
      log("push_delivery_attempt",{queueId:item.id,attempt:item.attempt_count,accepted,permanentFailures,retryScheduled:retry&&item.attempt_count<5,devices:details});
    } catch(error) {
      const reason=error instanceof Error?error.message:"push_processing_failed";
      const terminal=reason==="invalid_recipient_timezone"||reason.startsWith("invalid_vapid_")||reason==="vapid_key_pair_mismatch";
      await updatePushQueue(item.id,"processing_error",{status:terminal||item.attempt_count>=5?"failed":"pending",scheduled_at:new Date(Date.now()+60_000).toISOString(),locked_until:null,last_error:reason.slice(0,500)});
      log("push_delivery_failed",{queueId:item.id,attempt:item.attempt_count,reason});
    }
  }
}

function html(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function log(event, detail = {}) {
  console.log(JSON.stringify({ at: new Date().toISOString(), event, ...detail }));
}

function safeWorkerErrorCode(error, fallback) {
  const candidate = error && typeof error === "object" && typeof error.code === "string"
    ? error.code
    : error instanceof Error ? error.message : "";
  return /^[a-zA-Z0-9_]{1,80}$/.test(candidate) ? candidate : fallback;
}

function rupiah(value) {
  const source = String(value ?? "0");
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(source)) throw new Error("finance_report_amount_invalid");
  const negative = source.startsWith("-");
  const [whole, fraction = ""] = (negative ? source.slice(1) : source).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const decimals = fraction.replace(/0+$/, "");
  return `Rp ${negative ? "-" : ""}${grouped}${decimals ? `,${decimals}` : ""}`;
}

function financeReportHtml(job) {
  const snapshot = job.snapshot_data;
  const { metrics, breakdown, accountRows, transactions } = reportExportRows(snapshot);
  const title = {
    profit_loss: "Ringkasan Laba & Rugi",
    cash_flow: "Laporan Arus Kas",
    income: "Laporan Pemasukan",
    expense: "Laporan Pengeluaran",
    account: "Laporan Akun",
  }[snapshot.report_type] ?? "Laporan Keuangan";
  const rows = transactions;
  const metricHtml = metrics.map(([label, amount]) =>
    `<div class="metric"><span>${html(label)}</span><strong>${html(rupiah(amount))}</strong></div>`).join("");
  const breakdownHtml = breakdown.length
    ? `<section><h2>Rincian kategori</h2><table><thead><tr><th>Jenis</th><th>Kategori</th><th>Jumlah</th></tr></thead><tbody>${breakdown.map(row => `<tr>${row.map((cell, index) => `<td${index === 2 ? ' class="amount"' : ""}>${html(index === 2 ? rupiah(cell) : cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></section>`
    : "";
  const accountHtml = accountRows.length
    ? `<section><h2>Mutasi akun</h2><table><thead><tr><th>Akun</th><th>Saldo awal</th><th>Saldo awal akun baru</th><th>Pemasukan</th><th>Pengeluaran</th><th>Transfer masuk</th><th>Transfer keluar</th><th>Saldo akhir</th></tr></thead><tbody>${accountRows.map(row => `<tr><td>${html(row[0])}</td>${row.slice(1).map(value => `<td class="amount">${html(rupiah(value))}</td>`).join("")}</tr>`).join("")}</tbody></table></section>`
    : "";
  const transactionHtml = rows.length
    ? `<section><h2>Transaksi tercatat</h2><table><thead><tr><th>Tanggal</th><th>Nomor</th><th>Deskripsi</th><th>Jenis</th><th>Akun sumber</th><th>Akun tujuan</th><th>Kategori</th><th>Client</th><th class="amount">Jumlah</th></tr></thead><tbody>${rows.map(row => `<tr><td>${html(row.transaction_date)}</td><td>${html(row.transaction_number)}</td><td>${html(row.description)}</td><td>${html(row.transaction_type)}</td><td>${html(row.account_name)}</td><td>${html(row.destination_account_name)}</td><td>${html(row.category_name)}</td><td>${html(row.client_name)}</td><td class="amount">${html(rupiah(row.amount))}</td></tr>`).join("")}</tbody></table></section>`
    : `<p class="empty">Tidak ada transaksi yang sesuai dengan filter pada snapshot ini.</p>`;
  const generated = new Intl.DateTimeFormat("id-ID", {
    dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta",
  }).format(new Date(snapshot.finalized_at));
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page{size:A4 landscape;margin:18mm 15mm 20mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body{font:9pt/1.45 Arial,Helvetica,sans-serif;color:#252b27;margin:0}header{border-bottom:2px solid #173e31;padding-bottom:12px;margin-bottom:18px}
    .brand{color:#173e31;font-size:12pt;font-weight:700;letter-spacing:.04em}.studio{color:#737b75;font-size:8pt;margin-top:3px}
    h1{font:24pt Georgia,serif;color:#173e31;margin:18px 0 7px}h2{font-size:12pt;color:#173e31;margin:22px 0 8px;break-after:avoid}
    .meta{display:grid;grid-template-columns:repeat(3,1fr);gap:8px 18px;margin:12px 0 20px;color:#4f5852}
    .metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}.metric{border:1px solid #e7e9e4;padding:10px}
    .metric span,.metric strong{display:block}.metric span{font-size:8pt;color:#737b75}.metric strong{font-size:12pt;color:#173e31;margin-top:5px;font-variant-numeric:tabular-nums}
    table{width:100%;border-collapse:collapse;font-size:8pt;table-layout:auto}thead{display:table-header-group}tr{break-inside:avoid}
    th,td{padding:6px;border-bottom:1px solid #e1e5df;text-align:left;vertical-align:top;overflow-wrap:anywhere}
    th{background:#f1f4ef;color:#39433c;font-size:7.5pt;text-transform:uppercase;letter-spacing:.03em}
    .amount{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.empty{color:#737b75;padding:12px 0}
    .footer{font:8px Arial;width:100%;text-align:right;padding-right:15mm;color:#737b75}
  </style></head><body><header><div class="brand">BABE AGENCY</div><div class="studio">BABE CONTENT STUDIO · LAPORAN MANAJEMEN CASH-BASIS · IDR</div>
    <h1>${html(title)}</h1><div class="meta"><span>Nomor: ${html(snapshot.report_number)}</span><span>Versi: ${html(job.version_number)}</span><span>Periode: ${html(snapshot.period_start)} – ${html(snapshot.period_end)}</span><span>Dibuat: ${html(generated)}</span><span>Disiapkan oleh: ${html(snapshot.prepared_by)}</span><span>Mata uang: ${html(snapshot.currency)}</span></div></header>
    <main><section><h2>Ringkasan keuangan</h2><div class="metrics">${metricHtml}</div></section>${breakdownHtml}${accountHtml}${transactionHtml}</main></body></html>`;
}

function generateFinanceReportExport(job) {
  const snapshot = job.snapshot_data;
  if (job.file_format === "csv") {
    return {
      contentType: "text/csv; charset=utf-8",
      extension: "csv",
      buffer: createFinanceReportCsv(snapshot, job.version_number),
    };
  }
  if (job.file_format === "xlsx") {
    return {
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      extension: "xlsx",
      buffer: Buffer.from(createFinanceReportWorkbook(snapshot, job)),
    };
  }
  if (job.file_format !== "pdf") throw new Error("finance_report_export_format_invalid");
  return { contentType: "application/pdf", extension: "pdf", html: financeReportHtml(job) };
}

function invoiceSignatureMarkup(image) {
  if (image === undefined || image === null) return "";
  if (
    !image
    || typeof image !== "object"
    || Array.isArray(image)
    || !["image/png", "image/jpeg"].includes(image.mime_type)
    || typeof image.data !== "string"
    || image.data.length < 4
    || image.data.length > 350000
    || image.data.length % 4 !== 0
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(image.data)
  ) throw new Error("invoice_signature_image_invalid");
  return `<img class="signature-mark" src="data:${image.mime_type};base64,${image.data}" alt="Signature">`;
}

function invoicePackageRow(invoice) {
  const packageSnapshot = invoice.package_snapshot ?? {};
  if (!packageSnapshot.package_name) return "";
  const quotas = packageSnapshot.content_quotas ?? [];
  if (!Array.isArray(quotas)) throw new Error("invoice_package_snapshot_invalid");
  const rows = quotas.map(quota => {
    if (
      !quota
      || typeof quota.content_type !== "string"
      || !quota.content_type.trim()
      || !Number.isInteger(quota.quota)
      || quota.quota < 0
    ) throw new Error("invoice_package_snapshot_invalid");
    return `<li>${html(quota.content_type)} · ${quota.quota} kuota</li>`;
  }).join("");
  return `<tr class="package-details-row"><td colspan="4"><strong>Rincian layanan paket · ${html(packageSnapshot.package_name)}</strong>${rows ? `<ul>${rows}</ul>` : "<p>Rincian layanan paket belum tersedia.</p>"}</td></tr>`;
}

function invoiceHtml(invoice, items) {
  const agency = invoice.agency_snapshot ?? {};
  const client = invoice.client_snapshot ?? {};
  const totals = invoice.totals_snapshot ?? {};
  const payment = invoice.payment_snapshot ?? {};
  const safeLogo = `<img class="logo" src="${invoiceLogoDataUrl}" alt="BABE AGENCY">`;
  const itemRows = items.map(item => `<tr><td>${html(item.description)}</td><td>${html(item.quantity)}</td><td>${html(rupiah(item.unit_price))}</td><td>${html(rupiah(item.subtotal ?? Number(item.quantity) * Number(item.unit_price)))}</td></tr>`).join("") + invoicePackageRow(invoice);
  const optional = (label, value) => value ? `<div><dt>${html(label)}</dt><dd>${html(value)}</dd></div>` : "";
  const date = value => value ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(`${value}T00:00:00+07:00`)) : "-";
  const subtotal = Number(totals.subtotal ?? 0), discount = Number(totals.discount ?? 0), tax = Number(totals.tax_amount ?? 0), total = Number(totals.total ?? 0), paid = Number(payment.amount_paid ?? 0);
  const logoBlock = `<div class="brand">${safeLogo}<div><small>${html(agency.address ?? "")}</small><small>${html(agency.email ?? "")}${agency.phone ? ` · ${html(agency.phone)}` : ""}</small></div></div>`;
  const signature = invoiceSignatureMarkup(agency.signature_image);
  const signatory = agency.authorized_signatory || signature
    ? `<section class="signatory"><small>Authorized by</small>${signature}<strong>${html(agency.authorized_signatory ?? "")}</strong><small>${html(agency.signatory_title ?? "")}</small></section>`
    : "";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page{size:A4;margin:17mm 15mm 19mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font:10pt/1.5 Arial,Helvetica,sans-serif;color:#272c28;margin:0}header{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;padding:0 0 14px;margin-bottom:22px;border-bottom:2px solid #315f4d}.brand{display:flex;align-items:center;gap:12px}.logo{width:160px;height:90px;object-fit:contain;object-position:left center}.brand strong{display:block;color:#263f34;font-size:12pt}.brand small{display:block;color:#5b655e;font-size:8pt}.invoice-title{text-align:right}.invoice-title h1{margin:0 0 5px;color:#263f34;font-size:21pt;line-height:1.1}.invoice-title strong{font-size:10pt}.client{display:grid;grid-template-columns:1fr 1fr;gap:28px;margin-bottom:22px}.client h2,.section-title{margin:0 0 6px;color:#263f34;font-size:10pt}.client p{margin:1px 0}.client .facts{display:grid;gap:4px}.client .facts div{display:grid;grid-template-columns:100px 1fr;gap:8px}.client dt{color:#5b655e}.client dd{margin:0}table{width:100%;border-collapse:collapse;font-size:9pt;margin:16px 0}thead{display:table-header-group}tr{break-inside:avoid}th,td{padding:8px 7px;border-bottom:1px solid #dfe4df;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{color:#5b655e;font-size:8pt;text-transform:uppercase;letter-spacing:.03em}th:nth-child(n+2),td:nth-child(n+2){text-align:right}.package-details-row td{text-align:left!important}.package-details-row ul{margin:5px 0 0;padding-left:18px}.package-details-row p{margin:5px 0 0;color:#5b655e}.totals{display:grid;gap:5px;width:min(310px,100%);margin:0 0 22px auto}.totals div{display:flex;justify-content:space-between;gap:16px}.totals dt{color:#5b655e}.totals dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}.totals .total{padding-top:7px;border-top:1px solid #bcc7bf;color:#263f34;font-size:12pt;font-weight:700}.payment{margin-top:20px;padding-top:12px;border-top:1px solid #dfe4df}.payment p{margin:2px 0}.notes{margin-top:16px;white-space:pre-wrap}.signatory{margin:36px 0 0 auto;display:grid;gap:3px;width:220px;min-height:85px}.signatory small{color:#5b655e}.signature-mark{display:block;width:200px;height:50px;object-fit:contain;object-position:left center}.footer{font:8px Arial;width:100%;text-align:right;padding-right:15mm;color:#626a64}
  </style></head><body><header>${logoBlock}<div class="invoice-title"><h1>INVOICE</h1><strong>${html(invoice.invoice_number)}</strong></div></header><main><section class="client"><div><h2>BILLED TO</h2><p><strong>${html(client.brand_name ?? client.client_name ?? "Client")}</strong></p>${client.contact_person ? `<p>${html(client.contact_person)}</p>` : ""}${client.address ? `<p>${html(client.address)}</p>` : ""}${client.email ? `<p>${html(client.email)}</p>` : ""}${client.phone ? `<p>${html(client.phone)}</p>` : ""}</div><dl class="facts">${optional("Invoice date",date(invoice.invoice_date))}${optional("Due date",date(invoice.due_date))}${optional("Service period",invoice.service_period || (invoice.service_period_start||invoice.service_period_end ? `${date(invoice.service_period_start)} – ${date(invoice.service_period_end)}` : ""))}</dl></section><h2 class="section-title">SERVICE DETAILS</h2><table><thead><tr><th>Description</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>${itemRows}</tbody></table><dl class="totals"><div><dt>Subtotal</dt><dd>${html(rupiah(subtotal))}</dd></div><div><dt>Discount</dt><dd>− ${html(rupiah(discount))}</dd></div>${tax>0?`<div><dt>Tax (${html((Number(totals.tax_rate??invoice.tax_rate)*100).toFixed(2))}%)</dt><dd>${html(rupiah(tax))}</dd></div>`:""}<div class="total"><dt>Total</dt><dd>${html(rupiah(total))}</dd></div><div><dt>Paid amount</dt><dd>${html(rupiah(paid))}</dd></div><div><dt>Remaining balance</dt><dd>${html(rupiah(Math.max(0,total-paid)))}</dd></div></dl>${payment.bank_name?`<section class="payment"><h2 class="section-title">PAYMENT INFORMATION</h2><p>${html(payment.bank_name)} · ${html(payment.bank_account_number??"")}</p><p>${html(payment.bank_account_holder??"")}</p>${payment.payment_terms?`<p>${html(payment.payment_terms)}</p>`:""}</section>`:""}${invoice.notes?`<section class="notes"><h2 class="section-title">NOTES</h2>${html(invoice.notes)}</section>`:""}${signatory}</main></body></html>`;
}

async function setReminderFailure(event, error) {
  const failed = event.attempt_count >= 5;
  await supabase.from("task_reminder_events").update({
    status: failed ? "failed" : "pending",
    scheduled_at: failed ? event.scheduled_at : new Date(Date.now() + Math.min(15, 2 ** event.attempt_count) * 60_000).toISOString(),
    locked_until: null,
    last_error: String(error).slice(0, 500),
    updated_at: new Date().toISOString(),
  }).eq("id", event.id).eq("status", "sending");
}

async function googleAccessToken() {
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: workerEnv.GOOGLE_DRIVE_CLIENT_ID, client_secret: workerEnv.GOOGLE_DRIVE_CLIENT_SECRET, refresh_token: driveRefreshToken, grant_type: "refresh_token" }), cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) {
    let code = "";
    try { code = String((await response.json()).error ?? ""); } catch { /* Ignore provider response details. */ }
    throw new Error(googleDriveOAuthFailureCode(code));
  }
  const token = await response.json();
  if (!token.access_token) throw new Error("google_access_token_missing");
  return token.access_token;
}

async function findOrCreateDriveFolder(token, name, parentId) {
  const query = `name = '${String(name).replaceAll("'", "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and '${parentId}' in parents and trashed = false`;
  const params = new URLSearchParams({ q: query, fields: "files(id)", pageSize: "10", supportsAllDrives: "true", includeItemsFromAllDrives: "true" });
  const listed = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!listed.ok) throw new Error("invoice_drive_folder_lookup_failed");
  const result = await listed.json();
  if (result.files?.[0]?.id) return result.files[0].id;
  const created = await fetch("https://www.googleapis.com/drive/v3/files?fields=id", { method: "POST", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", parents: [parentId] }), cache: "no-store" });
  if (!created.ok) throw new Error("invoice_drive_folder_create_failed");
  const folder = await created.json();
  if (!folder.id) throw new Error("invoice_drive_folder_id_missing");
  return folder.id;
}

async function queueReminderInSheets(event, task, member, client) {
  if (!sheetsEnabled) throw new Error("google_sheets_queue_not_configured");
  const token = await googleAccessToken();
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(workerEnv.GOOGLE_SHEETS_SPREADSHEET_ID)}/values`;
  const worksheet = workerEnv.GOOGLE_SHEETS_WORKSHEET || "Reminder Queue";
  const sheetRange = range => encodeURIComponent(`'${worksheet.replaceAll("'", "''")}'!${range}`);
  const headers = { Authorization: `Bearer ${token}` };
  const existing = await fetch(`${base}/${sheetRange("A:A")}?majorDimension=COLUMNS`, { headers, cache: "no-store" });
  if (!existing.ok) throw new Error(`sheets_lookup_http_${existing.status}`);
  const values = await existing.json();
  const ids = values.values?.[0] ?? [];
  const offsetLabel = event.reminder_offset_days === 0 ? "H" : `H-${event.reminder_offset_days}`;
  const due = new Date(`${task.due_date}T00:00:00+07:00`);
  const localDue = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" }).format(due);
  const subject = `[BABE AGENCY] ${offsetLabel} deadline: ${task.title}`;
  const body = ["BABE AGENCY - Task Reminder", `Task: ${task.title}`, `Client: ${client?.brand_name ?? "Agency task"}`, `PIC: ${member.full_name} (${member.email})`, `Deadline: ${localDue} (09.00 WIB)`, `Status: ${task.status.replaceAll("_", " ")}`, `Buka aplikasi BABE AGENCY: ${appUrl}/tasks`].join("\n");
  const existingIndex = ids.findIndex((id,index) => index>0 && id===event.id);
  if (existingIndex>=0) return {subject,body,rowReference:`A${existingIndex+1}:L${existingIndex+1}`};
  const row = [event.id, event.task_id, task.title, member.full_name, member.email, client?.brand_name ?? "", task.due_date, offsetLabel, subject, body, new Date().toISOString(), "Queued"];
  const appended = await fetch(`${base}/${sheetRange("A:L")}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ values: [row] }), cache: "no-store" });
  if (!appended.ok) throw new Error(`sheets_append_http_${appended.status}`);
  const result = await appended.json();
  return {subject,body,rowReference:result.updates?.updatedRange ?? null};
}

async function processReminder(event) {
  try {
    const { data: task, error: taskError } = await supabase.from("tasks")
      .select("id,title,description,status,priority,due_date,reminder_enabled,assigned_to,client_id,archived_at,clients(brand_name)")
      .eq("id", event.task_id).maybeSingle();
    if (taskError) throw new Error("task_lookup_failed");
    if (!task || ["done","cancelled"].includes(task.status) || task.archived_at || !task.reminder_enabled || task.assigned_to !== event.recipient_member_id || task.due_date !== event.due_date_snapshot) {
      await supabase.from("task_reminder_events").update({ status: "cancelled", locked_until: null, last_error: "Task is no longer eligible for reminders." }).eq("id", event.id).eq("status", "sending");
      return;
    }
    const [{ data: member }, { data: preference }] = await Promise.all([
      supabase.from("agency_members").select("email,full_name,is_active").eq("id", event.recipient_member_id).maybeSingle(),
      supabase.from("task_notification_preferences").select("email_enabled").eq("member_id", event.recipient_member_id).maybeSingle(),
    ]);
    if (!member?.is_active || !member.email || preference?.email_enabled === false) {
      await supabase.from("task_reminder_events").update({ status: "skipped", locked_until: null, last_error: "PIC email is unavailable or email reminders are disabled." }).eq("id", event.id).eq("status", "sending");
      return;
    }

    const client = Array.isArray(task.clients) ? task.clients[0] : task.clients;
    const queued = await queueReminderInSheets(event, task, member, client);
    const { error: queueError } = await supabase.from("email_reminder_queue").upsert({
      reminder_id:event.id,recipient_email:member.email,recipient_name:member.full_name,email_subject:queued.subject,email_body:queued.body,
      google_sheets_row_reference:queued.rowReference,idempotency_key:`babe-reminder-${event.id}`,sync_status:"synced",synced_at:new Date().toISOString(),last_error:null,
    },{onConflict:"reminder_id"});
    if(queueError)throw new Error("reminder_queue_log_failed");
    const { error } = await supabase.from("task_reminder_events").update({
      status: "confirmation_required", provider: "google_sheets_zapier", provider_message_id: event.id, locked_until: null, last_error: null,
    }).eq("id", event.id).eq("status", "sending");
    if (error) throw new Error("reminder_delivery_log_failed");
    log("task_reminder_queued", { eventId: event.id });
  } catch (error) {
    await setReminderFailure(event, error instanceof Error ? error.message : "email_send_failed");
    log("task_reminder_failed", { eventId: event.id, reason: error instanceof Error ? error.message : "email_send_failed" });
  }
}

function renderSnapshot(snapshot, version, generatedAt, preparedBy) {
  const client = snapshot.client?.brand_name ?? "BABE AGENCY client";
  const period = snapshot.period ?? {};
  const narrative = snapshot.narrative ?? {};
  const details = snapshot.report_details ?? {};
  const detailsLabels = {
    executive_summary: "Executive summary", activity_summary: "Activity summary", client_activity: "Client activity",
    project_progress: "Project progress", achievements: "Achievements", evaluation: "Evaluation",
    challenges: "Challenges", client_feedback: "Client feedback", recommendations: "Recommendations",
    next_plan: "Next period action plan", kpi_targets: "KPI targets", content_analysis: "Content analysis",
    audience_insights: "Audience insights", campaigns: "Campaign performance", key_insights: "Key insights",
    conclusion: "Conclusion", no_source_reason: "Performance data availability",
  };
  const reportCategory = snapshot.reportType === "social" ? "Laporan media sosial" : "Laporan aktivitas agency dan client";
  const periodType = ({ daily: "Harian", weekly: "Mingguan", monthly: "Bulanan" })[snapshot.period_type] ?? "Bulanan";
  const schedules = snapshot.schedules ?? [];
  const generationDate = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short",
  }).format(new Date(generatedAt ?? snapshot.calculated_at ?? Date.now()));
  const rows = snapshot.items ?? snapshot.contents ?? [];
  const tasks = snapshot.tasks ?? [];
  const metrics = snapshot.metrics ?? {};
  const metricFields = [
    ["Unique contents", metrics.content_count], ["Publications", metrics.publication_count], ["Reach", metrics.reach],
    ["Impressions", metrics.impressions], ["Views", metrics.views], ["Interactions", metrics.interactions],
    ["Engagement rate by reach", metrics.engagement_rate_by_reach == null ? "N/A" : `${metrics.engagement_rate_by_reach}%`],
  ].filter(([, value]) => value !== undefined);
  const kpiRows = [
    ["Reach", metrics.reach, details.target_reach],
    ["Impressions", metrics.impressions, details.target_impressions],
    ["Views", metrics.views, details.target_views],
    ["Engagement", metrics.interactions, details.target_engagement],
    ["Engagement rate by reach", metrics.engagement_rate_by_reach, details.target_engagement_rate_by_reach],
    ["Follower growth", metrics.follower_growth, details.target_follower_growth],
    ["Profile visits", metrics.profile_visits, details.target_profile_visits],
    ["Link clicks", metrics.link_clicks, details.target_link_clicks],
  ].map(([label, actual, target]) => {
    const targetValue = target == null || target === "" ? null : Number(target);
    const achievement = typeof actual === "number" && targetValue !== null && Number.isFinite(targetValue) && targetValue > 0
      ? actual / targetValue * 100
      : null;
    const status = achievement === null ? actual == null || targetValue !== null ? "Insufficient Data" : "No Target"
      : achievement > 100 ? "Exceeded Target" : achievement === 100 ? "Achieved" : "Below Target";
    return [label, actual == null ? "N/A" : label === "Engagement rate by reach" ? `${actual}%` : actual, targetValue == null ? "No Target" : targetValue, achievement == null ? "N/A" : `${achievement.toFixed(2)}%`, status];
  });
  const listTable = (items, headers, values) => items.length ? `<table><thead><tr>${headers.map(item => `<th>${html(item)}</th>`).join("")}</tr></thead><tbody>${items.map(item => `<tr>${values.map(key => `<td>${html(item[key] ?? "-")}</td>`).join("")}</tr>`).join("")}</tbody></table>` : `<p>No records were selected for this section.</p>`;
  const narrativeBlocks = Object.entries(narrative).map(([label, text]) => text ? `<section><h2>${html(label.replaceAll("_", " "))}</h2><p>${html(text).replaceAll("\n", "<br>")}</p></section>` : "").join("");
  const detailBlocks = Object.entries(details)
    .filter(([key, text]) => key !== "report_title" && key !== "source_reviewed" && typeof text === "string" && text.trim())
    .map(([key, text]) => `<section><h2>${html(detailsLabels[key] ?? key.replaceAll("_", " "))}</h2><p>${html(text).replaceAll("\n", "<br>")}</p></section>`)
    .join("");
  const metricsBlock = metricFields.length ? `<section><h2>Performance summary</h2><div class="metrics">${metricFields.map(([label, value]) => `<div><span>${html(label)}</span><strong>${html(value)}</strong></div>`).join("")}</div><p class="note">Engagement rate by reach = (likes + comments + shares + saves) / reach × 100%. N/A when reach is zero or missing.</p></section>` : "";
  const kpiBlock = snapshot.reportType === "social" ? `<section><h2>KPI target analysis</h2><table><thead><tr><th>Metric</th><th>Current actual</th><th>Manual target</th><th>Achievement</th><th>Status</th></tr></thead><tbody>${kpiRows.map(row => `<tr>${row.map(cell => `<td>${html(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table><p class="note">Previous-period values are unavailable; growth is not calculated.</p></section>` : "";
  const reportRows = rows.length ? listTable(rows, snapshot.reportType === "social" ? ["Content", "Platform", "Published", "Reach", "Impressions", "Views", "Interactions", "ER by reach", "Evaluation"] : ["Content", "Type", "Status", "Created"], snapshot.reportType === "social" ? ["content_title", "platform", "published_at", "reach", "impressions", "views", "interactions", "engagement_rate_by_reach", "evaluation"] : ["title", "content_type", "status", "created_at"]) : "";
  const tasksBlock = tasks.length ? `<section><h2>Agency work</h2>${listTable(tasks, ["Task", "Status", "Priority", "Deadline"], ["title", "status", "priority", "due_date"])}</section>` : "";
  const plannerTasks = snapshot.work_tasks ?? [];
  const plannerTasksBlock = plannerTasks.length ? `<section><h2>Weekly Work Planner</h2>${listTable(plannerTasks, ["Task", "Status", "Priority", "Deadline"], ["title", "status", "priority", "due_date"])}</section>` : "";
  const schedulesBlock = schedules.length ? `<section><h2>Publications and schedule</h2>${listTable(schedules, ["Platform", "Status", "Scheduled", "Published"], ["platform", "status", "scheduled_at", "published_at"])}</section>` : "";
  const projects = snapshot.projects ?? [];
  const projectsBlock = projects.length ? `<section><h2>Project progress</h2><table><thead><tr><th>Project</th><th>Objective</th><th>Period</th><th>Deliverables</th><th>Progress/status</th></tr></thead><tbody>${projects.map(project => `<tr><td>${html(project.name)}<br>${html(project.description)}</td><td>${html(project.objective || "Belum tersedia")}</td><td>${html(project.starts_on || "-")} – ${html(project.ends_on || "-")}</td><td>${html(project.deliverables || "Belum tersedia")}</td><td>Belum tersedia pada sumber proyek</td></tr>`).join("")}</tbody></table></section>` : "";
  const contentBlock = reportRows ? `<section><h2>${snapshot.reportType === "social" ? "Selected publication snapshots" : "Content produced during the period"}</h2>${reportRows}</section>` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page{size:A4;margin:18mm 16mm 20mm}*{box-sizing:border-box}body{font:10pt/1.5 Arial,Helvetica,sans-serif;color:#262a27;margin:0}header{border-bottom:2px solid #315f4d;padding-bottom:12px;margin-bottom:22px}header strong{font-size:11pt;letter-spacing:.04em;color:#263f34}header small{display:block;margin-top:4px;color:#626a64;font-size:8pt}h1{font-size:22pt;line-height:1.2;margin:0 0 6px;color:#263f34}h2{font-size:13pt;margin:18px 0 8px;color:#263f34;break-after:avoid}p{margin:5px 0 10px}dl{display:grid;grid-template-columns:90px 1fr;gap:3px 10px;margin:12px 0}dt{font-weight:700;color:#626a64}dd{margin:0}table{width:100%;border-collapse:collapse;font-size:8.5pt}thead{display:table-header-group}tr{break-inside:avoid}th,td{border-bottom:1px solid #dfe4df;padding:7px 6px;vertical-align:top;text-align:left;overflow-wrap:anywhere}th{color:#626a64;font-size:8pt}section{break-inside:auto}.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.metrics div{border:1px solid #dfe4df;border-radius:5px;padding:8px}.metrics span,.metrics strong{display:block}.metrics span{color:#626a64;font-size:8pt;text-transform:capitalize}.metrics strong{font-size:12pt;margin-top:4px}.note{font-size:8pt;color:#626a64}.footer{font-size:8pt;color:#626a64;width:100%;text-align:right}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  </style></head><body><header><strong>BABE AGENCY</strong><small>CONTENT STUDIO · CLIENT REPORTING</small></header><main><h1>${html(details.report_title || `${reportCategory} · ${periodType}`)}</h1><p><strong>${html(client)}</strong></p><dl><dt>Report category</dt><dd>${html(reportCategory)}</dd><dt>Period type</dt><dd>${html(periodType)}</dd><dt>Start date</dt><dd>${html(period.start ?? "")}</dd><dt>End date</dt><dd>${html(period.end ?? "")}</dd><dt>Client</dt><dd>${html(client)}</dd><dt>Generated</dt><dd>${html(generationDate)}</dd><dt>Prepared by</dt><dd>${html(preparedBy)}</dd>${snapshot.platform ? `<dt>Platform</dt><dd>${html(snapshot.platform)}</dd>` : ""}${snapshot.account_label ? `<dt>Account</dt><dd>${html(snapshot.account_label)}</dd>` : ""}<dt>Version</dt><dd>${html(version)}</dd></dl>${metricsBlock}${kpiBlock}${narrativeBlocks}${detailBlocks}${contentBlock}${tasksBlock}${plannerTasksBlock}${schedulesBlock}${projectsBlock}<p class="note">Source data and measurements are frozen for this version.</p></main></body></html>`;
}

async function processPdfJob(job) {
  let browser;
  try {
    if (!workerEnv.CHROMIUM_EXECUTABLE_PATH) throw new Error("CHROMIUM_EXECUTABLE_PATH is not configured for the PDF worker.");
    const isInvoice = job.report_type === "invoice";
    const isMonthly = job.report_type === "monthly";
    let pageHtml, versionId;
    if (isInvoice) {
      versionId = job.invoice_id;
      const { data: revision, error: revisionError } = await supabase.from("invoice_revisions").select("snapshot").eq("invoice_id",job.invoice_id).order("version",{ascending:false}).limit(1).maybeSingle();
      if (revisionError || !revision?.snapshot?.invoice) throw new Error("invoice_issue_snapshot_lookup_failed");
      const invoice = revision.snapshot.invoice;
      const items = revision.snapshot.items;
      if (!invoice.agency_snapshot || !invoice.client_snapshot || !invoice.totals_snapshot) throw new Error("invoice_snapshot_missing");
      pageHtml = invoiceHtml(invoice, Array.isArray(items)?items:[]);
    } else {
      versionId = isMonthly ? job.monthly_report_version_id : job.social_report_version_id;
      const table = isMonthly ? "monthly_report_versions" : "social_report_versions";
      const fk = isMonthly ? "monthly_report_id" : "social_report_id";
      const { data: version, error } = await supabase.from(table).select(`id,version_number,snapshot_data,${fk},finalized_by,finalized_at`).eq("id", versionId).maybeSingle();
      if (error || !version) throw new Error("report_version_lookup_failed");
      const { data: preparer, error: preparerError } = await supabase.from("agency_members").select("full_name").eq("id", version.finalized_by).maybeSingle();
      if (preparerError || !preparer) throw new Error("report_preparer_lookup_failed");
      pageHtml = renderSnapshot(version.snapshot_data, `v${version.version_number}`, version.finalized_at, preparer.full_name);
    }
    browser = await chromium.launch({ headless: true, executablePath: workerEnv.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
    const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
    await page.setContent(pageHtml, { waitUntil: "networkidle" });
    const pdf = await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: "<div class='footer' style='font:8px Arial;width:100%;text-align:right;padding-right:16mm;color:#626a64'>BABE AGENCY · Page <span class='pageNumber'></span> of <span class='totalPages'></span></div>", margin: { top: "18mm", right: "16mm", bottom: "20mm", left: "16mm" } });
    await browser.close();
    browser = undefined;
    if (pdf.length < 500 || pdf.subarray(0, 5).toString() !== "%PDF-") throw new Error("rendered_pdf_validation_failed");
    const filePath = isInvoice ? `invoice/${job.invoice_id}.pdf` : `${job.report_type}/${versionId}.pdf`;
    let driveWarning = null;
    const category = reportPdfDriveCategory(job.report_type);
    await uploadReportPdfThenComplete({
      uploadToStorage: async () => {
        const { error: uploadError } = await supabase.storage.from("agency-reports").upload(filePath, pdf, { contentType: "application/pdf", upsert: true });
        if (uploadError) throw new Error("report_pdf_upload_failed");
      },
      driveEnabled,
      syncDrive: async () => {
        let clientId = null;
        let clientName = "Agency";
        let displayName = "";
        let description = "";
        let appProperties = { babePdfJobId: job.id };
        if (isInvoice) {
          const { data: invoice, error: invoiceError } = await supabase.from("invoices").select("id,invoice_number,client_id,client_snapshot").eq("id", job.invoice_id).single();
          if (invoiceError || !invoice) throw new Error("invoice_drive_source_lookup_failed");
          clientId = invoice.client_id;
          clientName = invoice.client_snapshot?.brand_name || invoice.client_snapshot?.client_name || "Client";
          displayName = `${invoice.invoice_number}.pdf`;
          description = "Generated invoice PDF";
          appProperties = { babePdfJobId: job.id, babeInvoiceId: invoice.id };
        } else {
          const reportType = isMonthly ? "monthly" : "social";
          const versionTable = isMonthly ? "monthly_report_versions" : "social_report_versions";
          const reportForeignKey = isMonthly ? "monthly_report_id" : "social_report_id";
          const reportTable = isMonthly ? "monthly_reports" : "social_reports";
          const { data: version } = await supabase.from(versionTable).select(`id,version_number,${reportForeignKey}`).eq("id", versionId).single();
          if (!version) throw new Error("report_drive_source_lookup_failed");
          const { data: report } = await supabase.from(reportTable).select("client_id,platform,period_start,period_end").eq("id", version[reportForeignKey]).single();
          if (!report) throw new Error("report_drive_source_lookup_failed");
          clientId = report.client_id;
          const { data: client } = await supabase.from("clients").select("brand_name").eq("id", clientId).maybeSingle();
          clientName = client?.brand_name || "Client";
          const label = reportType === "monthly" ? "Monthly Report" : `${String(report.platform || "Social")} Report`;
          displayName = `${label} ${report.period_start}_${report.period_end} v${version.version_number}.pdf`;
          description = `Finalized ${reportType} report PDF, version ${version.version_number}`;
          appProperties = { babePdfJobId: job.id, babeReportType: reportType, babeReportVersionId: version.id };
        }
        const token = await googleAccessToken();
        let folderId = await resolveReportPdfDriveFolder({
          supabase,
          category,
          token,
          rootFolderId: process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID,
          findOrCreateDriveFolder,
        });
        if (clientId) folderId = await findOrCreateDriveFolder(token, `${clientName} (${clientId.slice(0, 8)})`, folderId);
        const fileMetadata = { name: displayName, description, mimeType: "application/pdf", appProperties };
        const file = await uploadReportPdfToDrive({
          token,
          jobId: job.id,
          folderId,
          fileMetadata,
          pdf,
        });
        const { error: docError } = await supabase.from("agency_documents").upsert({ name: file.name || displayName, category_id: category, client_id: clientId, invoice_id: isInvoice ? job.invoice_id : null, report_pdf_job_id: isInvoice ? null : job.id, description, drive_file_id: file.id, drive_folder_id: folderId, web_view_link: file.webViewLink ?? null, mime_type: file.mimeType || "application/pdf", size_bytes: Number(file.size || pdf.length), uploaded_by: job.created_by, storage_provider: "google_drive" }, { onConflict: "drive_file_id" });
        if (docError) {
          await supabase.from("agency_document_upload_orphans").upsert({ drive_file_id: file.id, drive_folder_id: folderId, file_name: displayName, category_id: category, uploaded_by: job.created_by, metadata_error: docError.message.slice(0, 500) }, { onConflict: "drive_file_id" });
          throw new Error("drive_pdf_metadata_failed");
        }
        if (isInvoice) await saveInvoicePdfDriveFileId(supabase, job.invoice_id, file.id);
      },
      completeJob: async (driveError) => {
        if (driveError) {
          const code = driveError instanceof Error ? driveError.message : "drive_sync_failed";
          log("report_pdf_drive_sync_failed", { jobId: job.id, category, errorCode: code });
          driveWarning = code === "google_drive_reauth_required"
            ? "Google Drive authorization expired. Run npm run drive:authorize and complete consent; the private PDF copy is still available."
            : code === "google_drive_oauth_client_invalid"
              ? "Google Drive OAuth client settings are invalid; check the server environment and Google Cloud OAuth client. The private PDF copy is still available."
              : "Google Drive could not confirm a PDF copy; the private PDF remains available in application storage.";
        }
        await completeReportPdfJob({ supabase, jobId: job.id, filePath, driveWarning });
        log("report_pdf_completed", { jobId: job.id, reportType: job.report_type, versionId, bytes: pdf.length, driveWarning });
      },
    });
  } catch (error) {
    if (browser) await browser.close().catch(() => undefined);
    const final = job.attempt_count >= 3;
    const errorCode = safeWorkerErrorCode(error, "report_pdf_failed");
    const { error: retryStatusError } = await supabase.from("report_pdf_jobs").update({ status: final ? "failed" : "queued", next_attempt_at: new Date(Date.now() + Math.min(5, 2 ** job.attempt_count) * 60_000).toISOString(), locked_until: null, last_error: errorCode, updated_at: new Date().toISOString() }).eq("id", job.id).eq("status", "processing");
    if (retryStatusError) {
      log("report_pdf_retry_status_update_failed", { jobId: job.id, errorCode: safeWorkerErrorCode(retryStatusError, "report_pdf_retry_status_update_failed") });
    } else {
      log("report_pdf_failed", { jobId: job.id, attempt: job.attempt_count, errorCode });
    }
  }
}

async function processFinanceReportExport(job) {
  let browser;
  try {
    const output = generateFinanceReportExport(job);
    let file;
    if (job.file_format === "pdf") {
      if (!workerEnv.CHROMIUM_EXECUTABLE_PATH) throw new Error("finance_report_pdf_worker_disabled");
      browser = await chromium.launch({ headless: true, executablePath: workerEnv.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
      const page = await browser.newPage({ viewport: { width: 1123, height: 794 } });
      await page.setContent(output.html, { waitUntil: "networkidle" });
      file = await page.pdf({
        format: "A4",
        landscape: true,
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: true,
        headerTemplate: "<span></span>",
        footerTemplate: "<div style='font:8px Arial;width:100%;text-align:right;padding-right:15mm;color:#737b75'>BABE AGENCY · <span class='pageNumber'></span> / <span class='totalPages'></span></div>",
        margin: { top: "15mm", right: "15mm", bottom: "18mm", left: "15mm" },
      });
      await browser.close();
      browser = undefined;
      if (file.length < 500 || file.subarray(0, 5).toString() !== "%PDF-") {
        throw new Error("finance_report_pdf_validation_failed");
      }
    } else {
      file = output.buffer;
      if (!file?.length || (job.file_format === "xlsx" && file.subarray(0, 2).toString() !== "PK")) {
        throw new Error("finance_report_export_validation_failed");
      }
    }

    const filePath = `${job.created_by}/${job.report_id}/${job.version_id}/${job.id}.${output.extension}`;
    const { error: uploadError } = await supabase.storage
      .from("finance-report-exports")
      .upload(filePath, file, { contentType: output.contentType, upsert: true });
    if (uploadError) throw new Error("finance_report_export_storage_failed");

    const { error: completeError } = await supabase.from("finance_report_exports").update({
      status: "completed",
      file_path: filePath,
      file_size: file.length,
      locked_until: null,
      last_error: null,
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("id", job.id).eq("status", "processing");
    if (completeError) throw new Error("finance_report_export_status_update_failed");
    log("finance_report_export_completed", {
      exportId: job.id,
      format: job.file_format,
      reportNumber: job.report_number,
      version: job.version_number,
      bytes: file.length,
    });
  } catch (error) {
    if (browser) await browser.close().catch(() => undefined);
    const reason = error instanceof Error ? error.message : "finance_report_export_failed";
    const final = job.attempt_count >= 3;
    const { error: updateError } = await supabase.from("finance_report_exports").update({
      status: final ? "failed" : "queued",
      locked_until: null,
      last_error: reason.slice(0, 500),
      updated_at: new Date().toISOString(),
    }).eq("id", job.id).eq("status", "processing");
    if (updateError) log("finance_report_export_status_update_failed", { exportId: job.id, code: updateError.code });
    log("finance_report_export_failed", { exportId: job.id, attempt: job.attempt_count, reason });
  }
}

async function drain() {
  const { data: scheduledAnnouncements, error: scheduleError } = await supabase.rpc("publish_due_leader_announcements", { p_limit: 50 });
  if (scheduleError) {
    if (!leaderAnnouncementSchedulerWarningLogged) {
      log("leader_announcement_scheduler_unavailable", { code: scheduleError.code });
      leaderAnnouncementSchedulerWarningLogged = true;
    }
  } else {
    leaderAnnouncementSchedulerWarningLogged = false;
    if (scheduledAnnouncements) log("leader_announcements_published", { count: scheduledAnnouncements });
  }
  await processWebPushBatch();
  if (sheetsEnabled) {
    const { data: events, error } = await supabase.rpc("claim_due_task_reminders", { p_batch_size: 20 });
    if (error) log("reminder_queue_read_failed", { code: error.code });
    for (const event of events ?? []) await processReminder(event);
  }
  if (workerEnv.CHROMIUM_EXECUTABLE_PATH) {
    const { data: jobs, error } = await supabase.rpc("claim_report_pdf_jobs", { p_batch_size: 2 });
    if (error) log("report_queue_read_failed", { code: error.code });
    for (const job of jobs ?? []) await processPdfJob(job);
  }
  const { data: financeExports, error: financeExportError } = await supabase.rpc("claim_finance_report_export_jobs", {
    p_batch_size: 2,
    p_include_pdf: Boolean(workerEnv.CHROMIUM_EXECUTABLE_PATH),
  });
  if (financeExportError) log("finance_report_export_queue_read_failed", { code: financeExportError.code });
  for (const exportJob of financeExports ?? []) await processFinanceReportExport(exportJob);
}

log("worker_started", { environment: workerEnvironment, projectRef, sheetsQueueEnabled: sheetsEnabled, pdfEnabled: Boolean(workerEnv.CHROMIUM_EXECUTABLE_PATH), invoiceDriveEnabled: driveEnabled, pushQueueEnabled: pushEnabled, pollIntervalMs });
if (!sheetsEnabled) log("reminder_queue_disabled", { reason: "Configure Google Sheets and server-side Google OAuth credentials." });
if (!workerEnv.CHROMIUM_EXECUTABLE_PATH) log("pdf_worker_disabled", { reason: "Install Chromium on the worker host and set CHROMIUM_EXECUTABLE_PATH." });

let stopped = false;
process.on("SIGINT", () => { stopped = true; });
process.on("SIGTERM", () => { stopped = true; });
while (!stopped) {
  try { await drain(); } catch (error) { log("worker_iteration_failed", { reason: error instanceof Error ? error.message : "unknown" }); }
  if (!stopped) await new Promise(resolve => setTimeout(resolve, pollIntervalMs));
}
log("worker_stopped");
