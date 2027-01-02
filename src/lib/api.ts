import type {
  AppInfo,
  BackupInfo,
  BackupPlace,
  BackupRestored,
  BackupStatus,
  ChatEvent,
  ChatGptStatus,
  ChatGptModelCatalog,
  ChatOptions,
  ChatPatch,
  ChatReply,
  ChatSummary,
  ChatThread,
  ChunkAligned,
  CreatedBook,
  DeviceInfo,
  ChineseAnnotation,
  Explanation,
  TutorDepth,
  SentenceTutor,
  PassageChunk,
  TimelineEvent,
  TimelineLength,
  DictResult,
  DictStatus,
  DiscoverFeed,
  DiscoverReport,
  DownloadEvent,
  GeminiModels,
  GoalReached,
  GpuInfo,
  ImportEvent,
  LangCode,
  LessonLink,
  LessonSummary,
  LevelEstimate,
  LightenProgress,
  LightenReport,
  LingqEvent,
  LingqLang,
  LingqPlan,
  LingqReport,
  LinkInfo,
  LinkMedia,
  Lyrics,
  MediaStream,
  MediaUsage,
  MobileSyncRunReport,
  MobileSyncStatus,
  ModelRow,
  NewBook,
  NewLesson,
  OnlineCheck,
  OpenedLesson,
  Playlist,
  PlaylistPatch,
  PodcastRequest,
  Resynced,
  SearchPage,
  SearchPlatform,
  SongItem,
  Stats,
  SyncReport,
  Synced,
  Term,
  TermQuery,
  TextStats,
  VoicedLesson,
  WordAnswer,
} from "./types";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface TermUpdate {
  lang: LangCode;
  term: string;
  status?: number;
  translation?: string | null;
  note?: string | null;
  lemma?: string | null;
  context?: string | null;
}

export interface LessonPatch {
  title?: string;
  collection?: string;
  page?: number;
  completed?: boolean;
  position?: number;
  anchor?: number;
  duration?: number;
}

export interface UpdateInfo {
  available: boolean;
  current_version: string;
  version: string;
  release_url: string;
  notes: string;
  asset_name: string;
  asset_url: string;
  sha256: string;
  size: number;
  can_install: boolean;
  install_blocked_reason: string;
}

export interface UpdateProgress {
  stage: "downloading" | "verifying" | "extracting" | "installing" | "ready" | string;
  percent: number;
}

