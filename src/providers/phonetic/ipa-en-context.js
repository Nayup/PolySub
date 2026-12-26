import { g2pEnglishWordGated } from "./g2p-en.js";

// Compact high-frequency core lexicon used as instant baseline when external TSV is unavailable
// (e.g. minimal unit-test harnesses or before asset load). Production loads ~40k CMU/ipa-dict entries.
const CORE_EN_LEXICON = {
  i: "aɪ", me: "mi", my: "maɪ", mine: "maɪn", myself: "maɪˈsɛlf",
  you: "ju", your: "jʊr", yours: "jʊrz", yourself: "jʊrˈsɛlf",
  he: "hi", him: "hɪm", his: "hɪz", himself: "hɪmˈsɛlf",
  she: "ʃi", her: "hɜr", hers: "hɜrz", herself: "hɜrˈsɛlf",
  it: "ɪt", its: "ɪts", itself: "ɪtˈsɛlf",
  we: "wi", us: "ʌs", our: "aʊər", ours: "aʊərz", ourselves: "ˌaʊərˈsɛlvz",
  they: "ðeɪ", them: "ðɛm", their: "ðɛr", theirs: "ðɛrz", themselves: "ðɛmˈsɛlvz",
  the: "ðə", a: "ə", an: "ən", this: "ðɪs", that: "ðæt", these: "ðiz", those: "ðoʊz",
  is: "ɪz", am: "æm", are: "ɑr", was: "wʌz", were: "wɜr", be: "bi", been: "bɪn", being: "ˈbiɪŋ",
  have: "hæv", has: "hæz", had: "hæd", having: "ˈhævɪŋ",
  do: "du", does: "dʌz", did: "dɪd", done: "dʌn", doing: "ˈduɪŋ",
  will: "wɪl", would: "wʊd", can: "kæn", could: "kʊd", should: "ʃʊd", must: "mʌst", may: "meɪ", might: "maɪt", shall: "ʃæl",
  not: "nɑt", no: "noʊ", yes: "jɛs", yeah: "jæ", okay: "oʊˈkeɪ", ok: "oʊˈkeɪ",
  and: "ænd", or: "ɔr", but: "bʌt", if: "ɪf", because: "bɪˈkɔz", so: "soʊ", than: "ðæn", then: "ðɛn",
  in: "ɪn", on: "ɑn", at: "æt", to: "tu", of: "ʌv", for: "fɔr", with: "wɪð", by: "baɪ", from: "frʌm",
  about: "əˈbaʊt", into: "ˈɪntu", through: "θru", after: "ˈæftər", before: "bɪˈfɔr", between: "bɪˈtwin",
  under: "ˈʌndər", over: "ˈoʊvər", out: "aʊt", up: "ʌp", down: "daʊn", off: "ɔf", as: "æz",
  what: "wʌt", who: "hu", where: "wɛr", when: "wɛn", why: "waɪ", how: "haʊ", which: "wɪtʃ",
  all: "ɔl", some: "sʌm", any: "ˈɛni", every: "ˈɛvri", each: "itʃ", many: "ˈmɛni", much: "mʌtʃ", more: "mɔr", most: "moʊst",
  one: "wʌn", two: "tu", three: "θri", four: "fɔr", five: "faɪv", six: "sɪks", seven: "ˈsɛvən", eight: "eɪt", nine: "naɪn", ten: "tɛn",
  first: "fɜrst", second: "ˈsɛkənd", third: "θɜrd", last: "læst", next: "nɛkst", new: "nu", old: "oʊld",
  good: "ɡʊd", great: "ɡreɪt", best: "bɛst", better: "ˈbɛtər", bad: "bæd", big: "bɪɡ", small: "smɔl", long: "lɔŋ", little: "ˈlɪtəl",
  very: "ˈvɛri", really: "ˈrɪli", just: "dʒʌst", only: "ˈoʊnli", also: "ˈɔlsoʊ", now: "naʊ", here: "hɪr", there: "ðɛr",
  today: "təˈdeɪ", yesterday: "ˈjɛstərˌdeɪ", tomorrow: "təˈmɑroʊ", already: "ɔlˈrɛdi", never: "ˈnɛvər", always: "ˈɔlweɪz",
  time: "taɪm", day: "deɪ", year: "jɪr", way: "weɪ", world: "wɜrld", life: "laɪf", people: "ˈpipəl",
  man: "mæn", woman: "ˈwʊmən", friend: "frɛnd", book: "bʊk", music: "ˈmjuzɪk", show: "ʃoʊ", video: "ˈvɪdioʊ",
  hour: "ˈaʊər", apple: "ˈæpəl", university: "ˌjunəˈvɜrsəti", language: "ˈlæŋɡwɪdʒ", water: "ˈwɔtər",
  go: "ɡoʊ", went: "wɛnt", gone: "ɡɔn", come: "kʌm", came: "keɪm", make: "meɪk", made: "meɪd",
  take: "teɪk", took: "tʊk", see: "si", saw: "sɔ", know: "noʊ", knew: "nu", think: "θɪŋk", thought: "θɔt",
  get: "ɡɛt", got: "ɡɑt", give: "ɡɪv", gave: "ɡeɪv", say: "seɪ", said: "sɛd", tell: "tɛl", told: "toʊld",
  want: "wɑnt", need: "nid", like: "laɪk", love: "lʌv", learn: "lɜrn", learning: "ˈlɜrnɪŋ",
  watch: "wɑtʃ", listen: "ˈlɪsən", speak: "spik", talk: "tɔk", work: "wɜrk", play: "pleɪ",
  "i'm": "aɪm", "i've": "aɪv", "i'll": "aɪl", "i'd": "aɪd",
  "you're": "jʊr", "you've": "juv", "you'll": "jul", "you'd": "jud",
  "he's": "hiz", "he'll": "hil", "he'd": "hid", "she's": "ʃiz", "she'll": "ʃil", "she'd": "ʃid",
  "it's": "ɪts", "it'll": "ˈɪtəl", "we're": "wɪr", "we've": "wiv", "we'll": "wil", "we'd": "wid",
  "they're": "ðɛr", "they've": "ðeɪv", "they'll": "ðeɪl", "they'd": "ðeɪd",
  "that's": "ðæts", "there's": "ðɛrz", "here's": "hɪrz", "what's": "wʌts", "who's": "huz",
  "isn't": "ˈɪzənt", "aren't": "ɑrnt", "wasn't": "ˈwɑzənt", "weren't": "wɜrnt",
  "don't": "doʊnt", "doesn't": "ˈdʌzənt", "didn't": "ˈdɪdənt",
  "can't": "kænt", "couldn't": "ˈkʊdənt", "won't": "woʊnt", "wouldn't": "ˈwʊdənt", "shouldn't": "ˈʃʊdənt",
  "haven't": "ˈhævənt", "hasn't": "ˈhæzənt", "hadn't": "ˈhædənt", "let's": "lɛts",
  "would've": "ˈwʊdəv", "could've": "ˈkʊdəv", "should've": "ˈʃʊdəv", "might've": "ˈmaɪtəv", "must've": "ˈmʌstəv",
  "i'd've": "ˈaɪdəv", "you'd've": "ˈjudəv", "he'd've": "ˈhidəv", "she'd've": "ˈʃidəv", "we'd've": "ˈwidəv", "they'd've": "ˈðeɪdəv",
  "shouldn't've": "ˈʃʊdəntəv", "couldn't've": "ˈkʊdəntəv", "wouldn't've": "ˈwʊdəntəv",
  gonna: "ˈɡɑnə", wanna: "ˈwɑnə", gotta: "ˈɡɑtə", kinda: "ˈkaɪndə", sorta: "ˈsɔrtə",
  "wi-fi": "ˈwaɪˌfaɪ", wifi: "ˈwaɪˌfaɪ", json: "ˈdʒeɪsən", oauth: "ˈoʊˌɔθ", saas: "sæs",
  "café": "kæˈfeɪ", "pokémon": "ˈpoʊkiˌmɑn", "résumé": "ˈrɛzəˌmeɪ", "naïve": "naɪˈiv",
  "fiancé": "fiˈɑnseɪ", "cliché": "kliˈʃeɪ", "déjà": "ˌdeɪˈʒɑ", "beyoncé": "biˈɑnseɪ", "beyoncé's": "biˈɑnseɪz"
};

