import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

/**
 * The Master Key is kept in the iOS Keychain / Android Keystore with
 * requireAuthentication, so the OS itself demands Face ID / fingerprint
 * before it can be read. It never touches AsyncStorage or the server.
 */
const MASTER_KEY_ITEM = 'passup_biometric_master_key';

const STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  requireAuthentication: true,
  authenticationPrompt: 'Unlock your PassUp vault',
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export type BiometricSupport = {
  available: boolean;
  /** e.g. "Face ID", "Fingerprint" — for button labels */
  label: string;
};

export async function getBiometricSupport(): Promise<BiometricSupport> {
  const fallback = { available: false, label: 'Biometrics' };
  if (Platform.OS === 'web') return fallback;
  try {
    const [hasHardware, isEnrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    const face = types.includes(
      LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION,
    );
    const label = face
      ? Platform.OS === 'ios'
        ? 'Face ID'
        : 'Face Unlock'
      : Platform.OS === 'ios'
        ? 'Touch ID'
        : 'Fingerprint';
    return {
      available: hasHardware && isEnrolled && SecureStore.canUseBiometricAuthentication(),
      label,
    };
  } catch {
    return fallback;
  }
}

/** On Android this shows a biometric prompt; on iOS it saves silently. */
export async function saveBiometricMasterKey(key: string): Promise<void> {
  await SecureStore.setItemAsync(MASTER_KEY_ITEM, key, STORE_OPTIONS);
}

/**
 * Shows the biometric prompt and returns the stored key.
 * Returns null when nothing is stored or the OS invalidated the key
 * (e.g. a new fingerprint / face was enrolled).
 * Throws if the user cancels or authentication fails.
 */
export async function readBiometricMasterKey(): Promise<string | null> {
  return SecureStore.getItemAsync(MASTER_KEY_ITEM, STORE_OPTIONS);
}

export async function clearBiometricMasterKey(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await SecureStore.deleteItemAsync(MASTER_KEY_ITEM, STORE_OPTIONS);
  } catch {
    // nothing stored
  }
}
