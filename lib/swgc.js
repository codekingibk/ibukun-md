// lib/swgc.js
const { fromBuffer } = require("file-type");
const fs = require("fs");
const path = require("path");
const { generateWAMessageFromContent } = require("cantarelllaa");

async function swgcHandler(m, ibukun, store, text, Ryuu, mess, replytolak) {
    let content = {};
    let buffer, ext, tempFile;

    if (m.quoted) {
        try {
            buffer = await m.quoted.download();
            if (!buffer) return ibukun.sendText(m.chat, "❌ Failed to retrieve quoted media.");

            ext = (await fromBuffer(buffer))?.ext || "bin";
            tempFile = path.join(__dirname, `tmp_${Date.now()}.${ext}`);
            fs.writeFileSync(tempFile, buffer);

            const quotedType = m.quoted.mtype || Object.keys(m.quoted.message || {})[0] || "";
            if (/image|video|audio/.test(quotedType)) {
                if (/image/.test(quotedType)) {
                    content.image = { url: tempFile };
                    if (text) content.caption = text;
                } else if (/video/.test(quotedType)) {
                    content.video = { url: tempFile };
                    if (text) content.caption = text;
                } else if (/audio/.test(quotedType)) {
                    if (text) {
                        fs.unlinkSync(tempFile);
                        return ibukun.sendText(m.chat, "Audio may not be accompanied by captions.");
                    }
                    content.audio = { url: tempFile };
                    content.ptt = false;
                }
            } else {
                fs.unlinkSync(tempFile);
                return ibukun.sendText(m.chat, "Replies must be in the form of image/video/audio.");
            }
        } catch (e) {
            return ibukun.sendText(m.chat, "❌ Media is invalid or failed to process.");
        }
    } else if (text) {
        content.text = text;
    } else {
        return ibukun.sendText(m.chat, "Send media (photo/video/audio) or text, either by reply or directly.");
    }

    if (content.text && !content.text.trim()) 
        return ibukun.sendText(m.chat, "The text cannot be empty.");

    let grupList = await store.chats.all().filter(v => v.id.endsWith("@g.us")).map(v => v.id);
    let validGroups = [];

    for (let gid of grupList) {
        try {
            let metadata = await ibukun.groupMetadata(gid);
            validGroups.push({
                title: metadata.subject,
                description: gid,
                id: `.sendstatus ${gid} ${encodeURIComponent(JSON.stringify(content))}`
            });
        } catch {}
    }

    if (!validGroups.length) {
        if (tempFile && fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
        return ibukun.sendText(m.chat, "There are no valid groups to choose from.");
    }

    const msg = generateWAMessageFromContent(
        m.chat,
        {
            viewOnceMessage: {
                message: {
                    messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
                    interactiveMessage: {
                        body: { text: "```Select Destination Group ♨️```" },
                        nativeFlowMessage: {
                            buttons: [
                                {
                                    name: "single_select",
                                    buttonParamsJson: JSON.stringify({
                                        title: "SELECT GROUP",
                                        sections: [{ title: "", rows: validGroups }]
                                    })
                                }
                            ]
                        }
                    }
                }
            }
        },
        { quoted: m },
        {}
    );

    await ibukun.relayMessage(msg.key.remoteJid, msg.message, { messageId: msg.key.id });
}

async function sendStatusHandler(m, args, ibukun, Ryuu, replytolak, groupStatus) {
    const [groupId, ...contentARR] = args;
    const contentDecoded = JSON.parse(decodeURIComponent(contentARR.join(" ")));

    await groupStatus(groupId, contentDecoded);

    if (contentDecoded?.image?.url && fs.existsSync(contentDecoded.image.url)) fs.unlinkSync(contentDecoded.image.url);
    if (contentDecoded?.video?.url && fs.existsSync(contentDecoded.video.url)) fs.unlinkSync(contentDecoded.video.url);
    if (contentDecoded?.audio?.url && fs.existsSync(contentDecoded.audio.url)) fs.unlinkSync(contentDecoded.audio.url);

    ibukun.sendText(m.chat, `Successfully sent to group id: ${groupId}`);
}

module.exports = {
    swgcHandler,
    sendStatusHandler
};
