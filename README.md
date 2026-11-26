# Signal Filter for LinkedIn

Download and install guide: see the project's website (the `docs/` folder, published with GitHub Pages). An independent project, not made by or affiliated with LinkedIn.

A browser extension that collapses junk in your LinkedIn feed (story posts, engagement bait, people trying to be funny, AI phrasing, ads) and hides empty comments and the comments of people you mute. Everything runs locally: no account, no API key, no post text leaves your browser.

## Install (Chrome, Edge, Brave, Arc)

1. Open `chrome://extensions` (Edge: `edge://extensions`).
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick this folder (the one with `manifest.json`).
4. Open LinkedIn and scroll. The popup's "posts seen" counter should go up.

After you change any file, click the reload icon on the extension card and refresh LinkedIn.

## How a post is judged

Every rule is either **strong** (almost never in a post worth reading) or **weak** (only suspicious in combination).

| Setting | Filters a post with |
|---|---|
| Strict | 1 strong signal, or 2 weak |
| Balanced (default) | 1 strong signal (unless the post also has real data, then 1 strong + 1 weak), 2 strong, or 3 weak |
| Lenient | 2 strong, or 1 strong + 2 weak |

**Always kept** unless they have 2+ strong signals: job openings, career news (promotions, new jobs, awards, farewells), posts linking a primary source (papers, regulators, central banks), and posts with your boosted keywords.

**Real substance** (figures, technical, finance or legal terms) cancels one weak signal.

| Category | Strong examples | Weak examples |
|---|---|---|
| Personal story | opening line "He came to Dubai knowing nobody.", "It started with…", "For years I thought…", "I woke up to 7,000 followers" | |
| Lesson story | "I know this will annoy some people", "nobody teaches you this", "Am I being too judgemental?" | "during my time at McKinsey", "At EY, I once…", "But think about it" |
| Engagement bait | "Comment PROMPTS and I'll send it", "♻️ Repost", "Agree?", "Ultimate PDF Guide" | "link in comments", ends on a question |
| Trying to be funny | "lol", "POV:", "Nobody:", meme dialogue, 2+ 😂, top reaction 😆 | one 😂, "who can relate", "plot twist" |
| AI phrasing | "in today's fast-paced world", "let that sink in", "it's not X, it's Y" | "delve into", "game-changer" |
| Formatting | | one sentence per line, fake 𝗯𝗼𝗹𝗱 text, emoji bullets, 5+ hashtags |

Hover a collapsed post's bar to see exactly which signals fired.

## Comments and frequent commenters

- **Empty comments** ("Great insights!", "Congrats!", "Well said 👏", emoji-only) are hidden. Switch off in the popup.
- The extension counts who comments and reacts on the posts you scroll past. After a few days of browsing, the popup's **Frequent commenters** list shows the people who appear most. **Mute** someone to hide their comments and the posts that show up in your feed only because they liked or commented on them. The counts stay on your computer.

## Posts there because someone liked or commented

*Judge normally* (default) scores them like any other post. *Only if useful* keeps only high-signal ones. *Hide all* removes them.

## Tuning

Rules are plain regexes in `src/scorer.js` (`RULES`), each tagged strong or weak. Add a phrase, reload the extension, and check it with the popup's **Test a post** box.

## When LinkedIn changes its layout

If "posts seen" stays at 0, LinkedIn changed its markup. Update `POST_SELECTOR` / `TEXT_SELECTOR` at the top of `src/content.js` (right-click a post → Inspect). Comments are found through their "View more options for X's comment" button.

## Limits

It's pattern matching, not judgment: it will miss some junk and occasionally collapse a good post, which is why the default is Collapsed with a Show button. English rules only; posts in French, German, Italian or Arabic are mostly judged on formatting and reactions.
