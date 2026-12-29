// The few DOM helpers the interface needs. Small on purpose: there is no framework here, and none is missing.

const isContent = (child) => child !== null && child !== undefined && child !== false;

/**
 * Creates an element: h('button.item', { type: 'button', onclick }, 'Resume', child).
 * Props that exist on the element are assigned, everything else becomes an attribute. Empty children are skipped, so `ready && h(...)` works.
 */
export function h(spec, props, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag);
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(props ?? {})) {
    if (key in el) el[key] = value;
    else el.setAttribute(key, value);
  }
  return fill(el, ...children);
}

/** Replaces the content of an element. */
export function fill(el, ...children) {
  el.replaceChildren(...children.filter(isContent));
  return el;
}

/** Turns a class on or off, and leaves the DOM alone when nothing changes. Safe to call every frame. */
export function flip(el, name, on) {
  if (el.classList.contains(name) !== on) el.classList.toggle(name, on);
}

/** Replaces the text of an element only when it differs. */
export function say(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

/** Colours arrive as 0xRRGGBB from the world, as [r, g, b] from the renderer, or as CSS strings. */
export function css(color) {
  if (typeof color === 'number') return '#' + color.toString(16).padStart(6, '0');
  if (Array.isArray(color)) return `rgb(${color.map((c) => Math.round(Math.min(1, c) * 255)).join(' ')})`;
  return color || '#fff';
}

/** True when the visitor's system asks for less movement. */
export const prefersCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
