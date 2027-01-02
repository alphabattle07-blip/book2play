import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import {
  AudioMetadata,
  requestNotificationPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
} from 'expo-audio';
import { AudioSummarySection } from '../services/audioSummaryApi';

export const PLAYBACK_SPEEDS = [0.85, 1.0, 1.15, 1.25, 1.5] as const;

export interface PodcastTrack {
  bookId: string;
  audioUrl: string;
  bookTitle: string;
  episodeTitle: string;
  author: string;
  artworkUrl?: string;
  coverBg?: string;
  coverAccent?: string;
  durationSeconds?: number;
  voiceLabel?: string;
  sections?: AudioSummarySection[];
}

export interface PodcastAudioContextValue {
  currentTrack: PodcastTrack | null;
  isPlaying: boolean;
  isBuffering: boolean;
  isLoaded: boolean;
  currentTime: number;
  duration: number;
  playbackSpeed: number;
  speedIndex: number;
  currentSection: AudioSummarySection | null;
  isTrackActive: (bookId?: string | null, audioUrl?: string | null) => boolean;
  playTrack: (track: PodcastTrack, options?: { startAtSeconds?: number }) => Promise<void>;
  togglePlay: (track?: PodcastTrack) => Promise<void>;
  pause: () => void;
  resume: () => Promise<void>;
  stopAndClear: () => void;
  seekTo: (seconds: number, track?: PodcastTrack) => Promise<void>;
  skipBy: (deltaSeconds: number) => void;
  cycleSpeed: () => void;
  syncTrackMetadata: (track: PodcastTrack) => void;
}

const PodcastAudioContext = createContext<PodcastAudioContextValue | null>(null);

function buildLockScreenMetadata(
  track: PodcastTrack,
  activeSection?: AudioSummarySection | null,
): AudioMetadata {
  const artistText = track.author
    ? `${track.author} • Book2Play`
    : 'Book2Play Podcast';
  const albumText = activeSection
    ? `Part ${activeSection.partNumber}: ${activeSection.title}`
    : track.bookTitle;

  return {
    title: track.episodeTitle || track.bookTitle,
    artist: artistText,
    albumTitle: albumText,
    ...(track.artworkUrl ? { artworkUrl: track.artworkUrl } : {}),
  };
}

