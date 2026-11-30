# Book2Play

Book2Play transforms nonfiction book chapters into short, entertaining **60–90 second black-and-white hand-drawn educational animated plays**, complete with narration, distinct character voices, chapter explanations, 3 important lessons, 5 practical actions, and a 7-day learning plan.

## Repository Structure

```text
Book2Play/
├── src/                                  # Expo React Native frontend (Expo Router)
│   ├── app/                              # Onboarding & personalization screens
│   ├── components/
│   │   └── ChapterAnimationPlayer.tsx    # expo-video player + learning summary UI
│   └── services/animationApi.ts          # Typed client for the animation backend
└── server/                               # Node.js (TypeScript) + Python AI-to-Animation Engine
    ├── src/
    │   ├── config/env.ts                 # LLM, Redis/BullMQ, Supabase Storage, FFmpeg config
    │   ├── prompts/systemPrompt.ts       # Structured Chapter-to-Play SYSTEM_PROMPT
    │   ├── schemas/chapterPlaySchema.ts  # Strict Zod validation for AI JSON output
    │   ├── services/
    │   │   ├── aiAnalyzer.ts             # OpenAI / Gemini / Anthropic / PoC mock analyzer
    │   │   ├── kinodrawAdapter.ts        # Dedicated JSON -> KinoDraw Markdown + manifest adapter
    │   │   ├── ttsService.ts             # Multi-voice TTS orchestrator (narrator + characters)
    │   │   ├── animationEngine.ts        # KinoDraw CLI / B&W 2D sketch engine orchestrator
    │   │   ├── videoProcessor.ts         # FFmpeg sync, 1280x720 MP4 stitch, ffprobe validation
    │   │   └── storageService.ts         # Supabase Storage upload (book2play/books/...)
    │   ├── jobs/animationQueue.ts        # BullMQ + Redis background queue (with local fallback)
    │   ├── routes/animationRoutes.ts     # REST API endpoints
    │   └── scripts/runPoc.ts             # End-to-end sample chapter PoC runner
    └── worker/
        ├── requirements.txt              # Pillow, edge-tts
        ├── tts_generator.py              # Multi-voice neural TTS + silence pacing
        └── kinodraw_renderer.py          # KinoDraw CLI bridge + B&W 2D hand-drawn renderer
```

## Quick Start

### 1. Mobile Frontend (Expo)
```bash
npm install
npx expo start
```

### 2. AI-to-Animation Backend & Python Worker
Prerequisites: Node.js 20+, Python 3.9+, and `ffmpeg`/`ffprobe` (`brew install ffmpeg`).

```bash
cd server
npm install
cp .env.example .env

# Python worker environment
cd worker
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cd ..

# Run the end-to-end sample chapter proof of concept (generates a verified 60-90s MP4)
npm run poc

# Start the API server (http://localhost:4100)
npm run dev
```

## API Endpoints
- `GET /health` — Service & provider status
- `POST /api/animations/generate` — Queue chapter-to-animation generation (`bookId`, `chapterId`, `bookTitle`, `chapterTitle`, `chapterContent`)
- `POST /api/animations/generate-sample` — Queue the sample chapter proof of concept
- `GET /api/animations/jobs/:jobId` — Poll generation status (`pending`, `analyzing`, `generating_audio`, `generating_animation`, `processing_video`, `uploading`, `completed`, `failed`) and retrieve the finished MP4 URL + learning content
