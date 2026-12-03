"use client";

import {
  type ClientBrandStrategyData,
  type ClientBrandStrategyReference,
} from "@/lib/client-brand-strategy";
import { Field, ReferenceManager, Section } from "./ClientBrandStrategyParts";
import styles from "./ClientBrandStrategy.module.css";

export function ClientBrandStrategyFields({
  form,
  onUpdate,
}: {
  form: ClientBrandStrategyData;
  onUpdate: (field: keyof ClientBrandStrategyData, value: string | ClientBrandStrategyReference[]) => void;
}) {
  return (
    <>
      <Section title="Pelanggan" description="Siapa yang biasanya membeli, apa yang mereka butuhkan, dan bagaimana kebiasaan mereka?">
        <div className={styles.grid}>
          <Field label="Target pelanggan" required value={form.targetAudience} onChange={value => onUpdate("targetAudience", value)} placeholder="Contoh: keluarga muda, pemilik usaha kecil, atau pekerja kantoran." />
          <Field label="Profil pelanggan" required value={form.customerProfile} onChange={value => onUpdate("customerProfile", value)} placeholder="Ceritakan kebiasaan, lokasi, atau situasi mereka." />
          <Field label="Kebutuhan utama" required value={form.customerNeeds} onChange={value => onUpdate("customerNeeds", value)} placeholder="Apa yang mereka cari saat memilih produk atau layanan ini?" />
          <Field label="Keluhan atau kendala" value={form.customerPainPoints} onChange={value => onUpdate("customerPainPoints", value)} placeholder="Apa yang biasanya terasa sulit atau merepotkan?" />
          <Field label="Cara membeli" value={form.purchaseBehavior} onChange={value => onUpdate("purchaseBehavior", value)} placeholder="Biasanya membeli lewat mana dan seberapa sering?" />
          <Field label="Alasan memilih" value={form.purchaseMotivation} onChange={value => onUpdate("purchaseMotivation", value)} placeholder="Apa yang membuat mereka memilih atau kembali membeli?" />
        </div>
      </Section>

      <Section title="Posisi brand" description="Apa yang ingin diingat orang, dan apa alasan mereka memilih brand ini?">
        <div className={styles.grid}>
          <Field label="Karakter brand" required value={form.brandPersonality} onChange={value => onUpdate("brandPersonality", value)} placeholder="Tulis beberapa sifat yang paling menggambarkannya." />
          <Field label="Kesan yang ingin dibangun" required value={form.brandPositioning} onChange={value => onUpdate("brandPositioning", value)} placeholder="Saat orang mendengar nama brand ini, apa yang ingin mereka ingat?" />
          <Field label="Posisi di pasar" required value={form.marketPosition} onChange={value => onUpdate("marketPosition", value)} placeholder="Berada di kisaran harga atau kualitas seperti apa?" />
          <Field label="Pembeda dari brand lain" value={form.competitiveDifferentiation} onChange={value => onUpdate("competitiveDifferentiation", value)} placeholder="Apa yang dilakukan dengan cara berbeda?" />
          <Field label="Keunggulan utama (USP)" value={form.uniqueSellingPoint} onChange={value => onUpdate("uniqueSellingPoint", value)} placeholder="Manfaat apa yang paling kuat untuk ditawarkan?" full />
        </div>
      </Section>

      <Section title="Cara brand berbicara" description="Acuan supaya caption, desain, dan materi promosi terasa berasal dari brand yang sama.">
        <div className={styles.grid}>
          <Field label="Pilihan kata" required value={form.brandLanguage} onChange={value => onUpdate("brandLanguage", value)} placeholder="Kata yang cocok digunakan, dan kata yang sebaiknya dihindari." />
          <Field label="Cara menyampaikan pesan" required value={form.communicationStyle} onChange={value => onUpdate("communicationStyle", value)} placeholder="Misalnya: langsung, akrab, edukatif, atau bercerita." />
          <Field label="Nuansa komunikasi" value={form.toneOfVoice} onChange={value => onUpdate("toneOfVoice", value)} placeholder="Misalnya: hangat, berani, santai, atau tenang." />
          <Field label="Pesan utama" value={form.keyMessaging} onChange={value => onUpdate("keyMessaging", value)} placeholder="Hal terpenting yang perlu diingat pelanggan." />
          <Field label="Arah visual" required value={form.visualDirection} onChange={value => onUpdate("visualDirection", value)} placeholder="Ceritakan warna, pencahayaan, komposisi, dan gaya foto yang sesuai." full rows={5} />
        </div>
      </Section>

      <Section title="Contoh dan pembanding" description="Simpan brand pembanding dan contoh visual yang bisa jadi bahan diskusi tim.">
        <ReferenceManager title="Analisis kompetitor" description="Brand lain yang relevan untuk dibandingkan." items={form.competitorReferences} onChange={items => onUpdate("competitorReferences", items)} type="competitor" />
        <div className={styles.divider} />
        <ReferenceManager title="Referensi visual" description="Referensi desain, fotografi, campaign, atau moodboard." items={form.visualReferences} onChange={items => onUpdate("visualReferences", items)} type="visual" />
      </Section>

      <Section title="Catatan untuk tim" description="Arahan khusus yang belum tercakup di bagian lain.">
        <div className={styles.grid}>
          <Field label="Catatan internal" value={form.strategyNotes} onChange={value => onUpdate("strategyNotes", value)} placeholder="Misalnya: batasan desain, kebiasaan client, atau hal yang perlu dicek sebelum konten terbit." full rows={5} />
        </div>
      </Section>
    </>
  );
}
