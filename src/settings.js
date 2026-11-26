/* Shared defaults + storage helpers for the content script and the popup. */
(function (root) {
  'use strict';

  const VERSION = 2;

  const DEFAULT_SETTINGS = {
    version: VERSION,
    enabled: true,
    mode: 'collapse', // collapse | hide | dim
    strictness: 'balanced', // strict | balanced | lenient
    categories: { aiSlop: true, engagementBait: true, attentionFarming: true, story: true, humor: true, formatting: true },
    keepHiring: true,
    keepCareerNews: true,
    hidePromoted: true,
    hideSuggested: false,
    // Posts in your feed only because a connection liked / commented:
    // 'normal' (judged on content) | 'strict' (keep only high-signal) | 'hide'
    socialActivityMode: 'normal',
    hidePolls: false,
    highlightValue: true,
    hideLowEffortComments: true,
    mutedPeople: [], // their comments and "X commented / likes this" posts are hidden
    mutedKeywords: [],
    boostedKeywords: [],
    alwaysShowAuthors: [],
    alwaysHideAuthors: [],
  };

  function merge(stored) {
    stored = stored || {};
    const s = Object.assign({}, DEFAULT_SETTINGS, stored);
    s.categories = Object.assign({}, DEFAULT_SETTINGS.categories, stored.categories || {});

    if (!stored.version || stored.version < 2) {
      // v1 -> v2: the numeric threshold and the "only if useful" default for
      // network activity caused most wrong filtering. Start from the new
      // defaults; the user's lists and other switches are kept.
      s.strictness = DEFAULT_SETTINGS.strictness;
      s.socialActivityMode = stored.hideSocialActivity ? 'hide' : DEFAULT_SETTINGS.socialActivityMode;
      s.version = VERSION;
    }
    delete s.threshold;
    delete s.hideSocialActivity;
    return s;
  }

  function load() {
    return new Promise((resolve) => {
      if (!root.chrome || !chrome.storage) return resolve(merge());
      chrome.storage.sync.get('settings', (r) => resolve(merge(r && r.settings)));
    });
  }

  function save(settings) {
    return new Promise((resolve) => {
      if (!root.chrome || !chrome.storage) return resolve();
      chrome.storage.sync.set({ settings }, resolve);
    });
  }

  // ---- people seen commenting / reacting (kept locally, never synced) ----
  // { [name]: { c: comments seen, a: "X likes/commented" posts seen, last: 'YYYY-MM-DD' } }
  const PEOPLE_KEY = 'people';
  const PEOPLE_MAX = 400;

  function loadPeople() {
    return new Promise((resolve) => {
      if (!root.chrome || !chrome.storage) return resolve({});
      chrome.storage.local.get(PEOPLE_KEY, (r) => resolve((r && r[PEOPLE_KEY]) || {}));
    });
  }

  function savePeople(people) {
    const names = Object.keys(people);
    if (names.length > PEOPLE_MAX) {
      names
        .sort((a, b) => people[a].c + people[a].a - (people[b].c + people[b].a) || (people[a].last < people[b].last ? -1 : 1))
        .slice(0, names.length - PEOPLE_MAX)
        .forEach((n) => delete people[n]);
    }
    return new Promise((resolve) => {
      if (!root.chrome || !chrome.storage) return resolve();
      chrome.storage.local.set({ [PEOPLE_KEY]: people }, resolve);
    });
  }

  root.LSFSettings = { DEFAULT_SETTINGS, merge, load, save, loadPeople, savePeople };
})(globalThis);
