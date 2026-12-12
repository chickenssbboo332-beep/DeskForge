// snap-layouts.js
// ---------------
// The maths behind snap zones, kept free of Electron so it can be tested.
//
// A layout is a list of zones. Each zone is a fraction of the screen's work
// area (the screen minus the taskbar): [left, top, width, height], 0 to 1.
// zonesFor() turns those fractions into real rectangles with a small gap
// between windows, and zoneAt() finds the zone under the mouse.

const LAYOUTS = {
  halves: {
    name: 'Two halves',
    zones: [
      [0, 0, 1 / 2, 1],
      [1 / 2, 0, 1 / 2, 1],
    ],
  },
  thirds: {
    name: 'Three columns',
    zones: [
      [0, 0, 1 / 3, 1],
      [1 / 3, 0, 1 / 3, 1],
      [2 / 3, 0, 1 / 3, 1],
    ],
  },
  focus: {
    name: 'Big left, two right',
    zones: [
      [0, 0, 0.62, 1],
      [0.62, 0, 0.38, 1 / 2],
      [0.62, 1 / 2, 0.38, 1 / 2],
    ],
  },
  centre: {
    name: 'Wide centre (ultrawide screens)',
    zones: [
      [0, 0, 0.25, 1],
      [0.25, 0, 0.5, 1],
      [0.75, 0, 0.25, 1],
    ],
  },
  grid: {
    name: 'Four corners',
    zones: [
      [0, 0, 1 / 2, 1 / 2],
      [1 / 2, 0, 1 / 2, 1 / 2],
      [0, 1 / 2, 1 / 2, 1 / 2],
      [1 / 2, 1 / 2, 1 / 2, 1 / 2],
    ],
  },
};

const LAYOUT_IDS = Object.keys(LAYOUTS);

// Real rectangles for a layout inside `area` ({ x, y, width, height }).
// `gap` pixels go between zones and around the edge, so windows don't touch.
function zonesFor(layoutId, area, gap = 8) {
  const layout = LAYOUTS[layoutId] || LAYOUTS.halves;
  return layout.zones.map(([fx, fy, fw, fh], index) => {
    // Round the edges first, so neighbouring zones share an exact line.
    const left = Math.round(area.x + fx * area.width);
    const top = Math.round(area.y + fy * area.height);
    const right = Math.round(area.x + (fx + fw) * area.width);
    const bottom = Math.round(area.y + (fy + fh) * area.height);
    // Half a gap on inner edges, a whole gap on the screen's outer edges.
    const g = (isOuter) => (isOuter ? gap : gap / 2);
    const x = left + g(fx === 0);
    const y = top + g(fy === 0);
    return {
      index,
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(right - g(fx + fw >= 0.999) - x),
      height: Math.round(bottom - g(fy + fh >= 0.999) - y),
    };
  });
}

// The zone that contains `point`, or null.
function zoneAt(point, zones) {
  return (
    zones.find(
      (z) => point.x >= z.x && point.x < z.x + z.width && point.y >= z.y && point.y < z.y + z.height
    ) ||
    // In a gap between zones: use the closest one instead of nothing.
    closestZone(point, zones)
  );
}

function closestZone(point, zones) {
  let best = null;
  let bestDistance = Infinity;
  for (const z of zones) {
    const dx = Math.max(z.x - point.x, 0, point.x - (z.x + z.width));
    const dy = Math.max(z.y - point.y, 0, point.y - (z.y + z.height));
    const distance = Math.hypot(dx, dy);
    if (distance < bestDistance) {
      best = z;
      bestDistance = distance;
    }
  }
  // Only count it if the mouse is really in a gap, not far away.
  return bestDistance <= 24 ? best : null;
}

module.exports = { LAYOUTS, LAYOUT_IDS, zonesFor, zoneAt };
