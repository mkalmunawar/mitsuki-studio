import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const targetDir = path.join(rootDir, 'public', 'ffmpeg');

fs.mkdirSync(targetDir, { recursive: true });

const copies = [
  {
    srcDir: path.join(rootDir, 'node_modules', '@ffmpeg', 'ffmpeg', 'dist', 'esm'),
    files: [
      ['worker.js', 'worker.js'],
      ['const.js', 'const.js'],
      ['errors.js', 'errors.js'],
    ],
  },
  {
    srcDir: path.join(rootDir, 'node_modules', '@ffmpeg', 'core-mt', 'dist', 'esm'),
    files: [
      ['ffmpeg-core.js', 'ffmpeg-core-mt.js'],
      ['ffmpeg-core.wasm', 'ffmpeg-core-mt.wasm'],
      ['ffmpeg-core.worker.js', 'ffmpeg-core-mt.worker.js'],
    ],
  },
  {
    srcDir: path.join(rootDir, 'node_modules', '@ffmpeg', 'core', 'dist', 'esm'),
    files: [
      ['ffmpeg-core.js', 'ffmpeg-core.js'],
      ['ffmpeg-core.wasm', 'ffmpeg-core.wasm'],
    ],
  },
];

for (const { srcDir, files } of copies) {
  if (!fs.existsSync(srcDir)) continue;
  for (const [srcName, dstName] of files) {
    const srcPath = path.join(srcDir, srcName);
    const dstPath = path.join(targetDir, dstName);
    if (fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

console.log('[mitsuki] Copied FFmpeg core assets to public/ffmpeg');
