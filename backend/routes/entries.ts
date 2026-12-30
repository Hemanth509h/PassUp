import express from "express";
import mongoose from "mongoose";

import { protect } from "../middleware/auth.js";
import {
  MasterKeyEntry,
  createEntry,
  deleteEntry,
  findEntry,
  listEntries,
  updateEntry,
} from "../models/index.js";
import type { VaultEntryPatch } from "../models/MongoVault.js";
import type { VaultCategory, VaultEntryRecord } from "../models/index.js";
import {
  MASTER_KEY_VERIFY,
  decryptText,
  encryptText,
  getMasterKey,
  matchesVerifier,
} from "../utils/crypto.js";
import { errorMessage } from "../utils/errors.js";

const router = express.Router();

const estimateStrength = (password: string): string => {
  if (!password) return "Weak";
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  if (score <= 2) return "Weak";
  if (score <= 4) return "Medium";
  return "Strong";
};

const decryptEntry = (
  entry: VaultEntryRecord,
  masterKey: string,
): Record<string, unknown> => {
  const entryObj: Record<string, unknown> = { ...entry };
  try {
    if (typeof entryObj.password === "string" && entryObj.password) {
      entryObj.password = decryptText(entryObj.password, masterKey);
    }
  } catch (err) {
    console.error(`Failed to decrypt password for entry ${entryObj._id}:`, err);
    // Never hand ciphertext back as if it were the password.
    entryObj.password = undefined;
    entryObj.decryptFailed = true;
  }
  try {
    if (typeof entryObj.cardDetails === "string" && entryObj.cardDetails) {
      entryObj.cardDetails = JSON.parse(
        decryptText(entryObj.cardDetails, masterKey),
      );
    }
  } catch {
    entryObj.cardDetails = undefined;
    entryObj.decryptFailed = true;
  }
  return entryObj;
};

router.get("/entries", protect, async (req, res) => {
  try {
    const entries = await listEntries(req.userId!);
    const masterKey = getMasterKey(req);

    if (masterKey) {
      const decryptedEntries = entries.map((entry) =>
        decryptEntry(entry, masterKey),
      );
      return res.json({ status: "success", entries: decryptedEntries });
    }

    const lockedEntries = entries.map((entry) => ({
      _id: entry._id,
      entryID: entry.entryID,
      title: entry.title,
      category: entry.category || "login",
      favorite: Boolean(entry.favorite),
      tags: entry.tags || [],
      group: entry.group,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      locked: true,
    }));

    res.json({ status: "success", entries: lockedEntries, locked: true });
  } catch (error) {
    console.error("Fetch entries error:", error);
    res.status(500).json({ status: "error", message: errorMessage(error) });
  }
});

router.post("/entries", protect, async (req, res) => {
  const {
    entryID,
    title,
    category = "login",
    url,
    username,
    email,
    group,
    password,
    notes,
    tags,
    strength,
    favorite,
    cardDetails,
  } = req.body || {};

  if (!title) {
    return res.status(400).json({
      status: "error",
      message: "Title is required",
    });
  }

  if (category === "login" || category === "api_key") {
    if (!password || (!username && !email)) {
      return res.status(400).json({
        status: "error",
        message: "Password and either Username or Email are required",
      });
    }
  }

  if (category === "note" && !notes) {
    return res.status(400).json({
      status: "error",
      message: "Notes content is required",
    });
  }

  if (category === "card" && !cardDetails?.cardNumber) {
    return res.status(400).json({
      status: "error",
      message: "Card number is required",
    });
  }

  const masterKey = getMasterKey(req);
  if (!masterKey) {
    return res
      .status(400)
      .json({ status: "error", message: "Master Key header is required" });
  }

  try {
    const secret =
      password ||
      (category === "card" ? cardDetails.cardNumber : notes) ||
      "secure-note";

    const entry = await createEntry({
      userId: req.userId!,
      entryID:
        typeof entryID === "string" && entryID.trim()
          ? entryID.trim()
          : undefined,
      title,
      category: category as VaultCategory,
      url,
      username,
      email,
      group:
        typeof group === "string" && group.trim() ? group.trim() : undefined,
      password: encryptText(secret, masterKey),
      notes,
      tags: tags || [],
      strength: strength || estimateStrength(password || ""),
      favorite: Boolean(favorite),
      cardDetails: cardDetails
        ? encryptText(JSON.stringify(cardDetails), masterKey)
        : undefined,
    });

    res.json({ status: "success", entry: decryptEntry(entry, masterKey) });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      return res
        .status(409)
        .json({ status: "error", message: "This entry already exists." });
    }
    console.error("Create entry error:", error);
    res.status(500).json({ status: "error", message: errorMessage(error) });
  }
});

