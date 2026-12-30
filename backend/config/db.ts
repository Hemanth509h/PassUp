import mongoose from "mongoose";

let connecting: Promise<unknown> | undefined;

/** Connect on first use and share the connection between requests. */
export async function connectDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 1) return;
  if (!connecting) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGODB_URI is not set.");
    connecting = mongoose
      .connect(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 10_000 })
      .finally(() => {
        connecting = undefined;
      });
  }
  await connecting;
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}
