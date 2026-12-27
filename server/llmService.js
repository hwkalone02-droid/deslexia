/**
 * LLM Service for Gaze-to-Context
 * Supports OpenAI (GPT-4) and Anthropic (Claude) via native fetch when API keys
 * are configured, respecting the user's preferred provider per request.
 * When keys are absent, provides dynamic, sentence-aware contextual analysis
 * and multi-passage practice generation so every feature works end-to-end.
 */

const DRILL_WORD_BANK = {
  word_length: [
    'extraordinary', 'responsibility', 'independent', 'unbelievable',
    'comfortable', 'particularly', 'unfortunately', 'international',
    'intelligence', 'concentration',
  ],
  sentence_complexity: [
    'although', 'however', 'therefore', 'consequently',
    'nevertheless', 'furthermore', 'meanwhile', 'specifically',
    'significant', 'conclusion',
  ],
  domain_vocabulary: [
    'ecosystem', 'hypothesis', 'photosynthesis', 'biodiversity',
    'organism', 'atmosphere', 'renewable', 'sustainable',
    'conservation', 'habitat',
  ],
  high_difficulty: [
    'challenge', 'understand', 'knowledge', 'environment',
    'different', 'important', 'describe', 'compare',
    'discover', 'imagine',
  ],
  general: [
    'because', 'between', 'through', 'question',
    'sentence', 'paragraph', 'library', 'favorite',
    'morning', 'holiday',
  ],
};

const SURPRISE_WORD_BANK = [
  'aurora', 'quartz', 'zephyr', 'labyrinth', 'twilight',
  'navigator', 'curious', 'mysterious', 'whisper', 'galaxy',
];

const STYLE_GUIDE_FALLBACK = {
  fonts: ['Georgia', 'Verdana', 'Courier New', 'Comic Sans MS', 'Arial', 'Lexend'],
  colors: ['#ffffff', '#ffe082', '#a8edea', '#f8b4c4', '#c5caff', '#b9f6ca'],
  sizes: [44, 52, 60, 72, 84],
  letterSpacings: [0, 1, 2, 4],
};

const WORD_GLOSSARY = {
  photosynthesis: 'How green plants turn sunlight, water, and air into food.',
  biodiversity: 'The wide variety of living plants and animals in a place.',
  ecosystem: 'A community of living things and the environment they share.',
  conservation: 'Protecting nature and wildlife so they stay healthy.',
  neuroplasticity: 'The brain’s ability to rewire itself by learning new things.',
  hypothesis: 'An educated guess you can test with an experiment.',
  phenomenon: 'Something interesting or unusual that you can observe.',
  extraordinary: 'Very unusual, impressive, or far beyond normal.',
  consequently: 'As a direct result of what just happened.',
  nevertheless: 'In spite of that; still.',
  furthermore: 'In addition; also adding another point.',
  approximately: 'About; close to an exact number.',
  environment: 'The natural world and surroundings around living things.',
  atmosphere: 'The layer of gases wrapping around a planet.',
  sustainable: 'Able to continue for a long time without harming nature.',
  responsibility: 'A duty or job you are expected to take care of.',
  concentration: 'Focusing your full attention on one task.',
  temperature: 'How hot or cold something is.',
  microscopic: 'So tiny you need a microscope to see it.',
  adaptation: 'A change that helps a living thing survive better.',
  algorithm: 'A clear set of step-by-step rules to solve a problem.',
  cognitive: 'Related to thinking, learning, memory, and understanding.',
  comprehension: 'Understanding the full meaning of what you read.',
  perception: 'How your brain interprets what your eyes and senses notice.',
  significant: 'Important enough to make a real difference.',
  complicated: 'Made of many parts and not easy to understand at first.',
};

const STOP_WORDS = new Set([
  'about', 'above', 'after', 'again', 'along', 'always', 'among', 'around',
  'because', 'before', 'below', 'between', 'could', 'doing', 'during',
  'every', 'first', 'found', 'great', 'having', 'house', 'large', 'later',
  'little', 'makes', 'making', 'might', 'never', 'other', 'place', 'right',
  'should', 'since', 'small', 'still', 'study', 'their', 'there', 'these',
  'thing', 'think', 'those', 'three', 'under', 'using', 'water', 'where',
  'which', 'while', 'words', 'world', 'would', 'years', 'often', 'called',
]);

