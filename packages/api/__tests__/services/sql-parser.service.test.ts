import { describe, it, expect } from 'vitest';
import { parseSQL, parseMultipleSQL } from '../../src/services/sql-parser.service.js';

describe('parseSQL', () => {
  it('parses a simple SELECT with table alias correctly', async () => {
    const result = await parseSQL('SELECT u.id, u.name FROM users u');
    expect(result.tables).toHaveLength(1);
    expect(result.tables[0].name).toBe('users');
    expect(result.tables[0].alias).toBe('u');
  });

  it('extracts column references (qualified and unqualified)', async () => {
    const result = await parseSQL('SELECT u.id, name FROM users u');
    // u.id should be qualified (resolved to "users")
    const qualified = result.columns.find((c) => c.column === 'id');
    expect(qualified).toBeDefined();
    expect(qualified!.table).toBe('users');
    // name is unqualified
    const unqualified = result.columns.find((c) => c.column === 'name');
    expect(unqualified).toBeDefined();
    expect(unqualified!.table).toBeUndefined();
  });

  it('extracts JOIN info (type, tables, ON columns)', async () => {
    const result = await parseSQL(
      'SELECT o.id FROM orders o INNER JOIN users u ON o.user_id = u.id'
    );
    expect(result.joins).toHaveLength(1);
    const join = result.joins[0];
    expect(join.type).toBe('INNER');
    expect(join.leftTable).toBe('o');
    expect(join.rightTable).toBe('u');
    expect(join.onColumns).toHaveLength(1);
    expect(join.onColumns[0].left.column).toBe('user_id');
    expect(join.onColumns[0].right.column).toBe('id');
  });

  it('extracts WHERE conditions with operators', async () => {
    const result = await parseSQL(
      'SELECT * FROM users WHERE status = $1 AND age > 18'
    );
    expect(result.whereConditions.length).toBeGreaterThanOrEqual(2);

    const statusCond = result.whereConditions.find(
      (c) => c.column.column === 'status'
    );
    expect(statusCond).toBeDefined();
    expect(statusCond!.operator).toBe('=');
    expect(statusCond!.isParameterized).toBe(true);

    const ageCond = result.whereConditions.find(
      (c) => c.column.column === 'age'
    );
    expect(ageCond).toBeDefined();
    expect(ageCond!.operator).toBe('>');
    expect(ageCond!.isParameterized).toBe(false);
  });

  it('detects subqueries', async () => {
    const result = await parseSQL(
      'SELECT * FROM users WHERE id IN (SELECT user_id FROM orders)'
    );
    expect(result.hasSubqueries).toBe(true);
    expect(result.subqueries.length).toBeGreaterThanOrEqual(1);
    const sub = result.subqueries[0];
    expect(sub.tables[0].name).toBe('orders');
  });

  it('detects ORDER BY, GROUP BY, LIMIT, DISTINCT', async () => {
    const result = await parseSQL(
      'SELECT DISTINCT department, COUNT(*) FROM employees GROUP BY department ORDER BY department LIMIT 10'
    );
    expect(result.hasOrderBy).toBe(true);
    expect(result.orderByColumns.length).toBeGreaterThanOrEqual(1);
    expect(result.hasGroupBy).toBe(true);
    expect(result.groupByColumns.length).toBeGreaterThanOrEqual(1);
    expect(result.hasLimit).toBe(true);
    expect(result.hasDistinct).toBe(true);
  });

  it('throws on empty input', async () => {
    await expect(parseSQL('')).rejects.toThrow('SQL query is empty');
    await expect(parseSQL('   ')).rejects.toThrow('SQL query is empty');
  });

  it('throws on non-SELECT statements (INSERT, UPDATE)', async () => {
    await expect(
      parseSQL('INSERT INTO users (name) VALUES (\'test\')')
    ).rejects.toThrow('Only SELECT statements are supported');
    await expect(
      parseSQL('UPDATE users SET name = \'test\' WHERE id = 1')
    ).rejects.toThrow('Only SELECT statements are supported');
  });
});

describe('parseMultipleSQL', () => {
  it('handles multiple statements', async () => {
    const results = await parseMultipleSQL(
      'SELECT * FROM users; SELECT * FROM orders;'
    );
    expect(results).toHaveLength(2);
    expect(results[0].tables[0].name).toBe('users');
    expect(results[1].tables[0].name).toBe('orders');
  });

  it('skips non-SELECT statements', async () => {
    const results = await parseMultipleSQL(
      'INSERT INTO users (name) VALUES (\'test\'); SELECT * FROM orders;'
    );
    expect(results).toHaveLength(1);
    expect(results[0].tables[0].name).toBe('orders');
  });
});
