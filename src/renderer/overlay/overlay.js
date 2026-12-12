// overlay.js
// The main process tells this page what to draw; it never asks for anything.
//   { accent, zones: [{ x, y, width, height, index, active }] }
// Positions are relative to this screen.

const zonesBox = document.getElementById('zones');

function drawZones(zones, accent) {
  zonesBox.style.setProperty('--accent', accent || '#4f8cff');
  if (!zones || !zones.length) {
    zonesBox.classList.remove('show');
    return;
  }
  // Re-use the boxes we already have, so a moving highlight doesn't flicker.
  while (zonesBox.children.length > zones.length) zonesBox.lastChild.remove();
  zones.forEach((zone, i) => {
    let box = zonesBox.children[i];
    if (!box) {
      box = document.createElement('div');
      box.className = 'zone';
      box.append(document.createElement('span'));
      zonesBox.append(box);
    }
    Object.assign(box.style, {
      left: `${zone.x}px`,
      top: `${zone.y}px`,
      width: `${zone.width}px`,
      height: `${zone.height}px`,
    });
    box.firstChild.textContent = String(zone.index + 1);
    box.classList.toggle('active', Boolean(zone.active));
  });
  zonesBox.classList.add('show');
}

// The hot corner ripple: restart its animation at the corner.
const pulseDot = document.getElementById('pulse');
function drawPulse(point, accent) {
  if (!point) return;
  pulseDot.style.setProperty('--accent', accent || '#4f8cff');
  pulseDot.style.left = `${point.x}px`;
  pulseDot.style.top = `${point.y}px`;
  pulseDot.classList.remove('go');
  void pulseDot.offsetWidth; // let the browser notice, so the animation restarts
  pulseDot.classList.add('go');
}

window.deskforge.overlay.onUpdate((scene) => {
  drawZones(scene.zones, scene.accent);
  drawPulse(scene.pulse, scene.accent);
});
