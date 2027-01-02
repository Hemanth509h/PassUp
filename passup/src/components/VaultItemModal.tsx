import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  FileText,
  Folder,
  FolderPlus,
  Globe,
  Key,
  RefreshCw,
  Star,
  Trash2,
  X,
} from 'lucide-react-native';
import { getRandomValues } from 'expo-crypto';

import type { CreateVaultItemInput, ItemCategory, VaultItem } from '../app/types';
import { colors, radii, spacing } from '../theme';
import { formatGroupPath, parseGroupPath } from '../utils/groups';
import {
  DEFAULT_PASSWORD_OPTIONS,
  PASSWORD_LENGTHS,
  generatePassword,
  type PasswordOptions,
} from '../utils/password';

export type VaultItemModalMode = 'view' | 'edit' | 'create';

type Props = {
  visible: boolean;
  mode?: VaultItemModalMode;
  initialItem?: VaultItem | null;
  existingGroups?: string[];
  subGroupsByParent?: Record<string, string[]>;
  defaultGroup?: string;
  onClose: () => void;
  onSubmit: (input: CreateVaultItemInput) => Promise<void>;
  onDelete?: (item: VaultItem) => Promise<void>;
  onCopy?: (text: string, label: string) => Promise<void> | void;
};

const CATEGORIES: { id: ItemCategory; label: string }[] = [
  { id: 'login', label: 'Login' },
  { id: 'card', label: 'Card' },
  { id: 'api_key', label: 'API Key' },
  { id: 'note', label: 'Note' },
];

const STARTER_GROUPS = ['Personal', 'Work', 'Finance', 'Social', 'Shopping', 'Developer'];

const emptyForm = {
  title: '',
  category: 'login' as ItemCategory,
  username: '',
  email: '',
  password: '',
  group: '',
  subGroup: '',
  url: '',
  notes: '',
  favorite: false,
  cardNumber: '',
  cardholderName: '',
  expiryDate: '',
  cvv: '',
};

function evaluateStrength(password: string): {
  label: 'Weak' | 'Medium' | 'Strong';
  color: string;
  ratio: number;
} {
  if (!password) return { label: 'Weak', color: colors.danger, ratio: 0 };
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;

  if (score <= 2) return { label: 'Weak', color: colors.danger, ratio: 0.33 };
  if (score <= 4) return { label: 'Medium', color: colors.warning, ratio: 0.66 };
  return { label: 'Strong', color: colors.success, ratio: 1 };
}

function GeneratorChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[styles.generatorChip, active && styles.generatorChipActive]}
      onPress={onPress}
    >
      <Text style={styles.generateBtnText}>{label}</Text>
    </Pressable>
  );
}

function renderCategoryIcon(category: ItemCategory) {
  switch (category) {
    case 'card':
      return <CreditCard size={18} color="#38bdf8" />;
    case 'api_key':
      return <Key size={18} color="#818cf8" />;
    case 'note':
      return <FileText size={18} color="#2dd4bf" />;
    default:
      return <Globe size={18} color={colors.accent} />;
  }
}