router.put("/entries/:id", protect, async (req, res) => {
  const {
    title,
    category,
    url,
    username,
    email,
    group,
    password,
    notes,
    tags,
    strength,
    favorite,
    cardDetails,
  } = req.body || {};

  const entryId = String(req.params.id);

  try {
    const existing = await findEntry(entryId, req.userId!);
    if (!existing) {
      return res
        .status(404)
        .json({ status: "error", message: "Entry not found" });
    }

    const masterKey = getMasterKey(req);
    const patch: VaultEntryPatch = {};

    if (title !== undefined) patch.title = title;
    if (category !== undefined) patch.category = category as VaultCategory;
    if (url !== undefined) patch.url = url;
    if (username !== undefined) patch.username = username;
    if (email !== undefined) patch.email = email;
    if (group !== undefined) {
      patch.group = typeof group === "string" && group.trim()
        ? group.trim()
        : null;
    }
    if (notes !== undefined) patch.notes = notes;
    if (tags !== undefined) patch.tags = tags;
    if (favorite !== undefined) patch.favorite = Boolean(favorite);

    if (password !== undefined) {
      if (!masterKey) {
        return res.status(400).json({
          status: "error",
          message: "Master Key header is required to update password",
        });
      }
      patch.password = encryptText(password, masterKey);
      patch.strength = strength || estimateStrength(password);
    }

    if (cardDetails !== undefined) {
      if (!masterKey) {
        return res.status(400).json({
          status: "error",
          message: "Master Key header is required to update card details",
        });
      }
      patch.cardDetails = encryptText(JSON.stringify(cardDetails), masterKey);
      if (!password && cardDetails.cardNumber) {
        patch.password = encryptText(cardDetails.cardNumber, masterKey);
      }
    }

    const entry = await updateEntry(entryId, req.userId!, patch);
    if (!entry) {
      return res
        .status(404)
        .json({ status: "error", message: "Entry not found" });
    }

    const payload = masterKey ? decryptEntry(entry, masterKey) : { ...entry };
    res.json({ status: "success", entry: payload });
  } catch (error) {
    console.error("Update entry error:", error);
    res.status(500).json({ status: "error", message: errorMessage(error) });
  }
});

router.delete("/entries/:id", protect, async (req, res) => {
  try {
    if (!(await deleteEntry(String(req.params.id), req.userId!))) {
      return res
        .status(404)
        .json({ status: "error", message: "Entry not found" });
    }
    res.json({ status: "success", message: "Entry deleted successfully" });
  } catch (error) {
    console.error("Delete entry error:", error);
    res.status(500).json({ status: "error", message: errorMessage(error) });
  }
});

router.get("/password/:id", protect, async (req, res) => {
  try {
    const masterKey = getMasterKey(req);
    if (!masterKey) {
      return res
        .status(400)
        .json({ status: "error", message: "Master Key header is required" });
    }
    const entry = await findEntry(String(req.params.id), req.userId!);
    if (!entry) {
      return res
        .status(404)
        .json({ status: "error", message: "Entry not found" });
    }
    const decrypted = decryptText(entry.password, masterKey);
    res.json({ status: "success", data: decrypted });
  } catch (error) {
    console.error("Get password error:", error);
    res.status(500).json({ status: "error", message: errorMessage(error) });
  }
});

