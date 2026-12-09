import type { ChatStreamEvent } from "./stream";

export type Phase = "idle" | "connecting" | "retrieving" | "generating";

export type LiveState = {
  phase: Phase;
  mode: "ask" | "regenerate" | null;
  /** The question being answered (shown as the user's message in "ask" mode). */
  question: string;
  /** Text streamed so far. */
  answer: string;
  /** Retrieval status reported by the server (known once generation starts). */
  retrieval: string | null;
  sources: number[];
  unsupportedPages: number[];
  /**
   * none     – nothing special
   * stopped  – the user pressed Stop; partial text is NOT saved anywhere
   * error    – the request failed; partial text (if any) is NOT saved
   * unsaved  – completed, but the server could not save it to history
   * saved    – completed and saved (the UI then moves it into history)
   */
  outcome: "none" | "stopped" | "error" | "unsaved" | "saved";
  error: string | null;
};

export const initialLive: LiveState = {
  phase: "idle",
  mode: null,
  question: "",
  answer: "",
  retrieval: null,
  sources: [],
  unsupportedPages: [],
  outcome: "none",
  error: null,
};

export type LiveAction =
  | { type: "start"; mode: "ask" | "regenerate"; question: string }
  | { type: "event"; event: ChatStreamEvent }
  | { type: "stopped" }
  | { type: "failed"; code: string }
  | { type: "reset" };

export const isBusy = (s: LiveState) => s.phase !== "idle";

export const liveReducer = (state: LiveState, action: LiveAction): LiveState => {
  switch (action.type) {
    case "start":
      return { ...initialLive, phase: "connecting", mode: action.mode, question: action.question };
    case "event": {
      if (!isBusy(state)) return state; // late events after Stop/failure are dropped
      const e = action.event;
      switch (e.type) {
        case "status":
          return { ...state, phase: "retrieving" };
        case "meta":
          return { ...state, phase: "generating", retrieval: e.retrieval };
        case "delta":
          return { ...state, phase: "generating", answer: state.answer + e.text };
        case "done":
          return {
            ...state,
            phase: "idle",
            outcome: e.persisted ? "saved" : "unsaved",
            sources: e.sources,
            unsupportedPages: e.unsupportedPages,
          };
        case "error":
          return { ...state, phase: "idle", outcome: "error", error: e.code };
      }
      return state;
    }
    case "stopped":
      return isBusy(state) ? { ...state, phase: "idle", outcome: "stopped" } : state;
    case "failed":
      return isBusy(state) ? { ...state, phase: "idle", outcome: "error", error: action.code } : state;
    case "reset":
      return initialLive;
  }
};
