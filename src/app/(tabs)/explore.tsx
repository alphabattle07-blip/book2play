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
  const [source, setSource] = useState<string>('curated');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      const res = await fetchPublicBooks({ search: submittedQuery, topic });
      if (mounted) {
        setBooks(res.books);
        setSource(res.source);
        setLoading(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [submittedQuery, topic]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>Explore Library</Text>
          <Text style={styles.subtitle}>
            Search 70,000+ free public-domain books via Project Gutenberg and turn any chapter into
            an animated play.
          </Text>

          {/* Search input */}
          <View style={styles.searchBox}>
            <Feather name="search" size={18} color={colors.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={() => setSubmittedQuery(query)}
              placeholder="Search Marcus Aurelius, Sun Tzu, Stoicism..."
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
              {loading ? 'Searching...' : `${books.length} free books`}
            </Text>
            <Text style={styles.sourcePill}>
              {source.includes('gutendex') ? 'Gutendex Live API' : 'Offline Curated Catalog'}
            </Text>
          </View>

          {loading ? (
            <View style={styles.centerState}>
              <ActivityIndicator size="small" color={colors.blue} />
              <Text style={styles.stateText}>Fetching public-domain catalog...</Text>
            </View>
          ) : books.length === 0 ? (
            <View style={styles.centerState}>
              <Feather name="book-open" size={28} color={colors.textMuted} />
              <Text style={styles.stateText}>
                No books matched &ldquo;{submittedQuery}&rdquo;. Try another author or topic.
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
    paddingBottom: 32,
  },
  resultBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  resultCount: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  sourcePill: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.blue,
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
});
