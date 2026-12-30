import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { Types } from "mongoose";

import User from "../models/User.js";

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Server misconfigured: JWT_SECRET is missing. Set it in the host environment.",
    );
  }
  return "passup_dev_secret_change_in_prod";
}

export const generateToken = (userId: string | Types.ObjectId) => jwt.sign({ id: userId.toString() }, getJwtSecret(), { expiresIn: "30d" });

export const protect = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Not authenticated." });
  }
  let userId: string;
  try {
    userId = (jwt.verify(header.slice(7), getJwtSecret()) as { id: string }).id;
  } catch {
    return res.status(401).json({ message: "Invalid or expired token." });
  }
  try {
    const user = await User.findById(userId).select("-password");
    if (!user) return res.status(401).json({ message: "User not found." });
    req.user = user;
    req.userId = user._id.toString();
  } catch (error) {
    // A database problem is not an expired session: 401 would log the user out.
    console.error("Auth lookup failed:", error);
    return res.status(503).json({ message: "Service unavailable. Try again." });
  }
  next();
};
