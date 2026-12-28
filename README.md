# Mitsuki Studio

**Mitsuki Studio** adalah ekstensi browser (**Chrome / Edge / Brave — Manifest V3**) untuk merekam alur penggunaan Web App dan mengubahnya secara otomatis menjadi **panduan langkah demi langkah (Markdown `.md`)** serta **video tutorial final (`.mp4`)** lengkap dengan bingkai browser, highlight klik berlabel panah, potong video (*cut*), dan voiceover Bahasa Indonesia (**Lokal F5-TTS Indo V2** maupun **Gemini TTS**).

---

## Fitur Utama

### 1. Perekaman Tab & Pelacakan Aksi (DOM Tracker)
- **Rekam Tab HD + DOM Tracker:** Merekam tab Web App (hingga `1920×1080`) sekaligus mencatat setiap aksi klik, input teks, pilihan dropdown, dan perpindahan rute SPA beserta koordinat elemen & screenshot otomatis.
- **Perlindungan Data Sensitif:** Input bertipe `password`, OTP, atau `data-sensitive="true"` otomatis disamarkan (`[KATA SANDI]`), ditambah editor **Quick Blur** untuk menyensor area sensitif pada screenshot.
- **Kontrol Floating PiP & Side Panel:** Dilengkapi tombol **Pause / Lanjutkan** (persisten meski service worker tidur), **Bookmark Langkah Manual**, **Stop**, dan **Cancel**.
- **Rekam Mikrofon Terpisah:** Opsional merekam narasi suara langsung secara terpisah untuk transkripsi AI tanpa bocor ke audio video mentah.

### 2. Editor Per Langkah & Naskah Markdown (`.md`)
- **Editor Per Langkah & Raw `.md`:** Edit judul, ringkasan, judul aksi, naskah narasi, dan **Teks Highlight** per langkah secara real-time.
- **Konversi `.md` ↔ Editor Langkah:** Dukung **Impor `.md`** dari file lokal maupun tempel teks Markdown, lalu klik **Convert ke Editor Langkah** untuk mengisi kartu langkah secara otomatis.
- **Lowercase & Poles AI:** Tombol cepat **Lowercase Semua** (atau per langkah) untuk pelafalan TTS lebih natural, plus tombol **Generate Draf Naskah (AI)** dan poles gaya (`formal`, `santai`, `singkat`) via Gemini AI.

