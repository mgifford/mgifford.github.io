#!/usr/bin/env node
/** Bounded, read-only checks of project homepage branding on the Atlas host. */
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const HOST = 'https://mgifford.github.io';
const STATE = 'data/generated/discovery/branding.json';
const PRIORITY = ['mgifford.github.io', 'oln', 'occ', 'open-scans', 'vital-core', 'drupal-core-lab', 'daily-dap', 'sunclipse'].map(name => `mgifford/${name}`);
const LIMIT = 2 * 1024 * 1024;
const check = (status, evidence, extra = {}) => ({ status, evidence, ...extra });
const decode = value => value.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi, entity => {
  const key = entity.slice(1, -1).toLowerCase();
  if (key.startsWith('#')) {
    const n = key.startsWith('#x') ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd';
  }
  return ({amp:'&', quot:'"', apos:"'", lt:'<', gt:'>'})[key] || entity;
});

export function parseHead(html) {
  const head = (html.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i)?.[1] || '')
    .replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const meta = new Map(), links = [], bases = [];
  for (const match of head.matchAll(/<(meta|link|base)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)) {
    const attrs = Object.create(null);
    for (const a of match[2].matchAll(/([^\s=\/<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      const name = a[1].toLowerCase();
      if (!Object.hasOwn(attrs, name)) attrs[name] = decode(a[2] ?? a[3] ?? a[4] ?? '');
    }
    if (match[1].toLowerCase() === 'meta') {
      const key = (attrs.property || attrs.name || '').toLowerCase();
      if (!meta.has(key)) meta.set(key, attrs.content || '');
    } else if (match[1].toLowerCase() === 'link') links.push(attrs);
    else if (attrs.href) bases.push(attrs.href);
  }
  return { meta, links, base: bases[0] };
}

function inScope(url) {
  try { const u = new URL(url); return u.origin === HOST && !u.username && !u.password; }
  catch { return false; }
}

function resolve(value, base) {
  try { return new URL(value, base).href; } catch { return ''; }
}

async function readBounded(response) {
  if (Number(response.headers.get('content-length')) > LIMIT) {
    await response.body?.cancel(); throw new Error('response exceeds size limit');
  }
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  let size = 0; const chunks = [];
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > LIMIT) throw new Error('response exceeds size limit');
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  } finally { await reader.cancel().catch(() => {}); }
}

