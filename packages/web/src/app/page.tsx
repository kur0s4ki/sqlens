"use client";

import { useState, useCallback } from "react";
import dynamic from "next/dynamic";
import Header from "@/components/layout/Header";
import EditorToolbar from "@/components/editor/EditorToolbar";
import AnalysisResults from "@/components/analysis/AnalysisResults";
import { analyzeQuery, RateLimitError } from "@/lib/api-client";
import { EXAMPLE_QUERIES } from "@/lib/constants";
import type { AnalysisResult } from "@/lib/types";

// Lazy-load Monaco editors to avoid SSR issues
const SqlEditor = dynamic(() => import("@/components/editor/SqlEditor"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center bg-gray-900 text-gray-500">
      Loading editor...
    </div>
  ),
});

const SchemaEditor = dynamic(() => import("@/components/editor/SchemaEditor"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center bg-gray-900 text-gray-500">
      Loading editor...
    </div>
  ),
});

export default function Home() {
  const [queryText, setQueryText] = useState("");
  const [schemaText, setSchemaText] = useState("");
  const [estimatedRowCounts, setEstimatedRowCounts] = useState<Record<string, number>>({});
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deepRemaining, setDeepRemaining] = useState(3);

  const handleAnalyze = useCallback(
    async (deep: boolean = false) => {
      if (!queryText.trim() || !schemaText.trim()) {
        setError("Please enter both a SQL query and schema.");
        return;
      }

      setIsLoading(true);
      setError(null);

      try {
        const analysis = await analyzeQuery({
          queryText,
          schemaText,
          options: {
            deepAnalysis: deep,
            ...(Object.keys(estimatedRowCounts).length > 0 && { estimatedRowCounts }),
          },
        });
        setResult(analysis);
        if (deep) setDeepRemaining((r) => Math.max(0, r - 1));
      } catch (err) {
        if (err instanceof RateLimitError) {
          setError("Rate limit reached. Please try again later.");
          if (deep) setDeepRemaining(0);
        } else {
          setError(
            err instanceof Error ? err.message : "Analysis failed. Please try again.",
          );
        }
      } finally {
        setIsLoading(false);
      }
    },
    [queryText, schemaText, estimatedRowCounts],
  );

  const handleClear = useCallback(() => {
    setQueryText("");
    setSchemaText("");
    setEstimatedRowCounts({});
    setResult(null);
    setError(null);
  }, []);

  const loadExample = useCallback((index: number) => {
    const example = EXAMPLE_QUERIES[index];
    if (!example) return;
    setQueryText(example.queryText);
    setSchemaText(example.schemaText);
    setEstimatedRowCounts(example.estimatedRowCounts);
    setResult(null);
    setError(null);
  }, []);

  const handleApplySuggestion = useCallback(
    (sql: string) => {
      setQueryText(sql);
      setResult(null);
    },
    [],
  );

  return (
    <>
      <Header />
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 p-4">
        {/* Example Queries */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-gray-500">
            Try an example:
          </span>
          {EXAMPLE_QUERIES.map((ex, i) => (
            <button
              key={ex.name}
              onClick={() => loadExample(i)}
              className="rounded-md border border-gray-700 bg-gray-800/50 px-2.5 py-1 text-xs text-gray-300 transition hover:border-blue-500 hover:text-blue-400"
            >
              {ex.name}
            </button>
          ))}
        </div>

        {/* Editors */}
        <div className="grid min-h-[300px] grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex flex-col overflow-hidden rounded-lg border border-gray-800">
            <div className="border-b border-gray-800 bg-gray-900/50 px-3 py-2 text-xs font-medium text-gray-400">
              SQL Query
            </div>
            <div className="flex-1">
              <SqlEditor value={queryText} onChange={setQueryText} />
            </div>
          </div>
          <div className="flex flex-col overflow-hidden rounded-lg border border-gray-800">
            <div className="border-b border-gray-800 bg-gray-900/50 px-3 py-2 text-xs font-medium text-gray-400">
              Schema (CREATE TABLE + CREATE INDEX)
            </div>
            <div className="flex-1">
              <SchemaEditor value={schemaText} onChange={setSchemaText} />
            </div>
          </div>
        </div>

        {/* Toolbar */}
        <EditorToolbar
          onAnalyze={() => handleAnalyze(false)}
          onDeepAnalyze={() => handleAnalyze(true)}
          onClear={handleClear}
          isLoading={isLoading}
          deepAnalysisRemaining={deepRemaining}
        />

        {/* Error */}
        {error && (
          <div className="rounded-lg border border-red-800/50 bg-red-900/20 px-4 py-3 text-sm text-red-400">
            {error}
          </div>
        )}

        {/* Results */}
        {result && (
          <AnalysisResults
            ruleResults={result.ruleResults}
            claudeSuggestions={result.claudeSuggestions}
            estimatedPlan={result.estimatedPlan}
            modelUsed={result.modelUsed}
            onApplySuggestion={handleApplySuggestion}
          />
        )}
      </main>
    </>
  );
}
