import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "../../components/Icon";
import { Markdown, frenchSpaces, plainText } from "../../components/Markdown";
import { api } from "../../lib/api";
import { attachedLesson, efforts, suggestions, useChat, type LessonRef, type Pending, type Suggestion } from "../../lib/chat";
import { count, t } from "../../lib/i18n";
import { DEFAULT_PRACTICE_COUNT, iPlusOneCount, iPlusOnePrompt, iPlusOneReply } from "../../lib/iPlusOne";
import { inLang } from "../../lib/langs";
import { useOnline } from "../../lib/online";
import { useApp } from "../../lib/store";
import type { ChatEffort, ChatMessage, LangCode, LessonSummary } from "../../lib/types";
import { ChatStudyPassage } from "./ChatStudyPassage";

/**
 * Conversation avec l'IA (sur ce Mac ou en ligne) : messages, réponse qui s'écrit, réflexion,
 * champ de saisie. Sert dans la vue Chat et, en plus étroit (`compact`), à
 * côté du texte dans le lecteur. `lessonNow` : la leçon ouverte, que `/leçon`
 * joint d'un coup.
 */
export function ChatThread({ compact = false, lessonNow = null, onPracticeAudio }: {
  compact?: boolean;
  lessonNow?: LessonRef | null;
  onPracticeAudio?(): void;
}) {
  const thread = useChat((s) => s.thread);
  const pending = useChat((s) => s.pending);
  const error = useChat((s) => s.error);
  const draftLesson = useChat((s) => s.draftLesson);
  const appLang = useApp((s) => s.lang)();
  const lang = useChat((s) => s.lang) ?? appLang;
  const openSettings = useApp((s) => s.openSettings);
  const onlineChat = useOnline().chat;
  const messages = thread?.messages ?? [];
  const mine = pending && pending.chatId === thread?.chat.id ? pending : null;
  const lesson = attachedLesson({ thread, draftLesson });

  // on suit la réponse qui s'écrit tant que l'on est en bas de la conversation
  const scrollRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
  };
  useLayoutEffect(() => {
    stick.current = true;
  }, [thread?.chat.id]);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [thread?.chat.id, messages.length, mine?.answer, mine?.thought, mine?.phase, error]);

  const empty = !messages.length && !mine;
  return (
    <div className={`chat ${compact ? "compact" : ""}`}>
      <div className="chat-scroll" ref={scrollRef} onScroll={onScroll}>
        <div className="chat-inner">
          {empty ? (
            <Welcome key={thread?.chat.id ?? "new"} lang={lang} lesson={lesson} compact={compact} />
          ) : (
            messages.map((m) => <Message key={m.id} m={m} lang={lang} onPracticeAudio={onPracticeAudio} />)
          )}
          {!empty && !pending && lesson && (
            <div className="chat-suggest chat-suggest-reply" aria-label={t("Prompts de la leçon", "Lesson prompts")}>
              {suggestions(lang, true).map((q) => (
                <button type="button" key={q.preset} onClick={() => chooseSuggestion(q)}>
                  {q.label ?? q.text}
                </button>
              ))}
            </div>
          )}
          {mine && <Live p={mine} withLesson={!!lesson} />}
          {error && (
            <motion.div className="chat-error" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
              <span>{error.text}</span>
              {(error.noModel || onlineChat) && (
                <button className="btn sm soft" onClick={() => openSettings("ai")}>
                  {error.noModel ? t("Installer un modèle", "Install a model") : t("Réglages de l'IA", "AI settings")}
                </button>
              )}
            </motion.div>
          )}
        </div>
      </div>
      <Composer compact={compact} lang={lang} lesson={lesson} lessonNow={lessonNow} />
    </div>
  );
}

// ---------- messages ----------

function chooseSuggestion(suggestion: Suggestion) {
  const chat = useChat.getState();
  if (suggestion.draft) {
    chat.setDraft(suggestion.text);
    chat.focus();
  } else {
    void chat.send(suggestion.text, suggestion.preset ? { preset: suggestion.preset } : undefined);
  }
}

