// Frontend mirror of backend types from @sqlens/api/src/types
// Keep in sync with the backend — only includes types needed by the UI.

// === Severity ===

export type Severity = "info" | "warning" | "critical";

// === Rule Engine ===

export interface RuleFinding {
  ruleId: string;
  severity: Severity;
  title: string;
  description: string;
  location: { table?: string; column?: string };
  suggestedFix?: string;
}

// === Query Plan ===

export type PlanNodeType =
  | "Seq Scan"
  | "Index Scan"
  | "Hash Join"
  | "Nested Loop"
  | "Merge Join"
  | "Sort"
  | "Aggregate"
  | "Filter"
  | "Limit"
  | "Result";

export interface PlanNode {
  id: string;
  type: PlanNodeType;
  table?: string;
  estimatedRows: number;
  estimatedCost: number;
  details: string;
  children: PlanNode[];
  warnings: string[];
}

// === Claude Suggestions ===

export interface ClaudeSuggestion {
  type: "index" | "rewrite" | "schema" | "general";
  title: string;
  description: string;
  sqlRewrite?: string;
  estimatedImpact: "high" | "medium" | "low";
  confidence: "high" | "medium" | "low";
}

// === Analysis ===

export interface AnalysisResult {
  id?: string;
  queryText: string;
  schemaText: string;
  ruleResults: RuleFinding[];
  estimatedPlan: PlanNode;
  claudeSuggestions: ClaudeSuggestion[];
  modelUsed?: string;
  createdAt?: string;
}

/** Lightweight item returned by the list endpoint. */
export interface AnalysisListItem {
  id: string;
  queryText: string;
  ruleCount: number;
  severityCounts: Record<Severity, number>;
  modelUsed?: string;
  createdAt: string;
}

// === Requests ===

export interface AnalyzeRequest {
  queryText: string;
  schemaText: string;
  options?: {
    deepAnalysis?: boolean;
    estimatedRowCounts?: Record<string, number>;
  };
}
