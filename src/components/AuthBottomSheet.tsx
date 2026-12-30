import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { radii, spacing, typography } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { AuthResponse, loginUser, registerUser } from '../services/authApi';
import { PrimaryButton } from './PrimaryButton';

interface AuthBottomSheetProps {
  visible: boolean;
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onAuthenticated: (session: AuthResponse) => void;
}

export function AuthBottomSheet({
  visible,
  initialMode = 'login',
  onClose,
  onAuthenticated,
}: AuthBottomSheetProps) {
  const { colors } = useTheme();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setError(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
  };

  const handleClose = () => {
    if (loading) return;
    resetForm();
    onClose();
  };

  const handleSwitchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError(null);
  };

  const handleSubmit = async () => {
    setError(null);
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedName = name.trim();

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    if (mode === 'register') {
      if (trimmedName.length < 2) {
        setError('Please enter your name (at least 2 characters).');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    } else if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    try {
      const session =
        mode === 'register'
          ? await registerUser({
              name: trimmedName,
              email: trimmedEmail,
              password,
            })
          : await loginUser({
              email: trimmedEmail,
              password,
            });

      resetForm();
      setName('');
      setEmail('');
      onAuthenticated(session);
    } catch (err: any) {
      setError(err?.message || 'Authentication failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const canSubmit =
    mode === 'login'
      ? email.trim().includes('@') && password.length > 0
      : name.trim().length >= 2 &&
        email.trim().includes('@') &&
        password.length >= 6 &&
        confirmPassword.length >= 6;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}
      >
        <Pressable style={styles.dismissArea} onPress={handleClose} />

        <View
          style={[
            styles.sheet,
            { backgroundColor: colors.white, borderTopColor: colors.surfaceBorder },
          ]}
        >
          <View style={styles.closeRow}>
            <Text style={[styles.sheetBadge, { color: colors.accent }]}>BOOK2PLAY ACCOUNT</Text>
            <Pressable onPress={handleClose} hitSlop={12} disabled={loading}>
              <Feather name="x" size={22} color={colors.textPrimary} />
            </Pressable>
          </View>

          {/* Segmented Sign In / Register Switcher */}
          <View
            style={[
              styles.tabsRow,
              { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
            ]}
          >
            <Pressable
              onPress={() => handleSwitchMode('login')}
              disabled={loading}
              style={[
                styles.tabBtn,
                mode === 'login' && { backgroundColor: colors.accent },
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: mode === 'login' ? '#FFFFFF' : colors.textSecondary },
                ]}
              >
                Sign In
              </Text>
            </Pressable>
            <Pressable
              onPress={() => handleSwitchMode('register')}
              disabled={loading}
              style={[
                styles.tabBtn,
                mode === 'register' && { backgroundColor: colors.accent },
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: mode === 'register' ? '#FFFFFF' : colors.textSecondary },
                ]}
              >
                Create Account
              </Text>
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.formBody}
          >
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {mode === 'login' ? 'Welcome back' : 'Create your account'}
            </Text>
            <Text style={[styles.subtitle, { color: colors.textMuted }]}>
              {mode === 'login'
                ? 'Sign in to access your synced preferences and library.'
                : 'Register to save your goals, topics, and progress in the cloud.'}
            </Text>

            {mode === 'register' ? (
              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Full Name</Text>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="Alex Morgan"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="words"
                  editable={!loading}
                  style={[
                    styles.input,
                    {
                      borderColor: colors.surfaceBorder,
                      backgroundColor: colors.surface,
                      color: colors.textPrimary,
                    },
                  ]}
                />
              </View>
            ) : null}

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Email</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                placeholderTextColor={colors.textMuted}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                editable={!loading}
                style={[
                  styles.input,
                  {
                    borderColor: colors.surfaceBorder,
                    backgroundColor: colors.surface,
                    color: colors.textPrimary,
                  },
                ]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Password</Text>
              <View
                style={[
                  styles.passwordWrap,
                  {
                    borderColor: colors.surfaceBorder,
                    backgroundColor: colors.surface,
                  },
                ]}
              >
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter password'}
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!loading}
                  style={[styles.passwordInput, { color: colors.textPrimary }]}
                />
                <Pressable
                  onPress={() => setShowPassword((prev) => !prev)}
                  hitSlop={10}
                  style={styles.eyeBtn}
                >
                  <Feather
                    name={showPassword ? 'eye-off' : 'eye'}
                    size={18}
                    color={colors.textMuted}
                  />
                </Pressable>
              </View>
            </View>

            {mode === 'register' ? (
              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>
                  Confirm Password
                </Text>
                <TextInput
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder="Re-enter password"
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!loading}
                  style={[
                    styles.input,
                    {
                      borderColor: colors.surfaceBorder,
                      backgroundColor: colors.surface,
                      color: colors.textPrimary,
                    },
                  ]}
                />
              </View>
            ) : null}

            {error ? (
              <View style={styles.errorBox}>
                <Feather name="alert-circle" size={15} color="#DC2626" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <View style={styles.submitWrap}>
              {loading ? (
                <View style={[styles.loadingBtn, { backgroundColor: '#F97316' }]}>
                  <ActivityIndicator size="small" color="#FFFFFF" />
                  <Text style={styles.loadingBtnText}>
                    {mode === 'register' ? 'Creating account...' : 'Signing in...'}
                  </Text>
                </View>
              ) : (
                <PrimaryButton
                  variant="primary"
                  label={mode === 'register' ? 'Create Account' : 'Sign In'}
                  disabled={!canSubmit}
                  onPress={handleSubmit}
                />
              )}
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderTopWidth: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: 30,
    maxHeight: '88%',
  },
  closeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  sheetBadge: {
    ...typography.stepLabel,
  },
  tabsRow: {
    flexDirection: 'row',
    borderRadius: radii.sm,
    padding: 4,
    borderWidth: 1,
    marginBottom: 16,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 7,
    alignItems: 'center',
  },
  tabText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  formBody: {
    paddingBottom: 8,
  },
  title: {
    ...typography.h2,
    marginBottom: 4,
  },
  subtitle: {
    ...typography.body,
    fontSize: 13.5,
    marginBottom: 16,
  },
  fieldGroup: {
    marginBottom: 12,
    gap: 6,
  },
  label: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  input: {
    height: 48,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  passwordWrap: {
    height: 48,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 10,
  },
  passwordInput: {
    flex: 1,
    fontSize: 15,
    height: '100%',
  },
  eyeBtn: {
    padding: 4,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 4,
    marginBottom: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#B91C1C',
  },
  submitWrap: {
    marginTop: 8,
  },
  loadingBtn: {
    height: 50,
    borderRadius: radii.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
