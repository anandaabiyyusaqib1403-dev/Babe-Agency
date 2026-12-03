"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus } from "lucide-react";
import {
  type BrandAssetType,
  type ClientBrandAsset,
} from "@/lib/client-brand-profile";
import BrandAssetUploadCard from "./BrandAssetUploadCard";

type LegacyAsset = { id: string; name: string };
type Props = {
  clientId: string;
  assets: ClientBrandAsset[];
  legacyLogo: LegacyAsset | null;
  legacyCover: LegacyAsset | null;
};

const slots: { type: Exclude<BrandAssetType, "additional">; title: string; description: string }[] = [
  { type: "primary_logo", title: "Primary logo", description: "Logo utama brand. JPG, PNG, atau WebP." },
  { type: "secondary_logo", title: "Secondary logo", description: "Alternatif horizontal, vertikal, atau ikon." },
  { type: "monochrome_logo", title: "Monochrome logo", description: "Versi satu warna untuk kebutuhan khusus." },
  { type: "favicon", title: "Favicon", description: "Ikon kecil untuk website dan digital presence." },
  { type: "cover", title: "Brand cover", description: "Cover portfolio atau banner brand." },
  { type: "profile_image", title: "Profile image", description: "Foto profil resmi bisnis atau pemilik." },
];

export default function BrandAssetsManager({
  clientId,
  assets: initialAssets,
  legacyLogo,
  legacyCover,
}: Props) {
  const router = useRouter();
  const [assets, setAssets] = useState(initialAssets);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"success" | "warning">("success");

  useEffect(() => {
    setAssets(initialAssets);
  }, [initialAssets]);

  function uploaded(asset: ClientBrandAsset, warning?: string) {
    setAssets(previous => [
      ...previous.filter(existing => existing.id !== asset.id
        && !(asset.asset_type !== "additional" && existing.asset_type === asset.asset_type)),
      asset,
    ]);
    setMessage(warning || "Aset brand berhasil disimpan.");
    setMessageType(warning ? "warning" : "success");
    router.refresh();
  }

  function removed(assetId: string) {
    setAssets(previous => previous.filter(asset => asset.id !== assetId));
    setMessage("Aset brand berhasil dihapus. File logo atau cover Google Drive lama tetap tersedia.");
    setMessageType("success");
    router.refresh();
  }

  return (
    <section className="brand-section" aria-labelledby="brand-assets-title">
      <div className="brand-section-header">
        <span className="brand-section-icon"><ImagePlus size={18} aria-hidden="true" /></span>
        <div>
          <span className="brand-section-number">BRAND ASSETS</span>
          <h3 id="brand-assets-title">Logo dan aset visual</h3>
          <p>File baru tersimpan privat di library agency. Maksimal 5 MB per file.</p>
        </div>
      </div>

      <div className="brand-asset-grid">
        {slots.map(slot => (
          <BrandAssetUploadCard
            key={slot.type}
            clientId={clientId}
            assetType={slot.type}
            title={slot.title}
            description={slot.description}
            asset={assets.find(asset => asset.asset_type === slot.type)}
            legacyAsset={slot.type === "primary_logo" ? legacyLogo : slot.type === "cover" ? legacyCover : null}
            onUploaded={uploaded}
            onRemoved={removed}
          />
        ))}
        {assets.filter(asset => asset.asset_type === "additional").map((asset, index) => (
          <BrandAssetUploadCard
            key={asset.id}
            clientId={clientId}
            assetType="additional"
            title={`Aset tambahan ${index + 1}`}
            description="Aset visual pendukung untuk brand."
            asset={asset}
            onUploaded={uploaded}
            onRemoved={removed}
          />
        ))}
        <BrandAssetUploadCard
          key="add-additional"
          clientId={clientId}
          assetType="additional"
          title="Tambah aset lainnya"
          description="Unggah moodboard, ikon, atau aset pendukung."
          onUploaded={uploaded}
          onRemoved={removed}
        />
      </div>
      <p className="brand-asset-note">Format yang didukung JPG, PNG, dan WebP. File Google Drive lama dipertahankan sebagai fallback dan tidak dihapus saat upload baru.</p>
      {message && <p className={`brand-feedback ${messageType}`} role="status">{message}</p>}
    </section>
  );
}
