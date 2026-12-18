const childrenOf = (screens, id) => screens.filter((s) => (s.parent ?? null) === id);

// Of some of the screens, as a variant's, one whose parent isn't among them is at the top level. A filter keeps the
// screens whose name holds it and their ancestors, the ancestors marked as no match, and opens what is collapsed.
export function treeRows(screens, collapsed, filter = "") {
  const ids = new Set(screens.map((s) => s.id));
  const parentOf = (s) => (ids.has(s.parent) ? s.parent : null);
  const below = (id) => screens.filter((s) => parentOf(s) === id);
  const query = filter.trim().toLowerCase();
  const matches = (s) => s.name.toLowerCase().includes(query);
  const rows = (parent, depth) => below(parent).flatMap((screen) => {
    const children = below(screen.id).length > 0;
    if (query) {
      const under = rows(screen.id, depth + 1);
      const match = matches(screen);
      return match || under.length ? [{ screen, depth, children, collapsed: false, match }, ...under] : [];
    }
    const shut = children && collapsed.has(screen.id);
    return [{ screen, depth, children, collapsed: shut, match: true }, ...(children && !shut ? rows(screen.id, depth + 1) : [])];
  });
  return rows(null, 0);
}

function descendants(screens, id) {
  const below = childrenOf(screens, id).map((s) => s.id);
  return new Set([...below, ...below.flatMap((c) => [...descendants(screens, c)])]);
}

export function parentChoices(screens, id) {
  const below = descendants(screens, id);
  return screens.filter((s) => s.id !== id && !below.has(s.id));
}

export function ancestry(screens, id) {
  const screen = screens.find((s) => s.id === id);
  return screen.parent === undefined ? [screen] : [...ancestry(screens, screen.parent), screen];
}

export const newScreenPlace = (selected) => (selected === null ? {} : { parent: selected });
