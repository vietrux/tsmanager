// Tiny DOM helpers shared across the frontend modules.

export const $ = (sel, root = document) => root.querySelector(sel);

export const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids) n.append(k);
  return n;
};
