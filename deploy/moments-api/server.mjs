/**
 * 朋友圈数据服务
 * - 动态（文字 / 图片 URL / 点赞 / 评论）存服务器 JSON，跨设备同步
 * - 作者通过密码登录，服务端下发 HttpOnly 签名 Cookie；发布/删除接口校验
 * - 游客无需登录即可点赞、评论
 *
 * 配置（环境变量）：
 *   MOMENTS_PASSWORD  作者密码（必填）
 *   MOMENTS_SECRET    签名密钥（必填，随机长字符串，勿泄露）
 *   MOMENTS_DATA      数据文件路径，默认 /srv/moments-data/posts.json
 *   GUESTBOOK_DATA    留言数据文件，默认 /srv/moments-data/guestbook.json
 *   PORT / HOST       默认 8085 / 127.0.0.1
 *   SERVE_HTML        可选：本地联调时直接托管某个 HTML 文件
 */
import http from "node:http";
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, readFileSync as rf } from "node:fs";
import { dirname, resolve } from "node:path";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.PORT || 8085);
const HOST = process.env.HOST || "127.0.0.1";
const DATA = resolve(process.env.MOMENTS_DATA || "/srv/moments-data/posts.json");
const GUESTBOOK_DATA = resolve(process.env.GUESTBOOK_DATA || "/srv/moments-data/guestbook.json");
const PASSWORD = process.env.MOMENTS_PASSWORD || "";
const SECRET = process.env.MOMENTS_SECRET || randomBytes(32).toString("hex");
const COOKIE = "moments_owner";
const TTL = 15 * 24 * 60 * 60; // 15 天
const MAX_BODY = 1024 * 1024;
const ORIGIN = process.env.MOMENTS_ORIGIN || "";

/* ---------- 种子数据（种子图片由前端 art() 还原，不占 JSON 体积） ---------- */
const seed = (n, w, h) => ({ kind: "seed", seed: n, w, h });
const SEED_POSTS = [
  {
    id: "p1",
    text: "周末进山，手机一整天没有信号。\n走了四个小时，只遇到两只松鼠和一片云。\n下山路上买了袋橘子，很甜。🍊",
    media: [seed(3, 900, 1200), seed(7, 900, 900), seed(12, 900, 900)],
    loc: "莫干山",
    time: "2小时前",
    likes: ["小满", "阿May", "周周"],
    comments: [
      { name: "小满", text: "橘子分我一半" },
      { name: "游狸", text: "下次带你去" },
    ],
  },
  {
    id: "p2",
    text: "最近发现，把一件事做慢一点，反而更快。\n比如泡茶，等水烧开的那三分钟，什么都不用做。",
    time: "5小时前",
    likes: ["林深"],
    comments: [{ name: "林深", text: "说得真好，我最近也在学这个" }],
  },
  {
    id: "p3",
    text: "楼下新开的咖啡馆，手冲不错。\n老板说豆子是从云南带回来的，还送了一小块饼干。",
    media: [seed(17, 900, 1200)],
    loc: "山丘咖啡",
    time: "昨天 21:40",
    likes: ["阿橘", "Yuki"],
    comments: [],
  },
  {
    id: "p4",
    text: "秋天最好的部分，都在这些碎片里。",
    media: Array.from({ length: 9 }, (_, i) => seed(20 + i, 600, 600)),
    time: "昨天 15:02",
    likes: ["小满", "周周", "老陈", "豆豆"],
    comments: [{ name: "周周", text: "第七张是哪里？好想去" }],
  },
  {
    id: "p5",
    text: "单曲循环一整个下午。",
    music: { title: "晚风", artist: "陈婧霏", coverSeed: 31, coverW: 300, coverH: 300, dur: 214 },
    time: "前天 18:22",
    likes: ["阿May"],
    comments: [],
  },
  {
    id: "p6",
    text: "楼下的猫又来了，蹲在门口等了很久。",
    video: { srcSeed: 41, srcW: 600, srcH: 800, dur: "00:23" },
    time: "前天 12:08",
    likes: ["豆豆", "小满"],
    comments: [{ name: "豆豆", text: "给它买点猫粮吧" }],
  },
  {
    id: "p7",
    text: "翻到一篇旧文章，写得真好。关于如何度过一个无所事事的下午。",
    link: { title: "如何度过一个无所事事的下午", site: "一席", thumbSeed: 51, thumbW: 200, thumbH: 200 },
    time: "3天前",
    likes: [],
    comments: [],
  },
  {
    id: "p8",
    text: "整理了一下书架，发现好多书买回来就没翻过。\n决定这个月少看手机，只看它们。",
    media: [seed(60, 900, 900), seed(63, 900, 900)],
    time: "3天前",
    likes: ["林深", "老陈"],
    comments: [],
  },
];

