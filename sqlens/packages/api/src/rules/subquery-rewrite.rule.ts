import type {
  Rule,
  RuleFinding,
  ParsedQuery,
  SchemaMetadata,
  WhereCondition,
} from "../types/index.js";

/* eslint-disable @typescript-eslint/no-explicit-any */

function buildAliasMap(query: ParsedQuery): Map<string, string> {
  const map = new Map<string, string>();
  for (const t of query.tables) {
    if (t.alias) map.set(t.alias, t.name);
    map.set(t.name, t.name);
  }
  return map;
}

/**
 * Walk the raw AST looking for SubLink nodes.  For each one we determine its
 * context:
 *   - subLinkType 4 => `IN (SELECT ...)`
 *   - subLinkType 5 => scalar subquery (= (SELECT ...))
 *   - appearing inside the target list => scalar subquery in SELECT
 *
 * The raw AST is the libpg-query SelectStmt attached to `ParsedQuery.rawAst`.
 */

interface SubLinkInfo {
  /** libpg-query subLinkType enum value */
  type: number;
  /** "select" | "where" — where we found this SubLink */
  context: "select" | "where" | "other";
  /** The subquery table, if resolvable */
  subqueryTable?: string;
}

function isObject(v: unknown): v is Record<string, any> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function collectSubLinks(
  node: any,
  context: SubLinkInfo["context"],
  results: SubLinkInfo[],
): void {
  if (Array.isArray(node)) {
    for (const item of node) {
      collectSubLinks(item, context, results);
    }
    return;
  }
  if (!isObject(node)) return;

  if (node.SubLink) {
    const sl = node.SubLink;
    const info: SubLinkInfo = {
      type: sl.subLinkType ?? -1,
      context,
    };

    // Try to get the subquery's first table
    const subSelect = sl.subselect?.SelectStmt;
    if (subSelect?.fromClause) {
      const firstFrom = Array.isArray(subSelect.fromClause)
        ? subSelect.fromClause[0]
        : subSelect.fromClause;
      if (firstFrom?.RangeVar?.relname) {
        info.subqueryTable = firstFrom.RangeVar.relname as string;
      }
    }

    results.push(info);
    // Don't recurse into SubLink children to avoid double-counting
    return;
  }

  for (const [, v] of Object.entries(node)) {
    collectSubLinks(v, context, results);
  }
}

export const subqueryRewriteRule: Rule = {
  id: "subquery-rewrite",
  name: "Subquery Rewrite Opportunities",
  description:
    "Detects scalar subqueries in SELECT/WHERE that could be rewritten as " +
    "JOINs, and IN (SELECT ...) patterns that could use EXISTS or a JOIN.",

  evaluate(query: ParsedQuery, schema: SchemaMetadata): RuleFinding[] {
    const findings: RuleFinding[] = [];

    if (!query.hasSubqueries) return findings;

    const ast = query.rawAst as Record<string, any> | undefined;
    if (!ast) return findings;

    // Collect SubLink nodes from the target list (SELECT) and WHERE clause
    const subLinks: SubLinkInfo[] = [];
    collectSubLinks(ast.targetList, "select", subLinks);
    collectSubLinks(ast.whereClause, "where", subLinks);
    collectSubLinks(ast.havingClause, "other", subLinks);

    for (const sl of subLinks) {
      const subTable = sl.subqueryTable ?? "(subquery)";

      // ── Scalar subquery in SELECT ─────────────────────────────────
      // subLinkType 5 = EXPR_SUBLINK (scalar subquery)
      if (sl.type === 5 && sl.context === "select") {
        findings.push({
          ruleId: "subquery-rewrite",
          severity: "info",
          title: `Scalar subquery in SELECT could be a JOIN`,
          description:
            `A scalar subquery selecting from "${subTable}" appears in the SELECT list. ` +
            `Scalar subqueries execute once per outer row. Rewriting as a LEFT JOIN ` +
            `often allows the optimizer to use a more efficient hash or merge join.`,
          location: { table: subTable },
          suggestedFix:
            `Rewrite the scalar subquery as a LEFT JOIN:\n` +
            `  SELECT ..., ${subTable}.column\n` +
            `  FROM ... LEFT JOIN ${subTable} ON <condition>`,
        });
        continue;
      }

      // ── Scalar subquery in WHERE ──────────────────────────────────
      if (sl.type === 5 && sl.context === "where") {
        findings.push({
          ruleId: "subquery-rewrite",
          severity: "info",
          title: `Scalar subquery in WHERE could be a JOIN`,
          description:
            `A scalar subquery selecting from "${subTable}" appears in a WHERE condition. ` +
            `This executes the subquery for every outer row. Consider rewriting as a ` +
            `JOIN for better performance.`,
          location: { table: subTable },
          suggestedFix:
            `Rewrite the scalar subquery as a JOIN:\n` +
            `  SELECT ... FROM ... JOIN ${subTable} ON <condition>\n` +
            `  WHERE ${subTable}.column = ...`,
        });
        continue;
      }

      // ── IN (SELECT ...) ───────────────────────────────────────────
      // subLinkType 2 = ANY_SUBLINK, 4 = IN (same semantics)
      if ((sl.type === 2 || sl.type === 4) && sl.context === "where") {
        findings.push({
          ruleId: "subquery-rewrite",
          severity: "info",
          title: `IN (SELECT ...) could be EXISTS or JOIN`,
          description:
            `An IN (SELECT ...) subquery against "${subTable}" was detected. ` +
            `Depending on the data distribution, rewriting with EXISTS (which can ` +
            `short-circuit) or as a JOIN may be faster.`,
          location: { table: subTable },
          suggestedFix:
            `Option 1 — EXISTS:\n` +
            `  WHERE EXISTS (SELECT 1 FROM ${subTable} WHERE ${subTable}.col = outer.col)\n\n` +
            `Option 2 — JOIN:\n` +
            `  SELECT DISTINCT ... FROM ... JOIN ${subTable} ON <condition>`,
        });
        continue;
      }
    }

    // Fallback: if we found subqueries via the parsed structure but could not
    // identify specific SubLink types from the raw AST, provide a general hint
    // for each subquery that has tables.
    if (findings.length === 0) {
      for (const sub of query.subqueries) {
        if (sub.tables.length > 0) {
          const subTable = sub.tables[0].name;
          findings.push({
            ruleId: "subquery-rewrite",
            severity: "info",
            title: `Subquery on ${subTable} may be rewritable as a JOIN`,
            description:
              `A subquery referencing "${subTable}" was detected. Evaluate whether ` +
              `it can be rewritten as a JOIN for better optimizer support.`,
            location: { table: subTable },
            suggestedFix: `Consider rewriting the subquery as a JOIN with ${subTable}.`,
          });
        }
      }
    }

    return findings;
  },
};
