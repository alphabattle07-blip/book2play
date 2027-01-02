#!/usr/bin/env python3
"""
Book2Play Multi-Voice TTS Generator.

Generates separate voice tracks for Narrator and each distinct character using
affordable neural TTS (edge-tts) with graceful macOS `say` fallback when offline.
Preserves exact dialogue ordering, inserts natural pauses between speakers,
concatenates per-scene WAV files via FFmpeg, and writes `audio_manifest.json`
with exact measured timestamps for video-audio synchronization.
"""

import argparse
import asyncio
import json
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Dict, List, Tuple

EDGE_VOICE_BY_PROFILE = {
    "male_warm": "en-US-AndrewNeural",
    "female_bright": "en-US-AriaNeural",
    "male_energetic": "en-US-GuyNeural",
    "female_calm": "en-GB-SoniaNeural",
}

EDGE_ROTATION = [
    "en-US-AriaNeural",
    "en-US-GuyNeural",
    "en-GB-SoniaNeural",
    "en-US-BrianNeural",
    "en-US-JennyNeural",
]

MACOS_VOICE_BY_PROFILE = {
    "male_warm": "Daniel",
    "female_bright": "Samantha",
    "male_energetic": "Ralph",
    "female_calm": "Karen",
}

MACOS_ROTATION = ["Samantha", "Daniel", "Karen", "Moira", "Tessa"]


def probe_duration(ffprobe_bin: str, media_path: str) -> float:
    import wave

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
        raise RuntimeError(f"Could not determine audio duration for {media_path} (ffprobe returned '{out}')") from exc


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


