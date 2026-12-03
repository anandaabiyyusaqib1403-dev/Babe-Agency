"use server";

import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getActiveWorkspaceContext } from '@/lib/workspace-access';
import { canManageOperationalArchives } from '@/lib/workspace-permissions';
import { portfolioCategories } from '@/lib/portfolio';
import { clientBrandProfileSchema, type ClientBrandProfileData } from '@/lib/client-brand-profile';

const uuid = z.string().uuid();
const field = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const optionalId = z.union([uuid, z.literal('')]).transform(v => v || null);
const day = z.union([z.iso.date(), z.literal('')]).transform(v => v || null);
const lines = (s: string) => s.split(/\r?\n/).map(v => v.trim()).filter(Boolean);
function fail(clientId: string, message: string): never { redirect(`/clients/${clientId}/portfolio?error=${encodeURIComponent(message)}`); }
async function context(clientId: string) {
  if (!uuid.safeParse(clientId).success) redirect('/clients');
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect('/login');
  const { data, error } = await ctx.supabase.from('clients').select('id').eq('id', clientId).is('deleted_at', null).maybeSingle();
  if (error || !data) redirect('/clients');
  return ctx;
}
function done(clientId: string): never {
  revalidatePath('/clients'); revalidatePath(`/clients/${clientId}/portfolio`, 'layout');
  redirect(`/clients/${clientId}/portfolio?saved=1`);
}
export async function savePortfolioProfile(clientId: string, form: FormData) {
  const ctx = await context(clientId);
  const result = z.object({ description: z.string().max(4000), services: z.array(z.string().max(120)).max(30), colors: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).max(12), typography: z.string().max(500), visual_direction: z.string().max(4000), links: z.array(z.url().refine(v => /^https?:\/\//i.test(v))).max(20), references_text: z.string().max(4000), logo_document_id: optionalId, cover_document_id: optionalId }).safeParse({
    ...Object.fromEntries(['description','typography','visual_direction','references_text','logo_document_id','cover_document_id'].map(k => [k, field(form,k)])),
    services: lines(field(form,'services')), colors: lines(field(form,'colors')), links: lines(field(form,'links')),
  });
  if (!result.success) fail(clientId, 'Periksa profil: gunakan URL http/https dan warna #RRGGBB.');
  const { error } = await ctx.supabase.from('client_portfolio_profiles').upsert({ client_id: clientId, ...result.data });
  if (error) fail(clientId, 'Profil gagal disimpan. Periksa relasi media dan migration portfolio.');
  done(clientId);
}
export async function savePortfolioDetails(clientId: string, form: FormData) {
  const ctx = await context(clientId);
  const result = z.object({
    typography: z.string().max(500),
    visual_direction: z.string().max(4000),
    links: z.array(z.url().refine(value => /^https?:\/\//i.test(value))).max(20),
    references_text: z.string().max(4000),
    logo_document_id: optionalId,
    cover_document_id: optionalId,
  }).safeParse({
    ...Object.fromEntries(['typography', 'visual_direction', 'references_text', 'logo_document_id', 'cover_document_id'].map(key => [key, field(form, key)])),
    links: lines(field(form, 'links')),
  });
  if (!result.success) fail(clientId, 'Periksa URL, media, dan detail portfolio.');

  const { error } = await ctx.supabase.from('client_portfolio_profiles').upsert({
    client_id: clientId,
    ...result.data,
  });
  if (error) fail(clientId, 'Detail portfolio gagal disimpan. Periksa kembali media yang dipilih.');

  revalidatePath(`/clients/${clientId}/portfolio`, 'layout');
  redirect(`/clients/${clientId}/portfolio?tab=manage&saved=1`);
}
export async function saveBrandPortfolioData(clientId: string, input: ClientBrandProfileData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) return { ok: false as const, message: 'Sesi tidak valid. Masuk kembali untuk melanjutkan.' };
  if (!uuid.safeParse(clientId).success) return { ok: false as const, message: 'Client tidak valid.' };

  const result = clientBrandProfileSchema.safeParse(input);
  if (!result.success) {
    return { ok: false as const, message: 'Periksa kembali informasi brand, kontak, akun sosial, dan panduan visual.' };
  }

  const { error } = await ctx.supabase.rpc('save_client_brand_profile', {
    p_client_id: clientId,
    p_data: result.data,
  });
  if (error) {
    console.error('Could not save client brand profile.', error);
    return { ok: false as const, message: 'Profil brand gagal disimpan. Coba lagi.' };
  }

  revalidatePath(`/clients/${clientId}/portfolio`);
  revalidatePath(`/clients/${clientId}`);
  revalidatePath('/clients');
  return { ok: true as const };
}
export async function savePortfolioProject(clientId: string, projectId: string | null, form: FormData) {
  const ctx = await context(clientId);
  if (projectId && !uuid.safeParse(projectId).success) fail(clientId,'Project tidak valid.');
  const result = z.object({ name: z.string().min(1).max(160), description: z.string().max(4000), objective: z.string().max(4000), concept: z.string().max(4000), deliverables: z.string().max(4000), starts_on: day, ends_on: day }).safeParse(Object.fromEntries(['name','description','objective','concept','deliverables','starts_on','ends_on'].map(k => [k,field(form,k)])));
  if (!result.success || (result.data.starts_on && result.data.ends_on && result.data.ends_on < result.data.starts_on)) fail(clientId,'Periksa nama dan periode project.');
  const query = ctx.supabase.from('client_portfolio_projects');
  const resultDb = projectId ? await query.update(result.data).eq('id',projectId).eq('client_id',clientId).select('id').single() : await query.insert({ ...result.data, client_id: clientId }).select('id').single();
  if (resultDb.error) fail(clientId,'Project gagal disimpan.');
  done(clientId);
}
export async function savePortfolioItem(clientId: string, itemId: string | null, form: FormData) {
  const ctx = await context(clientId);
  if (itemId && !uuid.safeParse(itemId).success) fail(clientId,'Item tidak valid.');
  const result = z.object({ title: z.string().min(1).max(160), description: z.string().max(4000), category: z.enum(portfolioCategories), project_id: optionalId, content_id: optionalId, completed_on: day, platform: z.string().max(120), publication_status: z.enum(['draft','published']), document_ids: z.array(uuid).max(30), featured: z.boolean(), sort_order: z.coerce.number().int().min(0).max(99999) }).safeParse({
    ...Object.fromEntries(['title','description','category','project_id','content_id','completed_on','platform','publication_status','sort_order'].map(k => [k,field(form,k)])), document_ids: form.getAll('document_ids'), featured: form.get('featured') === 'on',
  });
  if (!result.success) fail(clientId,'Periksa judul, kategori, tanggal, dan urutan item.');
  const coverId=field(form,'cover_id');
  if(coverId && !result.data.document_ids.includes(coverId)) fail(clientId,'Centang media yang digunakan sebagai cover.');
  if(coverId) result.data.document_ids=[coverId,...result.data.document_ids.filter(id=>id!==coverId)];
  const data = { ...result.data, client_id: clientId };
  const query = ctx.supabase.from('client_portfolio_items');
  const resultDb = itemId ? await query.update(data).eq('id',itemId).eq('client_id',clientId).select('id').single() : await query.insert(data).select('id').single();
  if (resultDb.error) fail(clientId,'Item gagal disimpan. Content, project, dan media harus milik client yang sama.');
  done(clientId);
}
export async function archivePortfolioRecord(clientId: string, kind: 'item' | 'project', id: string, archive: boolean) {
  const ctx = await context(clientId);
  if (!uuid.safeParse(id).success || !['item','project'].includes(kind)) fail(clientId,'Data tidak valid.');
  if (!await canManageOperationalArchives(ctx.supabase)) fail(clientId,'Hanya owner atau admin dengan kapabilitas arsip yang dapat mengarsipkan atau memulihkan portfolio.');
  const { error } = await ctx.supabase.from(kind === 'item' ? 'client_portfolio_items' : 'client_portfolio_projects').update({ archived_at: archive ? new Date().toISOString() : null }).eq('id',id).eq('client_id',clientId).select('id').single();
  if (error) fail(clientId,'Status arsip gagal diubah.');
  done(clientId);
}
