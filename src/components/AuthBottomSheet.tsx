import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather, FontAwesome } from '@expo/vector-icons';
import { colors, radii, spacing, typography } from '../constants/theme';
import { AuthMethod } from '../context/OnboardingContext';
import { PrimaryButton } from './PrimaryButton';

interface AuthBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  onAuthenticated: (method: Exclude<AuthMethod, null>) => void;
}

export function AuthBottomSheet({ visible, onClose, onAuthenticated }: AuthBottomSheetProps) {
  const [emailMode, setEmailMode] = useState(false);
  const [email, setEmail] = useState('');

  const handleClose = () => {
    setEmailMode(false);
    setEmail('');
    onClose();
  };

  const handleEmailContinue = () => {
    if (!email.trim()) return;
    setEmailMode(false);
    setEmail('');
    onAuthenticated('email');
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <Pressable style={styles.dismissArea} onPress={handleClose} />

        <View style={styles.sheet}>
          <View style={styles.closeRow}>
            {emailMode ? (
              <Pressable onPress={() => setEmailMode(false)} hitSlop={12}>
                <Feather name="arrow-left" size={22} color={colors.textPrimary} />
              </Pressable>
            ) : (
              <View />
            )}
            <Pressable onPress={handleClose} hitSlop={12}>
              <Feather name="x" size={22} color={colors.textPrimary} />
            </Pressable>
          </View>

          {!emailMode ? (
            <>
              <Text style={styles.title}>Start your growth journey today!</Text>
              <Text style={styles.subtitle}>Create an account and save your progress.</Text>

              <View style={styles.buttonStack}>
                <PrimaryButton
                  variant="navy"
                  label="Continue with Google"
                  onPress={() => onAuthenticated('google')}
                  leftIcon={
                    <View style={styles.googleBadge}>
                      <Text style={styles.googleG}>G</Text>
                    </View>
                  }
                />

                <PrimaryButton
                  variant="secondary"
                  label="Continue with Facebook"
                  onPress={() => onAuthenticated('facebook')}
                  leftIcon={
                    <View style={styles.fbBadge}>
                      <FontAwesome name="facebook" size={14} color="#FFFFFF" />
                    </View>
                  }
                />

                <PrimaryButton
                  variant="secondary"
                  label="Continue with Email"
                  onPress={() => setEmailMode(true)}
                  leftIcon={<Feather name="mail" size={19} color={colors.textPrimary} />}
                />
              </View>

              <Text style={styles.legal}>
                By continuing you indicate that you&apos;ve read and agree to our{' '}
                <Text style={styles.legalLink}>Terms of Service</Text> and{' '}
                <Text style={styles.legalLink}>Privacy Policy</Text>.
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.title}>Sign in with Email</Text>
              <Text style={styles.subtitle}>
                Enter your email to save your personalized library.
              </Text>

              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                placeholderTextColor={colors.textMuted}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
              />

              <PrimaryButton
                variant="primary"
                label="Continue"
                disabled={!email.trim().includes('@')}
                onPress={handleEmailContinue}
              />
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: 34,
  },
  closeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  title: {
    ...typography.h2,
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    ...typography.body,
    fontSize: 14,
    textAlign: 'center',
    color: colors.textMuted,
    marginBottom: spacing.xl,
  },
  buttonStack: {
    gap: 10,
    marginBottom: spacing.lg,
  },
  googleBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleG: {
    fontSize: 13,
    fontWeight: '800',
    color: '#4285F4',
  },
  fbBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#1877F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  legal: {
    ...typography.caption,
    textAlign: 'center',
    paddingHorizontal: spacing.sm,
  },
  legalLink: {
    textDecorationLine: 'underline',
    color: colors.textSecondary,
  },
  input: {
    height: 50,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    fontSize: 15,
    color: colors.textPrimary,
    marginBottom: spacing.lg,
  },
});
