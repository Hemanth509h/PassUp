import express from "express";

import { protect } from "../middleware/auth.js";
import {
  MasterKeyEntry,
  VaultEntry,
  createEntry,
  listEntries,
} from "../models/index.js";
import { decryptText, getMasterKey, matchesVerifier } from "../utils/crypto.js";
import { errorMessage } from "../utils/errors.js";

const router = express.Router();
const CATEGORIES = ["login", "card", "api_key", "note"];
const optionalText = (value: unknown) =>
  typeof value === "string" && value ? value : undefined;

/** Passwords and card details leave the server still encrypted. */
router.get("/backup", protect, async (req, res) => {
  try {
    const entries = await listEntries(req.userId!);
    res.json({
      status: "success",
      backup: {
        app: "passup",
        version: 2,
        exportedAt: new Date().toISOString(),
        entries: entries.map(({ _id, userId, ...entry }) => entry),
      },
    });
  } catch (error) {
    res.status(500).json({ status: "error", message: errorMessage(error) });
  }
});

/** Adds missing entries. Existing ones are kept, never overwritten. */
router.post("/backup/restore", protect, async (req, res) => {
  const masterKey = getMasterKey(req);
  const entries = req.body?.backup?.entries;
  if (!masterKey || req.body?.backup?.app !== "passup" || !Array.isArray(entries)) {
    return res.status(400).json({
      status: "error",
      message: "Unlock the vault and choose a PassUp backup file.",
    });
  }
  try {
    const userId = req.userId!;
    const verifier = await MasterKeyEntry.findOne({ userId });
    if (!matchesVerifier(verifier?.masterkeyencrypt, masterKey)) {
      return res
        .status(400)
        .json({ status: "error", message: "Incorrect Master Key" });
    }

    // Check the whole file before writing anything.
    for (const entry of entries) {
      try {
        if (
          typeof entry.title !== "string" ||
          typeof entry.entryID !== "string" ||
          !CATEGORIES.includes(entry.category)
        ) {
          throw new Error("Invalid entry");
        }
        decryptText(entry.password, masterKey);
        if (entry.cardDetails) decryptText(entry.cardDetails, masterKey);
      } catch {
        return res.status(400).json({
          status: "error",
          message:
            "This backup is damaged or was made with a different Master Key. Nothing was restored.",
        });
      }
    }

    const existing = new Set(
      (await VaultEntry.find({ userId }).select("entryID").lean()).map(
        (entry) => entry.entryID,
      ),
    );
    let restored = 0;
    for (const entry of entries) {
      if (existing.has(entry.entryID)) continue;
      existing.add(entry.entryID);
      await createEntry({
        userId,
        entryID: entry.entryID,
        title: entry.title,
        category: entry.category,
        url: optionalText(entry.url),
        username: optionalText(entry.username),
        email: optionalText(entry.email),
        group: optionalText(entry.group),
        password: entry.password,
        notes: optionalText(entry.notes),
        tags: Array.isArray(entry.tags) ? entry.tags.map(String) : [],
        strength: optionalText(entry.strength),
        favorite: Boolean(entry.favorite),
        cardDetails: optionalText(entry.cardDetails),
      });
      restored += 1;
    }
    res.json({
      status: "success",
      restored,
      skipped: entries.length - restored,
    });
  } catch (error) {
    console.error("Restore error:", error);
    res.status(500).json({ status: "error", message: errorMessage(error) });
  }
});

export default router;
