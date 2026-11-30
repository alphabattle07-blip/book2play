import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { PickableTitle, WelcomeBook } from '../data/onboardingData';

export function WelcomeBookCard({ book }: { book: WelcomeBook }) {
  return (
    <View style={[styles.wallCard, { backgroundColor: book.bgColor, height: book.height }]}>
      <View style={styles.wallTextArea}>
        {book.author ? (
          <Text style={[styles.wallAuthor, { color: book.textColor }]} numberOfLines={2}>
            {book.author}
          </Text>
        ) : null}
        <Text style={[styles.wallTitle, { color: book.textColor }]} numberOfLines={4}>
          {book.title}
        </Text>
        {book.subtitle ? (
          <Text style={[styles.wallSubtitle, { color: book.textColor }]} numberOfLines={2}>
            {book.subtitle}
          </Text>
        ) : null}
      </View>

      {/* Subtle cover motif matching each reference book */}
      <View style={styles.wallMotif}>
        {book.motif === 'money' && (
          <Svg width={56} height={36} viewBox="0 0 56 36">
            <Rect x="8" y="8" width="42" height="22" rx="2" transform="rotate(-12 8 8)" fill={book.accentColor} />
            <Circle cx="30" cy="18" r="6" fill="#4A7A2C" />
          </Svg>
        )}
        {book.motif === 'flower' && (
          <Svg width={44} height={44} viewBox="0 0 44 44">
            <Line x1="22" y1="18" x2="22" y2="42" stroke="#52A366" strokeWidth="2.5" />
            <Circle cx="22" cy="14" r="8" fill={book.accentColor} />
          </Svg>
        )}
        {book.motif === 'circles' && (
          <Svg width={68} height={34} viewBox="0 0 68 34">
            <Circle cx="12" cy="20" r="6" fill="#FFFFFF" opacity={0.85} />
            <Circle cx="30" cy="14" r="9" fill="#FFFFFF" opacity={0.85} />
            <Circle cx="52" cy="22" r="7" fill="#FFFFFF" opacity={0.85} />
          </Svg>
        )}
        {book.motif === 'brain' && (
          <Svg width={46} height={36} viewBox="0 0 46 36">
            <Circle cx="17" cy="18" r="10" fill={book.accentColor} />
            <Circle cx="29" cy="18" r="10" fill="#70B5F9" />
          </Svg>
        )}
        {book.motif === 'pencil' && (
          <Svg width={64} height={34} viewBox="0 0 64 34">
            <Path d="M8 10 L32 22" stroke="#F07C29" strokeWidth="5" strokeLinecap="round" />
            <Path d="M32 22 C44 26 52 14 58 28" stroke="#1A1A1A" strokeWidth="1.5" fill="none" />
          </Svg>
        )}
        {book.motif === 'evolution' && (
          <Svg width={64} height={24} viewBox="0 0 64 24">
            <Circle cx="10" cy="14" r="3" fill={book.accentColor} />
            <Circle cx="22" cy="12" r="3.5" fill={book.accentColor} />
            <Circle cx="35" cy="10" r="4" fill={book.accentColor} />
            <Circle cx="50" cy="8" r="4.5" fill={book.accentColor} />
          </Svg>
        )}
      </View>
    </View>
  );
}

export function PickableBookCover({ item }: { item: PickableTitle }) {
  return (
    <View style={[styles.pickCover, { backgroundColor: item.coverBg }]}>
      <Text style={[styles.pickAuthor, { color: item.textColor }]} numberOfLines={1}>
        {item.author}
      </Text>
      <Text style={[styles.pickTitle, { color: item.textColor }]} numberOfLines={3}>
        {item.title}
      </Text>

      <View style={styles.pickArtwork}>
        {item.motif === 'floral-brain' && (
          <Svg width={64} height={48} viewBox="0 0 64 48">
            <Circle cx="23" cy="22" r="11" fill="#3C87C7" opacity={0.85} />
            <Circle cx="41" cy="22" r="11" fill="#F07E36" opacity={0.9} />
            <Circle cx="32" cy="14" r="5" fill="#F5BA18" />
          </Svg>
        )}
        {item.motif === 'puzzle-brain' && (
          <Svg width={64} height={48} viewBox="0 0 64 48">
            <Circle cx="32" cy="24" r="16" stroke="#FFFFFF" strokeWidth="2" fill="none" />
            <Rect x="22" y="16" width="8" height="8" fill="#FFD23F" />
            <Rect x="30" y="14" width="8" height="8" fill="#FF6B4A" />
            <Rect x="26" y="24" width="10" height="7" fill="#2CE080" />
          </Svg>
        )}
        {item.motif === 'suitcase' && (
          <Svg width={56} height={48} viewBox="0 0 56 48">
            <Rect x="16" y="14" width="24" height="28" rx="4" fill="#1D63D8" />
            <Rect x="23" y="6" width="10" height="8" stroke="#032330" strokeWidth="2" fill="none" />
            <Circle cx="20" cy="44" r="2.5" fill="#032330" />
            <Circle cx="36" cy="44" r="2.5" fill="#032330" />
          </Svg>
        )}
        {item.motif === 'philosopher' && (
          <Svg width={64} height={54} viewBox="0 0 64 54">
            <Circle cx="32" cy="18" r="9" fill="#E6E4D5" />
            <Path d="M18 48 C18 32 46 32 46 48 Z" fill="#8C8964" />
          </Svg>
        )}
        {item.motif === 'money' && (
          <Svg width={64} height={46} viewBox="0 0 64 46">
            <Rect x="12" y="14" width="44" height="24" rx="2" transform="rotate(-12 12 14)" fill="#A9D36E" />
            <Circle cx="34" cy="24" r="6" fill="#4A7A2C" />
          </Svg>
        )}
        {item.motif === 'sunrise' && (
          <Svg width={68} height={44} viewBox="0 0 68 44">
            <Rect x="0" y="0" width="68" height="24" fill="#F37A2D" />
            <Circle cx="34" cy="24" r="14" fill="#FFB26B" />
            <Circle cx="34" cy="24" r="7" fill="#FFFFFF" />
          </Svg>
        )}
      </View>

      {item.subtitle ? (
        <Text style={[styles.pickSubtitle, { color: item.textColor }]} numberOfLines={2}>
          {item.subtitle}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wallCard: {
    borderRadius: 4,
    padding: 7,
    justifyContent: 'space-between',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  wallTextArea: {
    gap: 2,
  },
  wallAuthor: {
    fontSize: 7,
    fontWeight: '700',
    opacity: 0.9,
    textTransform: 'uppercase',
  },
  wallTitle: {
    fontSize: 10,
    lineHeight: 11.5,
    fontWeight: '800',
  },
  wallSubtitle: {
    fontSize: 6.5,
    lineHeight: 8,
    opacity: 0.85,
  },
  wallMotif: {
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  pickCover: {
    width: 96,
    height: 132,
    borderRadius: 3,
    padding: 8,
    justifyContent: 'space-between',
    alignItems: 'center',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  pickAuthor: {
    fontSize: 7,
    fontWeight: '700',
    letterSpacing: 0.3,
    textAlign: 'center',
  },
  pickTitle: {
    fontSize: 11.5,
    lineHeight: 13,
    fontWeight: '800',
    textAlign: 'center',
  },
  pickArtwork: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickSubtitle: {
    fontSize: 6.5,
    lineHeight: 8,
    textAlign: 'center',
    opacity: 0.9,
  },
});
