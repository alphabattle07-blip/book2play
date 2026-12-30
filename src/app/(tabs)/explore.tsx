import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { BookCard } from '../../components/BookCard';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ThemeToggleButton } from '../../components/ThemeToggleButton';
import { radii, spacing, typography } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import {
  LIBRARY_CATEGORIES,
  LibraryBook,
  LOCAL_PUBLIC_BOOKS,
} from '../../data/publicLibraryData';
import { fetchPublicBooks } from '../../services/booksApi';

export default function ExploreScreen() {
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [topic, setTopic] = useState<string>('All');
  const [books, setBooks] = useState<LibraryBook[]>(LOCAL_PUBLIC_BOOKS);
  const [totalCount, setTotalCount] = useState<number>(LOCAL_PUBLIC_BOOKS.length);
  const [page, setPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [source, setSource] = useState<string>('curated');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let mounted = true;
    const loadFirstPage = async () => {
      setLoading(true);
      const res = await fetchPublicBooks({ search: submittedQuery, topic, page: 1 });
      if (mounted) {
        setBooks(res.books);
        setTotalCount(res.totalCount);
        setPage(1);
        setHasMore(res.hasMore);
        setSource(res.source);
        setLoading(false);
      }
    };
    loadFirstPage();
    return () => {
      mounted = false;
    };
  }, [submittedQuery, topic]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    const nextPage = page + 1;
    const res = await fetchPublicBooks({ search: submittedQuery, topic, page: nextPage });
    setBooks((prev) => {
      const seen = new Set(prev.map((b) => b.id));
      const fresh = res.books.filter((b) => !seen.has(b.id));
      return [...prev, ...fresh];
    });
    setPage(nextPage);
    setHasMore(res.hasMore);
    setLoadingMore(false);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={[styles.header, { borderBottomColor: colors.surfaceBorder }]}>
          <View style={styles.headerTopRow}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>Explore Library</Text>
            <ThemeToggleButton compact />
          </View>
          <Text style={[styles.subtitle, { color: colors.textMuted }]}>
            Browse 70,000+ free full-text public-domain books (Project Gutenberg) or search modern
            titles (Open Library) to animate your own chapter notes.
          </Text>

          {/* Search input */}
          <View
            style={[
              styles.searchBox,
              { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
            ]}
          >
            <Feather name="search" size={18} color={colors.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={() => setSubmittedQuery(query)}
              placeholder="Search Marcus Aurelius, The Prince, 48 Laws..."
              placeholderTextColor={colors.textMuted}
              returnKeyType="search"
              style={[styles.searchInput, { color: colors.textPrimary }]}
            />
            {query.length > 0 ? (
              <Pressable
                onPress={() => {
                  setQuery('');
                  setSubmittedQuery('');
                }}
                hitSlop={8}
              >
                <Feather name="x" size={17} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>

          {/* Topic chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsRow}
          >
            {LIBRARY_CATEGORIES.map((cat) => {
              const active = topic === cat;
              return (
                <Pressable
                  key={cat}
                  onPress={() => setTopic(cat)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.accent : colors.surface,
                      borderColor: active ? colors.accent : colors.surfaceBorder,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: active ? '#FFFFFF' : colors.textPrimary },
                    ]}
                  >
                    {cat}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <ScrollView
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.resultBar}>
            <Text style={[styles.resultCount, { color: colors.textPrimary }]}>
              {loading
                ? 'Searching catalog...'
                : `Showing ${books.length.toLocaleString()} of ${Math.max(books.length, totalCount).toLocaleString()} books`}
            </Text>
            <Text style={[styles.sourcePill, { color: colors.accent }]}>
              {source.includes('open-library')
                ? 'Open Library (Modern)'
                : source.includes('gutendex')
                  ? 'Project Gutenberg Live'
                  : 'Offline Ready'}
            </Text>
          </View>

          {source.includes('open-library') ? (
            <View
              style={[
                styles.infoBanner,
                { backgroundColor: colors.accentSoft, borderColor: colors.surfaceBorder },
              ]}
            >
              <Feather name="info" size={16} color={colors.accent} />
              <Text style={[styles.infoBannerText, { color: colors.textPrimary }]}>
                Modern copyrighted titles aren&apos;t in the public domain, so full book text
                can&apos;t be legally bundled. Tap any title below to paste your own chapter notes
                and generate a 60–90s animated play.
              </Text>
            </View>
          ) : null}

          {loading ? (
            <View style={styles.centerState}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={[styles.stateText, { color: colors.textMuted }]}>
                Fetching live public library...
              </Text>
            </View>
          ) : books.length === 0 ? (
            <View style={styles.centerState}>
              <Feather name="book-open" size={28} color={colors.textMuted} />
              <Text style={[styles.stateText, { color: colors.textMuted }]}>
                No books matched &ldquo;{submittedQuery}&rdquo;. Try another title or author.
              </Text>
            </View>
          ) : (
            <View style={styles.stack}>
              {books.map((book) => (
                <BookCard
                  key={book.id}
                  book={book}
                  variant="row"
                  onPress={() => router.push(`/book/${book.id}`)}
                />
              ))}

              {hasMore ? (
                <View style={styles.loadMoreWrap}>
                  <PrimaryButton
                    label={
                      loadingMore
                        ? 'Loading more books...'
                        : `Load More Books (Page ${page + 1})`
                    }
                    variant="secondary"
                    disabled={loadingMore}
                    onPress={handleLoadMore}
                  />
                </View>
              ) : null}
            </View>
          )}
        </ScrollView>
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
  header: {
    paddingHorizontal: spacing.xl,
    paddingTop: 12,
    borderBottomWidth: 1,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  title: {
    ...typography.hero,
  },
  subtitle: {
    ...typography.body,
    fontSize: 13.5,
    marginBottom: 14,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radii.sm,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 46,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 14.5,
  },
  chipsRow: {
    gap: 8,
    paddingBottom: 12,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  listContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: 14,
    paddingBottom: 36,
  },
  resultBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  resultCount: {
    fontSize: 12.5,
    fontWeight: '700',
    flex: 1,
  },
  sourcePill: {
    fontSize: 11,
    fontWeight: '700',
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: radii.md,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
  },
  centerState: {
    paddingVertical: 48,
    alignItems: 'center',
    gap: 10,
  },
  stateText: {
    ...typography.body,
    fontSize: 14,
    textAlign: 'center',
  },
  stack: {
    gap: 10,
  },
  loadMoreWrap: {
    marginTop: 8,
  },
});
