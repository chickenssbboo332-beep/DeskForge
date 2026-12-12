// launcher-search.js
// ------------------
// Scores how well a search ("thm drk") matches an item ("Theme: Midnight
// (dark)") for the quick launcher. Pure JavaScript, so it is easy to test.
//
// Rules, from best to worst:
//   - the text starts with the search            -> best
//   - a word in the text starts with the search  -> very good
//   - the text contains the search               -> good
//   - the search's letters appear in order       -> okay ("ntpd" finds "Notepad")
//   - otherwise                                  -> no match (0)

function scoreMatch(query, text) {
  const q = query.trim().toLowerCase();
  const t = text.toLowerCase();
  if (!q) return 1; // an empty search shows everything
  if (t.startsWith(q)) return 100 - Math.min(50, t.length - q.length) / 10;
  if (t.split(/[\s:()\-_/]+/).some((word) => word.startsWith(q))) return 80;
  if (t.includes(q)) return 60;

  // Letters in order, with a bonus when they are close together.
  let position = -1;
  let gaps = 0;
  for (const letter of q.replace(/\s+/g, '')) {
    const next = t.indexOf(letter, position + 1);
    if (next === -1) return 0;
    if (position !== -1) gaps += next - position - 1;
    position = next;
  }
  return Math.max(1, 40 - gaps);
}

// Sort items ({ title, keywords }) by how well they match, best first, and
// drop the ones that don't match at all.
function search(items, query, limit = 8) {
  return items
    .map((item, index) => {
      const score = Math.max(
        scoreMatch(query, item.title),
        item.keywords ? scoreMatch(query, item.keywords) - 5 : 0
      );
      return { item, score, index };
    })
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index) // ties keep their original order
    .slice(0, limit)
    .map((result) => result.item);
}

module.exports = { scoreMatch, search };
