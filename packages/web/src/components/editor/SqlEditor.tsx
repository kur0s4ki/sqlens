"use client";

import Editor from "@monaco-editor/react";

interface SqlEditorProps {
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
}

export default function SqlEditor({ value, onChange, readOnly }: SqlEditorProps) {
  return (
    <Editor
      height="100%"
      language="sql"
      theme="vs-dark"
      value={value}
      onChange={(v) => onChange(v ?? "")}
      loading={
        <div className="flex h-full items-center justify-center bg-gray-900 text-gray-400 text-sm">
          Loading SQL editor...
        </div>
      }
      options={{
        readOnly,
        minimap: { enabled: false },
        wordWrap: "on",
        tabSize: 2,
        lineNumbers: "on",
        fontSize: 14,
        scrollBeyondLastLine: false,
        automaticLayout: true,
      }}
    />
  );
}
