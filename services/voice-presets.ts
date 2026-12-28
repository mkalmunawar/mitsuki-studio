import type { VoicePreset } from './types';

export const INDONESIAN_VOICE_PRESETS: VoicePreset[] = [
  {
    id: 'nadia',
    label: 'Nadia — Instruktur Ramah',
    geminiVoice: 'Aoede',
    gender: 'Wanita',
    style: 'Jelas, hangat, artikulasi rapi',
    bestFor: 'Tutorial how-to & panduan pengguna umum',
    isDefault: true,
  },
  {
    id: 'sinta',
    label: 'Sinta — Profesional Formal',
    geminiVoice: 'Kore',
    gender: 'Wanita',
    style: 'Tegas, tenang, berwibawa',
    bestFor: 'SOP resmi, dokumentasi internal, onboarding',
  },
  {
    id: 'raka',
    label: 'Raka — Narator Stabil',
    geminiVoice: 'Charon',
    gender: 'Pria',
    style: 'Informatif, tempo sedang, nyaman didengar',
    bestFor: 'Panduan teknis, demo fitur staging',
  },
  {
    id: 'bima',
    label: 'Bima — Santai & Enerjik',
    geminiVoice: 'Puck',
    gender: 'Pria',
    style: 'Lugas, ceria, modern',
    bestFor: 'Video demo produk singkat & release notes',
  },
  {
    id: 'dimas',
    label: 'Dimas — Tegas & Jelas',
    geminiVoice: 'Fenrir',
    gender: 'Pria',
    style: 'Berat, mantap, ritme terstruktur',
    bestFor: 'Panduan admin panel & prosedur kritikal',
  },
  {
    id: 'laras',
    label: 'Laras — Ringan & Cepat',
    geminiVoice: 'Zephyr',
    gender: 'Wanita',
    style: 'Ringan, lugas, conversational',
    bestFor: 'Tips cepat (quick guide) durasi < 2 menit',
  },
];

export interface LocalVoicePreset {
  id: string;
  label: string;
  gender: string;
  style: string;
}

export const LOCAL_F5_VOICE_PRESETS: LocalVoicePreset[] = [
  {
    id: 'reporter',
    label: 'Reporter Berita (Default)',
    gender: 'Wanita',
    style: 'Jelas, netral, artikulasi berita/tutorial',
  },
  {
    id: 'windah',
    label: 'Windah — Santai & Ekspresif',
    gender: 'Pria',
    style: 'Kasual, enerjik, conversational',
  },
  {
    id: 'prabowo',
    label: 'Narator Formal (Tegas)',
    gender: 'Pria',
    style: 'Tegas, berat, formal',
  },
];

export const SAMPLE_VOICE_TEXT_ID =
  'Halo, pada panduan ini kita akan mempelajari cara menggunakan fitur baru di dashboard.';

export const PRONUNCIATION_HINT_ID =
  'Bacakan dalam Bahasa Indonesia (id-ID) yang natural, jelas, dan ramah seperti instruktur video tutorial. Lafalkan istilah teknis berbahasa Inggris yang umum di aplikasi web (seperti dashboard, dataset, klik, submit, filter, export, dropdown, sidebar) secara alami dalam konteks kalimat Bahasa Indonesia.';

export function getVoicePresetById(id: string): VoicePreset {
  return (
    INDONESIAN_VOICE_PRESETS.find((v) => v.id === id) ??
    INDONESIAN_VOICE_PRESETS[0]
  );
}
