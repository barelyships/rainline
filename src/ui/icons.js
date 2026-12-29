// The handful of shapes the interface is made of, as inline SVG. Two families: the raindrop and the diamond.

const DROP = 'M12 1.5C12 1.5 4 11 4 16.2a8 8 0 0 0 16 0C20 11 12 1.5 12 1.5Z';

const ICONS = {
  /** One throw of the tether. The fill is a rectangle that slides up and down inside the drop. */
  charge:
    `<svg viewBox="0 0 24 26" class="charge"><clipPath id="drop-ID"><path d="${DROP}"/></clipPath><path class="shade" d="${DROP}"/>` +
    `<g clip-path="url(#drop-ID)"><rect class="fill" width="24" height="26"/></g><path class="rim" d="${DROP}"/>` +
    '<path class="splash" d="M4 5 1.4 2.4M12 -2.4V-6M20 5l2.6-2.6"/></svg>',
  ring:
    '<svg viewBox="-24 -24 48 48" class="ring"><circle class="shade" r="13"/><circle class="line" r="13"/>' +
    '<circle class="time" r="13" pathLength="100"/></svg>',
  /** The mark for a tether node: two arcs that close around the point like a hand. */
  snap:
    '<svg viewBox="-24 -24 48 48" class="snap">' +
    '<g class="left"><path class="shade" d="M-6.5-11.3a13 13 0 0 0 0 22.6"/><path class="line" d="M-6.5-11.3a13 13 0 0 0 0 22.6"/></g>' +
    '<g class="right"><path class="shade" d="M6.5-11.3a13 13 0 0 1 0 22.6"/><path class="line" d="M6.5-11.3a13 13 0 0 1 0 22.6"/></g></svg>',
  arrow: '<svg viewBox="-12 -12 24 24" class="arrow"><path class="shade" d="M-3-7 5 0l-8 7"/><path class="line" d="M-3-7 5 0l-8 7"/></svg>',

  jump: '<svg viewBox="-12 -12 24 24"><path d="M-7 3 0-5 7 3"/></svg>',
  slide: '<svg viewBox="-12 -12 24 24"><path d="M-7-3 0 5 7-3"/></svg>',
  tether: '<svg viewBox="-12 -12 24 24"><path d="M-10 8.5C-3.5 8.5-3-4.5 4.5-5.5"/><circle class="solid" cx="6.6" cy="-6" r="2.6"/></svg>',
  hint: '<svg viewBox="-12 -12 24 24"><path d="M-10 0C-5.5-7 5.5-7 10 0 5.5 7-5.5 7-10 0Z"/><circle class="solid" r="2.2"/></svg>',
  pause: '<svg viewBox="-12 -12 24 24"><path d="M-3.4-6.5v13M3.4-6.5v13"/></svg>',
  phone: '<svg viewBox="-12 -12 24 24"><rect x="-9" y="-5" width="18" height="10" rx="2"/></svg>',
  /** A touch button. The water inside stands at --level, 0 to 1. */
  drop:
    `<svg viewBox="0 0 24 26" class="shape"><clipPath id="drop-ID"><path d="${DROP}"/></clipPath><path class="shade" d="${DROP}"/>` +
    `<g clip-path="url(#drop-ID)"><rect class="level" width="24" height="26"/></g><path class="rim" d="${DROP}"/>` +
    '<path class="shine" d="M6 14.1c.4-1.9 1.4-3.9 2.5-5.6"/></svg>',
};

let made = 0;
/** Returns a new SVG element. Purely decorative, so screen readers skip it. */
export function icon(name) {
  const box = document.createElement('template');
  box.innerHTML = ICONS[name].replaceAll('ID', String(++made));
  const svg = box.content.firstElementChild;
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}
