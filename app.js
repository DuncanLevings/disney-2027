import { interactiveParkMap } from './park-map.js?v=pin-contrast';

const byId = id => document.getElementById(id);
const parkIds = ['studios', 'castle', 'water', 'animals', 'epcot'];
const travelIds = ['arrival', 'departure'];
const dayFormat = new Intl.DateTimeFormat('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const formatDay = date => dayFormat.format(new Date(date));
let guide;
let order;
let section = 'overview';
let saveSwap;
let saveProgress;
let progressReady = false;
let progress = new Map();
let pendingProgress = new Map();
let parkMapController;
let showAdvanceNotes = false;
let displayedTripStarted = false;
let bookingCutoffTimer;

function tripHasStarted() {
  return Date.now() >= Date.parse(guide?.startsAt);
}

function showBookingsInAdvance() {
  return showAdvanceNotes || !tripHasStarted();
}

function scheduleBookingCutoff() {
  clearTimeout(bookingCutoffTimer);
  const remaining = Date.parse(guide?.startsAt) - Date.now();
  if (remaining > 0) {
    bookingCutoffTimer = setTimeout(() => {
      if (tripHasStarted() !== displayedTripStarted) render();
      else scheduleBookingCutoff();
    }, Math.min(remaining, 24 * 60 * 60 * 1000));
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && tripHasStarted() !== displayedTripStarted) render();
});

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function link(title, url, className) {
  const el = node('a', title, className);
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') throw new Error('Links must use HTTPS.');
  el.href = parsed.href;
  el.target = '_blank';
  el.rel = 'noopener noreferrer';
  return el;
}

function action(title, onClick) {
  const el = node('button', title);
  el.type = 'button';
  el.addEventListener('click', onClick);
  return el;
}

function notice(message = '') {
  byId('notice').textContent = message;
  byId('notice').hidden = !message;
}

function panel(title, className = 'panel') {
  const el = node('section', '', className);
  el.append(node('h3', title));
  return el;
}

function showOnParkMap(controller, id, title) {
  const jump = node('a', 'Show on map', 'step-map-link');
  jump.href = '#park-map';
  jump.setAttribute('aria-label', 'Show ' + title + ' on map');
  jump.onclick = event => {
    event.preventDefault();
    controller.reveal(id);
    byId('park-map').scrollIntoView({ block: 'start' });
  };
  return jump;
}

function choices(items, foodMap) {
  const list = node('ul', '', 'choices');
  for (const item of items) {
    const entry = node('li');
    entry.append(node('strong', item.title), node('p', item.detail));
    if (foodMap) {
      const actions = node('div', '', 'food-actions');
      if (item.url) actions.append(link('Menu', item.url));
      if (item.pin && foodMap.controller) {
        actions.append(showOnParkMap(foodMap.controller, item.pin.id, item.pin.title));
      } else if (item.mapUrl) {
        actions.append(link('Open in Google Maps', item.mapUrl));
      }
      if (actions.childElementCount) entry.append(actions);
    } else {
      if (item.url) entry.append(link('Official details', item.url, 'ref'));
      if (item.mapUrl) entry.append(link('Open in Google Maps', item.mapUrl, 'ref offsite-map'));
    }
    list.append(entry);
  }
  return list;
}

function textWithKeywords(value, className) {
  const paragraph = node('p', '', className);
  const parts = value.split(/(\b(?:Fri, Jan 29 at 7:00 AM ET|Group [12] Multi Pass|My Disney Experience|Lightning Lane Single Pass|Lightning Lane|Multi Pass|Single Pass|Early Entry|standby|Gran Destino Tower(?: \/ El Centro)?|Disney Resort Buses|Coronado Springs Resort|Typhoon Lagoon shuttle)\b)/gi);
  parts.forEach((part, index) => paragraph.append(index % 2 ? node('strong', part) : document.createTextNode(part)));
  return paragraph;
}

function validOrder(value) {
  return Array.isArray(value) && value.length === parkIds.length &&
    new Set(value).size === parkIds.length && parkIds.every(id => value.includes(id));
}

