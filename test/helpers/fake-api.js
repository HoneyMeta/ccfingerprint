import assert from 'node:assert';
import http from 'node:http';

// Task kind and difficulty level, read off the English prompt.
export function kindOf(p) {
  const len = (re) => (p.match(re) || []).length;
  if (/^Compute the exact value of/.test(p)) return { kind: 'mul', level: { 3: 1, 5: 2, 9: 3 }[p.match(/of (\d+)/)[1].length] };
  if (/^How many times does the letter/.test(p)) return { kind: 'letters', level: { 30: 1, 70: 2, 150: 3 }[p.split('\n')[1].replace(/ /g, '').length] };
  if (/^A list starts as/.test(p)) return { kind: 'listops', level: { 5: 1, 12: 2, 25: 3 }[len(/^\d+\. /gm)] };
  if (/^Compute \d+\^\d+ mod/.test(p)) return { kind: 'modpow', level: 2 };
  if (/^Find the smallest positive integer n/.test(p)) return { kind: 'crt', level: 3 };
  if (/^Without running it/.test(p)) return { kind: 'code', level: { 4: 1, 9: 2, 20: 3 }[p.match(/range\((\d+)\)/)[1]] };
  if (/^On an island/.test(p)) return { kind: 'knights', level: { 3: 2, 5: 3 }[p.match(/There are (\d+) people/)[1]] };
  if (/^Given that .* what day of the week/.test(p)) return { kind: 'dates', level: 1 };
  if (/^How many days after/.test(p)) return { kind: 'dates', level: 2 };
  if (/^How many integers from 1 to/.test(p)) return { kind: 'inclusion', level: 2 };
  if (/^Sort these words alphabetically/.test(p)) return { kind: 'sorting', level: 2 };
  if (/^Sort these words by length/.test(p)) return { kind: 'sorting', level: 3 };
  if (/^Convert the decimal number/.test(p)) return { kind: 'base', level: 2 };
  if (/^Convert the base-12 number/.test(p)) return { kind: 'base', level: 3 };
  return null;
}

