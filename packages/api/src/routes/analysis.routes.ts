import { Router } from "express";
import { z } from "zod";
import { analyzeQuery, AnalysisError } from "../services/analysis.service.js";
import { optionalAuth, requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { supabase } from "../config/supabase.js";
import { nanoid } from "nanoid";
import type { AuthenticatedRequest } from "../middleware/auth.js";

const router = Router();

const DAY_MS = 24 * 60 * 60 * 1000;

const standardLimit = rateLimit({
  name: "analyze-standard",
  windowMs: DAY_MS,
  max: 30,
});

const deepLimit = rateLimit({
  name: "analyze-deep",
  windowMs: DAY_MS,
  max: 3,
});

// === Validation schemas ===

const analyzeSchema = z.object({
  queryText: z.string().min(1).max(10000),
  schemaText: z.string().min(1).max(20000),
  options: z
    .object({
      deepAnalysis: z.boolean().optional(),
      estimatedRowCounts: z.record(z.number().positive()).optional(),
    })
    .optional(),
});

// === POST /api/analyze ===

router.post(
  "/analyze",
  optionalAuth,
  (req, res, next) => {
    const body = analyzeSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.issues });
      return;
    }
    // Apply appropriate rate limit
    const limiter = body.data.options?.deepAnalysis ? deepLimit : standardLimit;
    limiter(req as AuthenticatedRequest, res, next);
  },
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = analyzeSchema.parse(req.body);
      const result = await analyzeQuery(body);

      // Persist if authenticated
      if (req.userId) {
        const { data, error } = await supabase
          .from("analyses")
          .insert({
            user_id: req.userId,
            query_text: body.queryText,
            schema_text: body.schemaText,
            rule_results: result.ruleResults,
            estimated_plan: result.estimatedPlan,
            claude_suggestions: result.claudeSuggestions,
            model_used: result.modelUsed ?? null,
          })
          .select("id, share_id")
          .single();

        if (!error && data) {
          result.id = data.id;
        }
      }

      res.json(result);
    } catch (err) {
      if (err instanceof AnalysisError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      next(err);
    }
  },
);

// === GET /api/analyses ===

router.get("/analyses", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { data, error } = await supabase
      .from("analyses")
      .select("id, query_text, schema_text, rule_results, created_at")
      .eq("user_id", req.userId!)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      res.status(500).json({ error: "Failed to fetch analyses" });
      return;
    }

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// === GET /api/analysis/:id ===

router.get("/analysis/:id", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { data, error } = await supabase
      .from("analyses")
      .select("*")
      .eq("id", req.params.id)
      .eq("user_id", req.userId!)
      .single();

    if (error || !data) {
      res.status(404).json({ error: "Analysis not found" });
      return;
    }

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// === POST /api/analysis/:id/share ===

router.post("/analysis/:id/share", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    // Check if share_id already exists
    const { data: existing } = await supabase
      .from("analyses")
      .select("share_id")
      .eq("id", req.params.id)
      .eq("user_id", req.userId!)
      .single();

    if (!existing) {
      res.status(404).json({ error: "Analysis not found" });
      return;
    }

    if (existing.share_id) {
      res.json({ shareId: existing.share_id });
      return;
    }

    const shareId = nanoid(12);
    const { error } = await supabase
      .from("analyses")
      .update({ share_id: shareId })
      .eq("id", req.params.id)
      .eq("user_id", req.userId!);

    if (error) {
      res.status(500).json({ error: "Failed to generate share link" });
      return;
    }

    res.json({ shareId });
  } catch (err) {
    next(err);
  }
});

// === GET /api/shared/:shareId ===

router.get("/shared/:shareId", async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from("analyses")
      .select(
        "id, query_text, schema_text, rule_results, estimated_plan, claude_suggestions, model_used, created_at",
      )
      .eq("share_id", req.params.shareId)
      .single();

    if (error || !data) {
      res.status(404).json({ error: "Shared analysis not found" });
      return;
    }

    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
