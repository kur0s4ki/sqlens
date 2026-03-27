import { parse } from "libpg-query";
import type {
  SchemaMetadata,
  TableMetadata,
  ColumnMetadata,
  ForeignKeyMetadata,
  IndexMetadata,
} from "../types/index.js";

const DEFAULT_ROW_COUNT = 10_000;

// libpg-query constraint type constants
const CONSTR_PRIMARY = "CONSTR_PRIMARY";
const CONSTR_NOTNULL = "CONSTR_NOTNULL";
const CONSTR_DEFAULT = "CONSTR_DEFAULT";
const CONSTR_FOREIGN_KEY = "CONSTR_FOREIGN";

interface PgString {
  String: { sval: string };
}

interface PgTypeName {
  names: PgString[];
}

interface PgConstraint {
  contype: string;
  pktable?: { relname: string };
  pk_attrs?: PgString[];
  fk_attrs?: PgString[];
  keys?: PgString[];
  raw_expr?: unknown;
  cooked_expr?: string;
}

interface PgColumnDef {
  ColumnDef: {
    colname: string;
    typeName?: PgTypeName;
    constraints?: { Constraint: PgConstraint }[];
  };
}

interface PgConstraintDef {
  Constraint: PgConstraint;
}

interface PgIndexElem {
  IndexElem: {
    name: string;
  };
}

interface PgCreateStmt {
  CreateStmt: {
    relation: { relname: string };
    tableElts?: (PgColumnDef | PgConstraintDef)[];
  };
}

interface PgIndexStmt {
  IndexStmt: {
    idxname: string;
    relation: { relname: string };
    indexParams: PgIndexElem[];
    unique: boolean;
  };
}

interface PgRawStmt {
  stmt: PgCreateStmt | PgIndexStmt;
}

function extractTypeName(typeName?: PgTypeName): string {
  if (!typeName || !typeName.names || typeName.names.length === 0) {
    return "unknown";
  }
  // Take the last name entry, skipping catalog prefixes like "pg_catalog"
  const last = typeName.names[typeName.names.length - 1];
  return last?.String?.sval ?? "unknown";
}

function extractDefaultValue(constraint: PgConstraint): string | undefined {
  if (constraint.cooked_expr) {
    return constraint.cooked_expr;
  }
  if (constraint.raw_expr) {
    return JSON.stringify(constraint.raw_expr);
  }
  return undefined;
}

function processCreateTable(
  createStmt: PgCreateStmt["CreateStmt"]
): TableMetadata {
  const tableName = createStmt.relation.relname;
  const columns: ColumnMetadata[] = [];
  const primaryKey: string[] = [];
  const foreignKeys: ForeignKeyMetadata[] = [];
  const indexes: IndexMetadata[] = [];

  const tableElts = createStmt.tableElts ?? [];

  for (const elt of tableElts) {
    // Handle column definitions
    if ("ColumnDef" in elt) {
      const colDef = (elt as PgColumnDef).ColumnDef;
      let isNullable = true;
      let isPrimaryKey = false;
      let defaultValue: string | undefined;

      const constraints = colDef.constraints ?? [];
      for (const c of constraints) {
        const constraint = c.Constraint;
        switch (constraint.contype) {
          case CONSTR_PRIMARY:
            isPrimaryKey = true;
            primaryKey.push(colDef.colname);
            break;
          case CONSTR_NOTNULL:
            isNullable = false;
            break;
          case CONSTR_DEFAULT:
            defaultValue = extractDefaultValue(constraint);
            break;
          case CONSTR_FOREIGN_KEY: {
            const referencedTable = constraint.pktable?.relname ?? "";
            const referencedColumns = (constraint.pk_attrs ?? []).map(
              (a) => a.String.sval
            );
            foreignKeys.push({
              columns: [colDef.colname],
              referencedTable,
              referencedColumns,
            });
            break;
          }
        }
      }

      // Primary keys are implicitly NOT NULL
      if (isPrimaryKey) {
        isNullable = false;
      }

      columns.push({
        name: colDef.colname,
        typeName: extractTypeName(colDef.typeName),
        isNullable,
        isPrimaryKey,
        defaultValue,
      });
    }

    // Handle table-level constraints (e.g., composite PRIMARY KEY, FOREIGN KEY)
    if ("Constraint" in elt) {
      const constraint = (elt as PgConstraintDef).Constraint;

      switch (constraint.contype) {
        case CONSTR_PRIMARY: {
          const pkCols = (constraint.keys ?? []).map((k) => k.String.sval);
          primaryKey.push(...pkCols);
          // Mark those columns as primary key and not nullable
          for (const col of columns) {
            if (pkCols.includes(col.name)) {
              col.isPrimaryKey = true;
              col.isNullable = false;
            }
          }
          break;
        }
        case CONSTR_FOREIGN_KEY: {
          const fkCols = (constraint.fk_attrs ?? []).map(
            (a) => a.String.sval
          );
          const referencedTable = constraint.pktable?.relname ?? "";
          const referencedColumns = (constraint.pk_attrs ?? []).map(
            (a) => a.String.sval
          );
          foreignKeys.push({
            columns: fkCols,
            referencedTable,
            referencedColumns,
          });
          break;
        }
      }
    }
  }

  // Add an implicit index for the primary key
  if (primaryKey.length > 0) {
    indexes.push({
      name: `${tableName}_pkey`,
      columns: [...primaryKey],
      isUnique: true,
    });
  }

  return {
    name: tableName,
    columns,
    primaryKey,
    foreignKeys,
    indexes,
    estimatedRowCount: DEFAULT_ROW_COUNT,
  };
}

function processCreateIndex(
  indexStmt: PgIndexStmt["IndexStmt"],
  tables: Map<string, TableMetadata>
): void {
  const tableName = indexStmt.relation.relname;
  const table = tables.get(tableName);
  if (!table) {
    return;
  }

  const indexColumns = (indexStmt.indexParams ?? [])
    .filter((p) => p.IndexElem?.name)
    .map((p) => p.IndexElem.name);

  const index: IndexMetadata = {
    name: indexStmt.idxname,
    columns: indexColumns,
    isUnique: indexStmt.unique ?? false,
  };

  table.indexes.push(index);
}

export async function analyzeSchema(
  schemaSQL: string,
  estimatedRowCounts?: Record<string, number>
): Promise<SchemaMetadata> {
  const tables = new Map<string, TableMetadata>();

  const result = await parse(schemaSQL);
  const stmts: PgRawStmt[] = result.stmts ?? [];

  // First pass: process all CREATE TABLE statements
  for (const rawStmt of stmts) {
    const stmt = rawStmt.stmt;
    if (!stmt) continue;

    if ("CreateStmt" in stmt) {
      const table = processCreateTable(
        (stmt as PgCreateStmt).CreateStmt
      );
      tables.set(table.name, table);
    }
  }

  // Second pass: process all CREATE INDEX statements
  for (const rawStmt of stmts) {
    const stmt = rawStmt.stmt;
    if (!stmt) continue;

    if ("IndexStmt" in stmt) {
      processCreateIndex((stmt as PgIndexStmt).IndexStmt, tables);
    }
  }

  // Apply estimated row counts
  if (estimatedRowCounts) {
    for (const [tableName, count] of Object.entries(estimatedRowCounts)) {
      const table = tables.get(tableName);
      if (table) {
        table.estimatedRowCount = count;
      }
    }
  }

  return { tables };
}
