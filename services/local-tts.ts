import { SAMPLE_VOICE_TEXT_ID } from './voice-presets';

export interface LocalTtsVoice {
  id: string;
  label: string;
  gender: string;
  style: string;
  builtin: boolean;
}

const localSampleCache = new Map<string, { blob: Blob; durationMs: number }>();

function normalizeBaseUrl(url: string): string {
  return (url || 'http://127.0.0.1:8765').trim().replace(/\/+$/, '');
}

async function decodeWavDurationMs(blob: Blob): Promise<number> {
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

export async function testLocalTtsConnection(
  baseUrl: string,
): Promise<{ ok: boolean; message: string }> {
  const url = normalizeBaseUrl(baseUrl);
  try {
    const res = await fetch(`${url}/health`);
    if (!res.ok) {
      return { ok: false, message: `Server lokal merespons HTTP ${res.status}.` };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      repo?: string;
      arch?: string;
      device?: string;
      loaded?: boolean;
      error?: string | null;
    };
    if (data.error) {
      return { ok: false, message: `Model error: ${data.error}` };
    }
    const statusText = data.loaded
      ? `Siap (${data.arch || 'F5-TTS'} di ${data.device || 'local'})`
      : `Sedang memuat model di ${data.device || 'local'}...`;
    return {
      ok: true,
      message: `${data.repo || 'F5-TTS-INDO-FINETUNE-V2'} — ${statusText}`,
    };
  } catch {
    return {
      ok: false,
      message: `Tidak dapat terhubung ke ${url}. Pastikan server lokal tts-server/start.sh sedang berjalan.`,
    };
  }
}

export async function fetchLocalVoices(
  baseUrl: string,
): Promise<LocalTtsVoice[]> {
  const url = normalizeBaseUrl(baseUrl);
  const res = await fetch(`${url}/voices`);
  if (!res.ok) {
    throw new Error(`Gagal memuat daftar suara lokal (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as { voices?: LocalTtsVoice[] };
  return data.voices ?? [];
}

export async function generateLocalStepVoiceover(params: {
  baseUrl: string;
  text: string;
  voiceId: string;
  speakingRate?: number;
}): Promise<{ blob: Blob; durationMs: number }> {
  const script = params.text.trim();
  if (!script) {
    throw new Error('Naskah narasi kosong.');
  }

  const url = normalizeBaseUrl(params.baseUrl);
  let res: Response;
  try {
    res = await fetch(`${url}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: script,
        voice_id: params.voiceId || 'reporter',
        speed: params.speakingRate ?? 1.0,
      }),
    });
  } catch {
    throw new Error(
      `Gagal terhubung ke server F5-TTS lokal (${url}). Pastikan tts-server/start.sh sedang berjalan.`,
    );
  }

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = (await res.json()) as { detail?: string };
      if (errJson.detail) detail = errJson.detail;
    } catch {
      // ignore
    }
    throw new Error(`F5-TTS lokal gagal: ${detail}`);
  }

  const blob = await res.blob();
  const headerMs = Number(res.headers.get('X-Audio-Duration-Ms'));
  const durationMs =
    Number.isFinite(headerMs) && headerMs > 0
      ? headerMs
      : await decodeWavDurationMs(blob);

  return { blob, durationMs };
}

export async function generateLocalVoiceSample(params: {
  baseUrl: string;
  voiceId: string;
  speakingRate?: number;
}): Promise<{ blob: Blob; durationMs: number }> {
  const cacheKey = `${params.baseUrl}:${params.voiceId}:${params.speakingRate ?? 1.0}`;
  const cached = localSampleCache.get(cacheKey);
  if (cached) return cached;

  const result = await generateLocalStepVoiceover({
    baseUrl: params.baseUrl,
    text: SAMPLE_VOICE_TEXT_ID,
    voiceId: params.voiceId,
    speakingRate: params.speakingRate,
  });
  localSampleCache.set(cacheKey, result);
  return result;
}
