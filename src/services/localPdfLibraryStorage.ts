import AsyncStorage from '@react-native-async-storage/async-storage';
import { LibraryBook } from '../data/publicLibraryData';

const INDEX_KEY = '@book2play/local_uploaded_books_index_v1';
const DETAIL_PREFIX = '@book2play/local_uploaded_book_detail_v1:';

function toSummary(book: LibraryBook): LibraryBook {
  const { chapters, supplementarySections: _supplementary, ...rest } = book;
  return {
    ...rest,
    chapterCount: book.chapterCount ?? chapters?.length ?? 0,
  };
}

/**
 * Loads the user's locally saved PDF book list from phone storage (fast, offline-ready).
 */
export async function loadLocalUploadedBooksIndex(): Promise<LibraryBook[]> {
  try {
    const raw = await AsyncStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LibraryBook[]) : [];
  } catch {
    return [];
  }
}

/**
 * Saves an uploaded PDF book (lightweight summary in the index + full chapters in per-book storage)
 * directly onto the phone's local storage so it persists across app restarts and offline usage.
 */
export async function saveLocalUploadedBook(book: LibraryBook): Promise<void> {
  try {
    const current = await loadLocalUploadedBooksIndex();
    const summary = toSummary(book);
    const nextIndex = [summary, ...current.filter((b) => b.id !== book.id)];

    const writes: Promise<void>[] = [
      AsyncStorage.setItem(INDEX_KEY, JSON.stringify(nextIndex)),
    ];

    if (book.chapters && book.chapters.length > 0) {
      writes.push(AsyncStorage.setItem(`${DETAIL_PREFIX}${book.id}`, JSON.stringify(book)));
    }

    await Promise.all(writes);
  } catch {
    // Best-effort local persistence
  }
}

/**
 * Loads a locally stored PDF book with all extracted chapters from phone storage.
 */
export async function loadLocalUploadedBookDetail(bookId: string): Promise<LibraryBook | null> {
  try {
    const raw = await AsyncStorage.getItem(`${DETAIL_PREFIX}${bookId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LibraryBook;
    if (parsed && Array.isArray(parsed.chapters) && parsed.chapters.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Removes a PDF book strictly from this phone's local storage (never deletes shared server assets).
 */
export async function removeLocalUploadedBook(bookId: string): Promise<void> {
  try {
    const current = await loadLocalUploadedBooksIndex();
    const nextIndex = current.filter((b) => b.id !== bookId);
    await Promise.all([
      AsyncStorage.setItem(INDEX_KEY, JSON.stringify(nextIndex)),
      AsyncStorage.removeItem(`${DETAIL_PREFIX}${bookId}`),
    ]);
  } catch {
    // Ignore storage errors
  }
}
