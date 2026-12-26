/**
 * VanxOne to Ibukun MD Migration Adapter & Helpers
 * Contains adapted core functionalities from VanxOne converted into Ibukun-compatible helpers.
 */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { exec } = require('child_process');

// 1. Local Database Helpers (Games & Knowledge)
const DATA_DIR = path.join(__dirname, '../data/games');

function getLocalGameData(filename) {
    const fullPath = path.join(DATA_DIR, filename);
    if (fs.existsSync(fullPath)) {
        try {
            return JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
        } catch (e) {
            console.error(`[VanxOne Migrated] Failed parsing ${filename}:`, e.message);
        }
    }
    return [];
}

// 2. Islamic Knowledge Helpers
const asmaulHusnaData = getLocalGameData('asmaulhusna.json');

const AYAT_KURSI = {
    surah: 'Al-Baqarah',
    ayat: 255,
    arabic: `اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ ۚ لَا تَأْخُذُهُ سِنَةٌ وَلَا نَوْمٌ ۚ لَّهُ مَا فِي السَّمَاوَاتِ وَمَا فِي الْأَرْضِ ۗ مَن ذَا الَّذِي يَشْفَعُ عِندَهُ إِلَّا بِإِذْنِهِ ۚ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ ۖ وَلَا يُحِيطُونَ بِشَيْءٍ مِّنْ عِلْمِهِ إِلَّا بِمَا شَاءَ ۚ وَسِعَ كُرْسِيُّهُ السَّمَاوَاتِ وَالْأَرْضَ ۖ وَلَا يَئُودُهُ حِفْظُهُمَا ۚ وَهُوَ الْعَلِيُّ الْعَظِيمُ`,
    latin: `Allāhu lā ilāha illā huw, al-ḥayyul-qayyūm, lā ta'khużuhū sinatuw wa lā na'ūm, lahū mā fis-samāwāti wa mā fil-arḍ, man żallażī yasyfa'u 'indahū illā bi'iżnih, ya'lamu mā baina aidīhim wa mā khalfahum, wa lā yuḥīṭūna bisyai'im min 'ilmihī illā bimā syā', wasi'a kursiyyuhus-samāwāti wal-arḍ, wa lā ya'ūduhū ḥifẓuhumā, wa huwal-'aliyyul-'aẓīm.`,
    translation: `Allah, there is no god but Him. The Almighty, Who continually takes care of (His creatures), does not drowsy or sleep. To Him belongs whatever is in the heavens and whatever is on the earth. No one can intercede on His side without His permission. He knows what is before them and what is behind them, and they know nothing of His knowledge except what He wills. His seat covers the heavens and the earth. And He does not find it difficult to look after both of them, and He is the Most High, the Most Great.`
};

