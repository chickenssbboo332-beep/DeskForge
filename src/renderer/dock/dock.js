// dock.js
// -------
// Draws the dock and makes it interactive:
//   - one button per app, plus a settings button at the end
//   - the macOS-style "magnify" effect as the mouse moves along the dock
//   - a bounce animation when you open an app
//   - drag files or programs onto the dock to pin them

const dockElement = document.getElementById('dock');
const handleElement = document.getElementById('dockHandle');

// How much the icon under the mouse grows (1.6 = 60% bigger), and how far
// away (in pixels) neighbouring icons still grow a little.
const MAX_SCALE = 1.6;
const MAGNIFY_RANGE = 140;

let dockStyle = 'dock';
let autoHide = false;
let minimised = false;
let hideTimer = null;

// ---------------------------------------------------------------------------
// Drawing the dock
// ---------------------------------------------------------------------------

function createButton({ name, iconUrl, icon }, onClick) {
  const button = document.createElement('button');
  button.className = 'dock-item';
  button.setAttribute('aria-label', name);

  if (iconUrl) {
    const img = document.createElement('img');
    img.src = iconUrl;
    img.alt = '';
    button.append(img);
  } else {
    const emoji = document.createElement('span');
    emoji.className = 'emoji';
    emoji.textContent = icon || name.charAt(0).toUpperCase();
    button.append(emoji);
  }

  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = name; // textContent, never innerHTML, so names can't inject HTML
  button.append(label);

  button.addEventListener('click', onClick);
  return button;
}

async function render() {
  const [items, settings] = await Promise.all([
    window.deskforge.dock.getItems(),
    window.deskforge.dock.getSettings(),
  ]);

  dockStyle = settings.style;
  autoHide = settings.autoHide;
  minimised = settings.minimised;
  dockElement.className = `dock style-${settings.style}`;
  dockElement.classList.toggle('tucked', autoHide);
  // Minimised: hide the dock and show the small handle instead.
  dockElement.hidden = minimised;
  handleElement.hidden = !minimised;
  const atTop = settings.position === 'top';
  handleElement.textContent = atTop ? '▾' : '▴';
  dockElement.style.setProperty('--size', `${settings.iconSize}px`);
  document.body.classList.toggle('at-top', settings.position === 'top');

  dockElement.replaceChildren();
  items.forEach((item, index) => {
    const button = createButton(item, () => {
      bounce(button);
      window.deskforge.dock.launch(index);
    });
    dockElement.append(button);
  });

  const separator = document.createElement('div');
  separator.className = 'separator';
  dockElement.append(separator);

  dockElement.append(
    createButton({ name: 'DeskForge Settings', icon: '🛠️' }, () =>
      window.deskforge.dock.openSettings()
    )
  );

  const minimiseButton = createButton(
    { name: 'Minimise the dock', icon: settings.position === 'top' ? '▴' : '▾' },
    () => setMinimised(true)
  );
  minimiseButton.classList.add('minimise');
  dockElement.append(minimiseButton);
}

function setMinimised(value) {
  // The mouse is about to leave the old element, so let clicks through again.
  window.deskforge.dock.setMouseThrough(true);
  resetMagnify();
  window.deskforge.dock.setMinimised(value);
}

// The handle catches clicks while the mouse is over it, just like the dock.
handleElement.addEventListener('mouseenter', () => window.deskforge.dock.setMouseThrough(false));
handleElement.addEventListener('mouseleave', () => window.deskforge.dock.setMouseThrough(true));
handleElement.addEventListener('click', () => setMinimised(false));

function bounce(button) {
  button.classList.remove('launching');
  void button.offsetWidth; // restart the animation if it is already running
  button.classList.add('launching');
}

// ---------------------------------------------------------------------------
// Magnify effect (only in the 'dock' style)
// ---------------------------------------------------------------------------

dockElement.addEventListener('mousemove', (event) => {
  if (dockStyle !== 'dock') return;
  for (const item of dockElement.querySelectorAll('.dock-item')) {
    const box = item.getBoundingClientRect();
    const centre = box.left + box.width / 2;
    const distance = Math.abs(event.clientX - centre);
    // 1 right under the mouse, fading to 0 at MAGNIFY_RANGE pixels away.
    const closeness = Math.max(0, 1 - distance / MAGNIFY_RANGE);
    // Squaring the closeness makes the growth feel smoother.
    item.style.setProperty('--scale', 1 + (MAX_SCALE - 1) * closeness * closeness);
  }
});

function resetMagnify() {
  for (const item of dockElement.querySelectorAll('.dock-item')) {
    item.style.setProperty('--scale', 1);
  }
}

// ---------------------------------------------------------------------------
// Letting clicks pass through the see-through part of the window
// ---------------------------------------------------------------------------

// While the mouse is over the dock, the window should catch clicks.
// Everywhere else, clicks go to whatever is behind the window.
dockElement.addEventListener('mouseenter', () => {
  clearTimeout(hideTimer);
  window.deskforge.dock.setMouseThrough(false);
});
dockElement.addEventListener('mouseleave', () => {
  window.deskforge.dock.setMouseThrough(true);
  resetMagnify();
  // With auto-hide on, slide the dock away shortly after the mouse leaves.
  if (autoHide) hideTimer = setTimeout(() => dockElement.classList.add('tucked'), 700);
});

// ---------------------------------------------------------------------------
// Auto-hide: show the dock when the mouse touches the screen edge
// ---------------------------------------------------------------------------

// Even while clicks pass through, Windows still tells the page where the
// mouse is (that's the `forward: true` option in dock-manager.js).
document.addEventListener('mousemove', (event) => {
  if (!autoHide || minimised || !dockElement.classList.contains('tucked')) return;
  const atTop = document.body.classList.contains('at-top');
  const nearEdge = atTop ? event.clientY <= 4 : event.clientY >= window.innerHeight - 4;
  if (nearEdge) dockElement.classList.remove('tucked');
});

// ---------------------------------------------------------------------------
// Drag and drop: pin files and programs
// ---------------------------------------------------------------------------

dockElement.addEventListener('dragover', (event) => event.preventDefault());
dockElement.addEventListener('drop', (event) => {
  event.preventDefault();
  const paths = [...event.dataTransfer.files].map((file) => window.deskforge.dock.pathForFile(file));
  if (paths.length) window.deskforge.dock.addFiles(paths);
});

// Redraw when settings change (DeskForge sends 'refresh'), and at the start.
window.deskforge.dock.onRefresh(render);
render();
