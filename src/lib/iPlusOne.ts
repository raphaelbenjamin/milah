import { t } from "./i18n";

export const DEFAULT_PRACTICE_COUNT = 8;
export const MAX_PRACTICE_COUNT = 50;
const envelope = /^```milah-i-plus-one-v1\n(.+)\n```$/s;
const practiceType = /\bi\s*(?:[+＋]\s*1|plus\s+(?:one|un|1))\b/i;

export interface IPlusOneReply {
  requested: number;
  sentences: string[];
}

export function iPlusOnePrompt() {
  const count = DEFAULT_PRACTICE_COUNT;
  return t(`Propose-moi ${count} phrases i+1 pour cette page`, `Give me ${count} i+1 sentences for this page`);
}

export function iPlusOneCount(question: string): number | undefined {
  const match = practiceType.exec(question);
  if (!match) return;
  const rest = question.replace(practiceType, " ").trim();
  if (rest && !/\b(?:give|make|write|generate|create|propose|g[ée]n[èé]re|sentences?|phrases?)\b/i.test(rest)) return;
  const count = /\b(\d+)\s+(?:(?:new|more|short)\s+)*(?:phrases?|sentences?)\b/i.exec(rest)?.[1]
    ?? /\b(\d+)\s*(?:more\s*)?$/i.exec(question.slice(0, match.index))?.[1];
  return count === undefined ? DEFAULT_PRACTICE_COUNT : Number(count);
}

export function iPlusOneReply(content: string): IPlusOneReply | undefined {
  const match = envelope.exec(content);
  if (!match) return;
  try {
    const reply = JSON.parse(match[1]) as Partial<IPlusOneReply> | null;
    if (reply && typeof reply.requested === "number" && Number.isInteger(reply.requested) &&
        reply.requested >= 1 && reply.requested <= MAX_PRACTICE_COUNT && Array.isArray(reply.sentences) &&
        reply.sentences.length <= reply.requested && reply.sentences.every((sentence) =>
          typeof sentence === "string" && sentence.trim() && Array.from(sentence).length <= 200 && !/[\n\r]/.test(sentence))) {
      return reply as IPlusOneReply;
    }
  } catch {
    // Older and plain messages use the regular Chat renderer.
  }
}

export function formatIPlusOneReply(reply: IPlusOneReply) {
  return "```milah-i-plus-one-v1\n" + JSON.stringify(reply) + "\n```";
}
