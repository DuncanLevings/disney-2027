const byId = id => document.getElementById(id);
const parkIds = ['studios', 'castle', 'water', 'animals', 'epcot'];
const dayFormat = new Intl.DateTimeFormat('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const formatDay = date => dayFormat.format(new Date(date));
let guide;
let order;
let section = 'overview';
let saveSwap;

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

function choices(items) {
  const list = node('ul', '', 'choices');
  for (const item of items) {
    const entry = node('li');
    entry.append(node('strong', item.title), node('p', item.detail));
    if (item.url) entry.append(link('Official details', item.url, 'ref'));
    list.append(entry);
  }
  return list;
}

function validOrder(value) {
  return Array.isArray(value) && value.length === parkIds.length &&
    new Set(value).size === parkIds.length && parkIds.every(id => value.includes(id));
}

function validChoices(items) {
  return Array.isArray(items) && items.every(item => typeof item?.title === 'string' &&
    typeof item.detail === 'string' && (!item.url || /^https:\/\/\S+$/.test(item.url)));
}

function parseGuide(payload) {
  if (payload?.format !== 1 || typeof payload.json !== 'string' || payload.json.length > 250000) {
    throw new Error('This guide file has an unsupported format or is too large.');
  }
  const data = JSON.parse(payload.json);
  const good = data && data.title === 'Disney World 2027' &&
    ['dates', 'resort', 'resortDetail', 'notice'].every(key => typeof data[key] === 'string') &&
    validOrder(data.defaultOrder) && Array.isArray(data.datesOfParks) && data.datesOfParks.length === 5 &&
    data.datesOfParks.every((date, index) => date === '2027-02-' + String(index + 6).padStart(2, '0')) &&
    Array.isArray(data.parks) && validOrder(data.parks.map(park => park?.id)) &&
    data.parks.every(park => ['title', 'hours', 'intro', 'map', 'fallback'].every(key => typeof park[key] === 'string') &&
      /^https:\/\/\S+$/.test(park.map) && /^https:\/\/\S+$/.test(park.printableMap) &&
      Array.isArray(park.route) && park.route.length &&
      park.route.every(stop => ['time', 'area', 'title', 'detail'].every(key => typeof stop?.[key] === 'string')) &&
      ['lanes', 'rides', 'food', 'shows'].every(key => validChoices(park[key])) &&
      park.dateNotes && typeof park.dateNotes === 'object') &&
    Array.isArray(data.flights) && data.flights.length === 2 &&
    data.flights.every(flight => ['date', 'title', 'times', 'detail'].every(key => typeof flight?.[key] === 'string')) &&
    validChoices(data.checklist) && validChoices(data.extras) && Array.isArray(data.links) &&
    data.links.every(item => Array.isArray(item) && typeof item[0] === 'string' && /^https:\/\/\S+$/.test(item[1]));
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

function overview() {
  const overview = node('div');
  const lead = node('div', '', 'lead');
  lead.append(node('h2', 'Your week at Disney'), node('p', guide.notice, 'subtle'));
  overview.append(lead);
  const tiles = node('div', '', 'tiles');
  order.forEach((id, index) => {
    const park = parkById(id);
    const card = node('article', '', 'tile ' + id);
    card.append(node('div', formatDay(guide.datesOfParks[index]), 'date'), node('h3', park.title),
      node('p', park.intro), action('Open park day', () => pick(id)));
    tiles.append(card);
  });
  overview.append(tiles);
  const travel = node('section', '', 'panel');
  travel.append(node('h3', 'Flights and resort'), node('p', guide.resort), node('p', guide.resortDetail, 'subtle'));
  const flights = node('ul', '', 'choices');
  for (const flight of guide.flights) {
    const entry = node('li');
    entry.append(node('strong', flight.title), node('p', flight.date + ' · ' + flight.times, 'date'), node('p', flight.detail));
    flights.append(entry);
  }
  travel.append(flights);
  overview.append(travel);
  return overview;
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
  root.append(lead);
  const grid = node('div', '', 'plan');
  const route = panel('Suggested route');
  const map = node('ol', '', 'route-map');
  map.setAttribute('aria-label', 'Park area route map');
  const areas = [...new Set(park.route.map(stop => stop.area))];
  for (const area of areas) {
    const marker = node('li');
    const jump = node('a', area);
    jump.href = '#stop-' + park.route.findIndex(stop => stop.area === area);
    marker.append(jump);
    map.append(marker);
  }
  const mapLinks = node('div', '', 'map-links');
  mapLinks.append(link('Disney park map (PDF)', park.printableMap, 'button'),
    link('Live park information', park.map));
  route.append(map, mapLinks);
  const timeline = node('ol', '', 'timeline');
  park.route.forEach((stop, index) => {
    const item = node('li');
    item.id = 'stop-' + index;
    item.append(node('p', stop.time + ' · ' + stop.area, 'date'), node('h3', stop.title), node('p', stop.detail));
    timeline.append(item);
  });
  route.append(timeline);
  grid.append(route);
  const side = node('div', '', 'sidebar');
  for (const [label, items] of [['Lightning Lane', park.lanes], ['Ride motion', park.rides], ['Vegetarian quick service', park.food], ['Shows and entertainment', park.shows]]) {
    const card = panel(label);
    card.append(choices(items));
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
  for (const [title, items] of [['Booking checklist', guide.checklist], ['Resort and free areas', guide.extras]]) {
    const card = panel(title);
    card.append(choices(items));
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
  byId('hero-detail').textContent = guide.dates + ' · Coronado Springs';
  const buttons = [['overview', 'Overview'], ...order.map(id => [id, parkById(id).title]), ['prep', 'Trip prep']];
  byId('nav').replaceChildren(...buttons.map(([id, title]) => {
    const button = action(title, () => pick(id));
    if (id === section) button.setAttribute('aria-current', 'page');
    return button;
  }));
  byId('content').replaceChildren(section === 'overview' ? overview() :
    section === 'prep' ? planning() : parkDay(section));
  byId('guide').hidden = false;
}

async function start() {
  const preview = byId('preview-data');
  if (preview) {
    guide = parseGuide(JSON.parse(preview.textContent));
    order = [...guide.defaultOrder];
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
      const deny = () => {
        if (version !== viewerVersion) return;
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
