import type { ErrorRequestHandler } from "express";

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  console.error(err);
  const status = err.status ?? 500;
  const message =
    process.env.NODE_ENV === "production"
      ? "Internal server error"
      : err.message ?? "Internal server error";
  res.status(status).json({ error: message });
};
