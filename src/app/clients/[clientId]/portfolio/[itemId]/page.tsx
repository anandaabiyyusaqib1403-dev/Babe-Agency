import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { WorkspaceShell } from '@/components/workspace-shell';
import { SetupNotice } from '@/components/setup-notice';
import { getActiveWorkspaceContext } from '@/lib/workspace-access';
import { loadPortfolio, loadPortfolioItem } from '@/lib/portfolio-data';
import { portfolioDate } from '@/lib/portfolio';
import { PortfolioItemForm } from '@/components/workspace/portfolio-forms';
import { PortfolioPlayablePreview as PortfolioPreview } from '@/components/workspace/portfolio-media';
import { PortfolioSubmit } from '@/components/workspace/portfolio-submit';
import { archivePortfolioRecord } from '@/app/actions/portfolio-actions';
import '@/components/workspace/portfolio.css';

export const metadata={title:'Detail karya portfolio'};
export default async function PortfolioDetail({params,searchParams}:{params:Promise<{clientId:string;itemId:string}>;searchParams:Promise<{edit?:string}>}) {
  const ctx=await getActiveWorkspaceContext();if(!ctx)return <SetupNotice />;
  const [{clientId,itemId},query]=await Promise.all([params,searchParams]);
  if(!z.string().uuid().safeParse(clientId).success || !z.string().uuid().safeParse(itemId).success)notFound();
  const {data:client,error}=await ctx.supabase.from('clients').select('brand_name').eq('id',clientId).is('deleted_at',null).maybeSingle();
  if(error)throw new Error('Client gagal dimuat.');if(!client)notFound();
  const detail=await loadPortfolioItem(ctx,clientId,itemId);if(!detail)notFound();
  const item=detail.item;
  let project=detail.project;
  let content=detail.content;
  let media=detail.media;
  let projects:Awaited<ReturnType<typeof loadPortfolio>>['projects']=[];
  let contents:Awaited<ReturnType<typeof loadPortfolio>>['contents']=[];
  if(query.edit==='1') {
    const formData=await loadPortfolio(ctx,clientId,'item-edit');
    projects=formData.projects;
    contents=formData.contents;
    media=formData.media;
    project=projects.find(p=>p.id===item.project_id) ?? null;
    content=contents.find(c=>c.id===item.content_id) ?? null;
  }
  const base=`/clients/${clientId}/portfolio`;
  const mediaById=new Map(media.map(m=>[m.id,m]));
  const attachments=item.document_ids.map(id=>mediaById.get(id)).filter(m=>m!==undefined);
  return <WorkspaceShell title={item.title} section="Client / Portofolio / Detail" memberName={ctx.member.full_name} memberEmail={ctx.member.email}><div className="portfolio-page">
    <nav className="portfolio-breadcrumb" aria-label="Jejak navigasi"><Link href="/clients">Client</Link><span>/</span><Link href={`/clients/${clientId}`}>{client.brand_name}</Link><span>/</span><Link href={base}>Portofolio</Link><span>/</span><span>{item.title}</span></nav>
    <header className="portfolio-section-heading"><div><p>{item.category} · {item.archived_at ? 'Diarsipkan' : item.publication_status==='published' ? 'Terbit' : 'Draft'}{item.featured ? ' · Unggulan' : ''}</p><h2>{item.title}</h2><p>{portfolioDate(item.completed_on)}{item.platform ? ` · ${item.platform}` : ''}</p></div><Link className="ui-button" href={query.edit==='1' ? `${base}/${item.id}` : `${base}/${item.id}?edit=1`}>{query.edit==='1' ? 'Kembali ke detail' : 'Ubah karya'}</Link></header>
    {query.edit==='1' ? <section className="workspace-panel"><h2>Ubah karya portfolio</h2><PortfolioItemForm clientId={clientId} item={item} projects={projects} contents={contents} media={media} /></section> : <><p className="portfolio-prose portfolio-detail-description">{item.description || 'Deskripsi karya belum ditambahkan.'}</p><div className="portfolio-links">{project && <Link href={`${base}?tab=projects`}>{project.name}</Link>}{content && <Link href={`/content/${content.id}`}>ID konten: {content.content_code || content.id} · {content.workflow_status}</Link>}</div><div className="portfolio-detail-media">{attachments.map((m,i)=><figure key={m.id}><PortfolioPreview media={m} cover={i===0} /><figcaption><span>{m.name}</span><a href={`https://drive.google.com/file/d/${encodeURIComponent(m.drive_file_id ?? '')}/view`} target="_blank" rel="noreferrer">Buka file original</a><a href={`/api/documents/${m.id}?download`}>Unduh</a></figcaption></figure>)}</div>{!attachments.length && <div className="portfolio-empty"><h3>Media belum tersedia</h3><p>Tambahkan media dari Drive melalui Ubah karya. File yang diarsipkan dari Dokumen tidak ditampilkan.</p></div>}</>}
    <form action={archivePortfolioRecord.bind(null,clientId,'item',item.id,!item.archived_at)}><PortfolioSubmit>{item.archived_at ? 'Pulihkan karya portfolio' : 'Arsipkan karya portfolio'}</PortfolioSubmit></form>
  </div></WorkspaceShell>;
}
