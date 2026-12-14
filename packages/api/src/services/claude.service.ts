import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "crypto";
import { z } from "zod";
import { env } from "../config/env.js";
import type { ClaudeSuggestion, RuleFinding } from "../types/index.js";

const client = new Anthropic({ apiKey: env.CLAUDE_API_KEY });

// In-memory cache (query+schema hash → suggestions)
const cache = new Map<string, ClaudeSuggestion[]>();

const HAIKU_MODEL = "claude-haiku-4-5-20251001";
const SONNET_MODEL = "claude-sonnet-5-5";

const suggestionSchema = z.object({
  type: z.enum(["index", "rewrite", "schema", "general"]),
  title: z.string(),
  description: z.string(),
  sqlRewrite: z.string().optional(),
  estimatedImpact: z.enum(["high", "medium", "low"]),
  confidence: z.enum(["high", "medium", "low"]),
});

const responseSchema = z.object({
  suggestions: z.array(suggestionSchema),
});

const SYSTEM_PROMPT = `You are a PostgreSQL query optimization expert. Analyze the provided SQL query and schema, considering the rule-based findings, and provide actionable optimization suggestions.

Respond with ONLY valid JSON matching this schema:
{
  "suggestions": [
    {
      "type": "index" | "rewrite" | "schema" | "general",
      "title": "Short descriptive title",
      "description": "Detailed explanation of the issue and why this optimization helps",
      "sqlRewrite": "Optional: the rewritten SQL or CREATE INDEX statement",
      "estimatedImpact": "high" | "medium" | "low",
      "confidence": "high" | "medium" | "low"
    }
  ]
}

Examples:

<example>
Input: SELECT * FROM users WHERE email = 'test@example.com' (no index on email, 500k rows)
Response:
{
  "suggestions": [
    {
      "type": "index",
      "title": "Add B-tree index on users.email",
      "description": "The query filters on users.email which has no index. With 500k rows, PostgreSQL must perform a sequential scan reading every row. A B-tree index on email reduces this to an index scan with O(log n) lookup time, typically improving query time from seconds to milliseconds.",
      "sqlRewrite": "CREATE INDEX idx_users_email ON users(email);",
      "estimatedImpact": "high",
      "confidence": "high"
    }
  ]
}
</example>

Focus on practical, specific suggestions. Prioritize high-impact changes. Include the reasoning behind each suggestion.`;

function computeHash(queryText: string, schemaText: string, model: string): string {
  return createHash("sha256")
    .update(`${queryText}|${schemaText}|${model}`)
    .digest("hex");
}

export async function getClaudeSuggestions(
  queryText: string,
  schemaText: string,
  ruleFindings: RuleFinding[],
  deepAnalysis: boolean = false,
): Promise<{ suggestions: ClaudeSuggestion[]; modelUsed: string }> {
  const model = deepAnalysis ? SONNET_MODEL : HAIKU_MODEL;
  const hash = computeHash(queryText, schemaText, model);

  // Check cache
  const cached = cache.get(hash);
  if (cached) {
    return { suggestions: cached, modelUsed: model };
  }

  const findingsText = ruleFindings.length > 0
    ? ruleFindings
        .map((f) => `- [${f.severity}] ${f.title}: ${f.description}`)
        .join("\n")
    : "No issues detected by rule engine.";

  const userMessage = `<query>${queryText}</query>
<schema>${schemaText}</schema>
<findings>
${findingsText}
</findings>

Analyze this query and provide optimization suggestions as JSON.`;

  try {
    const response = await client.messages.create({
      model,
      // Sonnet 5.5 thinks before it answers: thinking counts towards
      // max_tokens, and a custom temperature is rejected with a 400.
      ...(deepAnalysis ? { max_tokens: 16000 } : { max_tokens: 1024, temperature: 0 }),
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userMessage }],
    });

    const text = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("");

    // Parse and validate response
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.warn("Claude response did not contain valid JSON");
      return { suggestions: [], modelUsed: model };
    }

    const parsed = JSON.parse(jsonMatch[0]);
    const validated = responseSchema.safeParse(parsed);

    if (!validated.success) {
      console.warn("Claude response failed validation:", validated.error.issues);
      return { suggestions: [], modelUsed: model };
    }

    // Cache the result
    cache.set(hash, validated.data.suggestions);

    return { suggestions: validated.data.suggestions, modelUsed: model };
  } catch (err) {
    console.error("Claude API error:", err instanceof Error ? err.message : err);
    return { suggestions: [], modelUsed: model };
  }
}
