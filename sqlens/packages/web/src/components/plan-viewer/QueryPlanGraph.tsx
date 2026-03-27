"use client";

import { useCallback, useMemo, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  type Node,
  type Edge,
  type NodeProps,
  Handle,
  Position,
  useReactFlow,
  ReactFlowProvider,
} from "@xyflow/react";
import dagre from "dagre";
import "@xyflow/react/dist/style.css";
import type { PlanNode, PlanNodeType } from "@/lib/types";

// ---------------------------------------------------------------------------
// Color coding by node type
// ---------------------------------------------------------------------------

type NodeColor = { bg: string; border: string; header: string };

const NODE_COLORS: Record<string, NodeColor> = {
  "Index Scan": {
    bg: "bg-green-900/40",
    border: "border-green-600/60",
    header: "bg-green-800/60",
  },
  "Seq Scan": {
    bg: "bg-red-900/40",
    border: "border-red-600/60",
    header: "bg-red-800/60",
  },
  "Hash Join": {
    bg: "bg-blue-900/40",
    border: "border-blue-600/60",
    header: "bg-blue-800/60",
  },
  "Nested Loop": {
    bg: "bg-blue-900/40",
    border: "border-blue-600/60",
    header: "bg-blue-800/60",
  },
  "Merge Join": {
    bg: "bg-blue-900/40",
    border: "border-blue-600/60",
    header: "bg-blue-800/60",
  },
};

const DEFAULT_COLOR: NodeColor = {
  bg: "bg-gray-800/60",
  border: "border-gray-600/60",
  header: "bg-gray-700/60",
};

function getNodeColor(type: string): NodeColor {
  return NODE_COLORS[type] ?? DEFAULT_COLOR;
}

// ---------------------------------------------------------------------------
// Custom plan node component
// ---------------------------------------------------------------------------

interface PlanNodeData {
  label: string;
  nodeType: PlanNodeType;
  table?: string;
  estimatedRows: number;
  estimatedCost: number;
  details: string;
  warnings: string[];
  [key: string]: unknown;
}

function PlanNodeComponent({ data }: NodeProps<Node<PlanNodeData>>) {
  const [showDetails, setShowDetails] = useState(false);
  const colors = getNodeColor(data.nodeType);
  const hasWarnings = data.warnings.length > 0;

  return (
    <div
      className={`min-w-[180px] max-w-[260px] cursor-pointer rounded-lg border ${colors.border} ${colors.bg} shadow-lg`}
      onClick={() => setShowDetails(!showDetails)}
    >
      <Handle type="target" position={Position.Top} className="!bg-gray-500" />

      {/* Header */}
      <div
        className={`flex items-center gap-2 rounded-t-lg px-3 py-2 ${colors.header}`}
      >
        {hasWarnings && (
          <svg
            className="h-4 w-4 flex-shrink-0 text-yellow-400"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
            />
          </svg>
        )}
        <span className="text-xs font-bold text-gray-100">
          {data.nodeType}
        </span>
      </div>

      {/* Body */}
      <div className="space-y-1 px-3 py-2">
        {data.table && (
          <p className="truncate text-xs font-medium text-gray-300">
            {data.table}
          </p>
        )}
        <div className="flex items-center justify-between text-[11px] text-gray-400">
          <span>Rows: ~{formatNumber(data.estimatedRows)}</span>
          <span>Cost: {formatNumber(data.estimatedCost)}</span>
        </div>
      </div>

      {/* Expanded details */}
      {showDetails && (
        <div className="border-t border-gray-700/50 px-3 py-2">
          <p className="text-[11px] leading-relaxed text-gray-400">
            {data.details}
          </p>
          {hasWarnings && (
            <div className="mt-2 space-y-1">
              {data.warnings.map((w, i) => (
                <p
                  key={i}
                  className="text-[11px] font-medium text-yellow-400"
                >
                  {w}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      <Handle
        type="source"
        position={Position.Bottom}
        className="!bg-gray-500"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

const NODE_WIDTH = 220;
const NODE_HEIGHT = 100;

/** Recursively flatten the PlanNode tree into React Flow nodes and edges. */
function planToElements(plan: PlanNode) {
  const nodes: Node<PlanNodeData>[] = [];
  const edges: Edge[] = [];

  function walk(node: PlanNode) {
    nodes.push({
      id: node.id,
      type: "planNode",
      position: { x: 0, y: 0 }, // dagre will set actual positions
      data: {
        label: node.type,
        nodeType: node.type,
        table: node.table,
        estimatedRows: node.estimatedRows,
        estimatedCost: node.estimatedCost,
        details: node.details,
        warnings: node.warnings,
      },
    });

    for (const child of node.children) {
      edges.push({
        id: `${node.id}->${child.id}`,
        source: node.id,
        target: child.id,
        label: `~${formatNumber(child.estimatedRows)} rows`,
        style: { stroke: "#4b5563" },
        labelStyle: { fill: "#9ca3af", fontSize: 10 },
        labelBgStyle: { fill: "#111827", fillOpacity: 0.8 },
        labelBgPadding: [4, 2] as [number, number],
      });
      walk(child);
    }
  }

  walk(plan);
  return { nodes, edges };
}

/** Apply dagre auto-layout (top to bottom). */
function layoutElements(
  nodes: Node<PlanNodeData>[],
  edges: Edge[],
): { nodes: Node<PlanNodeData>[]; edges: Edge[] } {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "TB", nodesep: 50, ranksep: 80 });

  for (const node of nodes) {
    g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const edge of edges) {
    g.setEdge(edge.source, edge.target);
  }

  dagre.layout(g);

  const laidOutNodes = nodes.map((node) => {
    const pos = g.node(node.id);
    return {
      ...node,
      position: {
        x: pos.x - NODE_WIDTH / 2,
        y: pos.y - NODE_HEIGHT / 2,
      },
    };
  });

  return { nodes: laidOutNodes, edges };
}

// ---------------------------------------------------------------------------
// Inner graph (needs ReactFlowProvider above it)
// ---------------------------------------------------------------------------

const nodeTypes = { planNode: PlanNodeComponent };

function QueryPlanGraphInner({ plan }: { plan: PlanNode }) {
  const { fitView } = useReactFlow();

  const { nodes, edges } = useMemo(() => {
    const raw = planToElements(plan);
    return layoutElements(raw.nodes, raw.edges);
  }, [plan]);

  const onInit = useCallback(() => {
    setTimeout(() => fitView({ padding: 0.2 }), 50);
  }, [fitView]);

  return (
    <div className="h-[500px] w-full rounded-lg bg-gray-900">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onInit={onInit}
        fitView
        minZoom={0.2}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#374151" gap={20} />
        <Controls
          className="!bg-gray-800 !border-gray-700 !shadow-lg [&>button]:!bg-gray-800 [&>button]:!border-gray-700 [&>button]:!fill-gray-400 [&>button:hover]:!bg-gray-700"
        />
      </ReactFlow>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Exported wrapper with provider
// ---------------------------------------------------------------------------

interface QueryPlanGraphProps {
  plan: PlanNode;
}

export default function QueryPlanGraph({ plan }: QueryPlanGraphProps) {
  return (
    <ReactFlowProvider>
      <QueryPlanGraphInner plan={plan} />
    </ReactFlowProvider>
  );
}
