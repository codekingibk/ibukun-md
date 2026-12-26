const fs = require('fs');

const antibotPath         = './database/antibot.json';
const antibotSettingsPath = './database/antibot-settings.json';
const antibotWarnPath     = './database/antibot-warn.json';

if (!fs.existsSync(antibotPath))         fs.writeFileSync(antibotPath, JSON.stringify([]));
if (!fs.existsSync(antibotSettingsPath)) fs.writeFileSync(antibotSettingsPath, JSON.stringify({}));
if (!fs.existsSync(antibotWarnPath))     fs.writeFileSync(antibotWarnPath, JSON.stringify({}));

let antibot         = JSON.parse(fs.readFileSync(antibotPath));
let antibotSettings = JSON.parse(fs.readFileSync(antibotSettingsPath));
let antibotWarn     = JSON.parse(fs.readFileSync(antibotWarnPath));

function saveAntibot()         { fs.writeFileSync(antibotPath, JSON.stringify(antibot, null, 2)); }
function saveAntibotSettings() { fs.writeFileSync(antibotSettingsPath, JSON.stringify(antibotSettings, null, 2)); }
function saveAntibotWarn()     { fs.writeFileSync(antibotWarnPath, JSON.stringify(antibotWarn, null, 2)); }

function detectBot(rawId) {
    const baseId = String(rawId || '').split('-')[0];
    let reasons = [];
    let isBotDetected = false;

    const nonHexChars = baseId.match(/[^0-9A-F]/gi);
    if (nonHexChars) {
        const uniqueChars = [...new Set(nonHexChars)].join('').toUpperCase();
        reasons.push(`Format ID Invalid: Mengandung [ ${uniqueChars} ]`);
        isBotDetected = true;
    }

    if (baseId.length !== 32 && !baseId.startsWith('3EB0') && !baseId.startsWith('3A')) {
        reasons.push(`Abnormal ID length (${baseId.length} digits)`);
        isBotDetected = true;
    }

    if (baseId.startsWith('3EB0')) {
        reasons.push('Detected WhatsApp Web ID (3EB0)');
        isBotDetected = true;
    }

    if (baseId.startsWith('BAE5')) {
        reasons.push('Detected old Baileys ID (BAE5)');
        isBotDetected = true;
    }

    return { detected: isBotDetected, reasons };
}

async function handleAntibot(ibukun, m, { isAdmins, isBotAdmins, Ryuu, sleep, replyfail, replywarn, react }) {
    if (!m.isGroup) return;
    if (!antibot.includes(m.chat)) return;
    if (isAdmins || Ryuu || m.key.fromMe) return;

    const rawId  = String(m.key?.id || '');
    const sender = m.sender || m.key.participant || m.key.remoteJid;
    const { detected, reasons } = detectBot(rawId);
    if (!detected) return;

    const cfg        = antibotSettings[m.chat] || {};
    const actionType = cfg.mode || 'delete';
    const warnLimit  = cfg.warnLimit || 3;
    const timeNow    = new Date().toLocaleTimeString('en-US', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: true });
    const msgType    = (m.mtype || 'unknown').replace('Message', '').toLowerCase();

    if (actionType === 'warn') {
        if (!antibotWarn[m.chat]) antibotWarn[m.chat] = {};
        if (!antibotWarn[m.chat][sender]) antibotWarn[m.chat][sender] = 0;

        antibotWarn[m.chat][sender]++;
        const warnNow = antibotWarn[m.chat][sender];
        saveAntibotWarn();

        await ibukun.sendMessage(m.chat, { delete: m.key });

        if (warnNow >= warnLimit) {
            const report =
`⚡ *${global.botname} Security* ⚡

👤 *User:* @${sender.split('@')[0]}
- Detected Client/Bot at ${timeNow}
- Message ID: ${rawId}
- Message Type: ${msgType}

🚫 *Reason Detected:*
${reasons.map(r => `> • ${r}`).join('\n')}

⚠️ *Warn:* ${warnNow}/${warnLimit}
🔨 *Punishment:* Kick from group`;

            await replywarn(report);

            antibotWarn[m.chat][sender] = 0;
            saveAntibotWarn();

            if (isBotAdmins) {
                await sleep(2000);
                await ibukun.groupParticipantsUpdate(m.chat, [sender], 'remove');
            } else {
                await replyfail("⚠️ Bots are not admins, they cannot kick.");
            }
        } else {
            const report =
`⚡ *${global.botname} Security* ⚡

👤 *User:* @${sender.split('@')[0]}
- Detected Client/Bot at ${timeNow}
- Message ID: ${rawId}
- Message Type: ${msgType}

🚫 *Reason Detected:*
${reasons.map(r => `> • ${r}`).join('\n')}

⚠️ *Warn:* ${warnNow}/${warnLimit}
🔨 *Punishment:* Message Deleted
> Will be kicked after ${warnLimit}x warnings!`;

            await replywarn(report);
        }

        return;
    }

    const sanksiLabel = {
        delete: 'Message Deleted',
        kick:   'Kick from group',
        both:   'Message Deleted & Kick from group',
    }[actionType] || 'Message Deleted';

    const report =
