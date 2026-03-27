import { describe, it, expect } from 'vitest';
import { parseSQL } from '../../src/services/sql-parser.service.js';
import { analyzeSchema } from '../../src/services/schema-analyzer.service.js';
import { estimatePlan } from '../../src/services/plan-estimator.service.js';

describe('estimatePlan', () => {
  it('simple single-table query produces Seq Scan or Index Scan', async () => {
    const query = await parseSQL('SELECT * FROM users WHERE email = $1');
    const schema = await analyzeSchema(
      'CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT);'
    );

    const plan = estimatePlan(query, schema);
    // email has no index, so it should be a Seq Scan
    expect(plan.type).toBe('Seq Scan');
    expect(plan.table).toBe('users');
    expect(plan.estimatedRows).toBeGreaterThan(0);

    // Now with an index on email, should be Index Scan
    const schemaWithIndex = await analyzeSchema(`
      CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT);
      CREATE INDEX idx_users_email ON users(email);
    `);
    const planIndexed = estimatePlan(query, schemaWithIndex);
    expect(planIndexed.type).toBe('Index Scan');
  });

  it('JOIN query produces appropriate join node type', async () => {
    const query = await parseSQL(
      'SELECT * FROM orders o JOIN users u ON o.user_id = u.id'
    );
    const schema = await analyzeSchema(`
      CREATE TABLE orders (id SERIAL PRIMARY KEY, user_id INTEGER);
      CREATE TABLE users (id SERIAL PRIMARY KEY, name TEXT);
    `);

    const plan = estimatePlan(query, schema);
    // The top node should be a join type
    expect(['Hash Join', 'Nested Loop', 'Merge Join']).toContain(plan.type);
    expect(plan.children).toHaveLength(2);
  });

  it('ORDER BY adds Sort node', async () => {
    const query = await parseSQL(
      'SELECT * FROM users ORDER BY name'
    );
    const schema = await analyzeSchema(
      'CREATE TABLE users (id SERIAL PRIMARY KEY, name TEXT);'
    );

    const plan = estimatePlan(query, schema);
    expect(plan.type).toBe('Sort');
    expect(plan.details).toContain('Sort Key');
    expect(plan.children).toHaveLength(1);
  });

  it('GROUP BY adds Aggregate node', async () => {
    const query = await parseSQL(
      'SELECT department, COUNT(*) FROM employees GROUP BY department'
    );
    const schema = await analyzeSchema(
      'CREATE TABLE employees (id SERIAL PRIMARY KEY, department TEXT);'
    );

    const plan = estimatePlan(query, schema);
    expect(plan.type).toBe('Aggregate');
    expect(plan.details).toContain('Group Key');
    expect(plan.children).toHaveLength(1);
  });

  it('LIMIT adds Limit node', async () => {
    const query = await parseSQL(
      'SELECT * FROM users LIMIT 10'
    );
    const schema = await analyzeSchema(
      'CREATE TABLE users (id SERIAL PRIMARY KEY, name TEXT);'
    );

    const plan = estimatePlan(query, schema);
    expect(plan.type).toBe('Limit');
    expect(plan.children).toHaveLength(1);
    expect(plan.estimatedRows).toBeLessThanOrEqual(100);
  });
});
