# Perubahan

## 1.6.1

Tidak perlu menyinkronkan ulang Cloudflare.

- Balasan akun lain masuk ke kotak walau Muse masih menjalankan tugas latar atau tugas terjadwal. Dulu tombol "Stop task" di panel samping dibaca sebagai "masih menulis", sehingga balasan yang sudah selesai tertahan dan statusnya tetap sibuk.
- Kalau tulisan sudah lama tidak bertambah tetapi akunnya masih bekerja, tulisan itu tetap disampaikan dengan catatan. Lanjutannya menyusul untuk pesan yang sama.
- Akun yang ditunggu balasannya terus dicek sampai 6 jam, makin lama makin jarang. Akun yang masih bekerja tidak lagi menahan giliran akun lain.
- Perintah status melihat langsung ke akun yang balasannya ditunggu. Kalau akunnya belum sempat dilihat, itu disebut, bukan dilaporkan masih bekerja.
- Halaman di belakang yang lama tidak berubah saat balasannya ditunggu dimuat ulang sendiri, kecuali ada tulisan Anda di kotaknya.
- Jawaban lama tidak lagi terkirim ulang ke kotak ketika Muse melanjutkan tulisannya.
- Pesan berbaris banyak dari asisten sampai utuh. Dulu baris selain yang pertama bisa hilang, atau dijalankan sebagai perintah.
- Saat internet lambat, chat asisten tetap terbuka dan akun tetap dicek. Dulu dianggap gagal setelah 10 detik.
- Chat asisten tidak lagi berkedip atau muncul sendiri saat berpindah menu. Jendelanya tetap di tempat Anda meninggalkannya, dan tombol bulat Chat asisten selalu ada untuk memunculkannya lagi.

## 1.6.0

Yang sudah memakai Sinkronisasi perlu menekan **Perbarui** sekali di menu itu, lalu Authorize di Cloudflare. Pilihan akun dan kuncinya tetap.

- Jawaban panjang dari akun lain tidak lagi terpotong di 8.000 huruf. Yang panjang dibaca per bagian, dan bila ada yang belum ikut, itu disebut.
- Tiap pesan asisten ke akun lain punya nomor dan status: antre, terkirim, dikerjakan, macet, dibalas, atau gagal. Bisa dilihat di Sinkronisasi, dan ditanyakan asisten tanpa membuka chat akunnya.
- Akun yang diam 10 menit tanpa tanda bekerja dilaporkan macet, jadi asisten tidak menunggu tanpa akhir.
- Pesan yang sama tidak terkirim dua kali. Kalau dua chat asisten memakai akun yang sama, yang kedua mengantre lalu terkirim sendiri.
- Berkas yang dilampirkan akun lain bisa diambil asisten, dibaca per bagian, dan disimpan dari halaman Broadcast.
- Sinkronisasi menampilkan keadaan tiap akun: menyambungkan, perlu login, atau kapan terakhir dibaca. Akun yang dilepas langsung tidak bisa dibaca lagi, dan yang dipasang lagi langsung tersambung.
- Alat Cloudflare diunduh sekali saja dan disimpan (sekitar 190 MB), jadi Perbarui berikutnya langsung membuka halaman Authorize. Lamanya unduhan ditampilkan, dan tulisan "versi lama" hilang begitu selesai.
- Balasan tetap dibaca walau "Lanjutkan auto approve" dimatikan.
- Sakelar auto approve, untuk semua atau per akun, pindah ke Sinkronisasi. Ada sakelar baru supaya akun yang baru didaftarkan langsung menyala; bawaannya mati.
- Jendela chat asisten tidak lagi tertahan di depan saat pindah ke program lain.
- Chat asisten tidak lagi membeku ketika halamannya memunculkan dialog.
- Unduhan dari halaman Muse masuk ke folder unduhan Windows, tercatat di Aktivitas, dan bisa ditampilkan di foldernya.
- Pesan ke akun di latar tidak lagi hilang karena diketik sebelum kotak pesan Muse siap, dan tombol atau berkas di dalam chat yang memuat kata "kirim" tidak lagi tertekan sebagai tombol kirim.
- Pratinjau isi berkas tidak lagi dibaca sebagai balasan.
- Alamat e-mail yang ikut tertulis tidak lagi menjadi bagian nama akun.