const PRACTICE_PASSAGE_BANK = [
  {
    id: 1,
    title: 'The Wonders of the Ocean',
    difficulty: 6,
    focusArea: 'domain_vocabulary',
    content:
      "The ocean covers more than 70% of Earth's surface, making it the largest habitat on our planet. Beneath the waves lies an extraordinarily diverse world filled with thousands of species, many of which scientists have yet to discover. From microscopic plankton to massive blue whales, ocean life ranges dramatically in size and complexity.\n\nCoral reefs, often called the rainforests of the sea, support roughly 25% of all marine species despite covering less than 1% of the ocean floor. These fragile ecosystems rely on delicate temperature balances and clean water to survive and thrive.\n\nToday, conservation efforts play a crucial role in protecting marine biodiversity from pollution, warming waters, and overfishing. Understanding how ocean currents shape global weather helps communities make smarter, more sustainable choices for the future.",
    questions: [
      {
        question: "What percentage of Earth's surface does the ocean cover?",
        options: ['A. 50%', 'B. 60%', 'C. More than 70%', 'D. 90%'],
        correctAnswer: 'C',
        explanation: "The opening sentence states the ocean covers more than 70% of Earth's surface.",
      },
      {
        question: 'Why are coral reefs called the rainforests of the sea?',
        options: [
          'A. They grow trees underwater',
          'B. They support roughly 25% of marine species in a tiny area',
          'C. They only exist near tropical forests',
          'D. They receive heavy rainfall',
        ],
        correctAnswer: 'B',
        explanation: 'Coral reefs support about a quarter of all marine species despite covering under 1% of the ocean floor.',
      },
      {
        question: 'Which threat to coral reefs is mentioned in the passage?',
        options: ['A. Earthquakes', 'B. Warming waters and pollution', 'C. Sea fog', 'D. Strong tides'],
        correctAnswer: 'B',
        explanation: 'The final paragraph highlights pollution, warming waters, and overfishing.',
      },
    ],
  },
  {
    id: 2,
    title: 'How Your Brain Builds Reading Speed',
    difficulty: 7,
    focusArea: 'word_length',
    content:
      "The human brain is an astonishingly adaptable organ that reshapes itself every time you practice a new skill. Scientists call this remarkable ability neuroplasticity. When you read unfamiliar or lengthy words, your brain builds stronger pathways connecting visual letter patterns with their sounds and meanings.\n\nDuring reading, your eyes do not glide smoothly across a line of text. Instead, they make quick hops called saccades and brief stops called fixations. Comprehension happens during those short pauses, which typically last around 200 to 250 milliseconds for comfortable text.\n\nNevertheless, when a sentence contains complicated grammar or rare vocabulary, readers pause longer and occasionally jump backward to re-read. Regular, distraction-free practice gradually reduces unnecessary regressions and improves both confidence and concentration.",
    questions: [
      {
        question: 'What is neuroplasticity?',
        options: [
          'A. A type of flexible bone',
          'B. The brain’s ability to reshape itself through practice',
          'C. The speed of eye muscles',
          'D. A memory loss condition',
        ],
        correctAnswer: 'B',
        explanation: 'Neuroplasticity describes how the brain builds new pathways when you learn and practice.',
      },
      {
        question: 'When does reading comprehension primarily happen?',
        options: [
          'A. Only while blinking',
          'B. During brief pauses called fixations',
          'C. Only when reading out loud',
          'D. At the end of a chapter',
        ],
        correctAnswer: 'B',
        explanation: 'The passage explains comprehension happens during brief eye pauses (fixations).',
      },
      {
        question: 'What happens when readers meet complicated grammar?',
        options: [
          'A. They stop blinking',
          'B. They skip the whole page',
          'C. They pause longer and sometimes jump backward',
          'D. They always read twice as fast',
        ],
        correctAnswer: 'C',
        explanation: 'Longer fixations and backward jumps (regressions) signal more processing effort.',
      },
    ],
  },
  {
    id: 3,
    title: 'Cities Powered by Sun and Wind',
    difficulty: 8,
    focusArea: 'sentence_complexity',
    content:
      "Although fossil fuels powered rapid industrial growth for over a century, modern cities are increasingly turning toward renewable energy. Solar panels mounted on rooftops capture sunlight and convert it into clean electricity without releasing smoke into the atmosphere.\n\nMeanwhile, coastal regions harness steady ocean breezes using tall wind turbines whose blades spin generators quietly overhead. Consequently, communities that combine solar arrays, wind farms, and smart battery storage can maintain reliable power even when the weather shifts unexpectedly.\n\nFurthermore, thoughtful urban design reduces energy demand before electricity is even produced. Shaded walkways, well-insulated buildings, and efficient public transit lower costs while keeping neighborhoods cooler, quieter, and healthier for everyone living there.",
    questions: [
      {
        question: 'Why are modern cities adopting solar and wind power?',
        options: [
          'A. To make buildings taller',
          'B. To generate clean electricity without smoke',
          'C. To eliminate batteries entirely',
          'D. To stop ocean breezes',
        ],
        correctAnswer: 'B',
        explanation: 'Solar panels convert sunlight into electricity without releasing smoke into the atmosphere.',
      },
      {
        question: 'How do communities keep power reliable when weather shifts?',
        options: [
          'A. By combining solar, wind, and smart battery storage',
          'B. By turning off streetlights every night',
          'C. By building only on mountain peaks',
          'D. By importing ice from the poles',
        ],
        correctAnswer: 'A',
        explanation: 'Pairing multiple renewable sources with battery storage keeps supply steady.',
      },
      {
        question: 'Which example of energy-saving urban design is mentioned?',
        options: [
          'A. Wider highways',
          'B. Glass parking towers',
          'C. Well-insulated buildings and shaded walkways',
          'D. Indoor deserts',
        ],
        correctAnswer: 'C',
        explanation: 'The final paragraph lists shaded walkways, insulation, and public transit.',
      },
    ],
  },
];

