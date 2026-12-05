import React, { useEffect, useMemo, useState } from 'react';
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
  ArrowLeft,
  Check,
  Folder,
  FolderPlus,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react-native';

import type { VaultItem } from '../app/types';
import { colors, radii, spacing } from '../theme';

const PRESET_GROUPS = ['Personal', 'Work', 'Finance', 'Social', 'Shopping', 'Developer'];

type Props = {
  visible: boolean;
  items: VaultItem[];
  groups: string[];
  initialGroup?: string | null;
  onClose: () => void;
  onAssignGroup: (itemIds: string[], groupName: string) => Promise<void>;
  onRenameGroup: (oldName: string, newName: string) => Promise<void>;
  onRemoveGroup: (groupName: string) => Promise<void>;
};

export function GroupManagerModal({
  visible,
  items,
  groups,
  initialGroup,
  onClose,
  onAssignGroup,
  onRenameGroup,
  onRemoveGroup,
}: Props) {
  const [view, setView] = useState<'list' | 'editor'>('list');
  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [groupName, setGroupName] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [itemFilter, setItemFilter] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState<string | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  const openEditor = (targetGroup: string | null) => {
    setError(null);
    setConfirmDeleteGroup(null);
    setItemFilter('');
    setEditingGroup(targetGroup);
    setGroupName(targetGroup ?? '');
    if (targetGroup) {
      const members = items
        .filter((item) => (item.group?.trim() || '') === targetGroup)
        .map((item) => item.id);
      setSelectedIds(new Set(members));
    } else {
      setSelectedIds(new Set());
    }
    setView('editor');
  };

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setConfirmDeleteGroup(null);
    setSaving(false);
    if (initialGroup !== undefined && initialGroup !== null) {
      openEditor(initialGroup || null);
    } else if (groups.length === 0) {
      openEditor(null);
    } else {
      setView('list');
      setEditingGroup(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, initialGroup]);

  const groupCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      const g = item.group?.trim();
      if (!g) continue;
      map.set(g, (map.get(g) ?? 0) + 1);
    }
    return map;
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = itemFilter.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.username?.toLowerCase().includes(q) ||
        item.email?.toLowerCase().includes(q) ||
        item.group?.toLowerCase().includes(q),
    );
  }, [items, itemFilter]);

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveGroup = async () => {
    setError(null);
    const trimmed = groupName.trim();
    if (!trimmed) {
      setError('Enter a group name.');
      return;
    }

    if (!editingGroup && selectedIds.size === 0) {
      setError('Select at least one password to add to this group.');
      return;
    }

    setSaving(true);
    try {
      if (editingGroup) {
        const previousMemberIds = new Set(
          items
            .filter((item) => (item.group?.trim() || '') === editingGroup)
            .map((item) => item.id),
        );
        const removedIds = [...previousMemberIds].filter(
          (id) => !selectedIds.has(id),
        );
        const keptOrAddedIds = [...selectedIds];

        if (keptOrAddedIds.length > 0) {
          await onAssignGroup(keptOrAddedIds, trimmed);
        }
        if (removedIds.length > 0) {
          await onAssignGroup(removedIds, '');
        }
      } else {
        await onAssignGroup([...selectedIds], trimmed);
      }

      if (groups.length === 0 || initialGroup !== undefined) {
        onClose();
      } else {
        setView('list');
        setEditingGroup(null);
      }
    } catch (err: any) {
      setError(err?.message || 'Could not update group.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmRemoveGroup = async (target: string) => {
    setError(null);
    setSaving(true);
    try {
      await onRemoveGroup(target);
      setConfirmDeleteGroup(null);
      if (editingGroup === target) {
        if (initialGroup !== undefined) {
          onClose();
        } else {
          setEditingGroup(null);
          setView('list');
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to remove group.');
    } finally {
      setSaving(false);
    }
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
            {view === 'editor' && groups.length > 0 ? (
              <Pressable
                style={styles.iconBtn}
                onPress={() => {
                  setError(null);
                  setConfirmDeleteGroup(null);
                  setView('list');
                }}
                hitSlop={8}
              >
                <ArrowLeft size={16} color={colors.textSecondary} />
              </Pressable>
            ) : null}
            <Text style={styles.title} numberOfLines={1}>
              {view === 'list'
                ? 'Password Groups'
                : editingGroup
                  ? `Edit "${editingGroup}"`
                  : 'Create Group'}
            </Text>
            {view === 'editor' && editingGroup ? (
              <Pressable
                style={[styles.iconBtn, styles.dangerBtn]}
                onPress={() =>
                  setConfirmDeleteGroup((curr) =>
                    curr === editingGroup ? null : editingGroup,
                  )
                }
                disabled={saving}
                hitSlop={6}
              >
                <Trash2 size={15} color={colors.danger} />
              </Pressable>
            ) : null}
            <Pressable onPress={onClose} style={styles.iconBtn} hitSlop={8}>
              <X size={18} color={colors.textMuted} />
            </Pressable>
          </View>

          {confirmDeleteGroup ? (
            <View style={styles.confirmBox}>
              <Text style={styles.confirmText}>
                Remove group &ldquo;{confirmDeleteGroup}&rdquo;? Passwords stay
                in your vault as Ungrouped.
              </Text>
              <View style={styles.confirmActions}>
                <Pressable
                  style={styles.confirmCancelBtn}
                  onPress={() => setConfirmDeleteGroup(null)}
                  disabled={saving}
                >
                  <Text style={styles.confirmCancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={styles.confirmRemoveBtn}
                  onPress={() => handleConfirmRemoveGroup(confirmDeleteGroup)}
                  disabled={saving}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color={colors.text} />
                  ) : (
                    <Text style={styles.confirmRemoveText}>Remove</Text>
                  )}
                </Pressable>
              </View>
            </View>
          ) : null}

          {error ? (
            <View style={styles.errorBox}>
              <AlertTriangle size={14} color={colors.danger} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {view === 'list' ? (
            <>
              <Pressable
                style={styles.newGroupBanner}
                onPress={() => openEditor(null)}
              >
                <View style={styles.newGroupIcon}>
                  <FolderPlus size={18} color={colors.accent} />
                </View>
                <View style={styles.newGroupCopy}>
                  <Text style={styles.newGroupTitle}>Create a new group</Text>
                  <Text style={styles.newGroupSub}>
                    Bundle logins, cards, or API keys together
                  </Text>
                </View>
              </Pressable>

              <ScrollView
                style={styles.listScroll}
                showsVerticalScrollIndicator={false}
                nestedScrollEnabled
              >
                {groups.length === 0 ? (
                  <Text style={styles.emptyHint}>
                    No groups yet. Create one to organize your passwords.
                  </Text>
                ) : (
                  groups.map((group) => {
                    const count = groupCounts.get(group) ?? 0;
                    return (
                      <View key={group} style={styles.groupRow}>
                        <Pressable
                          style={styles.groupRowMain}
                          onPress={() => openEditor(group)}
                        >
                          <View style={styles.groupFolderIcon}>
                            <Folder size={16} color={colors.accent} />
                          </View>
                          <View style={styles.groupRowCopy}>
                            <Text style={styles.groupRowName} numberOfLines={1}>
                              {group}
                            </Text>
                            <Text style={styles.groupRowCount}>
                              {count} {count === 1 ? 'item' : 'items'}
                            </Text>
                          </View>
                        </Pressable>

                        <View style={styles.groupRowActions}>
                          <Pressable
                            style={styles.smallBtn}
                            onPress={() => openEditor(group)}
                            hitSlop={6}
                          >
                            <Pencil size={14} color={colors.textMuted} />
                          </Pressable>
                          <Pressable
                            style={[styles.smallBtn, styles.dangerBtn]}
                            onPress={() => setConfirmDeleteGroup(group)}
                            disabled={saving}
                            hitSlop={6}
                          >
                            <Trash2 size={14} color={colors.danger} />
                          </Pressable>
                        </View>
                      </View>
                    );
                  })
                )}
              </ScrollView>

              <Pressable style={styles.closeFooterBtn} onPress={onClose}>
                <Text style={styles.closeFooterText}>Done</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.label}>Group name</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Work, Personal, Finance"
                placeholderTextColor={colors.textDim}
                value={groupName}
                onChangeText={setGroupName}
                maxLength={40}
              />

              {!editingGroup ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.presetRow}
                >
                  {PRESET_GROUPS.filter((p) => !groups.includes(p)).map(
                    (preset) => {
                      const active = groupName.trim() === preset;
                      return (
                        <Pressable
                          key={preset}
                          style={[
                            styles.presetChip,
                            active && styles.presetChipActive,
                          ]}
                          onPress={() => setGroupName(preset)}
                        >
                          <Text
                            style={[
                              styles.presetText,
                              active && styles.presetTextActive,
                            ]}
                          >
                            {preset}
                          </Text>
                        </Pressable>
                      );
                    },
                  )}
                </ScrollView>
              ) : null}

              <View style={styles.checklistHeader}>
                <Text style={styles.label}>
                  Select passwords ({selectedIds.size} selected)
                </Text>
              </View>

              {items.length > 5 ? (
                <View style={styles.searchWrap}>
                  <Search size={14} color={colors.textDim} />
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Filter passwords…"
                    placeholderTextColor={colors.textDim}
                    value={itemFilter}
                    onChangeText={setItemFilter}
                    autoCapitalize="none"
                  />
                </View>
              ) : null}

              <ScrollView
                style={styles.checklistScroll}
                showsVerticalScrollIndicator={false}
                nestedScrollEnabled
              >
                {filteredItems.length === 0 ? (
                  <Text style={styles.emptyHint}>
                    {items.length === 0
                      ? 'Add some vault items first to assign them to a group.'
                      : 'No passwords match your filter.'}
                  </Text>
                ) : (
                  filteredItems.map((item) => {
                    const checked = selectedIds.has(item.id);
                    const currentGroup = item.group?.trim();
                    return (
                      <Pressable
                        key={item.id}
                        style={[
                          styles.checkRow,
                          checked && styles.checkRowSelected,
                        ]}
                        onPress={() => toggleItem(item.id)}
                      >
                        <View
                          style={[
                            styles.checkbox,
                            checked && styles.checkboxChecked,
                          ]}
                        >
                          {checked ? (
                            <Check size={12} color={colors.text} />
                          ) : null}
                        </View>
                        <View style={styles.checkCopy}>
                          <Text style={styles.checkTitle} numberOfLines={1}>
                            {item.title}
                          </Text>
                          <Text style={styles.checkSub} numberOfLines={1}>
                            {item.username || item.email || item.category}
                          </Text>
                        </View>
                        {currentGroup && currentGroup !== editingGroup ? (
                          <View style={styles.currentGroupPill}>
                            <Text
                              style={styles.currentGroupText}
                              numberOfLines={1}
                            >
                              {currentGroup}
                            </Text>
                          </View>
                        ) : null}
                      </Pressable>
                    );
                  })
                )}
              </ScrollView>

              <View style={styles.actions}>
                <Pressable
                  style={styles.cancelBtn}
                  onPress={() => {
                    if (groups.length > 0 && initialGroup === undefined) {
                      setView('list');
                    } else {
                      onClose();
                    }
                  }}
                >
                  <Text style={styles.cancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={[styles.saveBtn, saving && styles.saveDisabled]}
                  onPress={handleSaveGroup}
                  disabled={saving}
                >
                  {saving ? (
                    <ActivityIndicator color={colors.text} />
                  ) : (
                    <Text style={styles.saveText}>
                      {editingGroup ? 'Save Group' : 'Create Group'}
                    </Text>
                  )}
                </Pressable>
              </View>
            </>
          )}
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
    maxHeight: '88%',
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
  title: {
    flex: 1,
    color: colors.text,
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  iconBtn: {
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
  confirmBox: {
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radii.md,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  confirmText: {
    color: '#fecaca',
    fontSize: 12,
    lineHeight: 17,
  },
  confirmActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  confirmCancelBtn: {
    paddingHorizontal: 12,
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
  confirmRemoveBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radii.sm,
    backgroundColor: '#dc2626',
  },
  confirmRemoveText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  newGroupBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radii.lg,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(125,211,252,0.28)',
    marginBottom: 12,
  },
  newGroupIcon: {
    width: 38,
    height: 38,
    borderRadius: radii.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newGroupCopy: {
    flex: 1,
    minWidth: 0,
  },
  newGroupTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  newGroupSub: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  listScroll: {
    maxHeight: 320,
  },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: radii.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
    gap: 8,
  },
  groupRowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  groupFolderIcon: {
    width: 36,
    height: 36,
    borderRadius: radii.sm,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupRowCopy: {
    flex: 1,
    minWidth: 0,
  },
  groupRowName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  groupRowCount: {
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  groupRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  smallBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtn: {
    backgroundColor: colors.dangerSoft,
    borderColor: 'rgba(248,113,113,0.28)',
  },
  closeFooterBtn: {
    height: 46,
    borderRadius: radii.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  closeFooterText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  label: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    height: 46,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    color: colors.text,
    paddingHorizontal: 12,
    fontSize: 14,
    marginBottom: 10,
  },
  presetRow: {
    gap: 6,
    paddingBottom: 12,
  },
  presetChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  presetChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  presetText: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  presetTextActive: {
    color: colors.text,
  },
  checklistHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 10,
    borderRadius: radii.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 13,
    paddingVertical: 0,
  },
  checklistScroll: {
    maxHeight: 240,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: radii.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 6,
  },
  checkRowSelected: {
    borderColor: colors.primary,
    backgroundColor: 'rgba(59,130,246,0.10)',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  checkCopy: {
    flex: 1,
    minWidth: 0,
  },
  checkTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  checkSub: {
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  currentGroupPill: {
    maxWidth: 96,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  currentGroupText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '600',
  },
  emptyHint: {
    color: colors.textMuted,
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 20,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  cancelBtn: {
    flex: 1,
    height: 46,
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
    height: 46,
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
