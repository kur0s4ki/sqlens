import { parse } from "libpg-query";
import type {
  ParsedQuery,
  TableRef,
  ColumnRef,
  JoinInfo,
  WhereCondition,
} from "../types/index.js";

// ── libpg-query join type enum values ──────────────────────────────────
const JOIN_TYPE_MAP: Record<number, JoinInfo["type"]> = {
  0: "INNER",
  1: "LEFT",
  2: "FULL",
  3: "RIGHT",
  4: "CROSS",
};

// ── AST node type guards / helpers ─────────────────────────────────────

/* eslint-disable @typescript-eslint/no-explicit-any */

function isObject(v: unknown): v is Record<string, any> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/**
 * Extract the string value from a pg-query `String` node.
 * Nodes look like `{ String: { sval: "users" } }` or sometimes `{ str: "users" }`.
 */
function stringVal(node: any): string | undefined {
  if (!isObject(node)) return undefined;
  if (node.String?.sval !== undefined) return node.String.sval as string;
  if (node.str !== undefined) return node.str as string;
  return undefined;
}

// ── Alias resolution map ───────────────────────────────────────────────

type AliasMap = Map<string, string>; // alias -> real table name

function buildAliasMap(tables: TableRef[]): AliasMap {
  const map = new Map<string, string>();
  for (const t of tables) {
    if (t.alias) {
      map.set(t.alias, t.name);
    }
    // Also allow the bare table name to resolve to itself
    map.set(t.name, t.name);
  }
  return map;
}

function resolveTable(ref: string | undefined, aliases: AliasMap): string | undefined {
  if (ref === undefined) return undefined;
  return aliases.get(ref) ?? ref;
}

// ── Column reference extraction ────────────────────────────────────────

function extractColumnRef(node: any, aliases: AliasMap): ColumnRef | undefined {
  if (!isObject(node)) return undefined;

  const cr = node.ColumnRef ?? node;
  const fields: any[] = cr.fields;
  if (!Array.isArray(fields)) return undefined;

  if (fields.length === 1) {
    const col = stringVal(fields[0]);
    if (!col) return undefined;
    // A bare "*" is a valid column ref
    if (fields[0].A_Star !== undefined) {
      return { column: "*" };
    }
    return { column: col };
  }

  if (fields.length >= 2) {
    const table = stringVal(fields[0]);
    // Second field might be A_Star (e.g. u.*)
    if (fields[1].A_Star !== undefined) {
      return { table: resolveTable(table, aliases), column: "*" };
    }
    const col = stringVal(fields[1]);
    if (!col) return undefined;
    return { table: resolveTable(table, aliases), column: col };
  }

  return undefined;
}

// ── Walk helpers ───────────────────────────────────────────────────────

/**
 * Recursively collect all nodes of a given key from the AST.
 */
function collectNodes(ast: any, key: string, results: any[] = []): any[] {
  if (Array.isArray(ast)) {
    for (const item of ast) {
      collectNodes(item, key, results);
    }
  } else if (isObject(ast)) {
    if (ast[key] !== undefined) {
      results.push(ast[key]);
    }
    for (const v of Object.values(ast)) {
      collectNodes(v, key, results);
    }
  }
  return results;
}

// ── FROM clause walking ────────────────────────────────────────────────

function extractTablesFromFrom(
  fromList: any[],
  tables: TableRef[],
  joins: JoinInfo[],
  aliases: AliasMap,
  subqueries: ParsedQuery[],
): void {
  if (!Array.isArray(fromList)) return;
  for (const item of fromList) {
    extractTableSource(item, tables, joins, aliases, subqueries);
  }
}

function extractTableSource(
  node: any,
  tables: TableRef[],
  joins: JoinInfo[],
  aliases: AliasMap,
  subqueries: ParsedQuery[],
): void {
  if (!isObject(node)) return;

  // Plain table reference
  if (node.RangeVar) {
    const rv = node.RangeVar;
    const ref: TableRef = { name: rv.relname as string };
    if (rv.alias?.Alias?.aliasname) {
      ref.alias = rv.alias.Alias.aliasname as string;
    } else if (rv.alias?.aliasname) {
      ref.alias = rv.alias.aliasname as string;
    }
    tables.push(ref);
    // Register in the alias map immediately so subsequent join ON clauses can resolve
    if (ref.alias) aliases.set(ref.alias, ref.name);
    aliases.set(ref.name, ref.name);
    return;
  }

  // Join expression
  if (node.JoinExpr) {
    const je = node.JoinExpr;

    // Recurse into left and right args first so tables are registered before
    // we try to resolve the ON condition columns.
    extractTableSource(je.larg, tables, joins, aliases, subqueries);
    extractTableSource(je.rarg, tables, joins, aliases, subqueries);

    const joinType = JOIN_TYPE_MAP[je.jointype as number] ?? "INNER";

    const leftTable = resolveTableFromArg(je.larg, aliases);
    const rightTable = resolveTableFromArg(je.rarg, aliases);

    const onColumns = extractJoinConditionColumns(je.quals, aliases);

    joins.push({
      type: joinType,
      leftTable,
      rightTable,
      onColumns,
    });
    return;
  }

  // Subquery in FROM (RangeSubselect)
  if (node.RangeSubselect) {
    const sub = node.RangeSubselect;
    if (sub.subquery?.SelectStmt) {
      const parsed = extractSelectStmt(sub.subquery.SelectStmt);
      subqueries.push(parsed);
    }
    // Register alias for the subquery so column refs can resolve
    if (sub.alias?.Alias?.aliasname) {
      const aliasName = sub.alias.Alias.aliasname as string;
      aliases.set(aliasName, `(subquery:${aliasName})`);
    }
    return;
  }
}