function splitSyllables(word) {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (clean.length <= 4) return clean;
  const parts = clean.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy](?![aeiouy]))?/gi);
  if (!parts || parts.length <= 1) return clean;
  return parts.join('·');
}

function buildSmartSimplification(sentence, complexWords) {
  const replacements = {
    extraordinarily: 'very',
    extraordinary: 'amazing',
    consequently: 'so',
    nevertheless: 'still',
    furthermore: 'also',
    approximately: 'about',
    significantly: 'a lot',
    significant: 'important',
    utilize: 'use',
    demonstrate: 'show',
    comprehension: 'understanding',
    biodiversity: 'variety of life',
    conservation: 'protecting nature',
    photosynthesis: 'how plants make food from light',
    neuroplasticity: 'brain adaptability',
    environment: 'surroundings',
    complicated: 'tricky',
    subsequently: 'later',
    increasingly: 'more and more',
  };

  let simplified = String(sentence || '').trim();
  for (const [hard, easy] of Object.entries(replacements)) {
    simplified = simplified.replace(new RegExp(`\\b${hard}\\b`, 'gi'), easy);
  }
  if (simplified === sentence.trim() && simplified.includes(',')) {
    const clauses = simplified.split(/,\s*/).filter(Boolean);
    if (clauses.length >= 2) {
      simplified = `${clauses[0]}. ${clauses.slice(1).join(', ')}.`.replace(/\.\.+/g, '.');
    }
  }
  if (simplified.length > 140) {
    const cut = simplified.slice(0, 130);
    simplified = cut.slice(0, cut.lastIndexOf(' ')) + '…';
  }
  if (simplified === sentence.trim() && complexWords.length) {
    simplified = `In simpler terms: focus on the main action involving "${complexWords[0]}" and read the idea in two short chunks.`;
  }
  return simplified;
}

export class LLMService {
  constructor() {
    this.openaiKey = process.env.OPENAI_API_KEY || '';
    this.anthropicKey = process.env.ANTHROPIC_API_KEY || '';
    this.preferredProvider = process.env.LLM_PROVIDER || 'openai';
  }