const CORE_EN_GB_LEXICON = {
  i: "aɪ", me: "miː", my: "maɪ", you: "juː", your: "jɔː", he: "hiː", him: "hɪm", his: "hɪz",
  she: "ʃiː", her: "hɜː", it: "ɪt", its: "ɪts", we: "wiː", us: "ʌs", our: "aʊə",
  they: "ðeɪ", them: "ðɛm", their: "ðeə",
  the: "ðə", a: "ə", an: "ən", this: "ðɪs", that: "ðæt", these: "ðiːz", those: "ðəʊz",
  is: "ɪz", am: "æm", are: "ɑː", was: "wɒz", were: "wɜː", be: "biː", been: "biːn",
  have: "hæv", has: "hæz", had: "hæd", do: "duː", does: "dʌz", did: "dɪd",
  will: "wɪl", would: "wʊd", can: "kæn", could: "kʊd", should: "ʃʊd", must: "mʌst", may: "meɪ", might: "maɪt",
  not: "nɒt", no: "nəʊ", yes: "jɛs", na: "nɑː", and: "ænd", or: "ɔː", but: "bʌt", if: "ɪf", so: "səʊ",
  in: "ɪn", on: "ɒn", at: "æt", to: "tuː", of: "ɒv", for: "fɔː", with: "wɪð", by: "baɪ", from: "frɒm",
  what: "wɒt", who: "huː", where: "weə", when: "wɛn", why: "waɪ", how: "haʊ",
  here: "hɪə", there: "ðeə", water: "ˈwɔːtə", better: "ˈbɛtə", car: "kɑː", world: "wɜːld",
  schedule: "ˈʃɛdjuːl", tomato: "təˈmɑːtəʊ", glass: "ɡlɑːs", dance: "dɑːns", bath: "bɑːθ", half: "hɑːf",
  "i'm": "aɪm", "i've": "aɪv", "i'll": "aɪl", "i'd": "aɪd",
  "you're": "jɔː", "you've": "juːv", "you'll": "juːl", "you'd": "juːd",
  "he's": "hiːz", "she's": "ʃiːz", "it's": "ɪts", "we're": "wɪə", "they're": "ðeə",
  "that's": "ðæts", "there's": "ðeəz", "here's": "hɪəz", "what's": "wɒts",
  "isn't": "ˈɪzənt", "aren't": "ɑːnt", "wasn't": "ˈwɒzənt", "weren't": "wɜːnt",
  "don't": "dəʊnt", "doesn't": "ˈdʌzənt", "didn't": "ˈdɪdənt",
  "can't": "kɑːnt", "couldn't": "ˈkʊdənt", "won't": "wəʊnt", "wouldn't": "ˈwʊdənt", "shouldn't": "ˈʃʊdənt",
  "haven't": "ˈhævənt", "hasn't": "ˈhæzənt", "hadn't": "ˈhædənt", "let's": "lɛts",
  "would've": "ˈwʊdəv", "could've": "ˈkʊdəv", "should've": "ˈʃʊdəv",
  "shouldn't've": "ˈʃʊdəntəv", "couldn't've": "ˈkʊdəntəv", "wouldn't've": "ˈwʊdəntəv",
  "wi-fi": "ˈwaɪfaɪ", wifi: "ˈwaɪfaɪ", json: "ˈdʒeɪsən", oauth: "ˈəʊɔːθ", saas: "sæs",
  "café": "ˈkæfeɪ", "pokémon": "ˈpəʊkimɒn", "résumé": "ˈrɛzjumeɪ", "naïve": "naɪˈiːv",
  "fiancé": "fiˈɒnseɪ", "cliché": "ˈkliːʃeɪ", "déjà": "ˌdeɪˈʒɑː", "beyoncé": "biˈɒnseɪ", "beyoncé's": "biˈɒnseɪz"
};

const KNOWN_ABBREVIATIONS_GB = {
  "e.g.": "iː dʒiː", "i.e.": "aɪ iː", "a.m.": "eɪ ɛm", "p.m.": "piː ɛm", "etc.": "ɛtˈsɛtərə", "vs.": "ˈvɜːsəs",
  "dr.": "ˈdɒktə", "mr.": "ˈmɪstə", "mrs.": "ˈmɪsɪz", "ms.": "mɪz", "prof.": "prəˈfɛsə",
  "jr.": "ˈdʒuːnjə", "sr.": "ˈsiːnjə", "st.": "seɪnt",
  "jan.": "ˈdʒænjuəri", "feb.": "ˈfɛbruəri", "mar.": "mɑːtʃ", "apr.": "ˈeɪprəl", "aug.": "ˈɔːɡəst",
  "sep.": "sɛpˈtɛmbə", "sept.": "sɛpˈtɛmbə", "oct.": "ɒkˈtəʊbə", "nov.": "nəʊˈvɛmbə", "dec.": "dɪˈsɛmbə"
};

const ORDINAL_IPA_GB = {
  "1st": "fɜːst", "2nd": "ˈsɛkənd", "3rd": "θɜːd", "4th": "fɔːθ", "5th": "fɪfθ",
  "6th": "sɪksθ", "7th": "ˈsɛvənθ", "8th": "eɪtθ", "9th": "naɪnθ", "10th": "tɛnθ",
  "11th": "ɪˈlɛvənθ", "12th": "twɛlfθ", "13th": "ˌθɜːˈtiːnθ", "14th": "ˌfɔːˈtiːnθ",
  "15th": "ˌfɪfˈtiːnθ", "16th": "ˌsɪksˈtiːnθ", "17th": "ˌsɛvənˈtiːnθ", "18th": "ˌeɪˈtiːnθ",
  "19th": "ˌnaɪnˈtiːnθ", "20th": "ˈtwɛntiəθ", "21st": "ˈtwɛnti fɜːst", "22nd": "ˈtwɛnti ˈsɛkənd",
  "23rd": "ˈtwɛnti θɜːd", "24th": "ˈtwɛnti fɔːθ", "25th": "ˈtwɛnti fɪfθ", "26th": "ˈtwɛnti sɪksθ",
  "27th": "ˈtwɛnti ˈsɛvənθ", "28th": "ˈtwɛnti eɪtθ", "29th": "ˈtwɛnti naɪnθ", "30th": "ˈθɜːtiəθ",
  "31st": "ˈθɜːti fɜːst"
};

const DIGIT_WORDS_GB = {
  "0": "ˈzɪərəʊ", "1": "wʌn", "2": "tuː", "3": "θriː", "4": "fɔː", "5": "faɪv",
  "6": "sɪks", "7": "ˈsɛvən", "8": "eɪt", "9": "naɪn", "10": "tɛn",
  "11": "ɪˈlɛvən", "12": "twɛlv", "20": "ˈtwɛnti", "30": "ˈθɜːti",
  "40": "ˈfɔːti", "50": "ˈfɪfti", "100": "ˈhʌndrəd", "1000": "ˈθaʊzənd"
};

const STRESS_SHIFT_PAIRS_GB = {
  record: { noun: "ˈrɛkɔːd", verb: "rɪˈkɔːd" },
  present: { noun: "ˈprɛzənt", verb: "prɪˈzɛnt" },
  object: { noun: "ˈɒbdʒɪkt", verb: "əbˈdʒɛkt" },
  project: { noun: "ˈprɒdʒɛkt", verb: "prəˈdʒɛkt" },
  produce: { noun: "ˈprɒdjuːs", verb: "prəˈdjuːs" },
  conflict: { noun: "ˈkɒnflɪkt", verb: "kənˈflɪkt" },
  contrast: { noun: "ˈkɒntrɑːst", verb: "kənˈtrɑːst" },
  contract: { noun: "ˈkɒntrækt", verb: "kənˈtrækt" },
  conduct: { noun: "ˈkɒndʌkt", verb: "kənˈdʌkt" },
  contest: { noun: "ˈkɒntɛst", verb: "kənˈtɛst" },
  convert: { noun: "ˈkɒnvɜːt", verb: "kənˈvɜːt" },
  decrease: { noun: "ˈdiːkriːs", verb: "dɪˈkriːs" },
  increase: { noun: "ˈɪnkriːs", verb: "ɪnˈkriːs" },
  discount: { noun: "ˈdɪskaʊnt", verb: "dɪsˈkaʊnt" },
  export: { noun: "ˈɛkspɔːt", verb: "ɪkˈspɔːt" },
  import: { noun: "ˈɪmpɔːt", verb: "ɪmˈpɔːt" },
  insult: { noun: "ˈɪnsʌlt", verb: "ɪnˈsʌlt" },
  permit: { noun: "ˈpɜːmɪt", verb: "pəˈmɪt" },
  protest: { noun: "ˈprəʊtɛst", verb: "prəˈtɛst" },
  rebel: { noun: "ˈrɛbəl", verb: "rɪˈbɛl" },
  refund: { noun: "ˈriːfʌnd", verb: "rɪˈfʌnd" },
  reject: { noun: "ˈriːdʒɛkt", verb: "rɪˈdʒɛkt" },
  suspect: { noun: "ˈsʌspɛkt", verb: "səˈspɛkt" },
  subject: { noun: "ˈsʌbdʒɪkt", verb: "səbˈdʒɛkt" },
  transfer: { noun: "ˈtrænsfɜː", verb: "trænsˈfɜː" },
  transport: { noun: "ˈtrænspɔːt", verb: "trænˈspɔːt" },
  progress: { noun: "ˈprəʊɡrɛs", verb: "prəˈɡrɛs" },
  address: { noun: "əˈdrɛs", verb: "əˈdrɛs" },
  digest: { noun: "ˈdaɪdʒɛst", verb: "daɪˈdʒɛst" },
  extract: { noun: "ˈɛkstrækt", verb: "ɪkˈstrækt" },
  escort: { noun: "ˈɛskɔːt", verb: "ɪˈskɔːt" },
  upset: { noun: "ˈʌpsɛt", verb: "ʌpˈsɛt" },
  refuse: { noun: "ˈrɛfjuːs", verb: "rɪˈfjuːz" },
  desert: { noun: "ˈdɛzət", verb: "dɪˈzɜːt" },
  resume: { noun: "ˈrɛzjumeɪ", verb: "rɪˈzjuːm" },
  use: { noun: "juːs", verb: "juːz" },
  excuse: { noun: "ɪkˈskjuːs", verb: "ɪkˈskjuːz" },
  house: { noun: "haʊs", verb: "haʊz" },
  abuse: { noun: "əˈbjuːs", verb: "əˈbjuːz" }
};

