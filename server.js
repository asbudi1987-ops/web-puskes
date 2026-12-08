const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const POSTS_FILE = path.join(DATA_DIR, 'posts.json');
const HOST = process.env.PUSKESMAS_HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 8000);
const ADMIN_USER = process.env.PUSKESMAS_ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.PUSKESMAS_ADMIN_PASSWORD || '';
const SESSION_TTL = 12 * 60 * 60 * 1000;
const sessions = new Map();
const loginFailures = new Map();

if (ADMIN_PASSWORD.length < 12) {
  console.error('Set PUSKESMAS_ADMIN_PASSWORD to a password at least 12 characters long before starting the server.');
  process.exit(1);
}
fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(POSTS_FILE)) fs.writeFileSync(POSTS_FILE, '[]\n', 'utf8');

function json(res, status, value, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(JSON.stringify(value));
}

function readPosts() {
  try {
    const rows = JSON.parse(fs.readFileSync(POSTS_FILE, 'utf8'));
    return Array.isArray(rows) ? rows : [];
  } catch (error) {
    console.error('Unable to read posts:', error.message);
    return [];
  }
}

function writePosts(rows) {
  const temp = `${POSTS_FILE}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(rows, null, 2)}\n`, 'utf8');
  fs.renameSync(temp, POSTS_FILE);
}

function equalText(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

function getSession(req) {
  const cookie = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('sid='));
  if (!cookie) return null;
  const id = decodeURIComponent(cookie.slice(4));
  const session = sessions.get(id);
  if (!session || session.expires < Date.now()) {
    sessions.delete(id);
    return null;
  }
  session.expires = Date.now() + SESSION_TTL;
  return { id, ...session };
}

function requireAdmin(req, res) {
  const session = getSession(req);
  if (!session) {
    json(res, 401, { error: 'Silakan login kembali.' });
    return null;
  }
  if (!equalText(req.headers['x-csrf-token'] || '', session.csrf)) {
    json(res, 403, { error: 'Sesi tidak valid. Muat ulang halaman admin.' });
    return null;
  }
  return session;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > 24_000) {
        reject(new Error('Ukuran permintaan terlalu besar.'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); }
      catch { reject(new Error('Format permintaan tidak valid.')); }
    });
    req.on('error', reject);
  });
}

function staticFile(res, filename, type) {
  fs.readFile(path.join(ROOT, filename), (error, data) => {
    if (error) return json(res, 404, { error: 'Halaman tidak ditemukan.' });
    res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const route = decodeURIComponent(url.pathname);

  if (req.method === 'GET' && (route === '/' || route === '/index.html')) return staticFile(res, 'index.html', 'text/html');
  if (req.method === 'GET' && route === '/admin') return staticFile(res, 'admin.html', 'text/html');
  if (req.method === 'GET' && route === '/api/posts') return json(res, 200, readPosts().sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)));
  if (req.method === 'GET' && route === '/api/session') {
    const session = getSession(req);
    return json(res, 200, { authenticated: !!session, csrfToken: session?.csrf || '' });
  }

  try {
    if (req.method === 'POST' && route === '/api/login') {
      const ip = req.socket.remoteAddress || 'local';
      const failed = loginFailures.get(ip) || { count: 0, until: 0 };
      if (failed.until > Date.now()) return json(res, 429, { error: 'Terlalu banyak percobaan. Coba lagi beberapa menit.' });
      const body = await readBody(req);
      if (!equalText(body.username || '', ADMIN_USER) || !equalText(body.password || '', ADMIN_PASSWORD)) {
        failed.count += 1;
        if (failed.count >= 5) { failed.count = 0; failed.until = Date.now() + 5 * 60 * 1000; }
        loginFailures.set(ip, failed);
        return json(res, 401, { error: 'Nama pengguna atau kata sandi salah.' });
      }
      loginFailures.delete(ip);
      const id = crypto.randomBytes(32).toString('base64url');
      const csrf = crypto.randomBytes(24).toString('base64url');
      sessions.set(id, { csrf, expires: Date.now() + SESSION_TTL });
      const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
      return json(res, 200, { csrfToken: csrf }, { 'Set-Cookie': `sid=${encodeURIComponent(id)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL / 1000}${secure}` });
    }

    if (req.method === 'POST' && route === '/api/logout') {
      const session = requireAdmin(req, res);
      if (!session) return;
      sessions.delete(session.id);
      return json(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0' });
    }

    if (req.method === 'POST' && route === '/api/posts') {
      if (!requireAdmin(req, res)) return;
      const body = await readBody(req);
      const category = String(body.category || '');
      const title = String(body.title || '').trim();
      const excerpt = String(body.excerpt || '').trim();
      const content = String(body.content || '').trim();
      if (!['Informasi Kesehatan', 'Kegiatan Puskesmas'].includes(category)) return json(res, 400, { error: 'Pilih jenis posting yang tersedia.' });
      if (!title || title.length > 120 || !excerpt || excerpt.length > 320 || !content || content.length > 12_000) return json(res, 400, { error: 'Lengkapi judul, ringkasan, dan isi. Panjang teks melebihi batas.' });
      const posts = readPosts();
      const now = new Date().toISOString();
      const index = body.id ? posts.findIndex(post => post.id === body.id) : -1;
      const post = { id: index >= 0 ? posts[index].id : crypto.randomUUID(), category, title, excerpt, content, publishedAt: index >= 0 ? posts[index].publishedAt : now, updatedAt: now };
      if (index >= 0) posts[index] = post; else posts.push(post);
      writePosts(posts);
      return json(res, 200, post);
    }

    if (req.method === 'DELETE' && route.startsWith('/api/posts/')) {
      if (!requireAdmin(req, res)) return;
      const id = route.slice('/api/posts/'.length);
      const posts = readPosts();
      const next = posts.filter(post => post.id !== id);
      if (next.length === posts.length) return json(res, 404, { error: 'Posting tidak ditemukan.' });
      writePosts(next);
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: 'Halaman tidak ditemukan.' });
  } catch (error) {
    if (!res.headersSent) json(res, 400, { error: error.message || 'Permintaan gagal.' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Website: http://${HOST}:${PORT}`);
  console.log(`Panel admin: http://${HOST}:${PORT}/admin`);
  console.log(`Nama pengguna admin: ${ADMIN_USER}`);
});
