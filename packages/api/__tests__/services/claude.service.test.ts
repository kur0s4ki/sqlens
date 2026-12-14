import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create };
  },
}));
vi.mock("../../src/config/env.js", () => ({ env: { CLAUDE_API_KEY: "test" } }));

import { getClaudeSuggestions } from "../../src/services/claude.service.js";

const suggestion = {
  type: "index",
  title: "Add an index",
  description: "The filter has no index.",
  estimatedImpact: "high",
  confidence: "high",
};
const reply = (body: unknown) => ({
  content: [
    { type: "thinking", thinking: "" },
    { type: "text", text: JSON.stringify(body) },
  ],
});

describe("getClaudeSuggestions", () => {
  beforeEach(() => {
    create.mockReset();
  });

  it("sends the standard request", async () => {
    create.mockResolvedValue(reply({ suggestions: [suggestion] }));
    const result = await getClaudeSuggestions("q1", "s", []);
    expect(create.mock.calls[0][0]).toMatchObject({
      model: "claude-haiku-4-5-20251001",
      temperature: 0,
    });
    expect(result.suggestions).toHaveLength(1);
  });

  it("sends deep analysis without a temperature, which the model rejects", async () => {
    create.mockResolvedValue(reply({ suggestions: [suggestion] }));
    const result = await getClaudeSuggestions("q2", "s", [], true);
    const request = create.mock.calls[0][0];
    expect(request.model).toBe("claude-sonnet-5-5");
    expect(request).not.toHaveProperty("temperature");
    expect(result.suggestions).toHaveLength(1);
  });

  it("drops an answer that does not match the schema", async () => {
    create.mockResolvedValue(reply({ suggestions: [{ type: "joke" }] }));
    const result = await getClaudeSuggestions("q3", "s", []);
    expect(result.suggestions).toEqual([]);
  });

  it("still answers when the API fails", async () => {
    create.mockRejectedValue(new Error("down"));
    const result = await getClaudeSuggestions("q4", "s", []);
    expect(result.suggestions).toEqual([]);
  });
});