### 3. Voiceover TTS (Lokal F5-TTS & Gemini TTS)
- **Lokal F5-TTS Indo V2 (Default):** Terintegrasi dengan server Python lokal memakai model Hugging Face [`Eempostor/F5-TTS-INDO-FINETUNE-V2`](https://huggingface.co/Eempostor/F5-TTS-INDO-FINETUNE-V2) (akselerasi NVIDIA CUDA / fallback CPU) dengan 3 suara bawaan (`reporter`, `windah`, `prabowo`) dan dukungan suara referensi kustom (`.wav`/`.mp3` di `tts-server/voices/`).
- **Gemini TTS (Opsional):** Bisa beralih ke Gemini TTS kapan saja langsung dari Studio.
- **Transisi Audio Mulus:** Audio antar tahap dijadwalkan berurutan tanpa tumpang tindih/terpotong, dengan trim keheningan ujung, `afade` halus, normalisasi `loudnorm`, dan perpanjangan frame akhir otomatis.

### 4. Video Studio, Cut Video & Kustomisasi Visual
- **Browser Window Frame + Auto-Crop:** Membungkus video dalam bingkai jendela browser (tema Terang/Gelap, latar gradien/warna brand, address bar kustom) dan otomatis memotong bar hitam letterbox bawaan `tabCapture`.
- **Click Highlight & Label Panah Kustom:** Menyorot elemen yang diklik (style `Kotak Border + Ring` atau `Spotlight Fokus`) lengkap dengan **panah melengkung + label teks callout** yang dapat dikustomisasi **teks, ukuran font (`12px–32px`), style (`Terang`, `Gelap`, `Warna Aksen`, `Warna Kustom`), warna latar/teks/panah, badge nomor, dan durasi**.
- **Cut Video Multi-Segmen:** Tandai satu atau banyak rentang potong (**Set In** / **Set Out**) untuk membuang bagian yang tidak diinginkan; bagian terpotong ditandai merah di timeline, dilewati otomatis saat Live Preview, dan dipotong bersih saat render MP4.
- **Auto-Freeze Frame & Render Lokal:** Menahan frame secara otomatis bila durasi narasi lebih panjang dari jeda klik, lalu merender `.mp4` 100% lokal di browser via `ffmpeg.wasm`.

### 5. Penyimpanan Default, Export & Import Editable
- **Lokasi Default Penyimpanan Video (Raw & Final):** Atur folder tujuan khusus untuk **Video Raw** dan **Video Final** di Pengaturan (via File System Access API di Chrome/Edge, atau otomatis fallback ke subfolder `Downloads` via `chrome.downloads` API di Brave/browser lain) dengan opsi **Auto-Save** saat render selesai.
- **Export Lengkap:** Ekspor sebagai paket **`.zip`**, **Folder Lokal**, atau **Markdown (`.md`)** saja (berisi `video_raw.webm`, `tutorial_final.mp4`, `screenshots/`, `audio/`, `naskah_tutorial.md`, dan `steps_metadata.json`).
- **Import Editable (3 Mode):**
  1. **Import Paket Proyek (`.zip`)** — memulihkan seluruh proyek (video, langkah, screenshot, highlight, cut ranges, naskah, voiceover) untuk diedit ulang.
  2. **Import Folder Proyek Lokal** — membuka langsung folder hasil export (mendukung `showDirectoryPicker` maupun fallback `<input webkitdirectory>`).
  3. **Import Video + Naskah Mandiri (`.mp4`/`.webm` + `.md`)** — membuat proyek baru siap edit dari file video & Markdown apa pun.

---

## Spesifikasi Minimum & Rekomendasi

### 1. Mode Ekstensi Saja (Rekam + Render `ffmpeg.wasm` + Gemini TTS)
Cocok untuk penggunaan standar tanpa instalasi Python/GPU.

| Komponen | Minimum | Rekomendasi |
| :--- | :--- | :--- |
| **OS** | Windows 10, macOS 12+, atau Linux (64-bit) | Windows 11 / macOS 13+ / Ubuntu 22.04+ |
| **Browser** | Google Chrome 116+ / Edge 116+ / Brave (MV3) | Versi terbaru |
| **CPU** | 4 core (Intel Core i3 / AMD Ryzen 3) | 6–8 core (Core i5/i7, Ryzen 5/7, atau Apple M1+) |
| **RAM** | 8 GB (render `ffmpeg.wasm` memakai ~1–2 GB RAM) | 16 GB |
| **Storage Kosong** | 1 GB (ekstensi ~66 MB + IndexedDB proyek) | 5 GB+ |
| **GPU** | Integrated GPU cukup | Integrated / Dedicated |
| **Internet** | Diperlukan untuk Gemini AI / Gemini TTS | Stabil |

### 2. Tambahan untuk Mode Lokal F5-TTS (`tts-server/`)
Jika menjalankan model TTS lokal **`Eempostor/F5-TTS-INDO-FINETUNE-V2`**:

| Komponen | Minimum (CPU-only, lambat) | Rekomendasi (GPU CUDA, cepat) |
| :--- | :--- | :--- |
| **GPU** | Tidak wajib (~15–40 detik/kalimat) | **NVIDIA GPU VRAM ≥ 6 GB** (mis. RTX 3060 / 4060 / 5060 Ti; ~1–3 detik/kalimat) |
| **RAM** | 16 GB | 16–32 GB |
| **Storage Kosong** | 10 GB (PyTorch + `f5-tts` + bobot model ~1,35 GB + Vocos & Whisper) | 15 GB+ (SSD) |
| **Software** | Python 3.10–3.12 (`venv`, `pip`) | Python 3.10–3.12 + Driver NVIDIA & CUDA 12.x |

### 3. Prasyarat Developer (Build dari Source)
- **Node.js 18+ / 20+ / 24+** dan **npm**.

---

## Instalasi & Build Ekstensi

1. **Install dependensi & build ekstensi:**
   ```bash
   npm install
   npm run build
   ```
   *(Skrip `postinstall` otomatis menyalin aset `ffmpeg.wasm` + `worker.js` ke `public/ffmpeg/`.)*

2. **Muat ekstensi ke Chrome / Brave / Edge:**
   - Buka `chrome://extensions` (atau `brave://extensions` / `edge://extensions`).
   - Aktifkan **Developer mode** di pojok kanan atas.
   - Klik **Load unpacked** lalu pilih folder `.output/chrome-mv3`.

---

## Setup Server Lokal F5-TTS (Opsional — Direkomendasikan)

1. **Buat virtualenv & install dependensi (GPU NVIDIA CUDA 12.8):**
   ```bash
   python3 -m venv tts-server/.venv
   tts-server/.venv/bin/pip install --upgrade pip
   tts-server/.venv/bin/pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu128
   tts-server/.venv/bin/pip install -r tts-server/requirements.txt
   ```
   *(Untuk CPU-only, ganti baris instalasi `torch` dengan `tts-server/.venv/bin/pip install torch torchaudio`.)*

2. **Tautkan binary `ffmpeg` dari `imageio-ffmpeg` (jika sistem belum memiliki `ffmpeg`):**
   ```bash
   tts-server/.venv/bin/python -c "import imageio_ffmpeg, os; dst='tts-server/.venv/bin/ffmpeg'; os.path.lexists(dst) and os.remove(dst); os.symlink(imageio_ffmpeg.get_ffmpeg_exe(), dst)"
   ```

3. **Jalankan server lokal F5-TTS:**
   ```bash
   npm run tts
   # atau:
   bash tts-server/start.sh
   ```
   Server berjalan di `http://127.0.0.1:8765` dan otomatis mengunduh bobot `f5_tts_indo_v2.pt`, `vocab.txt`, serta suara referensi bawaan saat pertama kali dijalankan.
   - Untuk menambah suara referensi sendiri, letakkan file `.wav` atau `.mp3` (durasi 5–12 detik, jernih) ke folder `tts-server/voices/`.

---

## Cara Penggunaan

1. **Rekam Web App:**
   - Buka tab Web App yang ingin dibuatkan tutorial → klik ikon **Mitsuki** di toolbar browser.
   - Isi nama tutorial, pilih mode deteksi (DOM Tracker / Mikrofon), lalu klik **Mulai Rekam Tab Ini** (atau tekan `Alt+Shift+R`).
   - Gunakan floating control bar untuk **Pause/Lanjutkan** (`Alt+Shift+P`), **Tambah Bookmark** (`Alt+Shift+M`), atau **Stop** (`Alt+Shift+R`) untuk membuka **Mitsuki Studio**.
2. **Edit Naskah, Highlight & Cut Video di Studio:**
   - Klik **Cut Video** di atas preview untuk memotong bagian video yang tidak perlu (**Set In** / **Set Out** → **Tambah Potongan**).
   - Klik **Tampilan Frame & Highlight** untuk mengatur bingkai browser serta ukuran font, style, dan warna highlight.
   - Edit judul aksi, **Teks Highlight**, dan naskah narasi di **Editor Per Langkah** (atau edit/impor di tab **Raw Markdown (.md)** lalu klik **Convert ke Editor Langkah**).
3. **Generate Voiceover & Render Video:**
   - Pilih suara di panel **Voiceover** (**Lokal F5-TTS** atau **Gemini TTS**) lalu klik **Generate Semua Voiceover**.
   - Klik **Render Video Final (.mp4)** untuk menggabungkan frame browser, cut video, click highlight, auto-freeze, dan audio voiceover.
4. **Simpan, Export & Import:**
   - Atur **Lokasi Default Penyimpanan Video (Raw & Final)** di **Pengaturan**.
   - Gunakan tombol **Simpan Raw**, **Simpan ke Folder Lokal**, atau **Unduh Semua (.zip)** untuk backup/berbagi.
   - Klik **Import** di kanan atas Studio kapan saja untuk memuat kembali paket `.zip`, folder lokal, atau video + `.md` untuk diedit.

---

## Shortcut Keyboard

| Shortcut | Fungsi |
| :--- | :--- |
| `Alt + Shift + R` | Mulai / Hentikan rekaman & buka Studio |
| `Alt + Shift + P` | Jeda (Pause) / Lanjutkan (Resume) rekaman |
| `Alt + Shift + M` | Tambah langkah manual (Bookmark + Screenshot) |

---

## Struktur Proyek

```text
mitsuki/
├── entrypoints/
│   ├── background.ts        # Service worker (manajemen sesi, tabCapture, badge, storage)
│   ├── content.ts           # DOM Tracker (klik, input, select, SPA route, boundingBox)
│   ├── offscreen/           # MediaRecorder WebM (video tab + mikrofon)
│   ├── popup/               # Popup ekstensi & Document PiP floating bar
│   ├── sidepanel/           # Side Panel kontrol rekaman
│   └── studio/              # Halaman utama Mitsuki Studio (editor, render, import/export)
├── components/              # BrowserFramePreview, FloatingControlBar, MarkdownPreview, QuickBlurCanvas, dll.
├── services/                # db (Dexie), ffmpeg-renderer, video-compositor, exporter, importer, local-storage, local-tts, gemini
├── scripts/                 # copy-ffmpeg.mjs, generate-icons.mjs
├── tts-server/              # Server FastAPI lokal untuk Eempostor/F5-TTS-INDO-FINETUNE-V2
└── wxt.config.ts            # Konfigurasi WXT & Manifest V3
```
