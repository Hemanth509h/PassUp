import React from 'react';
import { StyleSheet, View } from 'react-native';
import { KeyRound, Shield } from 'lucide-react-native';

import { colors } from '../theme';

type Props = {
  size?: 'sm' | 'md' | 'lg';
};

const SIZES = {
  sm: { box: 36, radius: 11, shield: 20, key: 10 },
  md: { box: 68, radius: 22, shield: 36, key: 16 },
  lg: { box: 84, radius: 26, shield: 44, key: 20 },
} as const;

export function PassUpLogo({ size = 'md' }: Props) {
  const dim = SIZES[size];
  return (
    <View
      style={[
        styles.badge,
        {
          width: dim.box,
          height: dim.box,
          borderRadius: dim.radius,
        },
      ]}
    >
      <View style={styles.innerGlow} />
      <Shield
        size={dim.shield}
        color={colors.accent}
        fill="rgba(59,130,246,0.22)"
        strokeWidth={1.8}
      />
      <View style={styles.keyWrap}>
        <KeyRound size={dim.key} color={colors.text} strokeWidth={2.3} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  innerGlow: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(59,130,246,0.12)',
  },
  keyWrap: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
