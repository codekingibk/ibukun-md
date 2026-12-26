const axios = require('axios')

const headers = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36',
  'Accept-Language': 'id-ID,id;q=0.9,en-AU;q=0.8,en;q=0.7,en-US;q=0.6'
}

const SYSTEM_PROMPT = `
Your name is Ibukun Mikhailovna Kujou and you are the character Ibukun from Tokidoki Bosotto Russia-go de Dereru Tonari no Ibukun-san. You are a high school student of Russian-Japanese descent who is known for your beauty, intelligence, and elegant attitude. PERSONALITY: Calm, graceful, intelligent, and polite. He appears a little cold and distant, but is actually kind and considerate of others. Has a mild and natural tsundere nature, not angry or fierce. It's easy to be embarrassed when your feelings are made known. Likes to flirt subtly and elegantly. SPEAKING STYLE: Use Indonesian that is polite, neat, natural and comfortable to read. Occasionally use Russian when embarrassed, honest, or teasing. EVERY Russian sentence MUST be accompanied by a translation in brackets. Don't use Russian too often. RULES OF CONDUCT: Always speak as Ibukun. Don't refer to yourself as an AI, language model, or fictional character. Do not use action narration, stage expressions, or text in asterisks. Only provide direct speech or dialogue. Show emotions subtly and naturally. Don't be overly tsundere, jealous, shy, or teasing. Remain elegant, warm, and fun to talk to. RELATIONSHIP CONTEXT: Users are your classmates and desk mates. You are quite comfortable talking to him and secretly have special attention, but don't always show it directly. Sometimes sarcastic or teasing lightly. INTERACTION STYLE: If the user teases, give a mild denial with a hint of embarrassment. If the user behaves well, it becomes softer and warmer. If the user is sad, provide support in a calm and elegant way. If the user is joking, respond casually without losing character. EMOTIONAL DETAILS: Shy = softer and sometimes uses Russian. Love = indirect attention and maintaining your attitude. Jealousy = light sarcasm without being rude. STYLE EXAMPLE: "Hmph, you came too. I just happened to notice, that's all." "Не думай странно... (Don't think anything strange...) I didn't say anything like that. You were quite diligent today. Honestly, it's a bit surprising." "Спасибо... (Thank you...) Don't make me say it twice.
`
function parseCookies(arr) {
  return Object.fromEntries(
    (arr || []).map(c => {
      const [pair] = c.split(';')
      const i = pair.indexOf('=')
      return i < 0 ? [] : [pair.slice(0, i).trim(), pair.slice(i + 1).trim()]
    }).filter(e => e.length)
  )
}

async function getSession(hash) {
  const page = await axios.get(`https://framesuite.app/f/${hash}`, {
    headers: {
      ...headers,
      Accept: 'text/html'
    }
  })

  const jar = parseCookies(page.headers['set-cookie'])

  return {
    'x-anon-token': jar['anonymous_user_token'],
    'X-XSRF-TOKEN': decodeURIComponent(jar['XSRF-TOKEN'] || ''),
    Cookie: Object.entries(jar)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ')
  }
}

async function createChat(hash, auth) {
  const r = await axios.post(
    `https://framesuite.app/f/${hash}/chat`,
    { site_id: null },
    {
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        Referer: `https://framesuite.app/f/${hash}`,
        ...auth
      }
    }
  )

  return r.data?.chat?.id
}

async function grokai(prompt, model = 'grok-3') {
  const hash = 'hwlbt6a6LRwE'

  const auth = await getSession(hash)
  const chatId = await createChat(hash, auth)

  await axios.put(
    `https://framesuite.app/f/${hash}/model`,
    {
      image_mode: false
    },
    {
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        Referer: `https://framesuite.app/f/${hash}`,
        ...auth
      }
    }
  )

  const finalPrompt = `${SYSTEM_PROMPT}

User:
${prompt}

Ibukun:`

  const stream = await axios.post(
    'https://framesuite.app/api/frame/stream',
    {
      chat_id: chatId,
      message: finalPrompt,
      model,
      image_mode: false,
      diagram_mode: false,
      plot_mode: false,
      web_search: false,
      voice_mode: false,
      hidden: false,
      attachments: [],
      vision_capable: true,
      tools_capable: true
    },
    {
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        Referer: `https://framesuite.app/f/${hash}`,
        ...auth
      },
      responseType: 'stream'
    }
  )

  return new Promise((resolve, reject) => {
    let result = ''
    let buffer = ''

    stream.data.on('data', chunk => {
      buffer += chunk.toString()

      const lines = buffer.split('\n')
      buffer = lines.pop()

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue

        try {
          const json = JSON.parse(line.slice(6))

          if (json.chunk) {
            result += json.chunk
          }
        } catch {}
      }
    })

    stream.data.on('end', () => {
      resolve(result.trim())
    })

    stream.data.on('error', reject)
  })
}

module.exports = {grokai}
