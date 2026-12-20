import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { BookCard } from '../../components/BookCard';
import { PrimaryButton } from '../../components/PrimaryButton';
import { colors, radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { LIBRARY_CATEGORIES, LOCAL_PUBLIC_BOOKS } from '../../data/publicLibraryData';
import {
  deleteUploadedBook,
  fetchUploadedBooks,
  uploadPdfBook,
} from '../../services/booksApi';

interface PickedPdf {
  uri: string;
  name: string;
  mimeType?: string;
  size?: number;
}

const UPLOAD_CATEGORIES = LIBRARY_CATEGORIES.filter((c) => c !== 'All');

function filenameToTitle(fileName: string): string {
  return fileName
    .replace(/\.pdf$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export default function MyLibraryScreen() {
  const { action } = useLocalSearchParams<{ action?: string }>();
  const {
    savedBookIds,
    generatedPlays,
    uploadedBooks,
    setUploadedBooks,
    addUploadedBook,
    removeUploadedBook,
  } = useOnboarding();

  const [segment, setSegment] = useState<'uploads' | 'saved' | 'plays'>('uploads');
  const [loadingUploads, setLoadingUploads] = useState(false);

  // Upload PDF modal state
  const [pickedPdf, setPickedPdf] = useState<PickedPdf | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [bookTitle, setBookTitle] = useState('');
  const [bookAuthor, setBookAuthor] = useState('');
  const [bookCategory, setBookCategory] = useState<string>('Self-Growth');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const loadUploads = useCallback(async () => {
    setLoadingUploads(true);
    const list = await fetchUploadedBooks();
    setUploadedBooks(list);
    setLoadingUploads(false);
  }, [setUploadedBooks]);

  useEffect(() => {
    void loadUploads();
  }, [loadUploads]);

  const handlePickPdf = useCallback(async () => {
    setUploadError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const file = result.assets[0];
      setPickedPdf({
        uri: file.uri,
        name: file.name || 'book.pdf',
        mimeType: file.mimeType || 'application/pdf',
        size: file.size,
      });
      setBookTitle(filenameToTitle(file.name || ''));
      setBookAuthor('');
      setBookCategory('Self-Growth');
      setModalVisible(true);
    } catch (err: any) {
      Alert.alert('Unable to open file picker', err?.message || 'Please try again.');
    }
  }, []);

  // Support deep-link shortcut from Home screen ("Upload PDF")
  useEffect(() => {
    if (action === 'upload') {
      setSegment('uploads');
      void handlePickPdf();
    }
  }, [action, handlePickPdf]);

  const handleConfirmUpload = async () => {
    if (!pickedPdf) return;
    setUploading(true);
    setUploadError(null);
    try {
      const created = await uploadPdfBook({
        uri: pickedPdf.uri,
        name: pickedPdf.name,
        mimeType: pickedPdf.mimeType,
        title: bookTitle.trim() || undefined,
        author: bookAuthor.trim() || undefined,
        category: bookCategory,
      });
      addUploadedBook(created);
      setModalVisible(false);
      setPickedPdf(null);
      setSegment('uploads');
      // Take the user straight into their uploaded book's extracted chapters!
      router.push(`/book/${created.id}`);
    } catch (err: any) {
      setUploadError(
        err?.message ||
          'Failed to upload PDF. Make sure the Book2Play backend is running on the same Wi-Fi.',
      );
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteUpload = (bookId: string, title: string) => {
    Alert.alert('Remove PDF Book', `Delete "${title}" from your uploaded library?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const ok = await deleteUploadedBook(bookId);
          if (ok) {
            removeUploadedBook(bookId);
          }
        },
      },
    ]);
  };

  const savedBooks = LOCAL_PUBLIC_BOOKS.filter((b) => savedBookIds.includes(b.id));
  const playList = Object.values(generatedPlays).sort((a, b) =>
    b.completedAt.localeCompare(a.completedAt),
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerTopRow}>
            <Text style={styles.title}>My Library</Text>
            <Pressable
              onPress={handlePickPdf}
              style={({ pressed }) => [styles.uploadPillBtn, pressed && styles.pressed]}
            >
              <Feather name="upload" size={14} color={colors.navy} />
              <Text style={styles.uploadPillText}>Upload PDF</Text>
            </Pressable>
          </View>

          <View style={styles.segmentRow}>
            <Pressable
              onPress={() => setSegment('uploads')}
              style={[styles.segmentBtn, segment === 'uploads' && styles.segmentBtnActive]}
            >
              <Text style={[styles.segmentText, segment === 'uploads' && styles.segmentTextActive]}>
                {`My PDFs (${uploadedBooks.length})`}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setSegment('saved')}
              style={[styles.segmentBtn, segment === 'saved' && styles.segmentBtnActive]}
            >
              <Text style={[styles.segmentText, segment === 'saved' && styles.segmentTextActive]}>
                {`Saved (${savedBooks.length})`}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setSegment('plays')}
              style={[styles.segmentBtn, segment === 'plays' && styles.segmentBtnActive]}
            >
              <Text style={[styles.segmentText, segment === 'plays' && styles.segmentTextActive]}>
                {`Plays (${playList.length})`}
              </Text>
            </Pressable>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {segment === 'uploads' ? (
            <>
              {/* Clean Upload PDF Drop Banner */}
              <Pressable
                onPress={handlePickPdf}
                style={({ pressed }) => [styles.uploadBanner, pressed && styles.pressed]}
              >
                <View style={styles.uploadIconCircle}>
                  <Feather name="file-plus" size={20} color={colors.navy} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.uploadBannerTitle}>Add Your Own PDF Book</Text>
                  <Text style={styles.uploadBannerSub}>
                    Upload any text PDF — we extract every chapter so you can read or animate it.
                  </Text>
                </View>
                <Feather name="chevron-right" size={18} color={colors.blue} />
              </Pressable>

              {loadingUploads && uploadedBooks.length === 0 ? (
                <View style={styles.loadingWrap}>
                  <ActivityIndicator size="small" color={colors.blue} />
                  <Text style={styles.loadingText}>Loading your uploaded PDFs...</Text>
                </View>
              ) : uploadedBooks.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Feather name="file-text" size={28} color={colors.blue} />
                  <Text style={styles.emptyTitle}>No uploaded books yet</Text>
                  <Text style={styles.emptyBody}>
                    Upload a PDF textbook, ebook, or study guide (up to 25 MB) to split it into
                    chapters and turn any chapter into an animated play.
                  </Text>
                  <PrimaryButton
                    label="Choose PDF File"
                    leftIcon={<Feather name="upload" size={15} color={colors.navy} />}
                    onPress={handlePickPdf}
                  />
                </View>
              ) : (
                <View style={styles.stack}>
                  {uploadedBooks.map((book) => (
                    <View key={book.id} style={styles.uploadRowWrap}>
                      <View style={{ flex: 1 }}>
                        <BookCard
                          book={book}
                          variant="row"
                          onPress={() => router.push(`/book/${book.id}`)}
                        />
                      </View>
                      <Pressable
                        onPress={() => handleDeleteUpload(book.id, book.title)}
                        style={styles.deleteBtn}
                        hitSlop={8}
                      >
                        <Feather name="trash-2" size={16} color={colors.textMuted} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
            </>
          ) : segment === 'saved' ? (
            savedBooks.length === 0 ? (
              <View style={styles.emptyCard}>
                <Feather name="bookmark" size={28} color={colors.textMuted} />
                <Text style={styles.emptyTitle}>No saved books yet</Text>
                <Text style={styles.emptyBody}>
                  Explore our free public library and bookmark books to turn their chapters into
                  animated plays.
                </Text>
                <PrimaryButton
                  label="Explore Public Library"
                  onPress={() => router.push('/(tabs)/explore')}
                />
              </View>
            ) : (
              <View style={styles.stack}>
                {savedBooks.map((book) => (
                  <BookCard
                    key={book.id}
                    book={book}
                    variant="row"
                    onPress={() => router.push(`/book/${book.id}`)}
                  />
                ))}
              </View>
            )
          ) : playList.length === 0 ? (
            <View style={styles.emptyCard}>
              <Feather name="film" size={28} color={colors.blue} />
              <Text style={styles.emptyTitle}>No generated plays yet</Text>
              <Text style={styles.emptyBody}>
                Open any book chapter and tap &ldquo;Generate Animated Play&rdquo; to create your
                first 60–90s hand-drawn educational video.
              </Text>
              <PrimaryButton
                label="Try Sample Play Now"
                onPress={() => router.push('/chapter/atomic-habits/chapter-1')}
              />
            </View>
          ) : (
            <View style={styles.stack}>
              {playList.map((play) => (
                <Pressable
                  key={play.key}
                  onPress={() => router.push(`/chapter/${play.bookId}/${play.chapterId}`)}
                  style={styles.playCard}
                >
                  <View style={styles.playIcon}>
                    <Feather name="play" size={18} color={colors.navy} />
                  </View>
                  <View style={styles.playMeta}>
                    <Text style={styles.playBook}>{play.bookTitle}</Text>
                    <Text style={styles.playChapter} numberOfLines={2}>
                      {play.chapterTitle}
                    </Text>
                    {play.durationSeconds ? (
                      <Text style={styles.playDur}>{`${Math.round(play.durationSeconds)}s animated play`}</Text>
                    ) : null}
                  </View>
                  <Feather name="chevron-right" size={18} color={colors.textMuted} />
                </Pressable>
              ))}
            </View>
          )}
        </ScrollView>
      </View>

      {/* Confirm & Name Uploaded PDF Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!uploading) setModalVisible(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add PDF Book</Text>
              <Pressable
                onPress={() => !uploading && setModalVisible(false)}
                hitSlop={8}
                disabled={uploading}
              >
                <Feather name="x" size={20} color={colors.navy} />
              </Pressable>
            </View>

            {pickedPdf ? (
              <View style={styles.fileChip}>
                <Feather name="file-text" size={16} color={colors.blue} />
                <Text style={styles.fileChipText} numberOfLines={1}>
                  {pickedPdf.name}
                  {pickedPdf.size ? ` (${(pickedPdf.size / (1024 * 1024)).toFixed(1)} MB)` : ''}
                </Text>
              </View>
            ) : null}

            <Text style={styles.inputLabel}>Book Title</Text>
            <TextInput
              value={bookTitle}
              onChangeText={setBookTitle}
              placeholder="e.g. Atomic Habits"
              placeholderTextColor={colors.textMuted}
              style={styles.input}
              editable={!uploading}
            />

            <Text style={styles.inputLabel}>Author (optional)</Text>
            <TextInput
              value={bookAuthor}
              onChangeText={setBookAuthor}
              placeholder="e.g. James Clear"
              placeholderTextColor={colors.textMuted}
              style={styles.input}
              editable={!uploading}
            />

            <Text style={styles.inputLabel}>Category</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.catRow}
            >
              {UPLOAD_CATEGORIES.map((cat) => {
                const active = bookCategory === cat;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => setBookCategory(cat)}
                    disabled={uploading}
                    style={[styles.catChip, active && styles.catChipActive]}
                  >
                    <Text style={[styles.catChipText, active && styles.catChipTextActive]}>
                      {cat}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {uploadError ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{uploadError}</Text>
              </View>
            ) : null}

            <View style={styles.modalActions}>
              {uploading ? (
                <View style={styles.uploadingRow}>
                  <ActivityIndicator size="small" color={colors.blue} />
                  <Text style={styles.uploadingText}>
                    Uploading PDF &amp; extracting chapters...
                  </Text>
                </View>
              ) : (
                <PrimaryButton
                  label="Add Book & Extract Chapters"
                  leftIcon={<Feather name="book-open" size={16} color={colors.navy} />}
                  onPress={handleConfirmUpload}
                />
              )}
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.white,
  },
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: spacing.xl,
    paddingTop: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
    gap: 14,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    ...typography.hero,
  },
  uploadPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.brandGreen,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radii.full,
  },
  uploadPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.navy,
  },
  pressed: {
    opacity: 0.85,
  },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 6,
    alignItems: 'center',
  },
  segmentBtnActive: {
    backgroundColor: colors.white,
    shadowColor: '#032330',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textMuted,
  },
  segmentTextActive: {
    color: colors.textPrimary,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: 16,
    paddingBottom: 32,
    gap: 14,
  },
  uploadBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.blueSoft,
    borderRadius: radii.md,
    padding: 14,
    borderWidth: 1,
    borderColor: '#D6E8F8',
  },
  uploadIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.brandGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadBannerTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.navy,
  },
  uploadBannerSub: {
    fontSize: 12.5,
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 17,
  },
  loadingWrap: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: 8,
  },
  loadingText: {
    fontSize: 13,
    color: colors.textMuted,
  },
  stack: {
    gap: 10,
  },
  uploadRowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  deleteBtn: {
    padding: 8,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: 24,
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  emptyTitle: {
    ...typography.h2,
    fontSize: 18,
  },
  emptyBody: {
    ...typography.body,
    fontSize: 14,
    textAlign: 'center',
    color: colors.textMuted,
    marginBottom: 8,
  },
  playCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.blueSoft,
    borderRadius: radii.md,
    padding: 14,
  },
  playIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.brandGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playMeta: {
    flex: 1,
    gap: 2,
  },
  playBook: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.blue,
    textTransform: 'uppercase',
  },
  playChapter: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  playDur: {
    fontSize: 12,
    color: colors.textMuted,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(3, 35, 48, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.xl,
    paddingTop: 20,
    paddingBottom: 32,
    gap: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  modalTitle: {
    ...typography.h2,
    fontSize: 20,
  },
  fileChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.blueSoft,
    borderRadius: radii.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  fileChipText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.navy,
  },
  inputLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 4,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.textPrimary,
  },
  catRow: {
    gap: 8,
    paddingVertical: 4,
  },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  catChipActive: {
    backgroundColor: colors.navy,
    borderColor: colors.navy,
  },
  catChipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  catChipTextActive: {
    color: colors.white,
  },
  errorBox: {
    backgroundColor: '#FEF2F2',
    borderRadius: radii.sm,
    padding: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorText: {
    fontSize: 13,
    color: '#991B1B',
    fontWeight: '600',
  },
  modalActions: {
    marginTop: 8,
  },
  uploadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
  },
  uploadingText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.navy,
  },
});
