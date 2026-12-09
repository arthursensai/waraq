import { generateChat } from "./llm";

export * from "./llm";

/**
 * Single-prompt helper kept for backwards compatibility. Provider selection,
 * fallback and timeouts are handled in ./llm.
 */
export const generateAiResponse = async (input: string): Promise<string> => {
  const { text } = await generateChat({ messages: [{ role: "user", content: input }] });
  return text;
};
