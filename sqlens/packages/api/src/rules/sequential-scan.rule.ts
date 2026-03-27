import type {
  Rule,
  RuleFinding,
  ParsedQuery,
  SchemaMetadata,
  Severity,
  TableMetadata,
} from "../types/index.js";

/**
 * Resolve an alias (or bare table name) to the real table name using the
 * query's table list.
 */
function resolveAlias(
  ref: string | undefined,
  aliasMap: Map<string, string>,
): string | undefined {
  if (ref === undefined) return undefined;
  return aliasMap.get(ref) ?? ref;
}

function buildAliasMap(query: ParsedQuery): Map<string, string> {
  const map = new Map<string, string>();
  for (const t of query.tables) {
    if (t.alias) map.set(t.alias, t.name);
    map.set(t.name, t.name);
  }
  return map;
}

/**
 * Check whether `tableMeta` has an index whose leading column matches
 * `columnName`.
 */
function hasIndexOnColumn(
  tableMeta: TableMetadata,
  columnName: string,
): boolean {
  return tableMeta.indexes.some(
    (idx) => idx.columns.length > 0 && idx.columns[0] === columnName,
  );
}

function severityForRowCount(rows: number): Severity {
  return rows > 100_000 ? "critical" : "warning";
}

export const sequentialScanRule: Rule = {
  id: "sequential-scan",
  name: "Sequential Scan Detection",
  description:
    "Detects when a WHERE clause references a column on a large table that has no matching index, likely causing a sequential (full-table) scan.",

  evaluate(query: ParsedQuery, schema: SchemaMetadata): RuleFinding[] {
    const findings: RuleFinding[] = [];
    const aliasMap = buildAliasMap(query);

    // For unqualified columns in single-table queries, infer the table
    const singleTable =
      query.tables.length === 1 ? query.tables[0].name : undefined;

    for (const cond of query.whereConditions) {
      const tableName =
        resolveAlias(cond.column.table, aliasMap) ?? singleTable;
      if (!tableName) continue;

      const tableMeta = schema.tables.get(tableName);
      if (!tableMeta) continue;

      // Only flag tables with >10 000 estimated rows
      if (tableMeta.estimatedRowCount <= 10_000) continue;

      const columnName = cond.column.column;
      if (columnName === "*") continue;

      if (!hasIndexOnColumn(tableMeta, columnName)) {
        const severity = severityForRowCount(tableMeta.estimatedRowCount);
        findings.push({
          ruleId: "sequential-scan",
          severity,
          title: `Potential sequential scan on ${tableName}.${columnName}`,
          description:
            `Column "${columnName}" is used in a WHERE clause on table "${tableName}" ` +
            `(~${tableMeta.estimatedRowCount.toLocaleString()} rows) but has no matching index. ` +
            `This will likely result in a full-table sequential scan.`,
          location: { table: tableName, column: columnName },
          suggestedFix: `CREATE INDEX idx_${tableName}_${columnName} ON ${tableName}(${columnName});`,
        });
      }
    }

    return findings;
  },
};
