// ====== конфиг ======
const API_ROOT = ""; // если сервер и фронт на одном хосте, оставь пустым; иначе укажи https://your-host
const SAVE_INTERVAL = 15000; // автосохранение каждые 15 сек
// =====================

/*
User model:
{
  id: string,
  balance: number,
  clickValue: number,
  cps: number,
  upgrades: { cam: n, slot: n, mic: n, manager: n },
  lastSave: timestamp
}
*/

function $(sel){ return document.querySelector(sel); }

let player = null;

// utility: get query param
function getQueryParam(name){
  const params = new URLSearchParams(window.location.search);
  return params.get(name);
}

// generate random id for local use
function makeId(len = 10){
  const s = "abcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for(let i=0;i<len;i++) out += s[Math.floor(Math.random()*s.length)];
  return out;
}

// init UI
const balanceEl = $("#balance");
const cpsEl = $("#cps");
const playerIdEl = $("#playerId");
const tapBtn = $("#tapBtn");
const shopItemsEl = $("#shopItems");
const saveBtn = $("#saveBtn");
const loadBtn = $("#loadBtn");
const resetBtn = $("#resetBtn");
const tapAnim = $("#tapAnim");

// shop defs (must match server keys)
const SHOP = {
  cam: { key:"cam", title: "Камера 2.0", desc: "Больше качества — больше донатов", baseCost: 500 },
  slot: { key:"slot", title: "Новый слот", desc: "Добавляет игровые слоты — зрители играют", baseCost: 1200 },
  mic: { key:"mic", title: "Микрофон Pro", desc: "Лучше слышно — донаты растут", baseCost: 300 },
  manager: { key:"manager", title: "Менеджер", desc: "Нанял менеджера — всё автоматом", baseCost: 2500 }
};

// render shop cards
function renderShop(user) {
  shopItemsEl.innerHTML = "";
  Object.values(SHOP).forEach(def => {
    const level = (user.upgrades && user.upgrades[def.key]) || 0;
    const cost = Math.floor(def.baseCost * Math.pow(1.8, level));
    const div = document.createElement("div");
    div.className = "shop-card";
    div.innerHTML = `
      <strong>${def.title}</strong>
      <div style="font-size:13px;opacity:0.8;margin:6px 0">${def.desc}</div>
      <div>Уровень: ${level}</div>
      <div>Цена: ${cost} ₽</div>
      <button data-key="${def.key}">Купить</button>
    `;
    shopItemsEl.appendChild(div);
  });

  // attach click
  shopItemsEl.querySelectorAll("button").forEach(b=>{
    b.addEventListener("click", async (ev)=>{
      const key = b.getAttribute("data-key");
      await buyUpgrade(key);
    });
  });
}

function updateUI() {
  balanceEl.textContent = Math.floor(player.balance);
  cpsEl.textContent = (player.cps || 0);
  playerIdEl.textContent = player.id;
}

// local save/load
function localSave() {
  localStorage.setItem("mct_player", JSON.stringify(player));
}

function localLoad() {
  const raw = localStorage.getItem("mct_player");
  if (raw) {
    try {
      player = JSON.parse(raw);
      return true;
    } catch(e){}
  }
  return false;
}

// server load
async function serverLoad() {
  try {
    const resp = await fetch(API_ROOT + "/api/load", {
      method: "POST",
      headers: { "Content-Type":"application/json" },
      body: JSON.stringify({ id: player.id })
    });
    if (!resp.ok) {
      const txt = await resp.text();
      console.warn("serverLoad failed:", txt);
      return false;
    }
    const data = await resp.json();
    player = data;
    return true;
  } catch(e) {
    console.error("serverLoad err", e);
    return false;
  }
}

// server save
async function serverSave() {
  try {
    const resp = await fetch(API_ROOT + "/api/save", {
      method: "POST",
      headers: { "Content-Type":"application/json" },
      body: JSON.stringify(player)
    });
    if (!resp.ok) {
      console.warn("serverSave failed");
    }
  } catch(e) {
    console.error("serverSave err", e);
  }
}

// server tap (atomic tap on server)
async function serverTap() {
  try {
    const resp = await fetch(API_ROOT + "/api/tap", {
      method: "POST",
      headers: { "Content-Type":"application/json" },
      body: JSON.stringify({ id: player.id })
    });
    if (resp.ok) {
      const data = await resp.json();
      player.balance = data.balance;
      updateUI();
    }
  } catch(e) {
    console.error("serverTap err", e);
  }
}

// buy upgrade on server
async function buyUpgrade(key) {
  try {
    const resp = await fetch(API_ROOT + "/api/buy", {
      method: "POST",
      headers: { "Content-Type":"application/json" },
      body: JSON.stringify({ id: player.id, upgradeKey: key })
    });
    const data = await resp.json();
    if (!resp.ok) {
      alert(data.error || "Ошибка покупки");
      return;
    }
    player = data.user;
    localSave();
    updateUI();
    renderShop(player);
  } catch(e) {
    console.error("buyUpgrade err", e);
  }
}

// handle tap (local + animate)
tapBtn.addEventListener("click", async () => {
  // quick local increment for visual feedback
  player.balance += (player.clickValue || 10);
  updateUI();
  animateTap();

  // try to notify server in background (best-effort)
  if (API_ROOT !== null) {
    serverTap();
  }
  localSave();
});

// simple animation
function animateTap() {
  tapAnim.textContent = "+ " + (player.clickValue || 10);
  tapAnim.style.opacity = 1;
  tapAnim.style.transform = "translateY(-10px)";
  setTimeout(()=> {
    tapAnim.style.opacity = 0;
    tapAnim.style.transform = "translateY(0px)";
  }, 700);
}

// passive income loop
setInterval(() => {
  if (!player) return;
  const gain = player.cps || 0;
  if (gain > 0) {
    player.balance += gain;
    updateUI();
    localSave();
  }
}, 1000);

// autosave to server periodically
setInterval(() => {
  if (!player) return;
  serverSave();
}, SAVE_INTERVAL);

// buttons
saveBtn.addEventListener("click", async ()=> {
  await serverSave();
  alert("Сохранено на сервере (если сервер доступен)");
});

loadBtn.addEventListener("click", async ()=> {
  const ok = await serverLoad();
  if (ok) {
    localSave();
    updateUI();
    renderShop(player);
    alert("Загружено с сервера.");
  } else {
    alert("Не удалось загрузить с сервера.");
  }
});

resetBtn.addEventListener("click", ()=> {
  if (!confirm("Сбросить прогресс локально?")) return;
  localStorage.removeItem("mct_player");
  initPlayer(true);
});

// init player: try URL tgid, then local, else new id
async function initPlayer(forceNew = false) {
  const tgid = getQueryParam("tgid");
  if (tgid) {
    // use Telegram id as player id
    player = { id: "tg_" + tgid };
  } else if (!forceNew && localLoad()) {
    // loaded from local storage
  } else {
    // generate new local id
    player = { id: "user_" + makeId(), balance: 0, clickValue: 10, cps: 0, upgrades: {} };
  }

  // try to sync with server if available
  try {
    const ok = await serverLoad();
    if (!ok) {
      // server not available — keep local
      if (!player) {
        // ensure player is set
        player = player || { id: "user_" + makeId(), balance: 0, clickValue: 10, cps: 0, upgrades: {} };
      }
    }
  } catch(e){
    // server unreachable
  }

  updateUI();
  renderShop(player);
  localSave();
}

// start
initPlayer();