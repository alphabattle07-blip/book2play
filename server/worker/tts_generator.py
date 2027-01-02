#!/usr/bin/env python3
"""
Book2Play Video TTS Generator (Single Studio Neural Voice).

Uses ONLY smooth Microsoft Neural voices (`en-US-AndrewNeural` or `en-US-AvaNeural`)
via `edge-tts` so every scene in a chapter video uses one consistent, natural voice
from start to finish with zero robotic fallback switching.
"""

import argparse
import asyncio
import json
import subprocess
import wave
from pathlib import Path
from typing import Dict, List, Tuple

ALLOWED_NEURAL_VOICES = {
    "en-US-AndrewNeural",
    "en-US-AvaNeural",
}
DEFAULT_NEURAL_VOICE = "en-US-AndrewNeural"


def probe_duration(ffprobe_bin: str, media_path: str) -> float:
    if media_path.lower().endswith(".wav"):
        try:
            with wave.open(media_path, "rb") as wf:
                frames = wf.getnframes()
                rate = wf.getframerate()
                if rate > 0 and frames > 0:
                    return max(0.2, frames / float(rate))
        except Exception:
            pass

    cmd = [
        ffprobe_bin,
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        media_path,
    ]
    out = subprocess.check_output(cmd, text=True).strip()
    try:
        return max(0.2, float(out))
    except ValueError as exc:
        raise RuntimeError(
            f"Could not determine audio duration for {media_path} (ffprobe returned '{out}')"
        ) from exc


def create_silence_wav(ffmpeg_bin: str, out_path: str, duration_sec: float) -> None:
    dur = max(0.05, round(duration_sec, 3))
    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=44100:cl=stereo",
            "-t",
            str(dur),
            "-c:a",
            "pcm_s16le",
            out_path,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def convert_to_wav(
    ffmpeg_bin: str, src_path: str, dst_wav: str, ffprobe_bin: str = "ffprobe"
) -> None:
    """
    Converts neural MP3 clips to 44.1kHz stereo PCM WAV while trimming excess
    synthetic leading/trailing silence and keeping a 40ms natural breath cushion.
    """
    trim_filter = (
        "silenceremove="
        "start_periods=1:start_duration=0:start_threshold=-45dB:start_silence=0.04:detection=peak,"
        "areverse,"
        "silenceremove="
        "start_periods=1:start_duration=0:start_threshold=-45dB:start_silence=0.04:detection=peak,"
        "areverse"
    )
    try:
        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-i",
                src_path,
                "-af",
                trim_filter,
                "-ar",
                "44100",
                "-ac",
                "2",
                "-c:a",
                "pcm_s16le",
                dst_wav,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if probe_duration(ffprobe_bin, dst_wav) >= 0.25:
            return
    except Exception:
        pass

    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-i",
            src_path,
            "-ar",
            "44100",
            "-ac",
            "2",
            "-c:a",
            "pcm_s16le",
            dst_wav,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


async def synth_edge_tts(text: str, voice: str, out_mp3: str) -> None:
    import edge_tts  # type: ignore

    # Multi-attempt retry with exponential backoff guarantees smooth neural synthesis
    # without ever falling back to a choppy robotic voice.
    backoffs = [0.7, 1.5, 2.5, 4.0, 6.0]
    last_err: Exception = RuntimeError("Unknown edge-tts error")
    for attempt, delay in enumerate(backoffs, start=1):
        try:
            communicate = edge_tts.Communicate(text=text, voice=voice, rate="+0%")
            await communicate.save(out_mp3)
            if Path(out_mp3).exists() and Path(out_mp3).stat().st_size > 256:
                return
            last_err = RuntimeError("edge-tts produced an empty audio file")
        except Exception as exc:
            last_err = exc
        if attempt < len(backoffs):
            await asyncio.sleep(delay)
    raise RuntimeError(
        f"edge-tts failed after {len(backoffs)} attempts for voice {voice}: {last_err}"
    )