export interface Api {
  checkPinyinCache(batches: string[], model: string): Promise<(import("./pinyinFormat").Review | null)[]>;
  reviewPinyin(batch: import("./pinyinFormat").Batch, model: string, cachedOnly: boolean): Promise<import("./pinyinFormat").Review | null>;
  appInfo(): Promise<AppInfo>;
  /** Relance Milah (après une mise à jour), au premier plan. */
  appRelaunch(): Promise<void>;
  /** Vérifie sur GitHub Releases s'il existe une nouvelle version. */
  appUpdateCheck(): Promise<UpdateInfo>;
  /** Télécharge, vérifie et installe la dernière version vérifiée. */
  appUpdateInstall(onProgress: (p: UpdateProgress) => void): Promise<void>;
  settingsGet(): Promise<Record<string, string>>;
  settingsSet(key: string, value: string): Promise<void>;
  lessonsList(lang: LangCode): Promise<LessonSummary[]>;
  lessonOpen(id: number, background?: boolean): Promise<OpenedLesson>;
  lessonTerms(id: number): Promise<Record<string, Term>>;
  lessonAudioSource(id: number): Promise<string | null>;
  lessonCreate(lesson: NewLesson): Promise<number>;
  lessonUpdate(id: number, patch: LessonPatch): Promise<void>;
  lessonDelete(id: number): Promise<void>;
  /** supprime plusieurs leçons d'un coup (les mots appris restent) */
  lessonsDelete(ids: number[]): Promise<void>;
  /** marque des leçons lues ou non lues d'un coup (les mots ne changent pas) */
  lessonsSetCompleted(ids: number[], completed: boolean): Promise<void>;
  /** Couverture (image déjà réduite) ; `null` la retire. Renvoie le chemin enregistré. */
  /** `also` : autres leçons qui prennent la même image (les chapitres d'un livre) */
  lessonSetCover(id: number, data: Uint8Array | null, ext: string | null, also?: number[]): Promise<string | null>;
  /** Couverture téléchargée depuis une adresse (image d'un article) ; `null` si elle ne se télécharge pas. */
  lessonCoverFetch(id: number, url: string, also?: number[]): Promise<string | null>;
  /** Les leçons d'une langue, telles que Découvrir et la recherche les reconnaissent. */
  lessonLinks(lang: LangCode): Promise<LessonLink[]>;
  playlistsList(lang: LangCode): Promise<Playlist[]>;
  /** crée une playlist (avec ses premières leçons) ; renvoie son identifiant */
  playlistCreate(lang: LangCode, name: string, lessons: number[]): Promise<number>;
  playlistUpdate(id: number, patch: PlaylistPatch): Promise<void>;
  playlistDelete(id: number): Promise<void>;
  /** crée un livre : ses chapitres et sa playlist d'un seul geste, la couverture (JPEG réduit) partagée */
  bookCreate(book: NewBook, cover: Uint8Array | null): Promise<CreatedBook>;
  bookGroup(lang: LangCode, name: string, lessons: number[]): Promise<number>;
  termSet(update: TermUpdate): Promise<void>;
  recordWordEncounter(lesson: number, lang: LangCode, term: string, position: number): Promise<number>;
  tutorTerms(lang: LangCode, expressions: string[]): Promise<Record<string, Term>>;
  saveTutorExpression(lang: LangCode, expression: string, translation: string): Promise<Term>;
  termsMarkKnown(lang: LangCode, keys: string[], wordsRead: number): Promise<number>;
  trainingGenerate(lang: LangCode, task: "difficulty" | "definition" | "example" | "review" | "frequency", words: { term: string; context: string }[]): Promise<{ index: number; value: string; literal: string; note: string; highlight: string; frequency?: number }[]>;
  termsList(query: TermQuery): Promise<{ items: Term[]; total: number }>;
  stats(lang: LangCode): Promise<Stats>;
  /** mots lus, écoute et temps actif dans une leçon ; renvoie la série si l'objectif du jour vient d'être atteint */
  activityAdd(lang: LangCode, wordsRead: number, listenSecs: number, learnSecs?: number): Promise<GoalReached | null>;
  exportVocab(lang: LangCode, path: string): Promise<void>;
  /** `after` : la suite de la phrase (japonais, vietnamien : mots de plusieurs jetons) */
  dictLookup(lang: LangCode, word: string, after?: string): Promise<DictResult>;
  chineseAnnotations(words: string[]): Promise<Record<string, ChineseAnnotation> | null>;
  /** état du dictionnaire de la langue (le télécharge s'il manque) */
  dictStatus(lang: LangCode): Promise<DictStatus>;
  /** un dictionnaire vient d'arriver (ou son téléchargement a échoué) */
  dictListen(onChange: (lang: string) => void): Promise<() => void>;
  aiWord(lang: LangCode, word: string, sentence: string, onPiece: (t: string) => void, preload?: boolean, options?: { localOnly?: boolean; batchOffset?: number; cachedOnly?: boolean; shortGloss?: boolean }): Promise<WordAnswer>;
  preloadWordBatch(lang: LangCode, targets: { selection: string; sentence: string; offset: number }[], cachedOnly?: boolean): Promise<(WordAnswer | null)[]>;
  aiSentence(lang: LangCode, sentence: string, onPiece: (t: string) => void): Promise<string>;
  aiSimplify(lang: LangCode, text: string, level: string, onPiece: (t: string) => void): Promise<string>;
  chunkBreakdown(lang: LangCode, text: string, cachedOnly: boolean): Promise<PassageChunk[] | null>;
  learningPhraseGlosses(lang: LangCode, phrases: string[]): Promise<(string | null)[]>;
  explainSelection(lang: LangCode, selection: string, sentence: string, contextualTranslation?: string, depth?: TutorDepth, offset?: number): Promise<Explanation>;
  cachedExplanation(lang: LangCode, selection: string, sentence: string, depth?: TutorDepth, offset?: number): Promise<Explanation | null>;
  explainPageBatch(lang: LangCode, targets: { selection: string; sentence: string; offset?: number; requireReading?: boolean }[], depth?: TutorDepth, signal?: AbortSignal, onResult?: (slot: number, row: Explanation) => void): Promise<(Explanation | null)[]>;
  tutorSentence(lang: LangCode, sentence: string, cachedOnly?: boolean): Promise<SentenceTutor | null>;
  aiWarmup(): Promise<boolean>;
  /** cartes graphiques que l'IA locale peut employer, et où calcule le modèle chargé (Réglages › IA, sous Windows) */
  gpuInfo(): Promise<GpuInfo>;
  chatsList(lang: LangCode): Promise<ChatSummary[]>;
  chatOpen(id: number): Promise<ChatThread>;
  /** nouvelle conversation, avec une leçon jointe ou non */
  chatCreate(lang: LangCode, lesson: number | null): Promise<ChatSummary>;
  chatUpdate(id: number, patch: ChatPatch): Promise<ChatSummary>;
  chatDelete(id: number): Promise<void>;
  /** pose une question : la réflexion puis la réponse arrivent au fil de l'eau */
  lessonTimeline(id: number, length: TimelineLength, pageStarts: number[], refresh?: boolean, cachedOnly?: boolean): Promise<TimelineEvent[]>;
  chatSend(id: number, text: string, options: ChatOptions, onEvent: (e: ChatEvent) => void): Promise<ChatReply>;
  /** arrête la réponse en cours (ce qui est écrit est gardé) */
  chatStop(id: number): Promise<void>;
  modelsList(): Promise<ModelRow[]>;
  modelDownload(id: string, onEvent: (e: DownloadEvent) => void): Promise<void>;
  modelCancel(id: string): Promise<void>;
  modelDelete(id: string): Promise<void>;
  /** prononce avec la voix naturelle ; renvoie le chemin du fichier WAV (mis en cache) */
  azureSpeechConfig(region?: string, key?: string): Promise<string | null>;
  trainingAudioReady(lang: LangCode, texts: string[], azureVoice: string | null): Promise<string[]>;
  azureSpeechClip(lang: LangCode, text: string, voice: string, cachedOnly: boolean): Promise<string | null>;
  ttsSay(lang: LangCode, text: string, prefetch: boolean): Promise<string>;
  /** crée l'audio d'une leçon de texte avec la voix naturelle */
  lessonVoice(id: number, onEvent: (e: ImportEvent) => void): Promise<VoicedLesson>;
  lessonVoiceCancel(id: number): Promise<void>;
  readFile(path: string): Promise<ArrayBuffer>;
  listImportFolder(path: string): Promise<string[]>;
  importSubtitledMedia(lang: LangCode, path: string, subtitles: string, onEvent: (event: ImportEvent) => void): Promise<number>;
  importMedia(lang: LangCode, path: string, title: string | null, onEvent: (e: ImportEvent) => void): Promise<number>;
  /** regarde ce qu'il y a derrière un lien : article, vidéo, podcast, Spotify… */
  linkProbe(url: string, onEvent: (e: ImportEvent) => void): Promise<LinkInfo>;
  youtubeDates(ids: string[]): Promise<Record<string, string>>;
  /** importe un son ou une vidéo trouvé par linkProbe ; `text` : texte de la page, gardé si le son le suit */
  importLink(lang: LangCode, item: LinkMedia, text: string | null, onEvent: (e: ImportEvent) => void, youtubeCaptions?: boolean, videoHeight?: number): Promise<number>;
  /** télécharge l'image d'une vidéo ; `replace` : celle qui est là ne se lit pas sur cet ordinateur */
  lessonFetchVideo(id: number, onEvent: (e: ImportEvent) => void, replace?: boolean): Promise<string>;
  /** formats d'image que la fenêtre lit (« vp9 », « av1 ») : les vidéos en ligne arrivent dans le plus léger */
  mediaCodecs(codecs: string[]): Promise<void>;
  /** place occupée par les leçons, les modèles et les dictionnaires ; ce qui peut encore s'alléger */
  mediaUsage(): Promise<MediaUsage>;
  /** allège les vidéos et les sons déjà importés, l'un après l'autre */
  mediaLighten(onEvent: (e: LightenProgress) => void): Promise<LightenReport>;
  mediaLightenCancel(): Promise<void>;
  /** Réécoute l'audio et recale la lanterne sur le texte (reponctué s'il en manquait). */
  lessonResync(id: number, onEvent: (e: ImportEvent) => void): Promise<Resynced>;
  lessonResyncPages(id: number, start: number, end: number, onEvent: (e: ImportEvent) => void): Promise<Resynced | null>;
  lessonAlignChunk(
    id: number,
    start: number,
    end: number,
    overlay: string | null,
    clipStart: number | null,
    clipEnd: number | null,
    onEvent: (e: ImportEvent) => void,
  ): Promise<ChunkAligned | null>;
  lessonAlignRelease(): Promise<void>;
  lingqScan(key: string): Promise<LingqLang[]>;
  lingqImport(key: string, plan: LingqPlan, onEvent: (e: LingqEvent) => void): Promise<LingqReport>;
  lingqCancel(): Promise<void>;
  /** état de la sauvegarde (le dossier n'est lu qu'une fois la sauvegarde activée) */
  backupStatus(): Promise<BackupStatus>;
  /** sauvegarde maintenant ; renvoie l'état à jour */
  backupRun(): Promise<BackupStatus>;
  /** sauvegardes trouvées dans le dossier, de ce Mac et des autres */
  backupList(): Promise<BackupInfo[]>;
  /** remplace la progression de ce Mac par une sauvegarde (`day` : version d'un jour précédent) */
  backupRestore(key: string, day: string | null, onEvent: (e: ImportEvent) => void): Promise<BackupRestored>;
  /** suit les sauvegardes automatiques ; renvoie de quoi arrêter l'écoute */
  backupListen(onStatus: (s: BackupStatus) => void): Promise<() => void>;
  /** fusionne maintenant les sauvegardes des autres appareils qui ont changé (null : rien de nouveau) */
  backupSync(): Promise<Synced | null>;
  /** ajoute la progression d'une sauvegarde à celle de cet appareil, sans la remplacer */
  backupMerge(key: string): Promise<SyncReport>;
  backupImportOriginal(source: string, includeMedia: boolean): Promise<{ report: SyncReport; missing_media: number }>;
  /** progression arrivée d'un autre appareil (synchronisation automatique) */
  syncListen(onSynced: (s: Synced) => void): Promise<() => void>;
  /** synchronisation Cloudflare D1 avec la PWA mobile */
  mobileSyncStatus(): Promise<MobileSyncStatus>;
  mobileSyncConfigure(url: string, token: string | null, enabled: boolean): Promise<MobileSyncStatus>;
  mobileSyncRun(full?: boolean): Promise<MobileSyncRunReport>;
  mobileSyncPairingLink(): Promise<string>;
  mobileSyncListen(onStatus: (s: MobileSyncStatus) => void): Promise<() => void>;
  /** nuages installés sur ce Mac, iCloud Drive en tête */
  backupPlaces(): Promise<BackupPlace[]>;
  /** dossier à retenir pour un nuage choisi (« Mon Drive » pour Google Drive) */
  backupPlaceDir(path: string): Promise<string>;
  /** iPhone et iPad : choisir dans l'app Fichiers le dossier de la sauvegarde (null : renoncé) */
  backupPickFolder(): Promise<string | null>;
  /** retour haptique (iPhone et iPad) : 0 sélection, 1 léger, 2 moyen, 3 réussite */
  haptic(kind: number): Promise<void>;
  /** l'appareil : modèle, mémoire, chaleur */
  deviceInfo(): Promise<DeviceInfo>;
  /** Découvrir : ce que les sources de la langue proposent (dernière lecture) */
  discoverList(lang: LangCode): Promise<DiscoverFeed>;
  /** relit les sources de la langue qui sont à relire (`force` : toutes, à la demande) ; étapes « tools » et « found » */
  discoverRefresh(lang: LangCode, force: boolean, onEvent: (e: ImportEvent) => void): Promise<DiscoverReport>;
  /** relie un élément de Découvrir à la leçon créée à partir de lui */
  discoverMark(id: string, lesson: number): Promise<void>;
  /** écarte un élément de Découvrir (il ne revient pas) */
  discoverHide(id: string): Promise<void>;
  /** une langue vient d'être relue (lecture du jour ou demandée) */
  discoverListen(onChange: (lang: string) => void): Promise<() => void>;
  /** cherche en ligne sur une plateforme, dans la langue étudiée (`filter` : « sort=recent;when=week;len=short;cc=1 », voir `search::Filters`) */
  searchOnline(lang: LangCode, platform: SearchPlatform, query: string, page: number, filter: string, onEvent: (e: ImportEvent) => void): Promise<SearchPage>;
  /** adresses de lecture d'une vidéo (ou du seul son) pour l'aperçu */
  mediaStream(url: string, audio: boolean): Promise<MediaStream>;
  /** la vidéo YouTube d'une chanson (version de l'album de préférence) */
  songFind(artist: string, title: string): Promise<string>;
  /** paroles d'une chanson, ou null */
  lyricsFind(artist: string, title: string, album: string, duration: number): Promise<Lyrics | null>;
  /** fait une leçon d'une chanson (paroles, lanterne sur la chanson) */
  importSong(lang: LangCode, song: SongItem, onEvent: (e: ImportEvent) => void): Promise<number>;
  /** vérifie une clé Gemini ; renvoie les modèles qu'elle ouvre */
  geminiCheck(key: string): Promise<GeminiModels>;
  /** vérifie une clé d'IA en ligne (`url` : serveur compatible) ; modèles, modèle retenu, temps de réponse */
  onlineCheck(provider: string, key: string, url?: string, model?: string): Promise<OnlineCheck>;
  /** Sign in with ChatGPT : état, connexion dans le navigateur (annulable par modelCancel("chatgpt")), déconnexion. */
  chatgptStatus(): Promise<ChatGptStatus>;
  chatgptModelCatalog(): Promise<ChatGptModelCatalog>;
  chatgptSignIn(): Promise<ChatGptStatus>;
  chatgptSignOut(): Promise<ChatGptStatus>;
  /** Gemini écrit et dit un podcast sur mesure, qui devient une leçon (étapes « script », « studio ») */
  podcastCreate(lang: LangCode, request: PodcastRequest, onEvent: (e: ImportEvent) => void): Promise<number>;
  /** niveau estimé d'après les mots connus regroupés par lemme */
  levelEstimate(lang: LangCode): Promise<LevelEstimate>;
  /** part des mots d'un texte déjà connus */
  textStats(lang: LangCode, text: string): Promise<TextStats>;
  mediaUrl(path: string): string;
}

