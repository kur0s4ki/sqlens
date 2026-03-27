"use client";

import { useState } from "react";
import type { ClaudeSuggestion } from "@/lib/types";

interface SuggestionCardProps {
  suggestion: ClaudeSuggestion;
  onApply?: (sqlRewrite: string) => void;
}

const TYPE_STYLES: Record<ClaudeSuggestion["type"], string> = {
  index: "bg-green-900/50 text-green-400 border border-green-700/50",
  rewrite: "bg-blue-900/50 text-blue-400 border border-blue-700/50",
  schema: "bg-purple-900/50 text-purple-400 border border-purple-700/50",
  general: "bg-gray-700/50 text-gray-300 border border-gray-600/50",
};

const IMPACT_STYLES: Record<ClaudeSuggestion["estimatedImpact"], string> = {
  high: "bg-red-900/50 text-red-400 border border-red-700/50",
  medium: "bg-yellow-900/50 text-yellow-400 border border-yellow-700/50",
  low: "bg-green-900/50 text-green-400 border border-green-700/50",
};

const CONFIDENCE_CONFIG: Record<
  ClaudeSuggestion["confidence"],
  { width: string; color: string; label: string }
> = {
  high: { width: "w-full", color: "bg-green-500", label: "High confidence" },
  medium: { width: "w-2/3", color: "bg-yellow-500", label: "Medium confidence" },
  low: { width: "w-1/3", color: "bg-red-500", label: "Low confidence" },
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

export default function SuggestionCard({
  suggestion,
  onApply,
}: SuggestionCardProps) {
  const conf = CONFIDENCE_CONFIG[suggestion.confidence];

  return (
    <div className="rounded-lg bg-gray-800 p-4">
      {/* Header: type + impact badges */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${TYPE_STYLES[suggestion.type]}`}
        >
          {suggestion.type}
        </span>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${IMPACT_STYLES[suggestion.estimatedImpact]}`}
        >
          {suggestion.estimatedImpact} impact
        </span>
      </div>

      {/* Title */}
      <h3 className="mb-2 text-sm font-bold text-gray-100">
        {suggestion.title}
      </h3>

      {/* Description */}
      <p className="mb-3 text-sm leading-relaxed text-gray-300">
        {suggestion.description}
      </p>

      {/* SQL Rewrite */}
      {suggestion.sqlRewrite && (
        <div className="mb-3">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-medium text-gray-400">
              Suggested SQL
            </span>
            <div className="flex items-center gap-1">
              <CopyButton text={suggestion.sqlRewrite} />
              {onApply && suggestion.type === "rewrite" && (
                <button
                  onClick={() => onApply(suggestion.sqlRewrite!)}
                  className="rounded bg-blue-600 px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-blue-500"
                >
                  Apply
                </button>
              )}
            </div>
          </div>
          <pre className="overflow-x-auto rounded-md bg-gray-900 p-3 font-mono text-xs leading-relaxed text-blue-300">
            <code>{suggestion.sqlRewrite}</code>
          </pre>
        </div>
      )}

      {/* Confidence indicator */}
      <div className="flex items-center gap-2">
        <span className="text-xs text-gray-500">{conf.label}</span>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-700">
          <div
            className={`h-full rounded-full transition-all ${conf.color} ${conf.width}`}
          />
        </div>
      </div>
    </div>
  );
}
