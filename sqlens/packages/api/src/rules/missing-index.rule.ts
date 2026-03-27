import type {
  Rule,
  RuleFinding,
  ParsedQuery,
  SchemaMetadata,
  TableMetadata,
  ColumnRef,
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
 * Returns true if the table already has an index whose leading columns cover
 * the given column name.
 */
function hasIndexCoveringColumn(
  tableMeta: TableMetadata,
  columnName: string,
): boolean {
  return tableMeta.indexes.some((idx) => idx.columns.includes(columnName));
}

/**
 * Returns true if the table already has an index whose leading columns match
 * (in order) the given column list.
 */
function hasCompositeIndexCovering(
  tableMeta: TableMetadata,
  columns: string[],
): boolean {
  return tableMeta.indexes.some((idx) => {
    if (idx.columns.length < columns.length) return false;
    return columns.every((col, i) => idx.columns[i] === col);
  });
}

export const missingIndexRule: Rule = {
  id: "missing-index",
  name: "Missing Index Detection",
  description:
    "Suggests indexes for columns used in WHERE and JOIN ON clauses " +
    "that currently lack one, including composite index opportunities.",

  evaluate(query: ParsedQuery, schema: SchemaMetadata): RuleFinding[] {
    const findings: RuleFinding[] = [];
    const aliasMap = buildAliasMap(query);

    // For unqualified columns in single-table queries, infer the table
    const singleTable =
      query.tables.length === 1 ? query.tables[0].name : undefined;

    // Collect all columns per resolved table name that appear in WHERE or JOIN ON
    const tableColumns = new Map<string, Set<string>>();

    function trackColumn(colRef: ColumnRef): void {
      const tableName = resolveAlias(colRef.table, aliasMap) ?? singleTable;
      if (!tableName || colRef.column === "*") return;
      if (!schema.tables.has(tableName)) return;
      let set = tableColumns.get(tableName);
      if (!set) {
        set = new Set();
        tableColumns.set(tableName, set);
      }
      set.add(colRef.column);
    }

    // Track WHERE columns
    for (const cond of query.whereConditions) {
      trackColumn(cond.column);
    }

    // Track JOIN ON columns
    for (const join of query.joins) {
      for (const pair of join.onColumns) {
        trackColumn(pair.left);
        trackColumn(pair.right);
      }
    }

    // For each table, check for missing single-column and composite indexes
    for (const [tableName, columns] of tableColumns) {
      const tableMeta = schema.tables.get(tableName);
      if (!tableMeta) continue;

      const missingCols: string[] = [];

      for (const col of columns) {
        if (!hasIndexCoveringColumn(tableMeta, col)) {
          missingCols.push(col);

          // Emit a single-column finding
          findings.push({
            ruleId: "missing-index",
            severity: "warning",
            title: `Missing index on ${tableName}.${col}`,
            description:
              `Column "${col}" on table "${tableName}" is used in a WHERE or JOIN clause ` +
              `but has no index. Adding an index may improve query performance.`,
            location: { table: tableName, column: col },
            suggestedFix: `CREATE INDEX idx_${tableName}_${col} ON ${tableName}(${col});`,
          });
        }
      }

      // Composite index opportunity: if two or more columns from the same
      // table appear in the WHERE clause and no existing composite index
      // covers them, suggest one.
      if (missingCols.length >= 2) {
        const sorted = [...missingCols].sort();
        if (!hasCompositeIndexCovering(tableMeta, sorted)) {
          const colList = sorted.join(", ");
          const namePart = sorted.join("_");
          findings.push({
            ruleId: "missing-index",
            severity: "warning",
            title: `Composite index opportunity on ${tableName}(${colList})`,
            description:
              `Multiple columns (${colList}) on table "${tableName}" appear in WHERE/JOIN ` +
              `conditions. A composite index may be more efficient than individual indexes.`,
            location: { table: tableName },
            suggestedFix: `CREATE INDEX idx_${tableName}_${namePart} ON ${tableName}(${colList});`,
          });
        }
      }
    }

    return findings;
  },
};
