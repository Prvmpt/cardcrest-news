// Polite fetching: an honest name, robots.txt respected, one page per source per run, short timeouts.

export const USER_AGENT = 'CardCrestNewsDesk/1.0 (collector news app; facts only, links back to sources)';
const AGENT_TOKEN = 'cardcrestnewsdesk';

/**
 * Reads robots.txt into the rules that apply to us: our own group if there is one, else the `*` group.
 * @returns {{ disallow: string[], allow: string[], delay: number }}
 */
export function parseRobots(text) {
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'user-agent') {
      if (!lastWasAgent || !cur) {
        cur = { agents: [], disallow: [], allow: [], delay: 0 };
        groups.push(cur);
      }
      cur.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === 'disallow' && value) cur.disallow.push(value);
    else if (key === 'allow' && value) cur.allow.push(value);
    else if (key === 'crawl-delay') cur.delay = Math.max(cur.delay, Number(value) || 0);
  }
  // Content signals (Cloudflare's robots.txt extension): ai-input=no means "don't feed our pages to AI
  // to answer or summarize", which is what this job does, so we treat it as a no.
  const signals = [...text.matchAll(/^\s*content-signal\s*:\s*(.+)$/gim)].map((m) => m[1].toLowerCase());
  const noAi = signals.some((v) => /\bai-input\s*=\s*no\b/.test(v));
  const ours = groups.filter((g) => g.agents.some((a) => a !== '*' && AGENT_TOKEN.includes(a)));
  const pick = ours.length ? ours : groups.filter((g) => g.agents.includes('*'));
  return {
    disallow: pick.flatMap((g) => g.disallow),
    allow: pick.flatMap((g) => g.allow),
    delay: Math.max(0, ...pick.map((g) => g.delay)),
    noAi,
  };
}

const toRegex = (rule) =>
  new RegExp('^' + rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));

/** True when robots rules let us read this path. The longest matching rule wins; Allow wins ties. */
export function robotsAllows(rules, path) {
  if (rules.noAi) return false;
  let best = { len: -1, allow: true };
  for (const r of rules.disallow) if (toRegex(r).test(path) && r.length > best.len) best = { len: r.length, allow: false };
  for (const r of rules.allow) if (toRegex(r).test(path) && r.length >= best.len) best = { len: r.length, allow: true };
  return best.allow;
}

/**
 * Fetches text with our name and a timeout. Throws on HTTP errors.
 * @param {typeof fetch} fetchImpl
 */
export async function getText(fetchImpl, url, accept = '*/*') {
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: accept },
    signal: AbortSignal.timeout(20000),
    redirect: 'follow',
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} for ${url}`);
    err.status = res.status;
    throw err;
  }
  return res.text();
}

/**
 * Reads robots.txt for the URL's site. A missing file (404) allows everything; any other failure
 * means we skip the source this run rather than guess.
 */
export async function robotsFor(fetchImpl, url) {
  const u = new URL(url);
  try {
    return parseRobots(await getText(fetchImpl, `${u.origin}/robots.txt`, 'text/plain'));
  } catch (e) {
    if (e.status === 404 || e.status === 410) return { disallow: [], allow: [], delay: 0, noAi: false };
    throw new Error(`couldn't read robots.txt for ${u.host}: ${e.message}`);
  }
}
