const express = require("express");
const http = require("http");
const WebSocket = require("ws");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const fetch = require("node-fetch");
const path = require("path");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const CLIENT_ID = process.env.DISCORD_CLIENT_ID;
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET;
const SERVER_ID = process.env.DISCORD_SERVER_ID;
const JWT_SECRET = process.env.JWT_SECRET || "bftac-secret-2024";
const BASE_URL = process.env.BASE_URL || "https://roblox-proxy-ten-snowy.vercel.app";
const REDIRECT_URI = `${BASE_URL}/auth/callback`;

app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "../public")));

// ── Auth Discord ─────────────────────────────────────────────────────────────
app.get("/auth/login", (req, res) => {
  const url = `https://discord.com/oauth2/authorize?client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&response_type=code&scope=identify+guilds+guilds.members.read`;
  res.redirect(url);
});

app.get("/auth/callback", async (req, res) => {
  const { code } = req.query;
  if (!code) return res.redirect("/?error=no_code");
  try {
    const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) return res.redirect("/?error=token_failed");

    const userRes = await fetch("https://discord.com/api/users/@me", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const user = await userRes.json();

    // intentar obtener rango del servidor
    let serverRank = "Bombero";
    let serverNick = user.username;
    try {
      const memberRes = await fetch(`https://discord.com/api/users/@me/guilds/${SERVER_ID}/member`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const member = await memberRes.json();
      if (member.nick) serverNick = member.nick;
    } catch (e) {}

    const payload = {
      id: user.id,
      username: serverNick || user.username,
      avatar: user.avatar
        ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`
        : `https://cdn.discordapp.com/embed/avatars/0.png`,
      rank: serverRank,
      discriminator: user.discriminator,
    };

    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: "7d" });
    res.cookie("bftac_token", token, { httpOnly: true, maxAge: 7 * 24 * 3600 * 1000 });
    res.redirect("/app");
  } catch (e) {
    console.error(e);
    res.redirect("/?error=auth_failed");
  }
});

app.get("/auth/me", (req, res) => {
  const token = req.cookies.bftac_token;
  if (!token) return res.json({ error: "not_logged_in" });
  try {
    const user = jwt.verify(token, JWT_SECRET);
    res.json(user);
  } catch {
    res.json({ error: "invalid_token" });
  }
});

app.get("/auth/logout", (req, res) => {
  res.clearCookie("bftac_token");
  res.redirect("/");
});

// ── API datos ─────────────────────────────────────────────────────────────────
// Base de datos en memoria (en producción usarías una DB real)
const db = {
  personal: [],
  sanciones: [],
  rangos: [
    { id: 1, nombre: "Bombero Forestal", nivel: 1, color: "#4a9eff", icono: "🔵", permisos: ["radio", "fichas"] },
    { id: 2, nombre: "Cabo de Brigada",  nivel: 2, color: "#22c55e", icono: "🟢", permisos: ["radio", "fichas", "sanciones_leve"] },
    { id: 3, nombre: "Sargento",         nivel: 3, color: "#f59e0b", icono: "🟡", permisos: ["radio", "fichas", "sanciones", "rangos_ver"] },
    { id: 4, nombre: "Teniente",         nivel: 4, color: "#ff6b00", icono: "🟠", permisos: ["radio", "fichas", "sanciones", "rangos"] },
    { id: 5, nombre: "Capitán",          nivel: 5, color: "#ef4444", icono: "🔴", permisos: ["todo"] },
    { id: 6, nombre: "Jefe de Servicio", nivel: 6, color: "#a855f7", icono: "🟣", permisos: ["todo"] },
  ],
  sesiones: {},
};

app.get("/api/personal", auth, (req, res) => res.json(db.personal));
app.get("/api/rangos", auth, (req, res) => res.json(db.rangos));
app.get("/api/sanciones", auth, (req, res) => res.json(db.sanciones));

app.post("/api/personal/entrada", auth, (req, res) => {
  const user = req.user;
  const existing = db.personal.find(p => p.id === user.id);
  const now = new Date().toISOString();
  if (existing) {
    existing.estado = "activo";
    existing.entrada = now;
  } else {
    db.personal.push({ ...user, estado: "activo", entrada: now, salida: null });
  }
  broadcast({ type: "personal_update", personal: db.personal });
  res.json({ ok: true });
});

app.post("/api/personal/salida", auth, (req, res) => {
  const user = req.user;
  const existing = db.personal.find(p => p.id === user.id);
  const now = new Date().toISOString();
  if (existing) {
    existing.estado = "fuera";
    existing.salida = now;
  }
  broadcast({ type: "personal_update", personal: db.personal });
  res.json({ ok: true });
});

