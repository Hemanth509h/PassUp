export type VaultCategory = "login" | "card" | "api_key" | "note";

export interface VaultEntryRecord {
  _id: string;
  userId: string;
  entryID: string;
  title: string;
  category: VaultCategory;
  url?: string;
  username?: string;
  email?: string;
  group?: string;
  /** AES-256-GCM ciphertext — never plaintext */
  password: string;
  notes?: string;
  tags: string[];
  strength?: string;
  favorite: boolean;
  /** AES-256-GCM ciphertext of JSON card details */
  cardDetails?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateVaultEntryInput {
  userId: string;
  entryID?: string;
  title: string;
  category: VaultCategory;
  url?: string;
  username?: string;
  email?: string;
  group?: string;
  password: string;
  notes?: string;
  tags?: string[];
  strength?: string;
  favorite?: boolean;
  cardDetails?: string;
}
