"use client";

interface EditorToolbarProps {
  onAnalyze: () => void;
  onDeepAnalyze: () => void;
  onClear: () => void;
  isLoading: boolean;
  deepAnalysisRemaining?: number;
}

export default function EditorToolbar({
  onAnalyze,
  onDeepAnalyze,
  onClear,
  isLoading,
  deepAnalysisRemaining,
}: EditorToolbarProps) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-gray-800 px-4 py-2">
      <button
        onClick={onAnalyze}
        disabled={isLoading}
        className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Analyze
      </button>

      <button
        onClick={onDeepAnalyze}
        disabled={isLoading || deepAnalysisRemaining === 0}
        className="flex items-center gap-2 rounded-md bg-purple-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-purple-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Deep Analyze
        {deepAnalysisRemaining !== undefined && (
          <span className="rounded-full bg-purple-400/30 px-2 py-0.5 text-xs">
            {deepAnalysisRemaining}
          </span>
        )}
      </button>

      <button
        onClick={onClear}
        className="rounded-md px-4 py-2 text-sm font-medium text-gray-400 transition-colors hover:text-gray-200"
      >
        Clear
      </button>

      {isLoading && (
        <div className="ml-2 h-5 w-5 animate-spin rounded-full border-2 border-gray-600 border-t-blue-400" />
      )}
    </div>
  );
}