app.post("/api/sanciones", auth, (req, res) => {
  const { sancionadoId, tipo, descripcion } = req.body;
  const sancion = {
    id: Date.now(),
    sancionadoId,
    sancionadoNombre: req.body.sancionadoNombre,
    tipo,
    descripcion,
    puestaPor: req.user.username,
    puestaPorId: req.user.id,
    fecha: new Date().toISOString(),
  };
  db.sanciones.push(sancion);
  broadcast({ type: "sancion_nueva", sancion });
  res.json({ ok: true, sancion });
});

app.delete("/api/sanciones/:id", auth, (req, res) => {
  db.sanciones = db.sanciones.filter(s => s.id != req.params.id);
  broadcast({ type: "sanciones_update", sanciones: db.sanciones });
  res.json({ ok: true });
});

app.post("/api/rangos/asignar", auth, (req, res) => {
  const { userId, rangoId } = req.body;
  const p = db.personal.find(p => p.id === userId);
  if (p) {
    p.rangoId = rangoId;
    const rango = db.rangos.find(r => r.id === rangoId);
    p.rank = rango ? rango.nombre : "Bombero Forestal";
    broadcast({ type: "personal_update", personal: db.personal });
  }
  res.json({ ok: true });
});

// ── WebSocket señalización WebRTC ─────────────────────────────────────────────
const clients = new Map(); // ws → { user, channel }

wss.on("connection", (ws, req) => {
  // extraer token de la cookie
  const cookieHeader = req.headers.cookie || "";
  const tokenMatch = cookieHeader.match(/bftac_token=([^;]+)/);
  let user = null;
  if (tokenMatch) {
    try { user = jwt.verify(tokenMatch[1], JWT_SECRET); } catch {}
  }
  if (!user) { ws.close(); return; }

  clients.set(ws, { user, channel: null });
  console.log(`[WS] Conectado: ${user.username}`);

  // notificar a todos que alguien entró
  broadcast({ type: "user_joined", user: { id: user.id, username: user.username, avatar: user.avatar } });

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const client = clients.get(ws);

    switch (msg.type) {
      case "join_channel":
        client.channel = msg.channel; // "general" | "brigada" | "mando"
        broadcastChannel({ type: "user_channel", userId: user.id, channel: msg.channel });
        break;

      case "leave_channel":
        client.channel = null;
        broadcastChannel({ type: "user_channel", userId: user.id, channel: null });
        break;

      case "webrtc_offer":
      case "webrtc_answer":
      case "webrtc_ice":
        // señalización WebRTC peer-to-peer
        const target = [...clients.entries()].find(([, c]) => c.user.id === msg.targetId);
        if (target) {
          target[0].send(JSON.stringify({ ...msg, fromId: user.id, fromName: user.username }));
        }
        break;

      case "ptt_start":
        // avisar al canal que alguien está hablando
        broadcastToChannel(msg.channel, { type: "ptt_active", userId: user.id, username: user.username, channel: msg.channel }, ws);
        break;

      case "ptt_end":
        broadcastToChannel(msg.channel, { type: "ptt_released", userId: user.id, channel: msg.channel }, ws);
        break;

      case "ping":
        ws.send(JSON.stringify({ type: "pong" }));
        break;
    }
  });

  ws.on("close", () => {
    clients.delete(ws);
    broadcast({ type: "user_left", userId: user.id });
    console.log(`[WS] Desconectado: ${user.username}`);
  });

  // enviar lista de usuarios conectados
  ws.send(JSON.stringify({
    type: "users_online",
    users: [...clients.values()].map(c => ({ id: c.user.id, username: c.user.username, avatar: c.user.avatar, channel: c.channel }))
  }));
});

function broadcast(msg) {
  const data = JSON.stringify(msg);
  clients.forEach((_, ws) => { if (ws.readyState === WebSocket.OPEN) ws.send(data); });
}

function broadcastChannel(msg) {
  const data = JSON.stringify(msg);
  clients.forEach((_, ws) => { if (ws.readyState === WebSocket.OPEN) ws.send(data); });
}

function broadcastToChannel(channel, msg, exclude) {
  const data = JSON.stringify(msg);
  clients.forEach((client, ws) => {
    if (ws !== exclude && ws.readyState === WebSocket.OPEN && client.channel === channel) {
      ws.send(data);
    }
  });
}

// ── Middleware auth ───────────────────────────────────────────────────────────
function auth(req, res, next) {
  const token = req.cookies.bftac_token;
  if (!token) return res.status(401).json({ error: "No autenticado" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Token inválido" });
  }
}

// ── Rutas HTML ────────────────────────────────────────────────────────────────
app.get("/app", (req, res) => {
  res.sendFile(path.join(__dirname, "../public/app.html"));
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "../public/index.html"));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`BF-TAC corriendo en puerto ${PORT}`));
