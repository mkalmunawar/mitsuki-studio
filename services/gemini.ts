import { GoogleGenAI, Type } from '@google/genai';
import type { ProjectRecord, RecordingMode, StepRecord, TtsSettings } from './types';
import {
  getVoicePresetById,
  SAMPLE_VOICE_TEXT_ID,
} from './voice-presets';

export interface GeneratedDraftResult {
  title: string;
  summary: string;
  steps: Array<{
    id: string;
    timestamp_ms: number;
    action_title: string;
    narration_id: string;
  }>;
}

const sampleAudioCache = new Map<string, { blob: Blob; durationMs: number }>();

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries - 1) {
        const delay = 800 * Math.pow(2, attempt);
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }
  throw lastErr;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Resize screenshot blob to max width 1280px JPEG quality 0.8 to save Gemini tokens & bandwidth.
 */
async function resizeScreenshotToBase64(
  blob: Blob,
  maxWidth = 1280,
  quality = 0.8,
): Promise<{ data: string; mimeType: string }> {
  const bitmap = await createImageBitmap(blob);
  const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
  const targetW = Math.round(bitmap.width * scale);
  const targetH = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Canvas 2D context tidak tersedia.');
  }
  ctx.drawImage(bitmap, 0, 0, targetW, targetH);
  bitmap.close();

  const resizedBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Gagal mengonversi gambar.'))),
      'image/jpeg',
      quality,
    );
  });

  const buffer = await resizedBlob.arrayBuffer();
  return {
    data: arrayBufferToBase64(buffer),
    mimeType: 'image/jpeg',
  };
}

/**
 * Wrap raw 16-bit PCM (little-endian, mono, 24kHz default from Gemini TTS) into a valid WAV Blob.
 */
function pcmToWavBlob(
  pcmBytes: Uint8Array,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16,
): { blob: Blob; durationMs: number } {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBytes.byteLength;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  new Uint8Array(buffer, 44).set(pcmBytes);
  const durationMs = Math.round((dataSize / byteRate) * 1000);
  return {
    blob: new Blob([buffer], { type: 'audio/wav' }),
    durationMs,
  };
}

async function decodeAudioDurationMs(blob: Blob): Promise<number> {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new AudioCtx();
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arrayBuffer);
    const ms = Math.round(audioBuf.duration * 1000);
    await ctx.close();
    return ms;
  } catch {
    return 2500;
  }
}

export async function testGeminiConnection(
  apiKey: string,
  model = 'gemini-2.5-flash',
): Promise<{ ok: boolean; message: string }> {
  if (!apiKey.trim()) {
    return { ok: false, message: 'API Key belum diisi.' };
  }
  try {
    const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
    const response = await ai.models.generateContent({
      model,
      contents: 'Balas dengan satu kata: OK',
    });
    const text = response.text?.trim();
    return {
      ok: true,
      message: `Koneksi berhasil (${model}${text ? ` — "${text.slice(0, 20)}"` : ''}).`,
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error ? err.message : 'Gagal terhubung ke Gemini API.',
    };
  }
}

export async function generateTutorialDraft(params: {
  apiKey: string;
  model: string;
  project: ProjectRecord;
  steps: StepRecord[];
  micBlob?: Blob | null;
}): Promise<GeneratedDraftResult> {
  const { apiKey, model, project, steps, micBlob } = params;
  if (!apiKey.trim()) {
    throw new Error('Masukkan GEMINI_API_KEY di Pengaturan terlebih dahulu.');
  }

  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
  const parts: Array<
    { text: string } | { inlineData: { data: string; mimeType: string } }
  > = [];

  const mode: RecordingMode = project.mode;
  const domContext = steps.map((s) => ({
    id: s.id,
    order: s.order,
    timestamp_ms: s.timestampMs,
    action_type: s.actionType,
    page_title: s.pageTitle,
    url_path: s.urlPath,
    element_label: s.elementLabel,
    element_tag: s.elementTag,
    input_value: s.inputValue,
  }));

  parts.push({
    text: [
      'Kamu adalah penulis dokumentasi teknis dan instruktur video tutorial berbahasa Indonesia (id-ID) yang jelas, ringkas, dan profesional.',
      `Judul proyek awal: "${project.title}"`,
      `Domain Web App: "${project.sourceDomain}"`,
      `Mode perekaman: "${mode}"`,
      '',
      'Tugasmu:',
      '1. Buat judul tutorial Bahasa Indonesia yang rapi dan deskriptif.',
      '2. Buat ringkasan singkat (1-2 kalimat) tentang tujuan panduan.',
      '3. Untuk setiap langkah yang diberikan, tulis `action_title` (singkat, 3-8 kata) dan `narration_id` (1-2 kalimat instruksi Bahasa Indonesia yang natural untuk dibacakan sebagai voiceover video tutorial).',
      '4. Jika ada rekaman audio mikrofon, bersihkan kata pengisi ("eh, anu, nah, oke jadi...") dan selaraskan dengan langkah klik yang presisi.',
      '5. Pertahankan `id` dan `timestamp_ms` setiap langkah agar cocok dengan daftar langkah berikut:',
      JSON.stringify(domContext, null, 2),
    ].join('\n'),
  });

  if (mode === 'dom' || mode === 'combined') {
    // Limit to 12 screenshots evenly distributed if very long to avoid oversized payload
    const maxImages = 12;
    const stride = Math.max(1, Math.ceil(steps.length / maxImages));
    for (let i = 0; i < steps.length; i += stride) {
      const step = steps[i];
      const imgBlob = step.blurredScreenshotBlob ?? step.screenshotBlob;
      if (imgBlob) {
        const resized = await resizeScreenshotToBase64(imgBlob, 1280, 0.8);
        parts.push({ text: `Screenshot untuk step id="${step.id}" (Langkah ${step.order}):` });
        parts.push({ inlineData: resized });
      }
    }
  }

  if ((mode === 'mic' || mode === 'combined') && micBlob && micBlob.size > 0) {
    const buf = await micBlob.arrayBuffer();
    parts.push({ text: 'Berikut audio narasi mikrofon mentah dari pengguna:' });
    parts.push({
      inlineData: {
        data: arrayBufferToBase64(buf),
        mimeType: micBlob.type || 'audio/webm',
      },
    });
  }

  return withRetry(async () => {
    const response = await ai.models.generateContent({
      model,
      contents: [{ role: 'user', parts }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
            steps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  timestamp_ms: { type: Type.NUMBER },
                  action_title: { type: Type.STRING },
                  narration_id: { type: Type.STRING },
                },
                required: ['id', 'timestamp_ms', 'action_title', 'narration_id'],
              },
            },
          },
          required: ['title', 'summary', 'steps'],
        },
      },
    });

    const raw = response.text;
    if (!raw) throw new Error('Gemini tidak mengembalikan teks JSON.');
    return JSON.parse(raw) as GeneratedDraftResult;
  });
}

