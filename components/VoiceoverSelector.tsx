import React, { useEffect, useState } from 'react';
import { Check, Cpu, Loader2, Play, Save, Volume2 } from 'lucide-react';
import { generateVoiceSample } from '../services/gemini';
import {
  fetchLocalVoices,
  generateLocalVoiceSample,
  type LocalTtsVoice,
} from '../services/local-tts';
import type { TtsProvider, TtsSettings } from '../services/types';
import {
  INDONESIAN_VOICE_PRESETS,
  LOCAL_F5_VOICE_PRESETS,
} from '../services/voice-presets';

interface VoiceoverSelectorProps {
  ttsProvider: TtsProvider;
  localTtsUrl: string;
  apiKey: string;
  ttsModel: string;
  ttsSettings: TtsSettings;
  onChange: (patch: Partial<TtsSettings>) => void;
  onSwitchProvider: (provider: TtsProvider) => void;
  onSaveAsTeamDefault: () => void;
  onError: (msg: string) => void;
}

export const VoiceoverSelector: React.FC<VoiceoverSelectorProps> = ({
  ttsProvider,
  localTtsUrl,
  apiKey,
  ttsModel,
  ttsSettings,
  onChange,
  onSwitchProvider,
  onSaveAsTeamDefault,
  onError,
}) => {
  const [loadingSampleId, setLoadingSampleId] = useState<string | null>(null);
  const [savedDefault, setSavedDefault] = useState(false);
  const [localVoices, setLocalVoices] = useState<LocalTtsVoice[]>(
    LOCAL_F5_VOICE_PRESETS.map((v) => ({ ...v, builtin: true })),
  );

  const isLocal = ttsProvider === 'local-f5';

  useEffect(() => {
    if (!isLocal) return;
    let cancelled = false;
    fetchLocalVoices(localTtsUrl)
      .then((voices) => {
        if (!cancelled && voices.length > 0) {
          setLocalVoices(voices);
        }
      })
      .catch(() => {
        // Fallback to built-in list when server is not reachable yet
      });
    return () => {
      cancelled = true;
    };
  }, [isLocal, localTtsUrl]);

  const handlePlaySample = async (voiceId: string) => {
    if (!isLocal && !apiKey.trim()) {
      onError('Masukkan GEMINI_API_KEY di Pengaturan untuk memutar sample suara.');
      return;
    }
    setLoadingSampleId(voiceId);
    try {
      const { blob } = isLocal
        ? await generateLocalVoiceSample({
            baseUrl: localTtsUrl,
            voiceId,
            speakingRate: ttsSettings.speakingRate,
          })
        : await generateVoiceSample({
            apiKey,
            ttsModel,
            voiceId,
            speakingRate: ttsSettings.speakingRate,
            stylePrompt: ttsSettings.stylePrompt,
          });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Gagal memutar contoh suara.',
      );
    } finally {
      setLoadingSampleId(null);
    }
  };

  const handleSaveDefault = () => {
    onSaveAsTeamDefault();
    setSavedDefault(true);
    setTimeout(() => setSavedDefault(false), 2000);
  };

  const voicesToShow = isLocal ? localVoices : INDONESIAN_VOICE_PRESETS;

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isLocal ? (
            <Cpu className="h-4 w-4 text-emerald-600" />
          ) : (
            <Volume2 className="h-4 w-4 text-indigo-600" />
          )}
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
            {isLocal
              ? 'Voiceover Lokal (F5-TTS Indo V2)'
              : 'Voiceover Gemini TTS (Bahasa Indonesia)'}
          </h3>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => {
                onSwitchProvider('local-f5');
                if (!localVoices.some((v) => v.id === ttsSettings.voiceId)) {
                  onChange({ voiceId: localVoices[0]?.id ?? 'reporter' });
                }
              }}
              className={`rounded-md px-2 py-0.5 font-medium transition ${
                isLocal
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Lokal F5-TTS
            </button>
            <button
              type="button"
              onClick={() => {
                onSwitchProvider('gemini');
                if (
                  !INDONESIAN_VOICE_PRESETS.some(
                    (v) => v.id === ttsSettings.voiceId,
                  )
                ) {
                  onChange({ voiceId: INDONESIAN_VOICE_PRESETS[0].id });
                }
              }}
              className={`rounded-md px-2 py-0.5 font-medium transition ${
                !isLocal
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Gemini TTS
            </button>
          </div>

          <button
            type="button"
            onClick={handleSaveDefault}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
          >
            {savedDefault ? (
              <>
                <Check className="h-3 w-3 text-emerald-600" /> Tersimpan
              </>
            ) : (
              <>
                <Save className="h-3 w-3" /> Default Tim
              </>
            )}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {voicesToShow.map((voice) => {
          const active = ttsSettings.voiceId === voice.id;
          const isLoading = loadingSampleId === voice.id;
          return (
            <div
              key={voice.id}
              onClick={() => onChange({ voiceId: voice.id })}
              className={`flex cursor-pointer items-center justify-between rounded-lg border px-2.5 py-2 transition ${
                active
                  ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/30'
                  : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <div className="min-w-0 pr-2">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-semibold text-slate-900">
                    {voice.label}
                  </span>
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                    {voice.gender}
                  </span>
                </div>
                <p className="truncate text-[11px] text-slate-500">
                  {voice.style}
                </p>
              </div>
              <button
                type="button"
                title="Putar Contoh Suara"
                onClick={(e) => {
                  e.stopPropagation();
                  void handlePlaySample(voice.id);
                }}
                disabled={isLoading}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-indigo-600 hover:bg-indigo-50 disabled:opacity-50"
              >
                {isLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" />
                )}
              </button>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
        <div>
          <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-600">
            <span>Kecepatan Bicara</span>
            <span className="font-mono text-indigo-600">
              {ttsSettings.speakingRate.toFixed(2)}x
            </span>
          </label>
          <input
            type="range"
            min={0.85}
            max={1.25}
            step={0.05}
            value={ttsSettings.speakingRate}
            onChange={(e) =>
              onChange({ speakingRate: Number(e.target.value) })
            }
            className="w-full accent-indigo-600"
          />
        </div>

        {!isLocal && (
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">
              Bahasa Output
            </label>
            <select
              value={ttsSettings.language}
              onChange={(e) =>
                onChange({ language: e.target.value as 'id-ID' | 'en-US' })
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
            >
              <option value="id-ID">Bahasa Indonesia (id-ID — Prioritas)</option>
              <option value="en-US">English (en-US)</option>
            </select>
          </div>
        )}

        {isLocal && (
          <div className="flex items-end">
            <p className="text-[11px] text-slate-500">
              Model lokal: <code className="text-emerald-700">F5-TTS-INDO-FINETUNE-V2</code> ({localTtsUrl})
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
