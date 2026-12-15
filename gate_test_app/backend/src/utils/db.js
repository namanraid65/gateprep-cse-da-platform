import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let memoryServer = null;

export async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  const envUri = (process.env.MONGODB_URI || "").trim();
  if (envUri) {
    await mongoose.connect(envUri);
    console.log(`[DB] Connected to external MongoDB: ${envUri.replace(/\/\/.*@/, "//***@")}`);
    return mongoose.connection;
  }

  // Try connecting to standard local mongod if already running
  const localUri = "mongodb://127.0.0.1:27017/gateprep";
  try {
    await mongoose.connect(localUri, { serverSelectionTimeoutMS: 1200 });
    console.log("[DB] Connected to local MongoDB at 127.0.0.1:27017/gateprep");
    return mongoose.connection;
  } catch {
    // Launch managed persistent MongoDB instance using wiredTiger on disk
    const dbPath = path.resolve(__dirname, "../../db_data");
    fs.mkdirSync(dbPath, { recursive: true });
    memoryServer = await MongoMemoryServer.create({
      instance: {
        dbName: "gateprep",
        dbPath,
        storageEngine: "wiredTiger",
      },
    });
    const uri = memoryServer.getUri("gateprep");
    await mongoose.connect(uri);
    console.log(`[DB] Connected to persistent managed MongoDB (wiredTiger @ ${dbPath})`);
    return mongoose.connection;
  }
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