function validChoices(items) {
  return Array.isArray(items) && items.every(item => typeof item?.title === 'string' &&
    typeof item.detail === 'string' && (!item.url || /^https:\/\/\S+$/.test(item.url)) &&
    (!item.mapUrl || /^https:\/\/www\.google\.com\/maps\//.test(item.mapUrl)) &&
    (item.advance === undefined || typeof item.advance === 'boolean') &&
    (item.period === undefined || item.period === 'breakfast-snack'));
}

const validLinks = links => Array.isArray(links) && links.every(item =>
  Array.isArray(item) && typeof item[0] === 'string' && /^https:\/\/\S+$/.test(item[1]));

const validBooking = booking => booking === undefined || booking && typeof booking === 'object' &&
  ['advance', 'dayOf'].every(key => booking[key] === undefined || typeof booking[key] === 'string');

function validRoute(stops) {
  return Array.isArray(stops) && stops.length &&
    stops.every(stop => ['time', 'area', 'title', 'detail'].every(key => typeof stop?.[key] === 'string') &&
      (stop.id === undefined || typeof stop.id === 'string' && /^[a-z0-9-]{1,48}$/.test(stop.id)) &&
      ['direction', 'warning', 'status', 'wet'].every(key => stop[key] === undefined || typeof stop[key] === 'string') &&
      (stop.longWait === undefined || typeof stop.longWait === 'boolean') &&
      (stop.links === undefined || validLinks(stop.links)) && validBooking(stop.booking)) &&
    new Set(stops.flatMap(stop => stop.id ? [stop.id] : [])).size === stops.filter(stop => stop.id).length;
}

const validPoint = value => Array.isArray(value) && value.length >= 2 &&
  value.slice(0, 2).every(coordinate => Number.isFinite(coordinate) && coordinate >= 0 && coordinate <= 100);

function validParkMap(park) {
  if (park.mapArtwork === undefined) return true;
  return park.mapArtwork === true && park.route.every(stop => typeof stop.id === 'string' && validPoint(stop.point)) &&
    park.food.every(food => (typeof food.pin?.id === 'string' && /^food-[a-z0-9-]+$/.test(food.pin.id) &&
      typeof food.pin.title === 'string' && typeof food.pin.area === 'string' && validPoint(food.pin.point)) ||
      typeof food.mapUrl === 'string' && /^https:\/\/www\.google\.com\/maps\//.test(food.mapUrl));
}

function validTransport(transport) {
  return transport === undefined || transport && ['outbound', 'inbound'].every(key =>
    Array.isArray(transport[key]) && transport[key].length && transport[key].every(step => typeof step === 'string')) &&
    (transport.extra === undefined || typeof transport.extra === 'string');
}

function parseGuide(payload) {
  if (payload?.format !== 1 || typeof payload.json !== 'string' || payload.json.length > 250000) {
    throw new Error('This guide file has an unsupported format or is too large.');
  }
  const data = JSON.parse(payload.json);
  const good = data && data.title === 'Disney World 2027' &&
    ['dates', 'resort', 'resortDetail', 'notice'].every(key => typeof data[key] === 'string') &&
    (data.startsAt === undefined || typeof data.startsAt === 'string' &&
      /(?:Z|[+-]\d{2}:\d{2})$/.test(data.startsAt) && Number.isFinite(Date.parse(data.startsAt))) &&
    validOrder(data.defaultOrder) && Array.isArray(data.datesOfParks) && data.datesOfParks.length === 5 &&
    data.datesOfParks.every((date, index) => date === '2027-02-' + String(index + 6).padStart(2, '0')) &&
    Array.isArray(data.parks) && validOrder(data.parks.map(park => park?.id)) &&
    data.parks.every(park => ['title', 'hours', 'intro', 'map', 'fallback'].every(key => typeof park[key] === 'string') &&
      /^https:\/\/\S+$/.test(park.map) && /^https:\/\/\S+$/.test(park.printableMap) &&
      validRoute(park.route) &&
      ['lanes', 'rides', 'food', 'shows'].every(key => validChoices(park[key])) &&
      validParkMap(park) && validTransport(park.transport) &&
      park.dateNotes && typeof park.dateNotes === 'object') &&
    Array.isArray(data.flights) && data.flights.length === 2 &&
    data.flights.every(flight => ['date', 'title', 'times', 'detail'].every(key => typeof flight?.[key] === 'string')) &&
    validChoices(data.checklist) && validChoices(data.extras) && validLinks(data.links) &&
    (data.travelDays === undefined ||
      Array.isArray(data.travelDays) && data.travelDays.length === travelIds.length &&
      data.travelDays.every((day, index) => day?.id === travelIds[index] &&
        ['label', 'date', 'title', 'flight', 'intro'].every(key => typeof day[key] === 'string') &&
        (day.timing === undefined || Array.isArray(day.timing) && day.timing.every(entry =>
          Array.isArray(entry) && entry.length === 2 && entry.every(value => typeof value === 'string'))) &&
        (day.hotelRide === undefined || day.hotelRide &&
          ['label', 'destination', 'address', 'detail'].every(key => typeof day.hotelRide[key] === 'string') &&
          /^https:\/\/www\.google\.com\/maps\//.test(day.hotelRide.mapUrl)) &&
        validRoute(day.route) && day.route.every(stop => stop.id) && validChoices(day.side)));
  if (!good) throw new Error('The guide is missing required trip or park information.');
  return data;
}

function parkById(id) {
  return guide.parks.find(park => park.id === id);
}

function pick(id) {
  section = id;
  render();
  const heading = byId('content').querySelector('h2');
  heading.tabIndex = -1;
  heading.focus();
}

function syncProgress() {
  const checkboxes = byId('content').querySelectorAll('[data-step]');
  let completed = 0;
  for (const checkbox of checkboxes) {
    const key = checkbox.dataset.step;
    checkbox.checked = pendingProgress.get(key) ?? progress.get(key) ?? false;
    checkbox.disabled = !progressReady || pendingProgress.has(key);
    if (checkbox.checked) completed++;
  }
  const count = byId('progress-count');
  if (count) count.textContent = progressReady ? completed + ' of ' + checkboxes.length + ' checked' : 'Loading checklist…';
}

function itineraryCheckbox(parkId, stop) {
  const checkbox = node('input');
  checkbox.type = 'checkbox';
  const key = parkId + ':' + stop.id;
  checkbox.id = 'check-' + key;
  checkbox.dataset.step = key;
  checkbox.addEventListener('change', async () => {
    const checked = checkbox.checked;
    const outstanding = pendingProgress;
    outstanding.set(key, checked);
    syncProgress();
    try {
      await saveProgress(parkId, stop.id, checked);
      if (outstanding === pendingProgress) progress.set(key, checked);
    } catch {
      if (outstanding === pendingProgress) notice('That item could not be saved. Try checking it again.');
    } finally {
      outstanding.delete(key);
      if (outstanding === pendingProgress) syncProgress();
    }
  });
  return checkbox;
}

function parkMap(park) {
  const card = panel('Park map', 'panel park-map');
  card.id = 'park-map';
  const previewMaps = byId('preview-maps');
  const source = previewMaps ? JSON.parse(previewMaps.textContent)[park.id] : './maps/' + park.id + '.jpg?v=3';
  if (park.mapArtwork) {
    parkMapController = interactiveParkMap(park, source);
    card.append(parkMapController.element,
      node('p', 'Disney’s illustrated guide map with trip pins. Check My Disney Experience for current paths, closures and wait times.', 'map-caption subtle'));
  } else {
    const mapPhoto = node('img');
    mapPhoto.src = source;
    mapPhoto.alt = 'Disney guide map of ' + park.title;
    const imageLink = link('View the official map for ' + park.title, park.printableMap, 'park-map-image');
    imageLink.replaceChildren(mapPhoto);
    card.append(imageLink);
  }
  const mapLinks = node('div', '', 'map-links');
  mapLinks.append(link('Official map PDF and legend', park.printableMap), link('Live park information', park.map));
  card.append(mapLinks);
  return card;
}

function hotelDirections(transport) {
  const card = panel('Hotel transportation', 'panel hotel-transport');
  card.id = 'hotel-directions';
  const grid = node('div', '', 'transport-grid');
  for (const [title, instructions] of [['Hotel → park', transport.outbound], ['Park → hotel', transport.inbound]]) {
    const leg = node('section', '', 'transport-leg');
    leg.append(node('h4', title));
    const list = node('ol');
    for (const instruction of instructions) {
      const item = node('li');
      item.append(textWithKeywords(instruction));
      list.append(item);
    }
    leg.append(list);
    grid.append(leg);
  }
  card.append(grid);
  if (transport.extra) card.append(textWithKeywords(transport.extra, 'transport-extra'));
  card.append(link('Disney bus information', 'https://disneyworld.disney.go.com/guest-services/bus-transportation/', 'transport-source'));
  return card;
}

function overview() {
  const overview = node('div');
  const lead = node('div', '', 'lead');
  lead.append(node('h2', 'Your week at Disney'), node('p', guide.notice, 'subtle'));
  overview.append(lead);
  const tiles = node('div', '', 'tiles');
  const travelTile = day => {
    const card = node('article', '', 'tile travel-tile');
    card.append(node('div', day.date, 'date'), node('h3', day.label), node('p', day.flight),
      action('Open ' + day.label.toLowerCase() + ' day', () => pick(day.id)));
    return card;
  };
  if (guide.travelDays) tiles.append(travelTile(guide.travelDays[0]));
  order.forEach((id, index) => {
    const park = parkById(id);
    const card = node('article', '', 'tile ' + id);
    card.append(node('div', formatDay(guide.datesOfParks[index]), 'date'), node('h3', park.title),
      node('p', park.intro), action('Open park day', () => pick(id)));
    tiles.append(card);
  });
  if (guide.travelDays) tiles.append(travelTile(guide.travelDays[1]));
  overview.append(tiles);
  const travel = node('section', '', 'panel');
  travel.append(node('h3', guide.travelDays ? 'Your resort' : 'Flights and resort'),
    node('p', guide.resort), node('p', guide.resortDetail, 'subtle'));
  if (!guide.travelDays) {
    const flights = node('ul', '', 'choices');
    for (const flight of guide.flights) {
      const entry = node('li');
      entry.append(node('strong', flight.title), node('p', flight.date + ' · ' + flight.times, 'date'), node('p', flight.detail));
      if (flight.transfer) entry.append(textWithKeywords(flight.transfer, 'transport-extra'));
      flights.append(entry);
    }
    travel.append(flights);
  }
  overview.append(travel);
  return overview;
}

function itineraryPanel({ id, route: stops }, description) {
  const route = panel('Itinerary checklist');
  route.append(node('p', description, 'subtle'));
  if (stops.some(stop => stop.id)) {
    const count = node('p', '', 'progress-count');
    count.id = 'progress-count';
    count.setAttribute('role', 'status');
    route.append(count);
  }
  const map = node('ol', '', 'route-map');
  map.setAttribute('aria-label', 'Jump to an itinerary area');
  const areas = [...new Set(stops.map(stop => stop.area))];
  for (const area of areas) {
    const marker = node('li');
    const jump = node('a', area);
    const index = stops.findIndex(stop => stop.area === area);
    jump.href = '#area-' + index;
    marker.append(jump);
    map.append(marker);
  }
  route.append(map);
  const timeline = node('ol', '', 'timeline');
  let group;
  stops.forEach((stop, index) => {
    const previous = stops[index - 1];
    if (!previous || previous.time !== stop.time || previous.area !== stop.area) {
      const segment = node('li', '', 'route-segment');
      segment.id = 'area-' + index;
      const heading = node('div', '', 'segment-heading');
      heading.append(node('p', stop.time, 'time-label'), node('h4', stop.area));
      segment.append(heading);
      if (stop.direction) {
        const way = node('div', '', 'directions');
        way.append(node('strong', 'Where to go'), textWithKeywords(stop.direction));
        segment.append(way);
      }
      group = node('ul', '', 'itinerary-items');
      segment.append(group);
      timeline.append(segment);
    }
    const item = node('li', '', 'itinerary-item');
    item.id = stop.id ? 'step-' + stop.id : 'stop-' + index;
    const heading = node('div', '', 'step-heading');
    if (stop.id) {
      const checkbox = itineraryCheckbox(id, stop);
      const label = node('label', stop.title, 'check-label');
      label.htmlFor = checkbox.id;
      heading.append(checkbox, label);
    } else {
      heading.append(node('h4', stop.title));
    }
    item.append(heading);
    if (stop.longWait || stop.wet) {
      const tags = node('div', '', 'ride-tags');
      if (stop.longWait) tags.append(node('span', 'Long waits', 'ride-tag wait-tag'));
      if (stop.wet) tags.append(node('span', stop.wet, 'ride-tag wet-tag'));
      item.append(tags);
    }
    if (stop.status) item.append(node('p', stop.status, 'ride-status'));
    item.append(textWithKeywords(stop.detail, 'step-detail'));
    const advance = showBookingsInAdvance() && stop.booking?.advance;
    const dayOf = stop.booking?.dayOf;
    if (advance || dayOf) {
      const booking = node('section', '', 'step-booking');
      booking.setAttribute('aria-label', 'Booking information');
      for (const [label, instruction] of [['Book ahead', advance], ['On your park day', dayOf]]) {
        if (!instruction) continue;
        const line = textWithKeywords(instruction);
        line.prepend(node('strong', label), document.createTextNode(' · '));
        booking.append(line);
      }
      item.append(booking);
    }
    if (stop.warning) {
      const warning = node('p', '', 'ride-warning');
      warning.append(node('strong', 'Motion warning'), document.createTextNode(' · ' + stop.warning));
      item.append(warning);
    }
    if (stop.point && parkMapController) {
      item.append(showOnParkMap(parkMapController, stop.id, stop.title));
    }
    if (stop.links?.length) {
      const links = node('div', '', 'food-actions');
      for (const [title, url] of stop.links) links.append(link(title, url));
      item.append(links);
    }
    group.append(item);
  });
  route.append(timeline);
  return route;
}

function travelDay(day) {
  const root = node('div');
  const lead = node('div', '', 'lead');
  lead.append(node('p', day.date, 'date'), node('h2', day.title),
    node('p', day.flight, 'travel-flight'), node('p', day.intro));
  root.append(lead);
  if (day.timing?.length) {
    const timing = panel('Timing at a glance', 'panel travel-timing');
    const times = node('dl');
    for (const [time, target] of day.timing) {
      const entry = node('div');
      entry.append(node('dt', time), node('dd', target));
      times.append(entry);
    }
    timing.append(times, node('p', 'Local Eastern time. Ground transport times are planning targets.', 'subtle'));
    root.append(timing);
  }
  if (day.hotelRide) {
    const ride = day.hotelRide;
    const callout = panel(ride.label, 'panel hotel-transport hotel-ride');
    callout.append(node('strong', ride.destination), node('p', ride.address, 'subtle'),
      textWithKeywords(ride.detail), link('Open hotel pin in Google Maps', ride.mapUrl, 'transport-source'));
    root.append(callout);
  }
  const grid = node('div', '', 'plan');
  const route = itineraryPanel(day, 'Times are Eastern. Flight times come from your booking details. Other times are planning estimates.');
  const side = panel(day.id === 'arrival' ? 'Where to spend the first evening' : 'Before leaving the hotel');
  side.append(choices(day.side));
  grid.append(route, side);
  root.append(grid);
  return root;
}

function parkDay(id) {
  const park = parkById(id);
  const index = order.indexOf(id);
  const date = guide.datesOfParks[index];
  const root = node('div');
  const lead = node('div', '', 'lead');
  lead.append(node('p', formatDay(date), 'date'), node('h2', park.title), node('p', park.intro),
    node('p', index === guide.defaultOrder.indexOf(id) ? park.hours : 'Swapped day · check current hours and entertainment.', 'subtle'));
  if (park.dateNotes[date]) lead.append(node('p', park.dateNotes[date], 'subtle'));
  root.append(lead, parkMap(park));
  if (park.transport) root.append(hotelDirections(park.transport));
  const grid = node('div', '', 'plan');
  const route = itineraryPanel(park, 'Follow the areas in order or move rides around your Lightning Lane windows, waits and breaks.');
  if (park.transport) {
    const returnLink = node('a', 'Back to hotel directions', 'transport-source');
    returnLink.href = '#hotel-directions';
    route.append(returnLink);
  }
  grid.append(route);
  const side = node('div', '', 'sidebar');
  for (const [label, items] of [['Lightning Lane', park.lanes],
    ['Vegetarian quick service', park.food], ['Shows and entertainment', park.shows]]) {
    const card = panel(label);
    if (items === park.food) {
      const foodMap = { controller: parkMapController };
      const meals = items.filter(item => !item.period);
      const breakfast = items.filter(item => item.period === 'breakfast-snack');
      if (breakfast.length) {
        card.append(node('h4', 'Lunch and dinner', 'food-period'), choices(meals, foodMap),
          node('h4', 'Breakfast, snacks and coffee', 'food-period'), choices(breakfast, foodMap));
      } else {
        card.append(choices(meals, foodMap));
      }
    } else {
      card.append(choices(items));
    }
    side.append(card);
  }
  const fallback = panel('Weather and rest');
  fallback.append(node('p', park.fallback));
  side.append(fallback);
  if (saveSwap) {
    const swap = panel('Move this park day');
    const form = node('form');
    const label = node('label', 'Swap with');
    const select = node('select');
    select.id = 'swap-target';
    label.htmlFor = select.id;
    order.forEach((otherId, otherIndex) => {
      if (otherId === id) return;
      const option = node('option', formatDay(guide.datesOfParks[otherIndex]) + ' · ' + parkById(otherId).title);
      option.value = otherId;
      select.append(option);
    });
    const submit = node('button', 'Swap dates');
    submit.type = 'submit';
    form.append(label, select, submit);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      submit.disabled = true;
      notice('');
      try {
        await saveSwap(id, select.value);
        notice('Park days swapped.');
      } catch {
        notice('The swap could not be saved. Check your connection and try again.');
      } finally {
        submit.disabled = false;
      }
    });
    swap.append(form, node('p', 'Check any purchased Lightning Lane or show bookings in My Disney Experience before swapping.', 'subtle'));
    side.append(swap);
  }
  grid.append(side);
  root.append(grid);
  return root;
}

function planning() {
  const root = node('div', '', 'stack');
  root.append(node('h2', 'Trip prep'));
  const checklist = guide.checklist.filter(item => !item.advance || showBookingsInAdvance());
  for (const [title, items] of [['Booking checklist', checklist], ['Resort and free areas', guide.extras]]) {
    const card = panel(title);
    card.append(choices(items));
    if (items === checklist && tripHasStarted()) {
      const toggle = action(showAdvanceNotes ? 'Hide advance booking notes' : 'Show advance booking notes', () => {
        showAdvanceNotes = !showAdvanceNotes;
        render();
        byId('advance-booking-toggle')?.focus();
      });
      toggle.id = 'advance-booking-toggle';
      toggle.className = 'advance-booking-toggle';
      toggle.setAttribute('aria-pressed', String(showAdvanceNotes));
      card.append(toggle);
    }
    root.append(card);
  }
  const sources = panel('Official Disney resources');
  const list = node('ul', '', 'choices');
  for (const [title, url] of guide.links) {
    const item = node('li');
    item.append(link(title, url));
    list.append(item);
  }
  sources.append(list);
  root.append(sources);
  return root;
}

function render() {
  if (!guide) return;
  displayedTripStarted = tripHasStarted();
  scheduleBookingCutoff();
  parkMapController?.destroy();
  parkMapController = undefined;
  byId('hero-detail').textContent = guide.dates + ' · Coronado Springs';
  const buttons = [['overview', 'Overview']];
  const [arrival, departure] = guide.travelDays ?? [];
  if (arrival) buttons.push([arrival.id, arrival.label]);
  buttons.push(...order.map(id => [id, parkById(id).title]));
  if (departure) buttons.push([departure.id, departure.label]);
  buttons.push(['prep', 'Trip prep']);
  const selectedTravelDay = guide.travelDays?.find(day => day.id === section);
  if (!buttons.some(([id]) => id === section)) section = 'overview';
  document.body.classList.toggle('detail-view', section !== 'overview');
  byId('nav').replaceChildren(...buttons.map(([id, title]) => {
    const button = action(title, () => pick(id));
    if (id === section) button.setAttribute('aria-current', 'page');
    return button;
  }));
  byId('content').replaceChildren(section === 'overview' ? overview() :
    section === 'prep' ? planning() : selectedTravelDay ? travelDay(selectedTravelDay) : parkDay(section));
  syncProgress();
  byId('guide').hidden = false;
  const nav = byId('nav');
  const active = nav.querySelector('[aria-current]');
  const navBox = nav.getBoundingClientRect();
  const activeBox = active.getBoundingClientRect();
  if (activeBox.right > navBox.right || activeBox.left < navBox.left) {
    nav.scrollLeft += activeBox.left - navBox.left - (navBox.width - activeBox.width) / 2;
  }
}

async function start() {
  const preview = byId('preview-data');
  if (preview) {
    guide = parseGuide(JSON.parse(preview.textContent));
    order = [...guide.defaultOrder];
    progressReady = true;
    saveProgress = (park, step, checked) => progress.set(park + ':' + step, checked);
    saveSwap = (left, right) => {
      const first = order.indexOf(left);
      const second = order.indexOf(right);
      [order[first], order[second]] = [order[second], order[first]];
      render();
    };
    byId('gate').hidden = true;
    notice('Private preview · Changes here are temporary.');
    render();
    return;
  }

  const configuration = await fetch('./firebase-config.json');
  if (!configuration.ok) throw new Error('Firebase settings are unavailable.');
  const { firebase } = await configuration.json();
  const [core, authApi, store] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js'),
    import('https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js'),
  ]);
  const app = core.initializeApp(firebase, 'disney-2027');
  const auth = authApi.getAuth(app);
  const db = store.initializeFirestore(app, { localCache: store.memoryLocalCache() });
  const trip = ['trips', 'disney-2027'];
  const record = store.doc(db, ...trip, 'content', 'guide');
  const schedule = store.doc(db, ...trip, 'content', 'schedule');
  const progressDocs = store.collection(db, ...trip, 'progress');
  let stopWatching = [];
  let viewerVersion = 0;

  byId('signin').disabled = false;
  byId('signin').onclick = async () => {
    byId('signin').disabled = true;
    notice('');
    try {
      await authApi.signInWithPopup(auth, new authApi.GoogleAuthProvider());
    } catch (error) {
      const messages = {
        'auth/popup-blocked': 'Allow popups for this site and try again.',
        'auth/unauthorized-domain': 'This site’s domain needs to be authorized in Firebase Authentication.',
      };
      notice(messages[error.code] || 'Google sign-in did not finish. Try again.');
    } finally {
      byId('signin').disabled = false;
    }
  };
  byId('signout').onclick = () => {
    authApi.signOut(auth).catch(() => notice('Sign-out could not finish. Try again.'));
  };

  authApi.onAuthStateChanged(auth, async user => {
    const version = ++viewerVersion;
    stopWatching.forEach(stop => stop());
    stopWatching = [];
    guide = order = saveSwap = undefined;
    showAdvanceNotes = displayedTripStarted = false;
    clearTimeout(bookingCutoffTimer);
    parkMapController?.destroy();
    parkMapController = undefined;
    document.body.classList.remove('detail-view');
    saveProgress = undefined;
    progressReady = false;
    progress = new Map();
    pendingProgress = new Map();
    section = 'overview';
    byId('content').replaceChildren();
    byId('upload').value = '';
    byId('publish').onsubmit = null;
    byId('hero-detail').textContent = 'Private trip guide';
    byId('guide').hidden = byId('editor').hidden = true;
    byId('gate').hidden = Boolean(user);
    byId('signout').hidden = !user;
    notice(user ? 'Checking trip access…' : '');
    if (!user) return;
    try {
      const membership = await store.getDocFromServer(store.doc(db, ...trip, 'members', user.uid));
      if (version !== viewerVersion) return;
      if (!membership.exists()) {
        notice('This Google account has no Disney trip invitation yet.');
        return;
      }
      const canEdit = membership.data().role === 'editor';
      let savedOrder;
      byId('editor').hidden = !canEdit;
      if (canEdit) byId('publish').onsubmit = async event => {
        event.preventDefault();
        const submit = event.currentTarget.querySelector('button');
        submit.disabled = true;
        try {
          const file = byId('upload').files[0];
          if (!file || file.size > 500000) throw new Error('Choose a private guide JSON file under 500 KB.');
          const payload = JSON.parse(await file.text());
          parseGuide(payload);
          await store.setDoc(record, { format: payload.format, json: payload.json });
          if (version === viewerVersion) {
            byId('upload').value = '';
            notice('Guide published.');
          }
        } catch (error) {
          if (version === viewerVersion) notice(error.code ? 'The guide could not be published. Check your access and connection.' : error.message);
        } finally {
          submit.disabled = false;
        }
      };

      saveSwap = (left, right) => store.runTransaction(db, async tx => {
        const snapshot = await tx.get(schedule);
        const current = snapshot.data()?.order;
        const next = [...(validOrder(current) ? current : guide.defaultOrder)];
        const first = next.indexOf(left);
        const second = next.indexOf(right);
        [next[first], next[second]] = [next[second], next[first]];
        tx.set(schedule, { order: next });
      });
      saveProgress = (park, step, checked) =>
        store.setDoc(store.doc(progressDocs, park + ':' + step), { checked });
      const deny = () => {
        if (version !== viewerVersion) return;
        parkMapController?.destroy();
        parkMapController = undefined;
        document.body.classList.remove('detail-view');
        guide = undefined;
        byId('guide').hidden = byId('editor').hidden = true;
        byId('content').replaceChildren();
        byId('hero-detail').textContent = 'Private trip guide';
        notice('The trip could not be loaded. Check your access and connection, then reload.');
      };
      stopWatching = [
        store.onSnapshot(record, { includeMetadataChanges: true }, snapshot => {
          if (snapshot.metadata.fromCache || version !== viewerVersion) return;
          if (!snapshot.exists()) {
            guide = undefined;
            byId('guide').hidden = true;
            byId('content').replaceChildren();
            byId('hero-detail').textContent = 'Private trip guide';
            notice(canEdit ? 'Upload the private guide JSON to get started.' : 'The trip guide is waiting for its first upload.');
            return;
          }
          try {
            guide = parseGuide(snapshot.data());
            order = validOrder(savedOrder) ? savedOrder : guide.defaultOrder;
            notice('');
            render();
          } catch {
            guide = undefined;
            byId('guide').hidden = true;
            byId('content').replaceChildren();
            byId('hero-detail').textContent = 'Private trip guide';
            notice('The saved guide is unreadable. Ask a trip editor to upload a valid copy.');
          }
        }, deny),
        store.onSnapshot(schedule, { includeMetadataChanges: true }, snapshot => {
          if (snapshot.metadata.fromCache || version !== viewerVersion) return;
          savedOrder = snapshot.data()?.order;
          if (guide) {
            order = validOrder(savedOrder) ? savedOrder : guide.defaultOrder;
            render();
          }
        }, deny),
        store.onSnapshot(progressDocs, { includeMetadataChanges: true }, snapshot => {
          if (snapshot.metadata.fromCache || version !== viewerVersion) return;
          progress = new Map(snapshot.docs.map(doc => [doc.id, doc.data().checked === true]));
          progressReady = true;
          syncProgress();
        }, () => {
          if (version !== viewerVersion) return;
          progressReady = false;
          syncProgress();
          const count = byId('progress-count');
          if (count) count.textContent = 'Checklist unavailable. Reload to try again.';
        }),
      ];
    } catch (error) {
      if (version !== viewerVersion) return;
      notice(error.code === 'permission-denied' ?
        'Trip access is unavailable for this account. Check the Disney Firestore rules and invitation.' :
        'Trip access could not be checked. Check your connection and reload.');
    }
  });
}

start().catch(error => notice(error.message || 'The trip app could not start.'));