/** The database is the only store, so a sync just reports its current state. */
router.post("/sync", protect, async (req, res) => {
  try {
    const entries = await listEntries(req.userId!);
    res.json({
      status: "success",
      message: "Vault is up to date",
      pushed: 0,
      pulled: entries.length,
      lastSyncTime: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Sync error:", error);
    res.status(500).json({ status: "error", message: errorMessage(error) });
  }
});

router.get("/check-master-key", protect, async (req, res) => {
  const masterKey = getMasterKey(req);
  if (!masterKey) {
    return res
      .status(400)
      .json({ status: "error", message: "Master Key header is required" });
  }
  try {
    let entry = await MasterKeyEntry.findOne({ userId: req.userId });

    if (!entry) {
      if (masterKey.length < 8) {
        return res.status(400).json({
          status: "error",
          message: "Master key must be at least 8 characters.",
        });
      }
      const encrypted = encryptText(MASTER_KEY_VERIFY, masterKey);
      entry = await MasterKeyEntry.create({
        userId: req.userId,
        masterkeyencrypt: encrypted,
      });
      return res.json({
        status: "success",
        message: "Master key set up successfully",
        isNew: true,
        data: encrypted,
      });
    }

    try {
      const decrypted = decryptText(entry.masterkeyencrypt!, masterKey);
      if (decrypted === MASTER_KEY_VERIFY) {
        return res.json({
          status: "success",
          message: "Master key verified",
          isNew: false,
          data: entry.masterkeyencrypt,
        });
      }
      return res
        .status(400)
        .json({ status: "error", message: "Incorrect Master Key" });
    } catch {
      return res
        .status(400)
        .json({ status: "error", message: "Incorrect Master Key" });
    }
  } catch (error) {
    console.error("Check master key error:", error);
    return res
      .status(500)
      .json({ status: "error", message: "Internal server error" });
  }
});

router.get("/master-key-status", protect, async (req, res) => {
  try {
    const entry = await MasterKeyEntry.findOne({ userId: req.userId });
    res.json({
      status: "success",
      hasMasterKey: Boolean(entry?.masterkeyencrypt),
    });
  } catch (error) {
    res.status(500).json({ status: "error", message: errorMessage(error) });
  }
});

router.post("/update-master-key", protect, async (req, res) => {
  const { oldMasterKey, newMasterKey } = req.body || {};
  if (
    typeof oldMasterKey !== "string" ||
    typeof newMasterKey !== "string" ||
    !oldMasterKey
  ) {
    return res.status(400).json({
      status: "error",
      message: "Current master key and new master key are required.",
    });
  }
  if (newMasterKey.length < 8) {
    return res.status(400).json({
      status: "error",
      message: "New master key must be at least 8 characters.",
    });
  }
  try {
    const userId = req.userId!;
    const verifier = await MasterKeyEntry.findOne({ userId });
    if (!verifier) {
      return res.status(400).json({
        status: "error",
        message: "No Master Key is set yet. Unlock the vault to create one.",
      });
    }
    if (!matchesVerifier(verifier.masterkeyencrypt, oldMasterKey)) {
      return res.status(400).json({
        status: "error",
        message: "Incorrect current Master Key.",
      });
    }

    // All or nothing. Changing the verifier while an entry still uses the old
    // key would make that entry unreadable forever.
    const unreadable: string[] = [];
    await mongoose.connection.transaction(async (session) => {
      unreadable.length = 0;
      const patches: { id: string; patch: VaultEntryPatch }[] = [];
      for (const item of await listEntries(userId, session)) {
        try {
          patches.push({
            id: item._id,
            patch: {
              password: encryptText(
                decryptText(item.password, oldMasterKey),
                newMasterKey,
              ),
              ...(item.cardDetails && {
                cardDetails: encryptText(
                  decryptText(item.cardDetails, oldMasterKey),
                  newMasterKey,
                ),
              }),
            },
          });
        } catch {
          unreadable.push(item.title);
        }
      }
      if (unreadable.length > 0) return;
      for (const { id, patch } of patches) {
        if (!(await updateEntry(id, userId, patch, session))) {
          throw new Error("An entry changed during the update. Try again.");
        }
      }
      await MasterKeyEntry.updateOne(
        { _id: verifier._id },
        { masterkeyencrypt: encryptText(MASTER_KEY_VERIFY, newMasterKey) },
        { session },
      );
    });

    if (unreadable.length > 0) {
      return res.status(409).json({
        status: "error",
        message: `Master key not changed. These items cannot be decrypted with the current key: ${unreadable.join(", ")}. Re-enter their passwords or delete them, then try again.`,
      });
    }
    res.json({ status: "success", message: "Master key updated successfully." });
  } catch (error) {
    console.error("Update master key error:", error);
    res.status(500).json({
      status: "error",
      message: errorMessage(error, "Internal server error."),
    });
  }
});

export default router;