def convert_to_wav(ffmpeg_bin: str, src_path: str, dst_wav: str, ffprobe_bin: str = "ffprobe") -> None:
    """
    Converts synthesized TTS clips to 44.1kHz stereo PCM WAV while trimming excess
    synthetic leading/trailing silence (common in edge-tts/say) and keeping a 40ms
    natural acoustic cushion on each end so no consonant or breath is ever clipped.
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
        # Safety check: if silence trimming ever stripped an unusually quiet clip too aggressively,
        # fall back cleanly to the unmodified audio conversion.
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

    communicate = edge_tts.Communicate(text=text, voice=voice, rate="+0%")
    await communicate.save(out_mp3)


def synth_macos_say(text: str, voice: str, out_aiff: str) -> None:
    say_bin = shutil.which("say")
    if not say_bin:
        raise RuntimeError("macOS 'say' binary not available")
    try:
        subprocess.run([say_bin, "-v", voice, "-o", out_aiff, text], check=True)
    except subprocess.CalledProcessError:
        # Retry with default system voice if specific voice is not downloaded
        subprocess.run([say_bin, "-o", out_aiff, text], check=True)


def assign_voice(
    speaker: str,
    role: str,
    voice_profile: str,
    provider: str,
    assigned_map: Dict[str, str],
    voice_mode: str = "single",
    narrator_voice: str = "en-US-AndrewNeural",
) -> str:
    # Single cohesive storyteller voice across the entire video
    if voice_mode == "single":
        return narrator_voice if provider == "edge-tts" else "Daniel"

    key = speaker.strip().lower()
    if key in assigned_map:
        return assigned_map[key]

    if provider == "edge-tts":
        if role == "narrator":
            voice = narrator_voice
        elif voice_profile in EDGE_VOICE_BY_PROFILE:
            voice = EDGE_VOICE_BY_PROFILE[voice_profile]
        else:
            voice = EDGE_ROTATION[len(assigned_map) % len(EDGE_ROTATION)]
    else:
        if role == "narrator":
            voice = "Daniel"
        elif voice_profile in MACOS_VOICE_BY_PROFILE:
            voice = MACOS_VOICE_BY_PROFILE[voice_profile]
        else:
            voice = MACOS_ROTATION[len(assigned_map) % len(MACOS_ROTATION)]

    assigned_map[key] = voice
    return voice


def synth_linux_espeak(text: str, voice: str, out_wav: str) -> None:
    espeak_bin = shutil.which("espeak-ng") or shutil.which("espeak")
    if not espeak_bin:
        raise RuntimeError("Linux espeak-ng binary not available")
    espeak_voice = "en-us+f3" if any(k in voice for k in ("Ava", "Aria", "Sonia", "Jenny")) else "en-us"
    subprocess.run([espeak_bin, "-v", espeak_voice, "-s", "158", "-w", out_wav, text], check=True)


async def synthesize_segment(
    text: str,
    voice: str,
    provider: str,
    temp_dir: Path,
    seg_id: str,
    ffmpeg_bin: str,
    ffprobe_bin: str = "ffprobe",
) -> Tuple[str, str]:
    wav_path = str(temp_dir / f"{seg_id}.wav")

    if provider == "edge-tts":
        mp3_path = str(temp_dir / f"{seg_id}.mp3")
        for attempt in range(1, 3):
            try:
                await synth_edge_tts(text, voice, mp3_path)
                convert_to_wav(ffmpeg_bin, mp3_path, wav_path, ffprobe_bin)
                return wav_path, "edge-tts"
            except Exception as exc:
                if attempt < 2:
                    await asyncio.sleep(1.2)
                    continue
                print(
                    f"[tts_generator] edge-tts failed for {seg_id} ({exc}); trying local TTS fallback",
                    file=sys.stderr,
                )

    if platform.system() == "Darwin" and shutil.which("say"):
        aiff_path = str(temp_dir / f"{seg_id}.aiff")
        fallback_voice = MACOS_VOICE_BY_PROFILE.get("female_bright", "Samantha") if "Aria" in voice or "Sonia" in voice else "Daniel"
        synth_macos_say(text, fallback_voice, aiff_path)
        convert_to_wav(ffmpeg_bin, aiff_path, wav_path, ffprobe_bin)
        return wav_path, "macos-say"

    if shutil.which("espeak-ng") or shutil.which("espeak"):
        raw_wav = str(temp_dir / f"{seg_id}_espeak.wav")
        synth_linux_espeak(text, voice, raw_wav)
        convert_to_wav(ffmpeg_bin, raw_wav, wav_path, ffprobe_bin)
        return wav_path, "espeak-ng"

    raise RuntimeError("No working TTS provider available (edge-tts, macOS say, and espeak-ng unavailable).")


def concat_wavs(ffmpeg_bin: str, wav_paths: List[str], out_wav: str, list_file: Path) -> None:
    lines = [f"file '{p.replace(chr(39), chr(39) + chr(92) + chr(39) + chr(39))}'" for p in wav_paths]
    list_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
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
    assigned_voices: Dict[str, str] = {}
    providers_used = set()

    # Pre-assign consistent voices across all scenes and synthesize clips in parallel (4-5x faster!)
    all_tasks = []
    voice_by_seg_id: Dict[str, str] = {}
    sem = asyncio.Semaphore(5)

    async def synth_bounded(seg_id: str, text: str, voice: str) -> Tuple[str, str, str]:
        async with sem:
            wav_path, actual_provider = await synthesize_segment(
                text=text,
                voice=voice,
                provider=args.provider,
                temp_dir=clips_dir,
                seg_id=seg_id,
                ffmpeg_bin=args.ffmpeg,
                ffprobe_bin=args.ffprobe,
            )
            return seg_id, wav_path, actual_provider

    for scene in bundle.get("scenes", []):
        for seg in scene.get("speechSegments", []):
            seg_id = seg["id"]
            voice = assign_voice(
                seg["speaker"],
                seg["role"],
                seg.get("voiceProfile") or "",
                args.provider,
                assigned_voices,
                voice_mode=args.voice_mode,
                narrator_voice=args.narrator_voice,
            )
            voice_by_seg_id[seg_id] = voice
            all_tasks.append(synth_bounded(seg_id, seg["text"], voice))

    synth_results = await asyncio.gather(*all_tasks)
    wav_by_seg_id: Dict[str, str] = {}
    for seg_id, wav_path, actual_provider in synth_results:
        wav_by_seg_id[seg_id] = wav_path
        providers_used.add(actual_provider)

    scene_results = []
    grand_total = 0.0

    # Continuous story pacing constants: eliminate multi-second dead air between scenes
    # while keeping a brief, natural breath (~0.38s-0.45s total between consecutive scenes)
    # so transitions feel smooth and intentional rather than abrupt.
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

        # Short lead-in so Scene 1 opens crisply and subsequent scenes resume right as the visual transition lands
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
            # Only apply intra-scene pause between consecutive lines within the same scene;
            # the last line uses the controlled inter-scene tail breath instead of double-stacking silence.
            pause_after = (
                0.0
                if is_last_seg
                else min(INTRA_SCENE_MAX_PAUSE, max(INTRA_SCENE_MIN_PAUSE, raw_pause))
            )

            voice = voice_by_seg_id[seg_id]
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
                    "voice": voice,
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

        # Short natural scene-ending breath instead of artificially padding 5-11s of dead silence
        # to match an arbitrary targetDurationSeconds. Guard silent scenes with a 2.0s minimum.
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
        "providerUsed": "+".join(sorted(providers_used)) if providers_used else args.provider,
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
    parser = argparse.ArgumentParser(description="Book2Play Multi-Voice TTS Generator")
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--provider", default="edge-tts")
    parser.add_argument("--voice-mode", default="single", choices=["single", "multi"])
    parser.add_argument("--narrator-voice", default="en-US-AndrewNeural")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    parser.add_argument("--ffprobe", default="ffprobe")
    args = parser.parse_args()
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