## 1.5.2

- Asisten: sakelar baru **Langsung kerjakan tanpa minta izin**. Kalau dinyalakan, asisten tidak bertanya lagi sebelum bertindak, termasuk untuk tombol bayar dan hapus. Bawaannya mati.
- Auto approve: "A task needs review" dibuka, disetujui, dan ditutup sendiri. Yang dipilih "Selalu izinkan" bila ada, supaya izin yang sama tidak ditanya berulang.
- Asisten yang dikeluarkan dari kelompoknya, dan kelompok itu kosong, kembali mengatur semua akun. Di Sinkronisasi ada tombol untuk mengubahnya langsung.
- Pesan yang tidak ada tanda diterima Muse dicek ulang dan tidak lagi dilaporkan terkirim begitu saja.
- Perintah yang dihentikan di tengah jalan menyebut akun mana yang belum dikerjakan, dan hasil yang tertahan karena sambungan putus tetap disampaikan.

## 1.5.1

- Asisten selalu diberi tahu bila perintahnya gagal, beserta alasannya. Broadcast melaporkan hasil tiap akun: terkirim atau tidak, dan kenapa.
- Perintah yang sama berhenti diulang setelah dua kali gagal, dan asisten diminta melapor ke Anda.
- Tiap hasil menyebut tempatnya, misalnya "Muse akun A" atau "Browser tab 1", sehingga asisten tidak keliru memakai halaman lain.
- Balasan dari akun yang disuruh asisten masuk sendiri, juga bila akun itu tidak dipilih di Sinkronisasi, dan lebih cepat sampai.
- Nama berkas yang salah dijawab dengan daftar berkas yang tersedia.
- Lebih hemat dan lebih cepat: hanya bagian halaman yang berubah yang dikirim, tombol bisa diklik dengan namanya, dan beberapa langkah bisa dikerjakan dalam satu panggilan.
- Sakelar yang sedang disimpan situsnya ditunggu sampai selesai, jadi keadaannya dilaporkan dengan benar.
- "File transfer (FTP)" tidak lagi dikira kirim uang sehingga kliknya ditahan.

## 1.5.0

- Asisten yang tersambung lewat Sinkronisasi bekerja langsung, tanpa menulis baris perintah di chat: menyuruh akun lain, memakai menu Browser, dan memakai halaman Muse akun lain. Chatnya bersih dan tiap langkah lebih cepat.
- Yang sudah memakai Sinkronisasi perlu menekan **Perbarui** sekali di menu itu, lalu Authorize di Cloudflare. Pilihan akun dan kuncinya tetap.
- Asisten bisa mengunggah berkas ke situs dan ke halaman Muse akun lain. Jendela pilih berkas Windows tidak muncul lagi saat asisten menekan tombol unggah.
- Yang bisa diunggah hanya berkas yang sudah Anda tambahkan di halaman Broadcast. Berkas lain di komputer tidak bisa dilihat asisten.

## 1.4.1

- Halaman yang masih dimuat tidak lagi muncul menimpa menu lain setelah Browser atau akun Muse ditinggalkan.
- Browser: tombol + langsung menambah tab kosong, dan alamatnya bisa langsung diketik.
- Browser: judul di tab selalu mengikuti judul halamannya.

## 1.4.0

- Sinkronisasi: akun yang dibaca asisten tidak lagi dibatasi 5. Semua akun boleh dipilih.
- Lebih ringan: tidak ada lagi halaman yang terus terbuka untuk tiap akun. Akun ditengok bergiliran di latar, bersama giliran auto approve, dan jumlah yang terbuka sekaligus mengikuti RAM yang kosong.
- Akun yang baru disuruh asisten didahulukan sampai jawabannya masuk. Balasan lain masuk saat akunnya kena giliran.
- Video hiasan di halaman Muse tidak diputar lagi di latar, sehingga prosesor dan kartu grafis jauh lebih ringan.