  getStatus() {
    return {
      openaiConfigured: Boolean(this.openaiKey),
      anthropicConfigured: Boolean(this.anthropicKey),
      preferredProvider: this.preferredProvider,
      mode: this.openaiKey || this.anthropicKey ? 'live-llm' : 'smart-local',
    };
  }

  async generateAssistance(sentence, difficultyScore, gazeMetrics, userProfile = null, providerOverride = null) {
    const prompt = this._buildAssistancePrompt(sentence, difficultyScore, gazeMetrics || {}, userProfile);
    const { text, usedProvider } = await this._callLLM(prompt, providerOverride);
    const parsed = text
      ? this._parseAssistanceResponse(text)
      : this._smartLocalAssistance(sentence, difficultyScore, gazeMetrics || {}, userProfile);
    return {
      ...parsed,
      provider: usedProvider,
    };
  }

  async generatePracticePassages(weakSpots, userLevel = 8, providerOverride = null) {
    const prompt = this._buildPracticePrompt(weakSpots, userLevel);
    const { text } = await this._callLLM(prompt, providerOverride);
    if (!text) {
      return this._selectLocalPassages(weakSpots);
    }
    return this._parsePracticeResponse(text, weakSpots);
  }

  async generateDrillWords(weakSpots, userLevel = 8, knownWords = [], count = 15, providerOverride = null) {
    const sanitizedKnown = (Array.isArray(knownWords) ? knownWords : [])
      .map((w) => String(w || '').trim())
      .filter(Boolean)
      .slice(0, 20);

    const prompt = this._buildDrillPrompt(weakSpots, userLevel, sanitizedKnown, count);
    const { text } = await this._callLLM(prompt, providerOverride);
    const result = text
      ? this._parseDrillResponse(text, weakSpots, count)
      : this._localDrillResult(weakSpots, count);

    const existing = new Set(result.words.map((w) => w.word.toLowerCase()));
    const prepended = sanitizedKnown
      .filter((w) => !existing.has(w.toLowerCase()))
      .map((w) => ({
        word: w.toLowerCase(),
        category: 'browsing',
        suggestedLevel: 1,
        source: 'browsing',
      }));

    return {
      words: [...prepended, ...result.words].slice(0, count + 20),
      surpriseWords: result.surpriseWords,
      styleGuide: result.styleGuide,
    };
  }

