import "server-only";
import { createCipheriv, createECDH, createHmac, createPrivateKey, createSign, randomBytes } from "node:crypto";

const encoder = new TextEncoder();
const b64url = (value: Buffer | Uint8Array) => Buffer.from(value).toString("base64url");
const fromB64url = (value: string) => Buffer.from(value, "base64url");

function vapidJwt(audience: string, subject: string, privateKey: string, publicKey: string) {
  const header = b64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = b64url(Buffer.from(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 3600, sub: subject })));
  const unsigned = `${header}.${payload}`;
  const key = createPrivateKey({ key: Buffer.concat([Buffer.from("30310201010420", "hex"), fromB64url(privateKey), Buffer.from("a00a06082a8648ce3d030107", "hex")]), format: "der", type: "sec1" });
  const der = createSign("SHA256").update(unsigned).sign({ key, dsaEncoding: "ieee-p1363" });
  return { token: `${unsigned}.${b64url(der)}`, publicKey };
}

function hkdf(salt: Buffer, ikm: Buffer, info: Buffer, length: number) {
  const prk = createHmac("sha256", salt).update(ikm).digest();
  let output = Buffer.alloc(0), previous = Buffer.alloc(0), counter = 1;
  while (output.length < length) {
    previous = createHmac("sha256", prk).update(Buffer.concat([previous, info, Buffer.from([counter++])])).digest();
    output = Buffer.concat([output, previous]);
  }
  return output.subarray(0, length);
}

function encrypt(payload: Buffer, p256dh: string, auth: string) {
  const clientPublic = fromB64url(p256dh);
  const clientAuth = fromB64url(auth);
  if (clientPublic.length !== 65 || clientAuth.length !== 16) throw new Error("invalid_push_subscription_keys");
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
  const shared = ecdh.computeSecret(clientPublic);
  const authPrk = createHmac("sha256", clientAuth).update(shared).digest();
  const keyInfo = Buffer.concat([encoder.encode("WebPush: info\0"), clientPublic, ecdh.getPublicKey()]);
  const ikm = createHmac("sha256", authPrk).update(Buffer.concat([keyInfo, Buffer.from([1])])).digest();
  const salt = randomBytes(16);
  const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  const keyLength = Buffer.from([ecdh.getPublicKey().length]);
  return Buffer.concat([salt, rs, keyLength, ecdh.getPublicKey(), encrypted]);
}

export async function sendWebPush(
  subscription: { endpoint: string; p256dh: string; auth: string },
  payload: object,
  urgency: "high" | "normal" | "low" = "normal",
) {
  const publicKey = process.env.WEB_PUSH_VAPID_PUBLIC_KEY;
  const privateKey = process.env.WEB_PUSH_VAPID_PRIVATE_KEY;
  const subject = process.env.WEB_PUSH_SUBJECT;
  if (!publicKey || !privateKey || !subject) throw new Error("web_push_vapid_configuration_required");
  if (process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY && process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY !== publicKey) throw new Error("vapid_public_key_mismatch");
  const publicBytes = fromB64url(publicKey);
  const privateBytes = fromB64url(privateKey);
  if (publicBytes.length !== 65 || publicBytes[0] !== 4 || privateBytes.length !== 32) throw new Error("invalid_vapid_key_length");
  const keyAgreement = createECDH("prime256v1");
  try { keyAgreement.setPrivateKey(privateBytes); } catch { throw new Error("invalid_vapid_private_key"); }
  if (!keyAgreement.getPublicKey().equals(publicBytes)) throw new Error("vapid_key_pair_mismatch");
  const validSubject = subject.startsWith("mailto:")
    ? /^mailto:\S+@\S+\.\S+$/.test(subject)
    : (() => { try { return new URL(subject).protocol === "https:"; } catch { return false; } })();
  if (!validSubject) throw new Error("invalid_vapid_subject");
  const endpoint = new URL(subscription.endpoint);
  if (endpoint.protocol !== "https:") throw new Error("invalid_push_endpoint");
  const host = endpoint.hostname.toLowerCase();
  const allowed = host === "fcm.googleapis.com" || host === "web.push.apple.com" || host.endsWith(".push.services.mozilla.com") || host.endsWith(".notify.windows.com") || host.endsWith(".push.apple.com");
  if (!allowed) throw new Error("unsupported_push_service_host");
  const { token } = vapidJwt(endpoint.origin, subject, privateKey, publicKey);
  return fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `vapid t=${token}, k=${publicKey}`,
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      "TTL": "86400",
      "Urgency": urgency,
    },
    body: encrypt(Buffer.from(JSON.stringify(payload)), subscription.p256dh, subscription.auth),
    signal: AbortSignal.timeout(10000),
  });
}
