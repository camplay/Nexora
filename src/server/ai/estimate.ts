import type Anthropic from "@anthropic-ai/sdk";

/**
 * A deliberately high guess at a prompt's input tokens, used for the credit hold when the
 * token-counting endpoint isn't used. Newer Claude tokenizers produce about 1 token per
 * 3 characters of English, so 1 per 2.5 plus 15% leaves room. Images count as 2,500
 * tokens each, above what a full-size photo costs.
 */
export const IMAGE_TOKENS = 2500;

export function roughInputTokens(system: string, content: Anthropic.Beta.BetaContentBlockParam[]) {
  let chars = system.length;
  let images = 0;
  for (const block of content) {
    if (block.type === "text") chars += block.text.length;
    else if (block.type === "image" || block.type === "document") images += 1;
    else chars += JSON.stringify(block).length;
  }
  return Math.ceil((chars / 2.5 + images * IMAGE_TOKENS) * 1.15) + 50;
}

/** Whether a prompt is big or unusual enough to be worth an exact count. */
export function worthCounting(system: string, content: Anthropic.Beta.BetaContentBlockParam[]) {
  return content.some((b) => b.type !== "text") || system.length + content.reduce((n, b) => n + (b.type === "text" ? b.text.length : 0), 0) > 20000;
}
