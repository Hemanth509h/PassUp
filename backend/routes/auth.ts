import express from "express";

import { generateToken, protect } from "../middleware/auth.js";
import User from "../models/User.js";
import { errorMessage } from "../utils/errors.js";

const router = express.Router();

const userPayload = (user: {
  _id: unknown;
  email: string;
  name: string;
}) => ({
  _id: user._id,
  id: String(user._id),
  email: user.email,
  name: user.name,
});

router.post("/register", async (req, res) => {
  const { email, password, name } = req.body || {};
  if (!email || !password) {
    return res
      .status(400)
      .json({ message: "Email and password are required." });
  }
  if (typeof password !== "string" || password.length < 8) {
    return res
      .status(400)
      .json({ message: "Password must be at least 8 characters." });
  }
  try {
    const normalizedEmail = String(email).toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ message: "Enter a valid email address." });
    }
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ message: "An account with this email already exists." });
    }
    const user = await User.create({
      email: normalizedEmail,
      password,
      name: (typeof name === "string" && name.trim()) || normalizedEmail.split("@")[0],
    });
    res.status(201).json({
      token: generateToken(user._id),
      user: userPayload(user),
    });
  } catch (error) {
    res.status(500).json({ message: errorMessage(error) });
  }
});

router.post("/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password)
    return res
      .status(400)
      .json({ message: "Email and password are required." });
  try {
    const user = await User.findOne({
      email: String(email).toLowerCase().trim(),
    });
    if (!user || !(await user.comparePassword(password)))
      return res.status(401).json({ message: "Invalid email or password." });
    res.json({ token: generateToken(user._id), user: userPayload(user) });
  } catch (error) {
    res.status(500).json({ message: errorMessage(error) });
  }
});

router.post("/logout", (_req, res) =>
  res.json({ message: "Logged out successfully." }),
);

router.post("/forgot-password", (_req, res) => {
  // No email provider is configured, so never claim that a message was sent.
  res.status(501).json({
    message: "Password reset by email is not available yet.",
  });
});

router.get("/me", protect, (req, res) => res.json(userPayload(req.user!)));

router.patch("/profile", protect, async (req, res) => {
  const { name, password, currentPassword, email } = req.body || {};
  try {
    const user = await User.findById(req.user!._id);
    if (!user) return res.status(404).json({ message: "User not found." });
    if (name !== undefined) user.name = name;

    if (email !== undefined) {
      const normalizedEmail = String(email).toLowerCase().trim();
      if (!normalizedEmail || !normalizedEmail.includes("@")) {
        return res.status(400).json({ message: "A valid email is required." });
      }
      if (!currentPassword) {
        return res
          .status(400)
          .json({ message: "Current password required to change email." });
      }
      if (!(await user.comparePassword(currentPassword))) {
        return res
          .status(401)
          .json({ message: "Current password is incorrect." });
      }
      const taken = await User.findOne({
        email: normalizedEmail,
        _id: { $ne: user._id },
      });
      if (taken) {
        return res
          .status(409)
          .json({ message: "An account with this email already exists." });
      }
      user.email = normalizedEmail;
    }

    if (password) {
      if (!currentPassword)
        return res.status(400).json({ message: "Current password required." });
      if (!(await user.comparePassword(currentPassword)))
        return res
          .status(401)
          .json({ message: "Current password is incorrect." });
      if (typeof password !== "string" || password.length < 8)
        return res
          .status(400)
          .json({ message: "Password must be at least 8 characters." });
      user.password = password;
    }
    await user.save();
    res.json(userPayload(user));
  } catch (error) {
    res.status(500).json({ message: errorMessage(error) });
  }
});

export default router;
