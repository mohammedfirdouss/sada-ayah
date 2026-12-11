/**
 * One name for each thing a reader or volunteer sees. Plain English, short, verbs first: many readers
 * use English as a second language next to Hausa or Yorùbá. See design-notes/ux-plan.md section 6.
 */
export const COPY = {
  nav: {
    home: "Home",
    quran: "Quran",
    topics: "Topics",
    ask: "Ask",
    lectures: "Lectures",
    forMosques: "For mosques",
  },
  language: {
    button: "Language",
    choose: "Read in",
  },
  verse: {
    explainedHeading: "Explained by local scholars",
    noExplanations: "No local scholar has explained this verse yet.",
    wordByWord: "Word by word",
    topics: "Topics",
    classicalTafsir: "Classical tafsir",
    ibnKathirEnglish: "Ibn Kathir, in English",
    originalArabic: "The original Arabic",
    loadFailed: "We could not load this verse. Check your connection and try again.",
  },
  actions: {
    play: "Play",
    share: "Share",
    findVerse: "Find a verse",
    fullLecture: "Full lecture",
    tryAgain: "Try again",
    upload: "Upload a lecture",
    review: "Review explanations",
  },
  status: {
    loading: "Loading…",
    approved: "Approved by a moderator",
    sample: "Sample",
  },
  mosques: {
    title: "For mosques",
    lead: "Record your tafsir nights once. Sada Ayah turns them into verse pages your community can find and share.",
    uploadText: "Send tonight's recording. You can add a transcript if you have one.",
    reviewText: "Listen, correct and approve each explanation. Nothing is public before you approve it.",
    howItWorks: "How it works",
    staffOnly: "These pages need a staff passcode from your mosque.",
  },
} as const;

/** The path from a night's lecture to a verse page, told to volunteers on the For mosques page. */
export const HOW_IT_WORKS = [
  { title: "Record", text: "A mosque volunteer uploads the tafsir night, one or two hours long." },
  { title: "Verses found", text: "The recited Arabic is matched to the Quran and the lecture is cut verse by verse." },
  { title: "Moderator approves", text: "A trusted person checks each explanation against the audio. Nothing is public before that." },
  { title: "Verse page", text: "Readers open the verse and hear the scholar from that minute." },
] as const;
