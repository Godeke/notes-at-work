// Porter stemming algorithm (M.F. Porter, 1980): reduces inflected English
// words to a shared stem, e.g. invoice/invoices/invoicing -> invoic.

const CONSONANT = '[^aeiou]';
const VOWEL = '[aeiouy]';
const CONSONANTS = `${CONSONANT}[^aeiouy]*`;
const VOWELS = `${VOWEL}[aeiou]*`;

// The "measure" of a stem is its number of vowel-consonant sequences.
const MEASURE_ABOVE_0 = new RegExp(`^(${CONSONANTS})?${VOWELS}${CONSONANTS}`);
const MEASURE_IS_1 = new RegExp(`^(${CONSONANTS})?${VOWELS}${CONSONANTS}(${VOWELS})?$`);
const MEASURE_ABOVE_1 = new RegExp(`^(${CONSONANTS})?${VOWELS}${CONSONANTS}${VOWELS}${CONSONANTS}`);
const HAS_VOWEL = new RegExp(`^(${CONSONANTS})?${VOWEL}`);
const ENDS_SHORT_SYLLABLE = new RegExp(`^${CONSONANTS}${VOWEL}[^aeiouwxy]$`);

const STEP_2_SUFFIXES = [
  ['ational', 'ate'], ['tional', 'tion'], ['enci', 'ence'], ['anci', 'ance'], ['izer', 'ize'],
  ['bli', 'ble'], ['alli', 'al'], ['entli', 'ent'], ['eli', 'e'], ['ousli', 'ous'],
  ['ization', 'ize'], ['ation', 'ate'], ['ator', 'ate'], ['alism', 'al'], ['iveness', 'ive'],
  ['fulness', 'ful'], ['ousness', 'ous'], ['aliti', 'al'], ['iviti', 'ive'], ['biliti', 'ble'],
  ['logi', 'log']
];
const STEP_3_SUFFIXES = [
  ['icate', 'ic'], ['ative', ''], ['alize', 'al'], ['iciti', 'ic'], ['ical', 'ic'],
  ['ful', ''], ['ness', '']
];
const STEP_4_SUFFIXES = [
  'al', 'ance', 'ence', 'er', 'ic', 'able', 'ible', 'ant', 'ement', 'ment', 'ent', 'ou',
  'ism', 'ate', 'iti', 'ous', 'ive', 'ize'
];

const longestFirst = (left, right) => right.length - left.length;
STEP_2_SUFFIXES.sort((left, right) => longestFirst(left[0], right[0]));
STEP_3_SUFFIXES.sort((left, right) => longestFirst(left[0], right[0]));
STEP_4_SUFFIXES.sort(longestFirst);

function replaceSuffix(word, suffixes) {
  const match = suffixes.find(([suffix]) => word.endsWith(suffix));
  if (!match) return word;
  const stem = word.slice(0, -match[0].length);
  return MEASURE_ABOVE_0.test(stem) ? stem + match[1] : word;
}

function stripPlural(word) {
  if (/(ss|i)es$/.test(word)) return word.slice(0, -2);
  if (/[^s]s$/.test(word)) return word.slice(0, -1);
  return word;
}

function stripPastAndGerund(word) {
  if (word.endsWith('eed')) {
    return MEASURE_ABOVE_0.test(word.slice(0, -3)) ? word.slice(0, -1) : word;
  }

  const match = word.match(/^(.+?)(ed|ing)$/);
  if (!match || !HAS_VOWEL.test(match[1])) return word;

  const stem = match[1];
  if (/(at|bl|iz)$/.test(stem)) return `${stem}e`;
  if (/([^aeiouylsz])\1$/.test(stem)) return stem.slice(0, -1);
  if (ENDS_SHORT_SYLLABLE.test(stem)) return `${stem}e`;
  return stem;
}

function stripResidualSuffix(word) {
  const suffix = STEP_4_SUFFIXES.find(candidate => word.endsWith(candidate));
  if (suffix) {
    const stem = word.slice(0, -suffix.length);
    return MEASURE_ABOVE_1.test(stem) ? stem : word;
  }
  if (/[st]ion$/.test(word)) {
    const stem = word.slice(0, -3);
    return MEASURE_ABOVE_1.test(stem) ? stem : word;
  }
  return word;
}

function stripFinalE(word) {
  if (!word.endsWith('e')) return word;
  const stem = word.slice(0, -1);
  const removable = MEASURE_ABOVE_1.test(stem) ||
    (MEASURE_IS_1.test(stem) && !ENDS_SHORT_SYLLABLE.test(stem));
  return removable ? stem : word;
}

function porterStem(value) {
  let word = String(value || '').toLowerCase();
  // Leave short words, numbers, and identifiers such as v2 or 0x1f alone.
  if (word.length < 3 || !/^[a-z]+$/.test(word)) return word;

  // A leading y is a consonant; uppercase keeps it out of the vowel class.
  const startsWithY = word.startsWith('y');
  if (startsWithY) word = `Y${word.slice(1)}`;

  word = stripPlural(word);
  word = stripPastAndGerund(word);
  if (word.endsWith('y') && HAS_VOWEL.test(word.slice(0, -1))) word = `${word.slice(0, -1)}i`;
  word = replaceSuffix(word, STEP_2_SUFFIXES);
  word = replaceSuffix(word, STEP_3_SUFFIXES);
  word = stripResidualSuffix(word);
  word = stripFinalE(word);
  if (word.endsWith('ll') && MEASURE_ABOVE_1.test(word)) word = word.slice(0, -1);

  return startsWithY ? word.toLowerCase() : word;
}

module.exports = { porterStem };
