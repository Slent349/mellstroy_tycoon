const express = require("express");
const { Telegraf } = require("telegraf");
const path = require("path");
const fs = require("fs").promises;
const bodyParser = require("body-parser");
const cors = require("cors");

const PORT = process.env.PORT || 3000;
const BOT_TOKEN = process.env.BOT_TOKEN || "8249482389:AAG1yz48bQHq048bGnstmdEPzHxid3e1uK4"; // <- Вставь токен в env переменную или прямо сюда (не рекомендуется)

// --- storage file ---
const USERS_FILE = path.join(__dirname, "users.json");

async function readUsers() {
  try {
    const raw = await fs.readFile(USERS_FILE, "utf8");
    return JSON.parse(raw || "{}");
  } catch (e) {
    if (e.code === "ENOENT") {
      await fs.writeFile(USERS_FILE, "{}");
      return {};
    }
    console.error("readUsers error:", e);
    return {};
  }
}

async function writeUsers(obj) {
  await fs.writeFile(USERS_FILE, JSON.stringify(obj, null, 2), "utf8");
}

// --- default user model factory ---
function createNewUser(id) {
  return {
    id,
    balance: 0,
    clickValue: 10,        // сколько даёт один тап
    cps: 0,                // coins per second (пассивный доход)
    upgrades: {},          // уровни апгрейдов
    lastSave: Date.now()
  };
}

// --- Express setup ---
const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, "public")));

// --- API: load user ---
app.post("/api/load", async (req, res) => {
  const { id } = req.body || {};
  if (!id) return res.status(400).json({ error: "no id" });
  const users = await readUsers();
  if (!users[id]) {
    users[id] = createNewUser(id);
    await writeUsers(users);
  }
  return res.json(users[id]);
});

// --- API: save user ---
app.post("/api/save", async (req, res) => {
  const user = req.body;
  if (!user || !user.id) return res.status(400).json({ error: "no user" });
  const users = await readUsers();
  users[user.id] = user;
  users[user.id].lastSave = Date.now();
  await writeUsers(users);
  return res.json({ ok: true });
});

// --- API: tap (increment on server side) ---
app.post("/api/tap", async (req, res) => {
  const { id } = req.body || {};
  if (!id) return res.status(400).json({ error: "no id" });
  const users = await readUsers();
  if (!users[id]) users[id] = createNewUser(id);
  users[id].balance += (users[id].clickValue || 10);
  await writeUsers(users);
  return res.json({ balance: users[id].balance });
});

// --- API: buy upgrade ---
app.post("/api/buy", async (req, res) => {
  const { id, upgradeKey } = req.body || {};
  if (!id || !upgradeKey) return res.status(400).json({ error: "missing params" });

  const UPGRADE_DEFS = {
    "cam": { baseCost: 500, type: "cps", value: 1 },        // камера даёт +1 cps
    "slot": { baseCost: 1200, type: "cps", value: 5 },     // новый слот +5 cps
    "mic": { baseCost: 300, type: "click", value: 5 },     // лучший микрофон +5 к тапу
    "manager": { baseCost: 2500, type: "cps", value: 20 }  // менеджер +20 cps
  };

  const users = await readUsers();
  if (!users[id]) users[id] = createNewUser(id);
  const user = users[id];
  const def = UPGRADE_DEFS[upgradeKey];
  if (!def) return res.status(400).json({ error: "bad upgrade key" });

  const currentLevel = user.upgrades[upgradeKey] || 0;
  // стоимость растёт экспоненциально
  const cost = Math.floor(def.baseCost * Math.pow(1.8, currentLevel));

  if (user.balance < cost) {
    return res.status(400).json({ error: "not enough balance", cost });
  }

  user.balance -= cost;
  user.upgrades[upgradeKey] = currentLevel + 1;

  if (def.type === "cps") {
    user.cps = (user.cps || 0) + def.value;
  } else if (def.type === "click") {
    user.clickValue = (user.clickValue || 10) + def.value;
  }

  user.lastSave = Date.now();
  await writeUsers(users);
  return res.json({ ok: true, user, cost });
});

// --- basic route ---
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// --- start server ---
app.listen(PORT, () => {
  console.log(`✅ Сервер запущен: http://localhost:${PORT}`);
});

// --- Telegram bot (optional) ---
if (BOT_TOKEN) {
  try {const bot = new Telegraf(BOT_TOKEN);

    bot.start((ctx) => {
      const tgId = ctx.from && ctx.from.id;
      const url = process.env.HOST_URL || `https://mellstroy-tycoon.onrender.com`; // на деплое пропиши HOST_URL
      // web_app откроет URL, и сюда можно добавить ?tgid=...
      ctx.reply("🎰 Добро пожаловать в Melstroy Casino Tycoon!", {
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "▶️ Играть",
                web_app: {
                  url: `${url}?tgId=${tgId}` // если Telegram-клиент поддерживает WebApp — будет передан tgid
                }
              }
            ],
            [{ text: "📈 Мой профиль", callback_data: "profile" }]
          ]
        }
      });
    });

    bot.launch().then(() => console.log("🤖 Telegram bot запущен"));
  } catch (e) {
    console.error("Bot launch error:", e);
  }
} else {
  console.log("⚠️ BOT_TOKEN не указан — бот не запущен. Установи BOT_TOKEN в env, чтобы бот работал.");
}