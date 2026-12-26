const fs = require('fs')
const { chat: geminiChat } = require('../scrape/gemmy') // Sesuaikan path jika perlu
const { isSetWelcome, getTextSetWelcome } = require('./setwelcome')
const { isSetLeft, getTextSetLeft } = require('./setleft')
const { jidNormalizedUser } = require('cantarelllaa')

const loadJsonSafe = (path, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(path))
  } catch (e) {
    return fallback
  }
}

let setting = loadJsonSafe('./config.json', {})
fs.watchFile('./config.json', () => {
  setting = loadJsonSafe('./config.json', {})
})

// Helper untuk men-generate teks AI ala Ibukun Tsundere
const Ibukun = async (prompt) => {
  try {
    const systemPrompt = `Play Ibukun de Fontaine (Hydro Archon Fontaine, a dramatic, graceful, confident, expressive, slightly spoiled and theatrical diva). 
    RULE: Reply ONLY with JSON array: [{"type": "text", "content": "..."}] 
    Use common sense, be professional, be elegant, mention user/group names if necessary. 
    If there are statistics (member count), please state them. Don't beat around the bush.
    

[PROMPT]: ${prompt}`;
    
    let response = await geminiChat(systemPrompt, null, null);
    let cleanJson = response.reply.replace(/```json/gi, '').replace(/```/g, '').trim();
    let parsed = JSON.parse(cleanJson);
    return parsed[0].content;
  } catch (e) {
    return "WELCOME."; 
  }
}

module.exports.welcome = async (iswel, isleft, Ibukun, anu) => {
  try {
    const metadata = await Ibukun.groupMetadata(anu.id)
    const participants = anu.participants
    const groupName = metadata.subject
    const memberCount = metadata.participants.length
    const groupDesc = metadata.desc || "-"

    // Load database setwelcome & setleft secara aman
    let set_welcome_db = loadJsonSafe('./database/set_welcome.json', [])
    let set_left_db = loadJsonSafe('./database/set_left.json', [])

    for (let num of participants) {
      const user = jidNormalizedUser(num)
      let pushName = `@${num.split('@')[0]}`
      
      let pp_user
      try {
        pp_user = await Ibukun.profilePictureUrl(user, 'image')
      } catch {
        pp_user = "https://i.ibb.co/30B3jSg/default-pp.jpg"
      }

      /* ================= WELCOME ================= */
      if (anu.action === 'add' && (iswel || setting.auto_welcomeMsg)) {
        if (isSetWelcome(anu.id, set_welcome_db)) {
          const replaced = (await getTextSetWelcome(anu.id, set_welcome_db))
            .replace(/@user/gi, pushName)
            .replace(/@group/gi, groupName)
            .replace(/@desc/gi, groupDesc)
          await Ibukun.sendMessage(anu.id, { text: replaced, mentions: [num] })
        } else {
          const aiText = await Ibukun(`User ${pushName} joins ${groupName}. Total members now: ${memberCount}. Greet with elegance and tsundere.`);
          
          await Ibukun.sendMessage(anu.id, {
            image: { url: pp_user },
            caption: aiText,
            mentions: [num]
          })
        }
      }

      /* ================= LEAVE ================= */
      else if (anu.action === 'remove' && (isleft || setting.auto_leaveMsg)) {
        if (isSetLeft(anu.id, set_left_db)) {
          const replaced = (await getTextSetLeft(anu.id, set_left_db))
            .replace(/@user/gi, pushName)
            .replace(/@group/gi, groupName)
            .replace(/@desc/gi, groupDesc)
          await Ibukun.sendMessage(anu.id, { text: replaced, mentions: [num] })
        } else {
          const aiText = await Ibukun(`User ${pushName} is logged out of ${groupName}. Remaining members: ${memberCount}. Say goodbye in a nonchalant but professional tsundere style.`);
          
          await Ibukun.sendMessage(anu.id, {
            image: { url: pp_user },
            caption: aiText,
            mentions: [num]
          })
        }
      }

      /* ================= PROMOTE / DEMOTE ================= */
      else if (anu.action === 'promote' || anu.action === 'demote') {
        const action = anu.action === 'promote' ? 'dijadikan ADMIN' : 'diturunkan jadi MEMBER';
        const aiText = await Ibukun(`User ${pushName} is just ${action} in group ${groupName}. Give an elegant formal announcement.`);
        
        await Ibukun.sendMessage(anu.id, { 
          text: aiText, 
          mentions: [num] 
        })
      }
    }
  } catch (err) {
    console.error("Error welcome:", err)
  }
}