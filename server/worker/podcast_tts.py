#!/usr/bin/env python3
"""
Book2Play Premium 15-Minute Educational Podcast TTS Worker.

Synthesizes each paragraph across the 6 podcast sections in parallel using neural
edge-tts (with graceful macOS `say` fallback), inserts natural breathing & section
pauses, measures exact section timestamps for chapter jumping, and masters the
final broadcast-ready MP3 with FFmpeg.
"""

import argparse
import asyncio
import json
import platform
import re
import shutil
import subprocess
import sys
import wave
from pathlib import Path
from typing import Dict, List, Tuple


def split_paragraph_chunks(text: str, max_chars: int = 900) -> List[str]:
    clean = re.sub(r"\s+", " ", text).strip()
    if not clean:
        return []
    if len(clean) <= max_chars:
        return [clean]

    sentences = re.split(r"(?<=[.!?])\s+", clean)
    chunks: List[str] = []
    buf: List[str] = []
    buf_len = 0

    for sent in sentences:
        sent = sent.strip()
        if not sent:
            continue
        if buf and buf_len + len(sent) + 1 > max_chars:
            chunks.append(" ".join(buf))
            buf = [sent]
            buf_len = len(sent)
        else:
            buf.append(sent)
            buf_len += len(sent) + 1

    if buf:
        chunks.append(" ".join(buf))
    return chunks


def probe_duration(ffprobe_bin: str, media_path: str) -> float:
    if media_path.lower().endswith(".wav"):
        try:
            with wave.open(media_path, "rb") as wf:
                frames = wf.getnframes()
                rate = wf.getframerate()
                if rate > 0 and frames > 0:
                    return max(0.15, frames / float(rate))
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
    return max(0.15, float(out))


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


def convert_to_wav(ffmpeg_bin: str, src_path: str, dst_wav: str) -> None:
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


async def synth_edge_tts(text: str, voice: str, rate: str, out_mp3: str) -> None:
    import edge_tts  # type: ignore

    last_err = None
    for attempt in range(3):
        try:
            communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
            await communicate.save(out_mp3)
            if Path(out_mp3).exists() and Path(out_mp3).stat().st_size > 256:
                return
        except Exception as exc:
            last_err = exc
            await asyncio.sleep(0.8 * (attempt + 1))
    raise RuntimeError(f"edge-tts failed after retries: {last_err}")


def synth_macos_say(text: str, voice: str, out_aiff: str) -> None:
    say_bin = shutil.which("say")
    if not say_bin:
        raise RuntimeError("macOS 'say' binary not available")
    mac_voice = "Samantha" if any(k in voice for k in ("Ava", "Aria", "Sonia", "Jenny")) else "Daniel"
    try:
        subprocess.run([say_bin, "-v", mac_voice, "-r", "158", "-o", out_aiff, text], check=True)
    except subprocess.CalledProcessError:
        subprocess.run([say_bin, "-r", "158", "-o", out_aiff, text], check=True)


def synth_linux_espeak(text: str, voice: str, out_wav: str) -> None:
    espeak_bin = shutil.which("espeak-ng") or shutil.which("espeak")
    if not espeak_bin:
        raise RuntimeError("Linux espeak-ng binary not available")
    espeak_voice = "en-us+f3" if any(k in voice for k in ("Ava", "Aria", "Sonia", "Jenny")) else "en-us"
    subprocess.run([espeak_bin, "-v", espeak_voice, "-s", "152", "-w", out_wav, text], check=True)


async def synthesize_chunk(
    text: str,
    voice: str,
    rate: str,
    provider: str,
    temp_dir: Path,
    chunk_id: str,
    ffmpeg_bin: str,
) -> Tuple[str, str]:
    wav_path = str(temp_dir / f"{chunk_id}.wav")

    if provider == "edge-tts":
        mp3_path = str(temp_dir / f"{chunk_id}.mp3")
        for attempt in range(1, 3):
            try:
                await synth_edge_tts(text, voice, rate, mp3_path)
                convert_to_wav(ffmpeg_bin, mp3_path, wav_path)
                return wav_path, "edge-tts"
            except Exception as exc:
                if attempt < 2:
                    await asyncio.sleep(1.2)
                    continue
                print(
                    f"[podcast_tts] edge-tts failed for {chunk_id} ({exc}); trying local TTS fallback",
                    file=sys.stderr,
                )

    if platform.system() == "Darwin" and shutil.which("say"):
        aiff_path = str(temp_dir / f"{chunk_id}.aiff")
        synth_macos_say(text, voice, aiff_path)
        convert_to_wav(ffmpeg_bin, aiff_path, wav_path)
        return wav_path, "macos-say"

    if shutil.which("espeak-ng") or shutil.which("espeak"):
        raw_wav = str(temp_dir / f"{chunk_id}_espeak.wav")
        synth_linux_espeak(text, voice, raw_wav)
        convert_to_wav(ffmpeg_bin, raw_wav, wav_path)
        return wav_path, "espeak-ng"

    raise RuntimeError("No working TTS provider available.")


