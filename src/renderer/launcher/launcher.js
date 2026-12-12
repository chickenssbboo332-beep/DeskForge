// launcher.js
// -----------
// The quick launcher page: type to search, arrow keys to choose, Enter to
// open, Escape to close. The searching happens in the main process
// (src/main/launcher-search.js); this page just shows the results.

const launcher = window.deskforge.launcher;
const input = document.getElementById('query');
const list = document.getElementById('results');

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
