const STORAGE_KEY = "pass-the-parcel";
const TOPIC_PATTERN = /^[-_A-Za-z0-9]{1,64}$/;
const MUSIC_CANDIDATES = [
  "music.mp3",
  "music.ogg",
  "music.wav",
  "music.m4a",
  "music.aac",
  "audio/music.mp3",
  "audio/music.ogg",
  "audio/music.wav",
  "audio/music.m4a",
];

const audio = new Audio();
audio.loop = true;
audio.preload = "auto";
audio.playsInline = true;

const el = {
  stage: document.querySelector("#stage"),
  status: document.querySelector("#status"),
  detail: document.querySelector("#detail"),
  clock: document.querySelector("#clock"),
  timeToggle: document.querySelector("#time-toggle"),
  play: document.querySelector("#play"),
  min: document.querySelector("#min"),
  max: document.querySelector("#max"),
  rangeError: document.querySelector("#range-error"),
  music: document.querySelector("#music-label"),
  file: document.querySelector("#file"),
  stop: document.querySelector("#stop"),
  hookUrl: document.querySelector("#hook-url"),
  curl: document.querySelector("#curl"),
  topic: document.querySelector("#topic"),
  topicError: document.querySelector("#topic-error"),
  hookState: document.querySelector("#hook-state"),
  hookDot: document.querySelector("#hook-dot"),
  hookNote: document.querySelector("#hook-note"),
  copy: document.querySelector("#copy"),
  test: document.querySelector("#test-hook"),
};

const params = new URLSearchParams(location.search);
const saved = loadSettings();

let state = "idle";
let timer = 0;
let topicTimer = 0;
let starting = false;
let unlocked = false;
let pending = false;
let source = null;
let hookStatus = "connecting";
let notice = "";
let trackName = "";
let musicSearch = "searching";
let chosenByUser = false;
let deal = [];
let dealKey = "";
let showTime = saved.showTime === true;
let burstSeconds = 0;
let burstStartedAt = 0;
let clockTicker = 0;

el.min.value = params.get("min") || saved.min || "3";
el.max.value = params.get("max") || saved.max || "15";
el.topic.value = validTopic(params.get("topic")) || saved.topic || createTopic();

el.play.addEventListener("click", () => {
  pending = false;
  beginPlaying();
});
el.stop.addEventListener("click", stopAndRewind);
el.min.addEventListener("input", onRangeInput);
el.max.addEventListener("input", onRangeInput);
el.topic.addEventListener("input", onTopicInput);
el.file.addEventListener("change", onFile);
el.copy.addEventListener("click", copyEndpoint);
el.test.addEventListener("click", sendTest);
el.timeToggle.addEventListener("click", () => {
  showTime = !showTime;
  persist();
  syncClock();
});

render();
connectWebhook(currentTopic());
findMusic();

function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

function persist() {
  const previous = loadSettings();
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      min: el.min.value,
      max: el.max.value,
      topic: currentTopic() || previous.topic || "",
      showTime,
    }),
  );
}

function createTopic() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const slug = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `ptp-${slug}`;
}

function validTopic(value) {
  const topic = (value || "").trim();
  return TOPIC_PATTERN.test(topic) ? topic : "";
}

function currentTopic() {
  return validTopic(el.topic.value);
}

function endpoint(topic) {
  return `https://ntfy.sh/${topic}`;
}

function readRange() {
  const min = Number(el.min.value);
  const max = Number(el.max.value);
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { error: "Enter both lengths in seconds." };
  }
  if (min < 1 || max < 1) return { error: "Use at least 1 second." };
  if (min > 3600 || max > 3600) return { error: "Keep each value at 3600 seconds or less." };
  if (min > max) return { error: "Minimum must be less than or equal to maximum." };
  return { min, max };
}

function onRangeInput() {
  persist();
  render();
}

function onTopicInput() {
  persist();
  render();
  clearTimeout(topicTimer);
  const topic = currentTopic();
  if (!topic) return;
  topicTimer = window.setTimeout(() => connectWebhook(topic), 350);
}

