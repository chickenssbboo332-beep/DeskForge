// launcher.js
// -----------
// The quick launcher page: type to search, arrow keys to choose, Enter to
// open, Escape to close. The searching happens in the main process
// (src/main/launcher-search.js); this page just shows the results.

const launcher = window.deskforge.launcher;
const input = document.getElementById('query');
const list = document.getElementById('results');

// Line icons for DeskForge's own actions (SVG paths on a 24 x 24 grid).
// `glyph` names come from launcher-manager.js; the emoji `icon` is a fallback.
const GLYPHS = {
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  focus: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="0.8"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  settings:
    '<path d="M4 6.5h9M17 6.5h3M4 12h3M11 12h9M4 17.5h11M19 17.5h1"/><circle cx="15" cy="6.5" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17.5" r="2"/>',
  widgets: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  reload: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  minimise: '<path d="M5 12h14"/>',
  restore: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
  dock: '<rect x="3" y="14" width="18" height="6.5" rx="3"/><path d="M7.5 17.25h.01M12 17.25h.01M16.5 17.25h.01"/>',
  scene: '<rect x="3" y="4" width="18" height="14" rx="2.5"/><path d="M12 4v14M12 11h9"/>',
};

let results = [];
let selected = 0;

function iconFor(item) {
  const box = document.createElement('span');
  box.className = 'result-icon';
  if (item.iconUrl) {
    const img = document.createElement('img');
    img.src = item.iconUrl;
    img.alt = '';
    box.append(img);
  } else if (item.accent) {
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = item.accent;
    box.append(dot);
  } else if (GLYPHS[item.glyph]) {
    // Our own fixed drawings, never text from outside.
    box.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPHS[item.glyph]}</svg>`;
  } else {
    box.textContent = item.icon || '•';
  }
  return box;
}

function render() {
  list.replaceChildren();
  if (!results.length) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'Nothing found';
    list.append(empty);
    input.removeAttribute('aria-activedescendant');
    return;
  }
  results.forEach((item, index) => {
    const row = document.createElement('li');
    row.className = 'result';
    row.id = `result-${index}`;
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(index === selected));
    row.classList.toggle('selected', index === selected);

    const text = document.createElement('span');
    const title = document.createElement('div');
    title.className = 'result-title';
    title.textContent = item.title;
    const subtitle = document.createElement('div');
    subtitle.className = 'result-subtitle';
    subtitle.textContent = item.subtitle || '';
    text.append(title, subtitle);

    row.append(iconFor(item), text);
    row.addEventListener('mousemove', () => {
      if (selected !== index) {
        selected = index;
        render();
      }
    });
    row.addEventListener('click', () => launcher.run(item.id));
    list.append(row);
  });
  input.setAttribute('aria-activedescendant', `result-${selected}`);
  document.getElementById(`result-${selected}`)?.scrollIntoView({ block: 'nearest' });
}

// Ask for results. If the user types fast, only the newest answer is shown.
let searchNumber = 0;
async function update() {
  const mine = ++searchNumber;
  const found = await launcher.search(input.value);
  if (mine !== searchNumber) return;
  results = found;
  selected = 0;
  render();
}

input.addEventListener('input', update);

input.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown' || (event.key === 'Tab' && !event.shiftKey)) {
    event.preventDefault();
    selected = Math.min(results.length - 1, selected + 1);
    render();
  } else if (event.key === 'ArrowUp' || (event.key === 'Tab' && event.shiftKey)) {
    event.preventDefault();
    selected = Math.max(0, selected - 1);
    render();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (results[selected]) launcher.run(results[selected].id);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    launcher.hide();
  }
});

// Each time the launcher opens, start with an empty search.
launcher.onOpened(() => {
  input.value = '';
  update();
  input.focus();
});

update();
