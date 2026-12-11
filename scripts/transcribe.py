"""Transcribe a lecture offline and write the JSON the upload page accepts.

Usage: python scripts/transcribe.py <audio> <out.json> [--hausa-model <path>]
"""

import argparse
import json


def arabic_words(audio: str) -> list[dict]:
    import mlx_whisper

    # Arabic is forced: verse detection matches the recited Arabic, not the explanation.
    # condition_on_previous_text=False stops Whisper looping and dropping verses on long recordings.
    result = mlx_whisper.transcribe(
        audio,
        path_or_hf_repo="mlx-community/whisper-large-v3-turbo",
        language="ar",
        word_timestamps=True,
        condition_on_previous_text=False,
        verbose=False,
    )
    return [
        word(w["word"], w["start"], w["end"])
        for segment in result["segments"]
        for w in segment.get("words", [])
        if w["word"].strip()
    ]


def hausa_words(audio: str, model: str) -> list[dict]:
    import torch
    from transformers import pipeline

    asr = pipeline(
        "automatic-speech-recognition",
        model=model,
        device="mps" if torch.backends.mps.is_available() else "cpu",
        chunk_length_s=30,
    )
    kwargs = {"generate_kwargs": {"language": "hausa", "task": "transcribe"}}
    try:
        chunks = asr(audio, return_timestamps="word", **kwargs)["chunks"]
    except Exception as error:  # some fine-tunes lack alignment heads; fall back to chunk times
        print(f"word timestamps failed ({error}); using chunk timestamps")
        chunks = asr(audio, return_timestamps=True, **kwargs)["chunks"]
    words = []
    for chunk in chunks:
        start, end = chunk["timestamp"]
        if start is None or not chunk["text"].strip():
            continue
        words.append(word(chunk["text"], start, start if end is None else max(start, end)))
    return words


def word(text: str, start: float, end: float) -> dict:
    return {"text": text.strip(), "start": round(start, 3), "end": round(end, 3), "type": "word"}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("audio")
    parser.add_argument("out")
    parser.add_argument(
        "--hausa-model",
        help="N-ATLaS Hausa-ASR (transformers) model path; adds a Hausa `explanation` pass for AI drafts",
    )
    args = parser.parse_args()

    transcript = {"language_code": "ar", "words": arabic_words(args.audio)}
    print(f"{len(transcript['words'])} Arabic words")
    if args.hausa_model:
        transcript["explanation"] = {"language_code": "ha", "words": hausa_words(args.audio, args.hausa_model)}
        print(f"{len(transcript['explanation']['words'])} Hausa words")
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(transcript, f, ensure_ascii=False)
    print(f"-> {args.out}")


if __name__ == "__main__":
    main()