`⚡ *${global.botname} Security* ⚡

👤 *User:* @${sender.split('@')[0]}
- Detected Client/Bot at ${timeNow}
- Message ID: ${rawId}
- Message Type: ${msgType}

🚫 *Reason Detected:*
${reasons.map(r => `> • ${r}`).join('\n')}

🔨 *Punishment:* ${sanksiLabel}`;

    await replywarn(report);

    if (actionType === 'delete' || actionType === 'both') {
        await ibukun.sendMessage(m.chat, { delete: m.key });
    }

    if (actionType === 'kick' || actionType === 'both') {
        if (isBotAdmins) {
            await sleep(2000);
            await ibukun.groupParticipantsUpdate(m.chat, [sender], 'remove');
        } else {
            await replyfail("⚠️ Bots are not admins, they cannot kick.");
        }
    }
}

async function commandAntibot(ibukun, m, {
    isAdmins, Ryuu, args, text, prefix,
    reply, replytolak, replysuccess, replyfail, react
}) {
    const mess = global.mess || {};

    if (!m.isGroup)          return replytolak(mess.only?.group || "Eh, Sis! This feature is usually for groups 🫂");
    if (!isAdmins && !Ryuu) return replytolak(mess.only?.admin || "This feature can only be used by group admins! 🥳");

    const cfg           = antibotSettings[m.chat] || {};
    const isAktif       = antibot.includes(m.chat);
    const currentMode   = cfg.mode      || 'delete';
    const currentLimit  = cfg.warnLimit || 3;

    if (!text) {
        return reply(
`🛡️ *ANTIBOT SETTINGS*

Status: *${isAktif ? 'ACTIVE ✅' : 'OFF ❌'}*
Sanction Mode: *${currentMode.toUpperCase()}*${currentMode === 'warn' ? `\nBatas Warn: *${currentLimit}x*` : ''}

*How to Set:*
• ${prefix}antibot on
• ${prefix}antibot off
• ${prefix}antibot set delete — Delete messages only
• ${prefix}antibot set kick — Just kick
• ${prefix}antibot set both — Remove & kick
• ${prefix}antibot set warning <number> — Warning before kick
• ${prefix}antibot resetwarn — Reset warning for all members
• ${prefix}antibot resetwarn <no> — Reset warning 1 member`
        );
    }

    if (args[0] === 'on') {
        if (isAktif) return replyfail("The AntiBot feature has been active before.");
        antibot.push(m.chat);
        saveAntibot();
        await react('✅');
        return replysuccess(`✅ *AntiBot* successfully *activated*.`);
    }

    if (args[0] === 'off') {
        if (!isAktif) return replyfail("The AntiBot feature was dead before.");
        antibot.splice(antibot.indexOf(m.chat), 1);
        saveAntibot();
        await react('🔴');
        return replysuccess(`🔴 *AntiBot* successfully *turned off*.`);
    }

    if (args[0] === 'resetwarn') {
        if (!antibotWarn[m.chat]) return replyfail("There are no warning data in this group yet.");

        const target = m.quoted?.sender
            ? m.quoted.sender
            : args[1]
            ? args[1].replace(/[^0-9]/g, '') + '@s.whatsapp.net'
            : null;

        if (target) {
            if (!antibotWarn[m.chat]?.[target]) return replyfail(`There is no warning data for @${target.split('@')[0]}.`);
            antibotWarn[m.chat][target] = 0;
            saveAntibotWarn();
            await react('✅');
            return replysuccess(`✅ Warn *@${target.split('@')[0]}* successfully reset.`);
        } else {
            antibotWarn[m.chat] = {};
            saveAntibotWarn();
            await react('✅');
            return replysuccess("✅ All warning data in this group has been successfully reset.");
        }
    }

    if (args[0] === 'set') {
        const mode = args[1];

        if (mode === 'delete') {
            antibotSettings[m.chat] = { ...cfg, mode: 'delete' };
            saveAntibotSettings();
            await react('✅');
            return replysuccess("⚙️ Mode changed: *Delete Messages Only*\n\n> Bots will delete messages detected as bots.");
        }
        if (mode === 'kick') {
            antibotSettings[m.chat] = { ...cfg, mode: 'kick' };
            saveAntibotSettings();
            await react('✅');
            return replysuccess("⚙️ Mode changed: *Kick Member*\n\n> Bots will kick members who are detected as bots.");
        }
        if (mode === 'both') {
            antibotSettings[m.chat] = { ...cfg, mode: 'both' };
            saveAntibotSettings();
            await react('✅');
            return replysuccess("⚙️ Mode changed: *Delete Message & Kick*\n\n> Bots will delete messages and kick members who are detected as bots.");
        }
        if (mode === 'warn') {
            const limit = parseInt(args[2]);
            if (!args[2] || isNaN(limit) || limit < 1)
                return replyfail(`⚠️ Enter the alert amount!
Example: *${prefix}antibot set warn 3*`);

            antibotSettings[m.chat] = { ...cfg, mode: 'warn', warnLimit: limit };
            saveAntibotSettings();
            await react('✅');
            return replysuccess(`⚙️ Mode changed: *Warning*

> Members detected by bots will receive a warning.
> After *${limit}x* warning, it will kick.`);
        }

        return replyfail(
`⚠️ Wrong option!

Choose one:
• *delete* — Delete the message
• *kick* — Kick the member
• *both* — Delete message & kick
• *warn <number>* — Warning before kick`
        );
    }

    return replyfail(`Unknown command. Send *${prefix}antibot* to see how to use it.`);
}

module.exports = {
    antibot,
    antibotSettings,
    antibotWarn,
    saveAntibot,
    saveAntibotSettings,
    saveAntibotWarn,
    detectBot,
    handleAntibot,
    commandAntibot,
};