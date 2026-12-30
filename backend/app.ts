import cors from "cors";
import express, { NextFunction, Request, Response } from "express";

import { connectDatabase } from "./config/db.js";
import authRoutes from "./routes/auth.js";
import backupRoutes from "./routes/backup.js";
import entriesRoutes from "./routes/entries.js";
import recoveryRoutes from "./routes/recovery.js";

const app = express();

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "5mb" }));

app.get("/api-status", (_req, res) => {
  res.json({ status: "OK" });
});

// Everything below needs the database.
app.use(async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await connectDatabase();
    next();
  } catch (error) {
    console.error("Database connection failed:", error);
    res.status(503).json({ message: "Database unavailable. Try again shortly." });
  }
});

app.use("/", authRoutes);
app.use("/", entriesRoutes);
app.use("/", backupRoutes);
app.use("/", recoveryRoutes);

app.use((_req: Request, res: Response) => {
  res.status(404).json({ message: "Not found." });
});

// Malformed JSON and anything a route did not handle: answer in JSON, not HTML.
app.use(
  (
    error: Error & { status?: number },
    _req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    if (res.headersSent) return next(error);
    const status = error.status && error.status < 500 ? error.status : 500;
    if (status === 500) console.error("Unhandled error:", error);
    res.status(status).json({
      message: status === 500 ? "Internal server error." : "Invalid request.",
    });
  },
);

export default app;
