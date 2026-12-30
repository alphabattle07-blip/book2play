import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { BookCoverThumb } from '../../components/BookCard';
import { PrimaryButton } from '../../components/PrimaryButton';
import { StepHeader } from '../../components/StepHeader';
import { radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { useTheme } from '../../context/ThemeContext';
import { LOCAL_PUBLIC_BOOKS, LibraryBook } from '../../data/publicLibraryData';
import { uploadPdfBook } from '../../services/booksApi';

export default function TitlesScreen() {
  const {
    selectedCategories,
    selectedTitles,
    toggleTitle,
    uploadedBooks,
    addUploadedBook,
  } = useOnboarding();
  const { colors } = useTheme();
  const [uploading, setUploading] = useState(false);

  const orderedBooks = useMemo(() => {
    const combined: LibraryBook[] = [...uploadedBooks, ...LOCAL_PUBLIC_BOOKS];
    return [...combined].sort((a, b) => {
      const aMatch = selectedCategories.includes(a.category) ? 1 : 0;
      const bMatch = selectedCategories.includes(b.category) ? 1 : 0;
      return bMatch - aMatch;
    });
  }, [selectedCategories, uploadedBooks]);

  const handleUploadPdf = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.[0]) return;

      const asset = result.assets[0];
      setUploading(true);
      const created = await uploadPdfBook({
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType,
      });
      addUploadedBook(created);
      if (!selectedTitles.includes(created.id)) {
        toggleTitle(created.id);
      }
    } catch (err) {
      Alert.alert(
        'PDF Upload',
        err instanceof Error
          ? err.message
          : 'Could not upload PDF right now. You can also upload anytime from Library.',
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <StepHeader
          step={3}
          totalSteps={3}
          onSkip={() => router.replace('/personalize/complete')}
        />

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={[styles.headline, { color: colors.textPrimary }]}>
            Pick starter books for your library
          </Text>
          <Text style={[styles.subtitle, { color: colors.textMuted }]}>
            Every book below has full text ready to turn into a 90s animated play—or upload your
            own PDF.
          </Text>

          <Pressable
            onPress={handleUploadPdf}
            disabled={uploading}
            style={({ pressed }) => [
              styles.uploadCard,
              { backgroundColor: colors.accentSoft, borderColor: colors.accent },
              pressed && styles.pressed,
            ]}
          >
            <View style={[styles.uploadIcon, { backgroundColor: colors.background }]}>
              {uploading ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <Feather name="upload-cloud" size={20} color={colors.accent} />
              )}
            </View>
            <View style={styles.uploadCopy}>
              <Text style={[styles.uploadTitle, { color: colors.textPrimary }]}>
                {uploading ? 'Extracting chapters from PDF...' : 'Upload your own PDF book'}
              </Text>
              <Text style={[styles.uploadSub, { color: colors.textSecondary }]}>
                Optional • Turn any PDF on your device into chapter plays
              </Text>
            </View>
            <Feather name="plus" size={18} color={colors.accent} />
          </Pressable>

          <View style={styles.booksList}>
            {orderedBooks.map((book) => {
              const selected = selectedTitles.includes(book.id);
              const matchesCategory = selectedCategories.includes(book.category);
              return (
                <Pressable
                  key={book.id}
                  onPress={() => toggleTitle(book.id)}
                  style={({ pressed }) => [
                    styles.bookRow,
                    {
                      backgroundColor: selected ? colors.blueSelectedBg : colors.surfaceCard,
                      borderColor: selected ? colors.accent : colors.surfaceBorder,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <BookCoverThumb book={book} width={56} height={78} />

                  <View style={styles.bookInfo}>
                    <View style={styles.badgesRow}>
                      <View style={[styles.catBadge, { backgroundColor: colors.surface }]}>
                        <Text style={[styles.catBadgeText, { color: colors.textSecondary }]}>
                          {book.category}
                        </Text>
                      </View>
                      {matchesCategory ? (
                        <View
                          style={[styles.matchBadge, { backgroundColor: colors.accentSoft }]}
                        >
                          <Text style={[styles.matchBadgeText, { color: colors.accent }]}>
                            For you
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <Text
                      style={[styles.bookTitle, { color: colors.textPrimary }]}
                      numberOfLines={1}
                    >
                      {book.title}
                    </Text>
                    <Text
                      style={[styles.bookAuthor, { color: colors.textMuted }]}
                      numberOfLines={1}
                    >
                      {book.author}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.checkCircle,
                      {
                        backgroundColor: selected ? colors.accent : colors.surface,
                        borderColor: selected ? colors.accent : colors.surfaceBorder,
                      },
                    ]}
                  >
                    {selected ? (
                      <Feather name="check" size={14} color="#FFFFFF" />
                    ) : (
                      <Feather name="plus" size={14} color={colors.textMuted} />
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        <View
          style={[
            styles.footer,
            { backgroundColor: colors.background, borderTopColor: colors.surfaceBorder },
          ]}
        >
          <PrimaryButton
            label={
              selectedTitles.length > 0
                ? `Finish Setup (${selectedTitles.length} saved)`
                : 'Finish Setup'
            }
            variant="primary"
            onPress={() => router.replace('/personalize/complete')}
          />
        </View>
      </View>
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
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  headline: {
    ...typography.h1,
    marginBottom: 6,
  },
  subtitle: {
    ...typography.body,
    fontSize: 14,
    marginBottom: 16,
  },
  uploadCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radii.md,
    padding: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    marginBottom: 16,
  },
  uploadIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadCopy: {
    flex: 1,
    gap: 2,
  },
  uploadTitle: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  uploadSub: {
    fontSize: 12,
  },
  booksList: {
    gap: 10,
  },
  bookRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radii.md,
    padding: 10,
    borderWidth: 1.5,
  },
  pressed: {
    opacity: 0.88,
  },
  bookInfo: {
    flex: 1,
    gap: 3,
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  catBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.full,
  },
  catBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  matchBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.full,
  },
  matchBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  bookTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  bookAuthor: {
    fontSize: 12.5,
  },
  checkCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    borderTopWidth: 1,
  },
});
