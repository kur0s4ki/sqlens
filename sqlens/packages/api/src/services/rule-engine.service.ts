import type {
  ParsedQuery,
  SchemaMetadata,
  RuleFinding,
  Severity,
} from "../types/index.js";
import { rules } from "../rules/index.js";

/**
 * Numeric weight for each severity level so findings can be sorted with the
 * most critical items first.
 */
const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

/**
 * Run every registered rule against a parsed query and its schema metadata,
 * returning the aggregated findings sorted by severity (critical first).
 */
export function runRules(
  query: ParsedQuery,
  schema: SchemaMetadata,
): RuleFinding[] {
  const findings: RuleFinding[] = [];

  for (const rule of rules) {
    try {
      const result = rule.evaluate(query, schema);
      findings.push(...result);
    } catch (err) {
      // A failing rule should not prevent other rules from running.
      // Emit a diagnostic finding so the caller knows something went wrong.
      findings.push({
        ruleId: rule.id,
        severity: "info",
        title: `Rule "${rule.name}" threw an error`,
        description:
          err instanceof Error ? err.message : "Unknown rule evaluation error",
        location: {},
      });
    }
  }

  // Sort by severity: critical -> warning -> info
  findings.sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );

  return findings;
}
