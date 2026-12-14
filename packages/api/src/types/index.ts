// === Schema Types ===

export interface ColumnMetadata {
  name: string;
  typeName: string;
  isNullable: boolean;
  isPrimaryKey: boolean;
  defaultValue?: string;
}

export interface ForeignKeyMetadata {
  columns: string[];
  referencedTable: string;
  referencedColumns: string[];
}

export interface IndexMetadata {
  name: string;
  columns: string[];
  isUnique: boolean;
}

export interface TableMetadata {
  name: string;
  columns: ColumnMetadata[];
  primaryKey: string[];
  foreignKeys: ForeignKeyMetadata[];
  indexes: IndexMetadata[];
  estimatedRowCount: number;
}

export interface SchemaMetadata {
  tables: Map<string, TableMetadata>;
}

// === Parsed Query Types ===

export interface ColumnRef {
  table?: string;
  column: string;
}

export interface JoinInfo {
  type: "INNER" | "LEFT" | "RIGHT" | "FULL" | "CROSS";
  leftTable: string;
  rightTable: string;
  onColumns: { left: ColumnRef; right: ColumnRef }[];
}

export interface TableRef {
  name: string;
  alias?: string;
}

export interface WhereCondition {
  column: ColumnRef;
  operator: string;
  isParameterized: boolean;
}

export interface ParsedQuery {
  tables: TableRef[];
  columns: ColumnRef[];
  joins: JoinInfo[];
  whereConditions: WhereCondition[];
  hasSubqueries: boolean;
  subqueries: ParsedQuery[];
  hasOrderBy: boolean;
  orderByColumns: ColumnRef[];
  hasGroupBy: boolean;
  groupByColumns: ColumnRef[];
  hasLimit: boolean;
  hasDistinct: boolean;
  rawAst: unknown;
}

// === Rule Engine Types ===

export type Severity = "info" | "warning" | "critical";

export interface RuleFinding {
  ruleId: string;
  severity: Severity;
  title: string;
  description: string;
  location: { table?: string; column?: string };
  suggestedFix?: string;
}

export interface Rule {
  id: string;
  name: string;
  description: string;
  evaluate(query: ParsedQuery, schema: SchemaMetadata): RuleFinding[];
}

// === Query Plan Types ===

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

// === Claude Suggestion Types ===

export interface ClaudeSuggestion {
  type: "index" | "rewrite" | "schema" | "general";
  title: string;
  description: string;
  sqlRewrite?: string;
  estimatedImpact: "high" | "medium" | "low";
  confidence: "high" | "medium" | "low";
}

// === Analysis Types ===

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

export interface AnalyzeRequest {
  queryText: string;
  schemaText: string;
  options?: {
    deepAnalysis?: boolean;
    estimatedRowCounts?: Record<string, number>;
  };
}
