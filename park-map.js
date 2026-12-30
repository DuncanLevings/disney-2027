const createMapElement = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function interactiveParkMap(park) {
  const map = createMapElement('div', '', 'interactive-map');
  const controls = createMapElement('div', '', 'map-controls');
  const selection = createMapElement('div', 'Tap a pin to see its name.', 'map-selection');
  selection.setAttribute('aria-live', 'polite');
  selection.tabIndex = -1;
  const frame = createMapElement('div', '', 'map-frame');
  frame.tabIndex = 0;
  frame.setAttribute('role', 'group');
  frame.setAttribute('aria-label', park.title + ' map. Arrow keys pan. Plus and minus zoom.');
  const canvas = createMapElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const markers = createMapElement('div', '', 'map-markers');
  frame.append(canvas, markers);
  map.append(controls, selection, frame);

  const stops = park.route.filter(stop => stop.point);
  const byStop = new Map(stops.map(stop => [stop.id, stop]));
  const activePointers = new Map();
  const markerButtons = new Map();
  const ctx = canvas.getContext('2d');
  let zoom = 1;
  let center = [50, 50];
  let selected;
  let width = 0;
  let height = 0;
  let scale = 1;
  let gesture;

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

  function project([x, y]) {
    return [width / 2 + (x - center[0]) * scale, height / 2 + (y - center[1]) * scale];
  }

  function drawBase() {
    if (!ctx) return;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * pixelRatio) || canvas.height !== Math.round(height * pixelRatio)) {
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
    }
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#eef2e7';
    ctx.fillRect(0, 0, width, height);
    function ellipse(x, y, rx, ry, fill) {
      ctx.beginPath();
      ctx.ellipse(...project([x, y]), rx * scale, ry * scale, 0, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    const fills = ['#d9e8d4', '#f4e9d1', '#dce9e5', '#e5e0eb'];
    park.diagram.areas.forEach(([, x, y, rx, ry], index) => ellipse(x, y, rx, ry, fills[index % fills.length]));
    for (const [x, y, rx, ry] of park.diagram.water) ellipse(x, y, rx, ry, '#c6e1e2');
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const path of park.diagram.paths) {
      ctx.beginPath();
      path.forEach((point, index) => index ? ctx.lineTo(...project(point)) : ctx.moveTo(...project(point)));
      ctx.lineWidth = Math.min(13, 3 + scale);
      ctx.strokeStyle = '#d3c5aa';
      ctx.stroke();
      ctx.lineWidth -= 1.7;
      ctx.strokeStyle = '#fffdf6';
      ctx.stroke();
    }
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [title, x, y] of park.diagram.areas) {
      const [left, top] = project([x, y]);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#f6f8ef';
      ctx.strokeText(title, left, top);
      ctx.fillStyle = '#2b4d43';
      ctx.fillText(title, left, top);
    }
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
    const ordered = selected ? [selected, ...stops.filter(stop => stop !== selected)] : stops;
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
    if (!width || !height) return;
    scale = (Math.min(width, height) - 30) * zoom / 100;
    map.dataset.zoom = String(zoom);
    minus.disabled = zoom <= 1;
    plus.disabled = zoom >= 4;
    drawBase();
    drawPins();
  }

  function changeZoom(target, anchor, currentPoint) {
    const next = clamp(target, 1, 4);
    if (next === 1) center = [50, 50];
    else if (anchor && currentPoint) {
      const nextScale = (Math.min(width, height) - 30) * next / 100;
      center = [
        clamp(anchor[0] - (currentPoint[0] - width / 2) / nextScale, 0, 100),
        clamp(anchor[1] - (currentPoint[1] - height / 2) / nextScale, 0, 100),
      ];
    }
    zoom = next;
    draw();
  }

  function reveal(id, zoomToStop = true) {
    const stop = byStop.get(id);
    if (!stop) return;
    selected = stop;
    selection.replaceChildren(createMapElement('strong', stop.title));
    const back = createMapElement('a', 'Go to itinerary step');
    back.href = '#step-' + stop.id;
    selection.append(createMapElement('span', stop.point[2] || stop.area, 'subtle'), back);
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
      center[0] + (midpoint[0] - width / 2) / scale,
      center[1] + (midpoint[1] - height / 2) / scale,
    ] };
  }

  function relative(event) {
    const box = frame.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  }

  frame.addEventListener('pointerdown', event => {
    if (event.button !== 0 || activePointers.size === 2) return;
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
  return { element: map, reveal, destroy: () => observer.disconnect() };
}