export async function polishNarration(params: {
  apiKey: string;
  model: string;
  text: string;
  style: 'formal' | 'santai' | 'singkat';
}): Promise<string> {
  const { apiKey, model, text, style } = params;
  if (!apiKey.trim()) {
    throw new Error('Masukkan GEMINI_API_KEY di Pengaturan terlebih dahulu.');
  }

  const styleGuide =
    style === 'formal'
      ? 'Formal, profesional, baku sesuai SOP internal.'
      : style === 'santai'
        ? 'Santai, ramah, mudah dipahami rekan tim.'
        : 'Sangat singkat, padat, langsung ke inti aksi (maksimal 1 kalimat).';

  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
  return withRetry(async () => {
    const response = await ai.models.generateContent({
      model,
      contents: [
        `Poles kalimat narasi tutorial Bahasa Indonesia berikut agar cocok untuk voiceover.`,
        `Gaya yang diminta: ${styleGuide}`,
        `Kembalikan HANYA teks hasil polesan tanpa tanda kutip atau penjelasan tambahan.`,
        '',
        `Teks asli: ${text}`,
      ].join('\n'),
    });
    return response.text?.trim() || text;
  });
}

export async function generateStepVoiceover(params: {
  apiKey: string;
  ttsModel: string;
  text: string;
  ttsSettings: TtsSettings;
}): Promise<{ blob: Blob; durationMs: number }> {
  const { apiKey, ttsModel, text, ttsSettings } = params;
  if (!apiKey.trim()) {
    throw new Error('Masukkan GEMINI_API_KEY di Pengaturan terlebih dahulu.');
  }

  const script = text.trim();
  if (!script) {
    throw new Error('Naskah narasi kosong.');
  }

  const preset = getVoicePresetById(ttsSettings.voiceId);
  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });

  return withRetry(async () => {
    const response = await ai.models.generateContent({
      model: ttsModel,
      contents: [{ role: 'user', parts: [{ text: script }] }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: preset.geminiVoice,
            },
          },
        },
      },
    });

    const candidate = response.candidates?.[0];
    const audioPart = candidate?.content?.parts?.find((p) => p.inlineData?.data);
    if (!audioPart?.inlineData?.data) {
      throw new Error('Gemini TTS tidak mengembalikan data audio.');
    }

    const mimeType = audioPart.inlineData.mimeType || 'audio/L16;rate=24000';
    const rawBytes = base64ToUint8Array(audioPart.inlineData.data);

    if (
      mimeType.includes('wav') ||
      mimeType.includes('mpeg') ||
      mimeType.includes('ogg')
    ) {
      const blob = new Blob([rawBytes.slice().buffer], { type: mimeType });
      const durationMs = await decodeAudioDurationMs(blob);
      return { blob, durationMs };
    }

    // Parse sample rate from e.g. "audio/L16;codec=pcm;rate=24000"
    const rateMatch = mimeType.match(/rate=(\d+)/i);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
    return pcmToWavBlob(rawBytes, sampleRate, 1, 16);
  });
}

export async function generateVoiceSample(params: {
  apiKey: string;
  ttsModel: string;
  voiceId: string;
  speakingRate: number;
  stylePrompt: string;
}): Promise<{ blob: Blob; durationMs: number }> {
  const cacheKey = `${params.voiceId}:${params.speakingRate}:${params.stylePrompt}`;
  const cached = sampleAudioCache.get(cacheKey);
  if (cached) return cached;

  const result = await generateStepVoiceover({
    apiKey: params.apiKey,
    ttsModel: params.ttsModel,
    text: SAMPLE_VOICE_TEXT_ID,
    ttsSettings: {
      voiceId: params.voiceId,
      speakingRate: params.speakingRate,
      stylePrompt: params.stylePrompt,
      language: 'id-ID',
    },
  });
  sampleAudioCache.set(cacheKey, result);
  return result;
}
