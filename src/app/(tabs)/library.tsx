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
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { BookCard } from '../../components/BookCard';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ThemeToggleButton } from '../../components/ThemeToggleButton';
import { radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { useTheme } from '../../context/ThemeContext';
import { LIBRARY_CATEGORIES, LOCAL_PUBLIC_BOOKS } from '../../data/publicLibraryData';
import {
  deleteUploadedBook,
  uploadPdfBook,
} from '../../services/booksApi';
import {
  DownloadedVideoRecord,
  downloadGeneratedVideo,
  formatFileSize,
  getVideoDownloadId,
  loadDownloadedVideosIndex,
  removeDownloadedVideo,
  shareDownloadedVideo,
} from '../../services/videoDownloadService';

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
  const { colors, isDark } = useTheme();
  const { action } = useLocalSearchParams<{ action?: string }>();
  const {
    isHydrated,
    authToken,
    savedBookIds,
    generatedPlays,
    uploadedBooks,
    addUploadedBook,
    removeUploadedBook,
  } = useOnboarding();

  const [segment, setSegment] = useState<'uploads' | 'saved' | 'plays'>('uploads');
  const loadingUploads = !isHydrated;
  const [downloadedVideos, setDownloadedVideos] = useState<
    Record<string, DownloadedVideoRecord>
  >({});
  const [downloadingPlayId, setDownloadingPlayId] = useState<string | null>(null);

  const refreshDownloads = useCallback(async () => {
    const idx = await loadDownloadedVideosIndex();
    setDownloadedVideos(idx);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshDownloads();
    }, [refreshDownloads]),
  );

  // Upload PDF modal state
  const [pickedPdf, setPickedPdf] = useState<PickedPdf | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [bookTitle, setBookTitle] = useState('');
  const [bookAuthor, setBookAuthor] = useState('');
  const [bookIsbn, setBookIsbn] = useState('');
  const [bookCategory, setBookCategory] = useState<string>('Self-Growth');
  const [sourceType, setSourceType] = useState<'LICENSED_CANONICAL' | 'USER_PRIVATE'>(
    'LICENSED_CANONICAL',
  );
  const [uploading, setUploading] = useState(false);
  const [uploadStageLabel, setUploadStageLabel] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);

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
      setBookIsbn('');
      setBookCategory('Self-Growth');
      setSourceType('LICENSED_CANONICAL');
      setModalVisible(true);
    } catch (err: any) {
      Alert.alert('Unable to open file picker', err?.message || 'Please try again.');
    }
  }, []);

  useEffect(() => {
    if (action === 'upload') {
      setSegment('uploads');
      void handlePickPdf();
    }
  }, [action, handlePickPdf]);

  const handleConfirmUpload = async (forceSeparateEdition = false) => {
    if (!pickedPdf) return;
    setUploading(true);
    setUploadStageLabel('Processing...');
    setUploadError(null);
    try {
      const created = await uploadPdfBook({
        uri: pickedPdf.uri,
        name: pickedPdf.name,
        mimeType: pickedPdf.mimeType,
        title: bookTitle.trim() || undefined,
        author: bookAuthor.trim() || undefined,
        isbn: bookIsbn.trim() || undefined,
        category: bookCategory,
        sourceType,
        forceSeparateEdition,
        authToken,
      });
      addUploadedBook(created);
      setModalVisible(false);
      setPickedPdf(null);
      setSegment('uploads');
      router.push(`/book/${created.id}`);
    } catch (err: any) {
      setUploadError(err?.message || 'Unable to add this book right now. Please try again.');
    } finally {
      setUploading(false);
      setUploadStageLabel('');
    }
  };

  const handleDeleteUpload = (bookId: string, title: string) => {
    Alert.alert('Remove PDF Book', `Remove "${title}" from this device?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await deleteUploadedBook(bookId);
          removeUploadedBook(bookId);
        },
      },
    ]);
  };

  const savedBooks = LOCAL_PUBLIC_BOOKS.filter((b) => savedBookIds.includes(b.id));
  const playList = Object.values(generatedPlays).sort((a, b) =>
    b.completedAt.localeCompare(a.completedAt),
  );
  const downloadedFullMovies = Object.values(downloadedVideos)
    .filter((d) => d.kind === 'full_book')
    .sort((a, b) => b.downloadedAt.localeCompare(a.downloadedAt));
  const totalPlaysCount = playList.length + downloadedFullMovies.length;

  const handleQuickDownloadPlay = async (play: (typeof playList)[number]) => {
    const id = getVideoDownloadId({
      kind: 'chapter',
      bookId: play.bookId,
      chapterId: play.chapterId,
    });
    if (downloadingPlayId) return;
    setDownloadingPlayId(id);
    try {
      const outcome = await downloadGeneratedVideo({
        kind: 'chapter',
        bookId: play.bookId,
        chapterId: play.chapterId,
        bookTitle: play.bookTitle,
        title: play.chapterTitle,
        videoUrl: play.videoUrl,
        durationSeconds: play.durationSeconds,
        authToken,
        saveToGallery: true,
      });
      await refreshDownloads();
      Alert.alert(
        outcome.savedToGallery ? 'Video Saved' : 'Downloaded Offline',
        outcome.savedToGallery
          ? `"${play.chapterTitle}" has been saved to your phone Gallery and is ready offline.`
          : `"${play.chapterTitle}" is downloaded for offline playback in Book2Play.`,
      );
    } catch (err: any) {
      Alert.alert('Download Failed', err?.message || 'Unable to download this video right now.');
    } finally {
      setDownloadingPlayId(null);
    }
  };

  const handleShareLocalVideo = async (rec: DownloadedVideoRecord) => {
    try {
      await shareDownloadedVideo(rec);
    } catch (err: any) {
      Alert.alert('Unable to Share', err?.message || 'Please try again.');
    }
  };

  const handleRemoveLocalVideo = (rec: DownloadedVideoRecord) => {
    Alert.alert(
      'Remove Downloaded Video',
      `Remove "${rec.title}" from this device?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            await removeDownloadedVideo(rec.id);
            await refreshDownloads();
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={[styles.header, { borderBottomColor: colors.surfaceBorder }]}>
          <View style={styles.headerTopRow}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>My Library</Text>
            <View style={styles.headerActions}>
              <ThemeToggleButton compact />
              <Pressable
                onPress={handlePickPdf}
                style={({ pressed }) => [
                  styles.uploadPillBtn,
                  { backgroundColor: '#F97316' },
                  pressed && styles.pressed,
                ]}
              >
                <Feather name="upload" size={14} color="#FFFFFF" />
                <Text style={styles.uploadPillText}>Upload PDF</Text>
              </Pressable>
            </View>
          </View>

          <View
            style={[
              styles.segmentRow,
              { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
            ]}
          >
            <Pressable
              onPress={() => setSegment('uploads')}
              style={[
                styles.segmentBtn,
                segment === 'uploads' && [
                  styles.segmentBtnActive,
                  { backgroundColor: colors.white },
                ],
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  { color: segment === 'uploads' ? colors.textPrimary : colors.textMuted },
                  segment === 'uploads' && styles.segmentTextActive,
                ]}
              >
                {`My PDFs (${uploadedBooks.length})`}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setSegment('saved')}
              style={[
                styles.segmentBtn,
                segment === 'saved' && [
                  styles.segmentBtnActive,
                  { backgroundColor: colors.white },
                ],
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  { color: segment === 'saved' ? colors.textPrimary : colors.textMuted },
                  segment === 'saved' && styles.segmentTextActive,
                ]}
              >
                {`Saved (${savedBooks.length})`}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setSegment('plays')}
              style={[
                styles.segmentBtn,
                segment === 'plays' && [
                  styles.segmentBtnActive,
                  { backgroundColor: colors.white },
                ],
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  { color: segment === 'plays' ? colors.textPrimary : colors.textMuted },
                  segment === 'plays' && styles.segmentTextActive,
                ]}
              >
                {`Plays (${totalPlaysCount})`}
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
              <Pressable
                onPress={handlePickPdf}
                style={({ pressed }) => [
                  styles.uploadBanner,
                  {
                    backgroundColor: colors.accentSoft,
                    borderColor: isDark ? 'rgba(249,115,22,0.35)' : '#FED7AA',
                  },
                  pressed && styles.pressed,
                ]}
              >
                <View style={[styles.uploadIconCircle, { backgroundColor: '#F97316' }]}>
                  <Feather name="file-plus" size={20} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.uploadBannerTitle, { color: colors.textPrimary }]}>
                    Add Your Own PDF Book
                  </Text>
                  <Text style={[styles.uploadBannerSub, { color: colors.textSecondary }]}>
                    Upload any text PDF — we extract every chapter so you can read or animate it.
                  </Text>
                </View>
                <Feather name="chevron-right" size={18} color={colors.accent} />
              </Pressable>

              {loadingUploads && uploadedBooks.length === 0 ? (
                <View style={styles.loadingWrap}>
                  <ActivityIndicator size="small" color={colors.accent} />
                  <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                    Loading your uploaded PDFs...
                  </Text>
                </View>
              ) : uploadedBooks.length === 0 ? (
                <View
                  style={[
                    styles.emptyCard,
                    { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
                  ]}
                >
                  <Feather name="file-text" size={28} color={colors.accent} />
                  <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                    No uploaded books yet
                  </Text>
                  <Text style={[styles.emptyBody, { color: colors.textMuted }]}>
                    Upload a PDF textbook, ebook, or study guide (up to 25 MB) to split it into
                    chapters and turn any chapter into an animated play.
                  </Text>
                  <PrimaryButton
                    label="Choose PDF File"
                    leftIcon={<Feather name="upload" size={15} color="#FFFFFF" />}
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
              <View
                style={[
                  styles.emptyCard,
                  { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
                ]}
              >
                <Feather name="bookmark" size={28} color={colors.textMuted} />
                <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                  No saved books yet
                </Text>
                <Text style={[styles.emptyBody, { color: colors.textMuted }]}>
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
          ) : totalPlaysCount === 0 ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
              ]}
            >
              <Feather name="film" size={28} color={colors.accent} />
              <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                No generated plays yet
              </Text>
              <Text style={[styles.emptyBody, { color: colors.textMuted }]}>
                Open any book chapter and tap &ldquo;Generate Animated Play&rdquo; to create your
                first hand-drawn educational video.
              </Text>
              <PrimaryButton
                label="Try Sample Play Now"
                onPress={() => router.push('/chapter/atomic-habits/chapter-1')}
              />
            </View>
          ) : (
            <View style={styles.stack}>
              {downloadedFullMovies.map((movie) => (
                <Pressable
                  key={movie.id}
                  onPress={() =>
                    router.push({
                      pathname: '/full-video/[bookId]',
                      params: { bookId: movie.bookId, bookTitle: movie.bookTitle },
                    })
                  }
                  style={[
                    styles.playCard,
                    { backgroundColor: colors.accentSoft, borderColor: colors.surfaceBorder },
                  ]}
                >
                  <View style={[styles.playIcon, { backgroundColor: '#F97316' }]}>
                    <Feather name="film" size={18} color="#FFFFFF" />
                  </View>
                  <View style={styles.playMeta}>
                    <Text style={[styles.playBook, { color: colors.accent }]}>
                      FULL-BOOK MOVIE
                    </Text>
                    <Text
                      style={[styles.playChapter, { color: colors.textPrimary }]}
                      numberOfLines={2}
                    >
                      {movie.bookTitle}
                    </Text>
                    <View style={styles.downloadedBadgeRow}>
                      <Feather name="check-circle" size={12} color="#22C55E" />
                      <Text style={styles.downloadedBadgeText}>
                        {`Offline Ready${movie.fileSizeBytes ? ` • ${formatFileSize(movie.fileSizeBytes)}` : ''}`}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.playActionsCol}>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        void handleShareLocalVideo(movie);
                      }}
                      style={[styles.playActionBtn, { backgroundColor: colors.surface }]}
                      hitSlop={6}
                    >
                      <Feather name="share-2" size={15} color={colors.accent} />
                    </Pressable>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        handleRemoveLocalVideo(movie);
                      }}
                      style={[styles.playActionBtn, { backgroundColor: colors.surface }]}
                      hitSlop={6}
                    >
                      <Feather name="trash-2" size={15} color={colors.textMuted} />
                    </Pressable>
                  </View>
                </Pressable>
              ))}

              {playList.map((play) => {
                const dlId = getVideoDownloadId({
                  kind: 'chapter',
                  bookId: play.bookId,
                  chapterId: play.chapterId,
                });
                const localRec = downloadedVideos[dlId];
                const isDownloadingThis = downloadingPlayId === dlId;

                return (
                  <Pressable
                    key={play.key}
                    onPress={() =>
                      router.push({
                        pathname: '/chapter/[bookId]/[chapterId]',
                        params: {
                          bookId: play.bookId,
                          chapterId: play.chapterId,
                          mode: 'play',
                        },
                      })
                    }
                    style={[
                      styles.playCard,
                      { backgroundColor: colors.accentSoft, borderColor: colors.surfaceBorder },
                    ]}
                  >
                    <View style={[styles.playIcon, { backgroundColor: '#F97316' }]}>
                      <Feather name="play" size={18} color="#FFFFFF" />
                    </View>
                    <View style={styles.playMeta}>
                      <Text style={[styles.playBook, { color: colors.accent }]}>
                        {play.bookTitle}
                      </Text>
                      <Text
                        style={[styles.playChapter, { color: colors.textPrimary }]}
                        numberOfLines={2}
                      >
                        {play.chapterTitle}
                      </Text>
                      {localRec ? (
                        <View style={styles.downloadedBadgeRow}>
                          <Feather name="check-circle" size={12} color="#22C55E" />
                          <Text style={styles.downloadedBadgeText}>
                            {`Downloaded${localRec.fileSizeBytes ? ` • ${formatFileSize(localRec.fileSizeBytes)}` : ''}`}
                          </Text>
                        </View>
                      ) : play.durationSeconds ? (
                        <Text style={[styles.playDur, { color: colors.textMuted }]}>
                          {`${Math.round(play.durationSeconds)}s animated play`}
                        </Text>
                      ) : null}
                    </View>

                    <View style={styles.playActionsCol}>
                      {localRec ? (
                        <>
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              void handleShareLocalVideo(localRec);
                            }}
                            style={[styles.playActionBtn, { backgroundColor: colors.surface }]}
                            hitSlop={6}
                          >
                            <Feather name="share-2" size={15} color={colors.accent} />
                          </Pressable>
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              handleRemoveLocalVideo(localRec);
                            }}
                            style={[styles.playActionBtn, { backgroundColor: colors.surface }]}
                            hitSlop={6}
                          >
                            <Feather name="trash-2" size={15} color={colors.textMuted} />
                          </Pressable>
                        </>
                      ) : (
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            void handleQuickDownloadPlay(play);
                          }}
                          disabled={Boolean(downloadingPlayId)}
                          style={[styles.playActionBtn, { backgroundColor: colors.surface }]}
                          hitSlop={6}
                        >
                          {isDownloadingThis ? (
                            <ActivityIndicator size="small" color={colors.accent} />
                          ) : (
                            <Feather name="download" size={15} color={colors.accent} />
                          )}
                        </Pressable>
                      )}
                    </View>
                  </Pressable>
                );
              })}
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
        <View style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}>
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: colors.white, borderTopColor: colors.surfaceBorder },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>Add PDF Book</Text>
              <Pressable
                onPress={() => !uploading && setModalVisible(false)}
                hitSlop={8}
                disabled={uploading}
              >
                <Feather name="x" size={20} color={colors.textPrimary} />
              </Pressable>
            </View>

            {pickedPdf ? (
              <View style={[styles.fileChip, { backgroundColor: colors.accentSoft }]}>
                <Feather name="file-text" size={16} color={colors.accent} />
                <Text
                  style={[styles.fileChipText, { color: colors.textPrimary }]}
                  numberOfLines={1}
                >
                  {pickedPdf.name}
                  {pickedPdf.size ? ` (${(pickedPdf.size / (1024 * 1024)).toFixed(1)} MB)` : ''}
                </Text>
              </View>
            ) : null}

            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Book Title</Text>
            <TextInput
              value={bookTitle}
              onChangeText={setBookTitle}
              placeholder="e.g. Atomic Habits"
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                {
                  borderColor: colors.surfaceBorder,
                  backgroundColor: colors.surface,
                  color: colors.textPrimary,
                },
              ]}
              editable={!uploading}
            />

            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
              Author (optional)
            </Text>
            <TextInput
              value={bookAuthor}
              onChangeText={setBookAuthor}
              placeholder="e.g. James Clear"
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                {
                  borderColor: colors.surfaceBorder,
                  backgroundColor: colors.surface,
                  color: colors.textPrimary,
                },
              ]}
              editable={!uploading}
            />

            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
              ISBN (optional — improves edition matching)
            </Text>
            <TextInput
              value={bookIsbn}
              onChangeText={setBookIsbn}
              placeholder="e.g. 9780735211292"
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                {
                  borderColor: colors.surfaceBorder,
                  backgroundColor: colors.surface,
                  color: colors.textPrimary,
                },
              ]}
              editable={!uploading}
            />

            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
              Library Reuse &amp; Privacy
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                onPress={() => setSourceType('LICENSED_CANONICAL')}
                disabled={uploading}
                style={[
                  styles.catChip,
                  {
                    flex: 1,
                    alignItems: 'center',
                    backgroundColor:
                      sourceType === 'LICENSED_CANONICAL' ? colors.accent : colors.surface,
                    borderColor:
                      sourceType === 'LICENSED_CANONICAL' ? colors.accent : colors.surfaceBorder,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.catChipText,
                    {
                      color: sourceType === 'LICENSED_CANONICAL' ? '#FFFFFF' : colors.textSecondary,
                    },
                  ]}
                >
                  Shared Library (Reuse)
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setSourceType('USER_PRIVATE')}
                disabled={uploading}
                style={[
                  styles.catChip,
                  {
                    flex: 1,
                    alignItems: 'center',
                    backgroundColor: sourceType === 'USER_PRIVATE' ? colors.accent : colors.surface,
                    borderColor:
                      sourceType === 'USER_PRIVATE' ? colors.accent : colors.surfaceBorder,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.catChipText,
                    { color: sourceType === 'USER_PRIVATE' ? '#FFFFFF' : colors.textSecondary },
                  ]}
                >
                  Private (Only Me)
                </Text>
              </Pressable>
            </View>
            <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: -2 }}>
              {sourceType === 'LICENSED_CANONICAL'
                ? 'Available across your devices & Book2Play library.'
                : 'Kept strictly private to your account.'}
            </Text>

            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Category</Text>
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
                    style={[
                      styles.catChip,
                      {
                        backgroundColor: active ? colors.accent : colors.surface,
                        borderColor: active ? colors.accent : colors.surfaceBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.catChipText,
                        { color: active ? '#FFFFFF' : colors.textSecondary },
                      ]}
                    >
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
                <View style={[styles.uploadingRow, { backgroundColor: colors.surface }]}>
                  <ActivityIndicator size="small" color={colors.accent} />
                  <Text style={[styles.uploadingText, { color: colors.textPrimary }]}>
                    {uploadStageLabel || 'Processing...'}
                  </Text>
                </View>
              ) : (
                <PrimaryButton
                  label="Add Book"
                  leftIcon={<Feather name="book-open" size={16} color="#FFFFFF" />}
                  onPress={() => handleConfirmUpload(false)}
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
  },
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: spacing.xl,
    paddingTop: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    gap: 14,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    ...typography.hero,
  },
  uploadPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radii.full,
  },
  uploadPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.85,
  },
  segmentRow: {
    flexDirection: 'row',
    borderRadius: radii.sm,
    padding: 4,
    gap: 4,
    borderWidth: 1,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 6,
    alignItems: 'center',
  },
  segmentBtnActive: {
    shadowColor: '#032330',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  segmentTextActive: {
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
    borderRadius: radii.md,
    padding: 14,
    borderWidth: 1,
  },
  uploadIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadBannerTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  uploadBannerSub: {
    fontSize: 12.5,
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
    borderRadius: radii.lg,
    padding: 24,
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
    borderWidth: 1,
  },
  emptyTitle: {
    ...typography.h2,
    fontSize: 18,
  },
  emptyBody: {
    ...typography.body,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 8,
  },
  playCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radii.md,
    padding: 14,
    borderWidth: 1,
  },
  playIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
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
    textTransform: 'uppercase',
  },
  playChapter: {
    fontSize: 15,
    fontWeight: '700',
  },
  playDur: {
    fontSize: 12,
  },
  downloadedBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  downloadedBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#22C55E',
  },
  playActionsCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  playActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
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
    borderRadius: radii.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  fileChipText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  inputLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: 4,
  },
  input: {
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
  },
  catRow: {
    gap: 8,
    paddingVertical: 4,
  },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  catChipText: {
    fontSize: 12.5,
    fontWeight: '600',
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
    borderRadius: radii.md,
  },
  uploadingText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
