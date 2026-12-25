// Questions about a word or about how drawings work, for /search/: "what is a preference point" is answered with the
// Learn, Glossary and draw pages, not with hunts that have "point" in their name. No DOM, no guessing: a question whose
// word is in neither list below is read as a hunt search. Tests: tests/search-words.test.mjs.

/** The word as the glossary's own index is keyed (src/rules-pages.mjs termKey). */
export const wordKey = (t) => String(t || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const LEARN = (hash, text) => [`/learn/#${hash}`, text];
// [what people type, title, the pages that explain it, glossary words to look for]
const TOPICS = [
  [/^(?:pref(?:erence)?|priority) (?:points?|pts?)(?: systems?| draws?)?$/, 'Preference points', [LEARN('systems', 'Learn: the ways a state can draw tags')], ['preference point', 'preference points']],
  [/^bonus (?:points?|pts?)(?: systems?)?$/, 'Bonus points', [LEARN('entries', 'Learn: how many entries your points buy'), ['/draw-systems/#bonus', 'What a bonus point buys you']], ['bonus point']],
  [/^(?:hunting |draw )?(?:points?|pts?|points? systems?)$/, 'Points', [LEARN('systems', 'Learn: the ways a state can draw tags')], ['points', 'preference point', 'bonus point']],
  [/^(?:the )?(?:(?:tag|hunt|hunting|big game|state|controlled hunt) )*(?:draws?|drawings?|lotter(?:y|ies)|draw systems?|draw process|drawing systems?)$/, 'How drawings work', [LEARN('systems', 'Learn: the ways a state can draw tags')], ['drawing', 'draw only']],
  [/^(?:(?:draw|drawing) )?odds$|^draw(?:ing)? chances?$/, 'Draw odds', [['/draw-odds/', 'Draw Odds: what drew last time'], LEARN('systems', 'Learn: the ways a state can draw tags')], []],
  [/^(?:otc|over the counter)(?: tags?| hunts?| licenses?)?$/, 'Over the counter (OTC)', [], ['over the counter', 'otc', 'over the counter otc']],
  [/^(?:party|group)(?: hunting| applications?| draws?)?$/, 'Applying as a group', [['/draw-systems/', 'Each state’s group rules']], ['party', 'party application']],
];

/** Typed on their own these are a search as well ("otc", "draw odds"), so the hunts stay under the answer. */
const ALSO_HUNTS = new Set(['Over the counter (OTC)', 'Draw odds']);

const LEAD = /^(?:please |hey |so |can you |could you |tell me |explain |do you know )*(?:what|whats|what is|define|definition|meaning|explain|how|why|tell me about)\b/;
const SHAPES = [
  /^(?:what|wat) (?:is|are|was) (?:an? |the )?(.+?)$/, /^whats (?:an? |the )?(.+?)$/,
  /^what (?:does|do) (?:an? |the )?(.+?) (?:mean|stand for|do)$/, /^(?:define|explain|definition of|meaning of|tell me about) (?:an? |the )?(.+?)$/,
  /^(?:the )?(.+?) (?:meaning|definition|explained|glossary)$/,
  /^how (?:do|does|are|is|can|did) (?:an? |the )?(.+?) (?:work|works|worked|used|run|done|calculated|figured|decided)$/,
  /^how (?:do|can|does|should) (?:i|you|we|one|someone|people|a hunter|hunters) (?:get|earn|build|buy|use|gain|collect) (?:an? |some |more |my )?(.+?)$/,
];

/**
 * { title, links: [[href, text]], word, only: show the answer without hunts } when the typed words ask about a term, else null. `states` = Map(name in lower
 * case → { slug, name }) of the covered states ("in Colorado" puts that state's page first), `terms` = the glossary's
 * own index { key: [letter, anchor] } (/data/glossary-terms.json), or null while it is not loaded.
 */
export function answerFor(q, { states = new Map(), terms = null } = {}) {
  let t = wordKey(String(q || '').replace(/what['’]s/gi, 'whats')).replace(/^(?:please |hey |so |can you |could you |do you know )+/, '').replace(/^tell me (?!about)/, '');
  let state = null;
  const at = /^(.*?) ?\b(?:in|for|of) (?:the state of )?([a-z ]+)$/.exec(t);
  if (at && states.has(at[2])) { state = states.get(at[2]); t = at[1].trim(); }
  if (!state) for (const [name, s] of states) if (t.includes(` ${name} `)) { state = s; t = t.replace(` ${name} `, ' '); break; }
  const lead = LEAD.test(t) || / (?:meaning|definition|explained|glossary)$/.test(t);
  let word = null;
  for (const re of SHAPES) { const m = re.exec(t); if (m) { word = m[1]; break; } }
  const topic = TOPICS.find(([re]) => (word && re.test(word)) || (!lead && re.test(t) && !/^(?:points?|pts?|draws?|drawings?)$/.test(t)));
  if (!word && !topic) return null;
  const gloss = (keys) => { const k = terms && keys.find((x) => terms[x]); return k ? [[`/glossary/${terms[k][0]}/#${terms[k][1]}`, 'Glossary: each state’s own definition']] : []; };
  const own = state ? [[`/draw-systems/${state.slug}/`, `How ${state.name}’s drawings work`], ...(state.slug === 'oregon' ? [['/oregon/guide/words/', 'Oregon: words you will see']] : [[`/${state.slug}/glossary/`, `${state.name}’s own words`]])] : [];
  if (topic) {
    const [, title, links, keys] = topic;
    const all = [...own, ...links, ...gloss(keys), ...(own.length ? [] : [['/draw-systems/', 'How each state draws its tags']])];
    return { title, word: word || t, only: lead || !ALSO_HUNTS.has(title), links: all.filter(([h], i) => all.findIndex(([x]) => x === h) === i) };
  }
  if (!lead || !terms) return null;
  const forms = [word, word.replace(/s$/, ''), word.replace(/ies$/, 'y'), `${word}s`];
  const [hit] = gloss(forms);
  return hit ? { title: word.replace(/^./, (c) => c.toUpperCase()), word, only: true, links: [hit, ...own, ['/glossary/', 'Every hunting word, A to Z']] } : null;
}
/** True when the words are shaped like a question about a word, so the glossary index is worth loading. */
export const maybeQuestion = (q) => { const t = wordKey(String(q || '').replace(/what['’]s/gi, 'whats')); return LEAD.test(t) || / (?:meaning|definition|explained)$/.test(t) || TOPICS.some(([re]) => re.test(t)); };
