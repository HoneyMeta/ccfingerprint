// A small TOML reader for the settings of Codex (config.toml): tables, arrays of tables, dotted and quoted keys, all four
// kinds of strings, arrays and inline tables. Numbers and dates that JavaScript cannot represent stay text.

const ESCAPES = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', e: '\x1b', '"': '"', '\\': '\\' };
const table = () => Object.create(null); // no inherited names, so a key called __proto__ is only a key

export function parseToml(text) {
  const s = String(text).replace(/\r\n/g, '\n');
  let i = 0;
  const fail = () => { throw new Error(`invalid TOML in line ${s.slice(0, i).split('\n').length}`); };
  const blanks = () => { while (s[i] === ' ' || s[i] === '\t') i++; };
  const space = () => { // blanks, line breaks and comments
    for (;;) {
      while (/\s/.test(s[i] || '')) i++;
      if (s[i] !== '#') return;
      while (i < s.length && s[i] !== '\n') i++;
    }
  };
  const endOfLine = () => {
    blanks();
    if (s[i] === '#') while (i < s.length && s[i] !== '\n') i++;
    if (i < s.length && s[i] !== '\n') fail();
  };

  function string() {
    const q = s[i];
    const long = s.startsWith(q.repeat(3), i);
    i += long ? 3 : 1;
    if (long && s[i] === '\n') i++;
    let out = '';
    for (;;) {
      if (i >= s.length || (!long && s[i] === '\n')) fail();
      if (long ? s.startsWith(q.repeat(3), i) : s[i] === q) {
        i += long ? 3 : 1;
        while (long && s[i] === q) { out += q; i++; } // up to two quotes may touch the closing ones
        return out;
      }
      if (s[i] !== '\\' || q === "'") { out += s[i++]; continue; }
      const c = s[++i];
      const width = { x: 2, u: 4, U: 8 }[c];
      if (width) {
        const code = s.slice(i + 1, i + 1 + width);
        if (!new RegExp(`^[0-9a-fA-F]{${width}}$`).test(code) || parseInt(code, 16) > 0x10ffff) fail();
        out += String.fromCodePoint(parseInt(code, 16));
        i += width + 1;
      } else if (c in ESCAPES) {
        out += ESCAPES[c];
        i++;
      } else if (long && /^[ \t]*\n/.test(s.slice(i, i + 200))) {
        while (/\s/.test(s[i] || '')) i++;
      } else fail();
    }
  }

  function key() {
    const parts = [];
    for (;;) {
      blanks();
      if (s[i] === '"' || s[i] === "'") parts.push(string());
      else {
        const m = s.slice(i, i + 400).match(/^[A-Za-z0-9_-]+/);
        if (!m) fail();
        parts.push(m[0]);
        i += m[0].length;
      }
      blanks();
      if (s[i] !== '.') return parts;
      i++;
    }
  }

  function value() {
    if (s[i] === '"' || s[i] === "'") return string();
    if (s[i] === '[') {
      const out = [];
      for (i++; ;) {
        space();
        if (s[i] === ']') { i++; return out; }
        out.push(value());
        space();
        if (s[i] === ',') i++;
        else if (s[i] !== ']') fail();
      }
    }
    if (s[i] === '{') {
      const out = table();
      for (i++; ;) {
        space();
        if (s[i] === '}') { i++; return out; }
        pair(out);
        space();
        if (s[i] === ',') i++;
        else if (s[i] !== '}') fail();
      }
    }
    const m = s.slice(i, i + 200).match(/^[^\s,\]}#]+(?: \d\d:[\d:.]+\S*)?/);
    if (!m) fail();
    i += m[0].length;
    if (m[0] === 'true') return true;
    if (m[0] === 'false') return false;
    if (!/^[+-]?(?:\d|inf|nan)/.test(m[0])) fail();
    const n = Number(m[0].replace(/_/g, ''));
    return Number.isFinite(n) ? n : m[0];
  }

  const step = (at, name) => {
    at[name] ??= table();
    const next = Array.isArray(at[name]) ? at[name].at(-1) : at[name];
    if (!next || typeof next !== 'object') fail();
    return next;
  };
  function pair(into) {
    const parts = key();
    if (s[i] !== '=') fail();
    i++;
    blanks();
    const last = parts.pop();
    const at = parts.reduce(step, into);
    if (last in at) fail();
    at[last] = value();
  }

  const root = table();
  let here = root;
  for (;;) {
    space();
    if (i >= s.length) return root;
    if (s[i] === '[') {
      const many = s[i + 1] === '[';
      i += many ? 2 : 1;
      const parts = key();
      if (!s.startsWith(many ? ']]' : ']', i)) fail();
      i += many ? 2 : 1;
      if (many) {
        const last = parts.pop();
        const at = parts.reduce(step, root);
        at[last] ??= [];
        if (!Array.isArray(at[last])) fail();
        at[last].push(here = table());
      } else here = parts.reduce(step, root);
    } else pair(here);
    endOfLine();
  }
}
