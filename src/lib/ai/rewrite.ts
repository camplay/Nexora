/** The choices in the "Rewrite with AI" menu next to text fields in the page editor. */
export const REWRITE_INSTRUCTIONS = {
  write: { label: "Write it for me", prompt: "The field is empty or nearly empty. Write good text for it that fits the block and the business." },
  improve: { label: "Improve", prompt: "Make the text clearer and more persuasive for local customers, keeping its meaning and roughly its length." },
  shorter: { label: "Make shorter", prompt: "Make the text noticeably shorter and punchier, keeping the key point." },
  friendlier: { label: "Make friendlier", prompt: "Make the text warmer and more conversational, keeping its meaning." },
  professional: { label: "Make more professional", prompt: "Make the text more polished and professional, keeping its meaning." },
  local: { label: "Add local touch", prompt: "Work in the business's town or service area naturally, which helps local search, keeping the meaning." },
  grammar: { label: "Fix spelling and grammar", prompt: "Fix spelling, grammar and punctuation only. Change nothing else." },
} as const;
export type RewriteInstruction = keyof typeof REWRITE_INSTRUCTIONS;
export const REWRITE_KEYS = Object.keys(REWRITE_INSTRUCTIONS) as [RewriteInstruction, ...RewriteInstruction[]];