function Welcome({ lang, lesson, compact }: { lang: LangCode; lesson: LessonRef | null; compact: boolean }) {
  const online = useOnline();
  const busy = useChat((s) => !!s.pending);
  const items = suggestions(lang, !!lesson);
  return (
    <section className="chat-welcome">
      <h2>
        {compact && lesson
          ? t("À propos de cette leçon", "Ask about this lesson")
          : t("Suggestions", "Suggested prompts")}
      </h2>
      {lesson && <p className="chat-welcome-sub">{lesson.title}</p>}
      <div className="chat-suggest">
        {items.map((q) => (
          <button key={q.text} className={q.draft ? "draft" : undefined} disabled={busy} onClick={() => chooseSuggestion(q)}>
            <span>{frenchSpaces(q.label ?? q.text)}</span>
            <Icon name="right" size={13} className="chat-suggest-arrow" />
          </button>
        ))}
      </div>
      <p className="chat-private">
        {online.chat ? (
          <>
            <span className="dot online" />{" "}
            {t(`Les messages et les leçons jointes sont envoyés à ${online.provider.name}.`, `Messages and attached lessons are sent to ${online.provider.name}.`)}
          </>
        ) : (
          <>
            <span className="dot ok" /> {t("Traité sur cet appareil", "Processed on this device")}
          </>
        )}
      </p>
    </section>
  );
}

interface PracticeRow {
  key: string;
  word: string;
  sentence: string;
  meaning: string;
  reading: string;
  note: string;
}

function parsePractice(content: string): PracticeRow[] | null {
  const block = /^```(?:milah?|umbra)-practice\n(.+)\n```$/s.exec(content);
  if (!block) return null;
  try {
    const rows: unknown = JSON.parse(block[1]);
    return Array.isArray(rows) && rows.length > 0 && rows.length <= 5 && rows.every((row) =>
      row && ["key", "word", "sentence", "meaning", "reading", "note"].every((field) => typeof row[field] === "string")
      && row.word.length > 0 && row.sentence.includes(row.word)) ? rows : null;
  } catch {
    return null;
  }
}

function PracticeTable({ rows, lang }: { rows: PracticeRow[]; lang: LangCode }) {
  const key = `tutor_recall_${lang}`;
  const saved = useApp((s) => s.settings[key]);
  const readScores = (raw: string | undefined): Record<string, boolean> => {
    try { return Object.assign(Object.create(null), JSON.parse(raw || "{}")); } catch { return Object.create(null); }
  };
  const scores = readScores(saved);
  const busy = useChat((s) => !!s.pending);
  const grade = (word: string, correct: boolean) => {
    const app = useApp.getState();
    const next = readScores(app.settings[key]);
    next[word] = correct;
    void app.setSetting(key, JSON.stringify(next)).catch(() => app.toast(t("Échec de l’enregistrement.", "Couldn’t save the practice result."), "error"));
  };
  const next = (difficulty: "easier" | "harder") => {
    const prompt = suggestions(lang, true).find((q) => q.preset === "tutor");
    if (prompt) void useChat.getState().send(prompt.text, { preset: "tutor", difficulty });
  };
  return (
    <div className="tutor-practice">
      <table>
        <thead><tr><th>{t("Phrase", "Sentence")}</th><th>{t("Sens", "Meaning")}</th></tr></thead>
        <tbody>{rows.map((row) => {
          const at = row.sentence.indexOf(row.word);
          return <tr key={row.key}>
            <td><span lang={lang} dir="auto">{row.sentence.slice(0, at)}<mark>{row.word}</mark>{row.sentence.slice(at + row.word.length)}</span>
              <div className="tutor-grades">
                <button type="button" aria-pressed={scores[row.key] === true} onClick={() => grade(row.key, true)}>{t("Je savais", "Knew it")}</button>
                <button type="button" aria-pressed={scores[row.key] === false} onClick={() => grade(row.key, false)}>{t("À revoir", "Again")}</button>
              </div>
            </td>
            <td><button type="button" className="tutor-reveal" aria-label={t("Révéler le sens", "Reveal meaning")}>
              <span className="tutor-cover" aria-hidden="true">{t("Révéler", "Reveal")}</span>
              <span className="tutor-answer"><strong>{row.meaning}</strong>{row.reading && <small>{row.reading}</small>}{row.note && <small>{row.note}</small>}</span>
            </button></td>
          </tr>;
        })}</tbody>
      </table>
      <div className="tutor-grades">
        <button type="button" disabled={busy} onClick={() => next("easier")}>{t("Plus facile", "Easier")}</button>
        <button type="button" disabled={busy} onClick={() => next("harder")}>{t("Plus difficile", "Harder")}</button>
      </div>
    </div>
  );
}