/**
 * Determine the table name from a FROM-clause argument (used for left/right
 * table in JoinInfo).
 */
function resolveTableFromArg(arg: any, aliases: AliasMap): string {
  if (!isObject(arg)) return "(unknown)";
  if (arg.RangeVar) {
    const rv = arg.RangeVar;
    const alias = rv.alias?.Alias?.aliasname ?? rv.alias?.aliasname;
    return (alias as string) ?? (rv.relname as string);
  }
  if (arg.JoinExpr) {
    // For a nested join, use the rightmost table as a representative
    return resolveTableFromArg(arg.JoinExpr.rarg, aliases);
  }
  if (arg.RangeSubselect) {
    const alias = arg.RangeSubselect.alias?.Alias?.aliasname;
    if (alias) return alias as string;
    return "(subquery)";
  }
  return "(unknown)";
}

// ── Join ON condition extraction ───────────────────────────────────────

function extractJoinConditionColumns(
  quals: any,
  aliases: AliasMap,
): JoinInfo["onColumns"] {
  const result: JoinInfo["onColumns"] = [];
  if (!quals) return result;

  // Simple equality: A_Expr with two ColumnRefs
  if (quals.A_Expr) {
    const pair = extractColumnPairFromExpr(quals.A_Expr, aliases);
    if (pair) result.push(pair);
    return result;
  }

  // BoolExpr combining multiple conditions
  if (quals.BoolExpr) {
    const args: any[] = quals.BoolExpr.args ?? [];
    for (const arg of args) {
      const subPairs = extractJoinConditionColumns(arg, aliases);
      result.push(...subPairs);
    }
    return result;
  }

  return result;
}

function extractColumnPairFromExpr(
  expr: any,
  aliases: AliasMap,
): { left: ColumnRef; right: ColumnRef } | undefined {
  const left = expr.lexpr?.ColumnRef
    ? extractColumnRef({ ColumnRef: expr.lexpr.ColumnRef }, aliases)
    : undefined;
  const right = expr.rexpr?.ColumnRef
    ? extractColumnRef({ ColumnRef: expr.rexpr.ColumnRef }, aliases)
    : undefined;
  if (left && right) return { left, right };
  return undefined;
}

// ── WHERE clause extraction ────────────────────────────────────────────

function extractWhereConditions(
  node: any,
  aliases: AliasMap,
  conditions: WhereCondition[],
): void {
  if (!node) return;

  // A_Expr: a single comparison (e.g. col = $1)
  if (node.A_Expr) {
    const expr = node.A_Expr;
    const operator = extractOperatorName(expr);

    // Left side is usually the column
    const colRef = extractColumnRefFromExprSide(expr.lexpr, aliases);

    // Check if the right side (or left in some cases) is parameterized
    const isParam =
      isParameterized(expr.rexpr) || isParameterized(expr.lexpr);

    if (colRef) {
      conditions.push({
        column: colRef,
        operator,
        isParameterized: isParam,
      });
    }
    return;
  }

  // BoolExpr: AND / OR combining multiple conditions
  if (node.BoolExpr) {
    const args: any[] = node.BoolExpr.args ?? [];
    for (const arg of args) {
      extractWhereConditions(arg, aliases, conditions);
    }
    return;
  }

  // NullTest: IS NULL / IS NOT NULL
  if (node.NullTest) {
    const nt = node.NullTest;
    const colRef = extractColumnRefFromExprSide(nt.arg, aliases);
    if (colRef) {
      conditions.push({
        column: colRef,
        operator: nt.nulltesttype === 0 ? "IS NULL" : "IS NOT NULL",
        isParameterized: false,
      });
    }
    return;
  }

  // SubLink in WHERE (EXISTS, IN subquery, etc.) -- we mark but don't recurse
  // into conditions here; subqueries are collected separately.
  if (node.SubLink) {
    // If there's a test expression (e.g. col IN (SELECT ...))
    const testExpr = node.SubLink.testexpr;
    if (testExpr) {
      const colRef = extractColumnRefFromExprSide(testExpr, aliases);
      if (colRef) {
        conditions.push({
          column: colRef,
          operator: subLinkTypeToOperator(node.SubLink.subLinkType),
          isParameterized: false,
        });
      }
    }
    return;
  }
}