const KNOWN_ABBREVIATIONS = {
  "e.g.": "i dʒi",
  "i.e.": "aɪ i",
  "a.m.": "eɪ ɛm",
  "p.m.": "pi ɛm",
  "etc.": "ɛtˈsɛtərə",
  "vs.": "ˈvɜrsəs",
  "dr.": "ˈdɑktər",
  "mr.": "ˈmɪstər",
  "mrs.": "ˈmɪsɪz",
  "ms.": "mɪz",
  "prof.": "prəˈfɛsər",
  "jr.": "ˈdʒunjər",
  "sr.": "ˈsinjər",
  "st.": "seɪnt",
  "jan.": "ˈdʒænjuˌɛri",
  "feb.": "ˈfɛbjuˌɛri",
  "mar.": "mɑrtʃ",
  "apr.": "ˈeɪprəl",
  "aug.": "ˈɔɡəst",
  "sep.": "sɛpˈtɛmbər",
  "sept.": "sɛpˈtɛmbər",
  "oct.": "ɑkˈtoʊbər",
  "nov.": "noʊˈvɛmbər",
  "dec.": "dɪˈsɛmbər"
};

const ORDINAL_IPA = {
  "1st": "fɜrst", "2nd": "ˈsɛkənd", "3rd": "θɜrd", "4th": "fɔrθ", "5th": "fɪfθ",
  "6th": "sɪksθ", "7th": "ˈsɛvənθ", "8th": "eɪtθ", "9th": "naɪnθ", "10th": "tɛnθ",
  "11th": "ɪˈlɛvənθ", "12th": "twɛlfθ", "13th": "ˌθɜrˈtinθ", "14th": "ˌfɔrˈtinθ",
  "15th": "ˌfɪfˈtinθ", "16th": "ˌsɪksˈtinθ", "17th": "ˌsɛvənˈtinθ", "18th": "ˌeɪˈtinθ",
  "19th": "ˌnaɪnˈtinθ", "20th": "ˈtwɛntiəθ", "21st": "ˈtwɛnti fɜrst", "22nd": "ˈtwɛnti ˈsɛkənd",
  "23rd": "ˈtwɛnti θɜrd", "24th": "ˈtwɛnti fɔrθ", "25th": "ˈtwɛnti fɪfθ", "26th": "ˈtwɛnti sɪksθ",
  "27th": "ˈtwɛnti ˈsɛvənθ", "28th": "ˈtwɛnti eɪtθ", "29th": "ˈtwɛnti naɪnθ", "30th": "ˈθɜrtiəθ",
  "31st": "ˈθɜrti fɜrst"
};

const LETTER_IPA = {
  a: "eɪ", b: "bi", c: "si", d: "di", e: "i", f: "ɛf", g: "dʒi", h: "eɪtʃ",
  i: "aɪ", j: "dʒeɪ", k: "keɪ", l: "ɛl", m: "ɛm", n: "ɛn", o: "oʊ", p: "pi",
  q: "kju", r: "ɑr", s: "ɛs", t: "ti", u: "ju", v: "vi", w: "ˈdʌbəlju",
  x: "ɛks", y: "waɪ", z: "zi"
};

const LETTER_IPA_GB = {
  a: "eɪ", b: "biː", c: "siː", d: "diː", e: "iː", f: "ɛf", g: "dʒiː", h: "eɪtʃ",
  i: "aɪ", j: "dʒeɪ", k: "keɪ", l: "ɛl", m: "ɛm", n: "ɛn", o: "əʊ", p: "piː",
  q: "kjuː", r: "ɑː", s: "ɛs", t: "tiː", u: "juː", v: "viː", w: "ˈdʌbəljuː",
  x: "ɛks", y: "waɪ", z: "zɛd"
};

const KNOWN_ACRONYMS = new Set([
  "AI", "TV", "USA", "UK", "US", "EU", "UN", "CEO", "CTO", "CFO", "VIP", "DIY", "FAQ",
  "CPU", "GPU", "API", "URL", "SQL", "CSS", "HTML", "HTTP", "HTTPS", "PDF", "USB", "VPN",
  "DJ", "MC", "MV", "OST", "RPG", "FPS", "NPC", "POV", "OMG", "BTW", "FYI", "ASAP", "IQ", "EQ", "ID", "PC", "VR", "AR", "HD",
  "HDR", "LLM", "KPI", "BBC", "CNN", "FBI", "CIA", "NBA", "NFL", "MLB", "NHL", "DVD", "CD", "LED", "LCD", "SSD", "RAM", "ROM", "OS", "UI", "UX"
]);

// Syntactic cue sets for contextual POS & heteronym disambiguation
const DETERMINERS = new Set([
  "the", "a", "an", "this", "that", "these", "those",
  "my", "your", "his", "her", "its", "our", "their",
  "some", "any", "no", "every", "each", "either", "neither",
  "one", "two", "three", "four", "five", "first", "second", "third",
  "new", "old", "big", "small", "good", "bad", "great", "world", "high", "low", "strong", "cold", "hot", "deep", "open", "heavy", "full", "next", "last", "whole", "entire", "single", "only", "real", "true", "main", "final", "best", "worst", "free", "own"
]);

const MODAL_AND_AUX = new Set([
  "to", "will", "would", "can", "could", "should", "must", "may", "might", "shall",
  "do", "does", "did", "don't", "doesn't", "didn't", "won't", "wouldn't", "can't", "couldn't", "shouldn't",
  "please", "let's", "gonna", "wanna", "gotta", "never", "always", "just", "now", "also", "still"
]);

const SUBJECT_PRONOUNS = new Set(["i", "you", "we", "they", "he", "she", "it", "who", "everyone", "somebody", "nobody"]);
const OBJECT_PRONOUNS = new Set(["it", "them", "him", "her", "us", "me", "you", "this", "that", "these", "those", "something", "anything", "everything", "nothing"]);
const PERFECT_PASSIVE_AUX = new Set(["have", "has", "had", "was", "were", "been", "be", "being", "is", "are", "get", "got", "i've", "you've", "we've", "they've", "he's", "she's", "it's", "haven't", "hasn't", "hadn't"]);
const STRICT_PAST_TIME_CUES = new Set(["yesterday", "ago", "earlier", "previously", "already", "recently", "last"]);
const THIRD_PERSON_SINGULAR_SUBJ = new Set(["he", "she", "it", "everyone", "everybody", "someone", "somebody", "anyone", "anybody", "nobody", "nothing", "everything"]);
const PLURAL_NOUN_SUBJECTS = new Set([
  "people", "children", "men", "women", "students", "users", "teams", "companies", "researchers",
  "scientists", "workers", "fans", "friends", "parents", "teachers", "doctors", "soldiers",
  "farmers", "farms", "animals", "birds", "cats", "dogs", "cars", "trains", "flights",
  "classes", "schools", "shops", "stores", "prices", "rates", "sales", "numbers", "levels",
  "results", "data", "media", "police", "staff", "members", "players", "kids", "guys", "folks"
]);
const SINGULAR_NOUN_SUBJECTS = new Set([
  "river", "road", "path", "trail", "fabric", "paper", "cloth", "machine", "device", "system",
  "company", "team", "band", "store", "shop", "market", "school", "class", "film", "movie",
  "show", "book", "song", "video", "friend", "sister", "brother", "mother", "father", "person",
  "man", "woman", "boy", "girl", "child", "dog", "cat", "bird", "car", "train", "plane", "ship"
]);
const DO_AUX = new Set(["do", "does", "did", "don't", "doesn't", "didn't"]);
const IMPERATIVE_FOLLOWERS = new Set([
  "the", "a", "an", "your", "my", "his", "her", "our", "their", "this", "that", "these", "those",
  "it", "them", "him", "me", "us", "everything", "something", "anything", "up", "down", "along",
  "away", "back", "off", "out", "in", "by", "on", "over", "through", "into", "carefully", "tightly", "now", "here"
]);
const PREPOSITIONS = new Set(["in", "on", "at", "of", "for", "with", "by", "from", "into", "about", "through", "during", "without", "under", "over", "between", "against", "within", "near", "around"]);
const DEGREE_ADVERBS = new Set(["very", "so", "too", "quite", "pretty", "really", "extremely", "how", "as", "more", "most", "less", "super", "fairly", "rather"]);
const COPULA_VERBS = new Set(["is", "are", "was", "were", "be", "been", "being", "am", "feel", "feels", "felt", "seem", "seems", "seemed", "look", "looks", "looked", "stay", "stays", "stayed", "remain", "remains", "become", "became", "get", "gets", "got", "sound", "sounds", "go", "goes", "went", "going", "i'm", "you're", "he's", "she's", "it's", "we're", "they're"]);

