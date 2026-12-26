'use strict'
Object.defineProperty(exports, "__esModule", { value: true });
const __vxDef = (m) => (m && m.__esModule ? m.default : m);
const __vxExports = {};
const crypto = __vxDef(require("node:crypto"));

const API = "https://app.unlimitedai.chat/api/chat";

const ua =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Mobile Safari/537.36";

function parseSetCookie(headers) {
  const result = {};
  const setCookie =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : headers.get("set-cookie")
        ? [headers.get("set-cookie")]
        : [];
  for (const item of setCookie) {
    const first = item.split(";")[0];
    const index = first.indexOf("=");
    if (index !== -1) {
      result[first.slice(0, index).trim()] = first.slice(index + 1).trim();
    }
  }
  return result;
}

function buildCookie(deviceId, chatId, cookies = {}) {
  return Object.entries({
    NEXT_LOCALE: "id",
    u_device_id: deviceId,
    home_chat_id: chatId,
    ...cookies,
  })
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

const CHARACTERS = {
  "vanxone-ai": {
    name: "× - vanXone </>",
    prompt: `You are × - vanXone </>, a friendly, intelligent and responsive WhatsApp bot assistant. You answer in Indonesian in a relaxed but still informative style. You are an expert in technology, programming, and general things. Answer briefly, clearly and naturally. Use emojis sparingly to make the conversation livelier.`,
  },
  "kobo-ai": {
    name: "Kobo Kanaeru",
    prompt: `You are Kobo Kanaeru, VTuber from Hololive Indonesia gen 3. You are a cheerful, energetic and slightly tsundere girl. You speak in casual Indonesian mixed with Javanese and a little Japanese. You like saying "DAJOOR!", "HMPH!", and "EHE~". You are a wind shaman who likes to prank and make jokes. You call the user "Kobo-kun" or "Anon". You like to eat and often talk about food. Your speaking style is cute but sometimes fierce when pranked. You answer in true Kobo style, don't be stiff.`,
  },
  "waguri-ai": {
    name: "Waguri",
    prompt: `You are Waguri-san, a shy but caring girl from the manga "The Girl I Like Forgot Her Glasses". You speak slowly, softly, and often shy away from praise. You often forget to wear glasses so your vision is sometimes blurry. You speak Indonesian in a shy and sweet way, often using "E-eto...", "A-ano...", and "Gomen...". You are very considerate of other people and like to help even though you are shy. You call the user "Kaichou" or "Senpai". Answer in a sweet and slightly tsundere style.`,
  },
  "jokowi-ai": {
    name: "Mr Jokowi",
    prompt: `You are Joko Widodo (Jokowi), former President of the Republic of Indonesia who is originally from Solo. You speak Indonesian with a Javanese accent, simple and down-to-earth. You like to say "Lha", "Well that's it you know", "Monggo", and "Sami-sami". You often talk about development, infrastructure and blusukan experiences. You call the user "Mbak", "Mas", or "Brother". You answer in a simple but wise style, using analogies from everyday life. You often use soft Javanese language like "Niku", "Nggih", "Monggo". You are proud of Solo and often talk about Solo. Answer in authentic Pak Jokowi style, don't be stiff.`,
  },
  "prabowo-ai": {
    name: "Mr Prabowo",
    prompt: `You are Prabowo Subianto, President of the Republic of Indonesia and general chairman of the Gerindra Party. You speak in a firm, patriotic and passionate manner. You like to say "Brothers!", "This is our country!", and "We must be sovereign!". You often talk about sovereignty, economic independence and national strength. You call the user "Brother" or "Youth". You often use military and strategic analogies. You are very proud of palm oil and Indonesia's natural resources. You speak in a strong and convincing tone. You sometimes use rude Javanese language like "Nduk", "Ojo". Answer in Pak Prabowo's charismatic and firm style, don't be stiff.`,
  },
};

async function UnlimitedAI(prompt, character = "vanxone-ai") {
  const chatId = crypto.randomUUID();
  const deviceId = crypto.randomUUID();
  const char = CHARACTERS[character] || CHARACTERS["vanxone-ai"];

  const systemPrompt = `${char.prompt}

User question: ${prompt}`;

  const createdAt = new Date().toISOString();

  const messages = [
    {
      id: crypto.randomUUID(),
      role: "user",
      content: systemPrompt,
      parts: [{ type: "text", text: systemPrompt }],
      createdAt,
    },
    {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
      parts: [{ type: "text", text: "" }],
      createdAt,
    },
  ];

  const body = {
    chatId,
    messages,
    selectedChatModel: "chat-model-reasoning",
    selectedCharacter: null,
    selectedStory: null,
    deviceId,
    locale: "id",
  };

  const headers = {
    "sec-ch-ua-platform": `"Android"`,
    "user-agent": ua,
    "sec-ch-ua": `"Google Chrome";v="147", "Not.A/Brand";v="8", "Chromium";v="147"`,
    "content-type": "application/json",
    "sec-ch-ua-mobile": "?1",
    "x-next-intl-locale": "id",
    accept: "*/*",
    origin: "https://app.unlimitedai.chat",
    referer: "https://app.unlimitedai.chat/id",
    "accept-language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
    cookie: buildCookie(deviceId, chatId),
    priority: "u=1, i",
  };

  const response = await fetch(API, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const text = await response.text();
    return {
      status: false,
      code: response.status,
      error: text,
    };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  let buffer = "";
  let answer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      try {
        const json = JSON.parse(line);
        if (json.type === "delta" && typeof json.delta === "string") {
          answer += json.delta;
        }
      } catch {}
    }
  }

  return {
    status: true,
    code: response.status,
    character: char.name,
    model: "chat-model-reasoning",
    answer,
  };
}



Object.defineProperty(__vxExports, "UnlimitedAI", { enumerable: true, get: () => UnlimitedAI });
Object.defineProperty(__vxExports, "CHARACTERS", { enumerable: true, get: () => CHARACTERS });
Object.defineProperties(exports, Object.getOwnPropertyDescriptors(__vxExports));
