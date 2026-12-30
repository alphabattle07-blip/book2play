# Book2Play Backend — Render / Docker Production Image
# Bundles Node.js 22 + Python 3 (Pillow, edge-tts, pypdf) + FFmpeg + DejaVu fonts + espeak-ng
FROM node:22-bookworm-slim

# Install system runtime dependencies for whiteboard rendering, audio/video muxing, fast C++ PDF extraction, and TTS fallback
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    python3-pip \
    ffmpeg \
    poppler-utils \
    fonts-dejavu-core \
    espeak-ng \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# 1. Install Node.js dependencies (including devDependencies needed for TypeScript compilation)
COPY package.json package-lock.json ./
RUN npm ci

# 2. Install Python worker dependencies inside /app/worker/.venv (auto-detected by src/config/env.ts)
COPY worker/requirements.txt ./worker/requirements.txt
RUN python3 -m venv /app/worker/.venv \
  && /app/worker/.venv/bin/pip install --no-cache-dir --upgrade pip \
  && /app/worker/.venv/bin/pip install --no-cache-dir -r /app/worker/requirements.txt

# 3. Copy backend source, Python workers, and static vector illustration assets
COPY tsconfig.json ./
COPY src ./src
COPY worker ./worker
COPY assets ./assets

# 4. Compile TypeScript to dist/ and remove dev-only Node packages to keep image lean
RUN npm run build && npm prune --omit=dev

# Ensure runtime output directories exist
RUN mkdir -p /app/output/objects /app/output/audio-summaries /app/output/uploaded_books

ENV NODE_ENV=production
ENV PORT=10000
ENV TTS_PROVIDER=edge-tts
ENV PYTHON_BIN=/app/worker/.venv/bin/python

EXPOSE 10000

CMD ["node", "dist/index.js"]