// Classic English Noun/Adj (initial stress) vs Verb (final stress) heteronyms
const STRESS_SHIFT_PAIRS = {
  record: { noun: "ˈrɛkərd", verb: "rɪˈkɔrd" },
  present: { noun: "ˈprɛzənt", verb: "prɪˈzɛnt" },
  object: { noun: "ˈɑbdʒɛkt", verb: "əbˈdʒɛkt" },
  project: { noun: "ˈprɑdʒɛkt", verb: "prəˈdʒɛkt" },
  produce: { noun: "ˈproʊdus", verb: "prəˈdus" },
  conflict: { noun: "ˈkɑnflɪkt", verb: "kənˈflɪkt" },
  contrast: { noun: "ˈkɑntræst", verb: "kənˈtræst" },
  contract: { noun: "ˈkɑntrækt", verb: "kənˈtrækt" },
  conduct: { noun: "ˈkɑndʌkt", verb: "kənˈdʌkt" },
  contest: { noun: "ˈkɑntɛst", verb: "kənˈtɛst" },
  convert: { noun: "ˈkɑnvɜrt", verb: "kənˈvɜrt" },
  decrease: { noun: "ˈdikris", verb: "dɪˈkris" },
  increase: { noun: "ˈɪnkris", verb: "ɪnˈkris" },
  discount: { noun: "ˈdɪskaʊnt", verb: "dɪsˈkaʊnt" },
  export: { noun: "ˈɛkspɔrt", verb: "ɪkˈspɔrt" },
  import: { noun: "ˈɪmpɔrt", verb: "ɪmˈpɔrt" },
  insult: { noun: "ˈɪnsʌlt", verb: "ɪnˈsʌlt" },
  permit: { noun: "ˈpɜrmɪt", verb: "pərˈmɪt" },
  protest: { noun: "ˈproʊtɛst", verb: "prəˈtɛst" },
  rebel: { noun: "ˈrɛbəl", verb: "rɪˈbɛl" },
  refund: { noun: "ˈrifʌnd", verb: "rɪˈfʌnd" },
  reject: { noun: "ˈridʒɛkt", verb: "rɪˈdʒɛkt" },
  suspect: { noun: "ˈsʌspɛkt", verb: "səˈspɛkt" },
  subject: { noun: "ˈsʌbdʒɛkt", verb: "səbˈdʒɛkt" },
  transfer: { noun: "ˈtrænsfɜr", verb: "trænsˈfɜr" },
  transport: { noun: "ˈtrænspɔrt", verb: "trænˈspɔrt" },
  progress: { noun: "ˈprɑɡrɛs", verb: "prəˈɡrɛs" },
  address: { noun: "ˈædrɛs", verb: "əˈdrɛs" },
  digest: { noun: "ˈdaɪdʒɛst", verb: "daɪˈdʒɛst" },
  extract: { noun: "ˈɛkstrækt", verb: "ɪkˈstrækt" },
  escort: { noun: "ˈɛskɔrt", verb: "ɪˈskɔrt" },
  upset: { noun: "ˈʌpsɛt", verb: "ʌpˈsɛt" },
  refuse: { noun: "ˈrɛfjus", verb: "rɪˈfjuz" },
  desert: { noun: "ˈdɛzərt", verb: "dɪˈzɜrt" },
  resume: { noun: "ˈrɛzəˌmeɪ", verb: "rɪˈzum" },
  use: { noun: "jus", verb: "juz" },
  excuse: { noun: "ɪkˈskjus", verb: "ɪkˈskjuz" },
  house: { noun: "haʊs", verb: "haʊz" },
  abuse: { noun: "əˈbjus", verb: "əˈbjuz" }
};

// -ate verb (/eɪt/) vs adjective/noun (/ət/) heteronyms
const ATE_HETERONYMS = {
  separate: { verb: "ˈsɛpəˌreɪt", nonVerb: "ˈsɛprət" },
  graduate: { verb: "ˈɡrædʒuˌeɪt", nonVerb: "ˈɡrædʒuət" },
  estimate: { verb: "ˈɛstəˌmeɪt", nonVerb: "ˈɛstəmət" },
  advocate: { verb: "ˈædvəˌkeɪt", nonVerb: "ˈædvəkət" },
  alternate: { verb: "ˈɔltərˌneɪt", nonVerb: "ˈɔltərnət" },
  appropriate: { verb: "əˈproʊpriˌeɪt", nonVerb: "əˈproʊpriət" },
  approximate: { verb: "əˈprɑksəˌmeɪt", nonVerb: "əˈprɑksəmət" },
  deliberate: { verb: "dɪˈlɪbəˌreɪt", nonVerb: "dɪˈlɪbərət" },
  elaborate: { verb: "ɪˈlæbəˌreɪt", nonVerb: "ɪˈlæbərət" },
  moderate: { verb: "ˈmɑdəˌreɪt", nonVerb: "ˈmɑdərət" }
};

const ATE_HETERONYMS_GB = {
  separate: { verb: "ˈsɛpəreɪt", nonVerb: "ˈsɛprət" },
  graduate: { verb: "ˈɡrædʒueɪt", nonVerb: "ˈɡrædʒuət" },
  estimate: { verb: "ˈɛstɪmeɪt", nonVerb: "ˈɛstɪmət" },
  advocate: { verb: "ˈædvəkeɪt", nonVerb: "ˈædvəkət" },
  alternate: { verb: "ˈɔːltəneɪt", nonVerb: "ɔːlˈtɜːnət" },
  appropriate: { verb: "əˈprəʊprieɪt", nonVerb: "əˈprəʊpriət" },
  approximate: { verb: "əˈprɒksɪmeɪt", nonVerb: "əˈprɒksɪmət" },
  deliberate: { verb: "dɪˈlɪbəreɪt", nonVerb: "dɪˈlɪbərət" },
  elaborate: { verb: "ɪˈlæbəreɪt", nonVerb: "ɪˈlæbərət" },
  moderate: { verb: "ˈmɒdəreɪt", nonVerb: "ˈmɒdərət" }
};

const LIVE_ADJ_FOLLOWERS = new Set([
  "music", "show", "shows", "stream", "streams", "streaming", "broadcast", "broadcasts", "concert", "concerts",
  "video", "videos", "event", "events", "coverage", "performance", "performances", "band", "session", "sessions",
  "audience", "chat", "feed", "action", "wire", "ammo", "interview", "tv", "radio", "news", "recording", "album",
  "stage", "tour", "sports", "sport", "game", "games", "match", "matches", "footage", "updates", "scores", "version"
]);
const LEAD_METAL_NEIGHBORS = new Set([
  "pipe", "pipes", "paint", "poison", "poisoning", "poisonous", "bullet", "bullets", "pencil", "pencils",
  "weight", "weights", "heavy", "metal", "zinc", "copper", "iron", "gold", "silver", "mercury", "made",
  "lining", "shield", "vest", "vests", "balloon", "solder", "level", "levels", "exposure", "apron",
  "battery", "batteries", "oxide", "alloy", "free", "content", "contain", "contains", "contained",
  "dangerous", "toxic", "contaminated", "wore", "wearing"
]);
const CLOSE_ADJ_FOLLOWERS = new Set([
  "to", "enough", "by", "friend", "friends", "call", "look", "attention", "range", "contact",
  "relationship", "family", "eye", "game", "match", "race", "second", "proximity", "quarters", "relative"
]);
const MINUTE_ADJ_FOLLOWERS = new Set(["detail", "details", "amount", "fraction", "difference", "particle", "particles", "scale", "change", "changes", "trace", "traces"]);
const BASS_MUSIC_NEIGHBORS = new Set(["guitar", "guitars", "line", "drop", "heavy", "deep", "sub", "player", "drum", "drums", "sound", "music", "tone", "note", "notes", "voice", "boost", "speaker", "speakers", "treble"]);
const BOW_WEAPON_NEIGHBORS = new Set(["arrow", "arrows", "tie", "ties", "ribbon", "violin", "cello", "archery", "hair", "rainbow", "knot", "string"]);

function hasEarlierClauseWord(tokens, idx, wordSet, maxLookback = 5) {
  for (let j = idx - 1; j >= Math.max(0, idx - maxLookback); j--) {
    if (tokens[j].followedByBreak) break;
    if (wordSet.has(tokens[j].lower)) return true;
  }
  return false;
}

function hasFollowingClauseWord(tokens, idx, wordSet, maxLookahead = 4) {
  for (let j = idx + 1; j <= Math.min(tokens.length - 1, idx + maxLookahead); j++) {
    if (wordSet.has(tokens[j].lower)) return true;
    if (tokens[j].followedByBreak) break;
  }
  return false;
}