## 1.3.2

- Sinkronisasi: tidak ada lagi penandaan akun. Aplikasi tidak memeriksa catatan aktivitas untuk itu, dan semua akun bisa dipilih.

## 1.3.1

- Sinkronisasi: pilih akun dengan pencarian langsung, pilih semua, dan lepas semua. Kalau sedang mencari, keduanya hanya berlaku untuk nama yang muncul.

## 1.3.0

- Kotak balasan: asisten bisa mencari dan membaca balasan akun lain sendiri, seperti konektor Gmail, tanpa pesan apa pun dikirim ke chatnya. Bisa juga disuruh memantau akun atau topik tertentu.
- Cukup satu tombol di menu baru, Sinkronisasi: tekan Sambungkan, lalu klik Authorize di Cloudflare. Tidak ada kunci yang perlu dicari atau disalin.
- Asisten disambungkan sendiri oleh program, masing-masing dengan kuncinya sendiri. Kotak dan kuncinya milik Anda, dibuat di komputer Anda, dan tersimpan terkunci.
- Hemat kuota: balasan yang tersimpan di kotak tidak memakai kuota sampai asisten membukanya. Anda memilih akun mana yang boleh dibaca tiap asisten, bawaannya tidak ada.
- Perintah terakhir asisten tidak lagi hilang kalau Anda mengirim pesan tepat setelah jawabannya.
- Asisten tetap menjalankan perintah saat jendela chatnya diperkecil. Sebelumnya halamannya bisa membeku dan perintahnya terlewat tanpa pemberitahuan.

## 1.2.0

- Asisten bisa memakai browser sendiri: membuka situs, login, mengklik, mengetik, menggulir, dan memakai banyak tab. Ia bekerja di tabnya sendiri di menu Browser, di belakang, tanpa memakai mouse atau layar Anda.
- Asisten juga bisa memakai halaman Muse akun lain beserta menunya.
- Pesan yang ditandai Muse "Delivery not confirmed" dicek, lalu dikirim ulang sendiri kalau memang tidak sampai.
- Jauh lebih hemat internet: kode halaman Muse cukup diunduh sekali untuk semua akun.
- Chrome latar tidak lagi tertinggal saat program dimulai ulang.
- Unduhan cukup satu zip, dan program memperbarui diri dari berkas yang sama.

## 1.1.0

- Pembaruan otomatis: versi baru diunduh di latar, lalu dipasang saat program dimulai ulang. Bisa diatur di Pengaturan.
- Akun bisa dikelompokkan, dan satu akun boleh ada di banyak kelompok.
- Broadcast ke kelompok tertentu, dengan sampai lima lampiran.
- Bisa memakai beberapa asisten, masing-masing untuk keperluannya sendiri.
- Kuota semua akun dibaca sendiri di latar.
- Pekerjaan latar berjalan di Chrome terpisah yang tidak pernah tampil: tidak ada lagi kotak hitam di atas Muse, ikon berkedip di taskbar, atau ketikan yang terpotong.
- Jumlah akun yang diperiksa bersamaan di latar benar-benar dibatasi. Sebelumnya puluhan akun bisa terbuka sekaligus dan membuat laptop berat.
- Jumlah akun yang dikerjakan bersamaan di latar bisa dipilih di Pengaturan.
- Data yang diminta asisten hanya tampil sebagai satu baris kecil di chat, dan tidak mengganggu yang sedang Anda ketik.
- Chat asisten ikut ke belakang saat Anda pindah ke program lain.
- Menu Browser: buka situs apa pun di dalam program, dengan tab dan login yang tersimpan. Asisten bisa membaca halaman yang sedang dibuka.
- Chat asisten dibuka dari ikon yang bisa digeser, lengkap dengan pilihan asistennya.
- Bar atas halaman Muse lebih ringkas, dan impor cookie pindah ke Pengaturan.