const KISAH_NABI_LIST = [
    { nabi: 'Adam AS', rangkuman: "The first human and prophet created by Allah SWT from earth, placed in heaven and then sent down to earth with Eve." },
    { nabi: 'Idris AS', rangkuman: "The first prophet who was good at writing with a pen, sewing clothes, and mastered astrology and mathematics." },
    { nabi: 'Nuh AS', rangkuman: "Preached for 950 years and built a giant ark at the behest of Allah to save believers from flash floods." },
    { nabi: 'Hud AS', rangkuman: "Sent to the people of 'Ad who were proud and strong, who were finally destroyed by a freezing cold hurricane." },
    { nabi: 'Saleh AS', rangkuman: "He was sent to the Thamud people with the miracle of a female camel coming out of a large rock, but the camel was killed by his people." },
    { nabi: 'Ibrahim AS', rangkuman: "The father of the prophets (Khalilullah), survived the fire of King Namrud, built the Kaaba with Prophet Ismail AS." },
    { nabi: 'Luth AS', rangkuman: "The nephew of the Prophet Abraham who was sent to the city of Sodom to improve the morals of a deviant people." },
    { nabi: 'Ismail AS', rangkuman: "The son of the Prophet Ibrahim who was obedient when he was about to be slaughtered, the spring of Zamzam gushed from his footprints." },
    { nabi: 'Ishaq AS', rangkuman: "The second son of the Prophet Ibrahim from Siti Sarah, was known to be very wise and gave birth to the prophets of the Children of Israel." },
    { nabi: 'Ya\'qub AS', rangkuman: "The son of the Prophet Ishaq who also has the title Israil, father of 12 sons including the Prophet Yusuf AS." },
    { nabi: 'Yusuf AS', rangkuman: "The Prophet had a very handsome face, was thrown into a well by his brother, imprisoned for slander, and became Egyptian treasurer." },
    { nabi: 'Ayyub AS', rangkuman: "An example of extraordinary patience when tested by serious illness, the loss of all his possessions and his children over the years." },
    { nabi: 'Syu\'aib AS', rangkuman: "Sent to the Madyans who cheated in weights and measures." },
    { nabi: 'Musa AS', rangkuman: "Kalimullah, who spoke directly to Allah, split the Red Sea with his staff and drowned Pharaoh." },
    { nabi: 'Harun AS', rangkuman: "Brother of Prophet Musa who was fluent in speaking and accompanied Prophet Musa to face Pharaoh." },
    { nabi: 'Zulkifli AS', rangkuman: "Known to be very patient, never gets angry, and always keeps his promises and is fair in deciding cases." },
    { nabi: 'Daud AS', rangkuman: "He was given the book of Zabur, softened iron with his hands, defeated Jalut, and had a melodious voice when praying." },
    { nabi: 'Sulaiman AS', rangkuman: "A king who understands the language of animals, subdues the wind, and leads an army of humans, jinns, and birds." },
    { nabi: 'Ilyas AS', rangkuman: "Sent to the Ba'al people in the city of Ba'labak who worshiped a golden idol named Ba'al." },
    { nabi: 'Ilyasa\' AS', rangkuman: "The successor to the preaching of the Prophet Ilyas who led his people with the law of the Torah with full peace." },
    { nabi: 'Yunus AS', rangkuman: 'Meninggalkan kaumnya lalu ditelan ikan paus (Nun), bertasbih di dalam kegelapan hingga diselamatkan Allah.' },
    { nabi: 'Zakariya AS', rangkuman: "The father of the Prophet Yahya AS, raised Maryam bint Imran at the Baitul Maqdis Mihrab." },
    { nabi: 'Yahya AS', rangkuman: "The son of the Prophet Zakariya, who was blessed with wisdom from childhood, dared to uphold the truth without fear of reproach." },
    { nabi: 'Isa AS', rangkuman: "Born without a father from the virgin Mary, spoke as a baby, healed a leper, raised the dead by Allah's permission." },
    { nabi: 'Muhammad SAW', rangkuman: "The conclusion of the prophets and apostles (Khatamun Nabiyyin), the bringer of mercy to all nature (Rahmatan lil 'Alamin), the greatest miracle is the Al-Qur'an." }
];