  _smartLocalAssistance(sentence, difficultyScore, gazeMetrics, userProfile) {
    const rawWords = String(sentence || '')
      .replace(/[^A-Za-z0-9\s'-]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);

    const seen = new Set();
    const candidates = rawWords
      .filter((w) => {
        const low = w.toLowerCase();
        if (seen.has(low) || STOP_WORDS.has(low) || low.length < 6) return false;
        seen.add(low);
        return true;
      })
      .sort((a, b) => {
        const aKnown = WORD_GLOSSARY[a.toLowerCase()] ? 1 : 0;
        const bKnown = WORD_GLOSSARY[b.toLowerCase()] ? 1 : 0;
        if (aKnown !== bKnown) return bKnown - aKnown;
        return b.length - a.length;
      });

    const topWords = candidates.slice(0, 2);
    const terms = topWords.map((w) => {
      const low = w.toLowerCase();
      const syll = splitSyllables(low);
      const gloss = WORD_GLOSSARY[low];
      return {
        word: `${w} (${syll})`,
        definition: gloss || `Key ${low.length}-letter word — sound it out chunk by chunk.`,
      };
    });

    const grade = Number(userProfile?.gradeLevel) || 8;
    const regressions = Number(gazeMetrics?.regression_count || 0);
    const score = Math.round(Number(difficultyScore) || 0);

    const simplification = buildSmartSimplification(sentence, topWords);
    const contextClue = topWords.length
      ? `Spot "${topWords[0]}" inside the sentence and notice the shorter words right beside it — they show what it does or describes.`
      : 'Read the subject and the action verb first, then add the extra details back in.';

    const visualSuggestion = topWords.length
      ? `Picture "${topWords[0].toLowerCase()}" as a bold glowing signpost connecting this idea to a real scene you already know (Grade ${grade} tip).`
      : `Imagine highlighting the main phrase on a calm cream card so only one thought stands out at a time${score >= 80 || regressions >= 2 ? ' — take a breath and read one clause at a time' : ''}.`;

    return {
      simplification,
      terms,
      contextClue,
      visualSuggestion,
    };
  }

  _selectLocalPassages(weakSpots) {
    const spots = new Set(Array.isArray(weakSpots) ? weakSpots : []);
    return PRACTICE_PASSAGE_BANK.slice()
      .sort((a, b) => (spots.has(b.focusArea) ? 1 : 0) - (spots.has(a.focusArea) ? 1 : 0))
      .map((p) => ({ ...p }));
  }

  _localDrillResult(weakSpots, count) {
    const words = this._fallbackDrillWords(weakSpots, count, []);
    return {
      words,
      surpriseWords: SURPRISE_WORD_BANK.slice(0, 6),
      styleGuide: { ...STYLE_GUIDE_FALLBACK },
    };
  }

  _sanitizeStyleGuide(guide) {
    const src = guide && typeof guide === 'object' ? guide : {};
    const fonts = (Array.isArray(src.fonts) ? src.fonts : [])
      .map((f) => String(f || '').trim())
      .filter((f) => f && f.length <= 40)
      .slice(0, 8);

    const colors = (Array.isArray(src.colors) ? src.colors : [])
      .map((c) => String(c || '').trim())
      .filter((c) => /^#[0-9a-fA-F]{6}$/.test(c))
      .slice(0, 8);

    const sizes = [];
    for (const s of Array.isArray(src.sizes) ? src.sizes : []) {
      const n = Math.round(Number(s));
      if (Number.isFinite(n) && n >= 32 && n <= 96 && !sizes.includes(n)) {
        sizes.push(n);
      }
    }

    const letterSpacings = [];
    for (const s of Array.isArray(src.letterSpacings) ? src.letterSpacings : []) {
      const n = Number(s);
      if (Number.isFinite(n) && n >= 0 && n <= 8 && !letterSpacings.includes(n)) {
        letterSpacings.push(n);
      }
    }

    return {
      fonts: fonts.length >= 2 ? fonts : [...STYLE_GUIDE_FALLBACK.fonts],
      colors: colors.length >= 2 ? colors : [...STYLE_GUIDE_FALLBACK.colors],
      sizes: sizes.length >= 2 ? sizes.sort((a, b) => a - b).slice(0, 8) : [...STYLE_GUIDE_FALLBACK.sizes],
      letterSpacings:
        letterSpacings.length >= 2
          ? letterSpacings.slice(0, 6)
          : [...STYLE_GUIDE_FALLBACK.letterSpacings],
    };
  }

  _isValidDrillWord(word) {
    const stripped = String(word).replace(/[-']/g, '');
    return Boolean(stripped) && word.length >= 2 && word.length <= 20 && /^[A-Za-z]+$/.test(stripped);
  }

  _fallbackDrillWords(weakSpots, needed, exclude) {
    const seen = new Set(exclude.map((w) => w.word.toLowerCase()));
    const pool = [];
    for (const spot of weakSpots || []) {
      if (DRILL_WORD_BANK[spot]) pool.push(...DRILL_WORD_BANK[spot]);
    }
    for (const list of Object.values(DRILL_WORD_BANK)) {
      pool.push(...list);
    }

    const out = [];
    for (const word of pool) {
      if (out.length >= needed) break;
      if (seen.has(word)) continue;
      seen.add(word);
      out.push({
        word,
        category: 'targeted',
        suggestedLevel: Math.min(5, Math.max(1, word.length - 4)),
        source: 'bank',
      });
    }
    return out;
  }

  _buildAssistancePrompt(sentence, difficultyScore, gazeMetrics, userProfile) {
    const gradeLevel = Number(userProfile?.gradeLevel) || 8;
    const weaknesses = Array.isArray(userProfile?.weaknesses) ? userProfile.weaknesses : [];
    const history = weaknesses.length ? weaknesses.slice(0, 3).join(', ') : 'None identified';

    const fixationTime = Number(gazeMetrics?.cfd || 0);
    const regressionCount = Number(gazeMetrics?.regression_count || 0);
    const currentWPM = Number(gazeMetrics?.crs || 0);
    const baselineWPM = 150;
    const deviationPct = ((baselineWPM - currentWPM) / Math.max(baselineWPM, 1)) * 100;

    return `You are a reading assistant analyzing a user who is struggling.

User Reading Profile:
- Grade Level: ${gradeLevel}
- Known Weaknesses: ${history}
- Current Difficulty Score: ${difficultyScore}

The user paused for ${fixationTime.toFixed(0)}ms on this text:
"${sentence}"

They regressed (re-read) this section ${regressionCount} times.
This is ${deviationPct.toFixed(0)}% slower than their normal pace.

Task: Provide assistance in this EXACT JSON format:
{
    "simplification": "Rewrite the sentence at grade level ${gradeLevel + 1} reading level",
    "terms": [
        {"word": "complex_word_1", "definition": "simple_definition_1"},
        {"word": "complex_word_2", "definition": "simple_definition_2"}
    ],
    "contextClue": "Offer one hint about meaning from surrounding text",
    "visualSuggestion": "Describe a mental image to help remember this concept"
}

Rules:
- Response must be under 100 words total (to avoid overwhelming reader)
- Simplification should be clear and concise
- Only include terms that are genuinely complex
- Visual suggestion should be vivid and memorable
- Return ONLY the JSON, no other text`;
  }

  _buildPracticePrompt(weakSpots, userLevel) {
    const weakSpotsStr = weakSpots?.length ? weakSpots.join(', ') : 'general reading';
    return `Generate 3 personalized reading practice passages for a student.

Student Profile:
- Grade Level: ${userLevel}
- Weak Areas: ${weakSpotsStr}

For each passage, provide:
1. A 3-paragraph reading passage (150-200 words each)
2. 3-5 comprehension questions with answers
3. Difficulty rating (1-10)
4. Focus area from weak spots

Return in this EXACT JSON format:
{
    "passages": [
        {
            "id": 1,
            "title": "Passage Title",
            "content": "Full passage text...",
            "difficulty": 7,
            "focusArea": "weak_spot_addressed",
            "questions": [
                {
                    "question": "Question text?",
                    "options": ["A. Option 1", "B. Option 2", "C. Option 3", "D. Option 4"],
                    "correctAnswer": "A",
                    "explanation": "Why this is correct"
                }
            ]
        }
    ]
}

Rules:
- Return ONLY the JSON, no other text`;
  }

  _buildDrillPrompt(weakSpots, userLevel, knownWords, count) {
    const weakSpotsStr = weakSpots?.length ? weakSpots.join(', ') : 'general reading';
    const knownStr = knownWords?.length ? knownWords.join(', ') : 'None recorded yet';
    const surpriseCount = Math.max(3, Math.floor(count / 5));

    return `Generate a set of difficult words for an AR reading practice drill.

Student Profile:
- Grade Level: ${userLevel}
- Weak Areas: ${weakSpotsStr}
- Words the student recently struggled with while reading web pages: ${knownStr}

Tasks:
1. ${count} practice words appropriate for grade ${userLevel} that target the weak areas.
2. ${surpriseCount} SURPRISE words slightly above the student's level.
3. A styleGuide with "fonts", "colors", "sizes", "letterSpacings".

Return ONLY the JSON with keys "words", "surpriseWords", and "styleGuide".`;
  }

  async _callLLM(prompt, providerOverride = null) {
    const desired = providerOverride || this.preferredProvider;
    if (desired === 'openai' && this.openaiKey) {
      const text = await this._callOpenAI(prompt);
      if (text) return { text, usedProvider: 'openai' };
    }
    if (desired === 'anthropic' && this.anthropicKey) {
      const text = await this._callAnthropic(prompt);
      if (text) return { text, usedProvider: 'anthropic' };
    }
    if (this.openaiKey) {
      const text = await this._callOpenAI(prompt);
      if (text) return { text, usedProvider: 'openai' };
    }
    if (this.anthropicKey) {
      const text = await this._callAnthropic(prompt);
      if (text) return { text, usedProvider: 'anthropic' };
    }
    return { text: null, usedProvider: 'smart-local' };
  }

  async _callOpenAI(prompt) {
    try {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.openaiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4',
          messages: [
            { role: 'system', content: 'You are an expert reading assistant. Always respond in valid JSON format.' },
            { role: 'user', content: prompt },
          ],
          temperature: 0.7,
          max_tokens: 700,
        }),
      });
      if (!resp.ok) throw new Error(`OpenAI HTTP ${resp.status}`);
      const data = await resp.json();
      return data.choices?.[0]?.message?.content || null;
    } catch (err) {
      console.warn(`OpenAI API error: ${err.message}`);
      return null;
    }
  }

  async _callAnthropic(prompt) {
    try {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.anthropicKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-3-sonnet-20240229',
          max_tokens: 700,
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      if (!resp.ok) throw new Error(`Anthropic HTTP ${resp.status}`);
      const data = await resp.json();
      return data.content?.[0]?.text || null;
    } catch (err) {
      console.warn(`Anthropic API error: ${err.message}`);
      return null;
    }
  }

  _extractJson(raw) {
    const str = String(raw || '').trim();
    const fence = str.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) return fence[1].trim();
    const start = str.indexOf('{');
    const end = str.lastIndexOf('}');
    if (start !== -1 && end > start) return str.slice(start, end + 1);
    return str;
  }

