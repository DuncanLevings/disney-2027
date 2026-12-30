const createMapElement = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function interactiveParkMap(park, imageSource) {
  const map = createMapElement('div', '', 'interactive-map');
  const controls = createMapElement('div', '', 'map-controls');
  const filters = createMapElement('div', '', 'map-filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', 'Map pins');
  const selection = createMapElement('div', 'Tap a pin to see its name.', 'map-selection');
  selection.setAttribute('aria-live', 'polite');
  selection.tabIndex = -1;
  const frame = createMapElement('div', '', 'map-frame');
  frame.tabIndex = 0;
  frame.setAttribute('role', 'group');
  frame.setAttribute('aria-label', park.title + ' map. Arrow keys pan. Plus and minus zoom.');
  const artwork = createMapElement('img', '', 'map-artwork');
  artwork.alt = 'Disney’s illustrated guide map of ' + park.title;
  artwork.draggable = false;
  const markers = createMapElement('div', '', 'map-markers');
  frame.append(artwork, markers);
  map.append(controls, filters, selection, frame);

  const itinerary = park.route.filter(stop => stop.point);
  const dining = park.food.flatMap(food => food.pin ? [{ ...food.pin, menuUrl: food.url }] : []);
  const byStop = new Map([...itinerary, ...dining].map(stop => [stop.id, stop]));
  const activePointers = new Map();
  const markerButtons = new Map();
  let zoom = 1;
  let center = [50, 50];
  let selected;
  let width = 0;
  let height = 0;
  let scale = [1, 1];
  let gesture;
  let mode = 'itinerary';
  let ready = false;

  function control(label, accessibleName, handler) {
    const button = createMapElement('button', label);
    button.type = 'button';
    button.setAttribute('aria-label', accessibleName);
    button.onclick = handler;
    controls.append(button);
    return button;
  }

  const minus = control('−', 'Zoom out', () => changeZoom(zoom / 1.4));
  const plus = control('+', 'Zoom in', () => changeZoom(zoom * 1.4));
  control('Reset', 'Reset map view', () => {
    selected = undefined;
    selection.textContent = 'Tap a pin to see its name.';
    changeZoom(1);
  });
  controls.append(createMapElement('p', 'Drag to pan · Pinch or use + / − to zoom', 'subtle'));

  function filter(label, value) {
    const button = createMapElement('button', label);
    button.type = 'button';
    button.onclick = () => {
      mode = value;
      selected = undefined;
      selection.textContent = mode === 'food' ? 'Tap a restaurant pin to see its menu.' : 'Tap a pin to see its name.';
      changeZoom(1);
    };
    filters.append(button);
    return button;
  }

  const itineraryFilter = filter('Itinerary', 'itinerary');
  const foodFilter = filter('Quick service', 'food');
  foodFilter.hidden = dining.length === 0;

  function project([x, y]) {
    return [width / 2 + (x - center[0]) * scale[0], height / 2 + (y - center[1]) * scale[1]];
  }

  function scaleFor(level) {
    const fit = Math.min((width - 8) / artwork.naturalWidth, (height - 8) / artwork.naturalHeight) * level / 100;
    return [artwork.naturalWidth * fit, artwork.naturalHeight * fit];
  }

  function drawBase() {
    const [left, top] = project([0, 0]);
    artwork.style.width = 100 * scale[0] + 'px';
    artwork.style.height = 100 * scale[1] + 'px';
    artwork.style.transform = 'translate(' + left + 'px,' + top + 'px)';
  }

  function setSelection(group) {
    if (group.length > 1) {
      selected = undefined;
      selection.replaceChildren(createMapElement('strong', 'Stops in this area'));
      const choices = createMapElement('div', '', 'nearby-pins');
      for (const stop of group) {
        const button = createMapElement('button', stop.title, 'map-stop-choice');
        button.type = 'button';
        button.onclick = () => reveal(stop.id);
        choices.append(button);
      }
      selection.append(choices);
      selection.focus({ preventScroll: true });
      draw();
      return;
    }
    reveal(group[0].id, false);
  }

  function drawPins() {
    const clusters = [];
    // Keep the selected pin visible even when other stops share its location.
    const shown = mode === 'food' ? dining : itinerary;
    const ordered = selected ? [selected, ...shown.filter(stop => stop !== selected)] : shown;
    for (const stop of ordered) {
      const [x, y] = project(stop.point);
      if (x < 10 || y < 10 || x > width - 10 || y > height - 10) continue;
      const close = clusters.find(pin => Math.hypot(pin.x - x, pin.y - y) < 36);
      if (close) close.stops.push(stop);
      else clusters.push({ x, y, stops: [stop] });
    }
    const visible = new Set();
    for (const group of clusters) {
      const first = group.stops[0];
      let button = markerButtons.get(first.id);
      if (!button) {
        button = createMapElement('button', '', 'map-pin');
        button.type = 'button';
        markerButtons.set(first.id, button);
        markers.append(button);
      }
      visible.add(first.id);
      button.style.left = group.x + 'px';
      button.style.top = group.y + 'px';
      button.classList.toggle('selected', first === selected);
      button.classList.toggle('food-pin', mode === 'food');
      button.setAttribute('aria-label', group.stops.length === 1 ? first.title : group.stops.length + ' stops near ' + first.title);
      button.textContent = group.stops.length > 1 ? String(group.stops.length) : '';
      button.onclick = () => setSelection(group.stops);
    }
    for (const [id, button] of markerButtons) {
      if (visible.has(id)) continue;
      if (document.activeElement === button) frame.focus({ preventScroll: true });
      button.remove();
      markerButtons.delete(id);
    }
  }

  function draw() {
    itineraryFilter.setAttribute('aria-pressed', String(mode === 'itinerary'));
    foodFilter.setAttribute('aria-pressed', String(mode === 'food'));
    map.dataset.zoom = String(zoom);
    minus.disabled = zoom <= 1;
    plus.disabled = zoom >= 4;
    if (ready && width && height) {
      scale = scaleFor(zoom);
      drawBase();
      drawPins();
    }
  }

  function changeZoom(target, anchor, currentPoint) {
    const next = clamp(target, 1, 4);
    if (next === 1) center = [50, 50];
    else if (anchor && currentPoint) {
      const [nextX, nextY] = scaleFor(next);
      center = [
        clamp(anchor[0] - (currentPoint[0] - width / 2) / nextX, 0, 100),
        clamp(anchor[1] - (currentPoint[1] - height / 2) / nextY, 0, 100),
      ];
    }
    zoom = next;
    draw();
  }

  function reveal(id, zoomToStop = true) {
    const stop = byStop.get(id);
    if (!stop) return;
    selected = stop;
    mode = stop.id.startsWith('food-') ? 'food' : 'itinerary';
    selection.replaceChildren(createMapElement('strong', stop.title));
    selection.append(createMapElement('span', stop.point[2] || stop.area, 'subtle'));
    if (mode === 'food') {
      if (stop.menuUrl) {
        const menu = createMapElement('a', 'View menu');
        menu.href = stop.menuUrl;
        menu.target = '_blank';
        menu.rel = 'noopener noreferrer';
        selection.append(menu);
      }
    } else {
      const back = createMapElement('a', 'Go to itinerary step');
      back.href = '#step-' + stop.id;
      selection.append(back);
    }
    if (zoomToStop) {
      center = stop.point.slice(0, 2);
      changeZoom(Math.max(zoom, 2.1));
    } else {
      draw();
    }
    selection.focus({ preventScroll: true });
  }

  function distances(points) {
    const [a, b] = points;
    const midpoint = b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a;
    const spread = b ? Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) : 1;
    return { midpoint, spread };
  }

  function startGesture() {
    if (activePointers.size === 0) {
      gesture = undefined;
      return;
    }
    const { midpoint, spread } = distances([...activePointers.values()]);
    gesture = { spread, zoom, anchor: [
      center[0] + (midpoint[0] - width / 2) / scale[0],
      center[1] + (midpoint[1] - height / 2) / scale[1],
    ] };
  }

  function relative(event) {
    const box = frame.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  }

  frame.addEventListener('pointerdown', event => {
    if (!ready || event.button !== 0 || activePointers.size === 2) return;
    activePointers.set(event.pointerId, relative(event));
    if (activePointers.size === 2) {
      for (const pointer of activePointers.keys()) frame.setPointerCapture(pointer);
    } else if (!event.target.closest('button')) {
      frame.setPointerCapture(event.pointerId);
    }
    startGesture();
  });
  frame.addEventListener('pointermove', event => {
    if (!activePointers.has(event.pointerId)) return;
    const was = activePointers.get(event.pointerId);
    const next = relative(event);
    if (event.target.closest('button') && Math.hypot(was[0] - next[0], was[1] - next[1]) < 5) return;
    if (!frame.hasPointerCapture(event.pointerId)) frame.setPointerCapture(event.pointerId);
    activePointers.set(event.pointerId, next);
    const { midpoint, spread } = distances([...activePointers.values()]);
    changeZoom(gesture.zoom * spread / gesture.spread, gesture.anchor, midpoint);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    frame.addEventListener(type, event => {
      if (type === 'lostpointercapture' && event.target !== frame) return;
      if (activePointers.delete(event.pointerId)) startGesture();
    });
  }
  frame.addEventListener('keydown', event => {
    if (event.target !== frame) return;
    const move = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[event.key];
    if (move && zoom > 1) {
      event.preventDefault();
      center = center.map((coordinate, index) => clamp(coordinate + move[index], 0, 100));
      draw();
    } else if (['+', '=', '-'].includes(event.key)) {
      event.preventDefault();
      changeZoom(zoom * (event.key === '-' ? 1 / 1.4 : 1.4));
    }
  });
  const observer = new ResizeObserver(() => {
    width = frame.clientWidth;
    height = frame.clientHeight;
    draw();
  });
  observer.observe(frame);
  artwork.addEventListener('load', () => {
    ready = true;
    draw();
  });
  artwork.addEventListener('error', () => {
    selection.textContent = 'The map image could not load. Open the Disney PDF below.';
  });
  artwork.src = imageSource;
  draw();
  return { element: map, reveal, destroy: () => observer.disconnect() };
}
