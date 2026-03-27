import type {
  PlanNode,
  PlanNodeType,
  ParsedQuery,
  SchemaMetadata,
  TableMetadata,
  ColumnRef,
  WhereCondition,
} from "../types/index.js";

// ── Constants ───────────────────────────────────────────────────────────

const DEFAULT_ROW_COUNT = 10_000;
const DEFAULT_LIMIT_VALUE = 100;

const EQUALITY_SELECTIVITY = 0.1;
const RANGE_SELECTIVITY = 0.3;
const JOIN_SELECTIVITY = 0.1;

const EQUALITY_OPERATORS = new Set(["=", "IS NULL", "IS NOT NULL", "IN"]);

// ── ID generator ────────────────────────────────────────────────────────

function createIdGenerator(): () => string {
  let counter = 0;
  return () => `node-${++counter}`;
}

// ── Helpers ─────────────────────────────────────────────────────────────

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function log2(n: number): number {
  return n <= 1 ? 0 : Math.log2(n);
}

function formatColumnRef(ref: ColumnRef): string {
  return ref.table ? `${ref.table}.${ref.column}` : ref.column;
}

/**
 * Look up a table in the schema. Returns undefined if not found.
 * Handles alias resolution: the query may reference tables by alias, so
 * we also accept the raw name from TableRef and look it up directly.
 */
function lookupTable(
  tableName: string,
  schema: SchemaMetadata,
): TableMetadata | undefined {
  return schema.tables.get(tableName);
}

/**
 * Check whether a table has an index covering the given column.
 */
function hasIndexOnColumn(
  table: TableMetadata,
  columnName: string,
): boolean {
  return table.indexes.some((idx) =>
    idx.columns.some((c) => c === columnName),
  );
}

/**
 * Return the WHERE conditions that reference a specific table.
 * A condition matches if its column.table matches the table name, or if
 * column.table is undefined (unqualified) and the table owns that column.
 */
function conditionsForTable(
  tableName: string,
  conditions: WhereCondition[],
  tableMeta: TableMetadata | undefined,
): WhereCondition[] {
  return conditions.filter((cond) => {
    if (cond.column.table === tableName) return true;
    if (cond.column.table === undefined && tableMeta) {
      return tableMeta.columns.some((c) => c.name === cond.column.column);
    }
    return false;
  });
}

/**
 * Compute the combined selectivity factor for a set of WHERE conditions.
 * Multiplies individual selectivities together (independence assumption).
 */
function combinedSelectivity(conditions: WhereCondition[]): number {
  if (conditions.length === 0) return 1.0;

  let selectivity = 1.0;
  for (const cond of conditions) {
    if (EQUALITY_OPERATORS.has(cond.operator)) {
      selectivity *= EQUALITY_SELECTIVITY;
    } else {
      selectivity *= RANGE_SELECTIVITY;
    }
  }
  return selectivity;
}

/**
 * Determine whether any of the conditions for a table reference an indexed
 * column on that table.
 */
function hasIndexedCondition(
  tableMeta: TableMetadata,
  conditions: WhereCondition[],
): boolean {
  return conditions.some((cond) => hasIndexOnColumn(tableMeta, cond.column.column));
}

// ── Scan node builders ──────────────────────────────────────────────────

function buildScanNode(
  tableName: string,
  schema: SchemaMetadata,
  whereConditions: WhereCondition[],
  nextId: () => string,
): PlanNode {
  const tableMeta = lookupTable(tableName, schema);
  const baseRows = tableMeta?.estimatedRowCount ?? DEFAULT_ROW_COUNT;
  const tableConditions = conditionsForTable(tableName, whereConditions, tableMeta);
  const selectivity = combinedSelectivity(tableConditions);
  const estimatedRows = round2(baseRows * selectivity);

  const useIndex = tableMeta !== undefined
    && tableConditions.length > 0
    && hasIndexedCondition(tableMeta, tableConditions);

  const type: PlanNodeType = useIndex ? "Index Scan" : "Seq Scan";
  const cost = useIndex
    ? round2(estimatedRows * 0.01)
    : round2(baseRows * 1.0);

  const warnings: string[] = [];
  if (!useIndex) {
    warnings.push(`Sequential scan on ${tableName} (${baseRows} rows)`);
  }

  const conditionDetails = tableConditions.length > 0
    ? ` Filter: ${tableConditions.map((c) => `${formatColumnRef(c.column)} ${c.operator}`).join(", ")}`
    : "";

  return {
    id: nextId(),
    type,
    table: tableName,
    estimatedRows,
    estimatedCost: cost,
    details: `${type} on ${tableName}${conditionDetails}`,
    children: [],
    warnings,
  };
}

// ── Join node builders ──────────────────────────────────────────────────

