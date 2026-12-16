// Run by .github/workflows/community-baseline.yml. Reads every comment of every discussion in the "Community Baseline" category and writes community.json.
// Comment bodies are untrusted: they are only ever passed to parseSubmission() as strings. Nothing from them
// reaches a shell, a file name, a log line or a GraphQL query.
// Only Node built-ins and src/ are imported, so the workflow needs no `npm install`.
import fs from 'fs';
import { pathToFileURL } from 'url';
import { aggregate } from '../../src/community.js';

const CATEGORY_SLUG = 'community-baseline';
const MAX_PAGES = 400; // 40,000 comments per discussion; beyond that open a new thread

export async function gql(query, variables, { token, fetchImpl = fetch }) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchImpl('https://api.github.com/graphql', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'ccfp-community-aggregate' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(30000)
    });
    const json = res.ok ? await res.json() : null;
    if (json && !json.errors) return json.data;
    if (attempt >= 2) {
      const e = json?.errors?.[0]; // type and path are schema names and indexes, never comment text
      const what = query.match(/^query (\w+)/)?.[1] || 'query';
      throw new Error(`GraphQL ${what} failed: HTTP ${res.status}${e ? ` ${e.type || 'error'} at ${(e.path || []).join('.') || '-'}` : ''}`);
    }
    await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
  }
}

// listed, not looked up: discussionCategory(slug:) answers NOT_FOUND to the workflow token (and for a missing category)
const Q_CATEGORY = 'query category($owner:String!,$name:String!){repository(owner:$owner,name:$name){hasDiscussionsEnabled discussionCategories(first:50){nodes{id slug}}}}';
const Q_THREADS = 'query threads($owner:String!,$name:String!,$cat:ID!,$after:String){repository(owner:$owner,name:$name){discussions(first:50,after:$after,categoryId:$cat){pageInfo{hasNextPage endCursor} nodes{id number url closed}}}}';
const Q_COMMENTS = 'query comments($id:ID!,$after:String){node(id:$id){... on Discussion{comments(first:100,after:$after){pageInfo{hasNextPage endCursor} nodes{createdAt lastEditedAt isMinimized body author{__typename login ... on User{createdAt}}}}}}}';

export async function collect({ owner, name, token, submitNumber, fetchImpl }) {
  const opts = { token, fetchImpl };
  const repo = (await gql(Q_CATEGORY, { owner, name }, opts)).repository;
  const category = repo?.hasDiscussionsEnabled && repo.discussionCategories.nodes.find((c) => c.slug === CATEGORY_SLUG);
  if (!category) return { comments: [], submit: null, missing: true };
  const threads = [];
  for (let after = null, page = 0; page < 20; page++) {
    const d = (await gql(Q_THREADS, { owner, name, cat: category.id, after }, opts)).repository.discussions;
    threads.push(...d.nodes);
    if (!d.pageInfo.hasNextPage) break;
    after = d.pageInfo.endCursor;
  }
  const comments = [];
  for (const t of threads) {
    for (let after = null, page = 0; page < MAX_PAGES; page++) {
      const c = (await gql(Q_COMMENTS, { id: t.id, after }, opts)).node.comments;
      comments.push(...c.nodes);
      if (!c.pageInfo.hasNextPage) break;
      after = c.pageInfo.endCursor;
    }
  }
  const s = threads.find((t) => t.number === submitNumber && !t.closed);
  if (submitNumber && !s) throw new Error(`discussion #${submitNumber} is not an open thread of the ${CATEGORY_SLUG} category`);
  return { comments, submit: s ? { number: s.number, id: s.id, url: s.url } : null, threads: threads.length };
}

export async function main({ env = process.env, out, fetchImpl, now = Date.now() }) {
  const [owner, name] = String(env.GITHUB_REPOSITORY || '').split('/');
  if (!owner || !name || !env.GH_TOKEN) throw new Error('GITHUB_REPOSITORY and GH_TOKEN are required');
  const submitNumber = Number.parseInt(env.SUBMIT_DISCUSSION || '0', 10) || 0;
  const got = await collect({ owner, name, token: env.GH_TOKEN, submitNumber, fetchImpl });
  if (got.missing) console.log('::warning::Discussions are off or the Community Baseline category does not exist; publishing an empty file');
  const result = aggregate(got.comments, { now, submit: got.submit });
  fs.writeFileSync(out, JSON.stringify(result) + '\n', 'utf-8');
  // counts only: never echo comment text into the log
  console.log(`threads ${got.threads ?? 0} · comments ${got.comments.length} · accepted ${result.counts.accepted} · groups ${result.groups.length}`);
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main({ out: process.argv[2] || 'community.json' }).catch((e) => {
    console.error(`::error::${String(e.message).replace(/[\r\n%]/g, ' ').slice(0, 200)}`);
    process.exit(1);
  });
}
