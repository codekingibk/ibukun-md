// lib/tempmailInbox.js
module.exports = async function tempmailInbox(
    m,
    args,
    ibukun,
    replyalya
) {
    try {
        if (!args[0]) {
            return replyalya(
`📬 *TEMPMAIL INBOX*

*How to Use:*
> .tempmailinbox <sessionId>

Example:
> .tempmailinbox U2Vzc2lvbjpJdRYFYGRIs5ytn3_PJyah`
            );
        }

        const sessionId = args[0];
        await ibukun.sendMessage(m.chat, { react: { text: "📨", key: m.key } });

        let res = await fetch(`https://rynekoo-api.hf.space/tools/tempmail/v3/inbox?id=${encodeURIComponent(sessionId)}`);
        if (!res.ok) return replyalya(`❌ Failed to contact the API server.`);

        let json = await res.json();
        if (!json.success) return replyalya(`❌ API Error.`);

        let emails = json.result.emails;
        let total = json.result.totalEmails;

        if (!emails || emails.length === 0) {
            return replyalya(`📭 *Inbox is empty!*\nTotal emails: ${total}`);
        }

        let teks =
`📨 *Inbox TEMPMAIL*
🆔 Session: ${sessionId}
📩 Total: ${total}

`;

        emails.forEach((mail, i) => {
            teks += `——————————————
✉️ *Email #${i + 1}*
🔹 From: ${mail.from}
🔹 Subject: ${mail.subject}
🔹 For: ${mail.to}
📄 Contents:
${mail.text ? mail.text : "(No content)"}

`;

            if (mail.downloadUrl) {
                teks += `📥 Download email:\n${mail.downloadUrl}\n\n`;
            }
        });

        replyalya(teks);

    } catch (err) {
        console.log(err);
        replyalya(`❌ Error: ${err.message}`);
    }
};
