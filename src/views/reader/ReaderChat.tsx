import { Glass } from "open-glass-ui";
import { motion, useReducedMotion } from "motion/react";
import { useEffect } from "react";
import { Icon } from "../../components/Icon";
import { MilahIconButton } from "../../components/milah";
import { useChat, type LessonRef } from "../../lib/chat";
import { t } from "../../lib/i18n";
import { useApp } from "../../lib/store";
import type { LangCode } from "../../lib/types";
import { ChatThread } from "../chat/ChatThread";

export type AsideTab = "word" | "timeline" | "chat";

/** Shared Liquid Glass segmented navigation for the Reader inspector (Word · Timeline · Chat). */
export function AsideTabs({ value, onChange }: { value: AsideTab; onChange(v: AsideTab): void }) {
  const busy = useChat((s) => !!s.pending);
  const reduceMotion = useReducedMotion();
  const tabs: { v: AsideTab; label: string; icon: "text" | "clock" | "chat" }[] = [
    { v: "word", label: t("Mot", "Word"), icon: "text" },
    { v: "timeline", label: t("Chronologie", "Timeline"), icon: "clock" },
    { v: "chat", label: "Chat", icon: "chat" },
  ];

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex((item) => item.v === value);
    const next = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = (next + tabs.length) % tabs.length;
    onChange(tabs[target].v);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    buttons[target]?.focus();
  };

  return (
    <Glass material="frosted" className="milah-aside-glass no-drag">
      <div
        className="aside-tabs"
        role="tablist"
        aria-label={t("Panneau", "Inspector")}
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab) => {
          const active = value === tab.v;
          return (
            <button
              key={tab.v}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              className={active ? "on" : ""}
              onClick={() => onChange(tab.v)}
              data-tour={tab.v === "chat" ? "chat-tab" : undefined}
            >
              {active && (
                <motion.span
                  layoutId={reduceMotion ? undefined : "aside-tab"}
                  className="aside-tab-pill"
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                />
              )}
              <Icon name={tab.icon} size={13} />
              <span>{tab.label}</span>
              {tab.v === "chat" && busy && !active && <span className="tab-live" />}
            </button>
          );
        })}
      </div>
    </Glass>
  );
}

/** Reader-embedded AI assistant panel sharing the unified inspector rhythm. */
export function ReaderChat({
  lesson,
  onClose,
  onPageQuiz,
  onPracticeAudio,
}: {
  lesson: LessonRef & { lang: LangCode };
  onClose?(): void;
  onPageQuiz?(): void;
  onPracticeAudio?(): void;
}) {
  const forLesson = useChat((s) => s.forLesson);
  const thread = useChat((s) => s.thread);
  const fresh = useChat((s) => s.fresh);
  const go = useApp((s) => s.go);

  useEffect(() => {
    void forLesson(lesson);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id]);

  return (
    <div className="reader-chat">
      <div className="milah-inspector-head reader-chat-head">
        <span className="milah-inspector-head__title reader-chat-title" title={thread?.chat.title || undefined}>
          {thread?.chat.title || t("Nouvelle conversation", "New conversation")}
        </span>
        <div className="milah-inspector-head__actions">
          {onPageQuiz && (
            <MilahIconButton
              size="sm"
              onClick={onPageQuiz}
              aria-label={t("Quiz chinois de la page", "Chinese page quiz")}
              title={t("Quiz chinois de la page", "Chinese page quiz")}
            >
              <Icon name="bulb" size={14} />
            </MilahIconButton>
          )}
          <MilahIconButton
            size="sm"
            onClick={() => fresh(lesson)}
            aria-label={t("Nouvelle conversation sur cette leçon", "New conversation about this lesson")}
            title={t("Nouvelle conversation", "New conversation")}
          >
            <Icon name="edit" size={14} />
          </MilahIconButton>
          <MilahIconButton
            size="sm"
            onClick={() => go("chat")}
            aria-label={t("Ouvrir dans la vue Chat", "Open in Chat view")}
            title={t("Ouvrir dans la vue Chat", "Open in Chat view")}
          >
            <Icon name="expand" size={14} />
          </MilahIconButton>
          {onClose && (
            <MilahIconButton
              size="sm"
              onClick={onClose}
              aria-label={t("Fermer le chat", "Close chat")}
              title={t("Fermer (Échap)", "Close (Esc)")}
            >
              <Icon name="close" size={14} />
            </MilahIconButton>
          )}
        </div>
      </div>
      <ChatThread compact lessonNow={lesson} onPracticeAudio={onPracticeAudio} />
    </div>
  );
}