/* 种子动态补上创建时间戳，便于前端按当前时间显示相对时间 */
const SEED_AGO_HOURS = [2, 5, 26, 27, 50, 51, 72, 72];
SEED_POSTS.forEach((p, i) => {
  p.ts = Date.now() - (SEED_AGO_HOURS[i] ?? (i + 1) * 24) * 3600000;
});

/* ---------- 数据存储（单进程 + 原子写入） ---------- */
let writeChain = Promise.resolve();

function ensureData() {
  if (existsSync(DATA)) return;
  mkdirSync(dirname(DATA), { recursive: true });
  writeFileSync(DATA, JSON.stringify(SEED_POSTS, null, 2), "utf8");
}

function readPosts() {
  try {
    const j = JSON.parse(readFileSync(DATA, "utf8"));
    return Array.isArray(j) ? j : [];
  } catch {
    return SEED_POSTS.slice();
  }
}

function writePosts(posts) {
  const task = writeChain.then(() => {
    const tmp = DATA + ".tmp";
    writeFileSync(tmp, JSON.stringify(posts, null, 2), "utf8");
    renameSync(tmp, DATA);
  });
  writeChain = task.catch(() => {});
  return task;
}

/* ---------- 时间戳补全：旧数据只有 time 文案，尽量还原真实发布时间 ---------- */
const TZ_OFFSET = 8 * 60 * 60 * 1000;

function shanghaiParts(ms) {
  const d = new Date(ms + TZ_OFFSET);
  return {
    y: d.getUTCFullYear(),
    mo: d.getUTCMonth(),
    d: d.getUTCDate(),
  };
}

function fromShanghai(y, mo, d, h, mi) {
  return Date.UTC(y, mo, d, h, mi) - TZ_OFFSET;
}

function parseTimeText(text, nowMs) {
  if (!text) return null;
  const s = String(text).trim();
  if (s === "刚刚") return nowMs;
  let m;
  if ((m = s.match(/^(\d+)\s*秒前$/))) return nowMs - Number(m[1]) * 1000;
  if ((m = s.match(/^(\d+)\s*分钟前$/))) return nowMs - Number(m[1]) * 60000;
  if ((m = s.match(/^(\d+)\s*小时前$/))) return nowMs - Number(m[1]) * 3600000;
  if ((m = s.match(/^(\d+)\s*天前$/))) return nowMs - Number(m[1]) * 86400000;
  if ((m = s.match(/^(\d+)\s*个?月前$/))) return nowMs - Number(m[1]) * 30 * 86400000;
  if ((m = s.match(/^(昨天|前天)\s*(\d{1,2}):(\d{2})$/))) {
    const p = shanghaiParts(nowMs);
    const offset = m[1] === "昨天" ? 1 : 2;
    const base = new Date(Date.UTC(p.y, p.mo, p.d) - offset * 86400000);
    return fromShanghai(
      base.getUTCFullYear(),
      base.getUTCMonth(),
      base.getUTCDate(),
      Number(m[2]),
      Number(m[3])
    );
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : null;
}

function postTimestamp(p, nowMs) {
  if (p && typeof p.ts === "number" && Number.isFinite(p.ts)) return p.ts;
  // 真实动态的 id 形如 u<毫秒时间戳>-xxxx，可直接取创建时间
  if (p && typeof p.id === "string") {
    const m = p.id.match(/^u(\d{12,})-/);
    if (m) {
      const t = Number(m[1]);
      if (Number.isFinite(t) && t > 0) return t;
    }
  }
  return parseTimeText(p && p.time, nowMs);
}

function migrateTimestamps() {
  if (!existsSync(DATA)) return;
  let posts;
  try {
    posts = JSON.parse(readFileSync(DATA, "utf8"));
  } catch {
    return;
  }
  if (!Array.isArray(posts)) return;
  const now = Date.now();
  let changed = false;
  for (const p of posts) {
    if (!p || typeof p !== "object") continue;
    if (typeof p.ts === "number" && Number.isFinite(p.ts)) continue;
    const ts = postTimestamp(p, now);
    if (ts == null) continue;
    p.ts = ts;
    changed = true;
  }
  if (!changed) return;
  try {
    const tmp = DATA + ".tmp";
    writeFileSync(tmp, JSON.stringify(posts, null, 2), "utf8");
    renameSync(tmp, DATA);
    console.log(`[moments-api] 已为旧动态补全时间戳：${posts.length} 条`);
  } catch (e) {
    console.log(`[moments-api] 时间戳补全失败：${e && e.message ? e.message : e}`);
  }
}

/* ---------- 留言板数据（任何人可写，服务端记录 IP / 时间 / 位置） ---------- */
let guestbookChain = Promise.resolve();

function readMessages() {
  try {
    const j = JSON.parse(readFileSync(GUESTBOOK_DATA, "utf8"));
    return Array.isArray(j) ? j : [];
  } catch {
    return [];
  }
}

function writeMessages(list) {
  const task = guestbookChain.then(() => {
    mkdirSync(dirname(GUESTBOOK_DATA), { recursive: true });
    const tmp = GUESTBOOK_DATA + ".tmp";
    writeFileSync(tmp, JSON.stringify(list, null, 2), "utf8");
    renameSync(tmp, GUESTBOOK_DATA);
  });
  guestbookChain = task.catch(() => {});
  return task;
}

function clientIp(req) {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.trim()) return xf.split(",")[0].trim();
  const xr = req.headers["x-real-ip"];
  if (typeof xr === "string" && xr.trim()) return xr.trim();
  return req.socket.remoteAddress || "";
}

