import crypto from "crypto";
import mongoose, { ClientSession, Model, Schema, Types } from "mongoose";

import type {
  CreateVaultEntryInput,
  VaultCategory,
  VaultEntryRecord,
} from "./types.js";

/**
 * Vault entries. Passwords and card details are stored as ciphertext.
 * Master Key is NEVER stored here.
 */
export interface IVaultEntry {
  _id: string;
  userId: Types.ObjectId;
  entryID: string;
  title: string;
  category: VaultCategory;
  url?: string;
  username?: string;
  email?: string;
  group?: string | null;
  password: string;
  notes?: string;
  tags: string[];
  strength?: string;
  favorite: boolean;
  cardDetails?: string;
  createdAt: Date;
  updatedAt: Date;
}

const vaultEntrySchema = new Schema<IVaultEntry>(
  {
    _id: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    entryID: {
      type: String,
      required: true,
      default: () => crypto.randomUUID(),
    },
    title: { type: String, required: true },
    category: {
      type: String,
      enum: ["login", "card", "api_key", "note"],
      default: "login",
    },
    url: { type: String },
    username: { type: String },
    email: { type: String },
    group: { type: String },
    password: { type: String, required: true },
    notes: { type: String },
    tags: [{ type: String }],
    strength: { type: String },
    favorite: { type: Boolean, default: false },
    cardDetails: { type: String },
  },
  { timestamps: true, _id: false },
);

vaultEntrySchema.index({ userId: 1, entryID: 1 }, { unique: true });

export const VaultEntry: Model<IVaultEntry> =
  mongoose.models.VaultEntry ||
  mongoose.model<IVaultEntry>("VaultEntry", vaultEntrySchema);

const toIso = (value: unknown): string =>
  value instanceof Date ? value.toISOString() : String(value ?? "");

function toRecord(doc: any): VaultEntryRecord {
  return {
    _id: String(doc._id),
    userId: String(doc.userId),
    entryID: doc.entryID ?? String(doc._id),
    title: doc.title,
    category: doc.category ?? "login",
    url: doc.url ?? undefined,
    username: doc.username ?? undefined,
    email: doc.email ?? undefined,
    group: doc.group ?? undefined,
    password: doc.password,
    notes: doc.notes ?? undefined,
    tags: doc.tags ?? [],
    strength: doc.strength ?? undefined,
    favorite: Boolean(doc.favorite),
    cardDetails: doc.cardDetails ?? undefined,
    createdAt: toIso(doc.createdAt),
    updatedAt: toIso(doc.updatedAt),
  };
}

/**
 * Older entries have an ObjectId _id and newer ones a UUID string. The schema
 * casts _id to a string, which never matches an ObjectId, so single-entry
 * lookups go to the driver directly and accept both forms.
 */
function entryFilter(id: string, userId: string) {
  const ids: unknown[] = [id];
  if (/^[0-9a-f]{24}$/i.test(id)) ids.push(new Types.ObjectId(id));
  return { _id: { $in: ids }, userId: new Types.ObjectId(userId) } as any;
}

export async function listEntries(
  userId: string,
  session?: ClientSession,
): Promise<VaultEntryRecord[]> {
  const docs = await VaultEntry.find({ userId })
    .session(session ?? null)
    .sort({ createdAt: -1 })
    .lean();
  return docs.map(toRecord);
}

export async function findEntry(
  id: string,
  userId: string,
): Promise<VaultEntryRecord | null> {
  const doc = await VaultEntry.collection.findOne(entryFilter(id, userId));
  return doc ? toRecord(doc) : null;
}

export async function createEntry(
  input: CreateVaultEntryInput,
): Promise<VaultEntryRecord> {
  const doc = await VaultEntry.create({
    ...input,
    _id: crypto.randomUUID(),
    entryID: input.entryID || crypto.randomUUID(),
  });
  return toRecord(doc.toObject());
}

export type VaultEntryPatch = Partial<{
  title: string;
  category: VaultCategory;
  url: string | null;
  username: string | null;
  email: string | null;
  group: string | null;
  password: string;
  notes: string | null;
  tags: string[];
  strength: string | null;
  favorite: boolean;
  cardDetails: string | null;
}>;

export async function updateEntry(
  id: string,
  userId: string,
  patch: VaultEntryPatch,
  session?: ClientSession,
): Promise<VaultEntryRecord | null> {
  const doc = await VaultEntry.collection.findOneAndUpdate(
    entryFilter(id, userId),
    { $set: { ...patch, updatedAt: new Date() } },
    { returnDocument: "after", session },
  );
  return doc ? toRecord(doc) : null;
}

export async function deleteEntry(
  id: string,
  userId: string,
): Promise<boolean> {
  const result = await VaultEntry.collection.deleteOne(entryFilter(id, userId));
  return result.deletedCount > 0;
}

export async function deleteAllEntries(
  userId: string,
  session?: ClientSession,
): Promise<number> {
  const result = await VaultEntry.deleteMany({ userId }, { session });
  return result.deletedCount || 0;
}
