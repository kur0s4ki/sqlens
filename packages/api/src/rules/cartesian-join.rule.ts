import type {
  Rule,
  RuleFinding,
  ParsedQuery,
  SchemaMetadata,
} from "../types/index.js";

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
 * Collect the set of table names that are linked by WHERE equality conditions
 * (i.e. conditions that reference two different tables). This helps determine
 * which comma-separated FROM tables are joined via WHERE.
 */
function getWherePairedTables(
  query: ParsedQuery,
  aliasMap: Map<string, string>,
): Set<string> {
  // We look at the raw AST for A_Expr nodes with two ColumnRef sides
  // But since we only have structured `whereConditions`, and those only expose
  // one column each, we take a simpler approach: a table is "paired" if it
  // appears in at least one WHERE condition. Two tables are considered joined
  // if both appear as condition column references.
  //
  // For a more robust check, we also look at join.onColumns.
  const pairedTables = new Set<string>();

  // Tables referenced in WHERE conditions
  for (const cond of query.whereConditions) {
    const resolved = resolveAlias(cond.column.table, aliasMap);
    if (resolved) pairedTables.add(resolved);
  }

  // Tables referenced in explicit JOINs
  for (const join of query.joins) {
    for (const pair of join.onColumns) {
      const left = resolveAlias(pair.left.table, aliasMap);
      const right = resolveAlias(pair.right.table, aliasMap);
      if (left) pairedTables.add(left);
      if (right) pairedTables.add(right);
    }
  }

  return pairedTables;
}

export const cartesianJoinRule: Rule = {
  id: "cartesian-join",
  name: "Cartesian Join Detection",
  description:
    "Detects tables in FROM with no JOIN condition between them (implicit " +
    "cross joins) and explicit CROSS JOINs without a LIMIT clause.",

  evaluate(query: ParsedQuery, schema: SchemaMetadata): RuleFinding[] {
    const findings: RuleFinding[] = [];
    const aliasMap = buildAliasMap(query);

    // ── Detect implicit cartesian products ──────────────────────────────
    // If there are multiple tables in FROM, no explicit JOINs, and not all
    // tables appear in WHERE conditions, we likely have a cartesian product.
    if (query.tables.length >= 2 && query.joins.length === 0) {
      const pairedTables = getWherePairedTables(query, aliasMap);
      const tableNames = query.tables.map((t) => t.name);

      // Find tables that are NOT referenced by any WHERE condition
      const unpairedTables = tableNames.filter(
        (name) => !pairedTables.has(name),
      );

      // If at least one table is unpaired, or if there are multiple tables
      // but fewer than 2 are referenced in WHERE (meaning no cross-table
      // equality), flag a cartesian join.
      const hasCartesian =
        unpairedTables.length > 0 || pairedTables.size < 2;

      if (hasCartesian) {
        const involved = tableNames.join(", ");
        findings.push({
          ruleId: "cartesian-join",
          severity: "critical",
          title: `Cartesian product between ${involved}`,
          description:
            `Tables ${involved} appear in the FROM clause without a JOIN condition ` +
            `linking them. This produces a cartesian product (every row of one table ` +
            `combined with every row of the other), which is almost always unintentional ` +
            `and extremely expensive.`,
          location: { table: tableNames[0] },
          suggestedFix:
            `Add a JOIN condition:\n` +
            `  SELECT ... FROM ${tableNames[0]} JOIN ${tableNames[1] ?? "..."} ON ${tableNames[0]}.id = ${tableNames[1] ?? "..."}.${tableNames[0]}_id\n` +
            `Or if a cartesian product is intended, add a LIMIT clause.`,
        });
      }
    }

    // ── Detect explicit CROSS JOINs without LIMIT ───────────────────────
    for (const join of query.joins) {
      if (join.type !== "CROSS") continue;

      if (!query.hasLimit) {
        const leftTable = resolveAlias(join.leftTable, aliasMap) ?? join.leftTable;
        const rightTable = resolveAlias(join.rightTable, aliasMap) ?? join.rightTable;

        findings.push({
          ruleId: "cartesian-join",
          severity: "critical",
          title: `CROSS JOIN between ${leftTable} and ${rightTable} without LIMIT`,
          description:
            `An explicit CROSS JOIN between "${leftTable}" and "${rightTable}" produces ` +
            `the cartesian product of both tables. Without a LIMIT clause the result ` +
            `set can be enormous (rows_A x rows_B).`,
          location: { table: leftTable },
          suggestedFix:
            `If you need a CROSS JOIN, add a LIMIT clause to bound the result:\n` +
            `  SELECT ... FROM ${leftTable} CROSS JOIN ${rightTable} LIMIT 1000\n` +
            `Otherwise, convert to an INNER JOIN with a proper ON condition.`,
        });
      }
    }

    return findings;
  },
};