function Message({ m, lang, onPracticeAudio }: { m: ChatMessage; lang: LangCode; onPracticeAudio?(): void }) {
  const study = useMemo(() => m.role === "assistant" ? iPlusOneReply(m.content) : undefined, [m.content, m.role]);
  if (m.role === "user") {
    return (
      <div className="msg user">
        <div className="bubble" dir="auto">
          {frenchSpaces(m.content)}
        </div>
      </div>
    );
  }
  const practice = parsePractice(m.content);
  return (
    <div className="msg ai">
      {m.thought && <Thought text={m.thought} secs={m.thought_secs} />}
      {study ? <ChatStudyPassage reply={study} id={m.id} lang={lang} onAudio={onPracticeAudio} />
        : practice ? <PracticeTable rows={practice} lang={lang} /> : <Markdown text={m.content} />}
      <div className="msg-actions">
        <CopyButton text={study ? study.sentences.join("\n") : practice ? practice.map((row) => `${row.sentence} — ${row.meaning}`).join("\n") : m.content} />
      </div>
    </div>
  );
}

/** Question qui vient d'être posée, et la réponse qui s'écrit. */
function Live({ p, withLesson }: { p: Pending; withLesson: boolean }) {
  const reduceMotion = useReducedMotion();
  const practice = withLesson && iPlusOneCount(p.question) !== undefined;
  return (
    <>
      <motion.div
        className="msg user"
        initial={reduceMotion ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduceMotion ? { duration: 0 } : { duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="bubble" dir="auto">
          {frenchSpaces(p.question)}
        </div>
      </motion.div>
      <div className="msg ai live">
        {p.phase === "read" && (
          <motion.div
            className="chat-reading"
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.12 }}
          >
            <span className="ember" />
            <span className="shimmer">{practice ? t("Milah vérifie les phrases i+1…", "Milah is checking i+1 sentences…") : withLesson ? t("Milah relit la leçon…", "Milah is rereading the lesson…") : t("Milah prépare sa réponse…", "Milah is preparing an answer…")}</span>
          </motion.div>
        )}
        {p.phase !== "read" && p.think && <Thought text={p.thought} secs={p.thoughtSecs} live={p.phase === "think"} since={p.since} />}
        {p.answer && <Markdown text={p.answer} />}
      </div>
    </>
  );
}

