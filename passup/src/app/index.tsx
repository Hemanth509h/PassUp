import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { View, ActivityIndicator, StyleSheet, Text } from 'react-native';
import { ShieldCheck } from 'lucide-react-native';

import { getToken } from '../apis/apis';
import { PassUpLogo } from '../components/PassUpLogo';
import { colors } from '../theme';

export default function Index() {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const token = await getToken();
      if (cancelled) return;

      if (token) {
        router.replace('/pages/mainpage');
      } else {
        router.replace('/pages/login');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <View style={styles.container}>
      <View style={styles.glow} />
      <PassUpLogo size="lg" />
      <View style={styles.brandBlock}>
        <Text style={styles.brand}>PassUp</Text>
        <Text style={styles.tagline}>Zero-knowledge encrypted vault</Text>
      </View>

      <View style={styles.statusRow}>
        <ActivityIndicator size="small" color={colors.accent} />
        <Text style={styles.label}>Opening your vault…</Text>
      </View>

      <View style={styles.footerPill}>
        <ShieldCheck size={13} color={colors.success} />
        <Text style={styles.footerText}>AES-256-GCM protected</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 18,
  },
  glow: {
    position: 'absolute',
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(37,99,235,0.16)',
  },
  brandBlock: {
    alignItems: 'center',
    gap: 4,
  },
  brand: {
    color: colors.text,
    fontSize: 32,
    fontWeight: '700',
    letterSpacing: -0.8,
  },
  tagline: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '500',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  label: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '500',
  },
  footerPill: {
    position: 'absolute',
    bottom: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  footerText: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
});
