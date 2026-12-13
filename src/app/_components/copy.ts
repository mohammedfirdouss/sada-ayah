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
    contribute: "Share a lecture",
  },
  language: {
    button: "Language",
    choose: "Read in",
  },
  verse: {
    explainedHeading: "Explained by local scholars",
    noExplanations: "No local scholar has explained this verse yet.",
    shareOne: "Have a lecture on it? Share it.",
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
    browseTopics: "Browse topics",
    fullLecture: "Full lecture",
    tryAgain: "Try again",
    upload: "Upload a lecture",
    uploadAudio: "Upload audio",
    pasteYouTube: "Paste a YouTube link",
    review: "Review explanations",
  },
  status: {
    loading: "Loading…",
    approved: "Approved by a moderator",
    sample: "Sample",
  },
  contribute: {
    title: "Share a lecture",
    footer: "upload a tafsir recording or link one on YouTube.",
    forWho: "For anyone with a tafsir recording",
    lead: "Have a tafsir recording? From your mosque, your scholar, or your own phone, share it once, and Sada Ayah turns it into verse pages your community can find and share. A moderator checks every explanation before it goes public.",
    waysHeading: "Three ways in",
    uploadTitle: "Upload audio",
    uploadText: "A recording from a phone, or an audio file you already have.",
    youtubeTitle: "Paste a YouTube link",
    youtubeText: "If the tafsir is already on YouTube, link it. The video stays on YouTube.",
    noRecordingTitle: "No recording yet?",
    noRecordingText:
      "Record your next tafsir night on any phone. Place it near the speaker, or near the mosque's loudspeaker. One file per night is fine. Then upload it here.",
    access: "Uploading needs a passcode from a moderator. Ask your mosque's moderator, or contact the Sada Ayah team.",
    moderators: "Moderators:",
    howItWorks: "How it works",
  },
} as const;

/** The path from a night's lecture to a verse page, told on the Share a lecture page. */
export const HOW_IT_WORKS = [
  { title: "Record", text: "Someone with a passcode uploads the tafsir night, one or two hours long, or links it on YouTube." },
  { title: "Verses found", text: "The recited Arabic is matched to the Quran and the lecture is cut verse by verse." },
  { title: "Moderator approves", text: "A trusted person checks each explanation against the audio. Nothing is public before that." },
  { title: "Verse page", text: "Readers open the verse and hear the scholar from that minute." },
] as const;
