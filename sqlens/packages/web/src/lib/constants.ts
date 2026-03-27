export interface ExampleQuery {
  name: string;
  queryText: string;
  schemaText: string;
  estimatedRowCounts: Record<string, number>;
}

export const EXAMPLE_QUERIES: ExampleQuery[] = [
  // 1 - N+1 Query Pattern
  {
    name: "N+1 Query Pattern",
    queryText: [
      "-- Parent query",
      "SELECT id, name FROM authors;",
      "",
      "-- Executed once per author (N times)",
      "SELECT id, title, published_at",
      "FROM books",
      "WHERE author_id = $1;",
    ].join("\n"),
    schemaText: [
      "CREATE TABLE authors (",
      "  id    SERIAL PRIMARY KEY,",
      "  name  VARCHAR(200) NOT NULL",
      ");",
      "",
      "CREATE TABLE books (",
      "  id           SERIAL PRIMARY KEY,",
      "  title        VARCHAR(300) NOT NULL,",
      "  author_id    INT REFERENCES authors(id),",
      "  published_at DATE",
      ");",
    ].join("\n"),
    estimatedRowCounts: {
      authors: 5_000,
      books: 120_000,
    },
  },

  // 2 - Missing Index
  {
    name: "Missing Index",
    queryText: [
      "SELECT o.id, o.total, c.email",
      "FROM orders o",
      "JOIN customers c ON c.id = o.customer_id",
      "WHERE o.status = 'pending'",
      "  AND o.created_at > '2025-01-01';",
    ].join("\n"),
    schemaText: [
      "CREATE TABLE customers (",
      "  id    SERIAL PRIMARY KEY,",
      "  email VARCHAR(255) NOT NULL UNIQUE",
      ");",
      "",
      "CREATE TABLE orders (",
      "  id          SERIAL PRIMARY KEY,",
      "  customer_id INT REFERENCES customers(id),",
      "  status      VARCHAR(20) NOT NULL,",
      "  total       NUMERIC(10,2),",
      "  created_at  TIMESTAMPTZ DEFAULT now()",
      ");",
      "-- Note: no index on orders.status or orders.created_at",
    ].join("\n"),
    estimatedRowCounts: {
      customers: 50_000,
      orders: 2_000_000,
    },
  },

  // 3 - Cartesian Join
  {
    name: "Cartesian Join",
    queryText: [
      "SELECT p.name, t.tag_name",
      "FROM products p, tags t;",
    ].join("\n"),
    schemaText: [
      "CREATE TABLE products (",
      "  id   SERIAL PRIMARY KEY,",
      "  name VARCHAR(200) NOT NULL",
      ");",
      "",
      "CREATE TABLE tags (",
      "  id       SERIAL PRIMARY KEY,",
      "  tag_name VARCHAR(100) NOT NULL",
      ");",
      "",
      "CREATE TABLE product_tags (",
      "  product_id INT REFERENCES products(id),",
      "  tag_id     INT REFERENCES tags(id),",
      "  PRIMARY KEY (product_id, tag_id)",
      ");",
    ].join("\n"),
    estimatedRowCounts: {
      products: 10_000,
      tags: 500,
      product_tags: 35_000,
    },
  },

  // 4 - Complex Query with Scalar Subquery
  {
    name: "Complex Query with Subquery",
    queryText: [
      "SELECT",
      "  e.id,",
      "  e.name,",
      "  d.department_name,",
      "  (SELECT AVG(s.amount)",
      "   FROM salaries s",
      "   WHERE s.employee_id = e.id) AS avg_salary",
      "FROM employees e",
      "JOIN departments d ON d.id = e.department_id",
      "WHERE d.department_name = 'Engineering'",
      "ORDER BY avg_salary DESC;",
    ].join("\n"),
    schemaText: [
      "CREATE TABLE departments (",
      "  id              SERIAL PRIMARY KEY,",
      "  department_name VARCHAR(100) NOT NULL",
      ");",
      "",
      "CREATE TABLE employees (",
      "  id            SERIAL PRIMARY KEY,",
      "  name          VARCHAR(200) NOT NULL,",
      "  department_id INT REFERENCES departments(id)",
      ");",
      "",
      "CREATE TABLE salaries (",
      "  id          SERIAL PRIMARY KEY,",
      "  employee_id INT REFERENCES employees(id),",
      "  amount      NUMERIC(12,2) NOT NULL,",
      "  paid_at     DATE NOT NULL",
      ");",
    ].join("\n"),
    estimatedRowCounts: {
      departments: 25,
      employees: 8_000,
      salaries: 200_000,
    },
  },
];