function extractOperatorName(aExpr: any): string {
  // The operator name lives in the `name` array as String nodes
  const names: any[] = aExpr.name ?? [];
  for (const n of names) {
    const s = stringVal(n);
    if (s) return s;
  }
  // Fall back to kind-based names
  switch (aExpr.kind) {
    case 0:
      return "=";
    case 7:
      return "IN";
    case 8:
      return "LIKE";
    case 11:
      return "BETWEEN";
    default:
      return "?";
  }
}

function subLinkTypeToOperator(type: number | undefined): string {
  switch (type) {
    case 0:
      return "EXISTS";
    case 1:
      return "ALL";
    case 2:
      return "ANY";
    case 4:
      return "IN";
    default:
      return "SUBQUERY";
  }
}

function extractColumnRefFromExprSide(
  side: any,
  aliases: AliasMap,
): ColumnRef | undefined {
  if (!side) return undefined;
  if (side.ColumnRef) {
    return extractColumnRef({ ColumnRef: side.ColumnRef }, aliases);
  }
  // TypeCast wrapping a ColumnRef
  if (side.TypeCast?.arg?.ColumnRef) {
    return extractColumnRef({ ColumnRef: side.TypeCast.arg.ColumnRef }, aliases);
  }
  return undefined;
}

function isParameterized(node: any): boolean {
  if (!node) return false;
  // ParamRef: $1, $2, etc.
  if (node.ParamRef !== undefined) return true;
  // Placeholder constant "?" shows up as a string constant or paramref
  if (node.A_Const) {
    const val = node.A_Const.sval?.sval ?? node.A_Const.str;
    if (val === "?") return true;
  }
  // TypeCast wrapping a ParamRef
  if (node.TypeCast?.arg?.ParamRef !== undefined) return true;
  return false;
}

// ── SELECT target list (columns) ───────────────────────────────────────

function extractTargetColumns(
  targetList: any[],
  aliases: AliasMap,
): ColumnRef[] {
  const columns: ColumnRef[] = [];
  if (!Array.isArray(targetList)) return columns;

  for (const item of targetList) {
    const resTarget = item.ResTarget ?? item;
    const val = resTarget.val;
    if (!val) continue;

    // ColumnRef directly
    if (val.ColumnRef) {
      const ref = extractColumnRef({ ColumnRef: val.ColumnRef }, aliases);
      if (ref) columns.push(ref);
      continue;
    }

    // A_Star at top level (SELECT *)
    if (val.A_Star !== undefined) {
      columns.push({ column: "*" });
      continue;
    }

    // Function call, expression, etc. -- try to find nested ColumnRefs
    const nested = collectNodes(val, "ColumnRef");
    for (const cr of nested) {
      const ref = extractColumnRef({ ColumnRef: cr }, aliases);
      if (ref) columns.push(ref);
    }
  }

  return columns;
}

// ── ORDER BY / GROUP BY extraction ─────────────────────────────────────

function extractSortColumns(
  sortClause: any[],
  aliases: AliasMap,
): ColumnRef[] {
  const cols: ColumnRef[] = [];
  if (!Array.isArray(sortClause)) return cols;

  for (const item of sortClause) {
    const sortBy = item.SortBy ?? item;
    const node = sortBy.node;
    if (!node) continue;
    if (node.ColumnRef) {
      const ref = extractColumnRef({ ColumnRef: node.ColumnRef }, aliases);
      if (ref) cols.push(ref);
    }
  }
  return cols;
}

function extractGroupByColumns(
  groupClause: any[],
  aliases: AliasMap,
): ColumnRef[] {
  const cols: ColumnRef[] = [];
  if (!Array.isArray(groupClause)) return cols;

  for (const item of groupClause) {
    if (item.ColumnRef) {
      const ref = extractColumnRef({ ColumnRef: item.ColumnRef }, aliases);
      if (ref) cols.push(ref);
    }
  }
  return cols;
}

// ── Subquery detection (SubLink nodes) ─────────────────────────────────