function formatEntryDate(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function VaultItemModal({
  visible,
  mode = 'create',
  initialItem,
  existingGroups = [],
  subGroupsByParent = {},
  defaultGroup,
  onClose,
  onSubmit,
  onDelete,
  onCopy,
}: Props) {
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [activeMode, setActiveMode] = useState<VaultItemModalMode>(mode);
  const [showSecrets, setShowSecrets] = useState(false);
  const [showEditSecret, setShowEditSecret] = useState(false);
  const [passwordOptions, setPasswordOptions] = useState<PasswordOptions>(
    DEFAULT_PASSWORD_OPTIONS,
  );
  const [groupDropdownOpen, setGroupDropdownOpen] = useState(false);
  const [creatingCustomGroup, setCreatingCustomGroup] = useState(false);
  const [subGroupDropdownOpen, setSubGroupDropdownOpen] = useState(false);
  const [creatingCustomSubGroup, setCreatingCustomSubGroup] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setActiveMode(initialItem ? mode : 'create');
    setConfirmingDelete(false);
    setDeleting(false);
    setShowSecrets(false);
    setShowEditSecret(false);
    setGroupDropdownOpen(false);
    setCreatingCustomGroup(false);
    setSubGroupDropdownOpen(false);
    setCreatingCustomSubGroup(false);
    setCopiedKey(null);
    generated.current = '';
    if (initialItem) {
      const parsed = parseGroupPath(initialItem.group);
      setForm({
        title: initialItem.title || '',
        category: initialItem.category || 'login',
        username: initialItem.username || '',
        email: initialItem.email || '',
        password: initialItem.password || '',
        group: parsed.group,
        subGroup: parsed.subGroup,
        url: initialItem.url || '',
        notes: initialItem.notes || '',
        favorite: Boolean(initialItem.favorite),
        cardNumber: initialItem.cardDetails?.cardNumber || '',
        cardholderName: initialItem.cardDetails?.cardholderName || '',
        expiryDate: initialItem.cardDetails?.expiryDate || '',
        cvv: initialItem.cardDetails?.cvv || '',
      });
    } else {
      const parsedDefault = parseGroupPath(defaultGroup);
      setForm({
        ...emptyForm,
        group: parsedDefault.group,
        subGroup: parsedDefault.subGroup,
      });
    }
    setError(null);
  }, [visible, initialItem, mode, defaultGroup]);

  const update = <K extends keyof typeof emptyForm>(
    key: K,
    value: (typeof emptyForm)[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  // The password last generated while this form was open.
  const generated = useRef('');

  const generate = (options: PasswordOptions) => {
    setPasswordOptions(options);
    generated.current = generatePassword(options, getRandomValues);
    update('password', generated.current);
    setShowEditSecret(true);
  };

  /** A chip must never replace a saved or typed password. */
  const changeOptions = (options: PasswordOptions) => {
    if (!form.password || form.password === generated.current) {
      generate(options);
    } else {
      setPasswordOptions(options);
    }
  };

  const handleCopy = async (text: string, label: string, key: string) => {
    if (!text || !onCopy) return;
    try {
      await onCopy(text, label);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Parent surfaces copy errors when needed.
    }
  };

  const handleSubmit = async () => {
    setError(null);
    if (!form.title.trim()) {
      setError('Title is required.');
      return;
    }

    // When editing, send '' for a cleared field: the server leaves missing
    // fields as they were.
    const empty = initialItem ? '' : undefined;
    const input: CreateVaultItemInput = {
      title: form.title.trim(),
      category: form.category,
      username: form.username.trim() || empty,
      email: form.email.trim() || empty,
      password: form.password || undefined,
      group: formatGroupPath(form.group, form.subGroup),
      url: form.url.trim() || empty,
      notes: form.notes.trim() || empty,
      favorite: form.favorite,
    };

    if (form.category === 'card') {
      input.cardDetails = {
        cardNumber: form.cardNumber.trim(),
        cardholderName: form.cardholderName.trim(),
        expiryDate: form.expiryDate.trim(),
        cvv: form.cvv.trim(),
      };
    }

    setSubmitting(true);
    try {
      await onSubmit(input);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save item.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!initialItem || !onDelete) return;
    setError(null);
    setDeleting(true);
    try {
      await onDelete(initialItem);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete entry.');
      setConfirmingDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  const isView = activeMode === 'view' && !!initialItem;
  const dropdownGroups = [
    ...existingGroups,
    ...STARTER_GROUPS.filter((g) => !existingGroups.includes(g)),
  ];
  const activeParent = form.group.trim();
  const availableSubGroups = activeParent
    ? subGroupsByParent[activeParent] || []
    : [];
  const title = isView
    ? form.title || 'Vault Entry'
    : initialItem
      ? 'Edit Entry'
      : 'New Vault Entry';
  const strength = evaluateStrength(form.password);
  const updatedLabel = formatEntryDate(
    initialItem?.updatedAt || initialItem?.createdAt,
  );

  const renderViewField = (
    label: string,
    value: string,
    opts?: {
      secret?: boolean;
      mono?: boolean;
      copyKey?: string;
      copyLabel?: string;
      badge?: { text: string; color: string };
    },
  ) => {
    if (!value) return null;
    const display =
      opts?.secret && !showSecrets
        ? '•'.repeat(Math.min(Math.max(value.length, 8), 16))
        : value;
    return (
      <View style={styles.viewField} key={label}>
        <View style={styles.viewFieldLabelRow}>
          <Text style={styles.label}>{label}</Text>
          {opts?.badge ? (
            <View
              style={[
                styles.strengthPill,
                { borderColor: opts.badge.color },
              ]}
            >
              <Text style={[styles.strengthPillText, { color: opts.badge.color }]}>
                {opts.badge.text}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.viewValueRow}>
          <Text
            style={[
              styles.viewValue,
              (opts?.mono || (opts?.secret && showSecrets)) && styles.monoText,
            ]}
            selectable
          >
            {display}
          </Text>
          {opts?.secret ? (
            <Pressable
              style={styles.iconAction}
              onPress={() => setShowSecrets((v) => !v)}
              hitSlop={6}
            >
              {showSecrets ? (
                <EyeOff size={15} color={colors.textMuted} />
              ) : (
                <Eye size={15} color={colors.textMuted} />
              )}
            </Pressable>
          ) : null}
          {opts?.copyKey && onCopy ? (
            <Pressable
              style={[
                styles.iconAction,
                copiedKey === opts.copyKey && styles.iconActionCopied,
              ]}
              onPress={() =>
                handleCopy(value, opts.copyLabel || label, opts.copyKey!)
              }
              hitSlop={6}
            >
              {copiedKey === opts.copyKey ? (
                <Check size={14} color={colors.success} />
              ) : (
                <Copy size={14} color={colors.accent} />
              )}
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView style={styles.overlay} behavior="padding">
        <View style={styles.modal}>
          <View style={styles.header}>
            {isView ? (
              <View style={styles.entryIconBox}>
                {renderCategoryIcon(form.category)}
              </View>
            ) : null}
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            {!isView ? (
              <Pressable
                style={[
                  styles.favoriteToggleBtn,
                  form.favorite && styles.favoriteToggleActive,
                ]}
                onPress={() => update('favorite', !form.favorite)}
                hitSlop={6}
              >
                <Star
                  size={15}
                  color={form.favorite ? colors.warning : colors.textMuted}
                  fill={form.favorite ? colors.warning : 'transparent'}
                />
              </Pressable>
            ) : null}
            {initialItem && onDelete ? (
              <Pressable
                style={[
                  styles.deleteHeaderBtn,
                  confirmingDelete && styles.deleteHeaderBtnActive,
                ]}
                onPress={() => setConfirmingDelete((v) => !v)}
                disabled={submitting || deleting}
                hitSlop={6}
              >
                <Trash2 size={15} color={colors.danger} />
              </Pressable>
            ) : null}
            <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}>
              <X size={18} color={colors.textMuted} />
            </Pressable>
          </View>

          {confirmingDelete && initialItem ? (
            <View style={styles.deleteConfirmBar}>
              <Text style={styles.deleteConfirmText} numberOfLines={2}>
                Delete &ldquo;{initialItem.title}&rdquo; permanently?
              </Text>
              <View style={styles.deleteConfirmActions}>
                <Pressable
                  style={styles.confirmCancelBtn}
                  onPress={() => setConfirmingDelete(false)}
                  disabled={deleting}
                >
                  <Text style={styles.confirmCancelText}>Keep</Text>
                </Pressable>
                <Pressable
                  style={styles.confirmDeleteBtn}
                  onPress={handleConfirmDelete}
                  disabled={deleting}
                >
                  {deleting ? (
                    <ActivityIndicator size="small" color={colors.text} />
                  ) : (
                    <Text style={styles.confirmDeleteText}>Delete</Text>
                  )}
                </Pressable>
              </View>
            </View>
          ) : null}

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
          >
            {error ? (
              <View style={styles.errorBox}>
                <AlertTriangle size={14} color={colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {isView ? (
              <>
                <View style={styles.metaBadgeRow}>
                  <View style={styles.viewBadge}>
                    <Text style={styles.viewBadgeText}>
                      {CATEGORIES.find((c) => c.id === form.category)?.label ||
                        form.category}
                    </Text>
                  </View>
                  {form.group.trim() ? (
                    <View style={styles.groupBadge}>
                      <Folder size={12} color={colors.accent} />
                      <Text style={styles.groupBadgeText}>
                        {form.subGroup.trim()
                          ? `${form.group.trim()} › ${form.subGroup.trim()}`
                          : form.group.trim()}
                      </Text>
                    </View>
                  ) : null}
                  {form.favorite ? (
                    <View style={styles.starBadge}>
                      <Star
                        size={11}
                        color={colors.warning}
                        fill={colors.warning}
                      />
                      <Text style={styles.starBadgeText}>Starred</Text>
                    </View>
                  ) : null}
                </View>

                {renderViewField('Username', form.username, {
                  copyKey: 'username',
                  copyLabel: 'Username',
                })}
                {renderViewField('Email', form.email, {
                  copyKey: 'email',
                  copyLabel: 'Email',
                })}
                {renderViewField(
                  form.category === 'api_key' ? 'API Key / Secret' : 'Password',
                  form.password,
                  {
                    secret: true,
                    mono: true,
                    copyKey: 'password',
                    copyLabel:
                      form.category === 'api_key' ? 'API Key' : 'Password',
                    badge:
                      form.category === 'login' && form.password
                        ? { text: strength.label, color: strength.color }
                        : undefined,
                  },
                )}
                {renderViewField('URL', form.url, {
                  copyKey: 'url',
                  copyLabel: 'URL',
                })}
                {renderViewField('Card number', form.cardNumber, {
                  secret: true,
                  mono: true,
                  copyKey: 'cardNumber',
                  copyLabel: 'Card Number',
                })}
                {renderViewField('Cardholder name', form.cardholderName)}
                {renderViewField('Expiry', form.expiryDate)}
                {renderViewField('CVV', form.cvv, { secret: true, mono: true })}
                {renderViewField(
                  form.category === 'note' ? 'Secure note' : 'Notes',
                  form.notes,
                  {
                    copyKey: form.category === 'note' ? 'notes' : undefined,
                    copyLabel: 'Secure note',
                  },
                )}

                {updatedLabel ? (
                  <Text style={styles.metaTimestamp}>
                    Saved · {updatedLabel}
                  </Text>
                ) : null}
              </>
            ) : (
              <>
                <View style={styles.categoryRow}>
                  {CATEGORIES.map((cat) => {
                    const active = form.category === cat.id;
                    return (
                      <Pressable
                        key={cat.id}
                        style={[
                          styles.categoryChip,
                          active && styles.categoryChipActive,
                        ]}
                        onPress={() => update('category', cat.id)}
                      >
                        <Text
                          style={[
                            styles.categoryText,
                            active && styles.categoryTextActive,
                          ]}
                        >
                          {cat.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={styles.label}>Title</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. GitHub, HDFC Bank"
                  placeholderTextColor={colors.textDim}
                  value={form.title}
                  onChangeText={(v) => update('title', v)}
                />

                <Text style={styles.label}>Group (optional)</Text>
                <Pressable
                  style={[
                    styles.dropdownTrigger,
                    groupDropdownOpen && styles.dropdownTriggerOpen,
                  ]}
                  onPress={() => setGroupDropdownOpen((v) => !v)}
                >
                  <Folder
                    size={15}
                    color={form.group.trim() ? colors.accent : colors.textDim}
                  />
                  <Text
                    style={[
                      styles.dropdownTriggerText,
                      !form.group.trim() && styles.dropdownPlaceholder,
                    ]}
                    numberOfLines={1}
                  >
                    {form.group.trim() || 'Select a group'}
                  </Text>
                  {groupDropdownOpen ? (
                    <ChevronUp size={16} color={colors.accent} />
                  ) : (
                    <ChevronDown size={16} color={colors.textMuted} />
                  )}
                </Pressable>

                {groupDropdownOpen ? (
                  <View style={styles.dropdownMenu}>
                    <Pressable
                      style={[
                        styles.dropdownOption,
                        !form.group.trim() &&
                          !creatingCustomGroup &&
                          styles.dropdownOptionActive,
                      ]}
                      onPress={() => {
                        update('group', '');
                        update('subGroup', '');
                        setCreatingCustomGroup(false);
                        setCreatingCustomSubGroup(false);
                        setGroupDropdownOpen(false);
                        setSubGroupDropdownOpen(false);
                      }}
                    >
                      <Text style={styles.dropdownOptionText}>
                        No group (Ungrouped)
                      </Text>
                      {!form.group.trim() && !creatingCustomGroup ? (
                        <Check size={14} color={colors.accent} />
                      ) : null}
                    </Pressable>

                    {dropdownGroups.map((groupName) => {
                      const active = form.group.trim() === groupName;
                      return (
                        <Pressable
                          key={groupName}
                          style={[
                            styles.dropdownOption,
                            active && styles.dropdownOptionActive,
                          ]}
                          onPress={() => {
                            if (form.group.trim() !== groupName) {
                              update('subGroup', '');
                              setCreatingCustomSubGroup(false);
                            }
                            update('group', groupName);
                            setCreatingCustomGroup(false);
                            setGroupDropdownOpen(false);
                          }}
                        >
                          <View style={styles.dropdownOptionLeft}>
                            <Folder size={13} color={colors.accent} />
                            <Text style={styles.dropdownOptionText}>
                              {groupName}
                            </Text>
                          </View>
                          {active ? (
                            <Check size={14} color={colors.accent} />
                          ) : null}
                        </Pressable>
                      );
                    })}

                    <Pressable
                      style={[
                        styles.dropdownOption,
                        styles.dropdownOptionCreate,
                      ]}
                      onPress={() => {
                        setCreatingCustomGroup(true);
                        setGroupDropdownOpen(false);
                      }}
                    >
                      <View style={styles.dropdownOptionLeft}>
                        <FolderPlus size={13} color={colors.accent} />
                        <Text style={styles.dropdownCreateText}>
                          Create new group…
                        </Text>
                      </View>
                    </Pressable>
                  </View>
                ) : null}

                {creatingCustomGroup ||
                (form.group.trim() !== '' &&
                  !dropdownGroups.includes(form.group.trim())) ? (
                  <TextInput
                    style={styles.input}
                    placeholder="New group name (e.g. Work, Finance)"
                    placeholderTextColor={colors.textDim}
                    value={form.group}
                    onChangeText={(v) => update('group', v)}
                    maxLength={40}
                  />
                ) : null}

                {activeParent ? (
                  <>
                    <Text style={styles.label}>Sub group (optional)</Text>
                    <Pressable
                      style={[
                        styles.dropdownTrigger,
                        subGroupDropdownOpen && styles.dropdownTriggerOpen,
                      ]}
                      onPress={() => setSubGroupDropdownOpen((v) => !v)}
                    >
                      <Folder
                        size={15}
                        color={
                          form.subGroup.trim() ? colors.accent : colors.textDim
                        }
                      />
                      <Text
                        style={[
                          styles.dropdownTriggerText,
                          !form.subGroup.trim() && styles.dropdownPlaceholder,
                        ]}
                        numberOfLines={1}
                      >
                        {form.subGroup.trim() || 'Select a sub group'}
                      </Text>
                      {subGroupDropdownOpen ? (
                        <ChevronUp size={16} color={colors.accent} />
                      ) : (
                        <ChevronDown size={16} color={colors.textMuted} />
                      )}
                    </Pressable>

                    {subGroupDropdownOpen ? (
                      <View style={styles.dropdownMenu}>
                        <Pressable
                          style={[
                            styles.dropdownOption,
                            !form.subGroup.trim() &&
                              !creatingCustomSubGroup &&
                              styles.dropdownOptionActive,
                          ]}
                          onPress={() => {
                            update('subGroup', '');
                            setCreatingCustomSubGroup(false);
                            setSubGroupDropdownOpen(false);
                          }}
                        >
                          <Text style={styles.dropdownOptionText}>
                            No sub group (Top level)
                          </Text>
                          {!form.subGroup.trim() && !creatingCustomSubGroup ? (
                            <Check size={14} color={colors.accent} />
                          ) : null}
                        </Pressable>

                        {availableSubGroups.map((subName) => {
                          const active = form.subGroup.trim() === subName;
                          return (
                            <Pressable
                              key={subName}
                              style={[
                                styles.dropdownOption,
                                active && styles.dropdownOptionActive,
                              ]}
                              onPress={() => {
                                update('subGroup', subName);
                                setCreatingCustomSubGroup(false);
                                setSubGroupDropdownOpen(false);
                              }}
                            >
                              <View style={styles.dropdownOptionLeft}>
                                <Folder size={13} color={colors.accent} />
                                <Text style={styles.dropdownOptionText}>
                                  {subName}
                                </Text>
                              </View>
                              {active ? (
                                <Check size={14} color={colors.accent} />
                              ) : null}
                            </Pressable>
                          );
                        })}

                        <Pressable
                          style={[
                            styles.dropdownOption,
                            styles.dropdownOptionCreate,
                          ]}
                          onPress={() => {
                            setCreatingCustomSubGroup(true);
                            setSubGroupDropdownOpen(false);
                          }}
                        >
                          <View style={styles.dropdownOptionLeft}>
                            <FolderPlus size={13} color={colors.accent} />
                            <Text style={styles.dropdownCreateText}>
                              Create new sub group…
                            </Text>
                          </View>
                        </Pressable>
                      </View>
                    ) : null}

                    {creatingCustomSubGroup ||
                    (form.subGroup.trim() !== '' &&
                      !availableSubGroups.includes(form.subGroup.trim())) ? (
                      <TextInput
                        style={styles.input}
                        placeholder="Sub group name (e.g. Cloud, Banking)"
                        placeholderTextColor={colors.textDim}
                        value={form.subGroup}
                        onChangeText={(v) => update('subGroup', v)}
                        maxLength={40}
                      />
                    ) : null}
                  </>
                ) : null}

                {(form.category === 'login' || form.category === 'api_key') && (
                  <>
                    <Text style={styles.label}>Username</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="Username"
                      placeholderTextColor={colors.textDim}
                      autoCapitalize="none"
                      value={form.username}
                      onChangeText={(v) => update('username', v)}
                    />
                    <Text style={styles.label}>Email (optional)</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="email@example.com"
                      placeholderTextColor={colors.textDim}
                      autoCapitalize="none"
                      keyboardType="email-address"
                      value={form.email}
                      onChangeText={(v) => update('email', v)}
                    />

                    <View style={styles.passwordLabelRow}>
                      <Text style={styles.label}>
                        {form.category === 'api_key'
                          ? 'API Key / Secret'
                          : 'Password'}
                      </Text>
                      {form.category === 'login' ? (
                        <Pressable
                          style={styles.generateBtn}
                          onPress={() => generate(passwordOptions)}
                        >
                          <RefreshCw size={11} color={colors.accent} />
                          <Text style={styles.generateBtnText}>Generate</Text>
                        </Pressable>
                      ) : null}
                    </View>
                    <View style={styles.secretInputRow}>
                      <TextInput
                        style={styles.secretInput}
                        placeholder={
                          form.category === 'api_key'
                            ? 'Secret value'
                            : 'Password'
                        }
                        placeholderTextColor={colors.textDim}
                        secureTextEntry={!showEditSecret}
                        autoCapitalize="none"
                        value={form.password}
                        onChangeText={(v) => update('password', v)}
                      />
                      <Pressable
                        style={styles.eyeAction}
                        onPress={() => setShowEditSecret((v) => !v)}
                        hitSlop={6}
                      >
                        {showEditSecret ? (
                          <EyeOff size={16} color={colors.textMuted} />
                        ) : (
                          <Eye size={16} color={colors.textMuted} />
                        )}
                      </Pressable>
                    </View>

                    {form.category === 'login' ? (
                      <View style={styles.generatorRow}>
                        {PASSWORD_LENGTHS.map((length) => (
                          <GeneratorChip
                            key={length}
                            label={String(length)}
                            active={passwordOptions.length === length}
                            onPress={() =>
                              changeOptions({ ...passwordOptions, length })
                            }
                          />
                        ))}
                        <GeneratorChip
                          label="123"
                          active={passwordOptions.digits}
                          onPress={() =>
                            changeOptions({
                              ...passwordOptions,
                              digits: !passwordOptions.digits,
                            })
                          }
                        />
                        <GeneratorChip
                          label="#$&"
                          active={passwordOptions.symbols}
                          onPress={() =>
                            changeOptions({
                              ...passwordOptions,
                              symbols: !passwordOptions.symbols,
                            })
                          }
                        />
                      </View>
                    ) : null}

                    {form.category === 'login' && form.password.length > 0 ? (
                      <View style={styles.strengthMeterWrap}>
                        <View style={styles.strengthTrack}>
                          <View
                            style={[
                              styles.strengthFill,
                              {
                                width: `${Math.round(strength.ratio * 100)}%`,
                                backgroundColor: strength.color,
                              },
                            ]}
                          />
                        </View>
                        <Text
                          style={[
                            styles.strengthLabel,
                            { color: strength.color },
                          ]}
                        >
                          {strength.label}
                        </Text>
                      </View>
                    ) : null}

                    <Text style={styles.label}>URL (optional)</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="https://"
                      placeholderTextColor={colors.textDim}
                      autoCapitalize="none"
                      value={form.url}
                      onChangeText={(v) => update('url', v)}
                    />
                  </>
                )}

                {form.category === 'card' && (
                  <>
                    <Text style={styles.label}>Card number</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="•••• •••• •••• ••••"
                      placeholderTextColor={colors.textDim}
                      keyboardType="number-pad"
                      value={form.cardNumber}
                      onChangeText={(v) => update('cardNumber', v)}
                    />
                    <Text style={styles.label}>Cardholder name</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="Name on card"
                      placeholderTextColor={colors.textDim}
                      value={form.cardholderName}
                      onChangeText={(v) => update('cardholderName', v)}
                    />
                    <View style={styles.twoColRow}>
                      <View style={styles.twoColItem}>
                        <Text style={styles.label}>Expiry</Text>
                        <TextInput
                          style={styles.input}
                          placeholder="MM/YY"
                          placeholderTextColor={colors.textDim}
                          value={form.expiryDate}
                          onChangeText={(v) => update('expiryDate', v)}
                        />
                      </View>
                      <View style={styles.twoColItem}>
                        <Text style={styles.label}>CVV</Text>
                        <View style={styles.secretInputRow}>
                          <TextInput
                            style={styles.secretInput}
                            placeholder="•••"
                            placeholderTextColor={colors.textDim}
                            secureTextEntry={!showEditSecret}
                            keyboardType="number-pad"
                            value={form.cvv}
                            onChangeText={(v) => update('cvv', v)}
                          />
                          <Pressable
                            style={styles.eyeAction}
                            onPress={() => setShowEditSecret((v) => !v)}
                          >
                            {showEditSecret ? (
                              <EyeOff size={15} color={colors.textMuted} />
                            ) : (
                              <Eye size={15} color={colors.textMuted} />
                            )}
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  </>
                )}

                <Text style={styles.label}>
                  {form.category === 'note'
                    ? 'Secure note'
                    : 'Notes (optional)'}
                </Text>
                <TextInput
                  style={[styles.input, styles.notesInput]}
                  placeholder={
                    form.category === 'note'
                      ? 'Write your secure note…'
                      : 'Extra notes…'
                  }
                  placeholderTextColor={colors.textDim}
                  multiline
                  textAlignVertical="top"
                  value={form.notes}
                  onChangeText={(v) => update('notes', v)}
                />
              </>
            )}
          </ScrollView>

          <View style={styles.actions}>
            {isView ? (
              <>
                <Pressable style={styles.cancelBtn} onPress={onClose}>
                  <Text style={styles.cancelText}>Close</Text>
                </Pressable>
                <Pressable
                  style={styles.saveBtn}
                  onPress={() => setActiveMode('edit')}
                >
                  <Text style={styles.saveText}>Edit Entry</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Pressable style={styles.cancelBtn} onPress={onClose}>
                  <Text style={styles.cancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={[styles.saveBtn, submitting && styles.saveDisabled]}
                  onPress={handleSubmit}
                  disabled={submitting}
                >
                  {submitting ? (
                    <ActivityIndicator color={colors.text} />
                  ) : (
                    <Text style={styles.saveText}>
                      {initialItem ? 'Save Changes' : 'Save Entry'}
                    </Text>
                  )}
                </Pressable>
              </>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modal: {
    maxHeight: '90%',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xxl,
    padding: spacing.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    gap: 10,
  },
  entryIconBox: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    color: colors.text,
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  favoriteToggleBtn: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  favoriteToggleActive: {
    backgroundColor: colors.warningSoft,
    borderColor: 'rgba(251,191,36,0.38)',
  },
  deleteHeaderBtn: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: 'rgba(248,113,113,0.32)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteHeaderBtnActive: {
    borderColor: colors.danger,
  },
  deleteConfirmBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radii.md,
    padding: 10,
    marginBottom: 12,
  },
  deleteConfirmText: {
    flex: 1,
    color: '#fecaca',
    fontSize: 12,
    fontWeight: '600',
  },
  deleteConfirmActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  confirmCancelBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  confirmCancelText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  confirmDeleteBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.sm,
    backgroundColor: '#dc2626',
  },
  confirmDeleteText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radii.sm,
    padding: 10,
    marginBottom: 10,
  },
  errorText: {
    flex: 1,
    color: colors.danger,
    fontSize: 12,
  },
  metaBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  viewBadge: {
    backgroundColor: colors.primarySoft,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  viewBadgeText: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  groupBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  groupBadgeText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  starBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.warningSoft,
    borderRadius: radii.sm,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  starBadgeText: {
    color: colors.warning,
    fontSize: 11,
    fontWeight: '700',
  },
  viewField: {
    marginBottom: 14,
  },
  viewFieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  strengthPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 1,
  },
  strengthPillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  viewValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 12,
    minHeight: 48,
  },
  viewValue: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
  },
  monoText: {
    fontFamily: 'monospace',
  },
  iconAction: {
    width: 30,
    height: 30,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconActionCopied: {
    backgroundColor: colors.successSoft,
  },
  metaTimestamp: {
    color: colors.textDim,
    fontSize: 11,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 8,
  },
  categoryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  categoryChip: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  categoryChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  categoryText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  categoryTextActive: {
    color: colors.text,
  },
  label: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    height: 48,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    color: colors.text,
    paddingHorizontal: 12,
    fontSize: 14,
    marginBottom: 12,
  },
  dropdownTrigger: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  dropdownTriggerOpen: {
    borderColor: colors.primary,
    marginBottom: 6,
  },
  dropdownTriggerText: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    fontWeight: '500',
  },
  dropdownPlaceholder: {
    color: colors.textDim,
    fontWeight: '400',
  },
  dropdownMenu: {
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    marginBottom: 12,
    overflow: 'hidden',
  },
  dropdownOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  dropdownOptionActive: {
    backgroundColor: colors.primarySoft,
  },
  dropdownOptionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dropdownOptionText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '500',
  },
  dropdownOptionCreate: {
    borderBottomWidth: 0,
  },
  dropdownCreateText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '600',
  },
  passwordLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  generatorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  generatorChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
  },
  generatorChipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.primarySoft,
  },
  generateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: colors.primarySoft,
    marginBottom: 6,
  },
  generateBtnText: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '700',
  },
  secretInputRow: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    marginBottom: 12,
  },
  secretInput: {
    flex: 1,
    height: '100%',
    color: colors.text,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  eyeAction: {
    width: 44,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  strengthMeterWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: -4,
    marginBottom: 12,
  },
  strengthTrack: {
    flex: 1,
    height: 4,
    borderRadius: 999,
    backgroundColor: colors.bgElevated,
    overflow: 'hidden',
  },
  strengthFill: {
    height: '100%',
    borderRadius: 999,
  },
  strengthLabel: {
    fontSize: 11,
    fontWeight: '700',
    minWidth: 46,
    textAlign: 'right',
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
  },
  twoColItem: {
    flex: 1,
  },
  notesInput: {
    height: 100,
    paddingTop: 12,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  cancelBtn: {
    flex: 1,
    height: 48,
    borderRadius: radii.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  saveBtn: {
    flex: 1,
    height: 48,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveDisabled: {
    opacity: 0.6,
  },
  saveText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
});
