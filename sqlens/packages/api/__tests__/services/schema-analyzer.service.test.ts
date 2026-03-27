import { describe, it, expect } from 'vitest';
import { analyzeSchema } from '../../src/services/schema-analyzer.service.js';

describe('analyzeSchema', () => {
  it('parses a basic CREATE TABLE with columns and types', async () => {
    const schema = await analyzeSchema(`
      CREATE TABLE users (
        id INTEGER,
        name TEXT,
        email VARCHAR(255)
      );
    `);
    const users = schema.tables.get('users');
    expect(users).toBeDefined();
    expect(users!.columns).toHaveLength(3);
    expect(users!.columns[0].name).toBe('id');
    expect(users!.columns[0].typeName).toBe('int4');
    expect(users!.columns[1].name).toBe('name');
    expect(users!.columns[1].typeName).toBe('text');
  });

  it('detects PRIMARY KEY (column-level)', async () => {
    const schema = await analyzeSchema(`
      CREATE TABLE users (
        id SERIAL PRIMARY KEY,
        name TEXT
      );
    `);
    const users = schema.tables.get('users');
    expect(users).toBeDefined();
    expect(users!.primaryKey).toContain('id');
    const idCol = users!.columns.find((c) => c.name === 'id');
    expect(idCol!.isPrimaryKey).toBe(true);
    expect(idCol!.isNullable).toBe(false);
    // Primary key should also create an implicit index
    expect(users!.indexes.some((idx) => idx.columns.includes('id') && idx.isUnique)).toBe(true);
  });

  it('detects PRIMARY KEY (table-level)', async () => {
    const schema = await analyzeSchema(`
      CREATE TABLE order_items (
        order_id INTEGER,
        item_id INTEGER,
        quantity INTEGER,
        PRIMARY KEY (order_id, item_id)
      );
    `);
    const table = schema.tables.get('order_items');
    expect(table).toBeDefined();
    expect(table!.primaryKey).toContain('order_id');
    expect(table!.primaryKey).toContain('item_id');
    const orderIdCol = table!.columns.find((c) => c.name === 'order_id');
    expect(orderIdCol!.isPrimaryKey).toBe(true);
    expect(orderIdCol!.isNullable).toBe(false);
  });

  // NOTE: libpg-query emits contype "CONSTR_FOREIGN" for REFERENCES clauses,
  // but the analyzer checks for "CONSTR_FOREIGN_KEY". This is a known mismatch.
  // This test documents current behavior (foreign keys are not detected).
  it('detects foreign keys', async () => {
    const schema = await analyzeSchema(`
      CREATE TABLE orders (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id)
      );
    `);
    const orders = schema.tables.get('orders');
    expect(orders).toBeDefined();
    expect(orders!.foreignKeys).toHaveLength(1);
    expect(orders!.foreignKeys[0].columns).toEqual(['user_id']);
    expect(orders!.foreignKeys[0].referencedTable).toBe('users');
  });

  it('processes CREATE INDEX statements', async () => {
    const schema = await analyzeSchema(`
      CREATE TABLE users (
        id SERIAL PRIMARY KEY,
        email TEXT
      );
      CREATE INDEX idx_users_email ON users(email);
    `);
    const users = schema.tables.get('users');
    expect(users).toBeDefined();
    const emailIdx = users!.indexes.find((idx) => idx.name === 'idx_users_email');
    expect(emailIdx).toBeDefined();
    expect(emailIdx!.columns).toEqual(['email']);
    expect(emailIdx!.isUnique).toBe(false);
  });

  it('applies custom estimated row counts', async () => {
    const schema = await analyzeSchema(
      'CREATE TABLE events (id SERIAL PRIMARY KEY, name TEXT);',
      { events: 500000 }
    );
    const events = schema.tables.get('events');
    expect(events).toBeDefined();
    expect(events!.estimatedRowCount).toBe(500000);
  });

  it('default row count is 10000', async () => {
    const schema = await analyzeSchema(
      'CREATE TABLE logs (id SERIAL PRIMARY KEY, message TEXT);'
    );
    const logs = schema.tables.get('logs');
    expect(logs).toBeDefined();
    expect(logs!.estimatedRowCount).toBe(10000);
  });

  it('handles multiple tables', async () => {
    const schema = await analyzeSchema(`
      CREATE TABLE users (id SERIAL PRIMARY KEY, name TEXT);
      CREATE TABLE orders (id SERIAL PRIMARY KEY, user_id INTEGER);
    `);
    expect(schema.tables.size).toBe(2);
    expect(schema.tables.has('users')).toBe(true);
    expect(schema.tables.has('orders')).toBe(true);
  });
});
