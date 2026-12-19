# Hearth TTS Engine Notes

**Date:** 2026-12-14  
**Active Phase 1 Engine:** Piper ONNX (`en_US-lessac-medium`, 60.3 MiB) via `onnxruntime-node` + `phonemizer`, pre-staged under `data/models/piper/` (override via `PIPER_MODEL_DIR` / `PIPER_MODEL_NAME`).

## Measured Hardware Constraints (`Intel Core i5-8365U @ 1.60GHz`, CPU-only, no AVX-512 VNNI)

All candidates were benchmarked on the same 17-word test sentence (`3` trials idle, `3` trials while Ollama `qwen3.5:2b` was actively streaming on CPU):

- **Kokoro-82M `q8` (88.1 MiB, +276 MB RSS):** `14,585 ms` median idle (`0.50×` real-time) · `27,128 ms` median contended (`0.27×` real-time). Stage profiling showed ~100% of runtime is the ONNX forward pass; without AVX-512 VNNI, `q8` quantization overhead is net-negative on this CPU.
- **Kokoro-82M `fp32` (310.4 MiB, +571 MB RSS):** `5,934 ms` median idle (`1.23×` real-time) · `12,582 ms` median contended (`0.58×` real-time). Faster than `q8`, but still drops below real-time when Ollama is generating.
- **Piper `en_US-lessac-medium` (60.3 MiB, +143.5 MB RSS):** `1,036 ms` median idle (`5.44×` real-time) · `1,315 ms` median contended (`4.28×` real-time, `1.27×` slowdown). Survives concurrent Ollama generation well above real-time.

## Swap-In Alternatives (Evaluated, Not Built)

1. **Kokoro-82M (`fp32`)**: If Piper's VITS voice prosody/quality on dense technical Hearth output feels unsatisfactory by ear, `lib/tts/engine.ts` isolates the synthesis backend so swapping to Kokoro `fp32` (or running on a VNNI-equipped CPU) requires no route or UI changes.
2. **NVIDIA MagpieTTS (`357m`) via `NeMo-Speech.cpp` sidecar**: Evaluated as a future swap-in alternative if Kokoro/Piper language coverage (Arabic, Korean, Vietnamese) or built-in text normalization (`apply_TN`) becomes an observed requirement—not built now to avoid maintaining a C++ sidecar container prematurely.
