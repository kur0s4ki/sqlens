import type { Rule } from "../types/index.js";

import { sequentialScanRule } from "./sequential-scan.rule.js";
import { nPlusOneRule } from "./n-plus-one.rule.js";
import { missingIndexRule } from "./missing-index.rule.js";
import { cartesianJoinRule } from "./cartesian-join.rule.js";
import { subqueryRewriteRule } from "./subquery-rewrite.rule.js";

/**
 * All registered analysis rules, in the order they are evaluated.
 */
export const rules: Rule[] = [
  sequentialScanRule,
  nPlusOneRule,
  missingIndexRule,
  cartesianJoinRule,
  subqueryRewriteRule,
];