async function get(url, fetchImpl) {
  const signal = AbortSignal.timeout(10000);
  try {
    for (let redirects = 0; redirects <= 3; redirects++) {
      if (!inScope(url)) return {error: 'outside audit host', status: 'not-tested'};
      const res = await fetchImpl(url, {redirect:'manual', signal, headers:{'User-Agent':'project-atlas-branding-audit', Accept:'*/*'}});
      if ([301,302,303,307,308].includes(res.status)) {
        const location = res.headers.get('location');
        await res.body?.cancel();
        if (!location) return {error:'redirect without location', status:'unable-to-verify'};
        url = resolve(location, url); continue;
      }
      if (!res.ok) {
        await res.body?.cancel();
        return {status: [404,410].includes(res.status) ? 'fail' : 'unable-to-verify', error:`HTTP ${res.status}`};
      }
      return {url, mime:(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(), body:await readBounded(res)};
    }
    return {status:'unable-to-verify', error:'redirect limit exceeded'};
  } catch (error) { return {status:'unable-to-verify', error:String(error.message || error).slice(0,120)}; }
}

export function imageDimensions(body, mime) {
  if (mime === 'image/png' && body.length >= 24 && body.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && body.toString('ascii',12,16) === 'IHDR') return [body.readUInt32BE(16),body.readUInt32BE(20)];
  if (mime === 'image/svg+xml') {
    const svg = body.toString('utf8').match(/<svg\b[^>]*>/i)?.[0];
    const v = svg?.match(/\bviewBox\s*=\s*['"]\s*[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)\s*['"]/i);
    if (v) return [Number(v[1]),Number(v[2])];
    return null;
  }
  if (['image/x-icon','image/vnd.microsoft.icon'].includes(mime) && body.length >= 22 && body.readUInt16LE(0) === 0 && body.readUInt16LE(2) === 1 && body.readUInt16LE(4)>0) return [body[6] || 256, body[7] || 256];
  if (mime === 'image/jpeg' && body.length > 4 && body.readUInt16BE(0) === 0xffd8) {
    let p = 2;
    while (p + 4 < body.length && body[p] === 0xff) {
      while (body[p] === 0xff) p++;
      const marker = body[p++];
      if (marker === 0xda || marker === 0xd9 || p+2 > body.length) break;
      const length = body.readUInt16BE(p);
      if (length < 2 || p+length > body.length) break;
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker) && length >= 7) return [body.readUInt16BE(p+5),body.readUInt16BE(p+3)];
      p += length;
    }
  }
  return null;
}

async function asset(url, kind, fetchImpl, cache) {
  if (!url) return check('warning', `No declared ${kind}.`);
  if (!inScope(url)) return check('not-tested', 'Asset is outside the audit host.', {url});
  if (!cache.has(url)) cache.set(url, get(url, fetchImpl));
  const result = await cache.get(url);
  if (result.error) return check(result.status, result.error, {url});
  const {mime, body} = result;
  if (!mime.startsWith('image/')) return check('fail', `Expected an image, received ${mime || 'no MIME type'}.`, {url,mime});
  const supported = ['image/png','image/jpeg','image/svg+xml','image/x-icon','image/vnd.microsoft.icon'].includes(mime);
  const dims = imageDimensions(body, mime);
  const extra = {url,mime,bytes:body.length,dimensions:dims};
  if (!supported) return check('not-tested','Image returned, but format dimensions are not supported by this audit.',extra);
  if (!dims || !dims.every(n => Number.isFinite(n) && n > 0)) return check('fail','Cannot read valid image dimensions from its header.',extra);
  if (kind === 'social image' && !['image/png','image/jpeg'].includes(mime)) return check('warning','Use a PNG or JPEG for broad social preview compatibility.',extra);
  if (kind === 'social image' && (dims[0]<600 || dims[1]<315 || Math.abs(dims[0]/dims[1]-1200/630)>0.15)) return check('warning','Social preview differs from the recommended 1.91:1 landscape format (1200 × 630 preferred).',extra);
  if (kind === 'favicon' && dims[0]!==dims[1]) return check('warning','Favicon is not square.',extra);
  return check('pass','HTTP image response and dimensions verified.',extra);
}

export async function auditBranding(website, {fetchImpl=fetch, now=new Date()}={}) {
  const result = {website,checkedAt:now.toISOString(),checks:{}};
  const checks = result.checks;
  if (!inScope(website)) { checks.homepage=check('not-tested','External websites are outside the current audit host.'); return result; }
  const response = await get(website, fetchImpl);
  if (response.error) { checks.homepage=check(response.status,response.error); return result; }
  if (response.mime !== 'text/html' && response.mime !== 'application/xhtml+xml') { checks.homepage=check('fail',`Expected HTML, received ${response.mime || 'no MIME type'}.`); return result; }
  checks.homepage=check('pass','Homepage returned HTML.',{url:response.url});
  const {meta,links,base} = parseHead(response.body.toString('utf8'));
  const effectiveBase = base ? resolve(base,response.url) : response.url;
  const icons = links.filter(l=>(l.rel || '').toLowerCase().split(/\s+/).includes('icon') && l.href && !l.href.startsWith('data:'));
  const preferred = icons.find(l=>l.type==='image/svg+xml') || icons.find(l=>l.type==='image/png') || icons[0];
  const fallback = icons.find(l=>l!==preferred && (l.type==='image/png' || /\.(png|ico)(?:[?#]|$)/i.test(l.href)));
  const social = meta.get('og:image');
  const cache = new Map();
  const [favicon, raster, image] = await Promise.all([
    asset(preferred ? resolve(preferred.href,effectiveBase) : '', 'favicon',fetchImpl,cache),
    asset(fallback ? resolve(fallback.href,effectiveBase) : '', 'favicon',fetchImpl,cache),
    asset(social ? resolve(social,effectiveBase) : '', 'social image',fetchImpl,cache)
  ]);
  checks.favicon = favicon;
  checks.faviconFallback = raster;
  checks.socialImage = image;
  checks.socialAlt = meta.get('og:image:alt')?.trim() ? check('pass','Open Graph image alternative text is present.') : check('warning','Missing Open Graph image alternative text.');
  checks.socialCard = meta.get('twitter:card') === 'summary_large_image' ? check('pass','Large image card declared.') : check('warning','No summary_large_image card declared.');
  const w=meta.get('og:image:width'), h=meta.get('og:image:height');
  checks.socialDimensions = !w || !h ? check('warning','Missing declared Open Graph width or height.') : !image.dimensions ? check('unable-to-verify','Cannot compare declared dimensions to the image.') : Number(w)===image.dimensions[0] && Number(h)===image.dimensions[1] ? check('pass','Declared dimensions match image header.') : check('fail','Declared dimensions do not match image header.');
  return result;
}

export function brandingSummary(record) {
  if (!record) return {status:'not-tested',evidence:'No branding check has run.'};
  const entries=Object.entries(record.checks || {});
  const statuses=entries.map(([,c])=>c.status);
  const status=['fail','unable-to-verify','warning','not-tested','pass'].find(s=>statuses.includes(s)) || 'not-tested';
  return {status,evidence:entries.filter(([,c])=>c.status!=='pass').map(([name,c])=>`${name}: ${c.evidence}`).join(' | ') || 'All configured homepage branding checks passed.',checkedAt:record.checkedAt};
}

export async function runBrandingAudit(data, prior={}, {fetchImpl=fetch, max=20, now=new Date()}={}) {
  const records = new Map(PRIORITY.map(name=>[name, name.endsWith('/mgifford.github.io') ? `${HOST}/` : `${HOST}/${name.split('/')[1]}/`]));
  for (const repo of data.repos || []) {
    const website = repo.homepage || (repo.hasPages ? `${HOST}/${repo.name}/` : '');
    if (website && !records.has(repo.fullName)) records.set(repo.fullName,website);
  }
  const rest = [...records.keys()].filter(name=>!PRIORITY.includes(name) && inScope(records.get(name))).sort();
  const start = rest.length ? (prior.cursor || 0)%rest.length : 0;
  const count = max===0 ? rest.length : Math.min(rest.length,Math.max(0,max-PRIORITY.length));
  const selected = [...PRIORITY, ...Array.from({length:count},(_,i)=>rest[(start+i)%rest.length])];
  const projects = Object.fromEntries(Object.entries(prior.projects || {}).filter(([name,record])=>records.get(name)===record.website));
  for (let i=0;i<selected.length;i+=3) await Promise.all(selected.slice(i,i+3).map(async name=>{projects[name]=await auditBranding(records.get(name),{fetchImpl,now});}));
  return {schemaVersion:1,cursor:rest.length?(start+count)%rest.length:0,projects:Object.fromEntries(Object.entries(projects).sort(([a],[b])=>a.localeCompare(b)))};
}

async function main() {
  const data=JSON.parse(await readFile('data/site-data.json','utf8'));
  let prior={};
  try { prior=JSON.parse(await readFile(STATE,'utf8')); } catch(e) { if(e.code!=='ENOENT') throw e; }
  const next=await runBrandingAudit(data,prior,{max:process.argv.includes('--all')?0:20});
  await mkdir('data/generated/discovery',{recursive:true});
  await writeFile(`${STATE}.tmp`,JSON.stringify(next,null,2)+'\n');
  await rename(`${STATE}.tmp`,STATE);
  console.log(`Branding evidence written for ${Object.keys(next.projects).length} projects.`);
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) main().catch(error=>{console.error(error);process.exitCode=1;});
