import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { radii } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { LibraryBook } from '../data/publicLibraryData';
import { DropletLogo } from './DropletLogo';

interface BookCardProps {
  book: LibraryBook;
  onPress: () => void;
  variant?: 'vertical' | 'row';
}

export function BookCoverThumb({
  book,
  width = 112,
  height = 152,
}: {
  book: LibraryBook;
  width?: number;
  height?: number;
}) {
  if (book.coverUrl) {
    return (
      <View style={[styles.coverBox, { width, height, backgroundColor: book.coverBg }]}>
        <Image source={{ uri: book.coverUrl }} style={styles.coverImage} resizeMode="cover" />
      </View>
    );
  }

  return (
    <View style={[styles.coverBox, styles.coverDesigned, { width, height, backgroundColor: book.coverBg }]}>
      <View style={[styles.accentBar, { backgroundColor: book.coverAccent }]} />
      <Text style={[styles.coverTitle, { color: book.textColor }]} numberOfLines={3}>
        {book.title}
      </Text>
      <Text style={[styles.coverAuthor, { color: book.textColor }]} numberOfLines={2}>
        {book.author}
      </Text>
      <View style={styles.coverLogo}>
        <DropletLogo size={16} outerColor={book.coverAccent} innerColor={book.coverBg} />
      </View>
    </View>
  );
}

export function BookCard({ book, onPress, variant = 'vertical' }: BookCardProps) {
  const { colors } = useTheme();

  if (variant === 'row') {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.rowCard,
          { backgroundColor: colors.surfaceCard, borderColor: colors.surfaceBorder },
          pressed && styles.pressed,
        ]}
      >
        <BookCoverThumb book={book} width={68} height={94} />
        <View style={styles.rowBody}>
          <View style={[styles.categoryBadge, { backgroundColor: colors.accentSoft }]}>
            <Text style={[styles.categoryText, { color: colors.accent }]}>{book.category}</Text>
          </View>
          <Text style={[styles.rowTitle, { color: colors.textPrimary }]} numberOfLines={2}>
            {book.title}
          </Text>
          <Text style={[styles.rowAuthor, { color: colors.textMuted }]} numberOfLines={1}>
            {book.author}
          </Text>
          <View style={styles.metaRow}>
            <Feather
              name={book.hasFullText ? 'book-open' : 'edit-3'}
              size={13}
              color={book.hasFullText ? colors.accent : '#D97706'}
            />
            <Text style={[styles.metaText, { color: colors.textSecondary }]} numberOfLines={1}>
              {book.hasFullText
                ? book.chapterCount
                  ? `${book.chapterCount} ${book.chapterCount === 1 ? 'chapter' : 'chapters'} • Read & Play`
                  : 'Full Public Book • Read & Play'
                : 'Modern Title • Paste Notes to Animate'}
            </Text>
          </View>
        </View>
        <Feather name="chevron-right" size={18} color={colors.textMuted} />
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.verticalCard,
        { backgroundColor: colors.surfaceCard, borderColor: colors.surfaceBorder },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.verticalCoverWrap}>
        <BookCoverThumb book={book} width={126} height={168} />
      </View>
      <Text style={[styles.verticalTitle, { color: colors.textPrimary }]} numberOfLines={2}>
        {book.title}
      </Text>
      <Text style={[styles.verticalAuthor, { color: colors.textMuted }]} numberOfLines={1}>
        {book.author}
      </Text>
      <Text style={[styles.verticalMeta, { color: colors.accent }]}>{book.category}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.85,
  },
  coverBox: {
    borderRadius: radii.sm,
    overflow: 'hidden',
    shadowColor: '#032330',
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  coverImage: {
    width: '100%',
    height: '100%',
  },
  coverDesigned: {
    padding: 10,
    justifyContent: 'space-between',
  },
  accentBar: {
    width: 28,
    height: 4,
    borderRadius: 2,
  },
  coverTitle: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '800',
  },
  coverAuthor: {
    fontSize: 10,
    opacity: 0.85,
    fontWeight: '600',
  },
  coverLogo: {
    position: 'absolute',
    right: 6,
    bottom: 6,
  },
  verticalCard: {
    width: 142,
    borderRadius: radii.md,
    padding: 8,
    borderWidth: 1,
  },
  verticalCoverWrap: {
    alignItems: 'center',
    marginBottom: 8,
  },
  verticalTitle: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
  verticalAuthor: {
    fontSize: 12,
    marginTop: 2,
  },
  verticalMeta: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 4,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radii.md,
    padding: 10,
    borderWidth: 1,
  },
  rowBody: {
    flex: 1,
    gap: 3,
  },
  categoryBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.full,
  },
  categoryText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  rowTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  rowAuthor: {
    fontSize: 13,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  metaText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
});