function isLikelyPluralNounSubject(tokens, idx) {
  if (idx <= 0) return false;
  const prevTok = tokens[idx - 1];
  if (prevTok.followedByBreak) return false;
  const w = prevTok.lower;
  const isPluralCandidate = (word) =>
    PLURAL_NOUN_SUBJECTS.has(word) ||
    (word.length >= 4 &&
      word.endsWith("s") &&
      !word.endsWith("ss") &&
      !word.endsWith("is") &&
      !word.endsWith("us") &&
      !word.endsWith("ous") &&
      !DETERMINERS.has(word) &&
      !MODAL_AND_AUX.has(word) &&
      !PREPOSITIONS.has(word) &&
      !DEGREE_ADVERBS.has(word) &&
      !SUBJECT_PRONOUNS.has(word) &&
      !OBJECT_PRONOUNS.has(word) &&
      !COPULA_VERBS.has(word));

  if (isPluralCandidate(w)) {
    const p2 = idx > 1 && !tokens[idx - 2].followedByBreak ? tokens[idx - 2].lower : "";
    if (!PREPOSITIONS.has(p2)) return true;
  }
  // Plural noun subject modified by a short prepositional phrase (e.g. "Farmers in this valley produce...")
  for (let pIdx = idx - 2; pIdx >= Math.max(1, idx - 4); pIdx--) {
    if (tokens[pIdx].followedByBreak) break;
    if (PREPOSITIONS.has(tokens[pIdx].lower) && !tokens[pIdx - 1].followedByBreak && isPluralCandidate(tokens[pIdx - 1].lower)) {
      return true;
    }
  }
  return false;
}

function isClauseStartImperative(tokens, idx, next1) {
  const atClauseStart = idx === 0 || tokens[idx - 1].followedByBreak;
  if (!atClauseStart) return false;
  return IMPERATIVE_FOLLOWERS.has(next1);
}

const PRE_VERB_ADVERBS = new Set([
  "not", "never", "always", "just", "really", "also", "still", "often",
  "sometimes", "usually", "rarely", "seldom", "already", "almost", "even", "only"
]);

function isVerbContext(tokens, idx, prev1, prev2, next1) {
  if (prev1 === "to" || MODAL_AND_AUX.has(prev1)) return true;
  if (SUBJECT_PRONOUNS.has(prev1)) return true;
  if (
    prev2 &&
    (MODAL_AND_AUX.has(prev2) || SUBJECT_PRONOUNS.has(prev2)) &&
    (PRE_VERB_ADVERBS.has(prev1) || (prev1.endsWith("ly") && prev1.length > 4))
  ) {
    return true;
  }
  if (OBJECT_PRONOUNS.has(next1)) return true;
  if (isClauseStartImperative(tokens, idx, next1)) return true;
  if (isLikelyPluralNounSubject(tokens, idx)) return true;
  return false;
}

function isNounOrAdjContext(tokens, idx, prev1, prev2) {
  const prevBlocked = idx > 0 && tokens[idx - 1].followedByBreak;
  if (prevBlocked) return false;
  if (DETERMINERS.has(prev1)) return true;
  if (PREPOSITIONS.has(prev1) && prev1 !== "to") return true;
  if (DEGREE_ADVERBS.has(prev1)) return true;
  const p2Blocked = idx > 1 && tokens[idx - 2].followedByBreak;
  if (!p2Blocked && prev2 && DETERMINERS.has(prev2) && !MODAL_AND_AUX.has(prev1) && !PLURAL_NOUN_SUBJECTS.has(prev1)) {
    // Do not misread "[plural subject] + [prep + det + noun] + VERB" (e.g. "Farmers in this valley produce...") as a noun phrase!
    const p3 = idx > 2 && !tokens[idx - 3].followedByBreak ? tokens[idx - 3].lower : "";
    if (!(PREPOSITIONS.has(p3) && isLikelyPluralNounSubject(tokens, idx))) {
      return true;
    }
  }
  return false;
}