function buildJoinNode(
  leftChild: PlanNode,
  rightChild: PlanNode,
  joinType: string,
  joinOnColumns: { left: ColumnRef; right: ColumnRef }[],
  schema: SchemaMetadata,
  nextId: () => string,
): PlanNode {
  const outerRows = leftChild.estimatedRows;
  const innerRows = rightChild.estimatedRows;

  // Determine join algorithm
  const innerTableMeta = rightChild.table
    ? lookupTable(rightChild.table, schema)
    : undefined;

  const outerTableMeta = leftChild.table
    ? lookupTable(leftChild.table, schema)
    : undefined;

  // Check if both sides have indexes on the join columns
  const bothHaveJoinIndexes = joinOnColumns.length > 0
    && joinOnColumns.every((pair) => {
      const leftIndexed = outerTableMeta
        ? hasIndexOnColumn(outerTableMeta, pair.left.column)
        : false;
      const rightIndexed = innerTableMeta
        ? hasIndexOnColumn(innerTableMeta, pair.right.column)
        : false;
      return leftIndexed && rightIndexed;
    });

  let type: PlanNodeType;
  let cost: number;

  if (innerRows < 1000) {
    type = "Nested Loop";
    cost = round2(outerRows * innerRows * 0.01);
  } else if (bothHaveJoinIndexes) {
    type = "Merge Join";
    cost = round2((outerRows + innerRows) * 0.02);
  } else {
    type = "Hash Join";
    cost = round2(outerRows + innerRows * 2);
  }

  const estimatedRows = round2(outerRows * innerRows * JOIN_SELECTIVITY);

  const conditionStr = joinOnColumns.length > 0
    ? joinOnColumns
        .map((p) => `${formatColumnRef(p.left)} = ${formatColumnRef(p.right)}`)
        .join(" AND ")
    : "(no condition)";

  return {
    id: nextId(),
    type,
    table: undefined,
    estimatedRows,
    estimatedCost: cost,
    details: `${type} (${joinType}) on ${conditionStr}`,
    children: [leftChild, rightChild],
    warnings: [],
  };
}

// ── Top-level operator nodes ────────────────────────────────────────────

function buildSortNode(
  child: PlanNode,
  orderByColumns: ColumnRef[],
  nextId: () => string,
): PlanNode {
  const rows = child.estimatedRows;
  const cost = round2(rows * log2(rows) * 0.01);
  const sortKey = orderByColumns.map(formatColumnRef).join(", ");

  return {
    id: nextId(),
    type: "Sort",
    table: undefined,
    estimatedRows: rows,
    estimatedCost: cost,
    details: `Sort Key: ${sortKey}`,
    children: [child],
    warnings: [],
  };
}

function buildAggregateNode(
  child: PlanNode,
  groupByColumns: ColumnRef[],
  nextId: () => string,
): PlanNode {
  const rows = child.estimatedRows;
  const cost = round2(rows * 0.05);
  const estimatedRows = round2(rows * 0.1);
  const groupKey = groupByColumns.map(formatColumnRef).join(", ");

  return {
    id: nextId(),
    type: "Aggregate",
    table: undefined,
    estimatedRows,
    estimatedCost: cost,
    details: `Group Key: ${groupKey}`,
    children: [child],
    warnings: [],
  };
}

function buildLimitNode(
  child: PlanNode,
  nextId: () => string,
): PlanNode {
  const estimatedRows = Math.min(DEFAULT_LIMIT_VALUE, child.estimatedRows);

  return {
    id: nextId(),
    type: "Limit",
    table: undefined,
    estimatedRows: round2(estimatedRows),
    estimatedCost: 0,
    details: `Limit: ${round2(estimatedRows)} rows`,
    children: [child],
    warnings: [],
  };
}

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Build a heuristic EXPLAIN-like plan tree for a parsed SELECT query
 * without executing against a real database.
 *
 * The returned tree of `PlanNode` objects mirrors a simplified PostgreSQL
 * EXPLAIN output, with relative cost estimates and row cardinality guesses
 * based on schema metadata and simple selectivity heuristics.
 */
export function estimatePlan(
  query: ParsedQuery,
  schema: SchemaMetadata,
): PlanNode {
  const nextId = createIdGenerator();

  // ── 1. Build leaf scan nodes for each table ───────────────────────────

  const scanNodes = new Map<string, PlanNode>();

  for (const tableRef of query.tables) {
    const node = buildScanNode(
      tableRef.name,
      schema,
      query.whereConditions,
      nextId,
    );
    // Key by name so joins can look up either side
    scanNodes.set(tableRef.name, node);
    if (tableRef.alias) {
      scanNodes.set(tableRef.alias, node);
    }
  }

  // ── 2. Build join tree left-to-right ──────────────────────────────────

  let currentRoot: PlanNode | undefined;

  if (query.joins.length === 0) {
    // No explicit joins — if there are multiple tables it is an implicit
    // cross join, but we just pick the first (or only) scan node.
    const firstTable = query.tables[0];
    currentRoot = firstTable
      ? scanNodes.get(firstTable.name)
      : undefined;
  } else {
    for (const join of query.joins) {
      const leftNode = currentRoot ?? scanNodes.get(join.leftTable);
      const rightNode = scanNodes.get(join.rightTable);

      if (!leftNode || !rightNode) {
        // Fallback: if we cannot resolve a side, skip this join
        currentRoot = currentRoot ?? leftNode ?? rightNode;
        continue;
      }

      currentRoot = buildJoinNode(
        leftNode,
        rightNode,
        join.type,
        join.onColumns,
        schema,
        nextId,
      );
    }
  }

  // Safety fallback — should not happen for valid queries
  if (!currentRoot) {
    currentRoot = {
      id: nextId(),
      type: "Result",
      table: undefined,
      estimatedRows: 0,
      estimatedCost: 0,
      details: "Empty result",
      children: [],
      warnings: ["No tables found in query"],
    };
  }

  // ── 3. Add Aggregate (GROUP BY) above the join/scan tree ──────────────

  if (query.hasGroupBy && query.groupByColumns.length > 0) {
    currentRoot = buildAggregateNode(currentRoot, query.groupByColumns, nextId);
  }

  // ── 4. Add Sort (ORDER BY) ────────────────────────────────────────────

  if (query.hasOrderBy && query.orderByColumns.length > 0) {
    currentRoot = buildSortNode(currentRoot, query.orderByColumns, nextId);
  }

  // ── 5. Add Limit ─────────────────────────────────────────────────────

  if (query.hasLimit) {
    currentRoot = buildLimitNode(currentRoot, nextId);
  }

  return currentRoot;
}