function isLocalIp(ip) {
  return !ip || /^(::1|::ffff:127\.|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|localhost)/i.test(ip);
}

// 国内可访问的 IP 归属地查询，返回 GBK 编码。失败不影响留言提交。
async function locate(ip) {
  if (isLocalIp(ip)) return "本机";
  try {
    const r = await fetch(
      `https://whois.pconline.com.cn/ipJson.jsp?ip=${encodeURIComponent(ip)}&json=true`,
      { signal: AbortSignal.timeout(4000) }
    );
    const buf = Buffer.from(await r.arrayBuffer());
    const j = JSON.parse(new TextDecoder("gbk").decode(buf));
    if (j.err) return "未知位置";
    const parts = [j.pro, j.city].filter(Boolean);
    return [...new Set(parts)].join(" ") || "未知位置";
  } catch {
    return "未知位置";
  }
}

function maskIp(ip) {
  if (!ip || isLocalIp(ip)) return ip || "未知";
  if (ip.includes(":")) return ip.split(":").slice(0, 2).join(":") + ":*";
  const p = ip.split(".");
  return p.length === 4 ? `${p[0]}.${p[1]}.*.*` : ip;
}

/* ---------- 作者鉴权 ---------- */
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", SECRET).update(body).digest("base64url");
  return body + "." + sig;
}

function verify(token) {
  if (!token || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [body, sig] = parts;
  const expect = createHmac("sha256", SECRET).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return p.role === "owner" && p.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function cookieValue(req, name) {
  const raw = req.headers.cookie || "";
  const m = raw.match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : "";
}

function isOwner(req) {
  return verify(cookieValue(req, COOKIE));
}

function setOwnerCookie(res) {
  const token = sign({ role: "owner", exp: Math.floor(Date.now() / 1000) + TTL });
  res.setHeader(
    "Set-Cookie",
    `${COOKIE}=${token}; Path=/moments-api; HttpOnly; SameSite=Lax; Max-Age=${TTL}`
  );
}

function clearOwnerCookie(res) {
  res.setHeader("Set-Cookie", `${COOKIE}=; Path=/moments-api; HttpOnly; SameSite=Lax; Max-Age=0`);
}

/* ---------- HTTP 工具 ---------- */
function json(res, code, obj) {
  res.writeHead(code, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    ...(ORIGIN ? { "access-control-allow-origin": ORIGIN, "access-control-allow-credentials": "true" } : {}),
  });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("请求体过大"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch {
        reject(new Error("请求格式错误"));
      }
    });
    req.on("error", reject);
  });
}

