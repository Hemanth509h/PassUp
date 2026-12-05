import type { VaultItem } from '../app/types';

export type ParsedGroupPath = {
  group: string;
  subGroup: string;
  fullPath: string;
};

/** Parse a stored group string ("Group" or "Group / SubGroup") into parts. */
export function parseGroupPath(raw?: string | null): ParsedGroupPath {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return { group: '', subGroup: '', fullPath: '' };
  }
  const slashIndex = trimmed.indexOf('/');
  if (slashIndex === -1) {
    return { group: trimmed, subGroup: '', fullPath: trimmed };
  }
  const group = trimmed.slice(0, slashIndex).trim();
  const subGroup = trimmed.slice(slashIndex + 1).trim();
  if (!group) {
    return { group: subGroup, subGroup: '', fullPath: subGroup };
  }
  if (!subGroup) {
    return { group, subGroup: '', fullPath: group };
  }
  return {
    group,
    subGroup,
    fullPath: `${group} / ${subGroup}`,
  };
}

/** Format parent group and optional sub group into the stored group path. */
export function formatGroupPath(group?: string | null, subGroup?: string | null): string {
  const g = (group ?? '').trim().replace(/\s*\/\s*/g, ' ');
  const s = (subGroup ?? '').trim().replace(/\s*\/\s*/g, ' ');
  if (!g) return '';
  if (!s) return g;
  return `${g} / ${s}`;
}

export type GroupHierarchy = {
  parentGroups: string[];
  subGroupsByParent: Record<string, string[]>;
  allGroupPaths: string[];
};

/** Build sorted parent groups and subgroup lists from vault items. */
export function getGroupHierarchy(items: VaultItem[]): GroupHierarchy {
  const parentSet = new Set<string>();
  const subMap = new Map<string, Set<string>>();
  const pathSet = new Set<string>();

  for (const item of items) {
    const parsed = parseGroupPath(item.group);
    if (!parsed.group) continue;
    parentSet.add(parsed.group);
    pathSet.add(parsed.fullPath);
    if (parsed.subGroup) {
      let subs = subMap.get(parsed.group);
      if (!subs) {
        subs = new Set<string>();
        subMap.set(parsed.group, subs);
      }
      subs.add(parsed.subGroup);
    }
  }

  const parentGroups = [...parentSet].sort((a, b) => a.localeCompare(b));
  const subGroupsByParent: Record<string, string[]> = {};
  for (const parent of parentGroups) {
    const subs = subMap.get(parent);
    subGroupsByParent[parent] = subs
      ? [...subs].sort((a, b) => a.localeCompare(b))
      : [];
  }
  const allGroupPaths = [...pathSet].sort((a, b) => a.localeCompare(b));

  return { parentGroups, subGroupsByParent, allGroupPaths };
}