const BACAAN_SHOLAT_DATA = [
    {
        nama: 'Niat Sholat Subuh',
        arab: `أُصَلِّى فَرْضَ الصُّبْح رَكْعَتَيْنِ مُسْتَقْبِلَ الْقِبْلَةِ أَدَاءً لِلَّهِ تَعَالَى`,
        latin: `Ushalli fardhash-shubhi rak'ataini mustaqbilal-qiblati adaa'an lillaahi ta'aalaa`,
        arti: `I intend to pray the fardhu Fajr prayer two rak'ahs facing the Qibla because of Allah Ta'ala.`
    },
    {
        nama: 'Niat Sholat Dzuhur',
        arab: `أُصَلِّى فَرْضَ الظُّهْرِ أَرْبَعَ رَكَعَاتٍ مُسْتَقْبِلَ الْقِبْلَةِ أَدَاءً لِلَّهِ تَعَالَى`,
        latin: `Ushalli fardhadz-dzuhri arba'a raka'aatin mustaqbilal-qiblati adaa'an lillaahi ta'aalaa`,
        arti: `Aku berniat sholat fardhu Dzuhur empat rakaat menghadap kiblat karena Allah Ta'ala.`
    },
    {
        nama: 'Niat Sholat Ashar',
        arab: `أُصَلِّى فَرْضَ الْعَصْرِ أَرْبَعَ رَكَعَاتٍ مُسْتَقْبِلَ الْقِبْلَةِ أَدَاءً لِلَّهِ تَعَالَى`,
        latin: `Ushalli fardhal-'ashri arba'a raka'aatin mustaqbilal-qiblati adaa'an lillaahi ta'aalaa`,
        arti: `Aku berniat sholat fardhu Ashar empat rakaat menghadap kiblat karena Allah Ta'ala.`
    },
    {
        nama: 'Niat Sholat Maghrib',
        arab: `أُصَلِّى فَرْضَ الْمَغْرِبِ ثَلَاثَ رَكَعَاتٍ مُسْتَقْبِلَ الْقِبْلَةِ أَدَاءً لِلَّهِ تَعَالَى`,
        latin: `Ushalli fardhal-maghribi tsalaatsa raka'aatin mustaqbilal-qiblati adaa'an lillaahi ta'aalaa`,
        arti: `I intend to pray the fardhu Maghrib prayer three rak'ahs facing the Qibla because of Allah Ta'ala.`
    },
    {
        nama: 'Niat Sholat Isya',
        arab: `أُصَلِّى فَرْضَ الْعِشَاءِ أَرْبَعَ رَكَعَاتٍ مُسْتَقْبِلَ الْقِبْلَةِ أَدَاءً لِلَّهِ تَعَالَى`,
        latin: `Ushalli fardhal-'isyaa'i arba'a raka'aatin mustaqbilal-qiblati adaa'an lillaahi ta'aalaa`,
        arti: `Aku berniat sholat fardhu Isya empat rakaat menghadap kiblat karena Allah Ta'ala.`
    },
    {
        nama: "Iftitah prayer",
        arab: `اللَّهُ أَكْبَرُ كَبِيرًا وَالْحَمْدُ لِلَّهِ كَثِيرًا وَسُبْحَانَ اللَّهِ بُكْرَةً وَأَصِيلًا، إِنِّى وَجَّهْتُ وَجْهِىَ لِلَّذِى فَطَرَ السَّمَاوَاتِ وَالأَرْضَ حَنِيفًا مُسْلِمًا وَمَا أَنَا مِنَ الْمُشْرِكِينَ، إِنَّ صَلاَتِى وَنُسُكِى وَمَحْيَاىَ وَمَمَاتِى لِلَّهِ رَبِّ الْعَالَمِينَ، لاَ شَرِيكَ لَهُ وَبِذَلِكَ أُمِرْتُ وَأَنَا مِنَ الْمُسْلِمِينَ`,
        latin: `Allaahu akbaru kabiiraw-wal-hamdu lillaahi katsiiraw-wasubhaanallaahi bukrataw-wa ashiilaa. Inni wajjahtu wajhiya lilladzii fatharas-samaawaati wal-ardha haniifam-muslimaw-wamaa anaa minal-musyrikiin. Inna shalaatii wa nusukii wa mahyaaya wa mamaatii lillaahi rabbil-'aalamiin. Laa syariikalahu wa bidzaalika umirtu wa anaa minal-muslimiin.`,
        arti: `Allah is Great and perfect in His greatness, praise be to Allah with much praise. Glory be to Allah all morning and evening. Indeed, I turn my face to the One who created the heavens and the earth in a state of righteousness and submission, and I am not from the group of polytheists. Indeed, my prayers, my worship, my life and my death are only for Allah, the Lord of the worlds. There is no partner for Him and that is what I was ordered to do and I am one of the Muslims.`
    },
    {
        nama: "Ruku' Prayer",
        arab: `سُبْحَانَ رَبِّيَ الْعَظِيمِ وَبِحَمْدِهِ`,
        latin: `Subhaana rabbiyal-'azhiimi wa bihamdih (3x)`,
        arti: `Glory be to my Lord the Great and praise Him.`
    },
    {
        nama: "I'tidal prayer",
        arab: `رَبَّنَا لَكَ الْحَمْدُ مِلْءَ السَّمَاوَاتِ وَمِلْءَ الْأَرْضِ وَمِلْءَ مَا شِئْتَ مِنْ شَيْءٍ بَعْدُ`,
        latin: `Rabbanaa lakal-hamdu mil'us-samaawaati wa mil'ul-ardhi wa mil'u maa syi'ta min syai'in ba'd.`,
        arti: `O our Lord, to You is all praise, all the heavens and all the earth, and all what You will after that.`
    },
    {
        nama: "Prostrate Prayer",
        arab: `سُبْحَانَ رَبِّيَ الْأَعْلَى وَبِحَمْدِهِ`,
        latin: `Subhaana rabbiyal-a'laa wa bihamdih (3x)`,
        arti: `Glory be to my Lord the Most High and praise Him.`
    },
    {
        nama: "Sitting Prayer Between Two Prostrations",
        arab: `رَبِّ اغْفِرْ لِي وَارْحَمْنِي وَاجْبُرْنِي وَارْفَعْنِي وَارْزُقْنِي وَاهْدِنِي وَعَافِنِي وَاعْفُ عَنِّي`,
        latin: `Rabbighfirlii warhamnii wajburnii warfa'nii warzuqnii wahdinii wa 'aafinii wa'fu 'annii.`,
        arti: `O my Lord, forgive my sins, have mercy on me, satisfy my shortcomings, raise my rank, give me sustenance, give me guidance, give me health and forgive me.`
    },
    {
        nama: "Final Tahiyyat Prayer",
        arab: `التَّحِيَّاتُ الْمُبَارَكَاتُ الصَّلَوَاتُ الطَّيِّبَاتُ لِلَّهِ، السَّلاَمُ عَلَيْكَ أَيُّهَا النَّبِىُّ وَرَحْمَةُ اللَّهِ وَبَرَكَاتُهُ، السَّلاَمُ عَلَيْنَا وَعَلَى عِبَادِ اللَّهِ الصَّالِحِينَ، أَشْهَدُ أَنْ لاَ إِلَهَ إِلاَّ اللَّهُ وَأَشْهَدُ أَنَّ مُحَمَّدًا رَسُولُ اللَّهِ. اللَّهُمَّ صَلِّ عَلَى سَيِّدِنَا مُحَمَّدٍ وَعَلَى آلِ سَيِّدِنَا مُحَمَّدٍ كَمَا صَلَّيْتَ عَلَى سَيِّدِنَا إِبْرَاهِيمَ وَعَلَى آلِ سَيِّدِنَا إِبْرَاهِيمَ، وَبَارِكْ عَلَى سَيِّدِنَا مُحَمَّدٍ وَعَلَى آلِ سَيِّدِنَا مُحَمَّدٍ كَمَا بَارَكْتَ عَلَى سَيِّدِنَا إِبْرَاهِيمَ وَعَلَى آلِ سَيِّدِنَا إِبْرَاهِيمَ، فِى الْعَالَمِينَ إِنَّكَ حَمِيدٌ مَجِيدٌ`,
        latin: `At-tahiyyaatul-mubaarakaatush-shalawaatuth-thayyibaatu lillaah. As-salaamu 'alaika ayyuhan-nabiyyu wa rahmatullaahi wa barakaatuh. As-salaamu 'alainaa wa 'alaa 'ibaadillaahish-shaalihiin. Asyhadu allaa ilaaha illallaah, wa asyhadu anna muhammadar-rasuulullaah. Allaahumma shalli 'alaa sayyidinaa muhammad wa 'alaa aali sayyidinaa muhammad, kamaa shallaita 'alaa sayyidinaa ibraahiim wa 'alaa aali sayyidinaa ibraahiim, wa baarik 'alaa sayyidinaa muhammad wa 'alaa aali sayyidinaa muhammad, kamaa baarakta 'alaa sayyidinaa ibraahiim wa 'alaa aali sayyidinaa ibraahiim, fil-'aalamiina innaka hamiidum-majiid.`,
        arti: `All respect, blessings, blessings and goodness belong to Allah. May salvation, Allah's mercy and His blessings be upon you, O Prophet. May salvation be upon us and God's pious servants. I testify that there is no god but Allah and I testify that Muhammad is the messenger of Allah. O Allah, bestow mercy on our lord Prophet Muhammad and his family, as You have bestowed mercy on Prophet Ibrahim and his family... Indeed, You are the Most Praiseworthy, the Most Glorious.`
    }
];

