"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Drawer } from '@/components/ui-overlays';
import { ClientForm } from './client-form';

const AddClientContext = createContext<(() => void) | null>(null);

export function ClientDirectoryController({children,action,error}:{children:ReactNode;action:(form:FormData)=>Promise<void>;error?:string}) {
  const [open,setOpen]=useState(Boolean(error));
  return <AddClientContext.Provider value={()=>setOpen(true)}>
    <div inert={open || undefined}>{children}</div>
    <div className="client-directory-overlay" onClick={event=>{if(event.target instanceof HTMLElement && event.target.classList.contains('ui-overlay'))setOpen(false);}}>
      <Drawer open={open} onClose={()=>setOpen(false)} title="Tambah client" closeLabel="Tutup">
        <div className="client-drawer-content">
        <p className="client-drawer-intro">Simpan info brand dan kontak client di sini. Kolom bertanda * wajib diisi.</p>
        {error && <p className="client-directory-message is-error" role="alert">{error}</p>}
        <ClientForm action={action} submitLabel="Simpan client" onCancel={()=>setOpen(false)} enhanced />
        </div>
      </Drawer>
    </div>
  </AddClientContext.Provider>;
}
export function AddClientButton({children='+ Client baru',className='ui-button ui-button-primary'}:{children?:ReactNode;className?:string}) {
  const open=useContext(AddClientContext);
  return <button className={className} type="button" onClick={()=>open?.()}>{children}</button>;
}

type Filters={q:string;status:string;industry:string;sort:string;direction:string;view:string};
export function ClientDirectoryFilters({filters,industries,industryUnavailable}:{filters:Filters;industries:string[];industryUnavailable:boolean}) {
  const [open,setOpen]=useState(false);
  const [search,setSearch]=useState(filters.q);
  useEffect(()=>setSearch(filters.q),[filters.q]);
  const active=[filters.status,filters.industry,filters.sort!=='brand_name' ? filters.sort : '',filters.direction!=='asc' ? filters.direction : ''].filter(Boolean).length;
  const statusNames: Record<string,string>={lead:'Prospek',active:'Aktif',inactive:'Nonaktif',archived:'Diarsipkan'};
  const advanced=<>
    <label>Status<select className="ui-input" name="status" defaultValue={filters.status}><option value="">Semua status</option>{['lead','active','inactive','archived'].map(s=><option key={s} value={s}>{statusNames[s]}</option>)}</select></label>
    <label>Industri<select className="ui-input" name="industry" defaultValue={filters.industry}><option value="">Semua industri</option>{[...new Set([...industries,...(filters.industry ? [filters.industry] : [])])].map(i=><option key={i}>{i}</option>)}</select>{industryUnavailable && <small>Daftar industri belum bisa dimuat.</small>}</label>
    <label>Urutkan<select className="ui-input" name="sort" defaultValue={filters.sort}><option value="brand_name">Nama brand</option><option value="last_activity">Aktivitas terakhir</option><option value="status">Status</option><option value="created_at">Tanggal ditambahkan</option></select></label>
    <label>Urutan<select className="ui-input" name="direction" defaultValue={filters.direction}><option value="asc">A–Z</option><option value="desc">Z–A</option></select></label>
  </>;
  const hidden=<><input type="hidden" name="page" value="1"/><input type="hidden" name="view" value={filters.view}/></>;
  return <div className="client-directory-toolbar">
    <form action="/clients" role="search" className="client-desktop-filters">
      <label className="client-search">Cari client<input className="ui-input" name="q" type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nama brand, client, atau kontak…" /></label>
      {advanced}{hidden}<button className="ui-button" type="submit">Terapkan filter</button><Link className="client-reset" href={`/clients?view=${filters.view}`}>Hapus filter</Link>
    </form>
    <div className="client-mobile-toolbar"><form action="/clients" role="search"><label className="client-search"><span className="visually-hidden">Cari client</span><input className="ui-input" name="q" type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari client…" /></label>{hidden}{Object.entries(filters).filter(([k])=>!['q','view'].includes(k)).map(([k,v])=><input key={k} type="hidden" name={k} value={v}/>)}<button type="submit" className="ui-button">Cari</button></form><button className="ui-button" type="button" onClick={()=>setOpen(true)}>Filter{active ? ` (${active})` : ''}</button></div>
    <div className="client-directory-overlay client-filter-overlay">
      <Drawer open={open} onClose={()=>setOpen(false)} title="Filter client" closeLabel="Tutup"><form action="/clients" className="client-filter-drawer-form"><input type="hidden" name="q" value={search}/>{advanced}{hidden}<div className="client-filter-drawer-actions"><Link className="ui-button" href={`/clients?view=${filters.view}`}>Hapus filter</Link><button className="ui-button ui-button-primary" type="submit">Terapkan filter</button></div></form></Drawer>
    </div>
  </div>;
}
