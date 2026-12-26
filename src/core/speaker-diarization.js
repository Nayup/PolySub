import { stripSpeakerPrefix } from "./parsers/speaker-markers.js";

export const SPEAKER_SLOTS = Object.freeze(["N", "M1", "F1", "M2", "F2"]);
export const DIALOGUE_SLOTS = Object.freeze(["M1", "F1", "M2", "F2"]);

const NARRATOR_LABEL_RE = /^(?:narrator|voice\s*over|vo|announcer|commentator|thuyết minh|người dẫn|dẫn chuyện|旁白|解说|ナレーション|ナレーター|내레이션)$/i;

const MALE_LABEL_RE = /\b(?:man|men|male|boy|dad|daddy|father|papa|brother|bro|husband|son|uncle|grandpa|grandfather|king|prince|sir|mr|gentleman|guy|groom|nam|ông|anh|chú|bác|bố|ba|cha|cậu|thầy|chàng|trai)\b|(?:^|[\s0-9_.-])(?:男|男生|男人|男主|先生|爸爸|父亲|哥哥|弟弟|大叔|爷爷|少年|おじさん|お兄さん|父|남자|남성|아버지|오빠|형)(?:$|[\s0-9_.-])/iu;

const FEMALE_LABEL_RE = /\b(?:woman|women|female|girl|mom|mommy|mum|mother|mama|sister|sis|wife|daughter|aunt|grandma|grandmother|queen|princess|madam|ma'am|mrs|ms|miss|lady|bride|nữ|bà|chị|cô|dì|mợ|mẹ|má|nàng|gái)\b|(?:^|[\s0-9_.-])(?:女|女生|女人|女主|女士|小姐|妈妈|母亲|姐姐|妹妹|阿姨|奶奶|少女|おばさん|お姉さん|母|여자|여성|어머니|언니|누나)(?:$|[\s0-9_.-])/iu;

const MALE_NAMES = new Set([
  "john", "david", "michael", "james", "robert", "william", "richard", "thomas", "charles",
  "christopher", "daniel", "matthew", "anthony", "mark", "donald", "steven", "paul", "andrew",
  "joshua", "kenneth", "kevin", "brian", "george", "timothy", "ronald", "edward", "jason",
  "jeffrey", "ryan", "jacob", "gary", "nicholas", "eric", "jonathan", "stephen", "larry",
  "justin", "scott", "brandon", "benjamin", "samuel", "gregory", "alexander", "patrick",
  "frank", "raymond", "jack", "dennis", "jerry", "tyler", "aaron", "jose", "adam", "nathan",
  "henry", "douglas", "zachary", "peter", "kyle", "ethan", "walter", "noah", "jeremy",
  "christian", "keith", "roger", "terry", "gerald", "harold", "sean", "austin", "carl",
  "arthur", "lawrence", "dylan", "jesse", "jordan", "bryan", "billy", "joe", "bruce", "albert",
  "willie", "gabriel", "logan", "alan", "juan", "wayne", "elijah", "randy", "roy", "vincent",
  "ralph", "eugene", "russell", "bobby", "mason", "philip", "louis", "harry", "leo", "max",
  "tom", "bob", "bill", "sam", "ben", "nick", "mike", "chris", "steve", "dan", "jim", "rick",
  "hiroshi", "kenji", "takashi", "taro", "akira", "satoshi", "daisuke", "kazuki", "shinji",
  "minh", "hùng", "dũng", "tuấn", "hoàng", "đức", "hải", "long", "quân", "phong", "thắng",
  "trung", "kiên", "tùng", "sơn", "việt", "khang", "huy", "hiếu", "đạt", "cường", "phúc"
]);

const FEMALE_NAMES = new Set([
  "mary", "patricia", "jennifer", "linda", "elizabeth", "barbara", "susan", "jessica", "sarah",
  "karen", "lisa", "nancy", "betty", "margaret", "sandra", "ashley", "kimberly", "emily",
  "donna", "michelle", "carol", "amanda", "dorothy", "melissa", "deborah", "stephanie",
  "rebecca", "sharon", "laura", "cynthia", "kathleen", "amy", "angela", "shirley", "anna",
  "brenda", "pamela", "emma", "nicole", "helen", "samantha", "katherine", "christine", "debra",
  "rachel", "carolyn", "janet", "catherine", "maria", "heather", "diane", "ruth", "julie",
  "olivia", "joyce", "virginia", "victoria", "kelly", "lauren", "christina", "joan", "evelyn",
  "judith", "megan", "andrea", "cheryl", "hannah", "jacqueline", "martha", "gloria", "teresa",
  "ann", "sara", "madison", "frances", "kathryn", "janice", "jean", "abigail", "alice", "judy",
  "sophia", "grace", "denise", "amber", "doris", "marilyn", "danielle", "beverly", "isabella",
  "theresa", "diana", "natalie", "brittany", "charlotte", "marie", "kayla", "alexis", "lori",
  "claire", "lucy", "rose", "lily", "chloe", "zoe", "mia", "ava", "ella", "kate", "jane",
  "sakura", "yuki", "hana", "mei", "aoi", "yui", "rin", "akane", "haruka", "misaki", "ayumi",
  "linh", "lan", "hoa", "hương", "mai", "thảo", "ngọc", "trang", "huyền", "thu", "vy", "nhi",
  "phương", "quỳnh", "trâm", "yến", "nhung", "hạnh", "dung", "thúy", "nga", "hằng", "vân"
]);

const ANSWER_STARTER_RE = /^(?:(?:yes|yeah|yep|yup|no|nope|nah|sure|of course|exactly|absolutely|definitely|totally|true|agreed|i agree|i disagree|okay|ok|right|well|actually|wait|hold on|really|honestly|sorry|thank you|thanks|hello|hi|hey)\b|(?:vâng|dạ|ừ|ờ|không|đúng vậy|đúng rồi|đúng thế|chính xác|được|chắc chắn|thật ra|thực ra|nhưng mà|khoan|xin lỗi|cảm ơn|chào)\b|(?:はい|いいえ|ええ|うん|ううん|そう|そうですね|そうそう|なるほど|たしかに|確かに|ありがとう|すみません|いや|でも)|(?:对|是的|没错|确实|不是|不|好|好的|行|其实|谢谢|抱歉|等等)|(?:네|예|아니요|아니|맞아요|그렇죠|그래요|고마워|미안))/iu;

// Detects questions even in unpunctuated YouTube/Bilibili ASR tracks
const INTERROGATIVE_CUE_RE = /(?:[?？]["'”’)\]]*$|\b(?:what|why|how|who|where|when)\s+(?:do|did|does|are|is|was|were|can|could|would|will|should|have|has)\s+you\b|^(?:do|did|are|can|could|would|will|have|don't|aren't)\s+you\b|\b(?:right|isn't it|aren't you|don't you|do you think)\s*[.!?]*$|\b(?:bạn có|anh có|chị có|em có|tại sao bạn|làm sao bạn|bạn nghĩ sao|anh nghĩ sao|đúng không|phải không|sao hả|thế nào rồi)\s*[.!?]*$|(?:吗|呢|是不是|对不对|好不好|觉得呢)[。！？!?]*$|(?:ですか|ますか|でしょうか|かな)[。！？!?]*$)/iu;

const SECOND_PERSON_RE = /\b(?:you|your|yours|yourself|bạn|cậu|anh ấy không)\b|(?:あなた|君|きみ|お前|あんた|你|你们|您)/iu;
const FIRST_PERSON_LEAD_RE = /^(?:(?:well|so|actually|yeah|yes|no|um|uh)[,\s]+)?(?:i\b|i'm\b|i've\b|i'd\b|i'll\b|my\b|for me\b|personally\b|tôi\b|mình\b|theo tôi\b|còn tôi\b|với tôi\b|私|僕|俺|わたし|ぼく|おれ|我|我觉得|我认为|저|제|나는)/iu;

export function normalizeSpeakerKey(raw) {
  return String(raw || "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function isLikelyQuestionCue(origText = "", transText = "") {
  const orig = String(origText || "").trim();
  const trans = String(transText || "").trim();
  return INTERROGATIVE_CUE_RE.test(orig) || (trans ? INTERROGATIVE_CUE_RE.test(trans) : false);
}

export function inferGenderFromLabel(rawSpeaker = "", genderHint = "") {
  if (genderHint === "M" || genderHint === "F" || genderHint === "N") return genderHint;
  const clean = String(rawSpeaker || "").trim();
  if (!clean) return "";
  if (NARRATOR_LABEL_RE.test(clean)) return "N";
  if (FEMALE_LABEL_RE.test(clean)) return "F";
  if (MALE_LABEL_RE.test(clean)) return "M";

  const tokens = clean.toLowerCase().replace(/[^a-zà-ỹ\s]/gi, " ").split(/\s+/).filter(Boolean);
  for (const tok of tokens) {
    if (FEMALE_NAMES.has(tok)) return "F";
    if (MALE_NAMES.has(tok)) return "M";
  }
  return "";
}

export function inferGenderFromText(origText = "", transText = "") {
  const orig = String(origText || "").trim();
  const trans = String(transText || "").trim();

  if (/^(?:俺|僕|おいら|わし)(?:は|が|も|の|に|を|さ|、|\s)/.test(orig)) return "M";
  if (/^(?:あたし|わたくし)(?:は|が|も|の|に|を|、|\s)|(?:だわ|わよ|かしら)[。！？!?]?$/.test(orig)) return "F";

  if (/\bI(?:'m|\s+am)\s+(?:a\s+)?(?:man|boy|father|dad|husband|brother|son|guy|king)\b/i.test(orig)) return "M";
  if (/\bI(?:'m|\s+am)\s+(?:a\s+)?(?:woman|girl|mother|mom|mum|wife|sister|daughter|lady|queen)\b/i.test(orig)) return "F";

  const viSample = trans || orig;
  if (/\b(?:em\s+(?:cảm ơn|xin lỗi|yêu|nhớ|thương|nghĩ|biết|muốn|sợ|không|chưa|đang|sẽ|đã)\s+anh|(?:dạ|vâng)[,\s]+em\b|em\s+vâng\b)/i.test(viSample)) {
    return "F";
  }
  if (/\b(?:anh\s+(?:cảm ơn|xin lỗi|yêu|nhớ|thương|nghĩ|biết|muốn|hứa|sẽ|đã|đang|không|chưa)\s+em)\b/i.test(viSample)) {
    return "M";
  }
  return "";
}

function inferAddresseeGender(origText = "", transText = "") {
  const combined = `${origText} ${transText}`;
  if (/(?:,\s*|\b(?:thank you|thanks|yes|no|sorry|hey|hi|hello)\s+)(?:mom|mother|mum|ma'am|madam|miss|mrs|sis|sister)\b|\b(?:cảm ơn|xin lỗi|chào|thưa|dạ thưa)\s+(?:mẹ|má|chị|cô|bà|dì)\b/i.test(combined)) {
    return "F";
  }
  if (/(?:,\s*|\b(?:thank you|thanks|yes|no|sorry|hey|hi|hello)\s+)(?:dad|father|sir|mr|bro|brother)\b|\b(?:cảm ơn|xin lỗi|chào|thưa|dạ thưa)\s+(?:bố|ba|cha|anh|ông|chú|bác|thầy)\b/i.test(combined)) {
    return "M";
  }
  return "";
}

function oppositeInPair(slot, pair) {
  if (Array.isArray(pair) && pair.length >= 2) {
    if (slot === pair[0]) return pair[1];
    if (slot === pair[1]) return pair[0];
    return pair[0];
  }
  if (slot === "M1") return "F1";
  if (slot === "F1") return "M1";
  if (slot === "M2") return "F1";
  if (slot === "F2") return "M1";
  return "M1";
}

function pickSlotForGender(gender, usedCounts, avoidSlot = "") {
  if (gender === "N") return "N";
  if (gender === "M") {
    if (avoidSlot === "M1") return "M2";
    return usedCounts.M1 <= usedCounts.M2 ? "M1" : "M2";
  }
  if (gender === "F") {
    if (avoidSlot === "F1") return "F2";
    return usedCounts.F1 <= usedCounts.F2 ? "F1" : "F2";
  }
  if (!avoidSlot || avoidSlot === "N") return usedCounts.M1 <= usedCounts.F1 ? "M1" : "F1";
  return oppositeInPair(avoidSlot, null);
}

export function splitTranslatedDialogueTurns(transText, expectedTurns) {
  const clean = String(transText || "").trim();
  if (!clean || expectedTurns < 2) return null;

  const dashParts = clean
    .split(/(?:^|\n|\s+)[-–—―]\s+/)
    .map(part => stripSpeakerPrefix(part).body.trim())
    .filter(Boolean);
  if (dashParts.length === expectedTurns) return dashParts;

  const lineParts = clean
    .split(/\r?\n/)
    .map(part => stripSpeakerPrefix(part.replace(/^[-–—―]\s*/, "")).body.trim())
    .filter(Boolean);
  if (lineParts.length === expectedTurns) return lineParts;

  if (expectedTurns === 2) {
    const punct = /^(.+?[.!?…。！？]["'”)]?)\s+(.+)$/.exec(clean);
    if (punct && punct[1].trim() && punct[2].trim()) {
      return [ stripSpeakerPrefix(punct[1]).body.trim(), stripSpeakerPrefix(punct[2]).body.trim() ];
    }
  }
  return null;
}

function isConversationalTurnBoundary(prev, curr) {
  if (!prev || !curr) return false;
  const gap = (curr.startMs ?? 0) - (prev.endMs ?? 0);
  if (gap < -80 || gap > 3200) return false;

  const prevSample = String(prev.trans || prev.text || "").trim();
  const currSample = String(curr.trans || curr.text || "").trim();
  const prevQuestion = isLikelyQuestionCue(prev.text, prev.trans);

  // 1. Direct answer or reaction following a question (punctuated or ASR interrogative)
  if (prevQuestion && (ANSWER_STARTER_RE.test(currSample) || FIRST_PERSON_LEAD_RE.test(currSample) || gap >= 180)) {
    return true;
  }

  // 2. Strong turn-entry reaction ("Exactly!", "Yeah, ...", "Đúng rồi, ...") after a completed sentence + turn pause
  const prevCompleted = /[.!?…。！？]["'”’)\]]*$/.test(String(prev.text || "").trim()) || gap >= 320;
  if (prevCompleted && gap >= 220 && ANSWER_STARTER_RE.test(currSample)) {
    return true;
  }

  // 3. Deictic perspective flip:
  //    (a) Speaker A addresses "you", pause >= 240ms -> Speaker B replies starting with "I / tôi"
  //    (b) Speaker B finishes 1st-person "I / tôi" statement, pause >= 240ms -> Speaker A asks a new "you" question
  if (prevCompleted && gap >= 240) {
    if (SECOND_PERSON_RE.test(prev.text || prevSample) &&
        !FIRST_PERSON_LEAD_RE.test(prev.text || "") &&
        FIRST_PERSON_LEAD_RE.test(curr.text || currSample)) {
      return true;
    }
    if (FIRST_PERSON_LEAD_RE.test(prev.text || prevSample) &&
        !prevQuestion &&
        isLikelyQuestionCue(curr.text, curr.trans) &&
        SECOND_PERSON_RE.test(curr.text || currSample)) {
      return true;
    }
  }

  return false;
}

/**
 * Pure speaker diarization across a subtitle track, fusing:
 *  - Explicit parser signals (>>, <v Name>, [Name]:, wpWinPosId, - A / - B)
 *  - Conversational turn-taking & ASR question/answer deictic shifts
 *  - Real-time acoustic 2-voice observations (`acoustic = { slots: {}, pair: [] }`)
 *  - Manual user overrides (`overrides`)
 */
export function assignTrackSpeakers(subtitles, overrides = null, acoustic = null) {
  const list = Array.isArray(subtitles) ? subtitles : [];
  if (!list.length) return [];

  const getOverride = key => {
    if (!overrides) return "";
    const val = typeof overrides.get === "function" ? overrides.get(key) : overrides[key];
    return SPEAKER_SLOTS.includes(val) ? val : "";
  };

  const acousticSlots = acoustic?.slots || null;
  const acousticPair = Array.isArray(acoustic?.pair) ? acoustic.pair.filter(s => DIALOGUE_SLOTS.includes(s)) : [];
  const getAcoustic = idx => {
    if (!acousticSlots) return "";
    const val = typeof acousticSlots.get === "function" ? acousticSlots.get(idx) : acousticSlots[idx];
    return DIALOGUE_SLOTS.includes(val) ? val : "";
  };

  const namedMap = new Map();
  const namedOrder = [];
  let hasTurnMarkers = false;
  const posIds = new Set();

  for (let i = 0; i < list.length; i++) {
    const sub = list[i];
    const meta = sub?.speakerMeta;
    if (meta?.speakerTurn || meta?.dialogueLines?.length >= 2) hasTurnMarkers = true;
    if (Number.isInteger(meta?.winPosId)) posIds.add(meta.winPosId);

    const candidates = [];
    if (meta?.rawSpeaker) candidates.push({ name: meta.rawSpeaker, hint: meta.genderHint || "" });
    if (meta?.dialogueLines) {
      for (const dl of meta.dialogueLines) {
        if (dl.rawSpeaker) candidates.push({ name: dl.rawSpeaker, hint: dl.genderHint || "" });
      }
    }
    for (const c of candidates) {
      const key = normalizeSpeakerKey(c.name);
      if (!key) continue;
      if (!namedMap.has(key)) {
        namedMap.set(key, { key, raw: c.name, gender: inferGenderFromLabel(c.name, c.hint) });
        namedOrder.push(key);
      } else if (!namedMap.get(key).gender && c.hint) {
        namedMap.get(key).gender = inferGenderFromLabel(c.name, c.hint);
      }
    }
  }

  const namedCounts = { M1: 0, F1: 0, M2: 0, F2: 0 };
  let unnamedParity = 0;
  for (const key of namedOrder) {
    const entry = namedMap.get(key);
    const manual = getOverride("name:" + key);
    if (manual) {
      entry.slot = manual;
      if (namedCounts[manual] !== undefined) namedCounts[manual]++;
      continue;
    }
    if (entry.gender === "N") {
      entry.slot = "N";
    } else if (entry.gender === "M") {
      entry.slot = namedCounts.M1 === 0 ? "M1" : namedCounts.M2 === 0 ? "M2" : (namedCounts.M1 <= namedCounts.M2 ? "M1" : "M2");
      namedCounts[entry.slot]++;
    } else if (entry.gender === "F") {
      entry.slot = namedCounts.F1 === 0 ? "F1" : namedCounts.F2 === 0 ? "F2" : (namedCounts.F1 <= namedCounts.F2 ? "F1" : "F2");
      namedCounts[entry.slot]++;
    } else {
      entry.slot = DIALOGUE_SLOTS[unnamedParity % DIALOGUE_SLOTS.length];
      unnamedParity++;
      namedCounts[entry.slot]++;
    }
  }

  const posSlotMap = new Map();
  if (posIds.size >= 2) {
    let idx = 0;
    for (const pid of posIds) {
      posSlotMap.set(pid, DIALOGUE_SLOTS[idx % DIALOGUE_SLOTS.length]);
      idx++;
    }
  }

  const seenAcousticSlots = new Set();
  if (acousticSlots) {
    for (let i = 0; i < list.length; i++) {
      const a = getAcoustic(i);
      if (a) seenAcousticSlots.add(a);
    }
  }
  const hasTwoAcousticVoices = acousticPair.length >= 2 || seenAcousticSlots.size >= 2;
  const activePair = acousticPair.length >= 2
    ? acousticPair
    : seenAcousticSlots.size >= 2
      ? [...seenAcousticSlots].slice(0, 2)
      : null;

  const hasExplicitDialogue = namedMap.size >= 2 || hasTurnMarkers || posIds.size >= 2 || hasTwoAcousticVoices;

  let conversationalTurns = 0;
  const textGenders = list.map(sub => inferGenderFromText(sub?.text, sub?.trans));
  const seenGenders = new Set(textGenders.filter(Boolean));
  for (let i = 0; i + 1 < list.length; i++) {
    if (isConversationalTurnBoundary(list[i], list[i + 1])) conversationalTurns++;
  }

  const isConversational = hasExplicitDialogue || conversationalTurns >= 1 || seenGenders.size >= 2;
  const hasManualAny = Boolean(overrides && (typeof overrides.size === "number" ? overrides.size > 0 : Object.keys(overrides).length > 0));

  if (!isConversational && !hasManualAny) {
    const steadyGender = [...seenGenders][0] || (namedOrder[0] ? namedMap.get(namedOrder[0]).gender : "");
    const steadySlot = steadyGender === "F" ? "F1" : steadyGender === "M" ? "M1" : "N";
    return list.map((_, i) => ({
      slot: getOverride("cue:" + i) || steadySlot,
      speakerKey: namedOrder[0] || "",
      turns: null
    }));
  }

  const plan = new Array(list.length);
  const usedCounts = { M1: 0, F1: 0, M2: 0, F2: 0 };
  let activeSlot = activePair ? activePair[0] : "M1";
  let prevSlot = "";
  let nextAddresseeHint = "";

  for (let i = 0; i < list.length; i++) {
    const sub = list[i];
    const meta = sub?.speakerMeta;
    const prev = i > 0 ? list[i - 1] : null;
    const gap = prev ? (sub.startMs - prev.endMs) : 0;
    const manualCue = getOverride("cue:" + i);

    if (meta?.dialogueLines?.length >= 2 && !manualCue) {
      let turnPrevSlot = activeSlot;
      const turns = meta.dialogueLines.map((dl, tIdx) => {
        const key = normalizeSpeakerKey(dl.rawSpeaker);
        let tSlot = key && (getOverride("name:" + key) || namedMap.get(key)?.slot);
        if (!tSlot) {
          const g = inferGenderFromLabel(dl.rawSpeaker, dl.genderHint) || inferGenderFromText(dl.text, "");
          if (g) {
            tSlot = pickSlotForGender(g, usedCounts, tIdx > 0 ? turnPrevSlot : "");
          } else if (tIdx === 0) {
            tSlot = prev ? oppositeInPair(activeSlot, activePair) : (activePair ? activePair[0] : "M1");
          } else {
            tSlot = oppositeInPair(turnPrevSlot, activePair);
          }
        }
        turnPrevSlot = tSlot;
        if (usedCounts[tSlot] !== undefined) usedCounts[tSlot]++;
        return { slot: tSlot, rawSpeaker: key, rawText: dl.text };
      });
      activeSlot = turns[turns.length - 1].slot;
      prevSlot = activeSlot;
      nextAddresseeHint = "";
      plan[i] = { slot: turns[0].slot, speakerKey: turns[0].rawSpeaker || "", turns };
      continue;
    }

    const rawKey = normalizeSpeakerKey(meta?.rawSpeaker);
    const acousticSlot = getAcoustic(i);
    let slot = manualCue ||
      (rawKey && (getOverride("name:" + rawKey) || namedMap.get(rawKey)?.slot)) ||
      acousticSlot ||
      "";

    if (!slot && Number.isInteger(meta?.winPosId) && posSlotMap.has(meta.winPosId)) {
      slot = posSlotMap.get(meta.winPosId);
    }

    if (!slot) {
      const explicitTurn = Boolean(meta?.speakerTurn);
      const dialogTurn = prev ? isConversationalTurnBoundary(prev, sub) : false;
      // When 2 acoustic voices were confirmed in this video, also alternate on clear inter-sentence speaker pauses
      const acousticPauseTurn = hasTwoAcousticVoices && prev && gap >= 420 &&
        /[.!?…。！？]["'”’)\]]*$/.test(String(prev.text || "").trim());
      const lineGender = inferGenderFromLabel(meta?.rawSpeaker, meta?.genderHint) || textGenders[i];

      if (i === 0) {
        slot = lineGender ? pickSlotForGender(lineGender, usedCounts) : (activePair ? activePair[0] : "M1");
      } else if (explicitTurn || dialogTurn || acousticPauseTurn) {
        const targetGender = lineGender || nextAddresseeHint;
        slot = targetGender && !activePair
          ? pickSlotForGender(targetGender, usedCounts, activeSlot)
          : oppositeInPair(activeSlot, activePair);
      } else if (lineGender && ((lineGender === "M" && activeSlot.startsWith("F")) || (lineGender === "F" && activeSlot.startsWith("M")))) {
        slot = pickSlotForGender(lineGender, usedCounts, activeSlot);
      } else if (gap > 6500 && !rawKey) {
        slot = lineGender ? pickSlotForGender(lineGender, usedCounts) : (prevSlot || activeSlot);
      } else {
        slot = activeSlot;
      }
    }

    activeSlot = slot;
    prevSlot = slot;
    if (usedCounts[slot] !== undefined) usedCounts[slot]++;
    nextAddresseeHint = inferAddresseeGender(sub.text, sub.trans);
    plan[i] = { slot, speakerKey: rawKey, turns: null };
  }

  return plan;
}
