/*
 * LinkedIn Signal Filter: content script.
 * Finds feed posts, scores them with LSFScorer, collapses / hides / dims the
 * junk, hides muted people's comments and empty comments, and counts who
 * comments and reacts so the popup can list frequent commenters.
 * Everything runs locally; nothing leaves the page.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Selectors. LinkedIn changes its markup often; the first entry of each list
  // matches the current (2026) feed, the rest the older one.
  // ---------------------------------------------------------------------------
  const POST_SELECTOR = [
    '[data-testid="mainFeed"] [role="listitem"][componentkey]',
    'div.feed-shared-update-v2',
    'div[data-urn^="urn:li:activity"]',
    'div[data-urn^="urn:li:aggregate"]',
    'div[data-id^="urn:li:activity"]',
    '[data-view-name="feed-full-update"]',
  ].join(',');

  const TEXT_SELECTOR = [
    '[data-testid="expandable-text-box"]',
    '.update-components-text',
    '.feed-shared-update-v2__description',
    '.feed-shared-inline-show-more-text',
  ].join(',');

  const AUTHOR_SELECTOR = [
    '.update-components-actor__title span[aria-hidden="true"]',
    '.update-components-actor__name span[aria-hidden="true"]',
  ].join(',');

  const LIKE_BUTTON = 'button[aria-label^="Reaction button state"]';
  // Each comment has a "View more options for Jane Doe's comment" button.
  const COMMENT_OPTIONS = 'button[aria-label^="View more options for "]';

  const SOCIAL_HEADER_SELECTOR = '.update-components-header, .update-components-header__text-view';
  // "Jane Doe likes this", "Jane and 3 others like this", "Jane commented",
  // "Jane finds this funny", "Jane reposted this"
  const SOCIAL_LINE_RE = /^(.{1,120}?)\s(likes? this|loves? this|celebrates? this|supports? this|reacted to this|commented( on this)?|replied( to a comment)?|reposted( this)?|finds? this (insightful|funny)|(is|are) curious about this|found this funny|likes? a comment|reacted)\s*$/i;

  const MEDIA_SELECTOR = '.update-components-image, .update-components-linkedin-video, .update-components-document, video';

  let settings = LSFSettings.merge();
  let people = {};
  const state = new WeakMap(); // post element -> { text, author, flags, meta, sig, revealed, decision }
  const counted = new WeakSet();
  const tallied = new Set(); // `${postKey}|${name}|c|a` so each sighting counts once
  let stats = { date: today(), seen: 0, filtered: 0, commentsHidden: 0, byLabel: {} };

  function today() {
    return new Date().toISOString().slice(0, 10);
  }

  // ---------------------------------------------------------------------------
  // Reading a post
  // ---------------------------------------------------------------------------

  function findPosts(rootEl) {
    return [...rootEl.querySelectorAll(POST_SELECTOR)].filter((el) => !(el.parentElement && el.parentElement.closest(POST_SELECTOR)));
  }

  // The extension never inserts elements into LinkedIn's posts or touches
  // their classes: LinkedIn's React feed owns that DOM, and changing it can
  // stop the feed from loading more posts. It only sets its own data-lsf*
  // attributes; content.css draws the grey bar and the Signal tag from them.
  function isHiddenByUs(el) {
    const s = el.getAttribute('data-lsf');
    return s === 'collapsed' || s === 'hidden';
  }

  function precedes(a, b) {
    return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  }

  function postKey(el) {
    return el.getAttribute('componentkey') || el.getAttribute('data-urn') || el.getAttribute('data-id') || '';
  }

  function classifySocial(verb) {
    const l = verb.toLowerCase();
    if (/funny/.test(l)) return 'funny';
    if (/commented|replied/.test(l)) return 'comment';
    if (/reposted/.test(l)) return 'repost';
    return 'like';
  }

  const REACTION_TYPE = (sig) =>
    /entertainment|funny|laugh/.test(sig) ? 'funny'
      : /praise|celebrat/.test(sig) ? 'celebrate'
      : /appreciation|support/.test(sig) ? 'support'
      : /empathy|love/.test(sig) ? 'love'
      : /interest|insightful|curious/.test(sig) ? 'insightful'
      : /like/.test(sig) ? 'like'
      : null;

  function readReactions(el, firstComment) {
    const out = [];
    // <svg id="praise-consumption-ring-small">, most common first
    for (const svg of el.querySelectorAll('svg[id*="-consumption"]')) {
      if (firstComment && !precedes(svg, firstComment)) break;
      const t = REACTION_TYPE(svg.id.toLowerCase());
      if (t && !out.includes(t)) out.push(t);
    }
    if (out.length) return out;
    for (const img of el.querySelectorAll('img[data-test-reactions-icon-type], .social-details-social-counts img')) {
      const t = REACTION_TYPE([img.getAttribute('data-test-reactions-icon-type'), img.alt].join(' ').toLowerCase());
      if (t && !out.includes(t)) out.push(t);
    }
    return out;
  }

  function extract(el) {
    const firstComment = el.querySelector(COMMENT_OPTIONS);
    // The post's own text box comes before any comment.
    const bodyEl = [...el.querySelectorAll(TEXT_SELECTOR)].find((b) => !firstComment || precedes(b, firstComment)) || null;
    const text = bodyEl ? bodyEl.innerText || '' : '';

    // Header lines above the post text: author, headline, "Promoted",
    // "X likes this". Stopping at the body keeps "I got promoted" from
    // reading as an ad.
    const bodyStart = (text.split('\n').map((l) => l.trim()).find(Boolean) || '').slice(0, 40);
    const head = [];
    for (const l of (el.innerText || '').split('\n').map((x) => x.trim()).filter(Boolean)) {
      if (bodyStart && l.startsWith(bodyStart)) break;
      if (/^(feed post|signal)$/i.test(l)) continue;
      head.push(l);
      if (head.length >= 10) break;
    }
    const headerEl = el.querySelector(SOCIAL_HEADER_SELECTOR);
    const headerLines = headerEl ? headerEl.innerText.split('\n').map((l) => l.trim()).filter(Boolean) : head.slice(0, 2);
    let socialLine = null;
    let socialActor = '';
    for (const l of headerLines) {
      const m = l.match(SOCIAL_LINE_RE);
      if (m) {
        socialLine = m[2];
        socialActor = m[1].replace(/,? and \d+ others?$/i, '').trim();
        break;
      }
    }

    const hideBtn = el.querySelector('button[aria-label^="Hide post by "]');
    const authorEl = el.querySelector(AUTHOR_SELECTOR);
    const author = hideBtn
      ? hideBtn.getAttribute('aria-label').replace(/^Hide post by /, '').trim()
      : authorEl
        ? authorEl.textContent.trim()
        : head.find((l) => !SOCIAL_LINE_RE.test(l)) || '';

    // Carousels ("Recommended for you", "Jobs recommended for you") have
    // neither text nor a Like button and are left alone.
    const isPost = !!bodyEl || !!el.querySelector(LIKE_BUTTON) || !el.matches('[role="listitem"]');

    const hasMedia = !!el.querySelector(MEDIA_SELECTOR) || [...el.querySelectorAll('img')].some((i) => (i.naturalWidth || i.width) >= 250);

    const flags = {
      promoted: head.some((l) => /(^|[\s•])promoted(\s|•|$)/i.test(l)),
      suggested: head.some((l) => /^suggested$/i.test(l)),
      social: socialLine ? classifySocial(socialLine) : null,
      poll: !!el.querySelector('.update-components-poll') || head.some((l) => /\bvotes?\b.*\bleft\b/i.test(l)),
    };
    return {
      text,
      author,
      socialActor,
      flags,
      isPost,
      meta: { reactions: readReactions(el, firstComment), socialAction: flags.social, hasMedia },
    };
  }

  // ---------------------------------------------------------------------------
  // Comments
  // ---------------------------------------------------------------------------

  function commenterName(btn) {
    return btn
      .getAttribute('aria-label')
      .replace(/^View more options for /, '')
      .replace(/[’']s?\s+comment\.?$/i, '')
      .trim();
  }

  // Smallest box around one comment: climb from its options button while the
  // parent still holds only this comment and none of the post itself.
  function commentBox(btn, post, postBody, postLike) {
    let n = btn;
    while (n.parentElement && n.parentElement !== post) {
      const p = n.parentElement;
      if (p.querySelectorAll(COMMENT_OPTIONS).length > 1) break;
      if ((postBody && p.contains(postBody)) || (postLike && p.contains(postLike))) break;
      // don't swallow the "See 7 more comments" link of the comment list
      if ([...p.querySelectorAll('button, a, p, span')].some((x) => !n.contains(x) && /^(see|load|show|view) (\d+ )?(more|previous) (comments|replies)$/i.test(x.textContent.trim()))) break;
      n = p;
    }
    return n;
  }

  function handleComments(el) {
    const buttons = el.querySelectorAll(COMMENT_OPTIONS);
    if (!buttons.length) return;
    const first = buttons[0];
    const postBody = [...el.querySelectorAll(TEXT_SELECTOR)].find((b) => precedes(b, first)) || null;
    const postLike = [...el.querySelectorAll(LIKE_BUTTON)].find((b) => precedes(b, first)) || null;
    const key = postKey(el);
    const muted = (settings.mutedPeople || []).map((n) => n.toLowerCase());

    for (const btn of buttons) {
      const name = commenterName(btn);
      const box = commentBox(btn, el, postBody, postLike);
      if (key && name) countPerson(name, 'c', key);

      const textEl = box.querySelector(TEXT_SELECTOR);
      const text = textEl ? textEl.innerText : '';
      let why = '';
      if (settings.enabled && muted.includes(name.toLowerCase())) why = 'muted';
      else if (settings.enabled && settings.hideLowEffortComments && textEl && LSFScorer.isLowEffortComment(text)) why = 'empty';

      const wasHidden = box.hasAttribute('data-lsf-comment');
      if (why) box.setAttribute('data-lsf-comment', why);
      else box.removeAttribute('data-lsf-comment');
      if (why && !wasHidden) {
        stats.commentsHidden = (stats.commentsHidden || 0) + 1;
        saveStatsSoon();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Frequent commenters tally
  // ---------------------------------------------------------------------------

  let peopleTimer = null;
  function countPerson(name, kind, key) {
    const tag = `${key}|${name}|${kind}`;
    if (tallied.has(tag)) return;
    tallied.add(tag);
    const p = people[name] || (people[name] = { c: 0, a: 0, last: '' });
    p[kind]++;
    p.last = today();
    if (peopleTimer) return;
    peopleTimer = setTimeout(() => {
      peopleTimer = null;
      LSFSettings.savePeople(people);
    }, 2000);
  }

  // ---------------------------------------------------------------------------
  // Decision
  // ---------------------------------------------------------------------------

  function listHas(list, name) {
    if (!name) return false;
    const n = name.toLowerCase();
    return (list || []).some((a) => a && n.includes(String(a).toLowerCase().trim()));
  }

  const SOCIAL_VERB = { comment: 'commented on', repost: 'reposted', funny: 'found it funny:', like: 'reacted to' };

  function decide(info) {
    const s = settings;
    const social = info.flags.social;
    if (listHas(s.alwaysShowAuthors, info.author)) return { filter: false, value: false, summary: '' };
    if (listHas(s.alwaysHideAuthors, info.author)) return { filter: true, summary: 'Author on your hide list', reasons: [] };
    if (s.hidePromoted && info.flags.promoted) return { filter: true, summary: 'Promoted post', reasons: [] };
    if (s.hideSuggested && info.flags.suggested) return { filter: true, summary: 'Suggested post', reasons: [] };
    if (social && info.socialActor && (s.mutedPeople || []).some((n) => n.toLowerCase() === info.socialActor.toLowerCase())) {
      return { filter: true, summary: `Muted: ${info.socialActor} ${SOCIAL_VERB[social] || 'reacted to'} this`, reasons: [] };
    }
    if (s.socialActivityMode === 'hide' && social) return { filter: true, summary: 'In your feed because someone reacted to it', reasons: [] };
    if (s.hidePolls && info.flags.poll) return { filter: true, summary: 'Poll', reasons: [] };

    const r = LSFScorer.score(
      info.text,
      {
        strictness: s.strictness,
        categories: s.categories,
        keepHiring: s.keepHiring,
        keepCareerNews: s.keepCareerNews,
        mutedKeywords: s.mutedKeywords,
        boostedKeywords: s.boostedKeywords,
      },
      info.meta
    );

    if (social && s.socialActivityMode === 'strict' && r.verdict === 'keep') {
      return { filter: true, summary: `Someone ${SOCIAL_VERB[social] || 'reacted to'} it, low signal`, reasons: r.reasons };
    }
    return { filter: r.verdict === 'slop', value: r.verdict === 'value', summary: LSFScorer.summarize(r), reasons: r.reasons };
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  function clear(el) {
    el.removeAttribute('data-lsf');
    el.removeAttribute('data-lsf-label');
    el.removeAttribute('data-lsf-why');
  }

  function tooltip(d) {
    if (!d.reasons || !d.reasons.length) return d.summary;
    return d.reasons
      .map((r) => (r.kind === 'slop' ? (r.tier === 'strong' ? 'Strong: ' : 'Weak: ') : 'Keeps it: ') + r.label + (r.detail ? ' — ' + r.detail : ''))
      .join('\n');
  }

  function render(el, d, st) {
    clear(el);
    if (!settings.enabled || st.revealed) return;

    if (d.filter) {
      el.setAttribute('data-lsf', settings.mode === 'hide' ? 'hidden' : settings.mode === 'dim' ? 'dimmed' : 'collapsed');
      el.setAttribute('data-lsf-label', `Filtered · ${st.author ? st.author + ': ' : ''}${d.summary}`);
      el.setAttribute('data-lsf-why', tooltip(d));
      return;
    }

    if (d.value && settings.highlightValue) {
      el.setAttribute('data-lsf', 'value');
      el.setAttribute('data-lsf-why', tooltip(d));
    }
  }

  // Clicking a collapsed post opens it (its contents are hidden, so the click
  // lands on the post itself).
  function onClick(e) {
    const el = e.target instanceof Element && e.target.closest('[data-lsf="collapsed"]');
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    const st = state.get(el);
    if (st) st.revealed = true;
    clear(el);
  }

  // Hover text with the reasons, without a title attribute on LinkedIn's node.
  let tip = null;
  function onOver(e) {
    const el = e.target instanceof Element && e.target.closest('[data-lsf-why]');
    if (!el || (el.getAttribute('data-lsf') !== 'collapsed' && e.target !== el)) {
      if (tip) tip.remove(), (tip = null);
      return;
    }
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'lsf-tip';
      document.documentElement.append(tip); // outside LinkedIn's app root
    }
    tip.textContent = el.getAttribute('data-lsf-why');
    const r = el.getBoundingClientRect();
    tip.style.left = Math.round(r.left + 12) + 'px';
    tip.style.top = Math.round(r.top + 40) + 'px';
  }

  // ---------------------------------------------------------------------------
  // Scanning
  // ---------------------------------------------------------------------------

  function processPost(el, force) {
    let st = state.get(el);
    // innerText of a collapsed post loses its line breaks, so text is only
    // re-read while the post is visible.
    if (!st || (!isHiddenByUs(el) && !st.revealed)) {
      const info = extract(el);
      if (!info.isPost) return;
      if (!info.text.trim() && !info.author) return; // not rendered yet
      if (info.socialActor && info.flags.social) countPerson(info.socialActor, 'a', postKey(el));
      // Reactions and the "X likes this" header can render after the text.
      const sig = [info.text, info.author, info.socialActor, JSON.stringify(info.flags), JSON.stringify(info.meta)].join('\u0000');
      if (!st || force || sig !== st.sig) {
        st = Object.assign(st || { revealed: false }, info, { sig });
        state.set(el, st);
        st.decision = decide(st);
        render(el, st.decision, st);
        if (!counted.has(el)) {
          counted.add(el);
          bumpStats(st.decision);
        }
      }
    } else if (force) {
      st.decision = decide(st);
      render(el, st.decision, st);
    }
    if (!isHiddenByUs(el)) handleComments(el);
  }

  function scan(force) {
    for (const el of findPosts(document)) processPost(el, force);
  }

  let pending = null;
  function scheduleScan() {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      scan(false);
    }, 300);
  }

  // ---------------------------------------------------------------------------
  // Stats
  // ---------------------------------------------------------------------------

  let statsTimer = null;
  function saveStatsSoon() {
    if (statsTimer) return;
    statsTimer = setTimeout(() => {
      statsTimer = null;
      if (globalThis.chrome && chrome.storage) chrome.storage.local.set({ stats });
    }, 1000);
  }

  function bumpStats(d) {
    if (stats.date !== today()) stats = { date: today(), seen: 0, filtered: 0, commentsHidden: 0, byLabel: {} };
    stats.seen++;
    if (d.filter) {
      stats.filtered++;
      const key = d.summary.split(' · ')[0].replace(/^Muted: .*/, 'Muted person');
      stats.byLabel[key] = (stats.byLabel[key] || 0) + 1;
    }
    saveStatsSoon();
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------

  async function boot() {
    settings = await LSFSettings.load();
    people = await LSFSettings.loadPeople();
    if (globalThis.chrome && chrome.storage) {
      chrome.storage.local.get('stats', (r) => {
        if (r && r.stats && r.stats.date === today()) stats = Object.assign(stats, r.stats);
      });
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'sync' && changes.settings) {
          settings = LSFSettings.merge(changes.settings.newValue);
          scan(true);
        }
        // the popup can clear the list
        if (area === 'local' && changes.people && !changes.people.newValue) people = {};
      });
    }
    document.addEventListener('click', onClick, true);
    document.addEventListener('mouseover', onOver, { passive: true });
    scan(true);
    new MutationObserver(scheduleScan).observe(document.body, { childList: true, subtree: true });
  }

  globalThis.__LSF = { scan, decide, extract, findPosts };
  boot();
})();
