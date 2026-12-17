import { filterFaqsForRole } from './authorization.service.js';
import { getStore } from './data.service.js';

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'am', 'was', 'were', 'be', 'been',
  'do', 'does', 'did', 'how', 'what', 'when', 'where', 'why', 'who',
  'which', 'can', 'could', 'would', 'should', 'will', 'i', 'my', 'me',
  'we', 'our', 'you', 'your', 'they', 'their', 'it', 'its', 'to', 'of',
  'in', 'for', 'on', 'at', 'by', 'with', 'from', 'and', 'or', 'if',
  'there', 'any', 'about', 'get', 'got',
]);

function normalizeText(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stemToken(token) {
  if (token.length > 4 && token.endsWith('ing')) return token.slice(0, -3);
  if (token.length > 3 && token.endsWith('es')) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith('s')) return token.slice(0, -1);
  return token;
}

function tokenize(text) {
  const norm = normalizeText(text);
  if (!norm) return [];
  return norm.split(' ').filter(Boolean);
}

/**
 * Deterministic FAQ search scoped to caller role.
 * Ranks exact/token matches and breaks ties by updated_at descending
 * so newer policy entries outrank superseded ones.
 */
export function searchFaqsForCaller(query, role, limit = 5) {
  const store = getStore();
  const visibleFaqs = filterFaqsForRole(store.faqs, role);

  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) return [];

  const allTokens = tokenize(query);
  const meaningfulTokens = allTokens.filter((t) => !STOPWORDS.has(t));
  const queryTokens = meaningfulTokens.length > 0 ? meaningfulTokens : allTokens;
  const uniqueQueryTokens = [...new Set(queryTokens)];

  const scored = [];

  // Identify the latest updated_at per normalized question so current policies always outrank superseded duplicates
  const latestUpdatedByQuestion = new Map();
  for (const faq of visibleFaqs) {
    const qNorm = normalizeText(faq.question);
    const prev = latestUpdatedByQuestion.get(qNorm);
    if (!prev || faq.updated_at > prev) {
      latestUpdatedByQuestion.set(qNorm, faq.updated_at);
    }
  }

  for (const faq of visibleFaqs) {
    const qNorm = normalizeText(faq.question);
    const aNorm = normalizeText(faq.answer);
    const cNorm = normalizeText(faq.category ?? '');

    const qTokens = new Set(tokenize(faq.question));
    const qStems = new Set([...qTokens].map(stemToken));
    const aTokens = new Set(tokenize(faq.answer));
    const aStems = new Set([...aTokens].map(stemToken));
    const cTokens = new Set(tokenize(faq.category ?? ''));
    const cStems = new Set([...cTokens].map(stemToken));

    let score = 0;
    let matchedCount = 0;

    if (qNorm.includes(normalizedQuery)) {
      score += 50;
    } else if (aNorm.includes(normalizedQuery)) {
      score += 25;
    }

    for (const token of uniqueQueryTokens) {
      const stem = stemToken(token);
      let matchedThisToken = false;

      if (qTokens.has(token)) {
        score += 12;
        matchedThisToken = true;
      } else if (qStems.has(stem)) {
        score += 8;
        matchedThisToken = true;
      }

      if (aTokens.has(token)) {
        score += 6;
        matchedThisToken = true;
      } else if (aStems.has(stem)) {
        score += 4;
        matchedThisToken = true;
      }

      if (cTokens.has(token) || cStems.has(stem)) {
        score += 4;
        matchedThisToken = true;
      }

      if (matchedThisToken) {
        matchedCount += 1;
      }
    }

    if (matchedCount === 0) continue;

    // Require at least half of meaningful tokens to match when query has >= 3 meaningful tokens,
    // or all tokens when 1-2 meaningful tokens unless phrase matched, to avoid noisy weak hits.
    const coverage = matchedCount / uniqueQueryTokens.length;
    if (coverage === 1) {
      score += 20;
    } else {
      score += Math.round(coverage * 10);
    }

    // Filter out weak single-word hits on multi-concept queries when score is very low
    if (uniqueQueryTokens.length >= 3 && matchedCount < 2 && !qNorm.includes(normalizedQuery)) {
      continue;
    }

    if (latestUpdatedByQuestion.get(qNorm) === faq.updated_at) {
      score += 30;
    }

    scored.push({ faq, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.faq.updated_at.localeCompare(a.faq.updated_at);
  });

  return scored.slice(0, limit).map(({ faq }) => ({
    faq_id: faq.faq_id,
    question: faq.question,
    answer: faq.answer,
    updated_at: faq.updated_at,
  }));
}
