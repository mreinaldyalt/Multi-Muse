# Multi Muse

**Dibuat dan dimiliki oleh [@reinaldyalaratte](https://instagram.com/reinaldyalaratte).**
Lisensi **CC BY-NC-SA 4.0**: gratis dipakai dan dibagikan, **dilarang untuk tujuan komersial** (dijual, disewakan, atau masuk paket dan jasa berbayar), kredit ini wajib dicantumkan, dan hasil ubahan harus berlisensi sama. Lihat [LICENSE](LICENSE).

## Unduh

1. Ambil `Multi-Muse-x.y.z.zip` dari [halaman rilis](https://github.com/mreinaldyalt/Multi-Muse/releases/latest).
2. Ekstrak ke folder biasa, misalnya `D:\Multi Muse`. Jangan ke Program Files.
3. Buka **Multi Muse.exe**. Butuh Windows 10 atau 11. Google Chrome dipakai kalau ada; kalau tidak, Microsoft Edge bawaan Windows. Keduanya dijalankan dengan profil sendiri, terpisah dari browser harian. Hanya extension "Muse from Meta" yang butuh Chrome. Kalau Windows menampilkan peringatan SmartScreen,
   itu karena programnya tidak bertanda tangan digital: klik More info, lalu Run anyway.

Setelah itu versi baru diunduh sendiri di latar dan dipakai setelah program dimulai ulang. Semuanya bisa diatur di
**Pengaturan > Pembaruan**. Folder `data` tidak pernah disentuh pembaruan.

Proyek pribadi, tidak terkait dengan Meta. Folder `data` (login, cookie, riwayat) tidak ikut di repo ini dan jangan pernah dibagikan.

Banyak akun Muse di satu komputer, dikendalikan dari halaman `http://localhost:7788`.

## Menjalankan

Klik dua kali **Multi Muse.exe**. Untuk membukanya dari Desktop, buat shortcut; berkas exe-nya harus tetap di folder ini. Multi Muse terbuka sebagai jendela aplikasi sendiri, dan Muse tampil di dalamnya.
Kalau dijalankan dari kode sumber, butuh juga Node.js 22.18 ke atas. Berkas di halaman rilis sudah membawanya.
Program berhenti sendiri setelah jendelanya dan semua jendela Muse ditutup, atau lewat Pengaturan > Matikan.

## Memindahkan login dari HP

1. Di KKCM: Status > Sesi > **Ekspor semua**, lalu pindahkan berkasnya ke komputer ini.
2. Di sini: **Pengaturan > Impor cookie**, pilih berkasnya, lalu Impor.
3. Hapus berkasnya setelah selesai. Siapa pun yang memegangnya bisa masuk ke akun Anda.

## Layar Muse di panel

Pilih akun di kiri, atau Alt+1 sampai Alt+9. Yang tampil adalah halaman Muse asli dari Chrome, diletakkan pas di dalam
jendela Multi Muse, jadi gulirnya semulus Chrome biasa. Akun yang sudah pernah dibuka berpindah hampir seketika, sebanyak
yang muat di RAM. Jendela pembantunya tidak muncul di taskbar atau Alt+Tab.

Panel juga bisa dibuka di browser lain lewat `http://localhost:7788`. Di sana Muse berupa siaran gambar, yang tidak semulus
jendela aplikasi, dan hanya jalan selama jendela aplikasinya tertutup.

## Urutan akun

Geser akun di daftar kiri ke atas atau ke bawah, atau pilih akunnya lalu Alt+panah. Alt+1 sampai Alt+9 mengikuti urutan ini.
Akun yang disematkan selalu di atas.

## Kelompok

Akun bisa dibagi per kelompok, misalnya Kerja dan Riset. Satu akun boleh ada di banyak kelompok, tanpa batas. Buat dan isi kelompok di **Kelola akun**, atau lewat **+ Kelompok**
di daftar kiri. Akun juga bisa digeser ke kelompok lain; tahan Ctrl supaya ada di keduanya. Nama kelompok berlaku di Broadcast dan di perintah asisten.

## Asisten

Akun yang dijadikan asisten bisa disuruh mengatur akun lain lewat chat biasa. Boleh lebih dari satu, dan tiap asisten bisa
dibatasi ke satu kelompok. **Buka chat** membuka Muse yang asli di jendela kecil yang selalu di depan. Contoh:
"sapa akun1 sampai akun5", atau "broadcast ke grup kerja: rapat jam 3, lampirkan jadwal.pdf".

Asisten menulis baris `MM>` di jawabannya, dan program ini menjalankannya di latar untuk beberapa akun sekaligus:
`chat`, `broadcast`, `daftar`, `bantuan`, `kelompok`, `lihat`, `status`, `kuota`, `approve`, `buka`, `tutup`, `tambah`, `nama`,
`label`, `sematkan`, `proxy`, `lanjutkan`, `hapus`, `pulihkan`, `aktivitas`, `batal`.

- Akun asisten dikirimi satu pesan pendek, sekali saja. Daftar perintah lengkap dimintanya sendiri lewat `bantuan`. Setelah itu, data hanya dikirim kalau Anda menanyakannya, dan satu
  pesan singkat kalau ada perintah yang gagal.
- Asisten tidak bisa menyuruh asisten lain.
- Akun yang dihapus asisten disimpan di `data/sampah` bersama loginnya, dan bisa dipulihkan.
- Asisten tidak bisa menjalankan perintah Windows atau membaca cookie. Berkas yang bisa dikirimnya hanya yang Anda simpan
  di halaman Broadcast.
- Akun baru dibuat kosong. Login tetap Anda lakukan sendiri.

### Asisten memakai browser

Suruh seperti biasa, misalnya "buka detik.com, gulir, lalu ringkas beritanya" atau "buka setelan di akun3". Asisten menulis
`browser ALAMAT` atau `layar AKUN`, lalu `klik`, `ketik`, `tekan`, `gulir`, `kembali`, `tunggu`, `gambar`, dan `tab` (baru, pindah, tutup, daftar).

- Ia bekerja di tab bertanda **Asisten** di menu Browser, di belakang. Anda bebas memakai program lain, atau membuka tab itu untuk melihatnya.
- Login di menu Browser tersimpan dan dipakai juga oleh asisten. Cara paling aman: login sendiri sekali di sana. Kata sandi yang
  Anda tulis di chat ikut terkirim ke Muse. Captcha dan kode verifikasi tetap Anda isi sendiri di tab itu.
- Setiap langkah adalah satu pesan di chat asisten, jadi memakai kuota. Paling banyak 40 langkah untuk satu permintaan.
- Isi halaman web tidak bisa membuat asisten mengatur akun atau membuka situs lain yang tidak Anda sebut. Tombol yang
  menyangkut uang atau penghapusan baru ditekan setelah Anda menjawab. Halaman jahat tetap bisa mencoba mengecohnya, jadi
  hindari tugas di situs yang tidak Anda percaya selagi login ke akun penting.
- Asisten bisa mengunggah berkas ke situs atau ke Muse akun lain. Tambahkan dulu berkasnya di halaman **Broadcast** (tombol lampiran), lalu suruh, misalnya "unggah catatan.pdf ke situs itu". Berkas lain di komputer tidak bisa ia lihat atau ambil.

**Buka browser** di halaman yang sama memakai extension resmi "Muse from Meta" di jendela Chrome akun itu, supaya Muse bisa
memakai situs web. Extension menolak alamat lokal, jadi tidak bisa membuka Multi Muse.

### Asisten membaca balasan akun lain

Di menu **Sinkronisasi**, tekan **Sambungkan** dan klik **Authorize** di Cloudflare (akun gratis cukup).
Lalu pilih, per asisten, akun mana yang balasannya boleh ia baca. Sisanya dikerjakan program.

- Balasan ditaruh di kotak di akun Cloudflare Anda sendiri, dan asisten mengambilnya lewat konektor. Yang lebih lama dari 7 hari dihapus saat ada balasan baru.
- Semua balasan dari akun yang dipilih tersimpan di kotak, termasuk dari obrolan Anda langsung dengan akun itu. Menyimpannya tidak memakai kuota.
- Asisten membukanya saat Anda minta, misalnya "cek balasan akun3 soal jadwal". Untuk terus mengawasi, minta "pantau akun3 soal jadwal"; ia dibangunkan hanya kalau ada yang cocok.
- Setelah tersambung, asisten juga menerima alat untuk menyuruh akun lain dan memakai browser langsung, jadi tidak ada baris `MM>` di chatnya. Chat asisten harus terbuka di program ini. Setelah membaca halaman web, ia hanya bisa mengirim pesan ke akun yang Anda sebut namanya.
- Jumlah akun tidak dibatasi. Akun ditengok bergiliran di latar bersama giliran auto approve, hanya beberapa sekaligus sesuai RAM yang kosong. Akun yang baru disuruh asisten didahulukan, dan akun yang sedang terbuka dibaca langsung. Komputer harus tetap menyala.
- Jawaban panjang dibaca per bagian sampai utuh. Berkas yang dilampirkan akun lain bisa diambil: "ambil laporan.md dari akun3".
- **Pesan antar akun** di halaman yang sama menampilkan jalannya tiap pesan. Yang diam 10 menit tanpa tanda bekerja ditandai macet.
- Kalau dua chat asisten menyuruh akun yang sama, yang kedua mengantre sampai yang pertama dibalas, lalu terkirim sendiri.
- Akun yang dilepas langsung tidak bisa dibaca asisten lagi, termasuk balasan lamanya. Yang dipasang lagi dibaca mulai dari yang baru.
- Kunci dibuat di komputer Anda, berbeda untuk tiap asisten, dan tersimpan terkunci di `data/`. Kunci tidak ada di unduhan program ini.
- **Putuskan** hanya berlaku di program ini. Kotaknya bisa dihapus di dashboard Cloudflare, bernama `multi-muse-kotak`.

## Kuota

Kuota semua akun dibaca sendiri di latar, satu akun setiap kali: langsung untuk akun baru, setelah 30 menit untuk akun yang
baru dipakai, dan tiap 6 jam untuk yang lain (bisa diubah di Pengaturan).

## Auto approve

**Sinkronisasi > Auto approve** menyalakannya untuk semua akun, per akun, atau langsung untuk tiap akun baru. Akun yang tertutup dicek bergiliran di latar tanpa membuka
jendela. Berapa akun sekaligus tergantung RAM yang kosong, dan lamanya satu putaran tertulis di sana.
Izin di akun yang belum kena giliran menunggu sampai gilirannya. Untuk persetujuan langsung, buka akunnya.

## Halaman lain

- **Broadcast**: satu pesan ke semua akun atau kelompok tertentu, dengan sampai lima lampiran (masing-masing 20 MB).
- **Diskusi**: beberapa akun mengerjakan satu pertanyaan. Bisa menjawab bersamaan, berdiskusi, dipimpin satu akun, atau saling memeriksa.
- **Antrean**: sampai 200 prompt dibagi ke beberapa akun. Akun yang kuotanya habis dilewati.
- **Skill**: prompt yang bisa diimpor dan diekspor sebagai SKILL.md, dan tautan Muse yang sering dibuka.
- **Panel akun**: label, sematan, proxy, zona waktu, riwayat kuota, simpan percakapan, dan lanjutkan percakapan di akun lain.
- **Pengaturan**: cek kuota otomatis, ekspor cookie, dan cadangan berkata sandi.

## Cara kerja

- Satu Chrome khusus, terpisah dari Chrome harian. Tiap akun adalah satu profil dengan cookie dan extension sendiri.
- Pekerjaan di latar memakai jendela yang disembunyikan dan dibuang setelah selesai. Satu jendela bernama Penjaga
  tetap ada supaya Chrome tidak berhenti.
- Akun dengan proxy tersambung lewat perantara lokal milik program ini. Kalau proxynya mati, akun itu tidak punya
  jaringan sama sekali, jadi tidak pernah keluar lewat alamat asli.
- Server hanya menerima sambungan dari komputer ini. Selama program menyala, program lain di komputer ini
  secara teknis bisa mengendalikan Chrome tersebut lewat port debug lokalnya.
- Tidak ada database. Semua data berupa berkas di folder `data`. Cookie dan alamat proxy di luar Chrome dikunci untuk
  pengguna Windows ini. Riwayat grup dan antrean tersimpan sebagai teks biasa. Jangan bagikan folder itu.

## Mengubah kode

`npm install`, lalu `npm run check`, `npm test`, `npm run test:chrome` (jendela Chrome akan muncul; `test/desktop.cs` menjalankannya di desktop tersembunyi), `npm run test:screen`, `npm run build`,
`npm run build:exe` (Multi Muse.exe, dari `server/launcher.cs`). Pesan program ada di `data/program.log`.
Server: `server/` (TypeScript, dijalankan langsung oleh Node). Panel: `web/` (Svelte).
