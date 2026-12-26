const fetch = require('node-fetch');

module.exports = async function reactChannelHandler(
    m,
    ibukun,
    prefix,
    command,
    args,
    pushname,
    botname,
    replyalya,
    getRandomApiKey
) {
    // validasi argumen
    if (args.length < 2) {
        return replyalya(
            `❌ *Wrong Format!*

📌 *Format:*
${prefix + command} <link> <emoji1> <emoji2> ...

📖 *Example:*
${prefix + command} https://whatsapp.com/channel/xxx 👍 ❤️ 🔥`
        );
    }

    // ambil link
    const link = args.shift();

    // parsing emoji
    const emojiList = args
        .join(" ")
        .replace(/,/g, " ")
        .split(/\s+/)
        .filter(e => e.trim());

    const emoji = emojiList.join(",");

    // ambil api key random
    const apiKey = getRandomApiKey?.() || "";

    try {
        // react loading
        await ibukun.sendMessage(m.chat, {
            react: { text: '⏳', key: m.key }
        });

        const url = `https://react.whyux-xec.my.id/api/rch?link=${encodeURIComponent(link)}&emoji=${encodeURIComponent(emoji)}`;

        const res = await fetch(url, {
            method: "GET",
            headers: {
                "x-api-key": apiKey
            }
        });

        const json = await res.json();

        // sukses
        if (json.success) {
            const teks = `✅ *Reaction Sent Successfully!*

🔗 *Target Channel:*
${json.link}

😄 *Emoji:*
${json.emojis.replace(/,/g, ' ')}

👤 *Request By:* ${pushname}

🚀 *Powered by ${botname}*`;

            await ibukun.sendMessage(m.chat, {
                react: { text: '✅', key: m.key }
            });

            return replyalya(teks);
        }

        // gagal dari API
        const errMsg = json.details?.message || json.error || 'Unknown error';

        await ibukun.sendMessage(m.chat, {
            react: { text: '❌', key: m.key }
        });

        replyalya(`❌ *Failed to Send React!*

📝 *Message:* ${errMsg}`);

    } catch (err) {
        console.error('[REACT CHANNEL ERROR]', err);

        await ibukun.sendMessage(m.chat, {
            react: { text: '❌', key: m.key }
        });

        replyalya("❌ *An error occurred in the system*");
    }
};