export function resolveHeteronymIpa(tokens, idx, accent = "en-US") {
  const isGb = accent === "en-GB";
  const tok = tokens[idx];
  const lower = tok.lower;
  const prevBreak = idx > 0 && tokens[idx - 1].followedByBreak;
  const prev1 = idx > 0 && !prevBreak ? tokens[idx - 1].lower : "";
  const prev2 = idx > 1 && !prevBreak && !tokens[idx - 2].followedByBreak ? tokens[idx - 2].lower : "";
  const next1 = idx + 1 < tokens.length && !tok.followedByBreak ? tokens[idx + 1].lower : "";
  const next2 = idx + 2 < tokens.length && !tok.followedByBreak && !tokens[idx + 1].followedByBreak ? tokens[idx + 2].lower : "";
  const allLowers = tokens.map((t) => t.lower);

  // --- INFLECTED HETERONYMS (-s) ---
  if (lower === "lives") {
    const nounFollowers = new Set(["in", "at", "on", "with", "near", "by", "here", "there", "alone", "together", "off", "through", "up", "down", "out", "close", "far"]);
    const nounPreceders = new Set([
      "my", "your", "his", "her", "its", "our", "their", "these", "those", "many", "several", "all",
      "two", "three", "four", "five", "hundreds", "thousands", "millions", "of", "own", "human",
      "daily", "private", "personal", "different", "separate", "new", "young", "innocent", "other",
      "save", "saves", "saved", "saving", "lost", "lose", "losing", "change", "changes", "changed", "changing", "past", "better"
    ]);
    if (nounPreceders.has(prev1) || (prev1 === "of" && (prev2 === "thousands" || prev2 === "hundreds" || prev2 === "millions"))) {
      return "laɪvz";
    }
    if (THIRD_PERSON_SINGULAR_SUBJ.has(prev1) || SINGULAR_NOUN_SUBJECTS.has(prev1) || nounFollowers.has(next1)) {
      return "lɪvz";
    }
    if (idx > 0 && !prevBreak && /^[A-Z]/.test(tokens[idx - 1].raw) && !DETERMINERS.has(prev1)) {
      return "lɪvz";
    }
    return "laɪvz";
  }

  if (lower === "winds") {
    if (next1 === "up" || next1 === "down" || next1 === "around" || next1 === "through" || THIRD_PERSON_SINGULAR_SUBJ.has(prev1) || SINGULAR_NOUN_SUBJECTS.has(prev1)) {
      return "waɪndz";
    }
    return "wɪndz";
  }

  if (lower === "tears") {
    if (
      THIRD_PERSON_SINGULAR_SUBJ.has(prev1) ||
      SINGULAR_NOUN_SUBJECTS.has(prev1) ||
      next1 === "up" ||
      next1 === "down" ||
      next1 === "apart" ||
      next1 === "off" ||
      next1 === "out" ||
      next1 === "open" ||
      next1 === "easily" ||
      (next1 === "very" && next2 === "easily")
    ) {
      return isGb ? "teəz" : "tɛrz";
    }
    return isGb ? "tɪəz" : "tɪrz";
  }

  if (lower === "read") {
    const baseRead = isGb ? "riːd" : "rid";
    if (idx === 0 || prevBreak) return baseRead;
    if (prev1 === "to" || MODAL_AND_AUX.has(prev1)) return baseRead;
    if (hasEarlierClauseWord(tokens, idx, DO_AUX, 4)) return baseRead;
    if (["a", "great", "good", "quick", "interesting", "fascinating", "must"].includes(prev1)) return baseRead;
    if (hasEarlierClauseWord(tokens, idx, PERFECT_PASSIVE_AUX, 4)) return "rɛd";
    if (THIRD_PERSON_SINGULAR_SUBJ.has(prev1) || (THIRD_PERSON_SINGULAR_SUBJ.has(prev2) && ["just", "already", "also", "never", "quickly", "carefully", "quietly", "slowly"].includes(prev1))) {
      return "rɛd";
    }
    if (prev1 === "well" || prev1 === "widely") return "rɛd";
    if (allLowers.some((w) => STRICT_PAST_TIME_CUES.has(w))) return "rɛd";
    for (let j = idx + 1; j < tokens.length && !tokens[j - 1].followedByBreak; j++) {
      if (tokens[j - 1].lower === "in" && /^(?:1[0-9]{3}|20[0-9]{2})$/.test(tokens[j].lower) &&
          Number(tokens[j].lower) < new Date().getFullYear()) return "rɛd";
    }
    return baseRead;
  }

  if (lower === "live") {
    if (LIVE_ADJ_FOLLOWERS.has(next1)) return "laɪv";
    if (prev1 === "go" || prev1 === "went" || prev1 === "going" || prev1 === "goes" || prev1 === "streaming" || prev1 === "broadcast" || prev1 === "broadcasting" || prev1 === "watch" || prev1 === "watching" || prev1 === "recorded" || prev1 === "performed") {
      return "laɪv";
    }
    if (DETERMINERS.has(prev1) && next1 && !PREPOSITIONS.has(next1)) return "laɪv";
    if (COPULA_VERBS.has(prev1) && (!next1 || next1 === "on" || next1 === "from" || next1 === "now" || next1 === "right")) {
      return "laɪv";
    }
    return "lɪv";
  }

  if (lower === "lead") {
    if (
      LEAD_METAL_NEIGHBORS.has(prev1) ||
      LEAD_METAL_NEIGHBORS.has(next1) ||
      hasEarlierClauseWord(tokens, idx, LEAD_METAL_NEIGHBORS, 4) ||
      (prev1 === "of" && prev2 === "made") ||
      (prev1 === "as" && prev2 === "heavy")
    ) {
      return "lɛd";
    }
    return isGb ? "liːd" : "lid";
  }

  if (lower === "wind") {
    if (next1 === "up" || next1 === "down" || next1 === "around" || next1 === "back") return "waɪnd";
    if (prev1 === "to" || MODAL_AND_AUX.has(prev1) || isClauseStartImperative(tokens, idx, next1)) return "waɪnd";
    return "wɪnd";
  }

  if (lower === "close") {
    const closeAdj = isGb ? "kləʊs" : "kloʊs";
    const closeVerb = isGb ? "kləʊz" : "kloʊz";
    if (DEGREE_ADVERBS.has(prev1) || COPULA_VERBS.has(prev1) || prev1 === "come" || prev1 === "coming" || prev1 === "standing" || prev1 === "sitting") {
      return closeAdj;
    }
    if (CLOSE_ADJ_FOLLOWERS.has(next1)) return closeAdj;
    if (DETERMINERS.has(prev1) && next1 && !PREPOSITIONS.has(next1)) return closeAdj;
    if (
      hasEarlierClauseWord(tokens, idx, DO_AUX, 6) &&
      (!next1 || tok.followedByBreak || PREPOSITIONS.has(next1) || ["early", "late", "today", "tonight", "now"].includes(next1))
    ) {
      return closeVerb;
    }
    if (
      prev1 === "to" ||
      MODAL_AND_AUX.has(prev1) ||
      SUBJECT_PRONOUNS.has(prev1) ||
      OBJECT_PRONOUNS.has(next1) ||
      DETERMINERS.has(next1) ||
      isClauseStartImperative(tokens, idx, next1) ||
      next1 === "down" ||
      next1 === "off"
    ) {
      return closeVerb;
    }
    return closeAdj;
  }

  if (lower === "tear") {
    const tearVerb = isGb ? "teə" : "tɛr";
    const tearNoun = isGb ? "tɪə" : "tɪr";
    if (
      prev1 === "to" ||
      MODAL_AND_AUX.has(prev1) ||
      isClauseStartImperative(tokens, idx, next1) ||
      next1 === "up" ||
      next1 === "down" ||
      next1 === "apart" ||
      next1 === "off" ||
      next1 === "out" ||
      next1 === "open" ||
      next1 === "along" ||
      OBJECT_PRONOUNS.has(next1)
    ) {
      return tearVerb;
    }
    if (DETERMINERS.has(prev1) || prev1 === "shed" || prev1 === "sheds") return tearNoun;
    return isVerbContext(tokens, idx, prev1, prev2, next1) ? tearVerb : tearNoun;
  }

  if (lower === "minute") {
    if (MINUTE_ADJ_FOLLOWERS.has(next1)) return isGb ? "maɪˈnjuːt" : "maɪˈnjut";
    return isGb ? "ˈmɪnɪt" : "ˈmɪnət";
  }

  if (lower === "wound") {
    const woundNoun = isGb ? "wuːnd" : "wund";
    const windParticles = new Set(["up", "down", "around", "back"]);
    if (hasFollowingClauseWord(tokens, idx, windParticles, 4)) return "waʊnd";
    if (SUBJECT_PRONOUNS.has(prev1) && (DETERMINERS.has(next1) || OBJECT_PRONOUNS.has(next1))) return "waʊnd";
    if (DETERMINERS.has(prev1) || PREPOSITIONS.has(prev1)) return woundNoun;
    return woundNoun;
  }

  if (lower === "content") {
    if (COPULA_VERBS.has(prev1) || DEGREE_ADVERBS.has(prev1) || next1 === "with") return "kənˈtɛnt";
    return isGb ? "ˈkɒntɛnt" : "ˈkɑntɛnt";
  }

  if (lower === "bass") {
    if (BASS_MUSIC_NEIGHBORS.has(prev1) || BASS_MUSIC_NEIGHBORS.has(next1) || BASS_MUSIC_NEIGHBORS.has(next2)) return "beɪs";
    if (allLowers.some((w) => w === "fish" || w === "fishing" || w === "lake" || w === "river" || w === "sea")) return "bæs";
    return "beɪs";
  }

  if (lower === "bow") {
    const bowNoun = isGb ? "bəʊ" : "boʊ";
    if (BOW_WEAPON_NEIGHBORS.has(prev1) || BOW_WEAPON_NEIGHBORS.has(next1) || BOW_WEAPON_NEIGHBORS.has(next2)) return bowNoun;
    if (
      next1 === "down" ||
      prev1 === "to" ||
      MODAL_AND_AUX.has(prev1) ||
      isLikelyPluralNounSubject(tokens, idx) ||
      SUBJECT_PRONOUNS.has(prev1) ||
      (prev1 === "a" && prev2 === "take")
    ) {
      return "baʊ";
    }
    return bowNoun;
  }

  if (lower === "polish") {
    if (tok.raw[0] === "P" && idx > 0 && !prevBreak) return isGb ? "ˈpəʊlɪʃ" : "ˈpoʊlɪʃ";
    return isGb ? "ˈpɒlɪʃ" : "ˈpɑlɪʃ";
  }

  const ateMap = isGb ? ATE_HETERONYMS_GB : ATE_HETERONYMS;
  if (ateMap[lower]) {
    const entry = ateMap[lower];
    if (COPULA_VERBS.has(prev1) || DEGREE_ADVERBS.has(prev1) || DETERMINERS.has(prev1)) return entry.nonVerb;
    if (isVerbContext(tokens, idx, prev1, prev2, next1)) return entry.verb;
    return entry.nonVerb;
  }

  const pairMap = isGb ? STRESS_SHIFT_PAIRS_GB : STRESS_SHIFT_PAIRS;
  if (pairMap[lower]) {
    const pair = pairMap[lower];
    if (
      lower === "present" &&
      (prev1 === "at" ||
        COPULA_VERBS.has(prev1) ||
        DETERMINERS.has(prev1) ||
        (hasEarlierClauseWord(tokens, idx, new Set(["is", "are", "was", "were"]), 5) &&
          (!next1 || tok.followedByBreak || next1 === "at" || next1 === "in" || next1 === "for")))
    ) {
      return pair.noun;
    }
    if (lower === "use" && (prev1 === "no" || prev1 === "good" || prev1 === "in" || prev1 === "make" || DETERMINERS.has(prev1))) {
      return pair.noun;
    }
    if (isNounOrAdjContext(tokens, idx, prev1, prev2) && prev1 !== "to") return pair.noun;
    if (isVerbContext(tokens, idx, prev1, prev2, next1)) return pair.verb;
    return pair.noun;
  }

  return null;
}

// Phonological helpers for voicing assimilation and vowel-initial checks
const IPA_VOWEL_START_RE = /^[ˈˌ]*[aeiouæɑɔəɛɪʊʌɜ]/;
const IPA_SIBILANT_END_RE = /(?:tʃ|dʒ|[szʃʒ])$/;
const IPA_VOICELESS_S_END_RE = /[ptkfθ]$/;
const IPA_VOICELESS_ED_END_RE = /(?:tʃ|[ptkfθsʃ])$/;
const IPA_ALVEOLAR_STOP_END_RE = /[td]$/;

export function startsWithIpaVowel(ipa) {
  return IPA_VOWEL_START_RE.test(String(ipa || ""));
}

function appendPhonologicalS(stemIpa) {
  if (!stemIpa) return "";
  if (IPA_SIBILANT_END_RE.test(stemIpa)) return stemIpa + "ɪz";
  if (IPA_VOICELESS_S_END_RE.test(stemIpa)) return stemIpa + "s";
  return stemIpa + "z";
}

function appendPhonologicalEd(stemIpa) {
  if (!stemIpa) return "";
  if (IPA_ALVEOLAR_STOP_END_RE.test(stemIpa)) return stemIpa + "ɪd";
  if (IPA_VOICELESS_ED_END_RE.test(stemIpa)) return stemIpa + "t";
  return stemIpa + "d";
}

const PREFIX_IPA = [
  ["un", "ʌn"],
  ["re", "ri"],
  ["pre", "pri"],
  ["dis", "dɪs"],
  ["non", "nɑn"],
  ["mis", "mɪs"],
  ["over", "ˌoʊvər"],
  ["under", "ˌʌndər"],
  ["out", "aʊt"],
  ["anti", "ˌænti"],
  ["auto", "ˌɔtoʊ"],
  ["micro", "ˌmaɪkroʊ"],
  ["multi", "ˌmʌlti"],
  ["super", "ˌsupər"],
  ["inter", "ˌɪntər"],
  ["sub", "sʌb"]
];

function lookupBaseDict(word, dictMap, accent = "en-US") {
  const core = accent === "en-GB" ? CORE_EN_GB_LEXICON : CORE_EN_LEXICON;
  if (dictMap && dictMap.has(word)) return dictMap.get(word);
  if (core[word]) return core[word];
  if (/[^\x00-\x7F]/.test(word)) {
    const ascii = word.normalize("NFD").replace(/\p{Diacritic}/gu, "");
    if (dictMap && dictMap.has(ascii)) return dictMap.get(ascii);
    if (core[ascii]) return core[ascii];
  }
  return "";
}