async function findMusic() {
  for (const path of MUSIC_CANDIDATES) {
    if (chosenByUser) return;
    if (await musicExists(path)) {
      if (chosenByUser) return;
      musicSearch = "ready";
      setTrack(path, path);
      return;
    }
  }
  if (chosenByUser) return;
  musicSearch = "missing";
  trackName = "";
  render();
}

async function musicExists(path) {
  try {
    const response = await fetch(path, { method: "HEAD", cache: "no-store" });
    if (!response.ok) return false;
    const type = (response.headers.get("content-type") || "").toLowerCase();
    return !type.includes("text/html");
  } catch {
    return false;
  }
}

function setTrack(src, name) {
  if (audio.src.startsWith("blob:")) URL.revokeObjectURL(audio.src);
  audio.src = src;
  trackName = name;
  stopAndRewind();
}

function onFile() {
  const file = el.file.files && el.file.files[0];
  if (!file) return;
  chosenByUser = true;
  setTrack(URL.createObjectURL(file), file.name);
}

function clearTimer() {
  if (timer) clearTimeout(timer);
  timer = 0;
}

function stopAndRewind() {
  clearTimer();
  audio.pause();
  audio.currentTime = 0;
  state = "idle";
  pending = false;
  burstSeconds = 0;
  burstStartedAt = 0;
  render();
}

async function beginPlaying() {
  if (state === "playing" || starting) return;
  const range = readRange();
  notice = "";
  if (range.error || !audio.src) {
    render();
    return;
  }

  starting = true;
  clearTimer();
  state = "playing";
  render();

  try {
    await audio.play();
    unlocked = true;
    pending = false;
    const seconds = nextBurstSeconds(range.min, range.max);
    burstSeconds = seconds;
    burstStartedAt = performance.now();
    timer = window.setTimeout(pauseForPass, seconds * 1000);
  } catch {
    audio.pause();
    state = audio.currentTime > 0 ? "paused" : "idle";
    notice = "Press Play so the browser can allow sound.";
  } finally {
    starting = false;
    render();
  }
}

function pauseForPass() {
  timer = 0;
  if (state !== "playing") return;
  audio.pause();
  state = "paused";
  render();
}

function connectWebhook(topic) {
  if (source) source.close();
  hookStatus = "connecting";
  render();
  source = new EventSource(`${endpoint(topic)}/sse`);
  source.onopen = () => {
    hookStatus = "listening";
    render();
  };
  source.onerror = () => {
    hookStatus = "reconnecting";
    render();
  };
  source.onmessage = (event) => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!data || data.event !== "message") return;
    onWebhook();
  };
}

function onWebhook() {
  if (!audio.src) {
    notice = "Webhook received. Add a music file first.";
    render();
    return;
  }
  if (state === "playing" || starting) return;
  if (!unlocked) {
    pending = true;
    notice = "Webhook received. Press Play once so sound is allowed, then webhooks can start it on their own.";
    render();
    return;
  }
  notice = "";
  beginPlaying();
}

async function sendTest() {
  const topic = currentTopic();
  if (!topic) return;
  el.hookNote.textContent = "Sending…";
  try {
    const response = await fetch(endpoint(topic), { method: "POST", body: "play" });
    if (!response.ok) throw new Error(String(response.status));
    el.hookNote.textContent = "Sent.";
  } catch {
    el.hookNote.textContent = "The webhook address could not be reached.";
  }
}

async function copyEndpoint() {
  const topic = currentTopic();
  if (!topic) return;
  const url = endpoint(topic);
  try {
    await navigator.clipboard.writeText(url);
    el.copy.textContent = "Copied";
  } catch {
    el.copy.textContent = "Copy failed";
  }
  window.setTimeout(() => {
    el.copy.textContent = "Copy address";
  }, 1500);
}

function randomUnit() {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0] / 4294967296;
}

function nextBurstSeconds(min, max) {
  if (!(max > min)) return min;
  const key = `${min}:${max}`;
  if (dealKey !== key) {
    dealKey = key;
    deal = [];
  }
  if (deal.length === 0) {
    deal = [0, 1, 2, 3];
    for (let index = deal.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(randomUnit() * (index + 1));
      const hold = deal[index];
      deal[index] = deal[swapIndex];
      deal[swapIndex] = hold;
    }
  }
  const slice = deal.pop();
  const width = (max - min) / 4;
  return min + (slice + randomUnit()) * width;
}

