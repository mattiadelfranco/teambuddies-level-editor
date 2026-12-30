// Windows over the page that the map editor and the Weapon workshop share, and the small pieces they are made of.
export const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
export const button = (label, cls, onclick) => Object.assign(el('button', cls, label), { type: 'button', onclick });

export function show(d) {
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove(), { once: true });
  document.body.append(d);
  d.showModal();
}

// a window of pictures to choose one from; things: [{id, name, text, on}], picture(thing): its
// picture, an element; what: the word for one of them. null: closed without choosing
export function choose({ name, sub, things, picture, what = 'weapon' }) {
  return new Promise(done => {
    const d = el('dialog', 'choose'), head = el('header'), search = Object.assign(el('input'), { type: 'search', placeholder: 'Search by name…' }), grid = el('div', 'choose-grid'), none = el('p', 'hint', `No ${what} has that name.`);
    let answer = null;
    d.setAttribute('aria-label', name);
    search.setAttribute('aria-label', 'Search by name');
    const text = el('div', 'grow');
    text.append(el('h2', '', name), el('p', 'hint', sub));
    head.append(text, search, Object.assign(button('✕', 'round', () => d.close()), { title: 'Close (Esc)', ariaLabel: 'Close' }));
    for (const t of things) {
      const b = button('', 'choose-card' + (t.on ? ' on' : ''), () => { answer = t.id; d.close(); });
      b.append(picture(t), el('b', '', t.name));
      if (t.text) b.append(el('small', '', t.text));
      b.dataset.name = t.name.toLowerCase();
      grid.append(b);
    }
    none.hidden = true;
    search.oninput = () => { const q = search.value.trim().toLowerCase(); let n = 0; for (const b of grid.children) n += !(b.hidden = !b.dataset.name.includes(q)); none.hidden = n > 0; };
    d.append(head, grid, none);
    d.addEventListener('close', () => done(answer), { once: true });
    show(d);
    search.focus();
  });
}
