/** User-facing wording for failures. Never exposes provider names, keys or raw errors. */
export const errorMessage = (code: string | null): string => {
  switch (code) {
    case "rate_limited":
      return "The AI service is busy right now. Please wait a moment and try again.";
    case "timeout":
      return "The AI took too long to respond.";
    case "network":
      return "Couldn't reach the server. Check your connection and try again.";
    case "interrupted":
      return "The connection was interrupted before the answer finished.";
    case "unauthorized":
      return "Your session has expired. Please sign in again.";
    default:
      return "The AI couldn't answer that right now.";
  }
};

/** Honest note when an answer is NOT based on the document's text. null when it is. */
export const retrievalNote = (status: string | null): string | null => {
  switch (status) {
    case null:
    case "used":
      return null;
    case "no_matches":
      return "No passages in the document matched this question, so this answer isn't based on its text.";
    case "indexing":
      return "This document is still being indexed, so this answer isn't based on its text.";
    case "failed":
      return "Indexing this document failed, so this answer isn't based on its text.";
    default:
      return "Searching the document failed, so this answer isn't based on its text.";
  }
};

export const SUGGESTED_QUESTIONS = [
  "What is this document about?",
  "Summarize the main ideas in a few points.",
  "Which key terms should I know?",
  "What are the most important takeaways?",
];
