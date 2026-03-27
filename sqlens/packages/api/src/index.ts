import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";
import healthRoutes from "./routes/health.routes.js";
import analysisRoutes from "./routes/analysis.routes.js";

const app = express();

app.use(helmet());
app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
app.use(express.json({ limit: "1mb" }));

app.use("/api", healthRoutes);
app.use("/api", analysisRoutes);

app.use(errorHandler);

app.listen(env.PORT, () => {
  console.log(`SQLens API running on port ${env.PORT}`);
});

export default app;
