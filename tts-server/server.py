import io
import os
import threading
from pathlib import Path
from typing import Optional

import soundfile as sf
import torch
import torchaudio
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from huggingface_hub import hf_hub_download
from pydantic import BaseModel, Field


def _soundfile_torchaudio_load(filepath, *args, **kwargs):
    data, sr = sf.read(str(filepath), dtype="float32", always_2d=True)
    return torch.from_numpy(data.T.copy()), sr


# Bypass torchaudio 2.11+ torchcodec shared-lib dependency using soundfile
torchaudio.load = _soundfile_torchaudio_load

REPO_ID = "Eempostor/F5-TTS-INDO-FINETUNE-V2"
BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "models"
VOICES_DIR = BASE_DIR / "voices"
MODELS_DIR.mkdir(parents=True, exist_ok=True)
VOICES_DIR.mkdir(parents=True, exist_ok=True)

BUILTIN_VOICES = [
    {
        "id": "reporter",
        "label": "Reporter Berita (Default)",
        "gender": "Wanita",
        "style": "Jelas, netral, artikulasi berita/tutorial",
        "filename": "ref_reporter.mp3",
    },
    {
        "id": "windah",
        "label": "Windah — Santai & Ekspresif",
        "gender": "Pria",
        "style": "Kasual, enerjik, conversational",
        "filename": "ref_windah.mp3",
    },
    {
        "id": "prabowo",
        "label": "Narator Formal (Tegas)",
        "gender": "Pria",
        "style": "Tegas, berat, formal",
        "filename": "ref_prabowo.mp3",
    },
]

app = FastAPI(title="Mitsuki Local F5-TTS Server")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Audio-Duration-Ms"],
)

_model_lock = threading.Lock()
_f5tts = None
_device = "cuda" if torch.cuda.is_available() else "cpu"
_model_arch = None
_load_error: Optional[str] = None


def ensure_hf_file(filename: str) -> Path:
    local_path = MODELS_DIR / filename
    if local_path.exists() and local_path.stat().st_size > 0:
        return local_path
    downloaded = hf_hub_download(
        repo_id=REPO_ID,
        filename=filename,
        local_dir=str(MODELS_DIR),
    )
    return Path(downloaded)


def get_f5tts():
    global _f5tts, _model_arch, _load_error
    if _f5tts is not None:
        return _f5tts

    with _model_lock:
        if _f5tts is not None:
            return _f5tts

        from f5_tts.api import F5TTS

        ckpt_path = ensure_hf_file("f5_tts_indo_v2.pt")
        vocab_path = ensure_hf_file("vocab.txt")

        # Ensure default reference audio exists
        for v in BUILTIN_VOICES:
            try:
                ensure_hf_file(v["filename"])
            except Exception as exc:
                print(f"[mitsuki-tts] Warning: failed to download {v['filename']}: {exc}")

        last_err = None
        for arch in ("F5TTS_v1_Base", "F5TTS_Base"):
            try:
                print(f"[mitsuki-tts] Loading {REPO_ID} ({arch}) on {_device}...")
                _f5tts = F5TTS(
                    model=arch,
                    ckpt_file=str(ckpt_path),
                    vocab_file=str(vocab_path),
                    device=_device,
                )
                _model_arch = arch
                _load_error = None
                print(f"[mitsuki-tts] Ready! Arch={arch}, device={_device}")
                return _f5tts
            except Exception as exc:
                last_err = exc
                print(f"[mitsuki-tts] Arch {arch} failed: {exc}")

        _load_error = str(last_err)
        raise RuntimeError(f"Gagal memuat model F5-TTS: {last_err}")


def ensure_wav(audio_path: Path) -> Path:
    if audio_path.suffix.lower() == ".wav":
        return audio_path
    wav_path = audio_path.with_suffix(".wav")
    if wav_path.exists() and wav_path.stat().st_size > 0:
        return wav_path
    data, sr = sf.read(str(audio_path), dtype="float32")
    if data.ndim > 1:
        data = data.mean(axis=1)
    sf.write(str(wav_path), data, sr, format="WAV", subtype="PCM_16")
    return wav_path


def resolve_voice_file(voice_id: str) -> Path:
    # 1. Check custom voices directory
    for ext in (".wav", ".mp3", ".flac", ".ogg"):
        custom = VOICES_DIR / f"{voice_id}{ext}"
        if custom.exists():
            return ensure_wav(custom)

    # 2. Check built-in voices
    for v in BUILTIN_VOICES:
        if v["id"] == voice_id:
            return ensure_wav(ensure_hf_file(v["filename"]))

    # 3. Fallback to default reporter voice
    return ensure_wav(ensure_hf_file(BUILTIN_VOICES[0]["filename"]))


class TtsRequest(BaseModel):
    text: str = Field(..., min_length=1)
    voice_id: str = Field(default="reporter")
    ref_text: str = Field(default="")
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    nfe_step: int = Field(default=32, ge=8, le=64)


@app.on_event("startup")
def on_startup():
    # Preload model in background thread so server binds port immediately
    def _bg_load():
        try:
            get_f5tts()
        except Exception as exc:
            print(f"[mitsuki-tts] Startup preload error: {exc}")

    threading.Thread(target=_bg_load, daemon=True).start()


@app.get("/health")
def health():
    return {
        "ok": _load_error is None,
        "repo": REPO_ID,
        "arch": _model_arch,
        "device": _device,
        "loaded": _f5tts is not None,
        "error": _load_error,
    }


@app.get("/voices")
def list_voices():
    voices = [
        {
            "id": v["id"],
            "label": v["label"],
            "gender": v["gender"],
            "style": v["style"],
            "builtin": True,
        }
        for v in BUILTIN_VOICES
    ]
    for path in sorted(VOICES_DIR.iterdir()):
        if path.suffix.lower() in (".wav", ".mp3", ".flac", ".ogg"):
            voices.append(
                {
                    "id": path.stem,
                    "label": f"{path.stem} (Custom)",
                    "gender": "Custom",
                    "style": "Referensi suara lokal",
                    "builtin": False,
                }
            )
    return {"voices": voices}


@app.post("/tts")
def synthesize(req: TtsRequest):
    script = req.text.strip()
    if not script:
        raise HTTPException(status_code=400, detail="Teks narasi kosong.")

    try:
        model = get_f5tts()
        ref_file = resolve_voice_file(req.voice_id)

        with _model_lock:
            wav, sr, _ = model.infer(
                ref_file=str(ref_file),
                ref_text=req.ref_text.strip(),
                gen_text=script,
                speed=req.speed,
                nfe_step=req.nfe_step,
            )

        buf = io.BytesIO()
        sf.write(buf, wav, sr, format="WAV", subtype="PCM_16")
        wav_bytes = buf.getvalue()
        duration_ms = int(round((len(wav) / float(sr)) * 1000))

        return Response(
            content=wav_bytes,
            media_type="audio/wav",
            headers={"X-Audio-Duration-Ms": str(duration_ms)},
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"F5-TTS error: {exc}") from exc


if __name__ == "__main__":
    import uvicorn

    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8765"))
    uvicorn.run(app, host=host, port=port)
