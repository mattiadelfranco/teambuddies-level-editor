// The message at the bottom of a page (store.say): what was done goes by itself, what went wrong stays until it is closed.
import { store } from './store.js';

const $ = id => document.getElementById(id);
let gone = 0;
function toast() {
  const t = $('toast'), text = store.log;
  clearTimeout(gone);
  t.hidden = !text;
  if (!text) return;
  const bad = text.includes('⚠');
  t.classList.toggle('bad', bad);
  t.querySelector('span').textContent = text;
  if (!bad) gone = setTimeout(() => { t.hidden = true; }, 3500 + text.length * 45);
}
export function wire() {
  $('toast-x').onclick = () => { $('toast').hidden = true; };
  store.onChange(what => { if (what === 'log') toast(); });
}