def master_podcast_mp3(
    ffmpeg_bin: str,
    wav_paths: List[str],
    out_mp3: str,
    list_file: Path,
) -> None:
    lines = [
        f"file '{p.replace(chr(39), chr(39) + chr(92) + chr(39) + chr(39))}'"
        for p in wav_paths
    ]
    list_file.write_text("\n".join(lines) + "\n", encoding="utf-8")

    # Broadcast-style gentle EQ, compression, and loudness normalization (-16 LUFS podcast standard)
    podcast_filter = (
        "highpass=f=75,"
        "acompressor=threshold=-18dB:ratio=2.4:attack=15:release=180:makeup=2,"
        "loudnorm=I=-16:TP=-1.5:LRA=11"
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
                podcast_filter,
                "-ar",
                "44100",
                "-ac",
                "2",
                "-c:a",
                "libmp3lame",
                "-b:a",
                "128k",
                out_mp3,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except subprocess.CalledProcessError:
        # Clean fallback without filter chain if FFmpeg build lacks loudnorm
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
                "libmp3lame",
                "-b:a",
                "128k",
                out_mp3,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )


async def run(args: argparse.Namespace) -> None:
    manifest = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    clips_dir = out_dir / "clips_tmp"
    if clips_dir.exists():
        shutil.rmtree(clips_dir, ignore_errors=True)
    clips_dir.mkdir(parents=True, exist_ok=True)

    sections = manifest.get("sections", [])
    sem = asyncio.Semaphore(5)

    # Flatten paragraph chunks while remembering section & paragraph boundaries
    chunk_plan: List[Tuple[str, int, int, str]] = []
    for sec in sections:
        sec_id = str(sec["id"])
        paragraphs = [p.strip() for p in re.split(r"\n{2,}", sec["narrationText"]) if p.strip()]
        for p_idx, para in enumerate(paragraphs):
            pieces = split_paragraph_chunks(para, max_chars=900)
            for c_idx, piece in enumerate(pieces):
                chunk_id = f"{sec_id}_p{p_idx}_c{c_idx}"
                chunk_plan.append((chunk_id, int(sec["partNumber"]), p_idx, piece))

    async def synth_bounded(chunk_id: str, text: str) -> Tuple[str, str, str]:
        async with sem:
            wav_path, provider_used = await synthesize_chunk(
                text=text,
                voice=args.voice,
                rate=args.rate,
                provider=args.provider,
                temp_dir=clips_dir,
                chunk_id=chunk_id,
                ffmpeg_bin=args.ffmpeg,
            )
            return chunk_id, wav_path, provider_used

    synth_results = await asyncio.gather(*(synth_bounded(cid, txt) for cid, _, _, txt in chunk_plan))
    wav_by_id: Dict[str, str] = {}
    providers_used = set()
    for cid, wpath, prov in synth_results:
        wav_by_id[cid] = wpath
        providers_used.add(prov)

    # Create reusable silence clips for natural podcast cadence
    lead_sil = str(clips_dir / "sil_lead.wav")
    para_sil = str(clips_dir / "sil_para.wav")
    sec_sil = str(clips_dir / "sil_section.wav")
    tail_sil = str(clips_dir / "sil_tail.wav")
    create_silence_wav(args.ffmpeg, lead_sil, 0.55)
    create_silence_wav(args.ffmpeg, para_sil, 0.55)
    create_silence_wav(args.ffmpeg, sec_sil, 1.25)
    create_silence_wav(args.ffmpeg, tail_sil, 1.1)

    concat_wavs: List[str] = [lead_sil]
    cursor = 0.55
    section_timings = []

    for s_idx, sec in enumerate(sections):
        sec_id = str(sec["id"])
        part_num = int(sec["partNumber"])
        sec_start = round(cursor, 2)

        sec_chunks = [item for item in chunk_plan if item[1] == part_num]
        prev_p_idx = None

        for cid, _, p_idx, _ in sec_chunks:
            if prev_p_idx is not None and p_idx != prev_p_idx:
                concat_wavs.append(para_sil)
                cursor += 0.55
            wpath = wav_by_id[cid]
            dur = probe_duration(args.ffprobe, wpath)
            concat_wavs.append(wpath)
            cursor += dur
            prev_p_idx = p_idx

        sec_end = round(cursor, 2)
        section_timings.append(
            {
                "id": sec_id,
                "partNumber": part_num,
                "startSeconds": sec_start,
                "endSeconds": sec_end,
                "durationSeconds": round(max(0.1, sec_end - sec_start), 2),
            }
        )

        if s_idx < len(sections) - 1:
            concat_wavs.append(sec_sil)
            cursor += 1.25

    concat_wavs.append(tail_sil)

    final_mp3 = str(out_dir / "podcast_summary.mp3")
    master_podcast_mp3(args.ffmpeg, concat_wavs, final_mp3, clips_dir / "concat.txt")
    measured_total = round(probe_duration(args.ffprobe, final_mp3), 2)

    result = {
        "audioPath": final_mp3,
        "providerUsed": "+".join(sorted(providers_used)) if providers_used else args.provider,
        "voice": args.voice,
        "totalDurationSeconds": measured_total,
        "sections": section_timings,
    }
    (out_dir / "podcast_audio_manifest.json").write_text(
        json.dumps(result, indent=2),
        encoding="utf-8",
    )

    # Clean up temporary WAV clips to keep output directory tidy
    shutil.rmtree(clips_dir, ignore_errors=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Book2Play 15-Minute Podcast TTS Worker")
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--provider", default="edge-tts")
    parser.add_argument("--voice", default="en-US-AndrewNeural")
    parser.add_argument("--rate", default="-4%")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    parser.add_argument("--ffprobe", default="ffprobe")
    args = parser.parse_args()
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
