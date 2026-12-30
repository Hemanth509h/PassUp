import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type {
  CreateVaultItemInput,
  ItemCategory,
  TwoFactorConfig,
  VaultItem,
} from '../app/types';

const TOKEN_KEY = 'passup_auth_token';
const USER_KEY = 'passup_auth_user';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ||
  'https://passup-backend-worker.hemanth509.workers.dev'
).replace(/\/$/, '');

const REQUEST_TIMEOUT_MS = 30_000;

/** The login token lives in the Keychain / Keystore. Web has no equivalent. */
export async function saveToken(token: string): Promise<void> {
  if (Platform.OS === 'web') await AsyncStorage.setItem(TOKEN_KEY, token);
  else await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function getToken(): Promise<string | null> {
  if (Platform.OS === 'web') return AsyncStorage.getItem(TOKEN_KEY);
  try {
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    if (token) return token;
  } catch {
    // Unreadable (e.g. restored from another device): sign in again.
  }
  // Move the token that older versions kept in plain storage.
  const legacy = await AsyncStorage.getItem(TOKEN_KEY);
  if (legacy) {
    await saveToken(legacy);
    await AsyncStorage.removeItem(TOKEN_KEY);
  }
  return legacy;
}

export async function saveUser(user: any): Promise<void> {
  await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
}

export async function getUser(): Promise<any | null> {
  const userStr = await AsyncStorage.getItem(USER_KEY);
  if (!userStr) return null;
  try {
    return JSON.parse(userStr);
  } catch {
    return null;
  }
}

export async function clearUser(): Promise<void> {
  await AsyncStorage.removeItem(USER_KEY);
}

export async function clearToken(): Promise<void> {
  await AsyncStorage.removeItem(TOKEN_KEY);
  if (Platform.OS !== 'web') await SecureStore.deleteItemAsync(TOKEN_KEY);
  await AsyncStorage.removeItem(USER_KEY);
}

let onSessionExpired: (() => void) | null = null;

/** Called when the server no longer accepts the login token. */
export function setSessionExpiredHandler(handler: (() => void) | null): void {
  onSessionExpired = handler;
}

/** /profile also answers 401 for a wrong current password, so check the text. */
const SESSION_ERRORS = [
  'Not authenticated.',
  'Invalid or expired token.',
  'User not found.',
];

export async function getAuthHeader(): Promise<Record<string, string>> {
  const token = await getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function apiFetch(
  path: string,
  options: RequestInit & { masterKey?: string } = {},
) {
  const authHeader = await getAuthHeader();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...authHeader,
    ...(options.headers as Record<string, string> | undefined),
  };

  if (options.masterKey) {
    headers['x-master-key'] = options.masterKey;
  }

  const { masterKey: _mk, ...fetchOptions } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  let data: any = null;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      headers,
      signal: controller.signal,
    });
    data = await response.json().catch(() => null);
  } catch {
    throw new Error(
      'Could not reach the server. Check your connection and try again.',
    );
  } finally {
    clearTimeout(timer);
  }

  if (
    response.status === 401 &&
    authHeader.Authorization &&
    SESSION_ERRORS.includes(data?.message)
  ) {
    await clearToken();
    onSessionExpired?.();
    throw new Error('Your session has expired. Sign in again.');
  }

  if (!response.ok) {
    throw new Error(
      data?.message || data?.error || `Request failed (${response.status})`,
    );
  }

  return data;
}

function mapEntryToVaultItem(entry: any): VaultItem {
  const category = (entry.category || 'login') as ItemCategory;
  let cardDetails = entry.cardDetails;
  if (typeof cardDetails === 'string') {
    try {
      cardDetails = JSON.parse(cardDetails);
    } catch {
      cardDetails = undefined;
    }
  }

  return {
    id: String(entry._id || entry.id),
    entryID: entry.entryID,
    title: entry.title,
    category,
    username: entry.locked ? undefined : entry.username,
    email: entry.locked ? undefined : entry.email,
    password: entry.locked ? undefined : entry.password,
    group: entry.group || undefined,
    url: entry.locked ? undefined : entry.url,
    notes: entry.locked ? undefined : entry.notes,
    favorite: Boolean(entry.favorite),
    tags: entry.tags || [],
    strength: entry.locked ? undefined : entry.strength,
    cardDetails: entry.locked ? undefined : cardDetails,
    createdAt: entry.createdAt
      ? new Date(entry.createdAt).toISOString()
      : new Date().toISOString(),
    updatedAt: entry.updatedAt
      ? new Date(entry.updatedAt).toISOString()
      : undefined,
  };
}