function burstPhrase(range) {
  if (range.min === range.max) return `exactly ${range.min} seconds`;
  return `a random ${range.min}–${range.max} seconds`;
}

function formatSeconds(seconds) {
  return `${Math.max(0, seconds).toFixed(1)}s`;
}

function stopClockTicker() {
  if (clockTicker) clearInterval(clockTicker);
  clockTicker = 0;
}

function paintClock() {
  if (state === "playing" && burstStartedAt) {
    const elapsed = Math.min(burstSeconds, (performance.now() - burstStartedAt) / 1000);
    el.clock.textContent = `${formatSeconds(elapsed)} of ${formatSeconds(burstSeconds)}`;
    return;
  }
  if ((state === "paused" || state === "idle") && burstSeconds) {
    el.clock.textContent = `Played for ${formatSeconds(burstSeconds)}`;
    return;
  }
  el.clock.textContent = "0.0s";
}

function syncClock() {
  el.clock.hidden = !showTime;
  el.timeToggle.textContent = showTime ? "Hide time" : "Show time";
  el.timeToggle.setAttribute("aria-pressed", showTime ? "true" : "false");
  if (!showTime || state !== "playing") stopClockTicker();
  if (!showTime) return;
  paintClock();
  if (state === "playing" && !clockTicker) {
    clockTicker = window.setInterval(paintClock, 100);
  }
}

function render() {
  const range = readRange();
  const topic = currentTopic();
  const hasMusic = Boolean(audio.src);

  el.stage.classList.remove("is-idle", "is-playing", "is-paused");
  el.stage.classList.add(state === "playing" ? "is-playing" : state === "paused" ? "is-paused" : "is-idle");

  el.play.disabled = state === "playing" || !hasMusic || Boolean(range.error);
  el.play.textContent = state === "playing" ? "Playing" : "Play";

  if (!hasMusic && musicSearch === "searching") {
    el.status.textContent = "Looking for a song…";
  } else if (!hasMusic) {
    el.status.textContent = "Add a song, then press play.";
  } else if (state === "playing") {
    el.status.textContent = "Music is playing";
  } else if (state === "paused") {
    el.status.textContent = "Pass it on";
  } else if (pending) {
    el.status.textContent = "Ready for the first play";
  } else {
    el.status.textContent = "Ready";
  }

  if (notice) {
    el.detail.textContent = notice;
  } else if (!hasMusic) {
    el.detail.textContent = "Name the file music.mp3, or choose one from this device.";
  } else if (range.error) {
    el.detail.textContent = range.error;
  } else if (state === "paused") {
    el.detail.textContent = "Press Play, or send the webhook, and it carries on.";
  } else if (state === "playing") {
    el.detail.textContent = `It will pause after ${burstPhrase(range)}.`;
  } else {
    el.detail.textContent = `Each burst lasts ${burstPhrase(range)}, then waits.`;
  }

  el.rangeError.hidden = !range.error;
  el.rangeError.textContent = range.error || "";

  if (trackName) el.music.textContent = `Using ${trackName}`;
  else if (musicSearch === "searching") el.music.textContent = "Looking for a song…";
  else el.music.textContent = "No music file found yet.";

  el.topicError.hidden = Boolean(topic);
  el.topicError.textContent = topic ? "" : "Use 1–64 letters, numbers, hyphens, or underscores.";

  if (topic) {
    const url = endpoint(topic);
    el.hookUrl.textContent = url;
    el.curl.textContent = `curl -d play ${url}`;
  }

  const hookLabel = {
    connecting: "Connecting",
    listening: "Listening for a webhook",
    reconnecting: "Reconnecting",
  };
  el.hookState.textContent = hookLabel[hookStatus] || "Connecting";
  el.hookDot.classList.toggle("is-on", hookStatus === "listening");
  el.hookDot.classList.toggle("is-off", hookStatus === "reconnecting");

  if (state === "playing") document.title = "Playing · Pass the Parcel";
  else if (state === "paused") document.title = "Pass it on · Pass the Parcel";
  else document.title = "Pass the Parcel";

  syncClock();
}
