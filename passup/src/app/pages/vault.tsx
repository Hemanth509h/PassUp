import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Search,
  Plus,
  Lock,
  Globe,
  CreditCard,
  FileText,
  Key,
  Folder,
  FolderOpen,
  FolderPlus,
  Star,
  Copy,
  Check,
  Shield,
  Trash2,
  KeyRound,
  Clock,
  Pencil,
  X,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  CornerDownRight,
  Layers,
} from 'lucide-react-native';

import { GroupManagerModal } from '../../components/GroupManagerModal';
import { MasterKeyModal } from '../../components/MasterKeyModal';
import { PassUpLogo } from '../../components/PassUpLogo';
import { VaultItemModal } from '../../components/VaultItemModal';
import { useVault } from '../../context/VaultContext';
import { colors, radii, spacing } from '../../theme';
import { formatGroupPath, parseGroupPath } from '../../utils/groups';
import type { CreateVaultItemInput, ItemCategory, VaultItem } from '../types';

export const Vaultpage: React.FC = () => {
  const insets = useSafeAreaInsets();
  const {
    items,
    groups,
    subGroupsByParent,
    allGroupPaths,
    isUnlocked,
    isLoading,
    hasMasterKey,
    autoLockSecondsLeft,
    unlock,
    unlockWithBiometrics,
    canUseBiometricUnlock,
    biometricSupport,
    lock,
    extendAutoLock,
    createItem,
    updateItem,
    deleteItem,
    assignGroup,
    renameGroup,
    removeGroup,
    copyText,
  } = useVault();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<
    'all' | ItemCategory | 'favorites'
  >('all');
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [groupDropdownOpen, setGroupDropdownOpen] = useState(false);
  const [groupByFolder, setGroupByFolder] = useState(true);
  const [sortByName, setSortByName] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(
    () => new Set(['']),
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [showItemModal, setShowItemModal] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [managingGroup, setManagingGroup] = useState<string | undefined>(
    undefined,
  );
  const [defaultGroupForCreate, setDefaultGroupForCreate] = useState<
    string | undefined
  >(undefined);
  const [editingItem, setEditingItem] = useState<VaultItem | null>(null);
  const [itemModalMode, setItemModalMode] = useState<'view' | 'edit' | 'create'>(
    'create',
  );

  const needsSetup = hasMasterKey === false;
  const topPad = Math.max(insets.top, Platform.OS === 'web' ? 24 : 12) + 20;

  const categories: {
    id: 'all' | ItemCategory | 'favorites';
    label: string;
    icon: React.ComponentType<any>;
  }[] = [
    { id: 'all', label: 'All', icon: Shield },
    { id: 'login', label: 'Logins', icon: Globe },
    { id: 'card', label: 'Cards', icon: CreditCard },
    { id: 'api_key', label: 'API Keys', icon: Key },
    { id: 'note', label: 'Notes', icon: FileText },
    { id: 'favorites', label: 'Starred', icon: Star },
  ];

  const hasUngroupedItems = items.some((item) => !item.group?.trim());

  useEffect(() => {
    if (
      selectedGroup &&
      !groups.includes(selectedGroup) &&
      !allGroupPaths.includes(selectedGroup)
    ) {
      setSelectedGroup(null);
    }
  }, [groups, allGroupPaths, selectedGroup]);

  const groupCounts = useMemo(() => {
    const parentCounts = new Map<string, number>();
    const pathCounts = new Map<string, number>();
    let ungrouped = 0;
    for (const item of items) {
      const parsed = parseGroupPath(item.group);
      if (parsed.group) {
        parentCounts.set(parsed.group, (parentCounts.get(parsed.group) ?? 0) + 1);
        pathCounts.set(
          parsed.fullPath,
          (pathCounts.get(parsed.fullPath) ?? 0) + 1,
        );
      } else {
        ungrouped += 1;
      }
    }
    return { parentCounts, pathCounts, ungrouped };
  }, [items]);

  const filteredItems = useMemo(() => {
    const matches = items.filter((item) => {
      if (selectedCategory === 'favorites') {
        if (!item.favorite) return false;
      } else if (selectedCategory !== 'all') {
        if (item.category !== selectedCategory) return false;
      }
      if (selectedGroup !== null) {
        const itemParsed = parseGroupPath(item.group);
        if (selectedGroup === '') {
          if (itemParsed.fullPath !== '') return false;
        } else {
          const selParsed = parseGroupPath(selectedGroup);
          if (selParsed.subGroup) {
            if (itemParsed.fullPath !== selParsed.fullPath) return false;
          } else if (itemParsed.group !== selParsed.group) {
            return false;
          }
        }
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.trim().toLowerCase();
      if (item.title?.toLowerCase().includes(q)) return true;
      if (item.group?.toLowerCase().includes(q)) return true;
      if (!isUnlocked) return false;
      return (
        item.username?.toLowerCase().includes(q) ||
        item.email?.toLowerCase().includes(q) ||
        item.url?.toLowerCase().includes(q) ||
        item.notes?.toLowerCase().includes(q)
      );
    });
    // The server sends newest first.
    return sortByName
      ? matches.sort((a, b) => a.title.localeCompare(b.title))
      : matches;
  }, [items, selectedCategory, selectedGroup, searchQuery, isUnlocked, sortByName]);

  const groupedSections = useMemo(() => {
    type SubBucket = { key: string; label: string; items: VaultItem[] };
    type ParentBucket = {
      key: string;
      label: string;
      totalCount: number;
      directItems: VaultItem[];
      subMap: Map<string, VaultItem[]>;
    };

    const parentBuckets = new Map<string, ParentBucket>();
    const ungroupedItems: VaultItem[] = [];

    for (const item of filteredItems) {
      const parsed = parseGroupPath(item.group);
      if (!parsed.group) {
        ungroupedItems.push(item);
        continue;
      }
      let bucket = parentBuckets.get(parsed.group);
      if (!bucket) {
        bucket = {
          key: parsed.group,
          label: parsed.group,
          totalCount: 0,
          directItems: [],
          subMap: new Map<string, VaultItem[]>(),
        };
        parentBuckets.set(parsed.group, bucket);
      }
      bucket.totalCount += 1;
      if (parsed.subGroup) {
        const subList = bucket.subMap.get(parsed.subGroup) || [];
        subList.push(item);
        bucket.subMap.set(parsed.subGroup, subList);
      } else {
        bucket.directItems.push(item);
      }
    }

    const sections: {
      key: string;
      label: string;
      totalCount: number;
      directItems: VaultItem[];
      subSections: SubBucket[];
    }[] = [...parentBuckets.values()]
      .sort((a, b) => a.label.localeCompare(b.label))
      .map((bucket) => ({
        key: bucket.key,
        label: bucket.label,
        totalCount: bucket.totalCount,
        directItems: bucket.directItems,
        subSections: [...bucket.subMap.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([subLabel, subItems]) => ({
            key: formatGroupPath(bucket.key, subLabel),
            label: subLabel,
            items: subItems,
          })),
      }));

    if (ungroupedItems.length > 0) {
      sections.push({
        key: '',
        label: 'Ungrouped',
        totalCount: ungroupedItems.length,
        directItems: ungroupedItems,
        subSections: [],
      });
    }
    return sections;
  }, [filteredItems]);

  const showGroupedSections =
    groupByFolder &&
    groups.length > 0 &&
    (selectedGroup === null ||
      (selectedGroup !== '' &&
        !parseGroupPath(selectedGroup).subGroup &&
        (subGroupsByParent[selectedGroup]?.length ?? 0) > 0));

  const requireUnlock = () => setShowUnlockModal(true);

  const handleCopy = async (text: string, label: string, copyKey: string) => {
    if (!text) return;
    try {
      await copyText(text, label);
      setCopiedId(copyKey);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      Alert.alert('Copy failed', `Could not copy ${label}.`);
    }
  };

  const handleSaveItem = async (input: CreateVaultItemInput) => {
    if (!isUnlocked) {
      requireUnlock();
      return;
    }
    if (editingItem) await updateItem(editingItem.id, input);
    else await createItem(input);
  };

  const handleAddPress = (presetGroup?: string) => {
    if (!isUnlocked) {
      requireUnlock();
      return;
    }
    setEditingItem(null);
    setDefaultGroupForCreate(
      presetGroup !== undefined
        ? presetGroup || undefined
        : selectedGroup || undefined,
    );
    setItemModalMode('create');
    setShowItemModal(true);
  };

  const openGroupManager = (targetGroup?: string) => {
    if (!isUnlocked) {
      requireUnlock();
      return;
    }
    setManagingGroup(targetGroup);
    setShowGroupModal(true);
  };

  const toggleGroupExpanded = (groupKey: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const openItemView = (item: VaultItem) => {
    setEditingItem(item);
    setItemModalMode('view');
    setShowItemModal(true);
  };

  const openItemEdit = (item: VaultItem) => {
    setEditingItem(item);
    setItemModalMode('edit');
    setShowItemModal(true);
  };

  const getCategoryIcon = (category: ItemCategory) => {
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
  };

  const getItemSubtitle = (item: VaultItem) => {
    if (item.category === 'card') {
      return item.cardDetails?.cardNumber || 'Card details saved';
    }
    if (item.category === 'note') {
      return item.notes || 'Encrypted secure note';
    }
    return item.username || item.email || item.url || 'No username';
  };

  const formatTimer = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const renderVaultCard = (item: VaultItem, showGroupLabel: boolean) =>
    isUnlocked ? (
      <View key={item.id} style={styles.itemCard}>
        <Pressable
          style={({ pressed }) => [
            styles.itemLeft,
            pressed && styles.itemLeftPressed,
          ]}
          onPress={() => openItemView(item)}
        >
          <View style={styles.categoryIcon}>
            {getCategoryIcon(item.category)}
          </View>
          <View style={styles.itemTextContainer}>
            <View style={styles.itemTitleRow}>
              <Text style={styles.itemTitle} numberOfLines={1}>
                {item.title}
              </Text>
              {item.favorite ? (
                <Star
                  size={13}
                  color={colors.warning}
                  fill={colors.warning}
                />
              ) : null}
            </View>
            <Text style={styles.itemSubtitle} numberOfLines={1}>
              {getItemSubtitle(item)}
            </Text>
            {showGroupLabel && item.group ? (
              <Text style={styles.groupLabel} numberOfLines={1}>
                {item.group}
              </Text>
            ) : null}
          </View>
        </Pressable>

        <View style={styles.itemActions}>
          {(item.password || item.cardDetails?.cardNumber) && (
            <Pressable
              style={[styles.actionBtn, styles.copyBtn]}
              onPress={() =>
                handleCopy(
                  item.password || item.cardDetails?.cardNumber || '',
                  item.category === 'card' ? 'Card Number' : 'Password',
                  `pwd-${item.id}`,
                )
              }
              hitSlop={4}
            >
              {copiedId === `pwd-${item.id}` ? (
                <Check size={14} color={colors.success} />
              ) : (
                <Copy size={14} color={colors.accent} />
              )}
            </Pressable>
          )}

          <Pressable
            style={styles.actionBtn}
            onPress={() => openItemEdit(item)}
            hitSlop={4}
          >
            <Pencil size={14} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={[styles.actionBtn, styles.deleteBtn]}
            onPress={() => {
              Alert.alert(
                'Delete Item',
                `Delete "${item.title}" permanently?`,
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: () =>
                      deleteItem(item.id).catch((err) =>
                        Alert.alert('Error', err?.message || 'Failed to delete'),
                      ),
                  },
                ],
              );
            }}
            hitSlop={4}
          >
            <Trash2 size={14} color={colors.danger} />
          </Pressable>
        </View>
      </View>
    ) : (
      <Pressable
        key={item.id}
        style={({ pressed }) => [
          styles.lockedItemCard,
          pressed && styles.itemCardPressed,
        ]}
        onPress={requireUnlock}
      >
        <View style={styles.itemLeft}>
          <View style={styles.categoryIcon}>
            {getCategoryIcon(item.category)}
          </View>
          <View style={styles.itemTextContainer}>
            <View style={styles.itemTitleRow}>
              <Text style={styles.itemTitle} numberOfLines={1}>
                {item.title}
              </Text>
              {item.favorite ? (
                <Star
                  size={13}
                  color={colors.warning}
                  fill={colors.warning}
                />
              ) : null}
            </View>
            <Text style={styles.lockedSubtitle} numberOfLines={1}>
              •••••••• (Encrypted)
            </Text>
            {showGroupLabel && item.group ? (
              <Text style={styles.groupLabel} numberOfLines={1}>
                {item.group}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.lockedItemActions}>
          <Pressable
            style={styles.rowUnlockBtn}
            onPress={(e) => {
              e.stopPropagation();
              requireUnlock();
            }}
          >
            <Lock size={12} color={colors.accent} />
            <Text style={styles.rowUnlockText}>Unlock</Text>
          </Pressable>
          <ChevronRight size={16} color={colors.textDim} />
        </View>
      </Pressable>
    );

  return (
    <View style={[styles.container, { paddingTop: topPad }]}>
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <View style={styles.headerCopy}>
            <View style={styles.titleRow}>
              <PassUpLogo size="sm" />
              <Text style={styles.mainTitle}>My Vault</Text>
              {isUnlocked ? (
                <View style={styles.itemsBadge}>
                  <View style={styles.greenDot} />
                  <Text style={styles.itemsBadgeText}>
                    {items.length} {items.length === 1 ? 'item' : 'items'}
                  </Text>
                </View>
              ) : (
                <View style={styles.encryptedBadge}>
                  <Lock size={11} color={colors.accent} />
                  <Text style={styles.encryptedText}>Encrypted</Text>
                </View>
              )}
            </View>
            <Text style={styles.headerDescription}>
              {isUnlocked
                ? 'Decrypted in secure device memory'
                : 'Protected with AES-256-GCM Master Key'}
            </Text>
          </View>

          <View style={styles.headerButtons}>
            {isUnlocked && autoLockSecondsLeft !== null && (
              <Pressable
                style={[
                  styles.timerButton,
                  autoLockSecondsLeft <= 30 && styles.timerDanger,
                ]}
                onPress={extendAutoLock}
              >
                <Clock
                  size={13}
                  color={autoLockSecondsLeft <= 30 ? colors.danger : '#38bdf8'}
                />
                <Text
                  style={[
                    styles.timerText,
                    autoLockSecondsLeft <= 30 && styles.timerDangerText,
                  ]}
                >
                  {formatTimer(autoLockSecondsLeft)}
                </Text>
              </Pressable>
            )}
            {isUnlocked ? (
              <>
                <Pressable style={styles.iconBtn} onPress={lock}>
                  <Lock size={16} color={colors.textSecondary} />
                </Pressable>
                <Pressable
                  style={styles.primaryBtn}
                  onPress={() => handleAddPress()}
                >
                  <Plus size={15} color={colors.text} />
                  <Text style={styles.primaryBtnText}>Add</Text>
                </Pressable>
              </>
            ) : (
              <Pressable style={styles.unlockVaultBtn} onPress={requireUnlock}>
                <KeyRound size={15} color={colors.text} />
                <Text style={styles.unlockVaultBtnText}>
                  {needsSetup ? 'Set Master Key' : 'Unlock Vault'}
                </Text>
              </Pressable>
            )}
          </View>
        </View>

        {!isUnlocked ? (
          <Pressable style={styles.lockedBanner} onPress={requireUnlock}>
            <View style={styles.lockedBannerIcon}>
              <KeyRound size={18} color={colors.accent} />
            </View>
            <View style={styles.lockedBannerCopy}>
              <Text style={styles.lockedBannerTitle}>
                {needsSetup ? 'Master Key required' : 'Vault is Locked'}
              </Text>
              <Text style={styles.lockedBannerText}>
                {needsSetup
                  ? 'Create a Master Key to encrypt and decrypt vault items'
                  : 'Click to enter Master Key popup & decrypt'}
              </Text>
            </View>
            <Text style={styles.lockedBannerAction}>Unlock →</Text>
          </Pressable>
        ) : null}

        <View style={styles.searchContainer}>
          <Search size={16} color={colors.textDim} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search logins, cards, notes…"
            placeholderTextColor={colors.textDim}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searchQuery.length > 0 && (
            <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
              <X size={16} color={colors.textDim} />
            </Pressable>
          )}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryScroll}
        >
          {categories.map((category) => {
            const selected = selectedCategory === category.id;
            const Icon = category.icon;
            return (
              <Pressable
                key={category.id}
                style={[
                  styles.categoryButton,
                  selected && styles.categoryButtonActive,
                ]}
                onPress={() => setSelectedCategory(category.id)}
              >
                <Icon
                  size={13}
                  color={selected ? colors.text : colors.textMuted}
                />
                <Text
                  style={[
                    styles.categoryText,
                    selected && styles.categoryTextActive,
                  ]}
                >
                  {category.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.groupToolbar}>
          <Pressable
            style={[
              styles.groupDropdownBtn,
              groupDropdownOpen && styles.groupDropdownBtnOpen,
            ]}
            onPress={() => setGroupDropdownOpen((v) => !v)}
          >
            <Folder
              size={14}
              color={selectedGroup !== null ? colors.accent : colors.textMuted}
            />
            <Text style={styles.groupDropdownLabel} numberOfLines={1}>
              {selectedGroup === null
                ? `All Groups (${items.length})`
                : selectedGroup === ''
                  ? `Ungrouped (${groupCounts.ungrouped})`
                  : parseGroupPath(selectedGroup).subGroup
                    ? `${parseGroupPath(selectedGroup).group} › ${parseGroupPath(selectedGroup).subGroup} (${groupCounts.pathCounts.get(selectedGroup) ?? 0})`
                    : `${selectedGroup} (${groupCounts.parentCounts.get(selectedGroup) ?? 0})`}
            </Text>
            {groupDropdownOpen ? (
              <ChevronUp size={15} color={colors.accent} />
            ) : (
              <ChevronDown size={15} color={colors.textMuted} />
            )}
          </Pressable>

          {groups.length > 0 && selectedGroup === null ? (
            <Pressable
              style={[
                styles.categoryButton,
                groupByFolder && styles.viewToggleActive,
              ]}
              onPress={() => setGroupByFolder((v) => !v)}
            >
              <Layers
                size={13}
                color={groupByFolder ? colors.accent : colors.textMuted}
              />
              <Text
                style={[
                  styles.categoryText,
                  groupByFolder && styles.viewToggleText,
                ]}
              >
                {groupByFolder ? 'Grouped' : 'List'}
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            style={[styles.categoryButton, sortByName && styles.viewToggleActive]}
            onPress={() => setSortByName((v) => !v)}
          >
            <Text
              style={[styles.categoryText, sortByName && styles.viewToggleText]}
            >
              {sortByName ? 'A–Z' : 'Newest'}
            </Text>
          </Pressable>

          {isUnlocked ? (
            <Pressable
              style={styles.manageGroupsBtn}
              onPress={() => {
                setGroupDropdownOpen(false);
                openGroupManager();
              }}
            >
              <FolderPlus size={13} color={colors.accent} />
              <Text style={styles.manageGroupsText}>
                {groups.length > 0 ? 'Manage' : 'New Group'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {groupDropdownOpen ? (
          <View style={styles.groupDropdownMenu}>
            <ScrollView
              style={styles.groupDropdownScroll}
              showsVerticalScrollIndicator={false}
              nestedScrollEnabled
            >
              <View
                style={[
                  styles.groupMenuItem,
                  selectedGroup === null && styles.groupMenuItemActive,
                ]}
              >
                <Pressable
                  style={styles.groupMenuItemLeft}
                  onPress={() => {
                    setSelectedGroup(null);
                    setGroupDropdownOpen(false);
                  }}
                >
                  <Folder
                    size={14}
                    color={
                      selectedGroup === null ? colors.accent : colors.textMuted
                    }
                  />
                  <Text
                    style={[
                      styles.groupMenuItemText,
                      selectedGroup === null && styles.groupMenuItemTextActive,
                    ]}
                  >
                    All Groups
                  </Text>
                </Pressable>
                <View style={styles.groupMenuItemRight}>
                  <Text style={styles.groupMenuCount}>{items.length}</Text>
                  {selectedGroup === null ? (
                    <Check size={14} color={colors.accent} />
                  ) : null}
                </View>
              </View>

              {groups.map((group) => {
                const selected = selectedGroup === group;
                const count = groupCounts.parentCounts.get(group) ?? 0;
                const subs = subGroupsByParent[group] || [];
                return (
                  <React.Fragment key={group}>
                    <View
                      style={[
                        styles.groupMenuItem,
                        selected && styles.groupMenuItemActive,
                      ]}
                    >
                      <Pressable
                        style={styles.groupMenuItemLeft}
                        onPress={() => {
                          setSelectedGroup(group);
                          setGroupDropdownOpen(false);
                        }}
                      >
                        <Folder
                          size={14}
                          color={selected ? colors.accent : colors.textMuted}
                        />
                        <Text
                          style={[
                            styles.groupMenuItemText,
                            selected && styles.groupMenuItemTextActive,
                          ]}
                          numberOfLines={1}
                        >
                          {group}
                        </Text>
                      </Pressable>
                      <View style={styles.groupMenuItemRight}>
                        <Text style={styles.groupMenuCount}>{count}</Text>
                        {isUnlocked ? (
                          <Pressable
                            style={styles.groupMenuEditBtn}
                            onPress={() => {
                              setGroupDropdownOpen(false);
                              openGroupManager(group);
                            }}
                            hitSlop={6}
                          >
                            <Pencil size={12} color={colors.textMuted} />
                          </Pressable>
                        ) : null}
                        {selected ? (
                          <Check size={14} color={colors.accent} />
                        ) : null}
                      </View>
                    </View>

                    {subs.map((sub) => {
                      const subPath = formatGroupPath(group, sub);
                      const subSelected = selectedGroup === subPath;
                      const subCount = groupCounts.pathCounts.get(subPath) ?? 0;
                      return (
                        <View
                          key={subPath}
                          style={[
                            styles.groupMenuItem,
                            styles.groupSubMenuItem,
                            subSelected && styles.groupMenuItemActive,
                          ]}
                        >
                          <Pressable
                            style={styles.groupMenuItemLeft}
                            onPress={() => {
                              setSelectedGroup(subPath);
                              setGroupDropdownOpen(false);
                            }}
                          >
                            <CornerDownRight
                              size={13}
                              color={
                                subSelected ? colors.accent : colors.textDim
                              }
                            />
                            <Text
                              style={[
                                styles.groupMenuItemText,
                                subSelected && styles.groupMenuItemTextActive,
                              ]}
                              numberOfLines={1}
                            >
                              {sub}
                            </Text>
                          </Pressable>
                          <View style={styles.groupMenuItemRight}>
                            <Text style={styles.groupMenuCount}>{subCount}</Text>
                            {isUnlocked ? (
                              <Pressable
                                style={styles.groupMenuEditBtn}
                                onPress={() => {
                                  setGroupDropdownOpen(false);
                                  openGroupManager(subPath);
                                }}
                                hitSlop={6}
                              >
                                <Pencil size={11} color={colors.textMuted} />
                              </Pressable>
                            ) : null}
                            {subSelected ? (
                              <Check size={14} color={colors.accent} />
                            ) : null}
                          </View>
                        </View>
                      );
                    })}
                  </React.Fragment>
                );
              })}

              {hasUngroupedItems ? (
                <View
                  style={[
                    styles.groupMenuItem,
                    selectedGroup === '' && styles.groupMenuItemActive,
                  ]}
                >
                  <Pressable
                    style={styles.groupMenuItemLeft}
                    onPress={() => {
                      setSelectedGroup('');
                      setGroupDropdownOpen(false);
                    }}
                  >
                    <Folder
                      size={14}
                      color={
                        selectedGroup === '' ? colors.accent : colors.textMuted
                      }
                    />
                    <Text
                      style={[
                        styles.groupMenuItemText,
                        selectedGroup === '' && styles.groupMenuItemTextActive,
                      ]}
                    >
                      Ungrouped
                    </Text>
                  </Pressable>
                  <View style={styles.groupMenuItemRight}>
                    <Text style={styles.groupMenuCount}>
                      {groupCounts.ungrouped}
                    </Text>
                    {selectedGroup === '' ? (
                      <Check size={14} color={colors.accent} />
                    ) : null}
                  </View>
                </View>
              ) : null}

              {isUnlocked ? (
                <Pressable
                  style={[styles.groupMenuItem, styles.groupMenuCreateItem]}
                  onPress={() => {
                    setGroupDropdownOpen(false);
                    openGroupManager();
                  }}
                >
                  <View style={styles.groupMenuItemLeft}>
                    <FolderPlus size={14} color={colors.accent} />
                    <Text style={styles.groupMenuCreateText}>
                      Create or manage groups…
                    </Text>
                  </View>
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        ) : null}
      </View>

      {isLoading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.loadingText}>
            {isUnlocked ? 'Decrypting vault…' : 'Loading vault…'}
          </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.itemsScroll}
          contentContainerStyle={styles.itemsContent}
          showsVerticalScrollIndicator={false}
        >
          {filteredItems.length === 0 ? (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconContainer}>
                <Shield size={28} color={colors.textDim} />
              </View>
              <Text style={styles.emptyTitle}>
                {searchQuery
                  ? 'No credentials match your search'
                  : needsSetup
                    ? 'Set up your vault'
                    : 'No items yet'}
              </Text>
              <Text style={styles.emptyDescription}>
                {searchQuery
                  ? 'Try another search term.'
                  : needsSetup
                    ? 'Create a Master Key to start saving encrypted logins, cards, and notes.'
                    : isUnlocked
                      ? 'Add a login, card, API key, or secure note to get started.'
                      : 'Unlock and add items to populate your encrypted vault.'}
              </Text>
              {needsSetup ? (
                <Pressable style={styles.unlockCta} onPress={requireUnlock}>
                  <KeyRound size={16} color={colors.text} />
                  <Text style={styles.unlockCtaText}>Create Master Key</Text>
                </Pressable>
              ) : isUnlocked ? (
                <Pressable
                  style={styles.emptySecondary}
                  onPress={() => handleAddPress()}
                >
                  <Text style={styles.emptySecondaryText}>+ Create New Item</Text>
                </Pressable>
              ) : (
                <Pressable style={styles.unlockCta} onPress={requireUnlock}>
                  <KeyRound size={16} color={colors.text} />
                  <Text style={styles.unlockCtaText}>Unlock Vault</Text>
                </Pressable>
              )}
            </View>
          ) : showGroupedSections ? (
            groupedSections.map((section) => {
              const isNamed = section.key !== '';
              const expanded =
                Boolean(searchQuery.trim()) ||
                selectedGroup === section.key ||
                expandedGroups.has(section.key);
              return (
                <View
                  key={section.key || '__ungrouped__'}
                  style={[
                    styles.groupSection,
                    expanded && styles.groupSectionExpanded,
                  ]}
                >
                  <View
                    style={[
                      styles.groupHeader,
                      expanded && styles.groupHeaderExpanded,
                    ]}
                  >
                    <Pressable
                      style={styles.groupHeaderLeft}
                      onPress={() => toggleGroupExpanded(section.key)}
                    >
                      {expanded ? (
                        <FolderOpen size={16} color={colors.accent} />
                      ) : (
                        <Folder size={16} color={colors.textMuted} />
                      )}
                      <View style={styles.groupHeaderTextWrap}>
                        <Text style={styles.groupHeaderTitle} numberOfLines={1}>
                          {section.label}
                        </Text>
                        <Text style={styles.groupHeaderSub}>
                          {section.totalCount}{' '}
                          {section.totalCount === 1 ? 'password' : 'passwords'}
                          {section.subSections.length > 0
                            ? ` · ${section.subSections.length} sub ${section.subSections.length === 1 ? 'group' : 'groups'}`
                            : ''}
                          {expanded ? '' : ' · Tap to view'}
                        </Text>
                      </View>
                    </Pressable>

                    <View style={styles.groupHeaderActions}>
                      {isUnlocked && isNamed ? (
                        <Pressable
                          style={styles.groupHeaderBtn}
                          onPress={() => openGroupManager(section.key)}
                          hitSlop={6}
                        >
                          <Pencil size={12} color={colors.textMuted} />
                        </Pressable>
                      ) : null}
                      {isUnlocked ? (
                        <Pressable
                          style={styles.groupHeaderBtn}
                          onPress={() => handleAddPress(section.key)}
                          hitSlop={6}
                        >
                          <Plus size={13} color={colors.accent} />
                        </Pressable>
                      ) : null}
                      <Pressable
                        style={styles.groupChevronWrap}
                        onPress={() => toggleGroupExpanded(section.key)}
                        hitSlop={6}
                      >
                        {expanded ? (
                          <ChevronDown size={16} color={colors.accent} />
                        ) : (
                          <ChevronRight size={16} color={colors.textMuted} />
                        )}
                      </Pressable>
                    </View>
                  </View>

                  {expanded ? (
                    <View style={styles.groupDropdownBody}>
                      {section.directItems.map((item) =>
                        renderVaultCard(item, false),
                      )}

                      {section.subSections.map((sub) => {
                        const subExpanded =
                          Boolean(searchQuery.trim()) ||
                          expandedGroups.has(sub.key);
                        return (
                          <View
                            key={sub.key}
                            style={[
                              styles.subGroupSection,
                              subExpanded && styles.groupSectionExpanded,
                            ]}
                          >
                            <View
                              style={[
                                styles.subGroupHeader,
                                subExpanded && styles.groupHeaderExpanded,
                              ]}
                            >
                              <Pressable
                                style={styles.groupHeaderLeft}
                                onPress={() => toggleGroupExpanded(sub.key)}
                              >
                                <CornerDownRight
                                  size={14}
                                  color={
                                    subExpanded
                                      ? colors.accent
                                      : colors.textMuted
                                  }
                                />
                                <View style={styles.groupHeaderTextWrap}>
                                  <Text
                                    style={styles.subGroupHeaderTitle}
                                    numberOfLines={1}
                                  >
                                    {sub.label}
                                  </Text>
                                  <Text style={styles.groupHeaderSub}>
                                    {sub.items.length}{' '}
                                    {sub.items.length === 1
                                      ? 'password'
                                      : 'passwords'}
                                    {subExpanded ? '' : ' · Tap to view'}
                                  </Text>
                                </View>
                              </Pressable>

                              <View style={styles.groupHeaderActions}>
                                {isUnlocked ? (
                                  <>
                                    <Pressable
                                      style={styles.groupHeaderBtn}
                                      onPress={() => openGroupManager(sub.key)}
                                      hitSlop={6}
                                    >
                                      <Pencil
                                        size={12}
                                        color={colors.textMuted}
                                      />
                                    </Pressable>
                                    <Pressable
                                      style={styles.groupHeaderBtn}
                                      onPress={() => handleAddPress(sub.key)}
                                      hitSlop={6}
                                    >
                                      <Plus size={13} color={colors.accent} />
                                    </Pressable>
                                  </>
                                ) : null}
                                <Pressable
                                  style={styles.groupChevronWrap}
                                  onPress={() => toggleGroupExpanded(sub.key)}
                                  hitSlop={6}
                                >
                                  {subExpanded ? (
                                    <ChevronDown
                                      size={15}
                                      color={colors.accent}
                                    />
                                  ) : (
                                    <ChevronRight
                                      size={15}
                                      color={colors.textMuted}
                                    />
                                  )}
                                </Pressable>
                              </View>
                            </View>

                            {subExpanded ? (
                              <View style={styles.groupDropdownBody}>
                                {sub.items.map((item) =>
                                  renderVaultCard(item, false),
                                )}
                              </View>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              );
            })
          ) : (
            filteredItems.map((item) => renderVaultCard(item, true))
          )}
        </ScrollView>
      )}

      <VaultItemModal
        visible={showItemModal}
        mode={itemModalMode}
        initialItem={editingItem}
        existingGroups={groups}
        subGroupsByParent={subGroupsByParent}
        defaultGroup={defaultGroupForCreate}
        onClose={() => {
          setShowItemModal(false);
          setEditingItem(null);
          setDefaultGroupForCreate(undefined);
          setItemModalMode('create');
        }}
        onSubmit={handleSaveItem}
        onDelete={async (item) => {
          await deleteItem(item.id);
        }}
        onCopy={(text, label) => copyText(text, label)}
      />

      <GroupManagerModal
        visible={showGroupModal}
        items={items}
        groups={groups}
        subGroupsByParent={subGroupsByParent}
        initialGroup={managingGroup}
        onClose={() => {
          setShowGroupModal(false);
          setManagingGroup(undefined);
        }}
        onAssignGroup={assignGroup}
        onRenameGroup={renameGroup}
        onRemoveGroup={removeGroup}
      />

      <MasterKeyModal
        visible={showUnlockModal}
        isSetup={needsSetup}
        isLoading={isLoading}
        onClose={() => setShowUnlockModal(false)}
        onSubmit={async (key) => {
          await unlock(key);
          setShowUnlockModal(false);
        }}
        biometricLabel={biometricSupport.label}
        onBiometricUnlock={
          canUseBiometricUnlock
            ? async () => {
                await unlockWithBiometrics();
                setShowUnlockModal(false);
              }
            : undefined
        }
      />
    </View>
  );
};

export default Vaultpage;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  unlockVaultBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
  },
  unlockVaultBtnText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  lockedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: radii.lg,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(125,211,252,0.28)',
  },
  lockedBannerIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedBannerCopy: {
    flex: 1,
    minWidth: 0,
  },
  lockedBannerTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  lockedBannerText: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 3,
    lineHeight: 16,
  },
  lockedBannerAction: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  unlockCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingHorizontal: 18,
    paddingVertical: 14,
    marginTop: 12,
  },
  unlockCtaText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  header: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  mainTitle: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.7,
  },
  itemsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: colors.successSoft,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.28)',
  },
  greenDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 5,
    backgroundColor: colors.success,
  },
  itemsBadgeText: {
    color: colors.success,
    fontSize: 10,
    fontWeight: '700',
  },
  encryptedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(125,211,252,0.25)',
  },
  encryptedText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '700',
  },
  headerDescription: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: 6,
    lineHeight: 18,
  },
  headerButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
  },
  primaryBtnText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  iconBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  timerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 9,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  timerDanger: {
    backgroundColor: colors.dangerSoft,
    borderColor: 'rgba(248,113,113,0.35)',
  },
  timerText: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '600',
    fontFamily: 'monospace',
  },
  timerDangerText: {
    color: colors.danger,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    paddingHorizontal: 14,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    paddingVertical: 0,
  },
  categoryScroll: {
    gap: 8,
    paddingRight: 4,
  },
  categoryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  categoryButtonActive: {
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
    fontWeight: '700',
  },
  manageGroupsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(125,211,252,0.32)',
  },
  manageGroupsText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  groupToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  groupDropdownBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  groupDropdownBtnOpen: {
    borderColor: colors.primary,
  },
  groupDropdownLabel: {
    flex: 1,
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
  },
  groupDropdownMenu: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    overflow: 'hidden',
  },
  groupDropdownScroll: {
    maxHeight: 240,
  },
  groupMenuEditBtn: {
    width: 26,
    height: 26,
    borderRadius: radii.sm,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  groupSubMenuItem: {
    paddingLeft: 26,
    backgroundColor: colors.bgElevated,
  },
  groupMenuItemActive: {
    backgroundColor: colors.primarySoft,
  },
  groupMenuItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  groupMenuItemText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '500',
  },
  groupMenuItemTextActive: {
    color: colors.text,
    fontWeight: '700',
  },
  groupMenuItemRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  groupMenuCount: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  groupMenuCreateItem: {
    borderBottomWidth: 0,
  },
  groupMenuCreateText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '600',
  },
  viewToggleActive: {
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.borderStrong,
  },
  viewToggleText: {
    color: colors.accent,
    fontWeight: '700',
  },
  groupSection: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
    marginBottom: 4,
  },
  groupSectionExpanded: {
    borderColor: colors.borderStrong,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: colors.surfaceAlt,
  },
  groupHeaderExpanded: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  groupHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  groupHeaderTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  groupHeaderTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  groupHeaderSub: {
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  groupChevronWrap: {
    width: 24,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupDropdownBody: {
    padding: 8,
    gap: 8,
  },
  subGroupSection: {
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
    overflow: 'hidden',
  },
  subGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.surface,
  },
  subGroupHeaderTitle: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  groupHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  groupHeaderBtn: {
    width: 28,
    height: 28,
    borderRadius: radii.sm,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemsScroll: {
    flex: 1,
  },
  itemsContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: 32,
    gap: 10,
  },
  loadingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    color: colors.textMuted,
    fontSize: 13,
  },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 76,
    padding: 14,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  lockedItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 76,
    padding: 14,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  lockedSubtitle: {
    color: colors.textDim,
    fontSize: 12,
    marginTop: 4,
    letterSpacing: 0.4,
  },
  lockedItemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowUnlockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(125,211,252,0.3)',
  },
  rowUnlockText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  itemCardPressed: {
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.borderStrong,
  },
  itemLeftPressed: {
    opacity: 0.78,
  },
  itemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    gap: 12,
  },
  categoryIcon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  itemTextContainer: {
    flex: 1,
    minWidth: 0,
  },
  itemTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  itemTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
    flexShrink: 1,
    letterSpacing: -0.2,
  },
  itemSubtitle: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 4,
  },
  groupLabel: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
  },
  itemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  actionBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  copyBtn: {
    backgroundColor: colors.primarySoft,
    borderColor: 'rgba(59,130,246,0.35)',
  },
  deleteBtn: {
    backgroundColor: colors.dangerSoft,
    borderColor: 'rgba(248,113,113,0.28)',
  },
  userBtnText: {
    color: colors.textMuted,
    fontSize: 9,
    fontWeight: '700',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 56,
  },
  emptyIconContainer: {
    width: 72,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.lg,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  emptyDescription: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 8,
    maxWidth: 290,
  },
  emptySecondary: {
    marginTop: 18,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptySecondaryText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '600',
  },
});
