"use client";

import { useState } from "react";
import type { RuleFinding, ClaudeSuggestion, PlanNode } from "@/lib/types";
import IssuesList from "./IssuesList";
import SuggestionsList from "./SuggestionsList";
import QueryPlanGraph from "../plan-viewer/QueryPlanGraph";

type Tab = "findings" | "plan" | "suggestions";

interface AnalysisResultsProps {
  ruleResults: RuleFinding[];
  claudeSuggestions: ClaudeSuggestion[];
  estimatedPlan: PlanNode;
  modelUsed?: string;
  onApplySuggestion?: (sql: string) => void;
}

export default function AnalysisResults({
  ruleResults,
  claudeSuggestions,
  estimatedPlan,
  modelUsed,
  onApplySuggestion,
}: AnalysisResultsProps) {
  const [activeTab, setActiveTab] = useState<Tab>("findings");

  const tabs: { key: Tab; label: string }[] = [
    { key: "findings", label: `Findings (${ruleResults.length})` },
    { key: "plan", label: "Query Plan" },
    { key: "suggestions", label: `AI Suggestions (${claudeSuggestions.length})` },
  ];

  const hasResults =
    ruleResults.length > 0 || claudeSuggestions.length > 0;

  return (
    <div className="flex flex-col rounded-lg bg-gray-900">
      {/* Tab bar */}
      <div className="flex items-center border-b border-gray-700">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`relative px-5 py-3 text-sm font-medium transition-colors ${
              activeTab === tab.key
                ? "text-blue-400"
                : "text-gray-400 hover:text-gray-200"
            }`}
          >
            {tab.label}
            {activeTab === tab.key && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-400" />
            )}
          </button>
        ))}

        {modelUsed && (
          <span className="ml-auto mr-4 text-xs text-gray-500">
            Model: {modelUsed}
          </span>
        )}
      </div>

      {/* Tab content */}
      <div className="min-h-[300px] p-4">
        {!hasResults && activeTab !== "plan" ? (
          <div className="flex h-[300px] items-center justify-center text-gray-500">
            <div className="text-center">
              <svg
                className="mx-auto mb-3 h-10 w-10 text-gray-600"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
              <p className="text-sm font-medium">No issues found</p>
              <p className="mt-1 text-xs text-gray-600">
                Your query looks good!
              </p>
            </div>
          </div>
        ) : (
          <>
            {activeTab === "findings" && (
              <IssuesList findings={ruleResults} />
            )}
            {activeTab === "plan" && (
              <QueryPlanGraph plan={estimatedPlan} />
            )}
            {activeTab === "suggestions" && (
              <SuggestionsList suggestions={claudeSuggestions} onApplySuggestion={onApplySuggestion} />
            )}
          </>
        )}
      </div>
    </div>
  );
}