function Thought({ text, secs, live = false, since = 0 }: { text: string; secs: number; live?: boolean; since?: number }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (live && boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight;
  }, [text, live]);
  if (live) {
    return (
      <div className="thought live">
        <div className="thought-head">
          <span className="ember" />
          <span className="shimmer">{t("Réflexion", "Thinking")}</span>
          <Elapsed since={since} />
        </div>
        <div className="thought-box" ref={boxRef}>
          {text.trim()}
        </div>
      </div>
    );
  }
  return (
    <div className={`thought ${open ? "open" : ""}`}>
      <button className="thought-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Icon name="bulb" size={14} />
        <span>{t(`A réfléchi ${thinkLength(secs)}`, `Thought ${thinkLength(secs)}`)}</span>
        <Icon name="chevron" size={14} className="chev" />
      </button>
      <AnimatePresence initial={false}>
        {open && text && (
          <motion.div
            className="thought-full"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <div>{text.trim()}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function thinkLength(secs: number): string {
  if (secs < 1) return t("un instant", "for a moment");
  const s = Math.round(secs);
  if (s < 60) return t(`pendant ${s} s`, `for ${s} s`);
  return t(`pendant ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`, `for ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`);
}

/** Secondes écoulées depuis `since`, mises à jour en direct. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, []);
  return <span className="thought-time num">{Math.max(0, Math.floor((now - since) / 1000))} s</span>;
}

function CopyButton({ text }: { text: string }) {
  const toast = useApp((s) => s.toast);
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(plainText(text));
      setDone(true);
      window.setTimeout(() => setDone(false), 1400);
    } catch {
      toast(t("La copie n'a pas pu se faire.", "Couldn't copy."), "error");
    }
  };
  return (
    <button className="msg-action" onClick={copy} aria-label={t("Copier la réponse", "Copy the answer")} title={t("Copier la réponse", "Copy the answer")}>
      <Icon name={done ? "check" : "copy"} size={14} />
      {done ? t("Copié", "Copied") : t("Copier", "Copy")}
    </button>
  );
}

// ---------- saisie ----------

interface Command {
  name: string;
  hint: string;
  run(): void;
}

/** Sans accents ni majuscules : « /lecon » trouve « /leçon ». */
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function Composer({ compact, lang, lesson, lessonNow }: { compact: boolean; lang: LangCode; lesson: LessonRef | null; lessonNow: LessonRef | null }) {
  const draft = useChat((s) => s.draft);
  const setDraft = useChat((s) => s.setDraft);
  const send = useChat((s) => s.send);
  const stop = useChat((s) => s.stop);
  const busy = useChat((s) => !!s.pending);
  const focusTick = useChat((s) => s.focusTick);
  const attach = useChat((s) => s.attach);
  const fresh = useChat((s) => s.fresh);
  const think = useApp((s) => s.settings.chat_think === "1");
  const effort = (useApp((s) => s.settings.chat_effort) || "medium") as ChatEffort;
  const setSetting = useApp((s) => s.setSetting);
  const ref = useRef<HTMLTextAreaElement>(null);
  const [pick, setPick] = useState(-1);
  const [picker, setPicker] = useState(false);
  const [effortMenu, setEffortMenu] = useState(false);
  const [promptMenu, setPromptMenu] = useState(false);
  const [topic, setTopic] = useState("");
  const [primerPages, setPrimerPages] = useState(20);
  useEffect(() => {
    setPromptMenu(false);
    setTopic("");
  }, [lesson?.id]);

  // le champ grandit avec le texte, jusqu'à une limite
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, compact ? 150 : 200)}px`;
  }, [draft, compact]);
  useEffect(() => {
    const el = ref.current;
    if (!focusTick || !el) return;
    el.focus();
    if (el.value === iPlusOnePrompt()) {
      const count = String(DEFAULT_PRACTICE_COUNT);
      const at = el.value.indexOf(count);
      el.setSelectionRange(at, at + count.length);
      return;
    }
    // le curseur au bout du texte déjà écrit (question à compléter)
    el.setSelectionRange(el.value.length, el.value.length);
  }, [focusTick]);

  const toggleThink = () => void setSetting("chat_think", think ? "0" : "1");
  const commands: Command[] = [
    {
      name: t("/leçon", "/lesson"),
      hint: lessonNow ? t(`Joindre « ${lessonNow.title} »`, `Attach “${lessonNow.title}”`) : t("Joindre une leçon de votre bibliothèque", "Attach a lesson from your library"),
      run: () => (lessonNow ? void attach(lessonNow) : setPicker(true)),
    },
    { name: t("/nouveau", "/new"), hint: t("Commencer une nouvelle conversation", "Start a new conversation"), run: () => fresh(lessonNow && compact ? lessonNow : null) },
    {
      name: t("/réflexion", "/think"),
      hint: think ? t("Couper la réflexion", "Turn thinking off") : t("Laisser l'IA réfléchir avant de répondre", "Let the AI think before answering"),
      run: toggleThink,
    },
  ];
  if (lesson) commands.splice(1, 0, { name: t("/sans-leçon", "/no-lesson"), hint: t("Retirer la leçon de la conversation", "Remove the lesson from the conversation"), run: () => void attach(null) });
  const typed = draft.trimStart();
  const query = typed.startsWith("/") && !/\s/.test(typed) ? fold(typed) : null;
  const matches = query !== null ? commands.filter((c) => fold(c.name).startsWith(query)) : [];
  const sel = matches.length ? Math.min(Math.max(pick, 0), matches.length - 1) : -1;

  const runCommand = (c: Command) => {
    setDraft("");
    setPick(-1);
    c.run();
    ref.current?.focus();
  };
  const submit = () => {
    if (sel >= 0) return runCommand(matches[sel]);
    if (busy || !draft.trim()) return;
    void send(draft);
  };

  const placeholder = compact
    ? lesson
      ? t("Question sur cette leçon…", "Ask about this lesson…")
      : t("Posez votre question…", "Ask a question…")
    : lesson
      ? t("Un mot, une phrase, la grammaire de la leçon…", "A word, a sentence, the grammar of the lesson…")
      : t(`Posez une question, ou écrivez ${inLang(lang)}…`, `Ask a question, or write ${inLang(lang)}…`);

  return (
    <div className="composer-wrap">
      <AnimatePresence>
        {matches.length > 0 && (
          <motion.div className="chat-pop slash" role="listbox" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }} transition={{ duration: 0.16 }}>
            {matches.map((c, i) => (
              <button
                key={c.name}
                role="option"
                aria-selected={i === sel}
                className={i === sel ? "on" : ""}
                onMouseEnter={() => setPick(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => runCommand(c)}
              >
                <code>{c.name}</code>
                <span>{c.hint}</span>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      <div className={`composer ${busy ? "busy" : ""}`}>
        <div className="composer-context">
          {lesson ? (
            <span className="lesson-chip" title={lesson.title}>
              <Icon name="book" size={13} />
              <span>{lesson.title}</span>
              <button onClick={() => void attach(null)} aria-label={t("Retirer la leçon", "Remove the lesson")} title={t("Retirer la leçon", "Remove the lesson")}>
                <Icon name="close" size={11} stroke={2} />
              </button>
            </span>
          ) : (
            <Popover
              open={picker}
              onClose={() => setPicker(false)}
              anchor={
                <button className="ctx-btn" onClick={() => setPicker((o) => !o)} aria-expanded={picker}>
                  <Icon name="attach" size={14} /> {t("Joindre une leçon", "Attach a lesson")}
                </button>
              }
            >
              <LessonPicker
                lang={lang}
                now={lessonNow}
                onPick={(l) => {
                  setPicker(false);
                  void attach(l);
                  ref.current?.focus();
                }}
              />
            </Popover>
          )}
          {lesson && <Popover className="lesson-prompt-anchor" open={promptMenu} onClose={() => setPromptMenu(false)} anchor={
            <button type="button" className="ctx-btn" aria-expanded={promptMenu} disabled={busy}
              onClick={() => setPromptMenu((open) => !open)}>
              <Icon name="sparkle" size={14} /> {t("Prompts", "Prompts")}
            </button>
          }>
            <div className="lesson-pick lesson-prompts">
              <span className="eyebrow">{t("Prompts de la leçon", "Lesson prompts")}</span>
              {suggestions(lang, true).map((q) => (
                <button type="button" disabled={busy} key={q.preset} onClick={() => {
                  setPromptMenu(false);
                  if (q.draft) {
                    chooseSuggestion(q);
                    return;
                  }
                  const context = q.preset === "context";
                  const query = context ? topic.trim() : "";
                  const prompt = query ? `${q.text} — ${query}` : q.text;
                  void send(prompt, { preset: q.preset, ...(context ? { topic: query } : {}), ...(q.preset === "primer" ? { primerPages } : {}) });
                }}>
                  <span><strong>{q.label ?? q.text}</strong></span>
                </button>
              ))}
              <label className="lesson-prompt-topic">{t("Sujet à rechercher (facultatif)", "Topic to look up (optional)")}
                <input className="input" value={topic} maxLength={180} onChange={(event) => setTopic(event.target.value)} />
              </label>
              <small className="lesson-prompt-topic">{t("Le contexte recherche le sujet ou le titre dans l’actualité.", "Current context looks up the topic or title in recent news.")}</small>
              <label className="lesson-prompt-topic">{t("Pages à préparer", "Pages to preview")}
                <select className="select" value={primerPages} onChange={(event) => setPrimerPages(Number(event.target.value))}>
                  {[10, 20, 30].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            </div>
          </Popover>}
        </div>
        <textarea
          ref={ref}
          className="composer-input"
          rows={1}
          value={draft}
          dir="auto"
          placeholder={placeholder}
          aria-label={t("Votre message", "Your message")}
          onChange={(e) => {
            setDraft(e.target.value);
            setPick(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            } else if (matches.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              setPick((sel + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
            } else if (matches.length && e.key === "Tab") {
              e.preventDefault();
              setDraft(matches[sel].name);
            } else if (e.key === "Escape") {
              if (matches.length) setDraft("");
              else (e.target as HTMLTextAreaElement).blur();
              e.stopPropagation();
            }
          }}
        />
        <div className="composer-tools">
          <button
            className={`think-toggle ${think ? "on" : ""}`}
            onClick={toggleThink}
            aria-pressed={think}
            title={t(
              "Avec la réflexion, l'IA raisonne avant de répondre : plus juste pour les questions difficiles, mais plus lent.",
              "With thinking, the AI reasons before answering: more accurate for difficult questions, but slower.",
            )}
          >
            <Icon name="bulb" size={14} />
            {t("Réflexion", "Thinking")}
          </button>
          <AnimatePresence initial={false}>
            {think && (
              <motion.div className="effort-slot" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                <Popover
                  open={effortMenu}
                  onClose={() => setEffortMenu(false)}
                  anchor={
                    <button className="effort-btn" onClick={() => setEffortMenu((o) => !o)} aria-expanded={effortMenu} title={t("Effort : la longueur de la réflexion", "Effort: how long the AI thinks")}>
                      {efforts().find((x) => x.value === effort)?.label ?? t("Équilibré", "Balanced")}
                      <Icon name="chevron" size={13} />
                    </button>
                  }
                >
                  <div className="effort-menu" role="menu">
                    <span className="eyebrow">{t("Effort de réflexion", "Thinking effort")}</span>
                    {efforts().map((x) => (
                      <button
                        key={x.value}
                        role="menuitemradio"
                        aria-checked={effort === x.value}
                        className={effort === x.value ? "on" : ""}
                        onClick={() => {
                          void setSetting("chat_effort", x.value);
                          setEffortMenu(false);
                        }}
                      >
                        <span className="effort-level" data-level={x.value} aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                        <span>
                          <strong>{x.label}</strong>
                          <small>{x.hint}</small>
                        </span>
                        {effort === x.value && <Icon name="check" size={14} />}
                      </button>
                    ))}
                  </div>
                </Popover>
              </motion.div>
            )}
          </AnimatePresence>
          <span style={{ flex: 1 }} />
          {busy ? (
            <button className="send stop" onClick={() => void stop()} aria-label={t("Arrêter la réponse", "Stop the answer")} title={t("Arrêter la réponse (ce qui est écrit est gardé)", "Stop the answer (what is written is kept)")}>
              <Icon name="stop" size={13} />
            </button>
          ) : (
            <button className="send" onClick={submit} disabled={!draft.trim()} aria-label={t("Envoyer", "Send")} title={t("Envoyer (Entrée)", "Send (Return)")}>
              <Icon name="send" size={16} stroke={2.2} />
            </button>
          )}
        </div>
      </div>
      {!compact && <p className="composer-hint">{t("Entrée pour envoyer, Maj + Entrée pour aller à la ligne, / pour les commandes", "Return to send, Shift + Return for a new line, / for commands")}</p>}
    </div>
  );
}

/** Petite fenêtre qui s'ouvre au-dessus de son bouton (le champ est en bas de l'écran). */
function Popover({ open, onClose, anchor, children, className = "" }: { open: boolean; onClose(): void; anchor: ReactNode; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, onClose]);
  return (
    <div ref={ref} className={`pop-anchor ${className}`}>
      {anchor}
      <AnimatePresence>
        {open && (
          <motion.div className="chat-pop" initial={{ opacity: 0, y: 6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 4, scale: 0.98 }} transition={{ duration: 0.16 }}>
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Leçons à joindre : celle qu'on lit d'abord, puis les plus récemment ouvertes. */
function LessonPicker({ lang, now, onPick }: { lang: LangCode; now: LessonRef | null; onPick(l: LessonRef): void }) {
  const [lessons, setLessons] = useState<LessonSummary[] | null>(null);
  useEffect(() => {
    api()
      .lessonsList(lang)
      .then(setLessons)
      .catch(() => setLessons([]));
  }, [lang]);
  const shown = useMemo(() => {
    const all = [...(lessons ?? [])].sort((a, b) => (b.opened_at ?? b.created_at) - (a.opened_at ?? a.created_at));
    if (now) {
      const i = all.findIndex((l) => l.id === now.id);
      if (i > 0) all.unshift(...all.splice(i, 1));
    }
    return all.slice(0, 9);
  }, [lessons, now]);
  return (
    <div className="lesson-pick" role="menu">
      <span className="eyebrow">{t("Joindre une leçon", "Attach a lesson")}</span>
      {lessons === null ? (
        <div className="skeleton" style={{ height: 30, margin: "6px 8px" }} />
      ) : shown.length === 0 ? (
        <p className="muted">{t("Aucune leçon dans cette langue pour l'instant.", "No lessons in this language yet.")}</p>
      ) : (
        shown.map((l) => (
          <button key={l.id} role="menuitem" onClick={() => onPick({ id: l.id, title: l.title })}>
            <Icon name={l.id === now?.id ? "book" : "text"} size={14} />
            <span>
              <strong>{l.title}</strong>
              <small>{l.id === now?.id ? t("Lecture en cours", "Now reading") : l.collection || count(l.word_count, "mot", "mots", "word", "words")}</small>
            </span>
          </button>
        ))
      )}
    </div>
  );
}
