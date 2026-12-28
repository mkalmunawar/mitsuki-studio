import { defineConfig } from 'wxt';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  vite: () => ({
    plugins: [react(), tailwindcss()],
    optimizeDeps: {
      exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
    },
  }),
  manifest: {
    name: 'Mitsuki — Step & Video Tutorial Recorder',
    short_name: 'Mitsuki',
    description:
      'Rekam tab Web App, buat draf tutorial Markdown & voiceover Bahasa Indonesia via Gemini AI, dan render video berbingkai browser dengan click highlight.',
    permissions: [
      'tabCapture',
      'offscreen',
      'activeTab',
      'scripting',
      'tabs',
      'storage',
      'sidePanel',
      'downloads',
    ],
    host_permissions: ['<all_urls>'],
    cross_origin_embedder_policy: {
      value: 'require-corp',
    },
    cross_origin_opener_policy: {
      value: 'same-origin',
    },
    content_security_policy: {
      extension_pages:
        "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self';",
    },
    commands: {
      'toggle-recording': {
        suggested_key: {
          default: 'Alt+Shift+R',
        },
        description: 'Mulai atau Hentikan rekaman Mitsuki',
      },
      'toggle-pause': {
        suggested_key: {
          default: 'Alt+Shift+P',
        },
        description: 'Jeda atau Lanjutkan rekaman Mitsuki',
      },
      'add-bookmark': {
        suggested_key: {
          default: 'Alt+Shift+M',
        },
        description: 'Tambah langkah manual (bookmark)',
      },
    },
    side_panel: {
      default_path: 'sidepanel.html',
    },
    icons: {
      16: 'icon/icon-16.png',
      32: 'icon/icon-32.png',
      48: 'icon/icon-48.png',
      128: 'icon/icon-128.png',
    },
    action: {
      default_title: 'Mitsuki — Tutorial Recorder',
      default_icon: {
        16: 'icon/icon-16.png',
        32: 'icon/icon-32.png',
        48: 'icon/icon-48.png',
      },
    },
  },
});
