import { createHash } from "node:crypto";

export const DEMO_MARKER = "[SIMULASI BABE AGENCY]";
const namespace = "babe-agency-local-demo-v1";

export function demoId(kind, key) {
  const bytes = createHash("sha1").update(`${namespace}:${kind}:${key}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function dayFromNow(offset) {
  const date = new Date(Date.now() + 7 * 60 * 60 * 1000);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function dateTimeFromNow(offset, hour = 10) {
  return `${dayFromNow(offset)}T${String(hour).padStart(2, "0")}:00:00+07:00`;
}

const coreClients = [
  {
    key: "saji-senja", client_name: "PT Rasa Senja Nusantara", brand_name: "Saji Senja",
    industry: "Food & Beverage", contact_person: "Nadia Prameswari", email: "nadia@sajisenja.example.test",
    phone: "+62 000 0000 1001", address: "Jl. Rasa Arunika No. 18, Bandung (alamat simulasi)", status: "active",
    description: "Kedai comfort food rumahan dengan menu musiman dan bahan lokal.",
    personality: "Hangat, optimistis, akrab", audience: "Profesional muda dan keluarga muda usia 22-38 tahun di Bandung.",
    positioning: "Comfort food lokal yang terasa seperti pulang ke rumah.", notes: "Menguji konten menu, UGC, dan promosi akhir pekan.",
    business: "Restoran casual dining dengan layanan dine-in dan pesan antar.", objectives: "Meningkatkan kunjungan akhir pekan dan pesanan menu musiman.",
    pains: "Calon pelanggan belum mengenal variasi menu dan jam ramai.", voice: "Akrab, menggugah selera, tidak berlebihan.",
    competitors: ["Dapur Purnama (fiktif)", "Ruang Rasa (fiktif)"],
    pillars: [
      ["Menu Musiman", "Cerita bahan lokal dan menu yang berganti.", ["Panen bulan ini", "Menu kolaborasi petani", "Behind the recipe"]],
      ["Cerita Meja", "Momen makan bersama yang dekat dengan keseharian.", ["Makan siang tim", "Menu keluarga", "Cerita pelanggan"]],
      ["Dapur Terbuka", "Proses dapur, kru, dan standar penyajian.", ["Persiapan pagi", "Kenalan dengan chef", "Plating 30 detik"]],
    ],
  },
  {
    key: "tenun-ara", client_name: "CV Ara Busana Karya", brand_name: "Tenun Ara",
    industry: "Fashion", contact_person: "Mika Adinata", email: "mika@tenunara.example.test",
    phone: "+62 000 0000 1002", address: "Jl. Kain Lembayung No. 7, Yogyakarta (alamat simulasi)", status: "active",
    description: "Label pakaian kontemporer yang mengolah motif tenun secara modern.",
    personality: "Ekspresif, berbudaya, percaya diri", audience: "Pencinta desain lokal usia 24-40 tahun yang mencari busana serbaguna.",
    positioning: "Busana modern dengan detail tekstil lokal yang dibuat bertanggung jawab.", notes: "Uji filter kategori fashion dan materi kampanye peluncuran.",
    business: "Brand pakaian skala kecil dengan koleksi terbatas dan penjualan daring.", objectives: "Memperluas jangkauan koleksi baru dan mendorong kunjungan katalog.",
    pains: "Nilai pengerjaan dan detail bahan belum terlihat di foto produk.", voice: "Editorial, percaya diri, tetap mudah dipahami.",
    competitors: ["Studio Perca (fiktif)", "Loka Garis (fiktif)"],
    pillars: [
      ["Detail Kain", "Menyorot tekstur, motif, dan proses pengerjaan.", ["Makna motif", "Detail jahitan", "Proses pewarnaan"]],
      ["Cara Pakai", "Inspirasi styling untuk berbagai kesempatan.", ["Satu outer tiga gaya", "Capsule wardrobe", "Look akhir pekan"]],
      ["Pembuat Cerita", "Profil pengrajin dan perjalanan material.", ["Kenalan dengan penenun", "Asal benang", "Cerita studio"]],
    ],
  },
  {
    key: "embun-lab", client_name: "PT Embun Botanika Indonesia", brand_name: "Embun Lab",
    industry: "Beauty & Skincare", contact_person: "Salma Kirana", email: "salma@embunlab.example.test",
    phone: "+62 000 0000 1003", address: "Jl. Botanika Pagi No. 26, Jakarta (alamat simulasi)", status: "active",
    description: "Perawatan kulit sederhana dengan fokus edukasi dan rutinitas konsisten.",
    personality: "Tenang, transparan, suportif", audience: "Dewasa muda usia 20-34 tahun dengan rutinitas perawatan praktis.",
    positioning: "Skincare harian yang jelas langkahnya dan jujur penjelasannya.", notes: "Tidak membuat klaim medis; semua manfaat dikomunikasikan secara hati-hati.",
    business: "Merek perawatan kulit direct-to-consumer dengan rangkaian produk esensial.", objectives: "Membangun pemahaman bahan dan meningkatkan pembelian ulang.",
    pains: "Audiens bingung memilih urutan produk dan sering mendapat informasi simpang siur.", voice: "Informatif, lembut, berbasis fakta, tidak menjanjikan hasil instan.",
    competitors: ["Kulit Cerah Studio (fiktif)", "Rona Botanika (fiktif)"],
    pillars: [
      ["Kenali Bahan", "Penjelasan bahan dan fungsi kosmetik secara proporsional.", ["Cara membaca label", "Fungsi humektan", "Tanya formulator"]],
      ["Rutinitas Realistis", "Kebiasaan sederhana yang mudah konsisten.", ["Rutinitas pagi", "Layering dasar", "Travel essentials"]],
      ["Transparansi Produk", "Konteks formulasi, pemakaian, dan batasan produk.", ["Cara pakai", "FAQ tekstur", "Kemasan dan penyimpanan"]],
    ],
  },
  {
    key: "kelas-lentera", client_name: "Yayasan Lentera Belajar Mandiri", brand_name: "Kelas Lentera",
    industry: "Education", contact_person: "Rafi Mahendra", email: "rafi@kelaslentera.example.test",
    phone: "+62 000 0000 1004", address: "Jl. Pustaka Ceria No. 12, Semarang (alamat simulasi)", status: "active",
    description: "Platform kelas belajar kreatif untuk pelajar dan keluarga.",
    personality: "Mendorong rasa ingin tahu, ramah, inklusif", audience: "Orang tua dan pelajar usia 10-17 tahun di kota-kota besar.",
    positioning: "Belajar keterampilan baru lewat kelas kecil yang menyenangkan.", notes: "Contoh konten memakai nama dan hasil belajar fiktif.",
    business: "Penyelenggara kelas daring dan lokakarya akhir pekan.", objectives: "Meningkatkan pendaftaran kelas percobaan dan keterlibatan komunitas.",
    pains: "Orang tua sulit membedakan kelas yang sesuai dengan minat anak.", voice: "Jelas, suportif, mengundang eksplorasi.",
    competitors: ["Ruang Tumbuh Kecil (fiktif)", "Studio Belajar Ceria (fiktif)"],
    pillars: [
      ["Belajar Bareng", "Cuplikan metode belajar dan proyek kelas.", ["Eksperimen sederhana", "Proyek ilustrasi", "Kelas coding mini"]],
      ["Tips Pendamping", "Panduan praktis untuk orang tua dan mentor.", ["Membuat jadwal belajar", "Pertanyaan pemantik", "Apresiasi proses"]],
      ["Karya Peserta", "Apresiasi proses dan karya peserta fiktif.", ["Galeri proyek", "Cerita mentor", "Sebelum-sesudah karya"]],
    ],
  },
  {
    key: "nusa-labs", client_name: "PT Nusa Awan Teknologi", brand_name: "Nusa Labs",
    industry: "Technology", contact_person: "Dimas Arvian", email: "dimas@nusalabs.example.test",
    phone: "+62 000 0000 1005", address: "Jl. Inovasi Digital No. 31, Jakarta (alamat simulasi)", status: "active",
    description: "SaaS fiktif untuk membantu tim usaha kecil mengatur operasional harian.",
    personality: "Cerdas, lugas, kolaboratif", audience: "Pemilik usaha dan tim operasional usia 25-45 tahun.",
    positioning: "Perangkat kerja sederhana agar tim kecil bisa fokus pada pelanggan.", notes: "Seluruh contoh fitur dan metrik pada data ini bersifat simulasi.",
    business: "Perusahaan perangkat lunak berlangganan untuk UMKM.", objectives: "Meningkatkan demo produk dan pemahaman use case.",
    pains: "Calon pengguna menganggap perpindahan sistem terlalu rumit.", voice: "Ringkas, praktis, tidak menggunakan jargon yang tidak perlu.",
    competitors: ["Operasi Rapi (fiktif)", "Papan Kerja Kecil (fiktif)"],
    pillars: [
      ["Alur Kerja", "Contoh alur operasional usaha kecil.", ["Checklist pembukaan", "Serah terima shift", "Ringkasan mingguan"]],
      ["Fitur dalam Konteks", "Demo fitur melalui skenario sehari-hari.", ["Atur pengingat", "Ringkas tugas", "Mulai dari template"]],
      ["Catatan Produk", "Pembaruan dan keputusan produk dengan bahasa lugas.", ["Catatan versi", "Tanya tim produk", "Keamanan akun"]],
    ],
  },
  {
    key: "ruang-rumpun", client_name: "PT Rumpun Hidup Seimbang", brand_name: "Ruang Rumpun",
    industry: "Lifestyle", contact_person: "Alya Sasmita", email: "alya@ruangrumpun.example.test",
    phone: "+62 000 0000 1006", address: "Jl. Teduh Harian No. 9, Bogor (alamat simulasi)", status: "lead",
    description: "Media gaya hidup fiktif seputar kebiasaan kecil, rumah, dan komunitas.",
    personality: "Membumi, reflektif, penuh rasa ingin tahu", audience: "Pekerja urban usia 23-38 tahun yang mencari rutinitas lebih seimbang.",
    positioning: "Inspirasi gaya hidup yang berangkat dari kebiasaan kecil dan nyata.", notes: "Status prospek dipakai untuk menguji filter Client Directory.",
    business: "Media digital dan komunitas lokakarya gaya hidup.", objectives: "Menguji format editorial dan pertumbuhan newsletter.",
    pains: "Topik gaya hidup mudah terasa generik dan sulit dibedakan.", voice: "Hangat, observasional, tidak menggurui.",
    competitors: ["Hari Pelan (fiktif)", "Kabar Rumah (fiktif)"],
    pillars: [
      ["Ritual Kecil", "Kebiasaan ringan yang realistis dilakukan.", ["Jeda lima menit", "Ritual pagi", "Catatan pekan"]],
      ["Ruang Bertumbuh", "Ide menata ruang dan rutinitas.", ["Sudut baca", "Meja kerja", "Declutter ringan"]],
      ["Cerita Komunitas", "Pengalaman komunitas dan agenda lokal.", ["Kenalan anggota", "Agenda akhir pekan", "Rekomendasi lokal"]],
    ],
  },
  {
    key: "pasar-pendar", client_name: "PT Pendar Niaga Bersama", brand_name: "Pasar Pendar",
    industry: "Retail", contact_person: "Keanu Wicaksono", email: "keanu@pasarpendar.example.test",
    phone: "+62 000 0000 1007", address: "Jl. Niaga Pendar No. 44, Surabaya (alamat simulasi)", status: "active",
    description: "Toko kurasi perlengkapan rumah dari produsen lokal fiktif.",
    personality: "Cermat, ceria, mendukung pembuat lokal", audience: "Penghuni rumah pertama dan pencari hadiah usia 24-42 tahun.",
    positioning: "Pilihan benda fungsional yang dirancang pembuat lokal.", notes: "Nama pemasok dan seluruh referensi produk di fixture adalah rekaan.",
    business: "Toko daring multi-brand dengan katalog pilihan dan kampanye musiman.", objectives: "Meningkatkan penemuan produk dan kunjungan halaman kategori.",
    pains: "Katalog yang beragam membuat pelanggan sulit menemukan produk sesuai kebutuhan.", voice: "Ramah, membantu, informatif soal ukuran dan bahan.",
    competitors: ["Pilih Rumah (fiktif)", "Etalase Lokal (fiktif)"],
    pillars: [
      ["Panduan Pilih", "Konten bantu memilih berdasarkan kebutuhan.", ["Panduan ukuran", "Bahan dan perawatan", "Pilihan hadiah"]],
      ["Cerita Pembuat", "Profil maker dan proses produksi.", ["Studio keramik", "Asal material", "Cerita desain"]],
      ["Rumah Sehari-hari", "Inspirasi pemakaian produk di ruang nyata.", ["Meja mungil", "Sudut dapur", "Ruang sewa"]],
    ],
  },
  {
    key: "senandika-stay", client_name: "PT Senandika Wisata Tenang", brand_name: "Senandika Stay",
    industry: "Hospitality", contact_person: "Tara Puspita", email: "tara@senandikastay.example.test",
    phone: "+62 000 0000 1008", address: "Jl. Kabut Pagi No. 5, Malang (alamat simulasi)", status: "inactive",
    description: "Penginapan butik fiktif untuk perjalanan singkat dan kegiatan kelompok kecil.",
    personality: "Tenang, penuh perhatian, lokal", audience: "Pasangan dan kelompok kecil usia 27-48 tahun yang mencari rehat singkat.",
    positioning: "Tempat singgah tenang dengan pengalaman lokal yang dikurasi.", notes: "Status nonaktif untuk menguji filter; tidak ada reservasi nyata.",
    business: "Penginapan butik dengan paket menginap dan aktivitas lokal.", objectives: "Menguji cerita pengalaman, fasilitas, dan panduan perjalanan.",
    pains: "Calon tamu memerlukan gambaran fasilitas dan perjalanan sebelum memesan.", voice: "Tenang, deskriptif, jelas tentang fasilitas.",
    competitors: ["Pondok Kabut (fiktif)", "Jeda Lereng (fiktif)"],
    pillars: [
      ["Ruang Menginap", "Detail ruang dan fasilitas secara transparan.", ["Room tour", "Fasilitas kamar", "Persiapan kedatangan"]],
      ["Jelajah Sekitar", "Panduan lokasi dan pengalaman lokal.", ["Rute pagi", "Warung sekitar", "Agenda hujan"]],
      ["Jeda Bermakna", "Cerita kegiatan dan pengalaman tamu fiktif.", ["Ritual sore", "Lokakarya kecil", "Akhir pekan santai"]],
    ],
  },
];

const additionalClientProfiles = [
  ["pagi-pangan", "PT Pagi Pangan Ceria", "Pagi Pangan", "Food & Beverage", "Dara Wulandari", "Jakarta", "active", "Kedai sarapan berbasis biji-bijian dan racikan lokal.", "Meningkatkan pesanan sarapan dan pengenalan menu mingguan.", "Pelanggan belum melihat pilihan sarapan praktis selain menu cepat saji.", "Sarapan lokal yang praktis untuk memulai hari."],
  ["mangkuk-rona", "CV Mangkuk Rona Kuliner", "Mangkuk Rona", "Food & Beverage", "Bima Aksara", "Depok", "active", "Dapur rice bowl dengan pilihan lauk rumahan.", "Menguji paket makan siang dan pelanggan berulang.", "Pilihan menu makan siang terasa serupa dan kurang personal.", "Mangkuk makan siang yang akrab dengan rasa rumahan."],
  ["sora-studio", "PT Sora Rupa Busana", "Sora Studio", "Fashion", "Citra Laras", "Bandung", "active", "Studio busana ringan untuk kebutuhan kerja dan akhir pekan.", "Mengenalkan koleksi transisi dan panduan ukuran.", "Pelanggan sulit membayangkan jatuh bahan dari foto katalog.", "Busana sehari-hari dengan potongan bersih dan bahan nyaman."],
  ["pilin-wear", "CV Pilin Tekstil Kreatif", "Pilin Wear", "Fashion", "Arga Putra", "Solo", "active", "Label aksesori kain dan pakaian kasual buatan lokal.", "Menguji cerita proses dan hadiah koleksi.", "Proses handmade dan waktu pengerjaan kurang dipahami calon pembeli.", "Produk tekstil lokal dengan detail buatan tangan yang terlihat."],
  ["rona-botanika", "PT Rona Botanika Sehat", "Rona Botanika", "Beauty & Skincare", "Laras Ayuning", "Tangerang", "active", "Rangkaian body care dengan aroma lembut dan rutinitas sederhana.", "Meningkatkan pemahaman cara pakai dan kunjungan katalog.", "Pilihan aroma dan tekstur sulit dibayangkan dari katalog.", "Perawatan tubuh harian dengan informasi yang jernih."],
  ["arah-skin", "CV Arah Kulit Indonesia", "Arah Skin", "Beauty & Skincare", "Niko Pradana", "Bekasi", "active", "Brand perawatan dasar untuk rutinitas kulit minimal.", "Membangun edukasi pemakaian dan FAQ produk.", "Audiens mengharapkan hasil instan dari komunikasi skincare.", "Langkah perawatan dasar yang transparan dan mudah diikuti."],
  ["kawan-karya", "Yayasan Kawan Karya Belajar", "Kawan Karya", "Education", "Intan Fadila", "Malang", "active", "Komunitas lokakarya seni dan keterampilan untuk remaja.", "Mendorong pendaftaran lokakarya pengantar.", "Keluarga belum memahami proses dan tingkat kelas.", "Ruang belajar kreatif dengan apresiasi pada proses."],
  ["loka-kelas", "PT Loka Kelas Nusantara", "Loka Kelas", "Education", "Yoga Prasetyo", "Yogyakarta", "active", "Kelas singkat daring untuk keterampilan kreatif pemula.", "Menguji topik kelas dan format pengenalan mentor.", "Calon peserta belum tahu tingkat kesulitan dan hasil belajar.", "Kelas singkat yang membuat keterampilan baru terasa terjangkau."],
  ["awan-rapi", "PT Awan Rapi Digital", "Awan Rapi", "Technology", "Sinta Mahesa", "Jakarta", "active", "Aplikasi fiktif untuk mengelola jadwal dan tugas tim lapangan.", "Meningkatkan permintaan demo dan kejelasan use case.", "Tim operasional khawatir aplikasi sulit dipakai saat bergerak.", "Alat kerja ringkas untuk tim yang banyak bekerja di lapangan."],
  ["saku-data", "PT Saku Data Karya", "Saku Data", "Technology", "Fajar Ramli", "Surabaya", "lead", "Layanan dashboard fiktif untuk ringkasan penjualan usaha kecil.", "Menguji narasi dashboard dan pendaftaran demo.", "Pemilik usaha kewalahan membaca banyak angka tanpa konteks.", "Ringkasan usaha yang membantu tim melihat langkah berikutnya."],
  ["sehari-saja", "CV Sehari Saja Studio", "Sehari Saja", "Lifestyle", "Maya Pertiwi", "Bandung", "active", "Studio editorial tentang kebiasaan kreatif dan kehidupan kota.", "Membangun keterlibatan komunitas melalui cerita mingguan.", "Konten inspirasi mudah terasa tidak realistis untuk rutinitas padat.", "Ide keseharian yang ringan, realistis, dan mudah dicoba."],
  ["karsa-hidup", "PT Karsa Hidup Bersama", "Karsa Hidup", "Lifestyle", "Tio Wirawan", "Bogor", "active", "Komunitas gaya hidup berkelanjutan dan kegiatan warga.", "Mengenalkan agenda komunitas dan cerita anggota.", "Aksi berkelanjutan terasa rumit untuk dimulai sendiri.", "Kebiasaan bersama yang bertumbuh dari langkah kecil."],
  ["pendar-pilih", "PT Pendar Pilih Dagang", "Pendar Pilih", "Retail", "Nisa Utami", "Semarang", "active", "Toko kurasi perlengkapan perjalanan dan aktivitas luar ruang.", "Meningkatkan penemuan kategori dan panduan pemilihan produk.", "Pelanggan kesulitan membandingkan fungsi dan ukuran produk.", "Perlengkapan terpilih dengan panduan yang membantu."],
  ["rumah-reka", "CV Rumah Reka Lokal", "Rumah Reka", "Retail", "Bagas Santoso", "Yogyakarta", "inactive", "Katalog dekorasi rumah dari maker independen fiktif.", "Menguji format panduan produk dan cerita maker.", "Produk handmade memiliki variasi ukuran yang belum tergambar.", "Benda rumah fungsional dengan kisah pembuat yang jelas."],
  ["kabin-rintik", "PT Kabin Rintik Permai", "Kabin Rintik", "Hospitality", "Elma Safira", "Bogor", "active", "Penginapan kabin fiktif untuk perjalanan singkat di alam.", "Meningkatkan pemahaman fasilitas dan panduan kedatangan.", "Tamu perlu informasi akses dan fasilitas sebelum merencanakan perjalanan.", "Jeda singkat di alam dengan informasi perjalanan yang transparan."],
  ["jeda-pesisir", "CV Jeda Pesisir Wisata", "Jeda Pesisir", "Hospitality", "Reno Akbar", "Banyuwangi", "active", "Homestay fiktif dengan agenda jelajah pesisir setempat.", "Menguji cerita aktivitas lokal dan panduan musim kunjungan.", "Calon tamu belum mengetahui pilihan aktivitas sesuai musim.", "Pengalaman pesisir lokal yang dirancang dengan ritme santai."],
].map((row, index) => {
  const [key, client_name, brand_name, industry, contact_person, city, status, description, objectives, pains, positioning] = row;
  const base = coreClients[index % coreClients.length];
  return {
    ...base,
    key,
    client_name,
    brand_name,
    industry,
    contact_person,
    email: `kontak.${key}@babe-demo.example.test`,
    phone: `+62 000 0000 ${String(index + 1009)}`,
    address: `Jl. ${brand_name} No. ${index + 14}, ${city} (alamat simulasi)`,
    status,
    description,
    objectives,
    pains,
    positioning,
    notes: `${DEMO_MARKER} Profil dan ringkasan ${brand_name} dibuat untuk pengujian lokal.`,
    business: `${description} Seluruh nama produk, fitur, dan layanan bersifat fiktif.`,
    competitors: [`Studio ${brand_name} (fiktif)`, `Ruang ${brand_name} (fiktif)`],
    pillars: base.pillars.map(([name, pillarDescription, topics]) => [
      `${name}: ${brand_name}`,
      `${brand_name}: ${pillarDescription}`,
      topics.map((topic) => `${topic} - ${brand_name}`),
    ]),
  };
});

export const clients = [...coreClients, ...additionalClientProfiles];

export const packages = [
  { key: "social-starter", package_name: "[SIMULASI] Social Media Starter", price: 6500000, scope: "Strategi dan pengelolaan satu kanal sosial.", frequency: "12 konten feed/reels dan 8 story per bulan.", deliverables: "Kalender bulanan, copywriting, desain ringan, moderasi dasar, ringkasan performa." },
  { key: "content-engine", package_name: "[SIMULASI] Content Engine", price: 12500000, scope: "Produksi konten bulanan untuk dua kanal.", frequency: "16 konten, satu sesi produksi, dan 12 story per bulan.", deliverables: "Pra-produksi, foto/video pendek, editing, caption, revisi terjadwal." },
  { key: "brand-direction", package_name: "[SIMULASI] Brand Direction", price: 18000000, scope: "Penyegaran identitas dan arahan kreatif.", frequency: "Sprint 4 minggu, satu sesi lokakarya, dua putaran revisi.", deliverables: "Brand audit, moodboard, panduan visual ringkas, template sosial." },
  { key: "digital-growth", package_name: "[SIMULASI] Digital Growth", price: 15000000, scope: "Perencanaan kampanye digital dan optimasi kanal.", frequency: "Perencanaan bulanan, dua checkpoint, laporan bulanan.", deliverables: "Rencana kanal, variasi materi, optimasi organik, rekomendasi eksperimen." },
  { key: "campaign-launch", package_name: "[SIMULASI] Campaign Launch", price: 22000000, scope: "Kampanye peluncuran lintas kanal.", frequency: "Kampanye 6 minggu, 1 konsep utama, 3 fase komunikasi.", deliverables: "Big idea, key visual, content kit, kalender publikasi, evaluasi simulasi." },
];

export const projects = [
  { key: "saji-menu", client: "saji-senja", name: "Musim Rasa di Meja", category: "Campaign", description: "Kampanye menu lokal untuk periode menu musiman.", objective: "Mendorong awareness menu baru dan kunjungan akhir pekan.", concept: "Setiap menu berangkat dari cerita bahan dan kebiasaan makan bersama.", deliverables: "Konsep, 6 video pendek, 8 aset sosial, kalender publikasi.", outcome: "Simulasi: jangkauan kampanye +28% dan simpan konten +17%." },
  { key: "saji-photo", client: "saji-senja", name: "Dapur Sebelum Buka", category: "Photography", description: "Sesi foto editorial proses dapur dan suasana restoran.", objective: "Membangun bank visual autentik untuk kanal sosial.", concept: "Cahaya pagi, detail bahan, dan momen persiapan kru.", deliverables: "18 foto pilihan dan 4 crop vertikal.", outcome: "Simulasi: aset dipakai pada 3 kanal selama satu kuartal." },
  { key: "ara-capsule", client: "tenun-ara", name: "Koleksi Garis Pulang", category: "Branding", description: "Arahan kreatif dan kampanye koleksi capsule.", objective: "Menjelaskan nilai bahan dan fleksibilitas koleksi.", concept: "Editorial kontemporer dengan detail tenun sebagai aksen utama.", deliverables: "Moodboard, key visual, 10 aset sosial, lookbook digital.", outcome: "Simulasi: klik katalog naik 21% selama kampanye." },
  { key: "embun-routine", client: "embun-lab", name: "Rutinitas Tanpa Rumit", category: "Social Media Content", description: "Seri edukasi penggunaan produk dengan bahasa sederhana.", objective: "Meningkatkan pemahaman urutan pakai dan bahan.", concept: "Pertanyaan sehari-hari dijawab formulator secara singkat.", deliverables: "8 carousel edukasi dan 5 video Q&A.", outcome: "Simulasi: completion rate video +19%." },
  { key: "lentera-weekend", client: "kelas-lentera", name: "Akhir Pekan Penuh Coba", category: "Videography", description: "Video pengenalan lokakarya kreatif untuk keluarga.", objective: "Mendorong pendaftaran kelas percobaan.", concept: "Montase proses belajar, bukan hanya hasil akhir.", deliverables: "3 video vertikal dan 1 video recap.", outcome: "Simulasi: pertanyaan pendaftaran meningkat 24%." },
  { key: "nusa-demo", client: "nusa-labs", name: "Satu Hari Lebih Rapi", category: "Campaign", description: "Demo produk lewat cerita alur kerja usaha kecil.", objective: "Meningkatkan permintaan demo produk.", concept: "Skenario operasional sederhana dengan tampilan produk fiktif.", deliverables: "Demo video, 5 carousel, landing visual kit.", outcome: "Simulasi: completion demo +15%." },
  { key: "rumpun-notes", client: "ruang-rumpun", name: "Catatan Ritme Harian", category: "Graphic Design", description: "Sistem editorial visual untuk konten kebiasaan harian.", objective: "Menguji konsistensi format dan keterbacaan.", concept: "Tipografi lapang dan palet lembut untuk catatan singkat.", deliverables: "12 template sosial dan panduan penggunaan.", outcome: "Simulasi: interaksi simpan konten +12%." },
  { key: "pendar-makers", client: "pasar-pendar", name: "Benda Baik, Cerita Baik", category: "Photography", description: "Potret maker dan produk untuk kurasi katalog lokal.", objective: "Meningkatkan penemuan produk dan cerita pembuat.", concept: "Foto produk di ruang kerja maker dengan cahaya natural.", deliverables: "15 foto produk, 5 profil maker, crop katalog.", outcome: "Simulasi: klik halaman kategori +18%." },
  { key: "senandika-guide", client: "senandika-stay", name: "Panduan Rehat di Lereng", category: "Social Media Content", description: "Panduan pengalaman menginap dan aktivitas sekitar.", objective: "Memberi gambaran menginap yang transparan.", concept: "Cerita satu hari dari tiba hingga pulang.", deliverables: "6 carousel panduan dan 3 video pendek.", outcome: "Simulasi: durasi kunjungan profil +14%." },
  { key: "saji-identity", client: "saji-senja", name: "Aksen Visual Menu Senja", category: "Graphic Design", description: "Paket grafis promosi menu bulanan yang fleksibel.", objective: "Mempercepat produksi materi promo.", concept: "Grid modular dengan aksen warna bahan musiman.", deliverables: "8 template feed, story, dan menu digital.", outcome: "Simulasi: waktu adaptasi materi turun 30%." },
];

export const portfolioItems = [
  { key: "work-01", client: "saji-senja", project: "saji-menu", title: "Menu Lokal, Cerita Baru", category: "Campaign", platform: "Instagram", published: true, featured: true, outcome: "Simulasi: jangkauan kampanye +28%." },
  { key: "work-02", client: "saji-senja", project: "saji-photo", title: "Persiapan Dapur Pagi", category: "Photography", platform: "Instagram", published: true, featured: false, outcome: "Simulasi: 18 foto dipakai lintas kanal." },
  { key: "work-03", client: "tenun-ara", project: "ara-capsule", title: "Garis Pulang: Lookbook", category: "Branding", platform: "Instagram", published: true, featured: true, outcome: "Simulasi: klik katalog +21%." },
  { key: "work-04", client: "embun-lab", project: "embun-routine", title: "Layering Dasar Skincare", category: "Social Media Content", platform: "TikTok", published: true, featured: true, outcome: "Simulasi: completion rate +19%." },
  { key: "work-05", client: "kelas-lentera", project: "lentera-weekend", title: "Belajar Lewat Proyek", category: "Videography", platform: "TikTok", published: true, featured: false, outcome: "Simulasi: pendaftaran kelas coba +24%." },
  { key: "work-06", client: "nusa-labs", project: "nusa-demo", title: "Alur Kerja Satu Hari", category: "Campaign", platform: "LinkedIn", published: true, featured: true, outcome: "Simulasi: completion demo +15%." },
  { key: "work-07", client: "ruang-rumpun", project: "rumpun-notes", title: "Ritual Kecil Pekanan", category: "Graphic Design", platform: "Instagram", published: true, featured: false, outcome: "Simulasi: simpan konten +12%." },
  { key: "work-08", client: "pasar-pendar", project: "pendar-makers", title: "Studio Pembuat Lokal", category: "Photography", platform: "Instagram", published: true, featured: true, outcome: "Simulasi: klik kategori +18%." },
  { key: "work-09", client: "senandika-stay", project: "senandika-guide", title: "Panduan Akhir Pekan", category: "Social Media Content", platform: "Pinterest", published: true, featured: false, outcome: "Simulasi: kunjungan profil +14%." },
  { key: "work-10", client: "saji-senja", project: "saji-identity", title: "Template Menu Musiman", category: "Graphic Design", platform: "Instagram", published: true, featured: false, outcome: "Simulasi: adaptasi materi 30% lebih cepat." },
  { key: "work-11", client: "tenun-ara", project: null, title: "Detail Tenun dalam Gerak", category: "Videography", platform: "TikTok", published: false, featured: false, outcome: "Simulasi: draf menunggu jadwal publikasi." },
  { key: "work-12", client: "embun-lab", project: null, title: "Tanya Formulator: Tekstur", category: "Other Projects", platform: "Instagram", published: false, featured: false, outcome: "Simulasi: materi masih dalam review." },
];

const contentStages = ["idea", "idea", "brief", "brief", "brief", "in_production", "published", "published", "in_production", "internal_review", "internal_review", "client_review", "client_review", "approved", "approved", "approved", "published", "in_production", "completed", "completed"];
const contentTitles = [
  "Menu musiman dari kebun sekitar", "Tiga cara menikmati menu berbagi", "Cerita motif koleksi terbaru", "Styling satu outer untuk tiga agenda",
  "Mengenal bahan humektan", "Rutinitas pagi tiga langkah", "Proses persiapan kelas akhir pekan", "Cara memilih kelas percobaan",
  "Checklist operasional sebelum buka", "Demo ringkasan tugas tim", "Panduan membuat jeda kerja", "Sudut baca di ruang mungil",
  "Panduan memilih hadiah rumah", "Cerita studio pembuat keramik", "Room tour kabin simulasi", "Rute pagi di sekitar penginapan",
  "Cerita bahan menu bulan ini", "Tanya formulator: cara pakai", "Kenalan dengan mentor kelas", "Template jadwal mingguan",
];
const platforms = ["Instagram", "TikTok", "LinkedIn", "YouTube"];

export const contentPlans = contentTitles.map((title, index) => ({
  key: `content-${String(index + 1).padStart(2, "0")}`,
  client: clients[index % clients.length].key,
  title,
  content_type: index % 3 === 0 ? "Reels" : index % 3 === 1 ? "Carousel" : "Story",
  platform: platforms[index % platforms.length],
  status: contentStages[index],
  priority: index % 3 + 1,
  dueOffset: index - 3,
}));

export const contentIdeas = [
  ["idea-01", "Menu di balik bahan lokal", "saji-senja", 0], ["idea-02", "Satu kain, dua suasana", "tenun-ara", 2],
  ["idea-03", "Mitos dan fakta membaca label", "embun-lab", 1], ["idea-04", "Eksperimen warna untuk pemula", "kelas-lentera", 0],
  ["idea-05", "Serah terima shift yang jelas", "nusa-labs", 0], ["idea-06", "Ritual merapikan meja", "ruang-rumpun", 1],
  ["idea-07", "Panduan memilih bahan", "pasar-pendar", 0], ["idea-08", "Agenda santai saat hujan", "senandika-stay", 2],
].map(([key, title, client, pillarIndex]) => ({ key, title, client, pillarIndex: Number(pillarIndex) }));

export const workItems = Array.from({ length: 20 }, (_, index) => ({
  key: `work-task-${String(index + 1).padStart(2, "0")}`,
  client: clients[index % clients.length].key,
  content: contentPlans[index].key,
  title: [
    "Menyusun arahan kreatif", "Menulis naskah video", "Menyiapkan moodboard", "Mengambil foto produk", "Menyunting video vertikal",
    "Membuat desain carousel", "Review caption dan CTA", "Pengecekan fakta dan klaim", "Approval internal materi", "Mengirim materi untuk approval",
    "Revisi berdasarkan catatan", "Menjadwalkan publikasi", "Memeriksa tautan dan tag", "Finalisasi aset kampanye", "Menyusun laporan mingguan",
    "Menyiapkan shot list", "Mengecek konsistensi visual", "Menulis alt text", "Menyiapkan versi story", "Rekap hasil publikasi",
  ][index],
  status: ["todo", "in_progress", "review", "revision", "done"][index % 5],
  priority: ["low", "medium", "high"][index % 3],
  startOffset: index - 5,
  dueOffset: index - 4,
}));

export const reports = clients.map((client, index) => ({
  key: `report-${client.key}`,
  client: client.key,
  periodMonthsAgo: (index % 3) + 1,
}));

export const fixtureCounts = {
  clients: clients.length,
  clientBriefs: clients.length,
  clientProfiles: clients.length,
  contentPillars: clients.reduce((sum, client) => sum + client.pillars.length, 0),
  packages: packages.length,
  clientPackageAssignments: clients.length,
  portfolioProjects: projects.length,
  portfolioItems: portfolioItems.length,
  contentIdeas: contentIdeas.length,
  contentPlans: contentPlans.length,
  workItems: workItems.length,
  publishingSchedules: contentPlans.filter((content) => ["approved", "published"].includes(content.status)).length,
  contentApprovals: contentPlans.reduce((sum, content) => sum + (
    content.status === "internal_review" ? 1 :
      ["client_review", "approved", "published"].includes(content.status) ? 2 : 0
  ), 0),
  productionSchedules: workItems.length,
  reports: reports.length,
};