// 3. Audio Effects Engine via ffmpeg
async function applyAudioEffect(inputBuffer, effectType) {
    const tempIn = path.join(process.cwd(), 'temp', `audio_in_${Date.now()}_${Math.random().toString(36).substring(7)}.mp3`);
    const tempOut = path.join(process.cwd(), 'temp', `audio_out_${Date.now()}_${Math.random().toString(36).substring(7)}.mp3`);
    
    fs.writeFileSync(tempIn, inputBuffer);
    
    let filter = '';
    switch (effectType.toLowerCase()) {
        case '8d':
        case 'audio8d':
            filter = 'apulsator=hz=0.125';
            break;
        case 'slowed':
        case 'slowreverb':
            filter = 'asetrate=44100*0.85,aresample=44100,aecho=0.8:0.88:60:0.4';
            break;
        case 'nightcore':
        case 'speedup':
            filter = 'asetrate=44100*1.25,aresample=44100';
            break;
        default:
            filter = 'asetrate=44100*1.1,aresample=44100';
    }

    return new Promise((resolve, reject) => {
        exec(`ffmpeg -y -i "${tempIn}" -af "${filter}" "${tempOut}"`, (err) => {
            try { fs.unlinkSync(tempIn); } catch (e) {}
            if (err) {
                try { fs.unlinkSync(tempOut); } catch (e) {}
                return reject(err);
            }
            try {
                const outBuf = fs.readFileSync(tempOut);
                fs.unlinkSync(tempOut);
                resolve(outBuf);
            } catch (e) {
                reject(e);
            }
        });
    });
}

