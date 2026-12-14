"use client";

import type { ClaudeSuggestion } from "@/lib/types";
import SuggestionCard from "./SuggestionCard";

interface SuggestionsListProps {
  suggestions: ClaudeSuggestion[];
  onApplySuggestion?: (sql: string) => void;
}

export default function SuggestionsList({
  suggestions,
  onApplySuggestion,
}: SuggestionsListProps) {
  if (suggestions.length === 0) {
    return (
      <div className="flex h-[200px] items-center justify-center text-sm text-gray-500">
        <div className="text-center">
          <svg
            className="mx-auto mb-2 h-8 w-8 text-gray-600"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.5}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.455 2.456L21.75 6l-1.036.259a3.375 3.375 0 00-2.455 2.456z"
            />
          </svg>
          <p>No AI suggestions</p>
          <p className="mt-1 text-xs text-gray-600">
            Run a deep analysis to get AI-powered recommendations.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {suggestions.map((suggestion, idx) => (
        <SuggestionCard
          key={`${suggestion.type}-${idx}`}
          suggestion={suggestion}
          onApply={onApplySuggestion}
        />
      ))}
    </div>
  );
}
