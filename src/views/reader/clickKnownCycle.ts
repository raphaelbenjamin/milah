export type ClickKnownAction = {
  nextStatus?: 1 | 4;
  inline: "show" | "hide" | "none";
  markPromoted?: boolean;
};

/**
 * Click state machine when "Click to mark Known" is enabled:
 * - New (0) -> Learning (1) + show inline translation
 * - Learning (1..3) without inline translation -> keep Learning + show inline translation
 * - Learning (1..3) with inline translation -> Known (4) + hide inline translation + record promoted
 * - Known (4) previously promoted in this lesson -> Learning (1) + show inline translation
 * - Known (4) never promoted in this lesson -> stay Known, no inline translation
 */
export function resolveClickKnownCycle(status: number, hasPin: boolean, promotedInLesson: boolean): ClickKnownAction {
  if (status === 0) return { nextStatus: 1, inline: "show" };
  if (status >= 1 && status <= 3) {
    return hasPin
      ? { nextStatus: 4, inline: "hide", markPromoted: true }
      : { inline: "show" };
  }
  if (status === 4 && promotedInLesson) {
    return { nextStatus: 1, inline: "show" };
  }
  return { inline: "none" };
}
