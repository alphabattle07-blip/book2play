import { neon, NeonQueryFunction } from '@neondatabase/serverless';
import { env } from '../config/env.js';

let sqlClient: NeonQueryFunction<false, false> | null = null;
let schemaReady = false;
let schemaInitPromise: Promise<void> | null = null;

export function isDatabaseConfigured(): boolean {
  return Boolean(env.databaseUrl && env.databaseUrl.trim().length > 0);
}

export function getSql(): NeonQueryFunction<false, false> {
  if (!isDatabaseConfigured()) {
    throw new Error(
      'Neon database is not configured. Add DATABASE_URL to server/.env and restart the server.',
    );
  }
  if (!sqlClient) {
    sqlClient = neon(env.databaseUrl);
  }
  return sqlClient;
}

/**
 * Ensures all Book2Play tables exist in Neon PostgreSQL:
 * - users
 * - audio_summaries
 * - animation_assets (permanent asset registry for images, audio, manifests, chapter MP4s, full-book MP4s)
 * - scene_manifests (structured chapter storyboards & asset references)
 * - chapter_generation_jobs (resumable chapter pipeline job records)
 * - full_book_video_jobs (resumable full-book assembly job records)
 *
 * Safe to call multiple times (idempotent & concurrency-safe).
 */
export async function ensureAuthSchema(): Promise<void> {
  if (schemaReady) return;
  if (schemaInitPromise) return schemaInitPromise;

  schemaInitPromise = (async () => {
    const sql = getSql();

    await sql`
      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        daily_minutes_goal INTEGER NOT NULL DEFAULT 10,
        selected_goals JSONB NOT NULL DEFAULT '[]'::jsonb,
        selected_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_users_email ON users (email)
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS audio_summaries (
        book_id TEXT PRIMARY KEY,
        summary_json JSONB NOT NULL,
        audio_url TEXT NOT NULL,
        duration_seconds DOUBLE PRECISION NOT NULL,
        word_count INTEGER NOT NULL,
        voice TEXT NOT NULL,
        provider_used TEXT NOT NULL,
        book_content_hash TEXT,
        normalized_title TEXT,
        access_scope TEXT NOT NULL DEFAULT 'SHARED_REUSABLE',
        reuse_permitted BOOLEAN NOT NULL DEFAULT TRUE,
        owner_user_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`ALTER TABLE audio_summaries ADD COLUMN IF NOT EXISTS book_content_hash TEXT`;
    await sql`ALTER TABLE audio_summaries ADD COLUMN IF NOT EXISTS normalized_title TEXT`;
    await sql`ALTER TABLE audio_summaries ADD COLUMN IF NOT EXISTS access_scope TEXT NOT NULL DEFAULT 'SHARED_REUSABLE'`;
    await sql`ALTER TABLE audio_summaries ADD COLUMN IF NOT EXISTS reuse_permitted BOOLEAN NOT NULL DEFAULT TRUE`;
    await sql`ALTER TABLE audio_summaries ADD COLUMN IF NOT EXISTS owner_user_id TEXT`;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_audio_summaries_content_hash
      ON audio_summaries (book_content_hash, access_scope, reuse_permitted)
      WHERE book_content_hash IS NOT NULL
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS animation_assets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id TEXT NOT NULL,
        chapter_id TEXT,
        chapter_order INTEGER,
        scene_id TEXT,
        asset_type TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        config_version TEXT NOT NULL,
        prompt_version TEXT,
        model_name TEXT,
        storage_provider TEXT NOT NULL,
        storage_bucket TEXT NOT NULL,
        storage_key TEXT NOT NULL,
        file_format TEXT NOT NULL,
        file_size_bytes BIGINT NOT NULL DEFAULT 0,
        duration_seconds DOUBLE PRECISION,
        width INTEGER,
        height INTEGER,
        video_codec TEXT,
        audio_codec TEXT,
        dependency_hashes JSONB NOT NULL DEFAULT '{}'::jsonb,
        metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        status TEXT NOT NULL DEFAULT 'PENDING',
        idempotency_key TEXT UNIQUE NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_animation_assets_lookup
      ON animation_assets (book_id, chapter_id, asset_type, status)
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_animation_assets_hash
      ON animation_assets (asset_type, content_hash, config_version, status)
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_animation_assets_book_type
      ON animation_assets (book_id, asset_type, status)
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS scene_manifests (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id TEXT NOT NULL,
        chapter_id TEXT NOT NULL,
        chapter_order INTEGER NOT NULL DEFAULT 1,
        content_hash TEXT NOT NULL,
        config_version TEXT NOT NULL,
        play_json JSONB NOT NULL,
        storyboard_json JSONB NOT NULL,
        scene_asset_refs JSONB NOT NULL DEFAULT '[]'::jsonb,
        audio_asset_id UUID,
        status TEXT NOT NULL DEFAULT 'READY',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (book_id, chapter_id, content_hash, config_version)
      )
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_scene_manifests_book_chapter
      ON scene_manifests (book_id, chapter_id, status)
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS chapter_generation_jobs (
        job_id TEXT PRIMARY KEY,
        dedupe_key TEXT NOT NULL,
        book_id TEXT NOT NULL,
        chapter_id TEXT NOT NULL,
        chapter_order INTEGER NOT NULL DEFAULT 1,
        content_hash TEXT NOT NULL,
        config_version TEXT NOT NULL,
        status TEXT NOT NULL,
        progress INTEGER NOT NULL DEFAULT 0,
        reused_assets_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        video_asset_id UUID,
        result_json JSONB,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_chapter_jobs_dedupe
      ON chapter_generation_jobs (dedupe_key, updated_at DESC)
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_chapter_jobs_book_chapter
      ON chapter_generation_jobs (book_id, chapter_id, updated_at DESC)
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS full_book_video_jobs (
        job_id TEXT PRIMARY KEY,
        book_id TEXT NOT NULL,
        manifest_hash TEXT NOT NULL,
        config_version TEXT NOT NULL,
        status TEXT NOT NULL,
        progress INTEGER NOT NULL DEFAULT 0,
        total_chapters INTEGER NOT NULL DEFAULT 0,
        reused_chapters INTEGER NOT NULL DEFAULT 0,
        generated_chapters INTEGER NOT NULL DEFAULT 0,
        completed_chapters INTEGER NOT NULL DEFAULT 0,
        chapter_statuses_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        video_asset_id UUID,
        result_json JSONB,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_full_book_jobs_book
      ON full_book_video_jobs (book_id, updated_at DESC)
    `;

    // =========================================================================
    // PHASE 2: Central Reusable Book Library, Permissions & User Reading State
    // =========================================================================

    // Extend Phase 1 animation_assets with chapter_text_hash & access/reuse permissions
    await sql`ALTER TABLE animation_assets ADD COLUMN IF NOT EXISTS chapter_text_hash TEXT`;
    await sql`ALTER TABLE animation_assets ADD COLUMN IF NOT EXISTS access_scope TEXT NOT NULL DEFAULT 'SHARED_REUSABLE'`;
    await sql`ALTER TABLE animation_assets ADD COLUMN IF NOT EXISTS reuse_permitted BOOLEAN NOT NULL DEFAULT TRUE`;
    await sql`ALTER TABLE animation_assets ADD COLUMN IF NOT EXISTS owner_user_id TEXT`;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_animation_assets_chapter_text_hash
      ON animation_assets (asset_type, chapter_text_hash, config_version, status, reuse_permitted)
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_animation_assets_access_owner
      ON animation_assets (access_scope, reuse_permitted, owner_user_id)
    `;

    await sql`ALTER TABLE scene_manifests ADD COLUMN IF NOT EXISTS chapter_text_hash TEXT`;
    await sql`ALTER TABLE scene_manifests ADD COLUMN IF NOT EXISTS access_scope TEXT NOT NULL DEFAULT 'SHARED_REUSABLE'`;
    await sql`ALTER TABLE scene_manifests ADD COLUMN IF NOT EXISTS reuse_permitted BOOLEAN NOT NULL DEFAULT TRUE`;
    await sql`ALTER TABLE scene_manifests ADD COLUMN IF NOT EXISTS owner_user_id TEXT`;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_scene_manifests_chapter_text_hash
      ON scene_manifests (chapter_text_hash, config_version, status, reuse_permitted)
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS canonical_books (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        normalized_title TEXT NOT NULL,
        author TEXT NOT NULL,
        normalized_author TEXT NOT NULL,
        isbn TEXT,
        publisher TEXT,
        edition_label TEXT,
        language TEXT NOT NULL DEFAULT 'en',
        category TEXT NOT NULL DEFAULT 'Self-Growth',
        synopsis TEXT NOT NULL DEFAULT '',
        source_type TEXT NOT NULL DEFAULT 'USER_PRIVATE',
        license_type TEXT NOT NULL DEFAULT 'private-personal-only',
        access_scope TEXT NOT NULL DEFAULT 'PRIVATE_OWNER_ONLY',
        reuse_permitted BOOLEAN NOT NULL DEFAULT FALSE,
        owner_user_id TEXT,
        source_document_hash TEXT,
        normalized_text_hash TEXT NOT NULL,
        chapter_structure_hash TEXT NOT NULL,
        chapter_count INTEGER NOT NULL DEFAULT 0,
        page_count INTEGER NOT NULL DEFAULT 0,
        processing_status TEXT NOT NULL DEFAULT 'INGESTED',
        config_version TEXT NOT NULL DEFAULT 'v1',
        metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_canonical_books_isbn
      ON canonical_books (isbn) WHERE isbn IS NOT NULL
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_canonical_books_text_hash
      ON canonical_books (normalized_text_hash, access_scope, reuse_permitted)
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_canonical_books_structure_hash
      ON canonical_books (chapter_structure_hash, access_scope, reuse_permitted)
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_canonical_books_title_author
      ON canonical_books (normalized_title, normalized_author, access_scope, reuse_permitted)
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_canonical_books_owner
      ON canonical_books (owner_user_id) WHERE owner_user_id IS NOT NULL
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS canonical_chapters (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        canonical_book_id TEXT NOT NULL REFERENCES canonical_books(id) ON DELETE CASCADE,
        chapter_id TEXT NOT NULL,
        chapter_order INTEGER NOT NULL,
        title TEXT NOT NULL,
        normalized_text_hash TEXT NOT NULL,
        word_count INTEGER NOT NULL DEFAULT 0,
        preview TEXT NOT NULL DEFAULT '',
        content_text TEXT NOT NULL,
        detection_method TEXT NOT NULL DEFAULT 'heading_pattern',
        content_class TEXT NOT NULL DEFAULT 'main_chapter',
        section_kind TEXT NOT NULL DEFAULT 'chapter',
        parent_part_title TEXT,
        classification_confidence TEXT NOT NULL DEFAULT 'high',
        classification_reason TEXT NOT NULL DEFAULT '',
        access_scope TEXT NOT NULL DEFAULT 'PRIVATE_OWNER_ONLY',
        reuse_permitted BOOLEAN NOT NULL DEFAULT FALSE,
        owner_user_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (canonical_book_id, chapter_id)
      )
    `;

    await sql`
      ALTER TABLE canonical_chapters
      ADD COLUMN IF NOT EXISTS detection_method TEXT NOT NULL DEFAULT 'heading_pattern'
    `;
    await sql`
      ALTER TABLE canonical_chapters
      ADD COLUMN IF NOT EXISTS content_class TEXT NOT NULL DEFAULT 'main_chapter'
    `;
    await sql`
      ALTER TABLE canonical_chapters
      ADD COLUMN IF NOT EXISTS section_kind TEXT NOT NULL DEFAULT 'chapter'
    `;
    await sql`
      ALTER TABLE canonical_chapters
      ADD COLUMN IF NOT EXISTS parent_part_title TEXT
    `;
    await sql`
      ALTER TABLE canonical_chapters
      ADD COLUMN IF NOT EXISTS classification_confidence TEXT NOT NULL DEFAULT 'high'
    `;
    await sql`
      ALTER TABLE canonical_chapters
      ADD COLUMN IF NOT EXISTS classification_reason TEXT NOT NULL DEFAULT ''
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_canonical_chapters_text_hash
      ON canonical_chapters (normalized_text_hash, reuse_permitted, access_scope)
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS user_library_books (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id TEXT NOT NULL,
        canonical_book_id TEXT NOT NULL REFERENCES canonical_books(id) ON DELETE CASCADE,
        local_book_id TEXT NOT NULL,
        custom_title TEXT,
        private_file_key TEXT,
        import_match_type TEXT NOT NULL DEFAULT 'PRIVATE_UPLOAD',
        reused_chapter_count INTEGER NOT NULL DEFAULT 0,
        is_saved BOOLEAN NOT NULL DEFAULT TRUE,
        imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, canonical_book_id)
      )
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_user_library_books_user
      ON user_library_books (user_id, updated_at DESC)
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS user_reading_progress (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id TEXT NOT NULL,
        canonical_book_id TEXT NOT NULL,
        chapter_id TEXT NOT NULL,
        completed BOOLEAN NOT NULL DEFAULT FALSE,
        last_position_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
        bookmarked BOOLEAN NOT NULL DEFAULT FALSE,
        notes TEXT NOT NULL DEFAULT '',
        downloaded_locally BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, canonical_book_id, chapter_id)
      )
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_user_reading_progress_user_book
      ON user_reading_progress (user_id, canonical_book_id)
    `;

    // =========================================================================
    // PHASE 3: Job Reliability (Retries/Recovery), Storage Snapshots & Indexes
    // =========================================================================

    await sql`ALTER TABLE chapter_generation_jobs ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 1`;
    await sql`ALTER TABLE chapter_generation_jobs ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 3`;
    await sql`ALTER TABLE chapter_generation_jobs ADD COLUMN IF NOT EXISTS last_stage TEXT`;

    await sql`ALTER TABLE full_book_video_jobs ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 1`;
    await sql`ALTER TABLE full_book_video_jobs ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 3`;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_chapter_jobs_status_updated
      ON chapter_generation_jobs (status, updated_at DESC)
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_full_book_jobs_status_updated
      ON full_book_video_jobs (status, updated_at DESC)
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_animation_assets_monitoring
      ON animation_assets (status, asset_type, file_size_bytes)
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS storage_usage_snapshots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        storage_provider TEXT NOT NULL,
        total_object_bytes BIGINT NOT NULL DEFAULT 0,
        temp_storage_bytes BIGINT NOT NULL DEFAULT 0,
        canonical_books_count INTEGER NOT NULL DEFAULT 0,
        chapter_videos_count INTEGER NOT NULL DEFAULT 0,
        full_book_videos_count INTEGER NOT NULL DEFAULT 0,
        scene_images_count INTEGER NOT NULL DEFAULT 0,
        audio_assets_count INTEGER NOT NULL DEFAULT 0,
        failed_jobs_count INTEGER NOT NULL DEFAULT 0,
        warnings_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_storage_snapshots_recorded_at
      ON storage_usage_snapshots (recorded_at DESC)
    `;

    // =========================================================================
    // Book Quiz Engine: Permanent Reusable Quizzes + Per-User Score Attempts
    // =========================================================================

    await sql`
      CREATE TABLE IF NOT EXISTS book_quizzes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id TEXT NOT NULL,
        book_content_hash TEXT NOT NULL,
        scope_key TEXT NOT NULL DEFAULT 'full-book',
        chapter_id TEXT,
        difficulty TEXT NOT NULL DEFAULT 'medium',
        question_count INTEGER NOT NULL DEFAULT 5,
        quiz_json JSONB NOT NULL,
        provider_used TEXT NOT NULL DEFAULT 'gemini',
        access_scope TEXT NOT NULL DEFAULT 'SHARED_REUSABLE',
        reuse_permitted BOOLEAN NOT NULL DEFAULT TRUE,
        owner_user_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_book_quizzes_book_lookup
      ON book_quizzes (book_id, scope_key, difficulty, question_count, updated_at DESC)
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_book_quizzes_content_hash
      ON book_quizzes (book_content_hash, scope_key, difficulty, question_count, access_scope, reuse_permitted)
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS user_quiz_attempts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id TEXT NOT NULL,
        quiz_id UUID NOT NULL REFERENCES book_quizzes(id) ON DELETE CASCADE,
        book_id TEXT NOT NULL,
        score INTEGER NOT NULL,
        total_questions INTEGER NOT NULL,
        percentage INTEGER NOT NULL,
        answers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_user_quiz_attempts_user_book
      ON user_quiz_attempts (user_id, book_id, completed_at DESC)
    `;

    schemaReady = true;
  })();

  try {
    await schemaInitPromise;
  } catch (err) {
    schemaInitPromise = null;
    throw err;
  }
}

export async function initDatabase(): Promise<void> {
  if (!isDatabaseConfigured()) {
    console.warn(
      '[Book2Play DB] DATABASE_URL not set in server/.env — Neon endpoints will return 503 until configured.',
    );
    return;
  }

  try {
    await ensureAuthSchema();
    console.log(
      '[Book2Play DB] Connected to Neon PostgreSQL & verified users, audio_summaries, animation_assets, scene_manifests, chapter_generation_jobs, full_book_video_jobs tables.',
    );
  } catch (err) {
    console.error('[Book2Play DB] Failed to initialize Neon schema:', err);
  }
}
