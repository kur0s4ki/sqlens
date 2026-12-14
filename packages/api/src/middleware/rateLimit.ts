import type { Response, NextFunction } from "express";
import type { AuthenticatedRequest } from "./auth.js";

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const stores = new Map<string, Map<string, RateLimitEntry>>();

function getStore(name: string): Map<string, RateLimitEntry> {
  if (!stores.has(name)) stores.set(name, new Map());
  return stores.get(name)!;
}

/**
 * Creates an in-memory rate limiter middleware.
 */
export function rateLimit(options: {
  name: string;
  windowMs: number;
  max: number;
}) {
  const store = getStore(options.name);

  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const key = req.userId ?? req.ip ?? "anonymous";
    const now = Date.now();
    const entry = store.get(key);

    if (!entry || now > entry.resetAt) {
      store.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (entry.count >= options.max) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      res.set("Retry-After", String(retryAfter));
      res.status(429).json({
        error: "Rate limit exceeded",
        retryAfter,
      });
      return;
    }

    entry.count++;
    next();
  };
}