export function resolveMorphologicalIpa(word, dictMap, accent = "en-US") {
  const isGb = accent === "en-GB";
  // Double contractions ending in n't've or 'd've or 've
  if (word.endsWith("n't've") && word.length > 6) {
    const baseNeg = word.slice(0, -3);
    const negIpa = lookupBaseDict(baseNeg, dictMap, accent);
    if (negIpa) return negIpa + "əv";
  }
  if (word.endsWith("'ve") && word.length > 3) {
    const stem = word.slice(0, -3);
    const stemIpa = lookupBaseDict(stem, dictMap, accent) || resolveMorphologicalIpa(stem, dictMap, accent);
    if (stemIpa) return stemIpa + "əv";
  }
  // Possessive / clitic 's
  if (word.endsWith("'s") && word.length > 2) {
    const stem = word.slice(0, -2);
    const stemIpa = lookupBaseDict(stem, dictMap, accent) || resolveMorphologicalIpa(stem, dictMap, accent);
    if (stemIpa) return appendPhonologicalS(stemIpa);
  }
  if (word.endsWith("'ll") && word.length > 3) {
    const stem = word.slice(0, -3);
    const stemIpa = lookupBaseDict(stem, dictMap, accent);
    if (stemIpa) return stemIpa + "l";
  }
  if (word.endsWith("'d") && word.length > 2) {
    const stem = word.slice(0, -2);
    const stemIpa = lookupBaseDict(stem, dictMap, accent);
    if (stemIpa) return stemIpa + "d";
  }

  // Plural / 3rd-person -s / -es / -ies
  if (word.endsWith("ies") && word.length > 4) {
    const stemIpa = lookupBaseDict(word.slice(0, -3) + "y", dictMap, accent);
    if (stemIpa) return stemIpa + "z";
  }
  if (word.endsWith("es") && word.length > 3) {
    const stemIpa = lookupBaseDict(word.slice(0, -2), dictMap, accent) || lookupBaseDict(word.slice(0, -1), dictMap, accent);
    if (stemIpa) return appendPhonologicalS(stemIpa);
  }
  if (word.endsWith("s") && word.length > 2 && !word.endsWith("ss")) {
    const stemIpa = lookupBaseDict(word.slice(0, -1), dictMap, accent);
    if (stemIpa) return appendPhonologicalS(stemIpa);
  }

  // Past tense -ed / -ied / doubled consonant
  if (word.endsWith("ied") && word.length > 4) {
    const stemIpa = lookupBaseDict(word.slice(0, -3) + "y", dictMap, accent);
    if (stemIpa) return stemIpa + "d";
  }
  if (word.endsWith("ed") && word.length > 3) {
    const s1 = word.slice(0, -2);
    const s2 = word.slice(0, -1);
    const s3 = s1.length > 2 && s1[s1.length - 1] === s1[s1.length - 2] ? s1.slice(0, -1) : "";
    const stemIpa =
      lookupBaseDict(s1, dictMap, accent) ||
      lookupBaseDict(s2, dictMap, accent) ||
      (s3 && lookupBaseDict(s3, dictMap, accent));
    if (stemIpa) return appendPhonologicalEd(stemIpa);
  }

  // Progressive -ing
  if (word.endsWith("ing") && word.length > 4) {
    const s1 = word.slice(0, -3);
    const s2 = s1 + "e";
    const s3 = s1.length > 2 && s1[s1.length - 1] === s1[s1.length - 2] ? s1.slice(0, -1) : "";
    const stemIpa =
      lookupBaseDict(s1, dictMap, accent) ||
      lookupBaseDict(s2, dictMap, accent) ||
      (s3 && lookupBaseDict(s3, dictMap, accent));
    if (stemIpa) return stemIpa + "ɪŋ";
  }

  // Common derivational suffixes (non-rhotic -er for en-GB!)
  const suffixRules = [
    ["ly", "li"],
    ["ness", "nəs"],
    ["ment", "mənt"],
    ["ful", "fəl"],
    ["less", "ləs"],
    ["able", "əbəl"],
    ["er", isGb ? "ə" : "ər"],
    ["est", "əst"]
  ];
  for (const [suf, sufIpa] of suffixRules) {
    if (word.endsWith(suf) && word.length > suf.length + 2) {
      const base = word.slice(0, -suf.length);
      const stemIpa = lookupBaseDict(base, dictMap, accent) || lookupBaseDict(base + "e", dictMap, accent);
      if (stemIpa) return stemIpa + sufIpa;
    }
  }

  // Common prefixes (only use US rhotic prefix IPA for US, non-rhotic for GB)
  const prefixes = isGb
    ? PREFIX_IPA.map(([p, ipa]) => [p, ipa.replace(/ər/g, "ə").replace(/oʊ/g, "əʊ").replace(/ɑ/g, "ɒ")])
    : PREFIX_IPA;
  for (const [pref, prefIpa] of prefixes) {
    if (word.startsWith(pref) && word.length > pref.length + 2) {
      const rest = word.slice(pref.length);
      const restIpa = lookupBaseDict(rest, dictMap, accent);
      if (restIpa) return prefIpa + restIpa;
    }
  }

  return "";
}

function resolveAcronymIpa(raw, accent = "en-US") {
  const letters = raw.replace(/[^A-Za-z]/g, "").toLowerCase();
  if (!letters || letters.length > 6) return "";
  const map = accent === "en-GB" ? LETTER_IPA_GB : LETTER_IPA;
  return letters
    .split("")
    .map((ch) => map[ch] || ch)
    .join("");
}

function tokenizeEnglishSentence(sentence) {
  const tokens = [];
  // Order matters: match atomic special tokens (URLs, emails, abbreviations, currency, temps,
  // versions, times/ratios, ordinals, percentages, units, shortcuts, alphanum codes) BEFORE plain words & punctuation.
  const re =
    /(https?:\/\/[^\s,;!?)}\]]+|www\.[^\s,;!?)}\]]+|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|\b(?:e\.g\.|i\.e\.|a\.m\.|p\.m\.|etc\.|vs\.|dr\.|mr\.|mrs\.|ms\.|prof\.|jr\.|sr\.|st\.|jan\.|feb\.|mar\.|apr\.|aug\.|sept?\.|oct\.|nov\.|dec\.)|[$€£¥]\d[\d,]*(?:\.\d+)?|[+-]?\d+(?:\.\d+)?°[CFcf]\b|#\d+\b|v?\d+\.\d+(?:\.\d+)+\b|\d{1,2}:\d{2}(?::\d{2})?|\d+:\d+|\d+\/\d+|\b\d+(?:st|nd|rd|th)\b|\b\d+(?:\.\d+)?%|\b\d+(?:\.\d+)?(?:fps|km|kg|mg|ml|cm|mm|gb|mb|kb|tb|hz|khz|mhz|ghz|mph|kph|px|ms|p|k)\b|\b[A-Za-z]+\+[A-Za-z0-9]+\b|\b[A-Za-z]+\d+[A-Za-z\d]*\b|\b\d+[A-Za-z]+\b|\p{Script=Latin}+(?:['’]\p{Script=Latin}+)*(?:-\p{Script=Latin}+(?:['’]\p{Script=Latin}+)*)*|\d+(?:[.,]\d+)?|[.,!?;:—–])/giu;
  let m;
  while ((m = re.exec(sentence)) !== null) {
    const raw = m[1];
    const normalized = raw.replace(/’/g, "'");
    const lower = normalized.toLowerCase();
    const isPunct = /^[.,!?;:—–]$/.test(normalized);
    const isAbbrev = Object.prototype.hasOwnProperty.call(KNOWN_ABBREVIATIONS, lower);
    const isOrdinal = /^\d+(?:st|nd|rd|th)$/i.test(normalized);
    const isSpecialPassthrough =
      !isPunct &&
      !isAbbrev &&
      !isOrdinal &&
      (/^(?:https?:\/\/|www\.)/i.test(normalized) ||
        normalized.includes("@") ||
        /^[$€£¥#]/.test(normalized) ||
        normalized.includes("°") ||
        normalized.includes(":") ||
        normalized.includes("/") ||
        normalized.includes("+") ||
        /^v?\d+\.\d+(?:\.\d+)+$/i.test(normalized) ||
        /^\d+(?:\.\d+)?(?:%|fps|km|kg|mg|ml|cm|mm|gb|mb|kb|tb|hz|khz|mhz|ghz|mph|kph|px|ms|p|k)$/i.test(normalized) ||
        /^[A-Za-z]+\d+[A-Za-z\d]*$/.test(normalized) ||
        /^\d+[A-Za-z]+$/.test(normalized));
    const isNumber = !isSpecialPassthrough && !isOrdinal && /^\d/.test(normalized);
    tokens.push({
      raw: normalized,
      lower,
      isPunct,
      isAbbrev,
      isOrdinal,
      isSpecialPassthrough,
      isNumber
    });
  }
  return tokens;
}

