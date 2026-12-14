import { describe, it, expect } from 'vitest';
import { parseSQL } from '../../src/services/sql-parser.service.js';
import { analyzeSchema } from '../../src/services/schema-analyzer.service.js';
import { missingIndexRule } from '../../src/rules/missing-index.rule.js';

describe('missingIndexRule', () => {
  it('flags WHERE columns without indexes', async () => {
    const query = await parseSQL(
      'SELECT * FROM users WHERE email = $1'
    );
    const schema = await analyzeSchema(
      'CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT, name TEXT);'
    );

    const findings = missingIndexRule.evaluate(query, schema);
    const emailFinding = findings.find(
      (f) => f.location.column === 'email' && f.title.includes('Missing index')
    );
    expect(emailFinding).toBeDefined();
    expect(emailFinding!.ruleId).toBe('missing-index');
    expect(emailFinding!.suggestedFix).toContain('CREATE INDEX');
  });

  it('flags JOIN ON columns without indexes', async () => {
    const query = await parseSQL(
      'SELECT * FROM orders o JOIN users u ON o.user_id = u.id'
    );
    const schema = await analyzeSchema(`
      CREATE TABLE orders (id SERIAL PRIMARY KEY, user_id INTEGER);
      CREATE TABLE users (id SERIAL PRIMARY KEY, name TEXT);
    `);

    const findings = missingIndexRule.evaluate(query, schema);
    // user_id on orders has no index (id on users has the pkey index)
    const userIdFinding = findings.find(
      (f) => f.location.column === 'user_id' && f.location.table === 'orders'
    );
    expect(userIdFinding).toBeDefined();
  });

  it('does NOT flag indexed columns', async () => {
    const query = await parseSQL(
      'SELECT * FROM users WHERE email = $1'
    );
    const schema = await analyzeSchema(`
      CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT);
      CREATE INDEX idx_users_email ON users(email);
    `);

    const findings = missingIndexRule.evaluate(query, schema);
    const emailFinding = findings.find(
      (f) => f.location.column === 'email' && f.title.includes('Missing index')
    );
    expect(emailFinding).toBeUndefined();
  });

  it('detects composite index opportunities (2+ unindexed cols from same table)', async () => {
    const query = await parseSQL(
      'SELECT * FROM users WHERE email = $1 AND status = $2'
    );
    const schema = await analyzeSchema(
      'CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT, status TEXT);'
    );

    const findings = missingIndexRule.evaluate(query, schema);
    const compositeFinding = findings.find(
      (f) => f.title.includes('Composite index opportunity')
    );
    expect(compositeFinding).toBeDefined();
    expect(compositeFinding!.suggestedFix).toContain('email');
    expect(compositeFinding!.suggestedFix).toContain('status');
  });
});
