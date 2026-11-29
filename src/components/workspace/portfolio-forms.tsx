import type { ReactNode } from 'react';
import { Input, Select, Textarea } from '@/components/ui';
import {
  savePortfolioDetails,
  savePortfolioItem,
  savePortfolioProject,
} from '@/app/actions/portfolio-actions';
import {
  portfolioCategories,
  type Media,
  type PortfolioItem,
  type PortfolioProfile,
  type PortfolioProject,
} from '@/lib/portfolio';
import { PortfolioSubmit } from './portfolio-submit';

const imageMedia = (media: Media[]) =>
  media.filter((item) => item.mime_type.startsWith('image/'));

function FormSection({
  number,
  title,
  description,
  children,
  className = '',
}: {
  number: string;
  title: string;
  description: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`portfolio-form-section ${className}`.trim()}>
      <div className="portfolio-form-section-heading">
        <span className="portfolio-form-section-number">{number}</span>
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
      </div>
      <div className="portfolio-form-section-fields">{children}</div>
    </section>
  );
}

function FieldHint({ children }: { children: ReactNode }) {
  return <small className="portfolio-field-hint">{children}</small>;
}

export function PortfolioProfileDetailsForm({
  clientId,
  profile,
  media,
}: {
  clientId: string;
  profile: PortfolioProfile | null;
  media: Media[];
}) {
  const availableImages = imageMedia(media);

  return (
    <form
      action={savePortfolioDetails.bind(null, clientId)}
      className="workspace-form portfolio-form portfolio-details-form"
    >
      <div className="portfolio-form-intro">
        <h2>Detail identitas brand</h2>
        <p>
          Lengkapi panduan visual dan tautan resmi agar tim memiliki referensi
          yang sama saat mengerjakan kebutuhan brand.
        </p>
      </div>

      <FormSection
        number="01"
        title="Panduan visual"
        description="Catat karakter visual yang perlu dijaga dalam setiap materi."
      >
        <label className="field-wide">
          Tipografi brand
          <Input
            name="typography"
            maxLength={500}
            defaultValue={profile?.typography ?? ''}
            placeholder="Contoh: Heading menggunakan Playfair Display, isi menggunakan Inter"
          />
          <FieldHint>
            Tuliskan nama font atau aturan tipografi yang digunakan brand.
          </FieldHint>
        </label>

        <label className="field-wide">
          Arah visual
          <Textarea
            name="visual_direction"
            maxLength={4000}
            defaultValue={profile?.visual_direction ?? ''}
            rows={4}
            placeholder="Contoh: Fotografi natural dengan pencahayaan hangat, komposisi bersih, dan warna yang konsisten dengan identitas brand."
          />
          <FieldHint>
            Jelaskan gaya foto, warna, komposisi, suasana, atau hal yang perlu
            dihindari.
          </FieldHint>
        </label>

        <label className="field-wide">
          Referensi brand
          <Textarea
            name="references_text"
            maxLength={4000}
            defaultValue={profile?.references_text ?? ''}
            rows={4}
            placeholder="Tuliskan referensi visual, brand pembanding, tautan inspirasi, atau catatan khusus."
          />
          <FieldHint>
            Gunakan bagian ini untuk menyimpan referensi yang membantu tim
            memahami arah kreatif.
          </FieldHint>
        </label>
      </FormSection>

      <FormSection
        number="02"
        title="Aset utama"
        description="Pilih logo dan sampul dari file yang sudah tersedia di Pustaka media."
      >
        <MediaSelect
          name="logo_document_id"
          label="Logo brand"
          value={profile?.logo_document_id}
          media={availableImages}
          emptyLabel="Belum memilih logo"
          hint="Pilih file gambar yang paling sering digunakan sebagai identitas brand."
        />
        <MediaSelect
          name="cover_document_id"
          label="Sampul brand"
          value={profile?.cover_document_id}
          media={availableImages}
          emptyLabel="Belum memilih sampul"
          hint="Pilih gambar untuk mewakili brand pada area sampul portfolio."
        />
        {!availableImages.length && (
          <div className="portfolio-form-notice field-wide" role="note">
            <strong>Belum ada gambar di Pustaka media.</strong>
            <p>
              Unggah logo atau sampul melalui Pustaka media terlebih dahulu.
              Setelah tersedia, file dapat dipilih dari form ini.
            </p>
          </div>
        )}
      </FormSection>

      <FormSection
        number="03"
        title="Tautan resmi"
        description="Simpan website dan akun digital yang dapat digunakan tim sebagai rujukan."
      >
        <label className="field-wide">
          Website dan media sosial
          <Textarea
            name="links"
            defaultValue={profile?.links.join('\n') ?? ''}
            rows={4}
            placeholder={'https://websitebrand.com\nhttps://instagram.com/namabrand\nhttps://tiktok.com/@namabrand'}
          />
          <FieldHint>
            Masukkan satu tautan per baris. Sertakan alamat lengkap yang diawali
            https://.
          </FieldHint>
        </label>
      </FormSection>

      <div className="portfolio-form-actions">
        <PortfolioSubmit>Simpan detail brand</PortfolioSubmit>
      </div>
    </form>
  );
}