// 4. URL Shortener & Expander
async function shortenUrl(longUrl) {
    try {
        const { data } = await axios.get(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(longUrl)}`, { timeout: 8000 });
        if (data && String(data).startsWith('http')) return String(data).trim();
    } catch (e) {}
    try {
        const { data } = await axios.get(`https://is.gd/create.php?format=simple&url=${encodeURIComponent(longUrl)}`, { timeout: 8000 });
        if (data && String(data).startsWith('http')) return String(data).trim();
    } catch (e) {}
    throw new Error("All URL Shortener providers are busy!");
}

async function expandUrl(shortUrl) {
    try {
        const res = await axios.get(shortUrl, {
            maxRedirects: 10,
            validateStatus: () => true,
            timeout: 8000
        });
        const finalUrl = res.request?.res?.responseUrl || res.config?.url || shortUrl;
        return finalUrl;
    } catch (e) {
        throw new Error(`Failed to expand link: ${e.message}`);
    }
}

// 5. Network / DNS / IP Helpers
async function ipStalk(ip) {
    try {
        const { data } = await axios.get(`http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,message,country,countryCode,region,regionName,city,zip,lat,lon,timezone,isp,org,as,query`, { timeout: 8000 });
        if (data && data.status === 'success') return { status: true, data };
        throw new Error(data.message || "Invalid IP");
    } catch (e) {
        throw new Error(`Failed to track IP: ${e.message}`);
    }
}

// 6. Safe require for VanxOne scrapers
function getScraper(name) {
    try {
        return require(path.join(__dirname, '../scrape/vanxone', name));
    } catch (e) {
        console.warn(`[VanxOne Migrated] Scraper ${name} not available:`, e.message);
        return null;
    }
}


// Namespace export compatibility

// Enhanced normalized islamic data
if (!AYAT_KURSI.audio) AYAT_KURSI.audio = 'https://audio.qurancdn.com/wbw/002_255.mp3';
if (!AYAT_KURSI.virtue) AYAT_KURSI.virtue = "Protects from disturbances from jinn and devils and brings calm.";

const normalizedKisahNabi = KISAH_NABI_LIST.map(n => ({
    name: n.name || n.nabi.replace(/s+AS$/i, ''),
    nabi: n.nabi || (n.name + ' AS'),
    place: n.place || 'Timur Tengah',
    age: n.age || '-',
    story: n.story || n.rangkuman,
    rangkuman: n.rangkuman || n.story
}));

const normalizedBacaanSholat = BACAAN_SHOLAT_DATA.map((s, idx) => ({
    id: idx + 1,
    title: s.title || s.nama,
    nama: s.nama || s.title,
    arabic: s.arabic || s.arab,
    arab: s.arab || s.arabic,
    latin: s.latin,
    translation: s.translation || s.arti,
    arti: s.arti || s.translation
}));

const islamicData = {
    ayatKursi: AYAT_KURSI,
    asmaulHusna: asmaulHusnaData,
    kisahNabi: normalizedKisahNabi,
    bacaanSholat: normalizedBacaanSholat
};

async function safeIpStalk(ip) {
    try {
        const res = await ipStalk(ip);
        return { status: true, data: res };
    } catch (e) {
        return { status: false, error: e.message };
    }
}

module.exports = {
    getLocalGameData,
    asmaulHusnaData,
    AYAT_KURSI,
    KISAH_NABI_LIST,
    BACAAN_SHOLAT_DATA,
    islamicData,
    applyAudioEffect,
    processAudio: applyAudioEffect,
    shortenUrl,
    shortUrl: shortenUrl,
    expandUrl,
    unshortUrl: expandUrl,
    ipStalk: safeIpStalk,
    getScraper
};

