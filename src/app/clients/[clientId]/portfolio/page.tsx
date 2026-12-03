import Link from 'next/link';
import { z } from 'zod';
import { notFound } from 'next/navigation';
import { WorkspaceShell } from '@/components/workspace-shell';
import { SetupNotice } from '@/components/setup-notice';
import { getActiveWorkspaceContext } from '@/lib/workspace-access';
import { loadPortfolio } from '@/lib/portfolio-data';
import { portfolioCategories, portfolioDate } from '@/lib/portfolio';
import type { ClientBrandProfileData } from '@/lib/client-brand-profile';
import BrandPortfolioManager from '@/components/clients/BrandPortfolioManager';
import { PortfolioItemForm, PortfolioProfileDetailsForm, PortfolioProjectForm } from '@/components/workspace/portfolio-forms';
import { PortfolioMediaLibrary, PortfolioPreview } from '@/components/workspace/portfolio-media';
import { archivePortfolioRecord, saveBrandPortfolioData } from '@/app/actions/portfolio-actions';
import { PortfolioSubmit } from '@/components/workspace/portfolio-submit';
import '@/components/workspace/portfolio.css';
import '@/styles/brand-portfolio.css';

export const metadata={title:'Portofolio client'};
type Params=Record<string,string | string[] | undefined>;
const one=(p:Params,k:string)=>typeof p[k]==='string' ? String(p[k]).slice(0,200) : '';
export default async function ClientPortfolioPage({params,searchParams}:{params:Promise<{clientId:string}>;searchParams:Promise<Params>}) {
  const ctx=await getActiveWorkspaceContext();if(!ctx)return <SetupNotice />;
  const [{clientId},query]=await Promise.all([params,searchParams]);
  if(!z.string().uuid().safeParse(clientId).success) notFound();
  const {data:client,error}=await ctx.supabase.from('clients').select('id,brand_name,industry,status,email,phone,address,contact_person').eq('id',clientId).is('deleted_at',null).maybeSingle();
  if(error) throw new Error('Client tidak dapat dimuat.');if(!client)notFound();
  const base=`/clients/${clientId}/portfolio`;
  const tabs=['work','brand','projects','performance','media','manage'] as const;
  const requestedTab=one(query,'tab');
  const tab=tabs.find(value=>value===requestedTab) ?? 'work';
  let data:Awaited<ReturnType<typeof loadPortfolio>>;
  try {data=await loadPortfolio(ctx,clientId,tab);}catch (loadError) {console.error('Could not load client portfolio.',loadError);return <WorkspaceShell title="Portofolio client" section="Client / Portofolio" memberName={ctx.member.full_name} memberEmail={ctx.member.email}><section className="workspace-panel"><h2>Portofolio belum dapat dimuat</h2><p role="alert">Terjadi kendala saat mengambil data portofolio. Periksa koneksi atau konfigurasi layanan, lalu coba lagi. Data client dan konten yang ada tetap tersimpan.</p><Link className="ui-button" href={base}>Coba lagi</Link><Link className="ui-button" href={`/clients/${clientId}`}>Kembali ke client</Link></section></WorkspaceShell>;}
  const {profile,brief,items,projects,media,contents,performances,brandAssets}=data;
  const archived=one(query,'archived')==='1';
  const q=one(query,'q'),category=one(query,'category'),project=one(query,'project');
  const status=one(query,'status');
  const visible=items.filter(i=>Boolean(i.archived_at)===archived && (!q || `${i.title} ${i.description}`.toLowerCase().includes(q.toLowerCase())) && (!category || i.category===category) && (!project || i.project_id===project) && (!status || i.publication_status===status));
  const mediaById=new Map(media.map(m=>[m.id,m]));
  const projectById=new Map(projects.map(p=>[p.id,p]));
  const latest=new Map<string,typeof performances[number]>();for(const p of performances) if(!latest.has(p.content_schedule_id))latest.set(p.content_schedule_id,p);
  const measurements=[...latest.values()];
  const metrics=(['reach','impressions'] as const).map(key=>({label:key==='reach' ? 'Jangkauan tercatat' : 'Impresi tercatat',values:measurements.map(p=>p[key]).filter((v):v is number=>v!==null)}));
  const interactions=measurements.filter(p=>[p.likes,p.comments,p.shares,p.saves].every(v=>v!==null));
  const engagement=interactions.reduce((sum,p)=>sum+Number(p.likes)+Number(p.comments)+Number(p.shares)+Number(p.saves),0);
  const rateRows=interactions.filter(p=>p.reach!==null && p.reach>0);
  const rateReach=rateRows.reduce((sum,p)=>sum+Number(p.reach),0);
  const rateEngagement=rateRows.reduce((sum,p)=>sum+Number(p.likes)+Number(p.comments)+Number(p.shares)+Number(p.saves),0);
  const best=[...interactions].sort((a,b)=>(Number(b.likes)+Number(b.comments)+Number(b.shares)+Number(b.saves))-(Number(a.likes)+Number(a.comments)+Number(a.shares)+Number(a.saves)))[0];
  const description=profile?.description || brief?.brand_description || '';
  const competitorsValue = brief?.competitors ?? [];
  if (!Array.isArray(competitorsValue) || competitorsValue.some((value: unknown) => typeof value !== 'string')) {
    throw new Error('Client competitor data is invalid.');
  }
  const legacyLogo = profile?.logo_document_id
    ? { id: profile.logo_document_id, name: mediaById.get(profile.logo_document_id)?.name ?? 'Logo Google Drive' }
    : null;
  const legacyCover = profile?.cover_document_id
    ? { id: profile.cover_document_id, name: mediaById.get(profile.cover_document_id)?.name ?? 'Cover Google Drive' }
    : null;
  const primaryBrandAsset = brandAssets.find(asset => asset.asset_type === 'primary_logo');
  const coverBrandAsset = brandAssets.find(asset => asset.asset_type === 'cover');
  const initialBrandProfile: ClientBrandProfileData = {
    client: {
      brandName: client.brand_name,
      industry: client.industry ?? '',
      email: client.email ?? '',
      phone: client.phone ?? '',
      address: client.address ?? '',
      contactPerson: client.contact_person ?? '',
    },
    profile: {
      tagline: profile?.tagline ?? '',
      website: profile?.website ?? '',
      whatsapp: profile?.whatsapp ?? '',
      city: profile?.city ?? '',
      province: profile?.province ?? '',
      country: profile?.country || 'Indonesia',
      description,
      services: profile?.services ?? [],
      colors: profile?.colors ?? [],
      headingFont: profile?.heading_font ?? '',
      bodyFont: profile?.body_font ?? '',
      typographyNotes: profile?.typography_notes ?? '',
      socialAccounts: profile?.social_accounts ?? [],
    },
    brief: {
      positioning: brief?.brand_positioning ?? '',
      targetAudience: brief?.target_audience ?? '',
      usp: brief?.differentiation ?? '',
      toneOfVoice: brief?.brand_voice ?? '',
      visualDirection: profile?.visual_direction || brief?.visual_direction || '',
      competitors: competitorsValue,
    },
  };
  return <WorkspaceShell title={client.brand_name} section="Studio / Client / Portofolio" memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
    <div className="portfolio-page">
      <nav className="portfolio-breadcrumb" aria-label="Jejak navigasi"><Link href="/clients">Client</Link><span>/</span><Link href={`/clients/${clientId}`}>{client.brand_name}</Link><span>/</span><span>Portofolio</span></nav>
      <header className="portfolio-brand">
        {coverBrandAsset ? <img className="portfolio-brand-cover-image" src={`/api/clients/${clientId}/brand-assets/${coverBrandAsset.id}`} alt={`Cover ${client.brand_name}`} /> : profile?.cover_document_id && <PortfolioPreview media={mediaById.get(profile.cover_document_id)} cover />}
        <div className="portfolio-brand-copy"><div>{primaryBrandAsset ? <img className="portfolio-logo" src={`/api/clients/${clientId}/brand-assets/${primaryBrandAsset.id}`} alt={`Logo ${client.brand_name}`} width={80} height={80} /> : profile?.logo_document_id && <img className="portfolio-logo" src={`/api/documents/${profile.logo_document_id}`} alt={`Logo ${client.brand_name}`} width={80} height={80} />}<p>{client.industry || 'Industri belum diisi'} · {clientStatusLabel(client.status)}</p><h2>{client.brand_name}</h2><p className="portfolio-description">{description || 'Tambahkan cerita brand melalui Ringkasan Brand atau gunakan brief client yang sudah tersedia.'}</p></div><Link className="ui-button" href={`${base}?tab=manage`}>Kelola portofolio</Link></div>
      </header>
      {one(query,'saved') && <p className="workspace-feedback" role="status">Portofolio berhasil disimpan.</p>}{one(query,'error') && <p className="workspace-feedback workspace-feedback-error" role="alert">{one(query,'error')}</p>}
      <nav className="workspace-tabs" aria-label="Bagian portofolio">{[['work','Karya kreatif'],['brand','Ringkasan brand'],['projects','Kampanye & project'],['performance','Performa'],['media','Pustaka media'],['manage','Kelola']].map(([key,label])=><Link key={key} href={`${base}?tab=${key}`} aria-current={tab===key ? 'page' : undefined}>{label}</Link>)}</nav>
      {tab==='work' && <section aria-labelledby="portfolio-work-title"><div className="portfolio-section-heading"><div><h2 id="portfolio-work-title">Karya kreatif</h2><p>{visible.length} karya{archived ? ' dalam arsip' : ''} · Disusun berdasarkan project dan kategori.</p></div><Link className="ui-button ui-button-primary" href={`${base}?tab=manage#add-work`}>Tambah karya</Link></div>
        <form action={base} className="workspace-toolbar portfolio-filter" role="search"><label>Cari karya<input className="ui-input" type="search" name="q" defaultValue={q} placeholder="Judul atau deskripsi" /></label><label>Kategori<select className="ui-input" name="category" defaultValue={category}><option value="">Semua kategori</option>{portfolioCategories.map(c=><option key={c}>{c}</option>)}</select></label><label>Kampanye<select className="ui-input" name="project" defaultValue={project}><option value="">Semua project</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Status<select className="ui-input" name="status" defaultValue={status}><option value="">Semua status</option><option value="draft">Draft</option><option value="published">Terbit</option></select></label><label className="portfolio-check"><input type="checkbox" name="archived" value="1" defaultChecked={archived} />Arsip</label><button className="ui-button" type="submit">Terapkan</button><Link href={base}>Atur ulang</Link></form>
        {visible.length ? <div className="portfolio-work-grid">{visible.map(item=><article className="portfolio-work" key={item.id}><Link href={`${base}/${item.id}`} aria-label={`Lihat ${item.title}`}><PortfolioPreview media={mediaById.get(item.document_ids[0])} /></Link><div className="portfolio-work-meta"><span>{item.category}</span><span>{item.featured ? 'Unggulan · ' : ''}{item.publication_status==='published' ? 'Terbit' : 'Draft'}</span></div><h3><Link href={`${base}/${item.id}`}>{item.title}</Link></h3><p>{item.project_id ? projectById.get(item.project_id)?.name || 'Project' : 'Karya mandiri'}</p><small>{portfolioDate(item.completed_on)}{item.platform ? ` · ${item.platform}` : ''}</small></article>)}</div> : <div className="portfolio-empty"><h3>{items.length ? 'Tidak ada karya yang cocok' : 'Mulai susun karya pertama'}</h3><p>{items.length ? 'Ubah filter atau buka arsip untuk menemukan karya lainnya.' : 'Hubungkan konten dan media Drive ke sebuah project untuk menyusun portofolio client.'}</p><Link className="ui-button" href={`${base}?tab=manage#add-work`}>Tambah karya portfolio</Link></div>}
      </section>}
      {tab==='brand' && <div className="portfolio-brand-sections"><section className="workspace-panel"><h2>Identitas brand</h2><p>{description || 'Deskripsi brand belum tersedia.'}</p><h3>Brand positioning</h3><p className="portfolio-prose">{brief?.brand_positioning || 'Positioning brand belum tersedia.'}</p><h3>Target market</h3><p className="portfolio-prose">{brief?.target_audience || 'Target market belum tersedia.'}</p><h3>Warna brand</h3>{profile?.colors.length ? <div className="portfolio-colors">{profile.colors.map(c=><div key={c}><span style={{backgroundColor:c}} /><code>{c}</code></div>)}</div> : <p>Palet warna belum ditambahkan.</p>}<h3>Tipografi</h3><p>{profile?.typography || 'Tipografi belum didokumentasikan.'}</p><h3>Arah visual</h3><p className="portfolio-prose">{profile?.visual_direction || brief?.visual_direction || 'Arah visual belum tersedia.'}</p></section><section className="workspace-panel"><h2>Layanan</h2>{profile?.services.length ? <ul className="portfolio-service-list">{profile.services.map((s,i)=><li key={`${s}-${i}`}><span>{String(i+1).padStart(2,'0')}</span>{s}</li>)}</ul> : <p>Dokumentasikan layanan yang dikerjakan melalui Kelola portofolio.</p>}<h3>Website dan media sosial</h3>{profile?.links.length ? <ul>{profile.links.filter(url=>/^https?:\/\//i.test(url)).map((url,i)=><li key={i}><a href={url} target="_blank" rel="noreferrer">{url}</a></li>)}</ul> : <p>Tautan brand belum ditambahkan. Referensi yang tersedia ada di <Link href={`/clients/${clientId}?tab=brief`}>Brief client</Link>.</p>}<h3>Referensi brand</h3><p className="portfolio-prose">{profile?.references_text || brief?.visual_references || 'Belum ada referensi.'}</p></section></div>}
      {tab==='projects' && <section><div className="portfolio-section-heading"><div><h2>Kampanye & project</h2><p>Konsep, tujuan, dan hasil produksi dalam satu rangkaian.</p></div><Link className="ui-button" href={`${base}?tab=manage#add-project`}>Tambah project</Link></div>{projects.filter(p=>!p.archived_at).length ? projects.filter(p=>!p.archived_at).map(p=><article className="workspace-panel portfolio-project" key={p.id}><header><h3>{p.name}</h3><span>{portfolioDate(p.starts_on)} / {portfolioDate(p.ends_on)}</span></header><p className="portfolio-prose">{p.description || 'Deskripsi belum ditambahkan.'}</p><dl><div><dt>Tujuan</dt><dd>{p.objective || 'Belum diisi'}</dd></div><div><dt>Konsep kreatif</dt><dd>{p.concept || 'Belum diisi'}</dd></div><div><dt>Hasil pekerjaan</dt><dd>{p.deliverables || 'Belum diisi'}</dd></div></dl><div className="portfolio-project-works">{items.filter(i=>i.project_id===p.id && !i.archived_at).map(i=><Link key={i.id} href={`${base}/${i.id}`}><PortfolioPreview media={mediaById.get(i.document_ids[0])} /><span>{i.title}</span></Link>)}</div><Link href={`${base}?project=${p.id}`}>Lihat karya terkait</Link></article>) : <div className="portfolio-empty"><h3>Belum ada project</h3><p>Buat project untuk mengelompokkan tujuan, konsep, dan hasil pekerjaan. Label campaign yang ada tetap tersedia di Content Planner.</p><Link href={`/content?client_id=${clientId}`}>Buka Content Planner</Link></div>}</section>}
      {tab==='performance' && <section className="workspace-panel"><h2>Ringkasan performa</h2>{measurements.length ? <><p>Snapshot terbaru per jadwal publikasi. Penjumlahan jangkauan antarpost bukan audiens unik. Metrik kosong tidak dianggap nol.</p><div className="portfolio-metrics">{metrics.map(m=><div key={m.label}><span>{m.label}</span><strong>{m.values.length ? new Intl.NumberFormat('id-ID').format(m.values.reduce((sum,v)=>sum+Number(v),0)) : 'Belum tersedia'}</strong><small>{m.values.length} snapshot dengan data</small></div>)}<div><span>Interaksi</span><strong>{interactions.length ? new Intl.NumberFormat('id-ID').format(engagement) : 'Belum tersedia'}</strong><small>{interactions.length} snapshot dengan likes, komentar, berbagi, dan simpan lengkap</small></div><div><span>Rasio interaksi terhadap jangkauan</span><strong>{rateReach ? `${(rateEngagement/rateReach*100).toFixed(2)}%` : 'Belum tersedia'}</strong><small>{rateRows.length} snapshot dengan jangkauan dan interaksi lengkap</small></div></div>{best && <p>Snapshot dengan interaksi tertinggi: <Link href={`/performance/${best.id}`}>Lihat hasil pengukuran</Link>.</p>}<Link className="ui-button" href={`/performance?client_id=${clientId}`}>Buka data performa</Link></> : <div className="portfolio-empty"><h3>Belum ada data performa</h3><p>Ringkasan akan muncul setelah hasil pengukuran client dicatat di Performa.</p><Link className="ui-button" href={`/performance?client_id=${clientId}`}>Buka Performa</Link></div>}</section>}
      {tab==='media' && <section className="workspace-panel"><h2>Pustaka media</h2><PortfolioMediaLibrary clientId={clientId} media={media} /></section>}
      {tab==='manage' && <section className="portfolio-management">
        <BrandPortfolioManager
          clientId={clientId}
          clientName={client.brand_name}
          category={client.industry || ''}
          initialData={initialBrandProfile}
          assets={brandAssets}
          legacyLogo={legacyLogo}
          legacyCover={legacyCover}
          onSave={saveBrandPortfolioData.bind(null, clientId)}
        />
        <details className="workspace-panel">
          <summary className="workspace-summary">Kelola tipografi, tautan, dan aset portfolio</summary>
          <PortfolioProfileDetailsForm clientId={clientId} profile={profile} media={media} />
        </details>
        <details className="workspace-panel" id="add-project"><summary className="workspace-summary">Tambah kampanye / project</summary><PortfolioProjectForm clientId={clientId} /></details>
        <details className="workspace-panel" id="add-work" open><summary className="workspace-summary">Tambah karya portfolio</summary><PortfolioItemForm clientId={clientId} projects={projects} contents={contents} media={media} /></details>
        <p>Butuh media? <Link href={`${base}?tab=media`}>Unggah atau jelajahi Google Drive</Link>.</p>
        <section className="workspace-panel"><h2>Kelola project</h2>{projects.length ? projects.map(p=><details key={p.id}><summary>{p.name}{p.archived_at ? ' · Diarsipkan' : ''}</summary><PortfolioProjectForm clientId={clientId} project={p} /><form action={archivePortfolioRecord.bind(null,clientId,'project',p.id,!p.archived_at)}><PortfolioSubmit>{p.archived_at ? 'Pulihkan project' : 'Arsipkan project'}</PortfolioSubmit></form></details>) : <p>Belum ada project untuk dikelola.</p>}</section>
        <section className="workspace-panel"><h2>Kelola karya</h2>{items.length ? items.map(i=><div className="portfolio-manage-row" key={i.id}><Link href={`${base}/${i.id}`}>{i.title}</Link><span>{i.archived_at ? 'Diarsipkan' : i.publication_status==='published' ? 'Terbit' : 'Draft'}</span><Link href={`${base}/${i.id}?edit=1`}>Ubah</Link><form action={archivePortfolioRecord.bind(null,clientId,'item',i.id,!i.archived_at)}><PortfolioSubmit>{i.archived_at ? 'Pulihkan' : 'Arsipkan'}</PortfolioSubmit></form></div>) : <p>Belum ada karya untuk dikelola.</p>}</section>
      </section>}
    </div>
  </WorkspaceShell>;
}
function clientStatusLabel(status:string) {
  return ({lead:'Prospek',active:'Aktif',inactive:'Nonaktif',archived:'Diarsipkan'} as Record<string,string>)[status] ?? status;
}
