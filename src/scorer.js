/*
 * LinkedIn Signal Filter: scoring engine (v2).
 *
 * Every rule is either
 *   STRONG: almost never appears in a post worth reading
 *           ("comment PROMPTS and I'll send it", "unpopular opinion", "lol",
 *           "nobody teaches you this", a 😆-dominated post), or
 *   WEAK:   only suspicious in combination (one sentence per line, a hashtag
 *           wall, "I once...", ending on a question).
 *
 * A post is filtered when its signals reach the strictness level:
 *   strict    1 strong, or 2 weak
 *   balanced  1 strong (unless the post has real substance, then 1 strong
 *             + 1 weak), 2 strong, or 3 weak
 *   lenient   2 strong, or 1 strong + 2 weak
 *
 * What protects a post:
 *   - a job opening, career news, a link to a primary source, or a boosted
 *     keyword: kept unless it has 2+ strong signals
 *   - real substance (figures, technical or legal detail): cancels one weak
 *
 * Plain function, no DOM. Loaded as a script (globalThis.LSFScorer) and as a
 * CommonJS module for the Node tests.
 */
(function (root) {
  'use strict';

  const S = 'strong';
  const W = 'weak';

  // [pattern, tier]. Patterns run on normalized lower-case text.
  const RULES = {
    'AI-style phrasing': [
      [/\bin today'?s (fast[- ]paced|ever[- ]changing|rapidly evolving|competitive) (world|landscape|market|environment)\b/, S],
      [/\bin (an|the) (ever[- ]evolving|rapidly (changing|evolving)) (world|landscape)\b/, S],
      [/\blet that sink in\b/, S],
      [/\b(read that again|i'?ll say it again)\b/, S],
      [/\bit'?s (not|never) (just |only |about )?[^.?!\n]{1,50}[,.;:—–-]+\s*(it'?s|it is)\b/, S],
      [/\bdelv(e|es|ing) (into|deeper)\b/, W],
      [/\bnavigat(e|ing) the (complexities|intricacies)\b/, W],
      [/\bharness(ing)? the power of\b/, W],
      [/\b(tapestry|a testament to|a beacon of)\b/, W],
      [/\b(game[- ]changer|paradigm shift|unlock (your|the) (full )?potential)\b/, W],
      [/\bhere'?s the (thing|kicker|secret|catch)\b/, W],
      [/\b(no fluff|no jargon)\b/, W],
      [/\b(the result\?|the outcome\?|the lesson\?|the best part\?)/, W],
      [/\bmost people (don'?t|won'?t|never)\b/, W],
    ],
    'Engagement bait': [
      [/\bcomment ["'“‘]?[a-z0-9]{2,15}["'”’]?( below)? (and|&) (i'?ll|i will|we'?ll)\b/, S],
      [/\b(drop|comment|type) (a |an )?["'“]?(yes|me|\S{1,3}|\p{Extended_Pictographic})["'”]?( below| in the comments)\b/u, S],
      [/♻️?\s*(repost|share)/, S],
      [/\b(repost|reshare) (this )?(to|if|so) (help|your network|someone)/, S],
      [/\bfollow (me|@?[a-z]+ [a-z]+) for (more|daily)\b/, S],
      [/\blike (this post )?if you\b/, S],
      [/\b(tag|mention) (someone|a friend|a colleague) who\b/, S],
      [/(^|\n)\s*(agree|thoughts|am i wrong)\s*\?+\s*$/m, S],
      [/\bdm me ["'“][a-z]+["'”]/, S],
      // lead magnets: "An Ultimate PDF Guide" + a wall of hashtags
      [/\b((the )?(ultimate|comprehensive|complete|free) (pdf )?(guide|handbook|cheat ?sheet|playbook)|pdf guide)\b/, S],
      [/\b(link|details) in (the )?(comments|first comment)\b/, W],
      [/\bsave (this|it) for later\b/, W],
    ],
    'Attention farming': [
      [/\bunpopular opinion\b/, S],
      [/\b(nobody|no one) (is )?talk(s|ing) about (this|it)\b/, S],
      [/\bi (got|was) (fired|laid off|rejected)[^.\n]{0,80}\.?\s*(here'?s|and (it|that) was|best thing)/, S],
      [/\b(this|it) (changed|will change) (my|your) life\b/, S],
      [/\bmy (\d+|three|four|five|six|seven|eight|nine|ten)[- ](year|month)[- ]old (son|daughter|kid)\b/, S],
      [/\b(crying|cried|tears) (in|at|after) (the|my) (interview|office|car)\b/, S],
      [/\bif you'?re (not|still) [^.\n]{1,40}, you'?re (already )?(behind|losing|missing)\b/, S],
      [/\b(controversial|hot) take\b/, W],
      [/\b(i'?m|i am) (so )?(thrilled and humbled|humbled and honou?red|beyond excited|over the moon)\b/, W],
      [/\b(\d+|five|seven|ten) (lessons|habits|truths|rules) (i|that|for)\b/, W],
      [/\b(grateful|blessed) for (this|the) journey\b/, W],
    ],
    'LinkedIn lesson story': [
      [/\bi know this (will|might|may) (annoy|upset|trigger|offend|ruffle)/, S],
      [/\b(nobody|no one) (teaches|tells|taught|told) you (this|that)\b/, S],
      [/\b(help me think (this|it) through|am i (being )?(too )?(judgm?e?ntal|old[- ]fashioned|the only one))\b/, S],
      [/\b(during|in) my (time|years|days|first (week|year|job)) (at|with) [a-z]/, W],
      [/(^|\n)\s*(at|back at|when i (was|worked) at|while at) [a-z&.\- ]{2,25}, i (once|was|had|learned)\b/, W],
      [/\bi (once|still remember|will never forget|'ll never forget)\b/, W],
      [/\bone (small|simple|tiny|underrated) (thing|habit|lesson|question|trick)\b/, W],
      [/\bbut think about it\b/, W],
      [/\bnot because [^.\n]{1,50}[.,]\s*(but )?because\b/, W],
      [/\b(i cringed|it hit me|that'?s when (it|i) (hit|realized))\b/, W],
      [/\b(moral of the story|the lesson (here|is)\b|lesson learned)\b/, W],
    ],
    'Personal story': [
      // story-hook openers are handled in score(); these are mid-post tells
      [/\bi woke up to [\d,.]+k? (followers|views|messages|dms|comments)\b/, S],
      [/\bknowing (absolutely )?(nobody|no one)\b/, S],
      [/\bhere'?s what (happened|i learned|it taught me)\b/, S],
      [/\b(and )?that'?s when (everything changed|it clicked)\b/, S],
    ],
    'Trying to be funny': [
      [/\b(lol|lmao|lmfao|rofl|haha(ha)*)\b/, S],
      [/(^|\n)\s*(nobody|no one)\s*:/, S],
      [/(^|\n)\s*pov\s*:/, S],
      [/\bbe like\s*:|\b(me|recruiters?|hr|my boss|my manager)\b[^\n]{0,50}\bbe like\b/, S],
      [/\btell me you'?re [^\n]{1,40} without telling me\b/, S],
      [/\b(that|the) moment when\b/, W],
      [/\bplot twist\b/, W],
      [/\b(who can relate|can relate|relatable)\b/, W],
      [/\b(who else|anyone else)\b[^\n?]{0,50}\?/, W],
      [/\b(i'?ll see myself out|pun intended|dad joke|just kidding)\b/, W],
      [/\b(monday|friday) (mood|vibes)\b/, W],
      [/\*(insert|sigh|cries|laughs|chuckles|screams)[^*\n]{0,30}\*/, W],
    ],
  };

  // Category on/off switch in the popup -> rule groups it controls.
  const CATEGORY_OF = {
    'AI-style phrasing': 'aiSlop',
    'Engagement bait': 'engagementBait',
    'Attention farming': 'attentionFarming',
    'LinkedIn lesson story': 'attentionFarming',
    'Personal story': 'story',
    'Trying to be funny': 'humor',
    'Slop formatting': 'formatting',
  };

  const DIALOGUE_LINE = /^(me|my \w+|recruiter|interviewer|hr|boss|manager|ceo|client|candidate|intern|chatgpt|everyone|nobody|linkedin|also me)\s*:/i;
  const LAUGH_EMOJI = /[\u{1F602}\u{1F923}\u{1F606}\u{1F605}\u{1F639}\u{1F480}\u{1F62D}\u{1F92A}\u{1F921}]/gu;
  const FANCY_TEXT = /[\u{1D400}-\u{1D7FF}]/gu; // 𝗯𝗼𝗹𝗱 / 𝘪𝘵𝘢𝘭𝘪𝘤 "fonts"
  const LEADING_EMOJI = /^\s*(\p{Extended_Pictographic}|[→➡➔➜▶►✔✓✅❌▪⭐]|\d️?⃣)/u;
  const EMOJI = /\p{Extended_Pictographic}/gu;

  // Value
  const PRIMARY_SOURCE = /(github\.com|gitlab\.com|arxiv\.org|doi\.org|\.pdf\b|ssrn\.com|nber\.org|huggingface\.co|\.gov\b|bis\.org|imf\.org|europa\.eu|oecd\.org|worldbank\.org|bankofengland\.co\.uk|snb\.ch|finma\.ch|admin\.ch|fred\.stlouisfed\.org)/;
  const HIRING = [
    /\b(we'?re|we are|i'?m|i am|team is) (hiring|recruiting)\b/,
    /\b(we'?re|we are) looking for (a|an|our)\b/,
    /\b(open (role|position)s?|job opening|now hiring|apply (here|now|via|through|at)|link to apply)\b/,
    /\bjoin (our|my) team\b/,
    /#hiring\b/,
  ];
  const FIGURE = /(\d[\d,.]*\s?(%|percent|bps|bn|billion|million|m\b|k\b|ms\b|gb\b|tb\b|usd|eur|chf|aed|\$|€|£)|[$€£]\s?\d|\b\d+\s?(days?|weeks?|months?)\b(?! ago)|\b(19|20)\d\d\b)/g;
  const TECHNICAL = /(`[^`\n]+`|\b(api|sql|latency|regression|dataset|benchmark|methodology|sample size|backtest|ebitda|irr|dcf|cagr|basis points|yield curve|default rates?|leveraged loans?|covenants?|issuance|spreads?|duration|treasuries|inflation|q[1-4]|year[- ]over[- ]year|yoy|aum|drawdown|valuation|article \d+|decree(-law)?|directive|regulation|statute|case law|ruling|jurisdiction|compliance|tax(ation)?|ifrs|gaap|basel|mifid)\b)/gi;

  // Career news: promotions, new jobs, awards, leaving a company.
  const CAREER_NEWS = /\b((i'?m|i am) (so )?(happy|pleased|excited|delighted|proud|honou?red|thrilled) to (share|announce|be (a )?part of|join|have)|starting a new (position|role|job)|i'?ve been promoted|been promoted to|new (role|position|chapter) (as|at)|my last (day|official day) at|after (\w+ )?(incredible|amazing|wonderful|great) years|(received|won) (the|an|a) (award|prize)|i (have )?(joined|am joining|accepted an offer))\b/;

  // A short personal-narrative first line: "He came to Dubai knowing
  // nobody." "It started with a pair of car keys." "For years I thought..."
  const STORY_OPENER = /^(i|i'?ve|i'?d|he|she|my|it (all )?started|for (years|\d+ years|a long time|most of my)|(\d+|two|three|four|five|ten) (years|months|weeks|days) ago|last (week|month|year|night)|yesterday|this morning|a (few|couple of) (years|months|weeks) ago|when i|years ago|meet \w+)\b/;

  // s = strong signals, w = weak signals, soft = the post has real substance
  const LEVELS = {
    strict: (s, w) => s >= 1 || w >= 2,
    balanced: (s, w, soft) => s >= 2 || (s >= 1 && (w >= 1 || !soft)) || w >= 3,
    lenient: (s, w) => s >= 2 || (s >= 1 && w >= 2),
  };

  const DEFAULTS = {
    strictness: 'balanced',
    categories: { aiSlop: true, engagementBait: true, attentionFarming: true, story: true, humor: true, formatting: true },
    keepHiring: true,
    keepCareerNews: true,
    mutedKeywords: [],
    boostedKeywords: [],
  };

  function normalize(text) {
    return String(text || '')
      .normalize('NFKC') // 𝗳𝗮𝗻𝗰𝘆 letters -> plain letters
      .replace(/[‘’ʼ]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/ /g, ' ')
      .replace(/\r/g, '')
      .replace(/(…|\.\.\.)\s*(see more|more)\s*$/i, '') // LinkedIn's truncation
      .trim();
  }

  function count(re, s) {
    const m = s.match(re);
    return m ? m.length : 0;
  }

  function snippet(s) {
    s = s.replace(/\s+/g, ' ').trim();
    return s.length > 48 ? s.slice(0, 45) + '...' : s;
  }

  /*
   * meta (optional, read from the page):
   *   reactions:    reaction types on the post, most common first (['funny', 'like'])
   *   socialAction: why a connection's activity put it in your feed ('funny', 'like', 'comment', 'repost')
   *   hasMedia:     the post carries an image or video
   */
  function score(rawText, opts, meta) {
    meta = meta || {};
    const o = Object.assign({}, DEFAULTS, opts || {});
    o.categories = Object.assign({}, DEFAULTS.categories, (opts && opts.categories) || {});
    // v1 settings used a numeric threshold
    if (!opts || !opts.strictness) {
      if (opts && typeof opts.threshold === 'number') o.strictness = opts.threshold <= 2.5 ? 'strict' : opts.threshold <= 5 ? 'balanced' : 'lenient';
    }
    const on = (group) => o.categories[CATEGORY_OF[group]] !== false;

    const raw = String(rawText || '');
    const text = normalize(raw);
    const lower = text.toLowerCase();
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const wordCount = lower.split(/\s+/).filter(Boolean).length;
    const reasons = [];
    const add = (kind, tier, label, detail) => reasons.push({ kind, tier, label, detail: detail || '' });

    // ---- phrase rules ---------------------------------------------------
    for (const [group, rules] of Object.entries(RULES)) {
      if (!on(group)) continue;
      for (const [re, tier] of rules) {
        const m = lower.match(re);
        if (m) add('slop', tier, group, snippet(m[0]));
      }
    }

    // ---- personal story opener ---------------------------------------------
    if (on('Personal story') && wordCount >= 20 && lines.length) {
      // first sentence of the post
      const first = lines[0].replace(/^[\p{Extended_Pictographic}\s‍️]+/u, '').split(/(?<=[.!?…])\s+/)[0];
      const fl = first.toLowerCase();
      if (first.split(/\s+/).length <= 25 && STORY_OPENER.test(fl) && !CAREER_NEWS.test(fl)) {
        add('slop', S, 'Personal story', snippet(first));
      }
    }

    // ---- humor from the page and from emoji -------------------------------
    if (on('Trying to be funny')) {
      const H = 'Trying to be funny';
      const laughs = count(LAUGH_EMOJI, text);
      if (laughs >= 2) add('slop', S, H, `${laughs} laughing emoji`);
      else if (laughs === 1) add('slop', W, H, 'laughing emoji');

      const dialogue = lines.filter((l) => DIALOGUE_LINE.test(l) && l.split(/\s+/).length <= 20).length;
      if (dialogue >= 2) add('slop', S, H, `${dialogue}-line meme dialogue`);

      const reactions = meta.reactions || [];
      if (reactions[0] === 'funny') add('slop', S, H, 'most reactions are \u{1F606} funny');
      else if (reactions.includes('funny')) add('slop', W, H, 'gets \u{1F606} funny reactions');

      if (meta.socialAction === 'funny') add('slop', S, H, 'shown because someone found it funny');
    }

    // ---- formatting (each counts once) -------------------------------------
    if (on('Slop formatting')) {
      const F = 'Slop formatting';
      if (count(FANCY_TEXT, raw) >= 5) add('slop', W, F, 'fake bold text');

      if (lines.length >= 8) {
        const single = lines.filter((l) => (l.match(/[.!?](\s|$)/g) || []).length <= 1).length / lines.length;
        const avgWords = lines.reduce((a, l) => a + l.split(/\s+/).length, 0) / lines.length;
        if (single >= 0.85 || avgWords < 8) add('slop', W, F, `one sentence per line (${lines.length} lines)`);
      }

      const emojiLines = lines.filter((l) => LEADING_EMOJI.test(l)).length;
      const emojis = count(EMOJI, text);
      if (emojiLines >= 3) add('slop', W, F, `${emojiLines} emoji bullets`);
      else if (emojis >= 8 && emojis / Math.max(wordCount, 1) > 0.04) add('slop', W, F, `${emojis} emoji`);

      const hashtags = count(/(^|\s)#[\p{L}\d_]+/gu, text);
      if (hashtags >= 5) add('slop', W, F, `${hashtags} hashtags`);
    }

    if (on('Engagement bait')) {
      const last = lines.filter((l) => !/^#/.test(l)).slice(-1)[0] || '';
      if (lines.length >= 4 && /\?\s*$/.test(last) && last.split(/\s+/).length <= 25) {
        add('slop', W, 'Engagement bait', 'ends by asking for comments');
      }
    }

    // ---- value ------------------------------------------------------------
    if (PRIMARY_SOURCE.test(lower)) add('value', 'hard', 'Links a primary source');
    if (o.keepHiring && HIRING.some((re) => re.test(lower))) add('value', 'hard', 'Job opening');
    if (o.keepCareerNews && CAREER_NEWS.test(lower)) add('value', 'hard', 'Career news');
    const substance = count(FIGURE, lower) + count(TECHNICAL, text);
    if (substance >= 3) add('value', 'soft', 'Real substance', `${substance} figures or technical terms`);

    // ---- user lists -------------------------------------------------------
    const hit = (list) => (list || []).map((k) => String(k).trim().toLowerCase()).find((k) => k && lower.includes(k));
    const muted = hit(o.mutedKeywords);
    const boosted = hit(o.boostedKeywords);
    if (muted) add('slop', S, 'Muted keyword', muted);
    if (boosted) add('value', 'hard', 'Boosted keyword', boosted);

    // ---- decision ---------------------------------------------------------
    let strong = reasons.filter((r) => r.kind === 'slop' && r.tier === S).length;
    let weak = reasons.filter((r) => r.kind === 'slop' && r.tier === W).length;
    const hard = reasons.some((r) => r.kind === 'value' && r.tier === 'hard');
    const soft = reasons.some((r) => r.kind === 'value' && r.tier === 'soft');
    if (soft) weak = Math.max(0, weak - 1);

    let verdict;
    if (muted) verdict = 'slop';
    else if (boosted) verdict = 'value';
    else if (hard && strong < 2) verdict = 'value';
    else if ((LEVELS[o.strictness] || LEVELS.balanced)(strong, weak, soft)) verdict = 'slop';
    else if ((hard || soft) && strong === 0 && weak === 0) verdict = 'value';
    else verdict = 'keep';

    return { verdict, strong, weak, reasons, wordCount, strictness: o.strictness };
  }

  // Short human summary: the distinct slop labels, strongest first.
  function summarize(result) {
    const labels = [];
    const sorted = result.reasons.filter((r) => r.kind === 'slop').sort((a, b) => (a.tier === b.tier ? 0 : a.tier === S ? -1 : 1));
    for (const r of sorted) if (!labels.includes(r.label)) labels.push(r.label);
    return labels.slice(0, 3).join(' · ') || 'Low signal';
  }

  function explain(result) {
    return result.reasons
      .map((r) => (r.kind === 'slop' ? (r.tier === S ? 'STRONG  ' : 'weak    ') : 'keeps   ') + r.label + (r.detail ? ': ' + r.detail : ''))
      .join('\n');
  }

  // ---- comments -------------------------------------------------------------
  // Low-effort comments: generic praise, emoji-only, one-word agreement.
  const LOW_EFFORT_COMMENT = /^(great|good|nice|amazing|awesome|excellent|insightful|interesting|powerful|brilliant|fantastic|wonderful|valuable|helpful|inspiring|so true|very true|true|well said|well put|spot on|100%?|agreed?|absolutely|exactly|this|love this|love it|thanks for sharing|thank you for sharing|congrat(s|ulations)|well deserved|so proud|bravo|wow|yes|indeed|couldn'?t agree more|totally agree|great (post|share|insights?|points?|read|article|perspective|work|job|news)|very (insightful|interesting|helpful|informative|well said)|such (an? )?(great|important|valuable) (post|point|reminder|insights?)|important (point|reminder)|great reminder)\b[^?]{0,60}$/i;

  function isLowEffortComment(rawText) {
    const t = normalize(rawText).replace(/@\S+(\s\S+)?/g, '').trim();
    if (!t) return true;
    const words = t.split(/\s+/).filter(Boolean);
    if (!t.replace(/[\p{Extended_Pictographic}\p{P}\s‍️]/gu, '')) return true; // emoji / punctuation only
    if (words.length > 14) return false;
    return LOW_EFFORT_COMMENT.test(t);
  }

  const api = { score, summarize, explain, normalize, isLowEffortComment, DEFAULTS, LEVELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.LSFScorer = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