async function createTauriApi(): Promise<Api> {
  const core = await import("@tauri-apps/api/core");
  const { invoke, Channel, convertFileSrc } = core;
  const ch = <T,>(fn: (v: T) => void) => {
    const c = new Channel<T>();
    c.onmessage = fn;
    return c;
  };
  return {
    appInfo: () => invoke("app_info"),
    appRelaunch: () => invoke("app_relaunch"),
    appUpdateCheck: () => invoke("app_update_check"),
    appUpdateInstall: (onProgress) => invoke("app_update_install", { onProgress: ch(onProgress) }),
    settingsGet: () => invoke("settings_get"),
    settingsSet: (key, value) => invoke("settings_set", { key, value }),
    lessonsList: (lang) => invoke("lessons_list", { lang }),
    lessonOpen: (id, background) => invoke("lesson_open", { id, background }),
    lessonTerms: (id) => invoke("lesson_terms", { id }),
    lessonAudioSource: (id) => invoke("lesson_audio_source", { id }),
    lessonCreate: (lesson) => invoke("lesson_create", { lesson }),
    lessonUpdate: (id, patch) => invoke("lesson_update", { id, patch }),
    lessonDelete: (id) => invoke("lesson_delete", { id }),
    lessonsDelete: (ids) => invoke("lessons_delete", { ids }),
    lessonsSetCompleted: (ids, completed) => invoke("lessons_set_completed", { ids, completed }),
    lessonSetCover: (id, data, ext, also) => invoke("lesson_set_cover", { id, data: data ? Array.from(data) : null, ext, also: also ?? null }),
    lessonCoverFetch: (id, url, also) => invoke("lesson_cover_fetch", { id, url, also: also ?? null }),
    lessonLinks: (lang) => invoke("lesson_links", { lang }),
    playlistsList: (lang) => invoke("playlists_list", { lang }),
    playlistCreate: (lang, name, lessons) => invoke("playlist_create", { lang, name, lessons }),
    playlistUpdate: (id, patch) => invoke("playlist_update", { id, patch }),
    playlistDelete: (id) => invoke("playlist_delete", { id }),
    bookCreate: (book, cover) => invoke("book_create", { book, cover: cover ? Array.from(cover) : null }),
    bookGroup: (lang, name, lessons) => invoke("book_group", { lang, name, lessons }),
    termSet: (update) => invoke("term_set", { update }),
    recordWordEncounter: (lesson, lang, term, position) => invoke("record_word_encounter", { lesson, lang, term, position }),
    tutorTerms: (lang, expressions) => invoke("tutor_terms", { lang, expressions }),
    saveTutorExpression: (lang, expression, translation) => invoke("save_tutor_expression", { lang, expression, translation }),
    termsMarkKnown: (lang, keys, wordsRead) => invoke("terms_mark_known", { lang, keys, wordsRead }),
    trainingGenerate: (lang, task, words) => invoke("training_generate", { lang, task, words }),
    termsList: (query) => invoke("terms_list", { query }),
    stats: (lang) => invoke("stats", { lang }),
    activityAdd: (lang, wordsRead, listenSecs, learnSecs = 0) => invoke("activity_add", { lang, wordsRead, listenSecs, learnSecs }),
    exportVocab: (lang, path) => invoke("export_vocab", { lang, path }),
    dictLookup: (lang, word, after) => invoke("dict_lookup", { lang, word, after: after ?? null }),
    checkPinyinCache: (batches, model) => invoke("check_pinyin_cache", { batches, model }),
    reviewPinyin: (batch, model, cachedOnly) => invoke("review_pinyin", { annotated: batch.annotated, words: batch.words, model, cachedOnly }),
    chineseAnnotations: (words) => invoke("chinese_annotations", { words }),
    dictStatus: (lang) => invoke("dict_status", { lang }),
    dictListen: async (onChange) => {
      const { listen } = await import("@tauri-apps/api/event");
      return listen<string>("dict", (e) => onChange(e.payload));
    },
    aiWord: (lang, word, sentence, onPiece, preload, options) =>
      invoke("ai_word", { lang, word, sentence, preload: preload ?? false, ...options, onEvent: ch<{ type: string; text: string }>((e) => onPiece(e.text)) }),
    preloadWordBatch: (lang, targets, cachedOnly) => invoke("preload_word_batch", { lang, targets, cachedOnly }),
    aiSentence: (lang, sentence, onPiece) =>
      invoke("ai_sentence", { lang, sentence, onEvent: ch<{ type: string; text: string }>((e) => onPiece(e.text)) }),
    aiSimplify: (lang, text, level, onPiece) =>
      invoke("ai_simplify", { lang, text, level, onEvent: ch<{ type: string; text: string }>((e) => onPiece(e.text)) }),
    chunkBreakdown: (lang, text, cachedOnly) => invoke("ai_chunk_breakdown", { lang, text, cachedOnly }),
    learningPhraseGlosses: (lang, phrases) => invoke("learning_phrase_glosses", { lang, phrases }),
    explainSelection: (lang, selection, sentence, contextualTranslation, depth, offset) => invoke("explain_selection", { lang, selection, sentence, contextualTranslation, depth, offset }),
    cachedExplanation: (lang, selection, sentence, depth, offset) => invoke("explain_selection", { lang, selection, sentence, depth, offset, cachedOnly: true }),
    explainPageBatch: async (lang, targets, depth, signal, onResult) => {
      const onRow = ch<[number, Explanation]>(([index, row]) => onResult?.(index, row));
      if (!signal) return invoke("explain_page_batch", { lang, targets, depth, onRow, onReady: ch<null>(() => {}) });
      signal.throwIfAborted();
      const cancelId = `tutor:${crypto.randomUUID()}`;
      const cancel = () => { void invoke("model_cancel", { id: cancelId }).catch(() => {}); };
      let finished = false;
      // The native job is registered before it signals that it can be cancelled.
      const onReady = ch<null>(() => {
        if (finished) return;
        if (signal.aborted) cancel();
        else signal.addEventListener("abort", cancel, { once: true });
      });
      try {
        return await invoke("explain_page_batch", { lang, targets, depth, cancelId, onReady, onRow });
      } finally {
        finished = true;
        signal.removeEventListener("abort", cancel);
      }
    },
    tutorSentence: (lang, sentence, cachedOnly) => invoke("tutor_sentence", { lang, sentence, cachedOnly }),
    aiWarmup: () => invoke("ai_warmup"),
    gpuInfo: () => invoke("gpu_info"),
    chatsList: (lang) => invoke("chats_list", { lang }),
    chatOpen: (id) => invoke("chat_open", { id }),
    chatCreate: (lang, lesson) => invoke("chat_create", { lang, lesson }),
    chatUpdate: (id, patch) => invoke("chat_update", { id, patch }),
    chatDelete: (id) => invoke("chat_delete", { id }),
    lessonTimeline: (id, length, pageStarts, refresh, cachedOnly) => invoke("lesson_timeline", { id, length, pageStarts, refresh, cachedOnly }),
    chatSend: (id, text, options, onEvent) => invoke("chat_send", { id, text, options, onEvent: ch<ChatEvent>(onEvent) }),
    chatStop: (id) => invoke("model_cancel", { id: `chat:${id}` }),
    modelsList: () => invoke("models_list"),
    modelDownload: (id, onEvent) => invoke("model_download", { id, onEvent: ch<DownloadEvent>(onEvent) }),
    modelCancel: (id) => invoke("model_cancel", { id }),
    modelDelete: (id) => invoke("model_delete", { id }),
    azureSpeechConfig: (region, key) => invoke("azure_speech_config", { region, key }),
    trainingAudioReady: (lang, texts, azureVoice) => invoke("training_audio_ready", { lang, texts, azureVoice }),
    azureSpeechClip: (lang, text, voice, cachedOnly) => invoke("azure_speech_clip", { lang, text, voice, cachedOnly }),
    ttsSay: (lang, text, prefetch) => invoke("tts_say", { lang, text, prefetch }),
    lessonVoice: (id, onEvent) => invoke("lesson_voice", { id, onEvent: ch<ImportEvent>(onEvent) }),
    lessonVoiceCancel: (id) => invoke("model_cancel", { id: `voice:${id}` }),
    readFile: (path) => invoke<ArrayBuffer>("read_file", { path }),
    listImportFolder: (path) => invoke("list_import_folder", { path }),
    importSubtitledMedia: (lang, path, subtitles, onEvent) => invoke("import_subtitled_media", { lang, path, subtitles, onEvent: ch<ImportEvent>(onEvent) }),
    importMedia: (lang, path, title, onEvent) =>
      invoke("import_media", { lang, path, title, onEvent: ch<ImportEvent>(onEvent) }),
    linkProbe: (url, onEvent) => invoke("link_probe", { url, onEvent: ch<ImportEvent>(onEvent) }),
    youtubeDates: (ids) => invoke("youtube_dates", { ids }),
    importLink: (lang, item, text, onEvent, youtubeCaptions, videoHeight) => invoke("import_link", { lang, item, text, youtubeCaptions: youtubeCaptions ?? false, videoHeight: videoHeight ?? null, onEvent: ch<ImportEvent>(onEvent) }),
    lessonFetchVideo: (id, onEvent, replace) => invoke("lesson_fetch_video", { id, replace: replace ?? false, onEvent: ch<ImportEvent>(onEvent) }),
    mediaCodecs: (codecs) => invoke("media_codecs", { codecs }),
    mediaUsage: () => invoke("media_usage"),
    mediaLighten: (onEvent) => invoke("media_lighten", { onEvent: ch<LightenProgress>(onEvent) }),
    mediaLightenCancel: () => invoke("model_cancel", { id: "lighten" }),
    lessonResync: (id, onEvent) => invoke("lesson_resync", { id, onEvent: ch<ImportEvent>(onEvent) }),
    lessonResyncPages: (id, start, end, onEvent) => invoke("lesson_resync_pages", { id, start, end, onEvent: ch<ImportEvent>(onEvent) }),
    lessonAlignChunk: (id, start, end, overlay, clipStart, clipEnd, onEvent) =>
      invoke("lesson_align_chunk", { id, start, end, overlay, clipStart, clipEnd, onEvent: ch<ImportEvent>(onEvent) }),
    lessonAlignRelease: () => invoke("lesson_align_release"),
    lingqScan: (key) => invoke("lingq_scan", { key }),
    lingqImport: (key, plan, onEvent) => invoke("lingq_import", { key, plan, onEvent: ch<LingqEvent>(onEvent) }),
    lingqCancel: () => invoke("lingq_cancel"),
    backupStatus: () => invoke("backup_status"),
    backupRun: () => invoke("backup_run"),
    backupList: () => invoke("backup_list"),
    backupRestore: (key, day, onEvent) => invoke("backup_restore", { key, day, onEvent: ch<ImportEvent>(onEvent) }),
    backupPlaces: () => invoke("backup_places"),
    backupPlaceDir: (path) => invoke("backup_place_dir", { path }),
    backupPickFolder: () => invoke("backup_pick_folder"),
    haptic: (kind) => invoke("haptic", { kind }),
    deviceInfo: () => invoke("device_info"),
    backupSync: () => invoke("backup_sync"),
    backupMerge: (key) => invoke("backup_merge", { key }),
    backupImportOriginal: (source, includeMedia) => invoke("backup_import_original", { source, includeMedia }),
    syncListen: async (onSynced) => {
      const { listen } = await import("@tauri-apps/api/event");
      return listen<Synced>("synced", (e) => onSynced(e.payload));
    },
    backupListen: async (onStatus) => {
      const { listen } = await import("@tauri-apps/api/event");
      return listen<BackupStatus>("backup", (e) => onStatus(e.payload));
    },
    mobileSyncStatus: () => invoke("mobile_sync_status"),
    mobileSyncConfigure: (url, token, enabled) => invoke("mobile_sync_configure", { url, token, enabled }),
    mobileSyncRun: (full = false) => invoke("mobile_sync_run", { full }),
    mobileSyncPairingLink: () => invoke("mobile_sync_pairing_link"),
    mobileSyncListen: async (onStatus) => {
      const { listen } = await import("@tauri-apps/api/event");
      return listen<MobileSyncStatus>("mobile-sync", (e) => onStatus(e.payload));
    },
    discoverList: (lang) => invoke("discover_list", { lang }),
    discoverRefresh: (lang, force, onEvent) => invoke("discover_refresh", { lang, force, onEvent: ch<ImportEvent>(onEvent) }),
    discoverMark: (id, lesson) => invoke("discover_mark", { id, lesson }),
    discoverHide: (id) => invoke("discover_hide", { id }),
    discoverListen: async (onChange) => {
      const { listen } = await import("@tauri-apps/api/event");
      return listen<string>("discover", (e) => onChange(e.payload));
    },
    searchOnline: (lang, platform, query, page, filter, onEvent) =>
      invoke("search_online", { lang, platform, query, page, filter, onEvent: ch<ImportEvent>(onEvent) }),
    mediaStream: (url, audio) => invoke("media_stream", { url, audio }),
    songFind: (artist, title) => invoke("song_find", { artist, title }),
    lyricsFind: (artist, title, album, duration) => invoke("lyrics_find", { artist, title, album, duration }),
    importSong: (lang, song, onEvent) => invoke("import_song", { lang, song, onEvent: ch<ImportEvent>(onEvent) }),
    geminiCheck: (key) => invoke("gemini_check", { key }),
    onlineCheck: (provider, key, url, model) => invoke("online_check", { provider, key, url: url ?? null, model: model ?? null }),
    chatgptStatus: () => invoke("chatgpt_status"),
    chatgptModelCatalog: () => invoke("chatgpt_model_catalog"),
    chatgptSignIn: () => invoke("chatgpt_sign_in"),
    chatgptSignOut: () => invoke("chatgpt_sign_out"),
    podcastCreate: (lang, request, onEvent) => invoke("podcast_create", { lang, request, onEvent: ch<ImportEvent>(onEvent) }),
    levelEstimate: (lang) => invoke("level_estimate", { lang }),
    textStats: (lang, text) => invoke("text_stats", { lang, text }),
    mediaUrl: (path) => convertFileSrc(path),
  };
}

let instance: Api | null = null;

export async function initApi(): Promise<Api> {
  if (instance) return instance;
  if (isTauri) {
    instance = await createTauriApi();
  } else {
    const { createMockApi } = await import("./mock");
    instance = createMockApi();
  }
  return instance;
}

/** À n'utiliser qu'après initApi() (appelé au démarrage). */
export function api(): Api {
  if (!instance) throw new Error("API non initialisée");
  return instance;
}

/** Message d'erreur lisible (les commandes renvoient des chaînes). */
export function errorText(e: unknown): string {
  const s = typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
  return s.replace(/^NO_(MODEL|VOICE):\s*/, "");
}

export function isNoModel(e: unknown): boolean {
  return typeof e === "string" && e.startsWith("NO_MODEL:");
}
