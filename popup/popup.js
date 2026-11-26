(async function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let settings = await LSFSettings.load();
  let people = await LSFSettings.loadPeople();

  const LIST_FIELDS = ['mutedKeywords', 'boostedKeywords', 'alwaysShowAuthors', 'alwaysHideAuthors'];
  const BOOL_FIELDS = ['enabled', 'keepHiring', 'keepCareerNews', 'hidePromoted', 'hideSuggested', 'hidePolls', 'highlightValue', 'hideLowEffortComments'];
  const SEGMENTS = ['strictness', 'mode', 'socialActivityMode'];
  const STRICTNESS_HINTS = {
    strict: 'Filters on any one clear junk sign, or two small ones.',
    balanced: 'Filters on a clear junk sign, unless the post also has real data or a job.',
    lenient: 'Only filters posts with several clear junk signs.',
  };

  function paint() {
    for (const f of BOOL_FIELDS) $(f).checked = !!settings[f];
    for (const f of LIST_FIELDS) if (document.activeElement !== $(f)) $(f).value = (settings[f] || []).join('\n');
    document.querySelectorAll('[data-cat]').forEach((el) => (el.checked = settings.categories[el.dataset.cat] !== false));
    for (const seg of SEGMENTS) {
      document.querySelectorAll(`#${seg} button`).forEach((b) => b.classList.toggle('on', b.dataset.v === settings[seg]));
    }
    $('strictness-hint').textContent = STRICTNESS_HINTS[settings.strictness] || '';
    document.body.classList.toggle('off', !settings.enabled);
    paintPeople();
    runTester();
  }

  let saveTimer = null;
  function commit(delay) {
    paint();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => LSFSettings.save(settings), delay || 200);
  }

  for (const f of BOOL_FIELDS) $(f).addEventListener('change', (e) => { settings[f] = e.target.checked; commit(); });
  for (const f of LIST_FIELDS) {
    $(f).addEventListener('input', (e) => {
      settings[f] = e.target.value.split('\n').map((s) => s.trim()).filter(Boolean);
      commit(500);
    });
  }
  document.querySelectorAll('[data-cat]').forEach((el) => {
    el.addEventListener('change', () => { settings.categories[el.dataset.cat] = el.checked; commit(); });
  });
  for (const seg of SEGMENTS) {
    document.querySelectorAll(`#${seg} button`).forEach((b) => {
      b.addEventListener('click', () => { settings[seg] = b.dataset.v; commit(); });
    });
  }

  // ---- frequent commenters ----
  function isMuted(name) {
    return (settings.mutedPeople || []).some((n) => n.toLowerCase() === name.toLowerCase());
  }
  function toggleMute(name) {
    const list = settings.mutedPeople || [];
    settings.mutedPeople = isMuted(name) ? list.filter((n) => n.toLowerCase() !== name.toLowerCase()) : list.concat(name);
    commit();
  }
  function personRow(name, p) {
    const li = document.createElement('li');
    const who = document.createElement('span');
    who.className = 'who';
    who.textContent = name;
    const n = document.createElement('span');
    n.className = 'n';
    const parts = [];
    if (p && p.c) parts.push(`${p.c} comment${p.c === 1 ? '' : 's'}`);
    if (p && p.a) parts.push(`${p.a} like${p.a === 1 ? '' : 's'}/shares`);
    n.textContent = parts.join(' · ');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mute' + (isMuted(name) ? ' on' : '');
    btn.textContent = isMuted(name) ? 'Unmute' : 'Mute';
    btn.addEventListener('click', () => toggleMute(name));
    li.append(who, n, btn);
    return li;
  }
  function paintPeople() {
    const list = $('people');
    list.textContent = '';
    const ranked = Object.entries(people)
      .filter(([name]) => !isMuted(name))
      .sort((a, b) => b[1].c + b[1].a - (a[1].c + a[1].a))
      .filter(([, p]) => p.c + p.a >= 2)
      .slice(0, 15);
    if (!ranked.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'Nobody yet. The list fills in as you scroll your feed: people appear once they have commented or reacted on 2+ posts you saw.';
      list.append(li);
    }
    for (const [name, p] of ranked) list.append(personRow(name, p));

    const muted = settings.mutedPeople || [];
    $('muted-wrap').hidden = !muted.length;
    $('muted').textContent = '';
    for (const name of muted) $('muted').append(personRow(name, people[name]));
  }
  $('people-reset').addEventListener('click', () => {
    people = {};
    if (globalThis.chrome && chrome.storage) chrome.storage.local.remove('people');
    paintPeople();
  });

  // ---- tester ----
  function runTester() {
    const text = $('tester').value;
    const out = $('tester-out');
    out.textContent = '';
    if (!text.trim()) return;
    const r = LSFScorer.score(text, settings);
    const head = document.createElement('div');
    head.className = 'verdict ' + r.verdict;
    head.textContent = r.verdict === 'slop' ? 'Would be filtered' : r.verdict === 'value' ? 'Kept, high signal' : 'Kept';
    out.append(head);
    const ul = document.createElement('ul');
    for (const x of r.reasons) {
      const li = document.createElement('li');
      li.className = x.kind;
      li.textContent = (x.kind === 'slop' ? (x.tier === 'strong' ? 'Strong: ' : 'Weak: ') : 'Keeps it: ') + x.label + (x.detail ? ' — ' + x.detail : '');
      ul.append(li);
    }
    if (!r.reasons.length) {
      const li = document.createElement('li');
      li.textContent = 'No signals either way.';
      ul.append(li);
    }
    out.append(ul);
  }
  $('tester').addEventListener('input', runTester);

  // ---- stats ----
  function paintStats(stats) {
    const today = new Date().toISOString().slice(0, 10);
    if (!stats || stats.date !== today) stats = { seen: 0, filtered: 0, commentsHidden: 0, byLabel: {} };
    $('stat-filtered').textContent = stats.filtered;
    $('stat-seen').textContent = stats.seen;
    $('stat-comments').textContent = stats.commentsHidden || 0;
    const top = Object.entries(stats.byLabel || {}).sort((a, b) => b[1] - a[1])[0];
    $('stat-top').textContent = top ? `Most filtered today: ${top[0]} (${top[1]})` : '';
  }
  if (globalThis.chrome && chrome.storage) {
    chrome.storage.local.get('stats', (r) => paintStats(r && r.stats));
    chrome.storage.onChanged.addListener((c, area) => {
      if (area !== 'local') return;
      if (c.stats) paintStats(c.stats.newValue);
      if (c.people) { people = c.people.newValue || {}; paintPeople(); }
    });
  } else {
    paintStats(null);
  }

  // Save once so a v1 profile is stored in the v2 shape.
  LSFSettings.save(settings);
  paint();
})();
