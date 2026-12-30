import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { env, WORKER_DIR } from '../config/env.js';

const execFileAsync = promisify(execFile);

export interface UploadedBookChapter {
  id: string;
  number: number;
  title: string;
  wordCount: number;
  estimatedReadMinutes: number;
  estimatedPlayMinutes: number;
  preview: string;
  content: string;
}

export interface UploadedBookRecord {
  id: string;
  title: string;
  author: string;
  category: string;
  synopsis: string;
  coverBg: string;
  coverAccent: string;
  textColor: string;
  source: 'user-pdf';
  hasFullText: true;
  pageCount: number;
  chapterCount: number;
  fileName: string;
  uploadedAt: string;
  chapters: UploadedBookChapter[];
}

const COVER_PALETTES = [
  { bg: '#0E3A4D', accent: '#2CE080', text: '#FFFFFF' },
  { bg: '#1D3557', accent: '#A8DADC', text: '#FFFFFF' },
  { bg: '#4A235A', accent: '#F7DC6F', text: '#FFFFFF' },
  { bg: '#7E2F23', accent: '#FADBD8', text: '#FFFFFF' },
  { bg: '#1B4F3E', accent: '#A3E4D7', text: '#FFFFFF' },
  { bg: '#2C3E50', accent: '#85C1E9', text: '#FFFFFF' },
];

function getUploadsBaseDir(): string {
  return path.join(env.outputDir, 'uploaded_books');
}

function getBooksIndexPath(): string {
  return path.join(getUploadsBaseDir(), 'books.json');
}

function getPdfFilesDir(): string {
  return path.join(getUploadsBaseDir(), 'files');
}

async function readStore(): Promise<UploadedBookRecord[]> {
  try {
    const raw = await fs.readFile(getBooksIndexPath(), 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as UploadedBookRecord[]) : [];
  } catch {
    return [];
  }
}

async function writeStore(books: UploadedBookRecord[]): Promise<void> {
  await fs.mkdir(getUploadsBaseDir(), { recursive: true });
  await fs.writeFile(getBooksIndexPath(), JSON.stringify(books, null, 2), 'utf-8');
}

function cleanFileNameToTitle(fileName: string): string {
  return fileName
    .replace(/\.pdf$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export async function listUploadedBooks(): Promise<Omit<UploadedBookRecord, 'chapters'>[]> {
  const books = await readStore();
  return books
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))
    .map(({ chapters: _chapters, ...summary }) => summary);
}

export async function getUploadedBookById(bookId: string): Promise<UploadedBookRecord | null> {
  const books = await readStore();
  return books.find((b) => b.id === bookId) || null;
}

export async function deleteUploadedBook(bookId: string): Promise<boolean> {
  const books = await readStore();
  const existing = books.find((b) => b.id === bookId);
  if (!existing) return false;

  const remaining = books.filter((b) => b.id !== bookId);
  await writeStore(remaining);

  const pdfPath = path.join(getPdfFilesDir(), `${bookId}.pdf`);
  await fs.unlink(pdfPath).catch(() => undefined);
  return true;
}

export async function ingestUploadedPdf(params: {
  tempFilePath: string;
  originalFileName: string;
  title?: string;
  author?: string;
  category?: string;
}): Promise<UploadedBookRecord> {
  const bookId = `upload-${crypto.randomUUID().slice(0, 10)}`;
  await fs.mkdir(getPdfFilesDir(), { recursive: true });
  const savedPdfPath = path.join(getPdfFilesDir(), `${bookId}.pdf`);
  const extractJsonPath = path.join(getPdfFilesDir(), `${bookId}_extract.json`);

  await fs.copyFile(params.tempFilePath, savedPdfPath);
  await fs.unlink(params.tempFilePath).catch(() => undefined);

  const scriptPath = path.join(WORKER_DIR, 'pdf_extractor.py');

  try {
    await execFileAsync(
      env.pythonBin,
      [scriptPath, '--pdf', savedPdfPath, '--out', extractJsonPath],
      { maxBuffer: 25 * 1024 * 1024 },
    );
  } catch (err: any) {
    await fs.unlink(savedPdfPath).catch(() => undefined);
    await fs.unlink(extractJsonPath).catch(() => undefined);
    const stderrMsg = String(err?.stderr || err?.message || 'Failed to read PDF file.').trim();
    throw new Error(stderrMsg);
  }

  let extracted: {
    title?: string;
    author?: string;
    pageCount: number;
    synopsis: string;
    chapters: UploadedBookChapter[];
  };

  try {
    const rawJson = await fs.readFile(extractJsonPath, 'utf-8');
    extracted = JSON.parse(rawJson);
  } finally {
    // Delete both temporary JSON AND raw uploaded PDF binary immediately after extraction
    // so large PDF files never bloat server storage (the user's phone stores their library locally).
    await fs.unlink(extractJsonPath).catch(() => undefined);
    await fs.unlink(savedPdfPath).catch(() => undefined);
  }

  const fallbackTitle = cleanFileNameToTitle(params.originalFileName) || 'My Uploaded Book';
  const finalTitle = (params.title || '').trim() || (extracted.title || '').trim() || fallbackTitle;
  const finalAuthor = (params.author || '').trim() || (extracted.author || '').trim() || 'Personal PDF Upload';
  const finalCategory = (params.category || '').trim() || 'Self-Growth';

  const books = await readStore();
  const palette = COVER_PALETTES[books.length % COVER_PALETTES.length];

  const record: UploadedBookRecord = {
    id: bookId,
    title: finalTitle.slice(0, 110),
    author: finalAuthor.slice(0, 80),
    category: finalCategory,
    synopsis: extracted.synopsis || `Uploaded PDF book (${extracted.pageCount} pages, ${extracted.chapters.length} chapters).`,
    coverBg: palette.bg,
    coverAccent: palette.accent,
    textColor: palette.text,
    source: 'user-pdf',
    hasFullText: true,
    pageCount: extracted.pageCount || 1,
    chapterCount: extracted.chapters.length,
    fileName: params.originalFileName,
    uploadedAt: new Date().toISOString(),
    chapters: extracted.chapters,
  };

  books.unshift(record);
  await writeStore(books);
  return record;
}