function MediaSelect({
  name,
  label,
  value,
  media,
  emptyLabel = 'Tanpa media',
  hint,
}: {
  name: string;
  label: string;
  value?: string | null;
  media: Media[];
  emptyLabel?: string;
  hint?: string;
}) {
  return (
    <label>
      {label}
      <Select name={name} defaultValue={value ?? ''}>
        <option value="">{emptyLabel}</option>
        {media.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </Select>
      {hint && <FieldHint>{hint}</FieldHint>}
    </label>
  );
}

export function PortfolioItemForm({
  clientId,
  item,
  projects,
  contents,
  media,
}: {
  clientId: string;
  item?: PortfolioItem;
  projects: PortfolioProject[];
  contents: { id: string; title: string; content_code: string | null }[];
  media: Media[];
}) {
  const availableProjects = projects.filter(
    (project) => !project.archived_at || project.id === item?.project_id,
  );

  return (
    <form
      action={savePortfolioItem.bind(null, clientId, item?.id ?? null)}
      className="workspace-form portfolio-form portfolio-item-form"
    >
      <div className="portfolio-form-intro">
        <h2>{item ? 'Ubah karya portfolio' : 'Tambahkan karya portfolio'}</h2>
        <p>
          Catat hasil pekerjaan yang ingin ditampilkan kepada calon client.
          Mulai dari informasi utama, lalu hubungkan dengan project dan media
          pendukung.
        </p>
      </div>

      <FormSection
        number="01"
        title="Informasi karya"
        description="Informasi dasar yang akan dikenali pengunjung portfolio."
      >
        <label>
          Judul karya
          <Input
            name="title"
            required
            maxLength={160}
            defaultValue={item?.title ?? ''}
            placeholder="Contoh: Kampanye peluncuran produk"
          />
        </label>

        <label>
          Kategori
          <Select name="category" defaultValue={item?.category ?? 'Photography'}>
            {portfolioCategories.map((category) => (
              <option key={category}>{category}</option>
            ))}
          </Select>
        </label>

        <label className="field-wide">
          Deskripsi karya
          <Textarea
            name="description"
            maxLength={4000}
            rows={4}
            defaultValue={item?.description ?? ''}
            placeholder="Ceritakan kebutuhan client, pendekatan yang digunakan, dan hasil pekerjaan."
          />
          <FieldHint>
            Deskripsi singkat membantu orang memahami konteks karya ini.
          </FieldHint>
        </label>
      </FormSection>

      <FormSection
        number="02"
        title="Hubungkan dengan pekerjaan"
        description="Hubungkan karya dengan project atau konten yang sudah tercatat."
      >
        <label>
          Kampanye atau project
          <Select name="project_id" defaultValue={item?.project_id ?? ''}>
            <option value="">Tidak terkait dengan project</option>
            {availableProjects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
                {project.archived_at ? ' (diarsipkan)' : ''}
              </option>
            ))}
          </Select>
          <FieldHint>
            Pilihan ini membantu mengelompokkan karya berdasarkan project.
          </FieldHint>
        </label>

        <label>
          Konten dari Content Planner
          <Select name="content_id" defaultValue={item?.content_id ?? ''}>
            <option value="">Bukan dari Content Planner</option>
            {contents.map((content) => (
              <option key={content.id} value={content.id}>
                {content.content_code || content.id} · {content.title}
              </option>
            ))}
          </Select>
          <FieldHint>
            Jika dipilih, karya akan merujuk ke data konten yang sama di Content
            Planner.
          </FieldHint>
        </label>

        <label>
          Tanggal selesai
          <Input
            name="completed_on"
            type="date"
            defaultValue={item?.completed_on ?? ''}
          />
        </label>

        <label>
          Platform
          <Input
            name="platform"
            maxLength={120}
            defaultValue={item?.platform ?? ''}
            placeholder="Contoh: Instagram, TikTok, Website"
          />
        </label>
      </FormSection>

      <FormSection
        number="03"
        title="Media pendukung"
        description="Pilih file dari Pustaka media untuk melengkapi tampilan karya."
      >
        <fieldset className="field-wide portfolio-media-picker">
          <legend>File yang digunakan</legend>
          {media.length ? (
            <div className="portfolio-media-picker-list">
              {media.map((file) => (
                <label key={file.id}>
                  <input
                    type="checkbox"
                    name="document_ids"
                    value={file.id}
                    defaultChecked={item?.document_ids.includes(file.id)}
                  />
                  <span className="portfolio-media-picker-copy">
                    <strong>{file.name}</strong>
                    <small>
                      {file.mime_type.startsWith('video/') ? 'Video' : 'Gambar'}
                    </small>
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <p>
              Belum ada file yang tersedia. Unggah atau pilih file melalui
              Pustaka media terlebih dahulu.
            </p>
          )}
          <FieldHint>
            Maksimal 30 file. File pertama menjadi sampul secara otomatis jika
            tidak memilih sampul lain.
          </FieldHint>
        </fieldset>

        <div className="field-wide">
          <MediaSelect
            name="cover_id"
            label="Sampul karya"
            value={item?.document_ids[0]}
            media={media}
            emptyLabel="Gunakan file pertama"
            hint="Sampul yang dipilih harus termasuk dalam daftar file yang dicentang."
          />
        </div>
      </FormSection>

      <details className="portfolio-form-advanced">
        <summary>Pengaturan publikasi dan urutan</summary>
        <p>
          Pengaturan ini digunakan untuk menentukan status dan posisi karya
          pada halaman portfolio client.
        </p>
        <div className="portfolio-form-section-fields">
          <label>
            Status publikasi
            <Select
              name="publication_status"
              defaultValue={item?.publication_status ?? 'draft'}
            >
              <option value="draft">Draft — belum ditampilkan</option>
              <option value="published">Terbit — tampil di portfolio</option>
            </Select>
            <FieldHint>
              Status ini hanya mengatur kurasi portfolio. Status di Content
              Planner tidak berubah.
            </FieldHint>
          </label>

          <label>
            Urutan tampil
            <Input
              name="sort_order"
              type="number"
              min={0}
              max={99999}
              required
              defaultValue={item?.sort_order ?? 0}
            />
            <FieldHint>
              Angka lebih kecil ditampilkan lebih dahulu.
            </FieldHint>
          </label>

          <label className="portfolio-check">
            <input type="checkbox" name="featured" defaultChecked={item?.featured} />
            <span>
              <strong>Tandai sebagai karya unggulan</strong>
              <small>
                Karya ini diprioritaskan pada bagian portfolio.
              </small>
            </span>
          </label>
        </div>
      </details>

      <div className="portfolio-form-actions">
        <PortfolioSubmit>
          {item ? 'Simpan perubahan karya' : 'Tambahkan karya'}
        </PortfolioSubmit>
      </div>
    </form>
  );
}

export function PortfolioProjectForm({
  clientId,
  project,
}: {
  clientId: string;
  project?: PortfolioProject;
}) {
  return (
    <form
      action={savePortfolioProject.bind(null, clientId, project?.id ?? null)}
      className="workspace-form portfolio-form portfolio-project-form"
    >
      <div className="portfolio-form-intro">
        <h2>{project ? 'Ubah project' : 'Buat project baru'}</h2>
        <p>
          Gunakan project untuk mengelompokkan pekerjaan dalam satu kampanye
          atau kebutuhan client.
        </p>
      </div>

      <FormSection
        number="01"
        title="Informasi project"
        description="Mulai dengan nama dan gambaran singkat project."
      >
        <label className="field-wide">
          Nama project
          <Input
            name="name"
            required
            maxLength={160}
            defaultValue={project?.name ?? ''}
            placeholder="Contoh: Kampanye Ramadan 2027"
          />
        </label>

        <label className="field-wide">
          Deskripsi kampanye
          <Textarea
            name="description"
            rows={3}
            maxLength={4000}
            defaultValue={project?.description ?? ''}
            placeholder="Jelaskan latar belakang atau kebutuhan project."
          />
        </label>

        <label>
          Tujuan
          <Textarea
            name="objective"
            rows={3}
            maxLength={4000}
            defaultValue={project?.objective ?? ''}
            placeholder="Apa yang ingin dicapai?"
          />
        </label>

        <label>
          Konsep kreatif
          <Textarea
            name="concept"
            rows={3}
            maxLength={4000}
            defaultValue={project?.concept ?? ''}
            placeholder="Jelaskan ide atau pendekatan kreatif."
          />
        </label>

        <label className="field-wide">
          Hasil pekerjaan
          <Textarea
            name="deliverables"
            rows={3}
            maxLength={4000}
            defaultValue={project?.deliverables ?? ''}
            placeholder="Contoh: 5 desain feed, 2 video Reels, dan 1 materi iklan."
          />
        </label>
      </FormSection>

      <FormSection
        number="02"
        title="Jadwal project"
        description="Tanggal bersifat opsional dan dapat dilengkapi saat informasi sudah tersedia."
      >
        <label>
          Tanggal mulai
          <Input
            type="date"
            name="starts_on"
            defaultValue={project?.starts_on ?? ''}
          />
        </label>

        <label>
          Tanggal selesai
          <Input
            type="date"
            name="ends_on"
            defaultValue={project?.ends_on ?? ''}
          />
        </label>
      </FormSection>

      <div className="portfolio-form-actions">
        <PortfolioSubmit>
          {project ? 'Simpan perubahan project' : 'Buat project'}
        </PortfolioSubmit>
      </div>
    </form>
  );
}