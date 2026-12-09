/**
 * Messages between the website editor and its live preview frame. Both run on the app's own
 * origin; each side checks the sender's origin and window before acting on a message.
 */
export type ToFrame =
  | { source: "nexora-editor"; type: "draft"; sections?: unknown[]; theme?: unknown; settings?: unknown }
  | { source: "nexora-editor"; type: "focus"; id: string | null }
  /** Asks the frame to say "ready" again, in case it loaded before the editor was listening. */
  | { source: "nexora-editor"; type: "hello" };

export type FromFrame =
  | { source: "nexora-frame"; type: "ready" }
  | { source: "nexora-frame"; type: "select"; id: string };

export function isFromFrame(data: unknown): data is FromFrame {
  return typeof data === "object" && data !== null && (data as { source?: unknown }).source === "nexora-frame";
}

export function isToFrame(data: unknown): data is ToFrame {
  return typeof data === "object" && data !== null && (data as { source?: unknown }).source === "nexora-editor";
}