def resolve_single_voice(narrator_voice: str) -> str:
    cleaned = (narrator_voice or "").strip()
    if cleaned in ALLOWED_NEURAL_VOICES:
        return cleaned
    return DEFAULT_NEURAL_VOICE


def assign_voice(
    speaker: str,
    role: str,
    voice_profile: str,
    provider: str,
    assigned_map: Dict[str, str],
    voice_mode: str = "single",
    narrator_voice: str = DEFAULT_NEURAL_VOICE,
) -> str:
    """Always returns the single chosen neural voice (Andrew or Ava) for the entire video."""
    return resolve_single_voice(narrator_voice)


async def synthesize_segment(
    text: str,
    voice: str,
    temp_dir: Path,
    seg_id: str,
    ffmpeg_bin: str,
    ffprobe_bin: str = "ffprobe",
) -> Tuple[str, str]:
    wav_path = str(temp_dir / f"{seg_id}.wav")
    mp3_path = str(temp_dir / f"{seg_id}.mp3")
    await synth_edge_tts(text, voice, mp3_path)
    convert_to_wav(ffmpeg_bin, mp3_path, wav_path, ffprobe_bin)
    return wav_path, "edge-tts"


def concat_wavs(ffmpeg_bin: str, wav_paths: List[str], out_wav: str, list_file: Path) -> None:
    lines = [
        f"file '{p.replace(chr(39), chr(39) + chr(92) + chr(39) + chr(39))}'"
        for p in wav_paths
    ]
    list_file.write_text("\n".join(lines) + "\n", encoding="utf-8")

    # Gentle studio EQ + compression so video narration sounds warm and smooth like the podcast audio
    voice_polish = (
        "highpass=f=75,acompressor=threshold=-18dB:ratio=2.2:attack=15:release=180:makeup=1.5"
    )
    try:
        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(list_file),
                "-af",
                voice_polish,
                "-ar",
                "44100",
                "-ac",
                "2",
                "-c:a",
                "pcm_s16le",
                out_wav,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return
    except subprocess.CalledProcessError:
        pass

    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(list_file),
            "-ar",
            "44100",
            "-ac",
            "2",
            "-c:a",
            "pcm_s16le",
            out_wav,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


