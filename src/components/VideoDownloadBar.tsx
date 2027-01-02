import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { radii, ThemeColors } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import {
  DownloadedVideoKind,
  DownloadedVideoRecord,
  downloadGeneratedVideo,
  formatFileSize,
  getDownloadedVideo,
  getVideoDownloadId,
  removeDownloadedVideo,
  saveDownloadedRecordToGallery,
  shareDownloadedVideo,
} from '../services/videoDownloadService';

interface VideoDownloadBarProps {
  kind: DownloadedVideoKind;
  bookId: string;
  chapterId?: string;
  bookTitle: string;
  title: string;
  videoUrl: string;
  videoAssetId?: string;
  durationSeconds?: number;
  authToken?: string | null;
  onDownloadedChange?: (record: DownloadedVideoRecord | null) => void;
}

export function VideoDownloadBar({
  kind,
  bookId,
  chapterId,
  bookTitle,
  title,
  videoUrl,
  videoAssetId,
  durationSeconds,
  authToken,
  onDownloadedChange,
}: VideoDownloadBarProps) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const downloadId = useMemo(
    () => getVideoDownloadId({ kind, bookId, chapterId }),
    [kind, bookId, chapterId],
  );

  const [downloaded, setDownloaded] = useState<DownloadedVideoRecord | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [savingGallery, setSavingGallery] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let mounted = true;
    setStatusNotice(null);
    setErrorMsg(null);
    void getDownloadedVideo(downloadId).then((rec) => {
      if (!mounted) return;
      setDownloaded(rec);
      onDownloadedChange?.(rec);
    });
    return () => {
      mounted = false;
      abortRef.current?.abort();
    };
  }, [downloadId]);

  const handleDownload = async () => {
    if (downloading) return;
    setErrorMsg(null);
    setStatusNotice(null);
    setDownloading(true);
    setProgressPct(0);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const outcome = await downloadGeneratedVideo({
        kind,
        bookId,
        chapterId,
        bookTitle,
        title,
        videoUrl,
        videoAssetId,
        durationSeconds,
        authToken,
        saveToGallery: true,
        signal: controller.signal,
        onProgress: ({ percent }) => {
          setProgressPct(percent);
        },
      });

      setDownloaded(outcome.record);
      onDownloadedChange?.(outcome.record);

      if (outcome.savedToGallery) {
        setStatusNotice('Saved to your phone Gallery and ready for offline playback.');
      } else if (outcome.galleryPermissionDenied) {
        setStatusNotice(
          'Saved for offline playback in Book2Play. Allow Gallery permission or tap Share to export.',
        );
      } else {
        setStatusNotice('Downloaded for offline playback in Book2Play.');
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        setStatusNotice(null);
      } else {
        setErrorMsg(err?.message || 'Unable to download video right now. Please try again.');
      }
    } finally {
      setDownloading(false);
      abortRef.current = null;
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    setDownloading(false);
    setProgressPct(0);
  };

  const handleSaveToGallery = async () => {
    if (!downloaded || savingGallery) return;
    setErrorMsg(null);
    setSavingGallery(true);
    try {
      const res = await saveDownloadedRecordToGallery(downloaded);
      setDownloaded(res.record);
      onDownloadedChange?.(res.record);
      if (res.saved) {
        setStatusNotice('Saved to your phone Gallery.');
      } else if (res.permissionDenied) {
        Alert.alert(
          'Gallery Permission Needed',
          'Please allow Book2Play to save videos in your device settings, or use Share to save the file.',
        );
      }
    } catch {
      setErrorMsg('Could not save to Gallery. Try tapping Share instead.');
    } finally {
      setSavingGallery(false);
    }
  };

  const handleShare = async () => {
    if (!downloaded || sharing) return;
    setErrorMsg(null);
    setSharing(true);
    try {
      await shareDownloadedVideo(downloaded);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to share video right now.');
    } finally {
      setSharing(false);
    }
  };

  const handleRemove = () => {
    if (!downloaded) return;
    Alert.alert(
      'Remove Local Download',
      'Remove this downloaded video from your phone storage? You can always download it again later.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            await removeDownloadedVideo(downloadId);
            setDownloaded(null);
            setStatusNotice(null);
            onDownloadedChange?.(null);
          },
        },
      ],
    );
  };

  const sizeLabel = downloaded?.fileSizeBytes ? formatFileSize(downloaded.fileSizeBytes) : '';

  return (
    <View style={styles.wrap}>
      {downloading ? (
        <View style={styles.progressCard}>
          <View style={styles.progressTopRow}>
            <View style={styles.progressLabelRow}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={styles.progressTitle}>
                {progressPct > 0 ? `Downloading video... ${progressPct}%` : 'Downloading video...'}
              </Text>
            </View>
            <Pressable onPress={handleCancel} hitSlop={8} style={styles.cancelBtn}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </View>
          <View style={styles.progressTrack}>
            <View
              style={[styles.progressFill, { width: `${Math.max(8, progressPct)}%` }]}
            />
          </View>
        </View>
      ) : downloaded ? (
        <View style={styles.downloadedCard}>
          <View style={styles.downloadedHeader}>
            <View style={styles.statusPill}>
              <Feather name="check-circle" size={14} color="#22C55E" />
              <Text style={styles.statusPillText}>
                {downloaded.savedToGallery ? 'Saved to Phone' : 'Downloaded Offline'}
              </Text>
            </View>
            {sizeLabel ? <Text style={styles.sizeText}>{sizeLabel}</Text> : null}
          </View>

          <View style={styles.actionRow}>
            {!downloaded.savedToGallery ? (
              <Pressable
                onPress={handleSaveToGallery}
                disabled={savingGallery}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  pressed && { opacity: 0.8 },
                ]}
              >
                {savingGallery ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : (
                  <Feather name="download" size={15} color={colors.accent} />
                )}
                <Text style={styles.secondaryBtnText}>Save to Gallery</Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={handleShare}
              disabled={sharing}
              style={({ pressed }) => [
                styles.secondaryBtn,
                pressed && { opacity: 0.8 },
              ]}
            >
              {sharing ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <Feather name="share-2" size={15} color={colors.accent} />
              )}
              <Text style={styles.secondaryBtnText}>Share Video</Text>
            </Pressable>

            <Pressable
              onPress={handleRemove}
              style={({ pressed }) => [
                styles.removeBtn,
                pressed && { opacity: 0.8 },
              ]}
              hitSlop={6}
              accessibilityLabel="Remove local download"
            >
              <Feather name="trash-2" size={15} color={colors.textMuted} />
            </Pressable>
          </View>
        </View>
      ) : (
        <Pressable
          onPress={handleDownload}
          style={({ pressed }) => [
            styles.downloadBtn,
            pressed && { opacity: 0.88 },
          ]}
        >
          <Feather name="download" size={16} color="#FFFFFF" />
          <Text style={styles.downloadBtnText}>Download Video</Text>
        </Pressable>
      )}

      {statusNotice ? <Text style={styles.noticeText}>{statusNotice}</Text> : null}
      {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    wrap: {
      gap: 8,
    },
    downloadBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: '#F97316',
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderRadius: radii.md,
    },
    downloadBtnText: {
      fontSize: 14.5,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    progressCard: {
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      padding: 12,
      gap: 10,
    },
    progressTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    progressLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flex: 1,
    },
    progressTitle: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    cancelBtn: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: radii.full,
      backgroundColor: colors.surface,
    },
    cancelText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    progressTrack: {
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.surface,
      overflow: 'hidden',
    },
    progressFill: {
      height: '100%',
      borderRadius: 3,
      backgroundColor: '#F97316',
    },
    downloadedCard: {
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(34, 197, 94, 0.3)' : 'rgba(34, 197, 94, 0.35)',
      padding: 12,
      gap: 10,
    },
    downloadedHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    statusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: 'rgba(34, 197, 94, 0.14)',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: radii.full,
    },
    statusPillText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: '#22C55E',
    },
    sizeText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textMuted,
    },
    actionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    secondaryBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: colors.accentSoft,
      paddingVertical: 9,
      paddingHorizontal: 12,
      borderRadius: radii.sm,
    },
    secondaryBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.accent,
    },
    removeBtn: {
      width: 38,
      height: 38,
      borderRadius: radii.sm,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    noticeText: {
      fontSize: 12,
      lineHeight: 17,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    errorText: {
      fontSize: 12.5,
      lineHeight: 18,
      color: isDark ? '#F87171' : '#DC2626',
      textAlign: 'center',
    },
  });
