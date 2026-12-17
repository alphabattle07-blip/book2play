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
import { colors, radii, spacing, typography } from '../../constants/theme';
import {
  LIBRARY_CATEGORIES,
  LibraryBook,
  LOCAL_PUBLIC_BOOKS,
} from '../../data/publicLibraryData';
import { fetchPublicBooks } from '../../services/booksApi';

export default function ExploreScreen() {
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
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>Explore Library</Text>
          <Text style={styles.subtitle}>
            Browse 70,000+ free full-text public-domain books (Project Gutenberg) or search modern
            titles (Open Library) to animate your own chapter notes.
          </Text>

          {/* Search input */}
          <View style={styles.searchBox}>
            <Feather name="search" size={18} color={colors.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={() => setSubmittedQuery(query)}
              placeholder="Search Marcus Aurelius, The Prince, 48 Laws..."
              placeholderTextColor={colors.textMuted}
              returnKeyType="search"
              style={styles.searchInput}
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
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{cat}</Text>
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
            <Text style={styles.resultCount}>
              {loading
                ? 'Searching catalog...'
                : `Showing ${books.length.toLocaleString()} of ${Math.max(books.length, totalCount).toLocaleString()} books`}
            </Text>
            <Text style={styles.sourcePill}>
              {source.includes('open-library')
                ? 'Open Library (Modern)'
                : source.includes('gutendex')
                  ? 'Project Gutenberg Live'
                  : 'Offline Ready'}
            </Text>
          </View>

          {source.includes('open-library') ? (
            <View style={styles.infoBanner}>
              <Feather name="info" size={16} color={colors.blue} />
              <Text style={styles.infoBannerText}>
                Modern copyrighted titles aren&apos;t in the public domain, so full book text
                can&apos;t be legally bundled. Tap any title below to paste your own chapter notes
                and generate a 60–90s animated play.
              </Text>
            </View>
          ) : null}

          {loading ? (
            <View style={styles.centerState}>
              <ActivityIndicator size="small" color={colors.blue} />
              <Text style={styles.stateText}>Fetching live public library...</Text>
            </View>
          ) : books.length === 0 ? (
            <View style={styles.centerState}>
              <Feather name="book-open" size={28} color={colors.textMuted} />
              <Text style={styles.stateText}>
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
    backgroundColor: colors.white,
  },
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: spacing.xl,
    paddingTop: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  title: {
    ...typography.hero,
    marginBottom: 4,
  },
  subtitle: {
    ...typography.body,
    fontSize: 13.5,
    color: colors.textMuted,
    marginBottom: 14,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    paddingHorizontal: 14,
    height: 46,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 14.5,
    color: colors.textPrimary,
  },
  chipsRow: {
    gap: 8,
    paddingBottom: 12,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
  },
  chipActive: {
    backgroundColor: colors.navy,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  chipTextActive: {
    color: colors.white,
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
    color: colors.textPrimary,
    flex: 1,
  },
  sourcePill: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.blue,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: colors.blueSoft,
    borderRadius: radii.md,
    padding: 12,
    marginBottom: 12,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.navy,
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
    color: colors.textMuted,
  },
  stack: {
    gap: 10,
  },
  loadMoreWrap: {
    marginTop: 8,
  },
});