async def run(args: argparse.Namespace) -> None:
    manifest_path = Path(args.manifest)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    clips_dir = out_dir / "clips"
    clips_dir.mkdir(parents=True, exist_ok=True)

    bundle = json.loads(manifest_path.read_text(encoding="utf-8"))
    chosen_voice = resolve_single_voice(args.narrator_voice)

    # Low concurrency (2) avoids Edge TTS rate limiting so every clip synthesizes cleanly
    all_tasks = []
    sem = asyncio.Semaphore(2)

    async def synth_bounded(seg_id: str, text: str) -> Tuple[str, str]:
        async with sem:
            wav_path, _ = await synthesize_segment(
                text=text,
                voice=chosen_voice,
                temp_dir=clips_dir,
                seg_id=seg_id,
                ffmpeg_bin=args.ffmpeg,
                ffprobe_bin=args.ffprobe,
            )
            return seg_id, wav_path

    for scene in bundle.get("scenes", []):
        for seg in scene.get("speechSegments", []):
            all_tasks.append(synth_bounded(seg["id"], seg["text"]))

    synth_results = await asyncio.gather(*all_tasks)
    wav_by_seg_id: Dict[str, str] = dict(synth_results)

    scene_results = []
    grand_total = 0.0

    # Smooth continuous inter-scene pacing (~0.38s-0.46s natural breath between scenes)
    FIRST_SCENE_LEAD_IN = 0.22
    NEXT_SCENE_LEAD_IN = 0.16
    BETWEEN_SCENE_TAIL_PAD = 0.22
    FINAL_SCENE_TAIL_PAD = 0.50
    INTRA_SCENE_MIN_PAUSE = 0.14
    INTRA_SCENE_MAX_PAUSE = 0.26

    scenes_list = bundle.get("scenes", [])
    total_scenes = len(scenes_list)

    for scene_idx, scene in enumerate(scenes_list):
        scene_num = int(scene["sceneNumber"])
        is_first_scene = scene_idx == 0
        is_last_scene = scene_idx == total_scenes - 1
        segments = scene.get("speechSegments", [])

        scene_wav_parts: List[str] = []
        segment_timings = []

        lead_in = FIRST_SCENE_LEAD_IN if is_first_scene else NEXT_SCENE_LEAD_IN
        lead_wav = str(clips_dir / f"s{scene_num}_lead.wav")
        create_silence_wav(args.ffmpeg, lead_wav, lead_in)
        scene_wav_parts.append(lead_wav)
        cursor = lead_in

        for seg_idx, seg in enumerate(segments):
            seg_id = seg["id"]
            speaker = seg["speaker"]
            role = seg["role"]
            text = seg["text"]
            is_last_seg = seg_idx == len(segments) - 1
            raw_pause = float(seg.get("pauseAfterSeconds", 0.22))
            pause_after = (
                0.0
                if is_last_seg
                else min(INTRA_SCENE_MAX_PAUSE, max(INTRA_SCENE_MIN_PAUSE, raw_pause))
            )

            wav_path = wav_by_seg_id[seg_id]
            dur = probe_duration(args.ffprobe, wav_path)
            start_sec = round(cursor, 3)
            end_sec = round(cursor + dur, 3)
            scene_wav_parts.append(wav_path)
            cursor += dur

            segment_timings.append(
                {
                    "id": seg_id,
                    "speaker": speaker,
                    "role": role,
                    "voice": chosen_voice,
                    "text": text,
                    "filePath": wav_path,
                    "startSeconds": start_sec,
                    "endSeconds": end_sec,
                    "durationSeconds": round(dur, 3),
                    "pauseAfterSeconds": round(pause_after, 3),
                }
            )

            if pause_after > 0:
                pause_wav = str(clips_dir / f"{seg_id}_pause.wav")
                create_silence_wav(args.ffmpeg, pause_wav, pause_after)
                scene_wav_parts.append(pause_wav)
                cursor += pause_after

        if not segments:
            tail_pad = max(1.8, 2.0 - cursor)
        else:
            tail_pad = FINAL_SCENE_TAIL_PAD if is_last_scene else BETWEEN_SCENE_TAIL_PAD

        tail_wav = str(clips_dir / f"s{scene_num}_tail.wav")
        create_silence_wav(args.ffmpeg, tail_wav, tail_pad)
        scene_wav_parts.append(tail_wav)
        cursor += tail_pad

        scene_wav_out = str(out_dir / f"scene_{scene_num}.wav")
        concat_wavs(
            args.ffmpeg,
            scene_wav_parts,
            scene_wav_out,
            clips_dir / f"scene_{scene_num}_concat.txt",
        )
        measured_scene_dur = probe_duration(args.ffprobe, scene_wav_out)
        grand_total += measured_scene_dur

        scene_results.append(
            {
                "sceneNumber": scene_num,
                "audioPath": scene_wav_out,
                "totalDurationSeconds": round(measured_scene_dur, 3),
                "segments": segment_timings,
            }
        )

    result_manifest = {
        "providerUsed": "edge-tts",
        "voiceUsed": chosen_voice,
        "narrationDir": str(out_dir),
        "audioManifestPath": str(out_dir / "audio_manifest.json"),
        "totalDurationSeconds": round(grand_total, 3),
        "scenes": scene_results,
    }

    (out_dir / "audio_manifest.json").write_text(
        json.dumps(result_manifest, indent=2),
        encoding="utf-8",
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Book2Play Single-Voice Neural Video TTS Generator")
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--provider", default="edge-tts")
    parser.add_argument("--voice-mode", default="single", choices=["single", "multi"])
    parser.add_argument("--narrator-voice", default=DEFAULT_NEURAL_VOICE)
    parser.add_argument("--ffmpeg", default="ffmpeg")
    parser.add_argument("--ffprobe", default="ffprobe")
    args = parser.parse_args()
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
