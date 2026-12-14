"use client";

import { useState } from "react";
import type { RuleFinding, Severity } from "@/lib/types";

interface IssuesListProps {
  findings: RuleFinding[];
}

const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

const SEVERITY_STYLES: Record<Severity, { badge: string; border: string }> = {
  critical: {
    badge: "bg-red-900/50 text-red-400 border border-red-700/50",
    border: "border-l-red-500",
  },
  warning: {
    badge: "bg-yellow-900/50 text-yellow-400 border border-yellow-700/50",
    border: "border-l-yellow-500",
  },
  info: {
    badge: "bg-blue-900/50 text-blue-400 border border-blue-700/50",
    border: "border-l-blue-500",
  },
};

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <button
      onClick={handleCopy}
      className="rounded px-2 py-1 text-xs text-gray-400 transition-colors hover:bg-gray-700 hover:text-gray-200"
      title="Copy to clipboard"
    >
      {copied ? (
        <span className="flex items-center gap-1">
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
          Copied
        </span>
      ) : (
        <span className="flex items-center gap-1">
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9.75a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184"
            />
          </svg>
          Copy
        </span>
      )}
    </button>
  );
}

export default function IssuesList({ findings }: IssuesListProps) {
  const sorted = [...findings].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );

  if (sorted.length === 0) {
    return (
      <div className="flex h-[200px] items-center justify-center text-sm text-gray-500">
        No findings to display.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {sorted.map((finding, idx) => {
        const styles = SEVERITY_STYLES[finding.severity];
        const location = [finding.location.table, finding.location.column]
          .filter(Boolean)
          .join(".");

        return (
          <div
            key={`${finding.ruleId}-${idx}`}
            className={`rounded-lg border-l-4 bg-gray-800 p-4 ${styles.border}`}
          >
            {/* Header row */}
            <div className="mb-2 flex items-center gap-3">
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${styles.badge}`}
              >
                {finding.severity}
              </span>
              <h3 className="text-sm font-bold text-gray-100">
                {finding.title}
              </h3>
            </div>

            {/* Description */}
            <p className="mb-2 text-sm leading-relaxed text-gray-300">
              {finding.description}
            </p>

            {/* Location */}
            {location && (
              <p className="mb-2 text-xs text-gray-500">
                Location:{" "}
                <span className="font-mono text-gray-400">{location}</span>
              </p>
            )}

            {/* Suggested fix */}
            {finding.suggestedFix && (
              <div className="mt-3">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-medium text-gray-400">
                    Suggested fix
                  </span>
                  <CopyButton text={finding.suggestedFix} />
                </div>
                <pre className="overflow-x-auto rounded-md bg-gray-900 p-3 font-mono text-xs leading-relaxed text-green-400">
                  <code>{finding.suggestedFix}</code>
                </pre>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
