import { describe, it, expect } from 'vitest';
import { parseSQL } from '../../src/services/sql-parser.service.js';
import { analyzeSchema } from '../../src/services/schema-analyzer.service.js';
import { sequentialScanRule } from '../../src/rules/sequential-scan.rule.js';

describe('sequentialScanRule', () => {
  it('flags unindexed WHERE column on table with >10k rows', async () => {
    const query = await parseSQL(
      'SELECT * FROM users u WHERE u.email = $1'
    );
    const schema = await analyzeSchema(
      'CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT, name TEXT);',
      { users: 500000 }
    );

    const findings = sequentialScanRule.evaluate(query, schema);
    expect(findings.length).toBeGreaterThanOrEqual(1);
    const emailFinding = findings.find((f) => f.location.column === 'email');
    expect(emailFinding).toBeDefined();
    expect(emailFinding!.ruleId).toBe('sequential-scan');
    expect(emailFinding!.suggestedFix).toContain('CREATE INDEX');
    expect(emailFinding!.suggestedFix).toContain('users');
    expect(emailFinding!.suggestedFix).toContain('email');
  });

  it('does NOT flag when column has an index', async () => {
    const query = await parseSQL(
      'SELECT * FROM users u WHERE u.email = $1'
    );
    const schema = await analyzeSchema(
      `CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT);
       CREATE INDEX idx_users_email ON users(email);`,
      { users: 500000 }
    );

    const findings = sequentialScanRule.evaluate(query, schema);
    const emailFinding = findings.find((f) => f.location.column === 'email');
    expect(emailFinding).toBeUndefined();
  });

  it('does NOT flag small tables (<=10k rows)', async () => {
    const query = await parseSQL(
      'SELECT * FROM config c WHERE c.key = $1'
    );
    const schema = await analyzeSchema(
      'CREATE TABLE config (id SERIAL PRIMARY KEY, key TEXT, value TEXT);',
      { config: 5000 }
    );

    const findings = sequentialScanRule.evaluate(query, schema);
    expect(findings).toHaveLength(0);
  });

  it('uses "critical" severity for >100k rows', async () => {
    const query = await parseSQL(
      'SELECT * FROM events e WHERE e.type = $1'
    );
    const schema = await analyzeSchema(
      'CREATE TABLE events (id SERIAL PRIMARY KEY, type TEXT);',
      { events: 200000 }
    );

    const findings = sequentialScanRule.evaluate(query, schema);
    const typeFinding = findings.find((f) => f.location.column === 'type');
    expect(typeFinding).toBeDefined();
    expect(typeFinding!.severity).toBe('critical');
  });

  it('uses "warning" severity for 10k-100k rows', async () => {
    const query = await parseSQL(
      'SELECT * FROM events e WHERE e.type = $1'
    );
    const schema = await analyzeSchema(
      'CREATE TABLE events (id SERIAL PRIMARY KEY, type TEXT);',
      { events: 50000 }
    );

    const findings = sequentialScanRule.evaluate(query, schema);
    const typeFinding = findings.find((f) => f.location.column === 'type');
    expect(typeFinding).toBeDefined();
    expect(typeFinding!.severity).toBe('warning');
  });

  it('suggests correct CREATE INDEX statement', async () => {
    const query = await parseSQL(
      'SELECT * FROM orders o WHERE o.status = $1'
    );
    const schema = await analyzeSchema(
      'CREATE TABLE orders (id SERIAL PRIMARY KEY, status TEXT);',
      { orders: 500000 }
    );

    const findings = sequentialScanRule.evaluate(query, schema);
    const statusFinding = findings.find((f) => f.location.column === 'status');
    expect(statusFinding).toBeDefined();
    expect(statusFinding!.suggestedFix).toBe(
      'CREATE INDEX idx_orders_status ON orders(status);'
    );
  });

  it('works with unqualified columns on single-table queries', async () => {
    const query = await parseSQL(
      'SELECT * FROM users WHERE email = $1'
    );
    const schema = await analyzeSchema(
      'CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT);',
      { users: 500000 }
    );

    const findings = sequentialScanRule.evaluate(query, schema);
    const emailFinding = findings.find((f) => f.location.column === 'email');
    expect(emailFinding).toBeDefined();
    expect(emailFinding!.location.table).toBe('users');
  });
});
