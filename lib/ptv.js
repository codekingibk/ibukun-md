const fs = require('fs');
const path = require('path');
const { generateWAMessageFromContent } = require('cantarelllaa');

module.exports = async function ptvHandler(m, ibukun, prefix, command, Ryuu, mess, replytolak) {
    try {
        if (!Ryuu) return replytolak(mess.only.owner);
        let q = m.quoted || m;
        let msg = q.msg || q;
        let mime = (q.msg || q).mimetype || '';

        if (!/video|viewOnce/i.test(mime)) {
            return m.reply(`*• Example:* Reply video with caption *${prefix + command}*`);
        }
        m.reply("⏳ Processing media, please wait...");
        let buffer = await q.download?.();
        if (!buffer) return m.reply("❌ Failed to download media.");
        const tmpDir = path.join(__dirname, '../tmp');
        if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir);

        const fileName = `ptv_${Date.now()}.mp4`;
        const tempPath = path.join(tmpDir, fileName);
        fs.writeFileSync(tempPath, buffer);
        let getGroups = await ibukun.groupFetchAllParticipating();
        let groups = Object.values(getGroups);

        if (groups.length === 0) {
            if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
            return m.reply("❌ The bot has not entered any groups.");
        }
        let validGroups = [];
        
        validGroups.push({
            title: "📢 SEND TO ALL GROUPS",
            description: `Send PTV to ${groups.length} groups automatically`,
            id: `${prefix}ptvsendall ${encodeURIComponent(tempPath)}`
        });

        for (let group of groups) {
            validGroups.push({
                title: group.subject,
                description: `ID: ${group.id}`,
                id: `${prefix}ptvsend ${group.id} ${encodeURIComponent(tempPath)}`
            });
        }
        let msgInter = generateWAMessageFromContent(m.chat, {
            viewOnceMessage: {
                message: {
                    interactiveMessage: {
                        body: { text: "🎥 *PTV - Video Note Mode*\n\nPlease select the group you want to send the round video to (PTV) below." },
                        footer: { text: "Ibukun Bot - Media Transmit" },
                        nativeFlowMessage: {
                            buttons: [{
                                name: "single_select",
                                buttonParamsJson: JSON.stringify({
                                    title: "SELECT DESTINATION",
                                    sections: [{
                                        title: "Opsi Pengiriman",
                                        rows: validGroups
                                    }]
                                })
                            }]
                        }
                    }
                }
            }
        }, { quoted: m });

        await ibukun.relayMessage(m.chat, msgInter.message, { messageId: msgInter.key.id });

    } catch (e) {
        console.error("Error in ptvHandler:", e);
        m.reply("❌ A system error occurred while processing PTV.");
    }
};