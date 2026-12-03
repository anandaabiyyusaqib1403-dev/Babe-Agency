"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { canManageOperationalArchives } from "@/lib/workspace-permissions";

const assetCategorySchema = z.enum([
  "photography",
  "videography",
  "graphic_design",
  "production_assets",
  "social_media_content",
  "campaign_assets",
  "branding_assets",
  "other_files",
]);

export async function updateAssetCategoryAction(documentId: string, form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const category = assetCategorySchema.safeParse(form.get("asset_category"));
  if (!z.string().uuid().safeParse(documentId).success || !category.success) {
    redirect(`/documents/${encodeURIComponent(documentId)}?error=${encodeURIComponent("Choose a valid asset category.")}`);
  }
  const { error } = await ctx.supabase.rpc("update_agency_document_asset_category", {
    p_document_id: documentId,
    p_asset_category: category.data,
  });
  if (error) {
    redirect(`/documents/${documentId}?error=${encodeURIComponent("Asset category could not be updated. Apply the latest Asset Library migration.")}`);
  }
  revalidatePath("/assets");
  revalidatePath(`/documents/${documentId}`);
  redirect(`/documents/${documentId}?result=asset-category-updated`);
}

export async function archiveAssetAction(documentId: string) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  if (!z.string().uuid().safeParse(documentId).success) redirect("/assets?error=Asset%20not%20found.");
  if (!await canManageOperationalArchives(ctx.supabase)) redirect("/assets?error=Only%20an%20owner%20or%20admin%20with%20the%20archive%20capability%20can%20archive%20assets.");
  const { error } = await ctx.supabase.rpc("set_agency_document_archive", { p_document_id: documentId, p_archived: true });
  if (error) redirect(`/assets?error=${encodeURIComponent("Asset could not be archived.")}`);
  revalidatePath("/assets");
  revalidatePath("/documents");
  redirect("/assets?result=asset-archived");
}

export async function restoreAssetAction(documentId: string) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  if (!z.string().uuid().safeParse(documentId).success) redirect("/assets?scope=archived&error=Asset%20not%20found.");
  if (!await canManageOperationalArchives(ctx.supabase)) redirect("/assets?scope=archived&error=Only%20an%20owner%20or%20admin%20with%20the%20archive%20capability%20can%20restore%20assets.");
  const { error } = await ctx.supabase.rpc("set_agency_document_archive", { p_document_id: documentId, p_archived: false });
  if (error) redirect(`/assets?scope=archived&error=${encodeURIComponent("Asset could not be restored.")}`);
  revalidatePath("/assets");
  revalidatePath("/documents");
  redirect("/assets?scope=archived&result=asset-restored");
}
