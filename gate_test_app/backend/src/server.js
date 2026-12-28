import dotenv from "dotenv";
import { connectDB, disconnectDB } from "./utils/db.js";
import { ensureSeeded } from "./seed/seedDatabase.js";
import { createApp } from "./app.js";
import { assertJwtSecretForProduction } from "./middleware/auth.js";
import { validateEnv } from "./config/validateEnv.js";
import { startExpirySweeper, stopExpirySweeper } from "./services/timerService.js";

dotenv.config();
assertJwtSecretForProduction();
const envReport = validateEnv();
console.log(JSON.stringify({ level: "info", event: "env_validated", ...envReport }));

const PORT = Number(process.env.PORT) || 5000;

async function boot() {
  await connectDB();
  await ensureSeeded();

  const app = createApp();
  startExpirySweeper(10000);

  const server = app.listen(PORT, () => {
    console.log(`[GATEPrep] Backend server listening on http://localhost:${PORT}`);
  });

  const shutdown = async () => {
    console.log("[GATEPrep] Shutting down gracefully...");
    stopExpirySweeper();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

boot().catch((err) => {
  console.error("[GATEPrep] Fatal startup error:", err);
  process.exit(1);
});
