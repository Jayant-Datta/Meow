export interface ExtractedUserFact {
  factKey: string;
  factValue: string;
}

const QUESTION_PREFIX_RE =
  /^(?:what|who|whom|whose|where|when|why|how|which|do\s+you|did\s+i|can\s+you|could\s+you|would\s+you|is\s+my|are\s+you|will\s+you|tell\s+me\s+(?:what|who|if|whether))\b/i;

const INVALID_FACT_VALUE_RE =
  /^(?:not|never|none|nothing|nobody|secret|unknown|important|relevant|asking|here|there)\b/i;

const NON_NAME_SELF_WORDS = new Set([
  "a",
  "an",
  "the",
  "from",
  "in",
  "at",
  "on",
  "based",
  "living",
  "working",
  "looking",
  "evaluating",
  "trying",
  "using",
  "building",
  "writing",
  "asking",
  "testing",
  "running",
  "learning",
  "studying",
  "coding",
  "developing",
  "checking",
  "sorry",
  "sure",
  "good",
  "fine",
  "great",
  "okay",
  "ok",
  "happy",
  "glad",
  "ready",
  "here",
  "there",
  "back",
  "new",
  "not",
  "just",
  "also",
  "really",
  "very",
  "so",
  "currently",
  "still",
  "already",
  "done",
  "tired",
  "busy",
  "free",
  "confused",
  "interested",
  "planning",
  "thinking",
  "going",
  "able",
  "unable",
  "your",
  "having",
  "getting",
  "making",
  "doing",
  "feeling",
  "backend",
  "frontend",
  "engineer",
  "developer",
  "student",
]);

function cleanCapturedClause(raw: string): string {
  return raw
    .split(/[,.;!?]|\b(?:and\s+(?:i|my)|but\s+i|because)\b/i)[0]
    .replace(/\s+/g, " ")
    .trim();
}

function isLikelyPersonNameCandidate(candidate: string): boolean {
  if (candidate.length < 2 || candidate.length > 40) return false;
  if (INVALID_FACT_VALUE_RE.test(candidate) || /\d/.test(candidate)) return false;

  const words = candidate.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 3) return false;

  for (const word of words) {
    const lower = word.toLowerCase().replace(/[.'-]/g, "");
    if (!lower || NON_NAME_SELF_WORDS.has(lower)) return false;
    if (/(?:ing|ed|ly|tion|ment|ness)$/i.test(lower) && lower.length > 4) {
      return false;
    }
  }
  return true;
}

/**
 * Extracts deterministic Tier-0 user identity/preference facts from declarative user sentences.
 * Runs in <0.1ms on write-path with zero LLM overhead and ignores questions/negations.
 */
export function extractUserFactsFromText(text: string): ExtractedUserFact[] {
  if (!text || !text.trim()) return [];

  const facts: Map<string, string> = new Map();
  const sentences = text.split(/(?<=[.!?\n])\s+|\n+/);

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence || sentence.endsWith("?") || QUESTION_PREFIX_RE.test(sentence)) {
      continue;
    }

    // 1. User's Name — explicit forms first, then safe conversational "I'm <Name>" / "Hi, I'm <Name>"
    const explicitNameMatch =
      sentence.match(/\b(?:my name is|call me|i am called)\s+([A-Za-z][A-Za-z\s.'-]{1,40})/i) ||
      sentence.match(/\b(?:mera naam|mara naam)\s+([A-Za-z][A-Za-z\s.'-]{1,40}?)(?:\s+hai\b|[.,;!]|$)/i) ||
      sentence.match(/\b(?:me llamo|je m'appelle)\s+([A-Za-z][A-Za-z\s.'-]{1,40})/i);

    let capturedName: string | null = null;
    if (explicitNameMatch?.[1]) {
      const cleanedName = cleanCapturedClause(explicitNameMatch[1]);
      if (
        cleanedName.length >= 2 &&
        cleanedName.length <= 40 &&
        !INVALID_FACT_VALUE_RE.test(cleanedName) &&
        !/\d/.test(cleanedName) &&
        cleanedName.split(/\s+/).length <= 4
      ) {
        capturedName = cleanedName;
      }
    }

    if (!capturedName) {
      const selfIntroRe =
        /(?:^|[,;!\s])(?:hi|hello|hey)?[\s,!]*\b(?:i'm|i am)\s+([A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){0,2})(?=\s*[,.;!?]|\s+(?:and|from|in|who)\b|$)/gi;
      let match: RegExpExecArray | null;
      while ((match = selfIntroRe.exec(sentence)) !== null) {
        const candidate = match[1]?.replace(/\s+/g, " ").trim() ?? "";
        if (isLikelyPersonNameCandidate(candidate)) {
          capturedName = candidate;
          break;
        }
      }
    }

    if (capturedName) {
      facts.set("name", capturedName);
    }

    // 2. Role / Profession ("I am a CS student", "I work as a backend developer")
    const roleMatch = sentence.match(
      /\b(?:i am|i'm|i work as)\s+(?:a|an)\s+([A-Za-z][A-Za-z0-9\s-]{2,40})/i
    );
    if (roleMatch?.[1]) {
      const cleanedRole = cleanCapturedClause(roleMatch[1]);
      if (
        cleanedRole.length >= 3 &&
        cleanedRole.length <= 40 &&
        !INVALID_FACT_VALUE_RE.test(cleanedRole) &&
        !/^(?:bit|little|lot|user|person|human|fan|beginner|friend)\b/i.test(cleanedRole)
      ) {
        facts.set("role", cleanedRole);
      }
    }

    // 3. Location ("I live in Hyderabad", "I am based in Bangalore")
    const locationMatch = sentence.match(
      /\b(?:i live in|i am from|i'm from|i stay in|i am based in|i'm based in)\s+([A-Za-z][A-Za-z\s,'-]{2,40})/i
    );
    if (locationMatch?.[1]) {
      const cleanedLocation = cleanCapturedClause(locationMatch[1]);
      if (
        cleanedLocation.length >= 2 &&
        cleanedLocation.length <= 40 &&
        !INVALID_FACT_VALUE_RE.test(cleanedLocation)
      ) {
        facts.set("location", cleanedLocation);
      }
    }

    // 4. Durable Technical / Stack Preference ("I prefer TypeScript", "I always use Postgres")
    const prefMatch = sentence.match(
      /\b(?:i prefer|my preferred stack is|i always use)\s+([A-Za-z0-9][A-Za-z0-9\s.+/#-]{1,45})/i
    );
    if (prefMatch?.[1]) {
      const cleanedPref = cleanCapturedClause(prefMatch[1]);
      if (
        cleanedPref.length >= 2 &&
        cleanedPref.length <= 45 &&
        !INVALID_FACT_VALUE_RE.test(cleanedPref)
      ) {
        facts.set("preference", cleanedPref);
      }
    }
  }

  return Array.from(facts.entries()).map(([factKey, factValue]) => ({
    factKey,
    factValue,
  }));
}
