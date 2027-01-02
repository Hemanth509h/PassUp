import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import { AppState } from 'react-native';

import { vaultApi } from '../apis/apis';
import {
  formatGroupPath,
  getGroupHierarchy,
  parseGroupPath,
} from '../utils/groups';
import { isStale } from '../utils/audit';
import type { ImportedLogin } from '../utils/importCsv';
import {
  clearBiometricMasterKey,
  getBiometricSupport,
  readBiometricMasterKey,
  saveBiometricMasterKey,
  type BiometricSupport,
} from '../utils/biometrics';
import type {
  AutoLockTime,
  CreateVaultItemInput,
  SecurityIssue,
  VaultItem,
  VaultPreferences,
} from '../app/types';

const PREFS_STORAGE_KEY = 'passup_vault_preferences';
/** Only a flag — the key itself lives in SecureStore */
const BIOMETRIC_SAVED_KEY = 'passup_biometric_key_saved';
/** Local fallback cache for item groups if the remote API lags behind. */
const LOCAL_GROUPS_STORAGE_KEY = 'passup_local_groups';

function itemGroupKey(item: Pick<VaultItem, 'id' | 'entryID'>): string {
  return item.entryID || item.id;
}

async function readLocalGroups(): Promise<Record<string, string>> {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_GROUPS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeLocalGroups(map: Record<string, string>): Promise<void> {
  try {
    await AsyncStorage.setItem(LOCAL_GROUPS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // non-fatal
  }
}

async function applyAndSyncLocalGroups(entries: VaultItem[]): Promise<VaultItem[]> {
  const localMap = await readLocalGroups();
  let changed = false;
  const merged = entries.map((entry) => {
    const key = itemGroupKey(entry);
    const serverGroup = entry.group?.trim();
    if (serverGroup) {
      if (localMap[key] !== serverGroup) {
        localMap[key] = serverGroup;
        changed = true;
      }
      return { ...entry, group: serverGroup };
    }
    const cachedGroup = localMap[key]?.trim();
    if (cachedGroup) {
      return { ...entry, group: cachedGroup };
    }
    return entry;
  });
  if (changed) void writeLocalGroups(localMap);
  return merged;
}

const DEFAULT_PREFERENCES: VaultPreferences = {
  autoLockMinutes: '5',
  biometricsEnabled: false,
  maskPasswordsByDefault: true,
  clipboardClearSeconds: 30,
};

type VaultContextValue = {
  items: VaultItem[];
  groups: string[];
  subGroupsByParent: Record<string, string[]>;
  allGroupPaths: string[];
  isUnlocked: boolean;
  isLoading: boolean;
  hasMasterKey: boolean | null;
  masterKey: string | null;
  autoLockSecondsLeft: number | null;
  preferences: VaultPreferences;
  securityIssues: SecurityIssue[];
  error: string | null;
  biometricSupport: BiometricSupport;
  /** Biometrics enabled in prefs and a Master Key is stored for it */
  canUseBiometricUnlock: boolean;
  unlock: (key: string) => Promise<void>;
  unlockWithBiometrics: () => Promise<void>;
  setBiometricsEnabled: (enabled: boolean) => Promise<void>;
  forgetBiometricKey: () => Promise<void>;
  lock: () => void;
  extendAutoLock: () => void;
  refreshEntries: () => Promise<void>;
  createItem: (input: CreateVaultItemInput) => Promise<VaultItem>;
  updateItem: (
    id: string,
    input: Partial<CreateVaultItemInput>,
  ) => Promise<VaultItem>;
  deleteItem: (id: string) => Promise<void>;
  /** Changes on every lock. Read it before starting an import. */
  getLockCount: () => number;
  /** Adds logins one by one; stops if the vault locks. */
  importLogins: (
    logins: ImportedLogin[],
    session: number,
  ) => Promise<{ added: number; failed: number }>;
  toggleFavorite: (id: string) => Promise<void>;
  assignGroup: (itemIds: string[], groupName: string) => Promise<void>;
  renameGroup: (oldName: string, newName: string) => Promise<void>;
  removeGroup: (groupName: string) => Promise<void>;
  copyText: (text: string, label?: string) => Promise<void>;
  changeMasterKey: (currentKey: string, newKey: string) => Promise<boolean>;
  updatePreferences: (prefs: VaultPreferences) => Promise<void>;
  clearError: () => void;
};

const VaultContext = createContext<VaultContextValue | null>(null);

function autoLockToSeconds(value: AutoLockTime): number | null {
  if (value === 'never') return null;
  return Number(value) * 60;
}

function analyzeSecurity(items: VaultItem[]): SecurityIssue[] {
  const issues: SecurityIssue[] = [];
  const passwordMap = new Map<string, string[]>();

  for (const item of items) {
    // A card number or a note is not a password, so it cannot be weak.
    if (item.category !== 'login' && item.category !== 'api_key') continue;
    if (!item.password) {
      issues.push({
        id: `${item.id}-empty`,
        entryId: item.id,
        title: item.title,
        type: 'no_password',
        severity: 'high',
        message: 'Missing password',
      });
      continue;
    }

    const pwd = item.password;
    const list = passwordMap.get(pwd) || [];
    list.push(item.id);
    passwordMap.set(pwd, list);

    const weak =
      pwd.length < 8 ||
      !/[A-Z]/.test(pwd) ||
      !/[a-z]/.test(pwd) ||
      !/\d/.test(pwd);

    if (isStale(item)) {
      issues.push({
        id: `${item.id}-old`,
        entryId: item.id,
        title: item.title,
        type: 'old',
        severity: 'low',
        message: 'Not updated in over a year',
      });
    }

    if (weak) {
      issues.push({
        id: `${item.id}-weak`,
        entryId: item.id,
        title: item.title,
        type: 'weak',
        severity: 'medium',
        message: 'Weak password detected',
      });
    }
  }

  for (const [, ids] of passwordMap) {
    if (ids.length < 2) continue;
    for (const id of ids) {
      const item = items.find((i) => i.id === id);
      if (!item) continue;
      issues.push({
        id: `${id}-reused`,
        entryId: id,
        title: item.title,
        type: 'reused',
        severity: 'high',
        message: `Password reused across ${ids.length} items`,
      });
    }
  }

  return issues;
}

export function VaultProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<VaultItem[]>([]);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [hasMasterKey, setHasMasterKey] = useState<boolean | null>(null);
  const [masterKey, setMasterKey] = useState<string | null>(null);
  const [autoLockSecondsLeft, setSecondsLeft] = useState<number | null>(null);
  // Timers pause while the app is in the background, so the clock decides.
  const autoLockDeadline = useRef<number | null>(null);
  const setAutoLockSecondsLeft = useCallback((seconds: number | null) => {
    autoLockDeadline.current =
      seconds === null ? null : Date.now() + seconds * 1000;
    setSecondsLeft(seconds);
  }, []);
  const [preferences, setPreferences] =
    useState<VaultPreferences>(DEFAULT_PREFERENCES);
  const [error, setError] = useState<string | null>(null);
  const [biometricSupport, setBiometricSupport] = useState<BiometricSupport>({
    available: false,
    label: 'Biometrics',
  });
  const [biometricKeySaved, setBiometricKeySaved] = useState(false);
  const clipboardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingClear = useRef<{ text: string; at: number } | null>(null);
  // Goes up on every lock, so a long import knows to stop.
  const lockCount = useRef(0);

  useEffect(() => {
    AsyncStorage.getItem(PREFS_STORAGE_KEY)
      .then((stored) => {
        if (!stored) return;
        try {
          setPreferences({ ...DEFAULT_PREFERENCES, ...JSON.parse(stored) });
        } catch {
          // ignore
        }
      })
      .catch(() => {});

    // Older versions saved every password here in plain text as a "backup".
    AsyncStorage.removeItem('passup_last_backup').catch(() => {});

    getBiometricSupport().then(setBiometricSupport);
    AsyncStorage.getItem(BIOMETRIC_SAVED_KEY)
      .then((stored) => setBiometricKeySaved(stored === '1'))
      .catch(() => {});

    vaultApi
      .getMasterKeyStatus()
      .then((data) => setHasMasterKey(Boolean(data.hasMasterKey)))
      .catch(() => setHasMasterKey(null));

    // Load encrypted metadata so dashboard shows the real list while locked
    setIsLoading(true);
    vaultApi
      .listEntries()
      .then((entries) => applyAndSyncLocalGroups(entries))
      .then((entries) => {
        setItems(entries);
        setError(null);
      })
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, []);

  const loadLockedPreview = useCallback(async () => {
    try {
      const entries = await vaultApi.listEntries();
      setItems(await applyAndSyncLocalGroups(entries));
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to load vault entries');
    }
  }, []);

  const lock = useCallback(() => {
    lockCount.current += 1;
    setIsUnlocked(false);
    setMasterKey(null);
    setAutoLockSecondsLeft(null);
    void loadLockedPreview();
  }, [loadLockedPreview, setAutoLockSecondsLeft]);

  const extendAutoLock = useCallback(() => {
    const seconds = autoLockToSeconds(preferences.autoLockMinutes);
    setAutoLockSecondsLeft(seconds);
  }, [preferences.autoLockMinutes, setAutoLockSecondsLeft]);

  const refreshEntries = useCallback(async () => {
    setIsLoading(true);
    try {
      const entries = await vaultApi.listEntries(masterKey || undefined);
      setItems(await applyAndSyncLocalGroups(entries));
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to load vault entries');
    } finally {
      setIsLoading(false);
    }
  }, [masterKey]);

  const markBiometricKeySaved = useCallback(async (saved: boolean) => {
    setBiometricKeySaved(saved);
    if (saved) {
      await AsyncStorage.setItem(BIOMETRIC_SAVED_KEY, '1');
    } else {
      await AsyncStorage.removeItem(BIOMETRIC_SAVED_KEY);
    }
  }, []);

  const forgetBiometricKey = useCallback(async () => {
    await clearBiometricMasterKey();
    await markBiometricKeySaved(false);
  }, [markBiometricKeySaved]);

  /** Stores the key for biometric unlock; a cancelled prompt just skips it. */
  const storeBiometricKey = useCallback(
    async (key: string) => {
      try {
        await saveBiometricMasterKey(key);
        await markBiometricKeySaved(true);
        return true;
      } catch {
        return false;
      }
    },
    [markBiometricKeySaved],
  );

  const unlock = useCallback(
    async (key: string) => {
      const trimmed = key.trim();
      if (!trimmed) {
        throw new Error('Enter your Master Key.');
      }
      setIsLoading(true);
      setError(null);
      try {
        const result = await vaultApi.checkMasterKey(trimmed);
        setMasterKey(trimmed);
        setIsUnlocked(true);
        setHasMasterKey(true);
        const entries = await vaultApi.listEntries(trimmed);
        setItems(await applyAndSyncLocalGroups(entries));
        const seconds = autoLockToSeconds(preferences.autoLockMinutes);
        setAutoLockSecondsLeft(seconds);
        if (result?.isNew) {
          setError(null);
        }
      } catch (err: any) {
        setIsUnlocked(false);
        setMasterKey(null);
        throw new Error(err?.message || 'Incorrect Master Key');
      } finally {
        setIsLoading(false);
      }

      // First typed unlock after enabling (or after the OS invalidated the
      // stored key) saves it for next time.
      if (
        preferences.biometricsEnabled &&
        biometricSupport.available &&
        !biometricKeySaved
      ) {
        void storeBiometricKey(trimmed);
      }
    },
    [
      preferences.autoLockMinutes,
      preferences.biometricsEnabled,
      biometricSupport.available,
      biometricKeySaved,
      storeBiometricKey,
      setAutoLockSecondsLeft,
    ],
  );

  const unlockWithBiometrics = useCallback(async () => {
    let key: string | null;
    try {
      key = await readBiometricMasterKey();
    } catch {
      throw new Error(`${biometricSupport.label} was cancelled or failed.`);
    }
    if (!key) {
      // Nothing stored, or the OS invalidated it after a biometric change
      await markBiometricKeySaved(false);
      throw new Error(
        `${biometricSupport.label} needs to be set up again. Enter your Master Key once.`,
      );
    }
    try {
      await unlock(key);
    } catch (err: any) {
      if (/incorrect master key/i.test(err?.message || '')) {
        // Master Key was changed elsewhere (e.g. recovery reset)
        await forgetBiometricKey();
        throw new Error(
          'Your saved Master Key is out of date. Enter your current Master Key.',
        );
      }
      throw err;
    }
  }, [biometricSupport.label, unlock, markBiometricKeySaved, forgetBiometricKey]);

  useEffect(() => {
    if (!isUnlocked || autoLockSecondsLeft === null) return;
    if (autoLockSecondsLeft <= 0) {
      lock();
      return;
    }
    const tick = () => {
      if (autoLockDeadline.current === null) return;
      setSecondsLeft(
        Math.max(Math.ceil((autoLockDeadline.current - Date.now()) / 1000), 0),
      );
    };
    const timer = setInterval(tick, 1000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [isUnlocked, autoLockSecondsLeft, lock]);

  const createItem = useCallback(
    async (input: CreateVaultItemInput) => {
      if (!masterKey) throw new Error('Unlock the vault first.');
      const created = await vaultApi.createEntry(input, masterKey);
      const requestedGroup = input.group?.trim();
      const finalItem = requestedGroup
        ? { ...created, group: created.group?.trim() || requestedGroup }
        : created;
      if (requestedGroup) {
        const localMap = await readLocalGroups();
        localMap[itemGroupKey(finalItem)] = requestedGroup;
        await writeLocalGroups(localMap);
      }
      setItems((prev) => [finalItem, ...prev]);
      extendAutoLock();
      return finalItem;
    },
    [masterKey, extendAutoLock],
  );

  const updateItem = useCallback(
    async (id: string, input: Partial<CreateVaultItemInput>) => {
      if (!masterKey) throw new Error('Unlock the vault first.');
      const updated = await vaultApi.updateEntry(id, input, masterKey);
      let finalItem = updated;
      if (input.group !== undefined) {
        const requestedGroup = input.group.trim();
        const localMap = await readLocalGroups();
        const key = itemGroupKey(updated);
        if (requestedGroup) {
          localMap[key] = requestedGroup;
          finalItem = { ...updated, group: updated.group?.trim() || requestedGroup };
        } else {
          delete localMap[key];
          finalItem = { ...updated, group: undefined };
        }
        await writeLocalGroups(localMap);
      } else {
        const [merged] = await applyAndSyncLocalGroups([updated]);
        finalItem = merged;
      }
      setItems((prev) => prev.map((item) => (item.id === id ? finalItem : item)));
      extendAutoLock();
      return finalItem;
    },
    [masterKey, extendAutoLock],
  );

  const deleteItem = useCallback(
    async (id: string) => {
      const target = items.find((item) => item.id === id);
      await vaultApi.deleteEntry(id);
      if (target) {
        const localMap = await readLocalGroups();
        delete localMap[itemGroupKey(target)];
        await writeLocalGroups(localMap);
      }
      setItems((prev) => prev.filter((item) => item.id !== id));
      extendAutoLock();
    },
    [items, extendAutoLock],
  );

  const toggleFavorite = useCallback(
    async (id: string) => {
      const item = items.find((i) => i.id === id);
      if (!item) return;
      await updateItem(id, { favorite: !item.favorite });
    },
    [items, updateItem],
  );

  const batchUpdateItemGroup = useCallback(
    async (targetIds: Set<string>, nextGroup: string) => {
      if (!masterKey) throw new Error('Unlock the vault first.');
      const normalized = nextGroup.trim();
      const targets = items.filter(
        (item) => targetIds.has(item.id) && (item.group?.trim() || '') !== normalized,
      );
      if (targets.length === 0) return;

      const updatedList = await Promise.all(
        targets.map((item) =>
          vaultApi.updateEntry(item.id, { group: normalized }, masterKey),
        ),
      );
      const localMap = await readLocalGroups();
      const updatedMap = new Map<string, VaultItem>();
      for (const entry of updatedList) {
        const key = itemGroupKey(entry);
        if (normalized) {
          localMap[key] = normalized;
          updatedMap.set(entry.id, {
            ...entry,
            group: entry.group?.trim() || normalized,
          });
        } else {
          delete localMap[key];
          updatedMap.set(entry.id, { ...entry, group: undefined });
        }
      }
      await writeLocalGroups(localMap);
      setItems((prev) => prev.map((item) => updatedMap.get(item.id) ?? item));
      extendAutoLock();
    },
    [items, masterKey, extendAutoLock],
  );

  const assignGroup = useCallback(
    async (itemIds: string[], groupName: string) => {
      await batchUpdateItemGroup(new Set(itemIds), groupName);
    },
    [batchUpdateItemGroup],
  );

  const renameGroup = useCallback(
    async (oldName: string, newName: string) => {
      const from = parseGroupPath(oldName);
      const to = parseGroupPath(newName);
      if (!from.fullPath || !to.fullPath) {
        throw new Error('Group name cannot be empty.');
      }
      if (from.fullPath === to.fullPath) return;

      if (!from.subGroup && !to.subGroup) {
        // Rename parent group + preserve any existing subgroups underneath it
        if (!masterKey) throw new Error('Unlock the vault first.');
        const matching = items.filter(
          (item) => parseGroupPath(item.group).group === from.group,
        );
        if (matching.length === 0) return;

        const updatedList = await Promise.all(
          matching.map((item) => {
            const parsed = parseGroupPath(item.group);
            const nextPath = formatGroupPath(to.group, parsed.subGroup);
            return vaultApi.updateEntry(item.id, { group: nextPath }, masterKey);
          }),
        );
        const localMap = await readLocalGroups();
        const updatedMap = new Map<string, VaultItem>();
        for (const entry of updatedList) {
          const orig = matching.find((m) => m.id === entry.id);
          const parsed = parseGroupPath(orig?.group);
          const nextPath = formatGroupPath(to.group, parsed.subGroup);
          localMap[itemGroupKey(entry)] = nextPath;
          updatedMap.set(entry.id, {
            ...entry,
            group: entry.group?.trim() || nextPath,
          });
        }
        await writeLocalGroups(localMap);
        setItems((prev) => prev.map((item) => updatedMap.get(item.id) ?? item));
        extendAutoLock();
        return;
      }

      const targetIds = new Set(
        items
          .filter((item) => parseGroupPath(item.group).fullPath === from.fullPath)
          .map((item) => item.id),
      );
      await batchUpdateItemGroup(targetIds, to.fullPath);
    },
    [items, masterKey, batchUpdateItemGroup, extendAutoLock],
  );

  const removeGroup = useCallback(
    async (groupName: string) => {
      const target = parseGroupPath(groupName);
      if (!target.fullPath) return;

      if (!target.subGroup) {
        // Removing a parent group clears it (and any subgroups under it)
        const targetIds = new Set(
          items
            .filter((item) => parseGroupPath(item.group).group === target.group)
            .map((item) => item.id),
        );
        await batchUpdateItemGroup(targetIds, '');
        return;
      }

      // Removing a subgroup moves its items back to the parent group
      const targetIds = new Set(
        items
          .filter(
            (item) => parseGroupPath(item.group).fullPath === target.fullPath,
          )
          .map((item) => item.id),
      );
      await batchUpdateItemGroup(targetIds, target.group);
    },
    [items, batchUpdateItemGroup],
  );

  /**
   * Empties the clipboard once its time is up. Timers pause in the background,
   * so this also runs when the app comes back.
   */
  const clearClipboardIfDue = useCallback(async () => {
    const pending = pendingClear.current;
    if (!pending || Date.now() < pending.at) return;
    try {
      // Only the front app can read the clipboard. There, leave alone anything
      // the user copied afterwards.
      if (AppState.currentState === 'active') {
        // An empty read can just mean the window has no focus yet, so only
        // different text counts as a newer copy.
        const current = await Clipboard.getStringAsync();
        if (current && current !== pending.text) {
          pendingClear.current = null;
          return;
        }
      }
      await Clipboard.setStringAsync('');
      // From the background the write may be ignored: check again on return.
      if (AppState.currentState === 'active') pendingClear.current = null;
    } catch {
      // Tried again the next time the app comes forward.
    }
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void clearClipboardIfDue();
    });
    return () => subscription.remove();
  }, [clearClipboardIfDue]);

  const copyText = useCallback(
    async (text: string, _label?: string) => {
      await Clipboard.setStringAsync(text);
      if (clipboardTimer.current) clearTimeout(clipboardTimer.current);
      const clearAfter = preferences.clipboardClearSeconds;
      pendingClear.current =
        clearAfter > 0 ? { text, at: Date.now() + clearAfter * 1000 } : null;
      if (clearAfter > 0) {
        clipboardTimer.current = setTimeout(
          () => void clearClipboardIfDue(),
          clearAfter * 1000,
        );
      }
      extendAutoLock();
    },
    [preferences.clipboardClearSeconds, extendAutoLock, clearClipboardIfDue],
  );

  const getLockCount = useCallback(() => lockCount.current, []);

  const importLogins = useCallback(
    async (logins: ImportedLogin[], session: number) => {
      if (!masterKey || lockCount.current !== session) {
        throw new Error('The vault locked. Unlock it and import again.');
      }
      let added = 0;
      let failed = 0;
      for (const login of logins) {
        if (lockCount.current !== session) break;
        try {
          await vaultApi.createEntry(
            { ...login, category: 'login', group: 'Imported' },
            masterKey,
          );
          added += 1;
        } catch {
          failed += 1;
        }
        extendAutoLock();
      }
      // A locked vault must not get decrypted entries back.
      const key = lockCount.current === session ? masterKey : undefined;
      const entries = await vaultApi.listEntries(key);
      setItems(await applyAndSyncLocalGroups(entries));
      return { added, failed };
    },
    [masterKey, extendAutoLock],
  );

  const changeMasterKey = useCallback(
    async (currentKey: string, newKey: string) => {
      await vaultApi.updateMasterKey(currentKey, newKey);
      if (biometricKeySaved) {
        const updated = await storeBiometricKey(newKey);
        if (!updated) await forgetBiometricKey();
      }
      if (isUnlocked) {
        setMasterKey(newKey);
        const entries = await vaultApi.listEntries(newKey);
        setItems(await applyAndSyncLocalGroups(entries));
      }
      return true;
    },
    [isUnlocked, biometricKeySaved, storeBiometricKey, forgetBiometricKey],
  );

  const updatePreferences = useCallback(async (prefs: VaultPreferences) => {
    setPreferences(prefs);
    await AsyncStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    if (isUnlocked) {
      setAutoLockSecondsLeft(autoLockToSeconds(prefs.autoLockMinutes));
    }
  }, [isUnlocked, setAutoLockSecondsLeft]);

  const setBiometricsEnabled = useCallback(
    async (enabled: boolean) => {
      if (!enabled) {
        await forgetBiometricKey();
        await updatePreferences({ ...preferences, biometricsEnabled: false });
        return;
      }
      if (!biometricSupport.available) {
        throw new Error(
          'Biometric unlock is not available. Set up a fingerprint or Face ID in your device settings first.',
        );
      }
      if (masterKey) {
        const saved = await storeBiometricKey(masterKey);
        if (!saved) {
          throw new Error(`${biometricSupport.label} setup was cancelled.`);
        }
      }
      // While locked, the key is saved on the next typed unlock instead
      await updatePreferences({ ...preferences, biometricsEnabled: true });
    },
    [
      preferences,
      masterKey,
      biometricSupport,
      storeBiometricKey,
      forgetBiometricKey,
      updatePreferences,
    ],
  );

  const canUseBiometricUnlock =
    preferences.biometricsEnabled &&
    biometricSupport.available &&
    biometricKeySaved;

  const {
    parentGroups: groups,
    subGroupsByParent,
    allGroupPaths,
  } = useMemo(() => getGroupHierarchy(items), [items]);

  const securityIssues = useMemo(
    () => (isUnlocked ? analyzeSecurity(items) : []),
    [items, isUnlocked],
  );

  const value = useMemo<VaultContextValue>(
    () => ({
      items,
      groups,
      subGroupsByParent,
      allGroupPaths,
      isUnlocked,
      isLoading,
      hasMasterKey,
      masterKey,
      autoLockSecondsLeft,
      preferences,
      securityIssues,
      error,
      biometricSupport,
      canUseBiometricUnlock,
      unlock,
      unlockWithBiometrics,
      setBiometricsEnabled,
      forgetBiometricKey,
      lock,
      extendAutoLock,
      refreshEntries,
      createItem,
      updateItem,
      deleteItem,
      getLockCount,
      importLogins,
      toggleFavorite,
      assignGroup,
      renameGroup,
      removeGroup,
      copyText,
      changeMasterKey,
      updatePreferences,
      clearError: () => setError(null),
    }),
    [
      items,
      groups,
      subGroupsByParent,
      allGroupPaths,
      isUnlocked,
      isLoading,
      hasMasterKey,
      masterKey,
      autoLockSecondsLeft,
      preferences,
      securityIssues,
      error,
      biometricSupport,
      canUseBiometricUnlock,
      unlock,
      unlockWithBiometrics,
      setBiometricsEnabled,
      forgetBiometricKey,
      lock,
      extendAutoLock,
      refreshEntries,
      createItem,
      updateItem,
      deleteItem,
      getLockCount,
      importLogins,
      toggleFavorite,
      assignGroup,
      renameGroup,
      removeGroup,
      copyText,
      changeMasterKey,
      updatePreferences,
    ],
  );

  return (
    <VaultContext.Provider value={value}>{children}</VaultContext.Provider>
  );
}

export function useVault() {
  const ctx = useContext(VaultContext);
  if (!ctx) {
    throw new Error('useVault must be used within VaultProvider');
  }
  return ctx;
}