function extractSubqueries(node: any, results: ParsedQuery[]): void {
  if (Array.isArray(node)) {
    for (const item of node) {
      extractSubqueries(item, results);
    }
    return;
  }

  if (!isObject(node)) return;

  if (node.SubLink) {
    const subselect = node.SubLink.subselect;
    if (subselect?.SelectStmt) {
      results.push(extractSelectStmt(subselect.SelectStmt));
    }
  }

  // Recurse into all child values, but avoid re-entering SubLink.subselect
  // to prevent double-counting the same subquery.
  for (const [k, v] of Object.entries(node)) {
    if (k === "SubLink") continue;
    extractSubqueries(v, results);
  }
}

// ── Core: parse a single SelectStmt AST node ──────────────────────────

function extractSelectStmt(stmt: any): ParsedQuery {
  const tables: TableRef[] = [];
  const joins: JoinInfo[] = [];
  const subqueries: ParsedQuery[] = [];
  const aliases: AliasMap = new Map();

  // 1. FROM clause -- extract tables and joins
  extractTablesFromFrom(stmt.fromClause ?? [], tables, joins, aliases, subqueries);

  // Rebuild alias map now that all tables are known
  const fullAliases = buildAliasMap(tables);
  // Merge any extra aliases that were added during FROM walk (e.g. subquery aliases)
  aliases.forEach((v, k) => {
    if (!fullAliases.has(k)) fullAliases.set(k, v);
  });

  // 2. SELECT target columns
  const columns = extractTargetColumns(stmt.targetList ?? [], fullAliases);

  // 3. WHERE conditions
  const whereConditions: WhereCondition[] = [];
  extractWhereConditions(stmt.whereClause, fullAliases, whereConditions);

  // 4. Subqueries (from WHERE, HAVING, target list, etc.)
  // Walk everything except fromClause which was handled above
  extractSubqueries(stmt.whereClause, subqueries);
  extractSubqueries(stmt.havingClause, subqueries);
  extractSubqueries(stmt.targetList, subqueries);

  // 5. ORDER BY
  const orderByColumns = extractSortColumns(stmt.sortClause ?? [], fullAliases);

  // 6. GROUP BY
  const groupByColumns = extractGroupByColumns(stmt.groupClause ?? [], fullAliases);

  // 7. DISTINCT
  const hasDistinct = stmt.distinctClause !== undefined && stmt.distinctClause !== null;

  return {
    tables,
    columns,
    joins,
    whereConditions,
    hasSubqueries: subqueries.length > 0,
    subqueries,
    hasOrderBy: orderByColumns.length > 0,
    orderByColumns,
    hasGroupBy: groupByColumns.length > 0,
    groupByColumns,
    hasLimit: stmt.limitCount !== undefined && stmt.limitCount !== null,
    hasDistinct,
    rawAst: stmt,
  };
}

// ── Public API ─────────────────────────────────────────────────────────

/**
 * Parse a single SQL SELECT statement and return a structured representation.
 *
 * Throws a descriptive error if the SQL is invalid or is not a SELECT statement.
 */
export async function parseSQL(sql: string): Promise<ParsedQuery> {
  const trimmed = sql.trim();
  if (!trimmed) {
    throw new Error("SQL query is empty");
  }

  let result: { version: number; stmts: any[] };
  try {
    result = await parse(trimmed);
  } catch (err: any) {
    const message =
      err?.message ?? "Unknown parse error";
    throw new Error(`SQL parse error: ${message}`);
  }

  if (!result.stmts || result.stmts.length === 0) {
    throw new Error("SQL parse error: no statements found");
  }

  const firstStmt = result.stmts[0].stmt;
  if (!firstStmt) {
    throw new Error("SQL parse error: empty statement");
  }

  if (!firstStmt.SelectStmt) {
    throw new Error(
      "Only SELECT statements are supported. " +
        `Received: ${Object.keys(firstStmt).join(", ")}`,
    );
  }

  return extractSelectStmt(firstStmt.SelectStmt);
}

/**
 * Parse multiple semicolon-separated SQL statements.
 *
 * Useful for N+1 query detection where a batch of queries is analyzed together.
 * Non-SELECT statements are silently skipped. Returns an empty array if no
 * valid SELECT statements are found.
 */
export async function parseMultipleSQL(sql: string): Promise<ParsedQuery[]> {
  const trimmed = sql.trim();
  if (!trimmed) {
    return [];
  }

  let result: { version: number; stmts: any[] };
  try {
    result = await parse(trimmed);
  } catch (err: any) {
    const message =
      err?.message ?? "Unknown parse error";
    throw new Error(`SQL parse error: ${message}`);
  }

  if (!result.stmts || result.stmts.length === 0) {
    return [];
  }

  const parsed: ParsedQuery[] = [];
  for (const entry of result.stmts) {
    const stmtNode = entry.stmt;
    if (!stmtNode?.SelectStmt) continue;
    parsed.push(extractSelectStmt(stmtNode.SelectStmt));
  }

  return parsed;
}
