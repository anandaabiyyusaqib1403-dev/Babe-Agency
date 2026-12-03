import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getGoogleDriveAccessToken } from '@/lib/google-drive';

type DriveFile = { id: string; name: string; mimeType: string; size?: string; parents?: string[]; trashed?: boolean; webViewLink?: string };
const driveId = z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/);
async function authorize(clientId: string) {
  if (!z.string().uuid().safeParse(clientId).success) throw new Error('Client tidak valid.');
  const supabase = await createClient();
  const {data:{user}} = await supabase.auth.getUser();
  if (!user) throw new Error('Silakan login kembali.');
  const {data:member} = await supabase.from('agency_members').select('is_active').eq('id',user.id).maybeSingle();
  if (!member?.is_active) throw new Error('Membership aktif diperlukan.');
  const {data:client} = await supabase.from('clients').select('id').eq('id',clientId).is('deleted_at',null).maybeSingle();
  if (!client) throw new Error('Client tidak tersedia.');
  return {supabase,user};
}
async function metadata(token:string,id:string):Promise<DriveFile> {
  if (!driveId.safeParse(id).success) throw new Error('Drive ID tidak valid.');
  const response=await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,mimeType,size,parents,trashed,webViewLink&supportsAllDrives=true`,{headers:{Authorization:`Bearer ${token}`},cache:'no-store',signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw new Error('File Drive tidak dapat dibuka.');
  return response.json();
}
async function scopedFolder(token:string,folder:string,root:string) {
  let id=folder;
  const visited=new Set<string>();
  for(let depth=0;depth<30;depth++) {
    if (id===root) return;
    if(visited.has(id)) break; visited.add(id);
    const file=await metadata(token,id);
    if(file.trashed || file.mimeType!=='application/vnd.google-apps.folder' || !file.parents?.[0]) break;
    id=file.parents[0];
  }
  throw new Error('Folder berada di luar folder Drive BABE.');
}
function configuration() {
  const root=process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID;
  if(!root || !driveId.safeParse(root).success) throw new Error('Folder Google Drive workspace belum dikonfigurasi.');
  return root;
}
function failure(error:unknown) {
  const code=error instanceof Error ? error.message : '';
  const message=code.startsWith('google_drive_') ? 'Koneksi Google Drive perlu dikonfigurasi atau diotorisasi ulang.' : code || 'Google Drive tidak tersedia.';
  return NextResponse.json({error:message},{status:400});
}
export async function GET(request:Request) {
  try {
    const url=new URL(request.url);
    await authorize(url.searchParams.get('client_id') ?? '');
    const root=configuration(), folder=url.searchParams.get('folder') || root;
    const pageToken=url.searchParams.get('page_token') || '';
    if (pageToken.length>2000) throw new Error('Halaman Drive tidak valid.');
    const token=await getGoogleDriveAccessToken();await scopedFolder(token,folder,root);
    const params=new URLSearchParams({q:`'${folder}' in parents and trashed = false and (mimeType = 'application/vnd.google-apps.folder' or mimeType contains 'image/' or mimeType contains 'video/')`,fields:'nextPageToken,files(id,name,mimeType)',pageSize:'100',orderBy:'folder,name',supportsAllDrives:'true',includeItemsFromAllDrives:'true'});
    if(pageToken) params.set('pageToken',pageToken);
    const response=await fetch(`https://www.googleapis.com/drive/v3/files?${params}`,{headers:{Authorization:`Bearer ${token}`},cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!response.ok) throw new Error('Daftar Drive gagal dimuat.');
    return NextResponse.json(await response.json(),{headers:{'cache-control':'private, no-store'}});
  } catch(error){return failure(error);}
}
export async function POST(request:Request) {
  if(request.headers.get('origin')!==new URL(request.url).origin) return NextResponse.json({error:'Origin tidak valid.'},{status:403});
  try {
    const input=z.object({client_id:z.string().uuid(),file_id:driveId,folder:z.string().max(200)}).parse(await request.json());
    const {supabase,user}=await authorize(input.client_id);
    const root=configuration(),token=await getGoogleDriveAccessToken(),folder=input.folder || root;
    await scopedFolder(token,folder,root);
    const file=await metadata(token,input.file_id);
    if(file.trashed || !file.parents?.includes(folder) || !/^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|quicktime))$/.test(file.mimeType)) throw new Error('Pilih gambar atau video yang didukung dari folder aktif.');
    const existing=await supabase.from('agency_documents').select('id,client_id,archived_at').eq('drive_file_id',file.id).maybeSingle();
    if(existing.error) throw new Error('Katalog media tidak dapat dimuat.');
    if(existing.data) {
      if(existing.data.client_id!==input.client_id || existing.data.archived_at) throw new Error('File sudah terhubung ke client lain atau telah diarsipkan. Gunakan Documents untuk mengatur relasinya.');
      return NextResponse.json({ok:true});
    }
    const admin=createAdminClient();
    const {error}=await admin.from('agency_documents').insert({name:file.name,category_id:'clients',client_id:input.client_id,drive_file_id:file.id,drive_folder_id:folder,mime_type:file.mimeType,size_bytes:Number(file.size || 0),uploaded_by:user.id,web_view_link:file.webViewLink ?? null,description:''});
    if(error) throw new Error('Media gagal dihubungkan. Periksa migration portfolio atau muat ulang untuk melihat file yang sudah terhubung.');
    return NextResponse.json({ok:true});
  }catch(error){return failure(error instanceof z.ZodError ? new Error('Pilihan file tidak valid.') : error);}
}
