// lib/tempmailCreate.js
module.exports = async function tempmailCreate(
    m,
    ibukun,
    args,
    pushname,
    replyalya,
    generateWAMessageFromContent
) {
    try {
        await ibukun.sendMessage(m.chat, { react: { text: "⏱️", key: m.key } });

        let res = await fetch(`https://rynekoo-api.hf.space/tools/tempmail/v3/create`);
        if (!res.ok) return replyalya(`❌ Failed to contact the server.`);

        let json = await res.json();
        if (!json.success) return replyalya(`❌ Server Error.`);

        let email = json.result.email;
        let sessionId = json.result.sessionId;
        let expiredISO = json.result.expiresAt;

        let date = new Date(expiredISO);
        let expiredFormatted = new Intl.DateTimeFormat("id-ID", {
            year: "numeric",
            month: "long",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Asia/Jakarta"
        }).format(date);

        const rows = [
            { header: "", title: "📥 Cek Inbox", description: "View incoming email", id: `.tempmailinbox ${sessionId}` },
            { header: "", title: "➕ Generate Email Baru", description: "Create a new temporary email", id: `.tempmailcreate` }
        ];

        const msg = generateWAMessageFromContent(m.chat, {
            viewOnceMessage: {
                message: {
                    messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
                    interactiveMessage: {
                        body: { text: 
`✅ *TEMPMAIL BELONGING TO ${pushname} SUCCESSFULLY CREATED!*

📩 Email : ${email}
🆔 Session ID : ${sessionId}
⏳ Expired : ${expiredFormatted}

Select an action below:` 
                        },
                        footer: { text: "Ibukun Chan Official" },
                        header: { title: "🕹️ Temp Mail by Ibukun feature" },
                        nativeFlowMessage: {
                            buttons: [{
                                name: "single_select",
                                buttonParamsJson: JSON.stringify({
                                    title: "Select Action",
                                    sections: [{ title: "Temp Mail feature", rows }]
                                })
                            }]
                        }
                    }
                }
            }
        }, { quoted: m }, {});

        await ibukun.relayMessage(msg.key.remoteJid, msg.message, { messageId: msg.key.id });

    } catch (err) {
        console.log(err);
        replyalya(`❌ Error: ${err.message}`);
    }
};