export const authApi = {
  async login(credentials: { email: string; password: string }) {
    const data = await apiFetch('/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
    if (data.token) await saveToken(data.token);
    if (data.user) await saveUser(data.user);
    return data;
  },

  async register(credentials: { email: string; password: string }) {
    const data = await apiFetch('/register', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
    if (data.token) await saveToken(data.token);
    if (data.user) await saveUser(data.user);
    return data;
  },

  async me() {
    return apiFetch('/me');
  },

  async updateProfile(payload: {
    name?: string;
    email?: string;
    password?: string;
    currentPassword?: string;
  }) {
    const data = await apiFetch('/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    if (data) await saveUser(data);
    return data;
  },

  async changeEmail(email: string, currentPassword: string) {
    return this.updateProfile({ email, currentPassword });
  },

  async logout(): Promise<void> {
    try {
      await apiFetch('/logout', { method: 'POST' });
    } catch {
      // local logout still proceeds
    }
    await clearToken();
    await clearUser();
  },
};

export const serverApi = {
  async testStatus(): Promise<{ status: string }> {
    return apiFetch('/api-status');
  },

  async syncVault() {
    return apiFetch('/sync', { method: 'POST' });
  },
};

export const vaultApi = {
  async getMasterKeyStatus() {
    return apiFetch('/master-key-status');
  },

  async checkMasterKey(masterKey: string) {
    return apiFetch('/check-master-key', { masterKey });
  },

  async updateMasterKey(oldMasterKey: string, newMasterKey: string) {
    return apiFetch('/update-master-key', {
      method: 'POST',
      body: JSON.stringify({ oldMasterKey, newMasterKey }),
    });
  },

  async listEntries(masterKey?: string): Promise<VaultItem[]> {
    const data = await apiFetch('/entries', { masterKey });
    return (data.entries || []).map(mapEntryToVaultItem);
  },

  async createEntry(
    input: CreateVaultItemInput,
    masterKey: string,
  ): Promise<VaultItem> {
    const payload = {
      ...input,
      entryID:
        input.entryID ||
        `entry_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
    };
    const data = await apiFetch('/entries', {
      method: 'POST',
      masterKey,
      body: JSON.stringify(payload),
    });
    return mapEntryToVaultItem(data.entry);
  },

  async updateEntry(
    id: string,
    input: Partial<CreateVaultItemInput>,
    masterKey?: string,
  ): Promise<VaultItem> {
    const data = await apiFetch(`/entries/${id}`, {
      method: 'PUT',
      masterKey,
      body: JSON.stringify(input),
    });
    return mapEntryToVaultItem(data.entry);
  },

  async deleteEntry(id: string): Promise<void> {
    await apiFetch(`/entries/${id}`, { method: 'DELETE' });
  },

  async getPassword(id: string, masterKey: string): Promise<string> {
    const data = await apiFetch(`/password/${id}`, { masterKey });
    return data.data;
  },

  /** Passwords and card details in the backup are still encrypted. */
  async getBackup(): Promise<unknown> {
    return (await apiFetch('/backup')).backup;
  },

  async restoreBackup(
    backup: unknown,
    masterKey: string,
  ): Promise<{ restored: number; skipped: number }> {
    return apiFetch('/backup/restore', {
      method: 'POST',
      masterKey,
      body: JSON.stringify({ backup }),
    });
  },

  async sync() {
    return serverApi.syncVault();
  },
};

export const recoveryApi = {
  async getKit(): Promise<TwoFactorConfig> {
    const data = await apiFetch('/recovery-kit');
    return data.recovery;
  },

  async regenerate(): Promise<TwoFactorConfig> {
    const data = await apiFetch('/recovery-kit/regenerate', { method: 'POST' });
    return data.recovery;
  },

  async verifySeed(seedWords: string[]) {
    return apiFetch('/recovery/verify-seed', {
      method: 'POST',
      body: JSON.stringify({ seedWords }),
    });
  },

  async resetMasterKey(seedWords: string[], newMasterKey: string) {
    return apiFetch('/recovery/reset-master-key', {
      method: 'POST',
      body: JSON.stringify({ seedWords, newMasterKey }),
    });
  },
};