const DIGIT_WORDS = {
  "0": "ˈzɪroʊ", "1": "wʌn", "2": "tu", "3": "θri", "4": "fɔr", "5": "faɪv",
  "6": "sɪks", "7": "ˈsɛvən", "8": "eɪt", "9": "naɪn", "10": "tɛn",
  "11": "ɪˈlɛvən", "12": "twɛlv", "20": "ˈtwɛnti", "30": "ˈθɜrti",
  "40": "ˈfɔrti", "50": "ˈfɪfti", "100": "ˈhʌndrəd", "1000": "ˈθaʊzənd"
};

function resolveSingleWordRaw(tok, dictMap, oovOut, isSentenceStart = false, accent = "en-US") {
  const isGb = accent === "en-GB";
  const raw = tok.raw;
  const lower = tok.lower;

  if (tok.isAbbrev) {
    const abbrevMap = isGb ? KNOWN_ABBREVIATIONS_GB : KNOWN_ABBREVIATIONS;
    return { ipa: abbrevMap[lower] || raw, reliable: !!abbrevMap[lower] };
  }

  if (tok.isOrdinal) {
    const ordMap = isGb ? ORDINAL_IPA_GB : ORDINAL_IPA;
    const ord = ordMap[lower];
    return { ipa: ord || raw, reliable: !!ord };
  }

  if (tok.isSpecialPassthrough) {
    if (raw.toUpperCase() === "4K") return { ipa: isGb ? "fɔː keɪ" : "fɔr keɪ", reliable: true };
    return { ipa: raw, reliable: false };
  }

  if (tok.isNumber) {
    const digitMap = isGb ? DIGIT_WORDS_GB : DIGIT_WORDS;
    if (digitMap[lower]) return { ipa: digitMap[lower], reliable: true };
    return { ipa: raw, reliable: false };
  }

  if (KNOWN_ACRONYMS.has(raw)) {
    return { ipa: resolveAcronymIpa(raw, accent), reliable: true };
  }
  if (/^[A-Z]{2,5}s$/.test(raw) && KNOWN_ACRONYMS.has(raw.slice(0, -1))) {
    return { ipa: appendPhonologicalS(resolveAcronymIpa(raw.slice(0, -1), accent)), reliable: true };
  }

  const direct = lookupBaseDict(lower, dictMap, accent);
  if (direct) return { ipa: direct, reliable: true, source: dictMap?.has(lower) ? "dictionary" : "rule" };

  if (lower.includes("-")) {
    const parts = raw.split("-").filter(Boolean);
    let anyReliable = false;
    const partIpas = parts.map((p, pi) => {
      const pl = p.toLowerCase();
      const partDirect = lookupBaseDict(pl, dictMap, accent) || resolveMorphologicalIpa(pl, dictMap, accent);
      if (partDirect) {
        anyReliable = true;
        return partDirect;
      }
      if (!isGb) {
        const gated = g2pEnglishWordGated(p, { isSentenceStart: isSentenceStart && pi === 0, dictMap });
        if (gated.allowed) {
          anyReliable = true;
          return gated.ipa;
        }
      }
      return p;
    });
    return { ipa: partIpas.join(" "), reliable: anyReliable };
  }

  const morph = resolveMorphologicalIpa(lower, dictMap, accent);
  if (morph) return { ipa: morph, reliable: true };

  // Never mix US G2P into British RP sentences!
  if (isGb) {
    return { ipa: raw, reliable: false };
  }

  if (oovOut && /^[a-z]{3,28}$/.test(lower)) {
    oovOut.add(lower);
  }
  const gated = g2pEnglishWordGated(raw, { isSentenceStart, dictMap });
  if (gated.allowed) {
    return { ipa: gated.ipa, reliable: true, source: "estimate" };
  }
  return { ipa: raw, reliable: false };
}

// Connected-speech weak forms & vowel-conditioned allomorphy (accent-consistent!)
function applyConnectedSpeechProsody(wordTokens, wordIpas, accent = "en-US") {
  const isGb = accent === "en-GB";
  const len = wordTokens.length;
  for (let i = 0; i < len; i++) {
    const lower = wordTokens[i].lower;
    const nextTok = i + 1 < len ? wordTokens[i + 1] : null;
    const nextIpa = i + 1 < len ? wordIpas[i + 1] : "";
    const isClauseFinal = !nextTok || wordTokens[i].followedByBreak;
    const nextIsVowel = !isClauseFinal && startsWithIpaVowel(nextIpa);

    if (lower === "the") {
      wordIpas[i] = nextIsVowel ? "ði" : "ðə";
    } else if (lower === "a" && !isClauseFinal) {
      wordIpas[i] = "ə";
    } else if (lower === "an" && !isClauseFinal) {
      wordIpas[i] = "ən";
    } else if (lower === "to") {
      wordIpas[i] = isClauseFinal ? (isGb ? "tuː" : "tu") : nextIsVowel ? "tu" : "tə";
    } else if (lower === "of" && !isClauseFinal) {
      wordIpas[i] = "əv";
    } else if (lower === "and" && !isClauseFinal) {
      wordIpas[i] = "ənd";
    } else if (lower === "for" && !isClauseFinal) {
      wordIpas[i] = isGb ? "fə" : "fər";
    } else if (lower === "from" && !isClauseFinal) {
      wordIpas[i] = "frəm";
    } else if (lower === "at" && !isClauseFinal) {
      wordIpas[i] = "ət";
    } else if (lower === "as" && !isClauseFinal) {
      wordIpas[i] = "əz";
    } else if (lower === "than" && !isClauseFinal) {
      wordIpas[i] = "ðən";
    } else if (lower === "can" && !isClauseFinal && nextTok && !nextTok.isNumber) {
      wordIpas[i] = "kən";
    } else if (lower === "that" && !isClauseFinal && i > 0) {
      const prev = wordTokens[i - 1].lower;
      if (["know", "think", "thought", "say", "said", "believe", "hope", "feel", "see", "hear", "heard", "sure", "glad", "so", "way", "fact"].includes(prev)) {
        wordIpas[i] = "ðət";
      }
    }
  }
}

export function transcribeEnglishSentenceSync(sentence, dictMap = null, oovCollector = null, accentOrOpts = "en-US", sources = []) {
  const accentVal = typeof accentOrOpts === "string" ? accentOrOpts : accentOrOpts?.accent;
  const effectiveAccent = accentVal === "en-GB" ? "en-GB" : "en-US";
  const rawTokens = tokenizeEnglishSentence(String(sentence || ""));
  if (rawTokens.length === 0) return "";

  const wordTokens = [];
  for (let i = 0; i < rawTokens.length; i++) {
    const t = rawTokens[i];
    if (t.isPunct) {
      if (wordTokens.length > 0) {
        wordTokens[wordTokens.length - 1].trailingPunct = t.raw;
        wordTokens[wordTokens.length - 1].followedByBreak = true;
      }
      continue;
    }
    if (
      !t.isSpecialPassthrough &&
      !t.isAbbrev &&
      !t.isOrdinal &&
      t.lower.includes("-") &&
      !lookupBaseDict(t.lower, dictMap, effectiveAccent)
    ) {
      const parts = t.raw.split("-").filter(Boolean);
      for (let p = 0; p < parts.length; p++) {
        wordTokens.push({
          raw: parts[p],
          lower: parts[p].toLowerCase(),
          isPunct: false,
          isAbbrev: false,
          isOrdinal: false,
          isSpecialPassthrough: false,
          isNumber: false,
          trailingPunct: "",
          followedByBreak: false
        });
      }
      continue;
    }
    wordTokens.push({ ...t, trailingPunct: "", followedByBreak: false });
  }
  if (wordTokens.length === 0) return "";

  let reliableCount = 0;
  const wordIpas = wordTokens.map((tok, idx) => {
    const hetero = resolveHeteronymIpa(wordTokens, idx, effectiveAccent);
    if (hetero) {
      sources.push("context");
      reliableCount++;
      return hetero;
    }
    const isStart = idx === 0 || wordTokens[idx - 1].followedByBreak;
    const res = resolveSingleWordRaw(tok, dictMap, oovCollector, isStart, effectiveAccent);
    sources.push(res.source || (res.reliable ? "rule" : "unknown"));
    if (res.reliable) reliableCount++;
    return res.ipa;
  });

  if (reliableCount === 0) return "";

  applyConnectedSpeechProsody(wordTokens, wordIpas, effectiveAccent);

  const parts = [];
  for (let i = 0; i < wordIpas.length; i++) {
    const ipa = wordIpas[i];
    if (!ipa) continue;
    const p = wordTokens[i].trailingPunct;
    const pause = p === "," || p === ";" || p === ":" || p === "—" || p === "–" ? "," : "";
    const text = ipa + pause;
    const kind = sources[i];
    if (kind === "unknown") parts.push("⟨" + text + "⟩");
    else if (kind === "estimate") parts.push("≈" + text);
    else parts.push(text);
  }
  if (parts.length === 0) return "";
  return "/" + parts.join(" ") + "/";
}
