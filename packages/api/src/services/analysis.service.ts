import { parseSQL, parseMultipleSQL } from "./sql-parser.service.js";
import { analyzeSchema } from "./schema-analyzer.service.js";
import { runRules } from "./rule-engine.service.js";
import { estimatePlan } from "./plan-estimator.service.js";
import { getClaudeSuggestions } from "./claude.service.js";
import type {
  AnalysisResult,
  AnalyzeRequest,
  RuleFinding,
} from "../types/index.js";

/**
 * Run the full analysis pipeline: parse → schema → rules → plan.
 * Claude integration will be added in Phase 3.
 */
export async function analyzeQuery(
  request: AnalyzeRequest,
): Promise<AnalysisResult> {
  const { queryText, schemaText, options } = request;

  // 1. Parse schema
  const schema = await analyzeSchema(
    schemaText,
    options?.estimatedRowCounts,
  );

  // 2. Parse query (support multiple semicolon-separated queries for N+1)
  const queries = await parseMultipleSQL(queryText);
  if (queries.length === 0) {
    throw new AnalysisError("No valid SELECT statements found in input");
  }

  // Use the first query as the primary analysis target
  const primaryQuery = queries[0];

  // 3. Run rule engine
  let ruleResults: RuleFinding[] = runRules(primaryQuery, schema);

  // Check for N+1 pattern across multiple queries
  if (queries.length > 1) {
    const n1Findings = detectMultiQueryN1(queries);
    ruleResults = [...n1Findings, ...ruleResults];
  }

  // 4. Estimate query plan
  const estimatedPlan = estimatePlan(primaryQuery, schema);

  // 5. Claude AI suggestions (only if rule findings exist)
  const deepAnalysis = options?.deepAnalysis ?? false;
  const { suggestions: claudeSuggestions, modelUsed } =
    ruleResults.length > 0
      ? await getClaudeSuggestions(queryText, schemaText, ruleResults, deepAnalysis)
      : { suggestions: [], modelUsed: undefined };

  return {
    queryText,
    schemaText,
    ruleResults,
    estimatedPlan,
    claudeSuggestions,
    modelUsed,
  };
}

/**
 * Detect N+1 pattern across multiple queries by checking structural similarity.
 * Queries are structurally similar if they have the same tables, joins, and
 * column references, differing only in WHERE clause values.
 */
function detectMultiQueryN1(queries: import("../types/index.js").ParsedQuery[]): RuleFinding[] {
  if (queries.length < 3) return [];

  // Build a structural fingerprint for each query
  const fingerprints = queries.map((q) => {
    const tables = q.tables
      .map((t) => t.name)
      .sort()
      .join(",");
    const cols = q.columns
      .map((c) => `${c.table ?? ""}.${c.column}`)
      .sort()
      .join(",");
    const whereColumns = q.whereConditions
      .map((w) => `${w.column.table ?? ""}.${w.column.column}`)
      .sort()
      .join(",");
    return `${tables}|${cols}|${whereColumns}`;
  });

  // Group by fingerprint
  const groups = new Map<string, number>();
  for (const fp of fingerprints) {
    groups.set(fp, (groups.get(fp) ?? 0) + 1);
  }

  const findings: RuleFinding[] = [];
  for (const [, count] of groups) {
    if (count >= 3) {
      const sampleTable = queries[0].tables[0]?.name ?? "unknown";
      findings.push({
        ruleId: "n-plus-one-multi",
        severity: "critical",
        title: `N+1 query pattern detected (${count} similar queries)`,
        description: `Found ${count} structurally identical queries that differ only in WHERE clause values. This is a classic N+1 pattern — consider using a single query with IN clause or a JOIN.`,
        location: { table: sampleTable },
        suggestedFix: `Combine into a single query using WHERE column IN (value1, value2, ...) or use a JOIN`,
      });
    }
  }

  return findings;
}

export class AnalysisError extends Error {
  constructor(
    message: string,
    public status: number = 400,
  ) {
    super(message);
    this.name = "AnalysisError";
  }
}
