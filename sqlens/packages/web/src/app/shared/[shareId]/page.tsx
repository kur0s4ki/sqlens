"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Header from "@/components/layout/Header";
import AnalysisResults from "@/components/analysis/AnalysisResults";
import { getSharedAnalysis } from "@/lib/api-client";
import type { AnalysisResult } from "@/lib/types";

export default function SharedAnalysisPage() {
  const params = useParams<{ shareId: string }>();
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!params.shareId) return;
    getSharedAnalysis(params.shareId)
      .then(setResult)
      .catch(() => setError("Analysis not found or link has expired."))
      .finally(() => setLoading(false));
  }, [params.shareId]);

  return (
    <>
      <Header />
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 p-4">
        {loading && (
          <div className="flex h-64 items-center justify-center text-gray-500">
            Loading analysis...
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-800/50 bg-red-900/20 px-4 py-3 text-sm text-red-400">
            {error}
          </div>
        )}

        {result && (
          <>
            <div className="rounded-lg border border-gray-800 bg-gray-900/50 p-4">
              <h2 className="mb-2 text-sm font-medium text-gray-400">
                Shared Query Analysis
              </h2>
              <pre className="overflow-x-auto text-sm text-gray-300">
                {result.queryText}
              </pre>
            </div>

            <AnalysisResults
              ruleResults={result.ruleResults}
              claudeSuggestions={result.claudeSuggestions}
              estimatedPlan={result.estimatedPlan}
              modelUsed={result.modelUsed}
            />

            <a
              href="/"
              className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-500"
            >
              Try it yourself
            </a>
          </>
        )}
      </main>
    </>
  );
}