// Independent re-computation of a task's answer from its English prompt (guards prompt/answer drift).
export function solve(p) {
  const t = kindOf(p);
  switch (t?.kind) {
    case 'mul': {
      const [, a, b] = p.match(/of (\d+) × (\d+)/);
      return (BigInt(a) * BigInt(b)).toString();
    }
    case 'letters': {
      const [, ch] = p.match(/letter "(\w)"/);
      const s = p.split('\n')[1].replace(/ /g, '');
      return String([...s].filter((c) => c === ch).length);
    }
    case 'listops': {
      let list = p.match(/starts as \[([^\]]*)\]/)[1].split(', ').map(Number);
      for (const line of p.split('\n').slice(1)) {
        let m;
        if ((m = line.match(/append (\d+)/))) list.push(Number(m[1]));
        else if (/remove the first/.test(line)) list.shift();
        else if (/remove the last/.test(line)) list.pop();
        else if ((m = line.match(/swap the elements at positions (\d+) and (\d+)/))) {
          const [i, j] = [Number(m[1]) - 1, Number(m[2]) - 1];
          [list[i], list[j]] = [list[j], list[i]];
        } else if (/reverse/.test(line)) list.reverse();
        else if ((m = line.match(/insert (\d+) at position (\d+)/))) list.splice(Number(m[2]) - 1, 0, Number(m[1]));
        else if ((m = line.match(/rotate left by (\d+)/))) list = [...list.slice(Number(m[1])), ...list.slice(0, Number(m[1]))];
      }
      return `[${list.join(', ')}]`;
    }
    case 'modpow': {
      const [, a, b, m] = p.match(/Compute (\d+)\^(\d+) mod (\d+)/).map(Number);
      let r = 1;
      for (let i = 0; i < b; i++) r = (r * a) % m;
      return String(r);
    }
    case 'crt': {
      const pairs = [...p.matchAll(/n mod (\d+) = (\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
      for (let n = 1; ; n++) if (pairs.every(([m, r]) => n % m === r)) return String(n);
    }
    case 'code': {
      const [, x0, y0] = p.match(/x, y = (\d+), (\d+)/).map(Number);
      const n = Number(p.match(/range\((\d+)\)/)[1]);
      const m = Number(p.match(/i\) % (\d+)/)[1]);
      const c = Number(p.match(/y = \(y \+ x\) % (\d+)/)[1]);
      let x = x0;
      let y = y0;
      for (let i = 0; i < n; i++) {
        x = x % 3 === 0 ? Math.floor(x / 3) + y : (x * 2 + i) % m;
        y = (y + x) % c;
      }
      return String(x * 1000 + y);
    }
    case 'dates': {
      const ds = [...p.matchAll(/(\d{4}-\d{2}-\d{2})/g)].map((m) => Date.parse(`${m[1]}T00:00:00Z`));
      if (t.level === 1) return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(ds[1]).getUTCDay()];
      return String(Math.round((ds[1] - ds[0]) / 86400000));
    }
    case 'inclusion': {
      const [, N, a, b, c] = p.match(/from 1 to (\d+) inclusive are divisible by (\d+) or (\d+) but not by (\d+)/).map(Number);
      let k = 0;
      for (let i = 1; i <= N; i++) if ((i % a === 0 || i % b === 0) && i % c !== 0) k++;
      return String(k);
    }
    case 'sorting': {
      const words = p.split('\n')[1].split(' ');
      const k = Number(p.match(/position (\d+)/)[1]);
      const sorted = t.level === 2 ? [...words].sort() : [...words].sort((x, y) => x.length - y.length || y.localeCompare(x));
      return sorted[k - 1];
    }
    case 'base': {
      if (t.level === 2) return Number(p.match(/number (\d+)/)[1]).toString(7);
      return parseInt(p.match(/base-12 number (\w+)/)[1], 12).toString(5);
    }
    case 'knights': {
      const names = p.match(/people: ([^.]+)\./)[1].split(', ');
      const says = p.split('\n').filter((l) => / says: /.test(l)).map((l) => l.match(/says: "(.*)"/)[1]);
      const idx = (n) => names.indexOf(n);
      const sols = [];
      for (let mask = 0; mask < 1 << names.length; mask++) {
        const k = (i) => !!(mask & (1 << i));
        const truth = (s) => {
          let m;
          if ((m = s.match(/^(\w+) is a knight\.$/))) return k(idx(m[1]));
          if ((m = s.match(/^(\w+) is a knave\.$/))) return !k(idx(m[1]));
          if ((m = s.match(/^(\w+) and (\w+) are the same type\.$/))) return k(idx(m[1])) === k(idx(m[2]));
          if ((m = s.match(/^At least one of (\w+) and (\w+) is a knave\.$/))) return !k(idx(m[1])) || !k(idx(m[2]));
          if ((m = s.match(/^Exactly (\d+) of the \d+ of us are knights\.$/))) return names.filter((_, i) => k(i)).length === Number(m[1]);
          throw new Error(`unparsed: ${s}`);
        };
        if (says.every((s, i) => truth(s) === k(i))) sols.push(mask);
      }
      assert.strictEqual(sols.length, 1, 'knights puzzle must have exactly one solution');
      const ks = names.filter((_, i) => sols[0] & (1 << i));
      return ks.length ? ks.join(', ') : 'none';
    }
    default: throw new Error(`unknown task: ${p.slice(0, 80)}`);
  }
}

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The reply of an OpenAI-compatible model that really solves the (English) tasks, as well as `state` allows:
// hard = pass rate on level-3 tasks, tok = reasoning tokens on them, model = returned model field,
// truncate = only the end of long prompts is seen, fail = every request errors, noReasoning = no token counts.
export function reply(body, state, random) {
  const prompt = body.messages.find((m) => m.role === 'user').content;
  const task = kindOf(prompt);
  let text = 'OK';
  let reasoning = 0;
  let promptTokens = Math.round(prompt.length / 3);
  if (task) {
    const pass = random() < (task.level === 3 ? state.hard ?? 1 : 1);
    text = `Working it out.\nANSWER: ${pass ? solve(prompt) : 'x'}`;
    reasoning = Math.round((task.level === 3 ? state.tok ?? 3000 : (state.tok ?? 3000) / 3) * (0.5 + random()));
  } else if (/access codes for vaults/.test(prompt)) {
    const seen = state.truncate ? prompt.slice(Math.floor(prompt.length * 0.6)) : prompt;
    if (state.truncate) promptTokens = Math.round(seen.length / 3);
    const codes = Object.fromEntries([...seen.matchAll(/vault ([ABC]) is ([A-Z0-9-]+)\./g)].map((m) => [m[1], m[2]]));
    text = `ANSWER: A=${codes.A || '?'}, B=${codes.B || '?'}, C=${codes.C || '?'}`;
  }
  const usage = { prompt_tokens: promptTokens, completion_tokens: reasoning + 40 };
  if (!state.noReasoning) usage.completion_tokens_details = { reasoning_tokens: reasoning };
  return { id: 'x', model: state.model ?? body.model, choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage };
}

// In-process: a fetch replacement. `calls` collects the request bodies.
export function fakeFetch(state = {}, seed = 1) {
  const random = rng(seed);
  const impl = async (url, init) => {
    const body = JSON.parse(init.body);
    impl.calls.push({ url: String(url), body });
    if (state.fail) return { ok: false, status: 400, text: async () => '{"error":{"message":"down"}}' };
    return { ok: true, status: 200, text: async () => JSON.stringify(reply(body, state, random)) };
  };
  impl.calls = [];
  return impl;
}

// Over HTTP, for CLI tests; change `state` between runs.
export function startApi(state = {}, seed = 1) {
  const random = rng(seed);
  const calls = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw);
      calls.push({ url: req.url, body, auth: req.headers.authorization });
      res.statusCode = state.fail ? 400 : 200;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(state.fail ? { error: { message: 'down' } } : reply(body, state, random)));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, state, calls, url: `http://127.0.0.1:${server.address().port}/v1`, close: () => server.close() })));
}