function cleanStr(v, max = 4000) {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function cleanMedia(v) {
  if (!Array.isArray(v)) return [];
  return v
    .filter((m) => m && m.type === "img" && typeof m.src === "string" && m.src.length <= 2000)
    .slice(0, 9)
    .map((m) => ({ type: "img", src: m.src }));
}

/* ---------- 路由 ---------- */
async function handle(req, res) {
  const u = new URL(req.url, "http://localhost");
  const path = u.pathname;

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": ORIGIN || "*",
      ...(ORIGIN ? { "access-control-allow-credentials": "true" } : {}),
      "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
      "access-control-allow-headers": "content-type",
    });
    return res.end();
  }

  // 本地联调：直接托管单个 HTML（生产不启用）
  if (!path.startsWith("/moments-api") && process.env.SERVE_HTML && req.method === "GET") {
    try {
      const html = rf(process.env.SERVE_HTML);
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(html);
    } catch {
      res.writeHead(404);
      return res.end("not found");
    }
  }

  /* ---------- 留言板：开放接口，无需登录 ---------- */
  if (path === "/guestbook-api/messages" && req.method === "GET") {
    const ip = clientIp(req);
    return json(
      res,
      200,
      readMessages().map((m) => ({
        ...m,
        ip: undefined,
        likes: undefined,
        likeCount: Array.isArray(m.likes) ? m.likes.length : 0,
        liked: Array.isArray(m.likes) && m.likes.includes(ip),
        replies: (Array.isArray(m.replies) ? m.replies : []).map((r) => ({ ...r, ip: undefined })),
      }))
    );
  }

  if (path === "/guestbook-api/messages" && req.method === "POST") {
    let body;
    try { body = await readBody(req); } catch (e) { return json(res, 400, { ok: false, error: e.message }); }
    const name = cleanStr(body.name, 24).trim();
    const text = cleanStr(body.text, 1000).trim();
    if (!name || !text) return json(res, 400, { ok: false, error: "请填写名字和留言内容" });
    const ip = clientIp(req);
    const msg = {
      id: "g" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
      name,
      text,
      ip,
      location: await locate(ip),
      ts: Date.now(),
      likes: [],
      replies: [],
    };
    const list = readMessages();
    list.unshift(msg);
    try { await writeMessages(list); } catch (e) { return json(res, 500, { ok: false, error: "保存失败" }); }
    return json(res, 200, { ok: true, message: { ...msg, ip: undefined } });
  }

  if (path === "/guestbook-api/like" && req.method === "POST") {
    let body;
    try { body = await readBody(req); } catch (e) { return json(res, 400, { ok: false, error: e.message }); }
    const id = cleanStr(body.id, 80);
    if (!id) return json(res, 400, { ok: false, error: "缺少 id" });
    const list = readMessages();
    const m = list.find((x) => x.id === id);
    if (!m) return json(res, 404, { ok: false, error: "留言不存在" });
    if (!Array.isArray(m.likes)) m.likes = [];
    const ip = clientIp(req);
    const i = m.likes.indexOf(ip);
    if (i >= 0) m.likes.splice(i, 1);
    else m.likes.push(ip);
    try { await writeMessages(list); } catch (e) { return json(res, 500, { ok: false, error: "保存失败" }); }
    return json(res, 200, { ok: true, likeCount: m.likes.length, liked: i < 0 });
  }

  if (path === "/guestbook-api/reply" && req.method === "POST") {
    let body;
    try { body = await readBody(req); } catch (e) { return json(res, 400, { ok: false, error: e.message }); }
    const id = cleanStr(body.id, 80);
    const name = cleanStr(body.name, 24).trim();
    const text = cleanStr(body.text, 500).trim();
    if (!id || !name || !text) return json(res, 400, { ok: false, error: "请填写名字和回复内容" });
    const list = readMessages();
    const m = list.find((x) => x.id === id);
    if (!m) return json(res, 404, { ok: false, error: "留言不存在" });
    if (!Array.isArray(m.replies)) m.replies = [];
    const ip = clientIp(req);
    const reply = {
      id: "r" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
      name,
      text,
      ip,
      location: await locate(ip),
      ts: Date.now(),
    };
    m.replies.push(reply);
    try { await writeMessages(list); } catch (e) { return json(res, 500, { ok: false, error: "保存失败" }); }
    return json(res, 200, { ok: true, reply: { ...reply, ip: undefined } });
  }

  if (path === "/moments-api/posts" && req.method === "GET") {
    return json(res, 200, readPosts());
  }

  if (path === "/moments-api/session" && req.method === "GET") {
    return json(res, 200, { owner: isOwner(req) });
  }

  if (path === "/moments-api/login" && req.method === "POST") {
    let body;
    try { body = await readBody(req); } catch (e) { return json(res, 400, { ok: false, error: e.message }); }
    if (!PASSWORD || cleanStr(body.password, 200) !== PASSWORD) {
      return json(res, 401, { ok: false, error: "密码错误" });
    }
    setOwnerCookie(res);
    return json(res, 200, { ok: true });
  }

  if (path === "/moments-api/logout" && req.method === "POST") {
    clearOwnerCookie(res);
    return json(res, 200, { ok: true });
  }

  if (path === "/moments-api/posts" && req.method === "POST") {
    if (!isOwner(req)) return json(res, 403, { ok: false, error: "无权限" });
    let body;
    try { body = await readBody(req); } catch (e) { return json(res, 400, { ok: false, error: e.message }); }
    const text = cleanStr(body.text, 4000);
    const media = cleanMedia(body.media);
    if (!text && !media.length) return json(res, 400, { ok: false, error: "内容为空" });
    const post = {
      id: "u" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
      text,
      media,
      loc: cleanStr(body.loc, 80),
      time: "刚刚",
      ts: Date.now(),
      likes: [],
      comments: [],
      author: { name: "游狸", avatar: "moments-assets/avatar.jpg" },
    };
    const posts = readPosts();
    posts.unshift(post);
    try { await writePosts(posts); } catch (e) { return json(res, 500, { ok: false, error: "保存失败" }); }
    return json(res, 200, { ok: true, post });
  }

  if (path === "/moments-api/posts" && req.method === "DELETE") {
    if (!isOwner(req)) return json(res, 403, { ok: false, error: "无权限" });
    const id = cleanStr(u.searchParams.get("id"), 80);
    if (!id) return json(res, 400, { ok: false, error: "缺少 id" });
    const posts = readPosts();
    const left = posts.filter((p) => p.id !== id);
    if (left.length === posts.length) return json(res, 200, { ok: true });
    try { await writePosts(left); } catch (e) { return json(res, 500, { ok: false, error: "保存失败" }); }
    return json(res, 200, { ok: true });
  }

  if (path === "/moments-api/like" && req.method === "POST") {
    let body;
    try { body = await readBody(req); } catch (e) { return json(res, 400, { ok: false, error: e.message }); }
    const id = cleanStr(body.id, 80);
    const name = cleanStr(body.name, 24).trim();
    if (!id || !name) return json(res, 400, { ok: false, error: "缺少参数" });
    const posts = readPosts();
    const p = posts.find((x) => x.id === id);
    if (!p) return json(res, 404, { ok: false, error: "动态不存在" });
    if (!Array.isArray(p.likes)) p.likes = [];
    const i = p.likes.indexOf(name);
    if (i >= 0) p.likes.splice(i, 1);
    else p.likes.push(name);
    try { await writePosts(posts); } catch (e) { return json(res, 500, { ok: false, error: "保存失败" }); }
    return json(res, 200, { ok: true, post: p });
  }

  if (path === "/moments-api/comment" && req.method === "POST") {
    let body;
    try { body = await readBody(req); } catch (e) { return json(res, 400, { ok: false, error: e.message }); }
    const id = cleanStr(body.id, 80);
    const name = cleanStr(body.name, 24).trim();
    const text = cleanStr(body.text, 1000).trim();
    if (!id || !name || !text) return json(res, 400, { ok: false, error: "缺少参数" });
    const posts = readPosts();
    const p = posts.find((x) => x.id === id);
    if (!p) return json(res, 404, { ok: false, error: "动态不存在" });
    if (!Array.isArray(p.comments)) p.comments = [];
    p.comments.push({ name, text, ts: Date.now() });
    try { await writePosts(posts); } catch (e) { return json(res, 500, { ok: false, error: "保存失败" }); }
    return json(res, 200, { ok: true, post: p });
  }

  return json(res, 404, { ok: false, error: "not found" });
}

ensureData();
migrateTimestamps();

http
  .createServer((req, res) => {
    handle(req, res).catch((e) => {
      try { json(res, 500, { ok: false, error: String(e && e.message ? e.message : e) }); } catch {}
    });
  })
  .listen(PORT, HOST, () => {
    console.log(`[moments-api] 监听 http://${HOST}:${PORT}`);
    console.log(`[moments-api] 数据文件 ${DATA}`);
    console.log(`[moments-api] 留言数据 ${GUESTBOOK_DATA}`);
    console.log(`[moments-api] 作者密码已配置: ${PASSWORD ? "是" : "否（发布/删除不可用）"}`);
  });
