# LLM Service for Gaze-to-Context
# Handles AI-powered reading assistance and practice generation

import os
import json
import re
from typing import Dict, List, Optional
from dotenv import load_dotenv

load_dotenv()

class LLMService:
    """Service for generating AI-powered reading assistance"""
    
    def __init__(self):
        self.openai_key = os.environ.get('OPENAI_API_KEY')
        self.anthropic_key = os.environ.get('ANTHROPIC_API_KEY')
        self.preferred_provider = os.environ.get('LLM_PROVIDER', 'openai')
        
        # Initialize clients
        self._init_clients()
    
    def _init_clients(self):
        """Initialize LLM clients"""
        self.openai_client = None
        self.anthropic_client = None
        
        if self.openai_key:
            try:
                import openai
                self.openai_client = openai.OpenAI(api_key=self.openai_key)
            except Exception as e:
                print(f"Failed to initialize OpenAI client: {e}")
        
        if self.anthropic_key:
            try:
                import anthropic
                self.anthropic_client = anthropic.Anthropic(api_key=self.anthropic_key)
            except Exception as e:
                print(f"Failed to initialize Anthropic client: {e}")
    
    def generate_assistance(
        self,
        sentence: str,
        difficulty_score: float,
        gaze_metrics: Dict,
        user_profile: Optional[Dict] = None
    ) -> Dict:
        """
        Generate context-aware reading assistance
        
        Args:
            sentence: The difficult sentence
            difficulty_score: Current difficulty score (0-100)
            gaze_metrics: Current gaze metrics
            user_profile: User's reading profile
            
        Returns:
            Dictionary with assistance content
        """
        # Build the prompt
        prompt = self._build_assistance_prompt(
            sentence, difficulty_score, gaze_metrics, user_profile
        )
        
        # Get response from LLM
        response = self._call_llm(prompt)
        
        # Parse and return structured response
        return self._parse_assistance_response(response)
    
    def generate_practice_passages(
        self,
        weak_spots: List[str],
        user_level: int = 8
    ) -> List[Dict]:
        """
        Generate personalized practice passages
        
        Args:
            weak_spots: List of user's weak areas
            user_level: User's reading grade level
            
        Returns:
            List of practice passages with metadata
        """
        prompt = self._build_practice_prompt(weak_spots, user_level)
        response = self._call_llm(prompt)
        return self._parse_practice_response(response)
    
    # Fallback drill word bank, used when no LLM is available
    DRILL_WORD_BANK = {
        'word_length': [
            'extraordinary', 'responsibility', 'independent', 'unbelievable',
            'comfortable', 'particularly', 'unfortunately', 'international',
            'intelligence', 'concentration',
        ],
        'sentence_complexity': [
            'although', 'however', 'therefore', 'consequently',
            'nevertheless', 'furthermore', 'meanwhile', 'specifically',
            'significant', 'conclusion',
        ],
        'domain_vocabulary': [
            'ecosystem', 'hypothesis', 'photosynthesis', 'biodiversity',
            'organism', 'atmosphere', 'renewable', 'sustainable',
            'conservation', 'habitat',
        ],
        'high_difficulty': [
            'challenge', 'understand', 'knowledge', 'environment',
            'different', 'important', 'describe', 'compare',
            'discover', 'imagine',
        ],
        'general': [
            'because', 'between', 'through', 'question',
            'sentence', 'paragraph', 'library', 'favorite',
            'morning', 'holiday',
        ],
    }
    
    SURPRISE_WORD_BANK = [
        'aurora', 'quartz', 'zephyr', 'labyrinth', 'twilight',
        'navigator', 'curious', 'mysterious', 'whisper', 'galaxy',
    ]
    
    # AI-decided visual style for AR drill words. The reader never configures
    # these — each word arrives with a surprise look (test-based practice).
    STYLE_GUIDE_FALLBACK = {
        'fonts': [
            'Georgia', 'Verdana', 'Courier New', 'Comic Sans MS',
            'Arial', 'Lexend',
        ],
        'colors': [
            '#ffffff', '#ffe082', '#a8edea', '#f8b4c4',
            '#c5caff', '#b9f6ca',
        ],
        'sizes': [44, 52, 60, 72, 84],
        'letterSpacings': [0, 1, 2, 4],
    }
    
    def _sanitize_style_guide(self, guide: Optional[Dict]) -> Dict:
        """Validate the LLM style guide; any invalid field falls back."""
        out = {}
        if not isinstance(guide, dict):
            guide = {}
        
        fonts = [str(f).strip() for f in (guide.get('fonts') or [])]
        fonts = [f for f in fonts if f and len(f) <= 40][:8]
        out['fonts'] = fonts if len(fonts) >= 2 else list(self.STYLE_GUIDE_FALLBACK['fonts'])
        
        colors = [str(c).strip() for c in (guide.get('colors') or [])]
        colors = [c for c in colors if re.fullmatch(r'#[0-9a-fA-F]{6}', c)][:8]
        out['colors'] = colors if len(colors) >= 2 else list(self.STYLE_GUIDE_FALLBACK['colors'])
        
        sizes = []
        for s in (guide.get('sizes') or []):
            try:
                n = int(round(float(s)))
            except (TypeError, ValueError):
                continue
            if 32 <= n <= 96 and n not in sizes:
                sizes.append(n)
        out['sizes'] = sorted(sizes)[:8] if len(sizes) >= 2 else list(self.STYLE_GUIDE_FALLBACK['sizes'])
        
        spacings = []
        for s in (guide.get('letterSpacings') or []):
            try:
                n = float(s)
            except (TypeError, ValueError):
                continue
            if 0 <= n <= 8 and n not in spacings:
                spacings.append(n)
        out['letterSpacings'] = spacings[:6] if len(spacings) >= 2 else list(self.STYLE_GUIDE_FALLBACK['letterSpacings'])
        
        return out
    
    def generate_drill_words(
        self,
        weak_spots: List[str],
        user_level: int = 8,
        known_words: Optional[List[str]] = None,
        count: int = 15
    ) -> Dict:
        """
        Generate difficult words for the AR AI practice drill.

        Words the user struggled with while browsing (known_words) come first,
        then LLM-generated words targeting their weak spots, plus surprise
        words matched to the user's level.

        Returns:
            {'words': [...], 'surpriseWords': [...], 'styleGuide': {...}}
        """
        known_words = [str(w).strip() for w in (known_words or []) if w][:20]

        prompt = self._build_drill_prompt(weak_spots, user_level, known_words, count)
        response = self._call_llm(prompt)
        result = self._parse_drill_response(response, weak_spots, count)

        # Prepend the user's real difficult words captured while browsing
        existing = {w['word'].lower() for w in result['words']}
        merged = [
            {'word': w.lower(), 'category': 'browsing', 'suggestedLevel': 1, 'source': 'browsing'}
            for w in known_words if w.lower() not in existing
        ] + result['words']

        return {
            'words': merged[:count + 20],
            'surpriseWords': result['surpriseWords'],
            'styleGuide': result['styleGuide'],
        }

    def _build_drill_prompt(
        self,
        weak_spots: List[str],
        user_level: int,
        known_words: List[str],
        count: int
    ) -> str:
        """Build prompt for AR drill word generation"""
        weak_spots_str = ', '.join(weak_spots) if weak_spots else 'general reading'
        known_str = ', '.join(known_words) if known_words else 'None recorded yet'
        surprise_count = max(3, count // 5)

        return f"""Generate a set of difficult words for an AR reading practice drill.

Student Profile:
- Grade Level: {user_level}
- Weak Areas: {weak_spots_str}
- Words the student recently struggled with while reading web pages: {known_str}

Tasks:
1. {count} practice words appropriate for grade {user_level} that target the weak areas.
   Prefer words a struggling reader at this level finds hard; mix short and long words.
   For each word give a category and a suggestedLevel from 1 (easy) to 5 (tricky).
2. {surprise_count} SURPRISE words: interesting, slightly above the student's level
   (vivid, scientific or unusual nouns) that would delight a curious reader.
3. A styleGuide controlling HOW every word is displayed. The reader cannot
   change these settings — each word arrives with a surprise look, so pick
   vivid, high-contrast values a struggling reader at grade {user_level} can
   still decode:
   - "fonts": 4 to 6 font family names mixing serif, sans-serif and
     monospace (e.g. "Georgia", "Verdana", "Courier New")
   - "colors": 4 to 6 hex text colors readable on a dark translucent card
     (e.g. "#ffe082")
   - "sizes": 4 to 6 font sizes in px between 36 and 90
   - "letterSpacings": 2 to 4 letter spacing values in px between 0 and 6

Return in this EXACT JSON format:
{{
    "words": [
        {{"word": "example", "category": "word_length", "suggestedLevel": 2}}
    ],
    "surpriseWords": ["aurora", "quartz"],
    "styleGuide": {{
        "fonts": ["Georgia", "Verdana", "Courier New"],
        "colors": ["#ffffff", "#ffe082", "#a8edea"],
        "sizes": [44, 60, 76],
        "letterSpacings": [0, 2, 4]
    }}
}}

Rules:
- Single words only, never sentences.
- Return ONLY the JSON, no other text."""

    def _is_valid_drill_word(self, word: str) -> bool:
        """Sanitize a drill word"""
        stripped = word.replace('-', '').replace("'", '')
        return bool(stripped) and 2 <= len(word) <= 20 and stripped.isalpha()

    def _fallback_drill_words(
        self,
        weak_spots: List[str],
        needed: int,
        exclude: List[Dict]
    ) -> List[Dict]:
        """Build drill words from the built-in bank (offline fallback)"""
        seen = {w['word'].lower() for w in exclude}
        pool = []  # type: List[str]
        for spot in (weak_spots or []):
            pool.extend(self.DRILL_WORD_BANK.get(spot, []))
        pool.extend(self.DRILL_WORD_BANK['general'])

        out = []  # type: List[Dict]
        for word in pool:
            if len(out) >= needed:
                break
            if word in seen:
                continue
            seen.add(word)
            out.append({
                'word': word,
                'category': 'fallback',
                'suggestedLevel': min(5, max(1, len(word) - 4)),
                'source': 'bank',
            })
        return out

    def _parse_drill_response(
        self,
        response: str,
        weak_spots: List[str],
        count: int
    ) -> Dict:
        """Parse LLM drill response, falling back to the word bank"""
        words = []  # type: List[Dict]
        surprise = []  # type: List[str]
        style_guide = dict(self.STYLE_GUIDE_FALLBACK)

        try:
            data = json.loads(response)
            if isinstance(data, dict):
                style_guide = self._sanitize_style_guide(data.get('styleGuide'))
                for item in (data.get('words') or [])[:60]:
                    if isinstance(item, dict):
                        word = str(item.get('word', '')).strip()
                        category = str(item.get('category', '') or '')
                        level = item.get('suggestedLevel', 3)
                    else:
                        word = str(item).strip()
                        category = ''
                        level = 3
                    if self._is_valid_drill_word(word):
                        words.append({
                            'word': word.lower(),
                            'category': category or (weak_spots[0] if weak_spots else 'general'),
                            'suggestedLevel': int(level) if str(level).isdigit() else 3,
                            'source': 'llm',
                        })
                for item in (data.get('surpriseWords') or [])[:10]:
                    word = str(item).strip()
                    if self._is_valid_drill_word(word):
                        surprise.append(word.lower())
        except (json.JSONDecodeError, TypeError, ValueError):
            words = []

        # Top up from the bank if the LLM returned too few words
        if len(words) < max(5, count // 2):
            words.extend(self._fallback_drill_words(weak_spots, count - len(words), words))
        if not surprise:
            surprise = list(self.SURPRISE_WORD_BANK)

        return {
            'words': words[:count],
            'surpriseWords': surprise[:6],
            'styleGuide': style_guide,
        }
    
    def _build_assistance_prompt(
        self,
        sentence: str,
        difficulty_score: float,
        gaze_metrics: Dict,
        user_profile: Optional[Dict]
    ) -> str:
        """Build prompt for reading assistance"""
        
        grade_level = user_profile.get('gradeLevel', 8) if user_profile else 8
        weaknesses = user_profile.get('weaknesses', []) if user_profile else []
        history = ', '.join(weaknesses[:3]) if weaknesses else 'None identified'
        
        fixation_time = gaze_metrics.get('cfd', 0)
        regression_count = gaze_metrics.get('regression_count', 0)
        current_wpm = gaze_metrics.get('crs', 0)
        baseline_wpm = 150  # Default
        deviation_pct = ((baseline_wpm - current_wpm) / max(baseline_wpm, 1)) * 100
        
        prompt = f"""You are a reading assistant analyzing a user who is struggling.

User Reading Profile:
- Grade Level: {grade_level}
- Known Weaknesses: {history}
- Current Difficulty Score: {difficulty_score}

The user paused for {fixation_time:.0f}ms on this text:
"{sentence}"

They regressed (re-read) this section {regression_count} times.
This is {deviation_pct:.0f}% slower than their normal pace.

Task: Provide assistance in this EXACT JSON format:
{{
    "simplification": "Rewrite the sentence at grade level {grade_level + 1} reading level",
    "terms": [
        {{"word": "complex_word_1", "definition": "simple_definition_1"}},
        {{"word": "complex_word_2", "definition": "simple_definition_2"}}
    ],
    "contextClue": "Offer one hint about meaning from surrounding text",
    "visualSuggestion": "Describe a mental image to help remember this concept"
}}

Rules:
- Response must be under 100 words total (to avoid overwhelming reader)
- Simplification should be clear and concise
- Only include terms that are genuinely complex
- Visual suggestion should be vivid and memorable
- Return ONLY the JSON, no other text"""
        
        return prompt
    
    def _build_practice_prompt(
        self,
        weak_spots: List[str],
        user_level: int
    ) -> str:
        """Build prompt for practice passage generation"""
        
        weak_spots_str = ', '.join(weak_spots) if weak_spots else 'general reading'
        
        prompt = f"""Generate 3 personalized reading practice passages for a student.

Student Profile:
- Grade Level: {user_level}
- Weak Areas: {weak_spots_str}

For each passage, provide:
1. A 3-paragraph reading passage (150-200 words each)
2. 5 comprehension questions with answers
3. Difficulty rating (1-10)
4. Focus area from weak spots

Return in this EXACT JSON format:
{{
    "passages": [
        {{
            "id": 1,
            "title": "Passage Title",
            "content": "Full passage text...",
            "difficulty": 7,
            "focusArea": "weak_spot_addressed",
            "questions": [
                {{
                    "question": "Question text?",
                    "options": ["A. Option 1", "B. Option 2", "C. Option 3", "D. Option 4"],
                    "correctAnswer": "A",
                    "explanation": "Why this is correct"
                }}
            ]
        }}
    ]
}}

Rules:
- Passages should be educational and engaging
- Include vocabulary from the student's weak areas
- Questions should test comprehension, not just recall
- Return ONLY the JSON, no other text"""
        
        return prompt
    
    def _call_llm(self, prompt: str) -> str:
        """Call the appropriate LLM based on availability"""
        
        if self.preferred_provider == 'openai' and self.openai_client:
            return self._call_openai(prompt)
        elif self.preferred_provider == 'anthropic' and self.anthropic_client:
            return self._call_anthropic(prompt)
        elif self.openai_client:
            return self._call_openai(prompt)
        elif self.anthropic_client:
            return self._call_anthropic(prompt)
        else:
            # Fallback to mock response for development
            return self._mock_response(prompt)
    
    def _call_openai(self, prompt: str) -> str:
        """Call OpenAI API"""
        try:
            response = self.openai_client.chat.completions.create(
                model="gpt-4",
                messages=[
                    {"role": "system", "content": "You are an expert reading assistant. Always respond in valid JSON format."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.7,
                max_tokens=500
            )
            return response.choices[0].message.content
        except Exception as e:
            print(f"OpenAI API error: {e}")
            return self._mock_response(prompt)
    
    def _call_anthropic(self, prompt: str) -> str:
        """Call Anthropic API"""
        try:
            response = self.anthropic_client.messages.create(
                model="claude-3-sonnet-20240229",
                max_tokens=500,
                messages=[
                    {"role": "user", "content": prompt}
                ]
            )
            return response.content[0].text
        except Exception as e:
            print(f"Anthropic API error: {e}")
            return self._mock_response(prompt)
    
    def _mock_response(self, prompt: str) -> str:
        """Generate mock response for development"""
        if "simplification" in prompt.lower() or "assistance" in prompt.lower():
            return json.dumps({
                "simplification": "This sentence explains an important concept. Let me break it down into simpler words for better understanding.",
                "terms": [
                    {"word": "concept", "definition": "An idea or thought that represents something"},
                    {"word": "understanding", "definition": "Knowing what something means"}
                ],
                "contextClue": "The surrounding text discusses how this idea connects to the main topic.",
                "visualSuggestion": "Imagine a light bulb turning on above your head - that's when understanding clicks!"
            })
        elif "drill" in prompt.lower():
            bank = [w for words in self.DRILL_WORD_BANK.values() for w in words]
            return json.dumps({
                'words': [
                    {'word': w, 'category': 'general', 'suggestedLevel': (i % 5) + 1}
                    for i, w in enumerate(bank[:15])
                ],
                'surpriseWords': self.SURPRISE_WORD_BANK[:5],
            })
        elif "passage" in prompt.lower():
            return json.dumps({
                "passages": [
                    {
                        "id": 1,
                        "title": "The Wonders of the Ocean",
                        "content": "The ocean covers more than 70% of Earth's surface, making it the largest habitat on our planet. Beneath the waves lies an incredibly diverse world filled with thousands of species, many of which scientists have yet to discover. From tiny plankton to massive blue whales, ocean life ranges in size and complexity. Coral reefs, often called the rainforests of the sea, support roughly 25% of all marine species despite covering less than 1% of the ocean floor. These fragile ecosystems face threats from climate change, pollution, and overfishing, making conservation efforts crucial for their survival.",
                        "difficulty": 6,
                        "focusArea": "domain_vocabulary",
                        "questions": [
                            {
                                "question": "What percentage of Earth's surface does the ocean cover?",
                                "options": ["A. 50%", "B. 60%", "C. 70%", "D. 80%"],
                                "correctAnswer": "C",
                                "explanation": "The passage states the ocean covers more than 70% of Earth's surface."
                            }
                        ]
                    }
                ]
            })
        else:
            return '{"response": "I understand the request."}'
    
    def _parse_assistance_response(self, response: str) -> Dict:
        """Parse LLM response into structured assistance"""
        try:
            # Try to parse as JSON
            data = json.loads(response)
            return {
                'simplification': data.get('simplification', ''),
                'terms': data.get('terms', []),
                'contextClue': data.get('contextClue', ''),
                'visualSuggestion': data.get('visualSuggestion', '')
            }
        except json.JSONDecodeError:
            # Fallback: return raw response as simplification
            return {
                'simplification': response[:200] if response else 'No assistance available.',
                'terms': [],
                'contextClue': '',
                'visualSuggestion': ''
            }
    
    def _parse_practice_response(self, response: str) -> List[Dict]:
        """Parse LLM response into practice passages"""
        try:
            data = json.loads(response)
            return data.get('passages', [])
        except json.JSONDecodeError:
            # Return default passages
            return [{
                'id': 1,
                'title': 'Practice Passage',
                'content': 'This is a practice passage for reading improvement. Focus on understanding the main ideas and key vocabulary.',
                'difficulty': 5,
                'focusArea': 'general',
                'questions': [
                    {
                        'question': 'What is the main idea?',
                        'options': ['A. Reading', 'B. Writing', 'C. Speaking', 'D. Listening'],
                        'correctAnswer': 'A',
                        'explanation': 'The passage is about reading practice.'
                    }
                ]
            }]
