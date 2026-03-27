"use client";

import Editor from "@monaco-editor/react";

interface SchemaEditorProps {
  value: string;
  onChange: (value: string) => void;
}

export default function SchemaEditor({ value, onChange }: SchemaEditorProps) {
  return (
    <Editor
      height="100%"
      language="sql"
      theme="vs-dark"
      value={value}
      onChange={(v) => onChange(v ?? "")}
      loading={
        <div className="flex h-full items-center justify-center bg-gray-900 text-gray-400 text-sm">
          Loading schema editor...
        </div>
      }
      options={{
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