  _parseAssistanceResponse(response) {
    try {
      const data = JSON.parse(this._extractJson(response));
      return {
        simplification: data.simplification || '',
        terms: Array.isArray(data.terms) ? data.terms : [],
        contextClue: data.contextClue || '',
        visualSuggestion: data.visualSuggestion || '',
      };
    } catch {
      return {
        simplification: response ? response.slice(0, 200) : 'No assistance available.',
        terms: [],
        contextClue: '',
        visualSuggestion: '',
      };
    }
  }

  _parsePracticeResponse(response, weakSpots) {
    try {
      const data = JSON.parse(this._extractJson(response));
      if (Array.isArray(data.passages) && data.passages.length) {
        return data.passages;
      }
      return this._selectLocalPassages(weakSpots);
    } catch {
      return this._selectLocalPassages(weakSpots);
    }
  }

  _parseDrillResponse(response, weakSpots, count) {
    let words = [];
    let surprise = [];
    let styleGuide = { ...STYLE_GUIDE_FALLBACK };

    try {
      const data = JSON.parse(this._extractJson(response));
      if (data && typeof data === 'object') {
        styleGuide = this._sanitizeStyleGuide(data.styleGuide);
        for (const item of (Array.isArray(data.words) ? data.words : []).slice(0, 60)) {
          const isObj = item && typeof item === 'object';
          const word = String(isObj ? item.word || '' : item || '').trim();
          const category = isObj ? String(item.category || '') : '';
          const level = isObj ? item.suggestedLevel ?? 3 : 3;
          if (this._isValidDrillWord(word)) {
            words.push({
              word: word.toLowerCase(),
              category: category || (weakSpots?.[0] || 'general'),
              suggestedLevel: /^\d+$/.test(String(level)) ? Number(level) : 3,
              source: 'llm',
            });
          }
        }
        for (const item of (Array.isArray(data.surpriseWords) ? data.surpriseWords : []).slice(0, 10)) {
          const word = String(item || '').trim();
          if (this._isValidDrillWord(word)) {
            surprise.push(word.toLowerCase());
          }
        }
      }
    } catch {
      words = [];
    }

    if (words.length < Math.max(5, Math.floor(count / 2))) {
      words.push(...this._fallbackDrillWords(weakSpots, count - words.length, words));
    }
    if (!surprise.length) {
      surprise = [...SURPRISE_WORD_BANK];
    }

    return {
      words: words.slice(0, count),
      surpriseWords: surprise.slice(0, 6),
      styleGuide,
    };
  }
}