export function PodcastAudioProvider({ children }: { children: React.ReactNode }) {
  // Single root-level AudioPlayer instance: survives screen navigation & phone lock
  const player = useAudioPlayer(null, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);

  const [currentTrack, setCurrentTrack] = useState<PodcastTrack | null>(null);
  const [speedIndex, setSpeedIndex] = useState<number>(1); // 1.0x

  const currentTrackRef = useRef<PodcastTrack | null>(null);
  const speedRef = useRef<number>(PLAYBACK_SPEEDS[1]);
  const notificationPromptedRef = useRef<boolean>(false);
  const pendingSeekSecondsRef = useRef<number | null>(null);
  const pendingRateApplyRef = useRef<boolean>(false);
  const lastLockSectionKeyRef = useRef<string | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;

  const playbackSpeed = PLAYBACK_SPEEDS[speedIndex];

  const ensureBackgroundAudioMode = useCallback(async () => {
    if (Platform.OS === 'web') return;
    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: true,
        interruptionMode: 'doNotMixPersistent',
        allowsRecording: false,
        shouldRouteThroughEarpiece: false,
      });
    } catch {
      try {
        await setAudioModeAsync({
          playsInSilentMode: true,
          shouldPlayInBackground: true,
          interruptionMode: 'doNotMix',
        });
      } catch {
        // Ignore on unsupported environments
      }
    }
  }, []);

  const ensureAndroidNotificationPermission = useCallback(async () => {
    if (Platform.OS !== 'android' || notificationPromptedRef.current) return;
    notificationPromptedRef.current = true;
    try {
      await requestNotificationPermissionsAsync();
    } catch {
      // Non-fatal: audio still plays even if notification permission is declined
    }
  }, []);

  // Configure persistent background audio session on mount
  useEffect(() => {
    void ensureBackgroundAudioMode();
  }, [ensureBackgroundAudioMode]);

  const applyPlaybackRate = useCallback(
    (rate: number) => {
      try {
        player.setPlaybackRate(rate, 'high');
      } catch {
        try {
          player.playbackRate = rate;
        } catch {
          // Ignore on unsupported platforms
        }
      }
    },
    [player],
  );

  const activateLockScreenControls = useCallback(
    (track: PodcastTrack, activeSection?: AudioSummarySection | null) => {
      if (Platform.OS === 'web') return;
      try {
        player.setActiveForLockScreen(
          true,
          buildLockScreenMetadata(track, activeSection),
          {
            showSeekForward: true,
            showSeekBackward: true,
            seekForwardIntervalSeconds: 30,
            seekBackwardIntervalSeconds: 15,
          },
        );
        lastLockSectionKeyRef.current = `${track.bookId}:${activeSection?.id || 'default'}`;
      } catch {
        // Ignore if lock screen controls are unavailable on this platform
      }
    },
    [player],
  );

  // Apply deferred seek and playback rate once a newly loaded audio source finishes preparing
  useEffect(() => {
    if (!status.isLoaded && !(status.duration > 0)) return;

    if (pendingSeekSecondsRef.current !== null) {
      const target = pendingSeekSecondsRef.current;
      pendingSeekSecondsRef.current = null;
      void player.seekTo(target).catch(() => {
        // Best-effort seek
      });
    }

    if (pendingRateApplyRef.current) {
      pendingRateApplyRef.current = false;
      applyPlaybackRate(speedRef.current);
    }
  }, [status.isLoaded, status.duration, player, applyPlaybackRate]);

  const duration = currentTrack
    ? status.duration || currentTrack.durationSeconds || 0
    : 0;
  const currentTime = currentTrack ? status.currentTime || 0 : 0;

  const currentSection = useMemo(() => {
    const sections = currentTrack?.sections;
    if (!sections || sections.length === 0) return null;
    for (let i = sections.length - 1; i >= 0; i -= 1) {
      const sec = sections[i];
      if (typeof sec.startSeconds === 'number' && currentTime >= sec.startSeconds - 0.3) {
        return sec;
      }
    }
    return sections[0] || null;
  }, [currentTrack, currentTime]);

  // Keep lock-screen chapter subtitle synced when playback crosses into a new podcast part
  useEffect(() => {
    if (!currentTrack || Platform.OS === 'web') return;
    const nextKey = `${currentTrack.bookId}:${currentSection?.id || 'default'}`;
    if (lastLockSectionKeyRef.current === nextKey) return;
    lastLockSectionKeyRef.current = nextKey;
    try {
      player.updateLockScreenMetadata(
        buildLockScreenMetadata(currentTrack, currentSection),
      );
    } catch {
      // Ignore if lock screen controls are not currently active
    }
  }, [currentTrack, currentSection, player]);

  const isTrackActive = useCallback(
    (bookId?: string | null, audioUrl?: string | null) => {
      const active = currentTrackRef.current;
      if (!active || !bookId) return false;
      if (active.bookId !== bookId) return false;
      if (audioUrl && active.audioUrl !== audioUrl) return false;
      return true;
    },
    [],
  );

  const syncTrackMetadata = useCallback(
    (track: PodcastTrack) => {
      const active = currentTrackRef.current;
      if (!active || active.bookId !== track.bookId || active.audioUrl !== track.audioUrl) {
        return;
      }
      const needsUpdate =
        active.artworkUrl !== track.artworkUrl ||
        active.coverBg !== track.coverBg ||
        active.coverAccent !== track.coverAccent ||
        active.author !== track.author ||
        active.episodeTitle !== track.episodeTitle ||
        (!active.sections?.length && Boolean(track.sections?.length));

      if (!needsUpdate) return;
      const merged: PodcastTrack = { ...active, ...track };
      currentTrackRef.current = merged;
      setCurrentTrack(merged);
      if (Platform.OS !== 'web') {
        try {
          player.updateLockScreenMetadata(buildLockScreenMetadata(merged));
        } catch {
          // Ignore if lock screen is not active yet
        }
      }
    },
    [player],
  );

  const playTrack = useCallback(
    async (track: PodcastTrack, options?: { startAtSeconds?: number }) => {
      if (!track.audioUrl) return;

      await ensureBackgroundAudioMode();
      await ensureAndroidNotificationPermission();

      const sameTrack =
        currentTrackRef.current?.bookId === track.bookId &&
        currentTrackRef.current?.audioUrl === track.audioUrl;

      if (sameTrack) {
        const merged: PodcastTrack = { ...currentTrackRef.current!, ...track };
        currentTrackRef.current = merged;
        setCurrentTrack(merged);
        activateLockScreenControls(merged);

        const curDuration = statusRef.current.duration || merged.durationSeconds || 0;
        const curTime = statusRef.current.currentTime || 0;
        if (typeof options?.startAtSeconds === 'number') {
          await player.seekTo(Math.max(0, options.startAtSeconds)).catch(() => {});
        } else if (curDuration > 0 && curTime >= curDuration - 0.5) {
          await player.seekTo(0).catch(() => {});
        }

        if (speedRef.current !== 1.0) {
          applyPlaybackRate(speedRef.current);
        }
        player.play();
        return;
      }

      // Switching to a new podcast episode
      currentTrackRef.current = track;
      setCurrentTrack(track);
      pendingSeekSecondsRef.current =
        typeof options?.startAtSeconds === 'number'
          ? Math.max(0, options.startAtSeconds)
          : null;
      pendingRateApplyRef.current = speedRef.current !== 1.0;

      player.replace(track.audioUrl);
      activateLockScreenControls(track);
      if (speedRef.current !== 1.0) {
        applyPlaybackRate(speedRef.current);
      }
      player.play();
    },
    [
      ensureBackgroundAudioMode,
      ensureAndroidNotificationPermission,
      activateLockScreenControls,
      applyPlaybackRate,
      player,
    ],
  );

  const pause = useCallback(() => {
    try {
      player.pause();
    } catch {
      // Ignore
    }
  }, [player]);

  const resume = useCallback(async () => {
    const active = currentTrackRef.current;
    if (!active) return;
    await playTrack(active);
  }, [playTrack]);

  const togglePlay = useCallback(
    async (track?: PodcastTrack) => {
      const target = track || currentTrackRef.current;
      if (!target) return;

      const sameTrack =
        currentTrackRef.current?.bookId === target.bookId &&
        currentTrackRef.current?.audioUrl === target.audioUrl;

      if (sameTrack && statusRef.current.playing) {
        player.pause();
        return;
      }

      await playTrack(target);
    },
    [playTrack, player],
  );

  const stopAndClear = useCallback(() => {
    pendingSeekSecondsRef.current = null;
    pendingRateApplyRef.current = false;
    lastLockSectionKeyRef.current = null;
    try {
      player.pause();
    } catch {
      // Ignore
    }
    if (Platform.OS !== 'web') {
      try {
        player.clearLockScreenControls();
      } catch {
        // Ignore
      }
    }
    try {
      player.replace(null);
    } catch {
      // Ignore
    }
    currentTrackRef.current = null;
    setCurrentTrack(null);
  }, [player]);

  const seekTo = useCallback(
    async (seconds: number, track?: PodcastTrack) => {
      const safeSeconds = Math.max(0, seconds);
      if (track && !isTrackActive(track.bookId, track.audioUrl)) {
        await playTrack(track, { startAtSeconds: safeSeconds });
        return;
      }
      if (!currentTrackRef.current) return;
      const maxDur =
        statusRef.current.duration || currentTrackRef.current.durationSeconds || 0;
      const clamped = maxDur > 0 ? Math.min(maxDur, safeSeconds) : safeSeconds;
      await player.seekTo(clamped).catch(() => {});
    },
    [isTrackActive, playTrack, player],
  );

  const skipBy = useCallback(
    (deltaSeconds: number) => {
      if (!currentTrackRef.current) return;
      const maxDur =
        statusRef.current.duration || currentTrackRef.current.durationSeconds || 0;
      if (maxDur <= 0) return;
      const next = Math.min(
        maxDur,
        Math.max(0, (statusRef.current.currentTime || 0) + deltaSeconds),
      );
      void player.seekTo(next).catch(() => {});
    },
    [player],
  );

  const cycleSpeed = useCallback(() => {
    setSpeedIndex((prev) => {
      const nextIdx = (prev + 1) % PLAYBACK_SPEEDS.length;
      const nextRate = PLAYBACK_SPEEDS[nextIdx];
      speedRef.current = nextRate;
      applyPlaybackRate(nextRate);
      return nextIdx;
    });
  }, [applyPlaybackRate]);

  const value = useMemo<PodcastAudioContextValue>(
    () => ({
      currentTrack,
      isPlaying: Boolean(currentTrack && status.playing),
      isBuffering: Boolean(currentTrack && status.isBuffering),
      isLoaded: Boolean(currentTrack && status.isLoaded),
      currentTime,
      duration,
      playbackSpeed,
      speedIndex,
      currentSection,
      isTrackActive,
      playTrack,
      togglePlay,
      pause,
      resume,
      stopAndClear,
      seekTo,
      skipBy,
      cycleSpeed,
      syncTrackMetadata,
    }),
    [
      currentTrack,
      status.playing,
      status.isBuffering,
      status.isLoaded,
      currentTime,
      duration,
      playbackSpeed,
      speedIndex,
      currentSection,
      isTrackActive,
      playTrack,
      togglePlay,
      pause,
      resume,
      stopAndClear,
      seekTo,
      skipBy,
      cycleSpeed,
      syncTrackMetadata,
    ],
  );

  return (
    <PodcastAudioContext.Provider value={value}>
      {children}
    </PodcastAudioContext.Provider>
  );
}

export function usePodcastAudio(): PodcastAudioContextValue {
  const ctx = useContext(PodcastAudioContext);
  if (!ctx) {
    throw new Error('usePodcastAudio must be used within PodcastAudioProvider');
  }
  return ctx;
}
