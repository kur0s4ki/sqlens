import type {
  Rule,
  RuleFinding,
  ParsedQuery,
  SchemaMetadata,
} from "../types/index.js";

/**
 * Build an alias-to-table-name map for a parsed query.
 */
function buildAliasMap(query: ParsedQuery): Map<string, string> {
  const map = new Map<string, string>();
  for (const t of query.tables) {
    if (t.alias) map.set(t.alias, t.name);
    map.set(t.name, t.name);
  }
  return map;
}

function resolveAlias(
  ref: string | undefined,
  aliasMap: Map<string, string>,
): string | undefined {
  if (ref === undefined) return undefined;
  return aliasMap.get(ref) ?? ref;
}

/**
 * Determine if a subquery is *correlated* — i.e. it references a table that
 * only exists in the outer query, not in the subquery's own FROM clause.
 */
function isCorrelatedSubquery(
  outer: ParsedQuery,
  sub: ParsedQuery,
): boolean {
  const outerAliases = buildAliasMap(outer);
  const subTableNames = new Set(sub.tables.map((t) => t.name));

  // Check every column reference in the subquery's WHERE conditions
  for (const cond of sub.whereConditions) {
    const resolved = resolveAlias(cond.column.table, outerAliases);
    if (resolved && !subTableNames.has(resolved) && outerAliases.has(cond.column.table ?? "")) {
      return true;
    }
  }

  // Also check columns in the SELECT list
  for (const col of sub.columns) {
    const resolved = resolveAlias(col.table, outerAliases);
    if (resolved && !subTableNames.has(resolved) && outerAliases.has(col.table ?? "")) {
      return true;
    }
  }

  // Check JOIN ON columns in the subquery
  for (const join of sub.joins) {
    for (const pair of join.onColumns) {
      for (const side of [pair.left, pair.right]) {
        const resolved = resolveAlias(side.table, outerAliases);
        if (resolved && !subTableNames.has(resolved) && outerAliases.has(side.table ?? "")) {
          return true;
        }
      }
    }
  }

  return false;
}

export const nPlusOneRule: Rule = {
  id: "n-plus-one",
  name: "N+1 Query Detection",
  description:
    "Detects correlated subqueries that execute once per outer row, " +
    "a classic N+1 pattern. The multi-query variant (repeated queries " +
    "differing only by parameter values) is detected at a higher level.",

  evaluate(query: ParsedQuery, schema: SchemaMetadata): RuleFinding[] {
    const findings: RuleFinding[] = [];

    if (!query.hasSubqueries) return findings;

    const outerAliases = buildAliasMap(query);

    for (const sub of query.subqueries) {
      if (!isCorrelatedSubquery(query, sub)) continue;

      // Find the outer table referenced by the subquery
      const subAliasMap = buildAliasMap(sub);
      const subTableNames = new Set(sub.tables.map((t) => t.name));
      let outerTable: string | undefined;
      let innerTable: string | undefined;

      // Look through sub's WHERE for the outer reference
      for (const cond of sub.whereConditions) {
        const resolved = resolveAlias(cond.column.table, outerAliases);
        if (resolved && !subTableNames.has(resolved)) {
          outerTable = resolved;
          break;
        }
      }

      // The inner table is the subquery's own FROM table
      if (sub.tables.length > 0) {
        innerTable = sub.tables[0].name;
      }

      const outerName = outerTable ?? "(outer query)";
      const innerName = innerTable ?? "(subquery)";

      findings.push({
        ruleId: "n-plus-one",
        severity: "critical",
        title: `Correlated subquery — potential N+1 on ${innerName}`,
        description:
          `A subquery referencing table "${outerName}" executes once for every row in the ` +
          `outer result set. For large result sets this causes N+1 round-trips. ` +
          `Consider rewriting as a JOIN or using an IN clause with a non-correlated subquery.`,
        location: { table: innerName },
        suggestedFix:
          `Rewrite the correlated subquery as a JOIN:\n` +
          `  SELECT ... FROM ${outerName} JOIN ${innerName} ON <condition>\n` +
          `Or use a non-correlated IN clause:\n` +
          `  WHERE column IN (SELECT column FROM ${innerName} WHERE ...)`,
      });
    }

    return findings;
  },
};
