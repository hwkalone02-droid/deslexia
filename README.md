# Gaze-to-Context 👁️

> Transform passive eye-tracking data into actionable reading assistance using AI

Gaze-to-Context is an innovative browser extension that analyzes micro-behaviors in eye movement to detect reading difficulties in real-time and provides contextually-aware AI interventions across web and augmented reality environments.

## 🌟 Features

- **Real-time Eye Tracking**: Uses WebGazer.js for 60fps gaze tracking with Kalman filter smoothing
- **Personalized Baseline**: Establishes individual reading signatures during calibration
- **AI-Powered Assistance**: GPT-4/Claude integration for contextual help when you struggle
- **True WebXR AR Practice**: Words anchored to real-world surfaces via WebXR hit-testing (camera-passthrough fallback); AI decides every word's font, size, colour and spacing as a surprise test
- **Progress Dashboard**: Chart.js visualisations fed by your real sessions — weekly WPM trend, difficulty distribution, heatmap, activity and insights. Charts show clearly-labelled sample data until your first session lands.
- **Live Side Panel**: real-time WPM / words / regressions / difficulty from the running session, plus one-click actions
- **Chrome Extension**: Seamless integration with any webpage

## 📁 Project Structure

```
dislex_free/
├── extension/                    # Chrome Extension (Manifest V3)
│   ├── manifest.json            # Extension manifest
│   ├── icons/                   # Extension icons (16/48/128)
│   ├── lib/                     # Vendored WebGazer eye tracking + Chart.js (MV3 CSP blocks CDN scripts)
│   ├── src/
│   │   ├── background/          # Service worker (API calls, alarms, tab messaging)
│   │   ├── content/             # Eyetracking content script + content-styles.css
│   │   └── shared/              # Shared practice engine (weak words, levels)
│   ├── popup/                   # Extension popup
│   ├── sidepanel/               # Side panel UI
│   ├── dashboard/               # Progress dashboard
│   ├── settings/                # Settings page
│   ├── practice/                # Passage practice mode
│   └── ar/                      # AR practice mode (WebXR + overlay fallback)
├── backend/                     # Flask Backend
│   ├── app.py                   # Main Flask app
│   ├── algorithm_engine.py      # Difficulty detection
│   ├── kalman_filter.py         # Gaze smoothing
│   ├── llm_service.py           # AI integration
│   ├── data_manager.py          # Data storage (+ local JSON persistence)
│   ├── requirements.txt         # Python dependencies
│   └── test_app.py              # Backend test suite (unittest)
└── README.md
```

## 🚀 Quick Start

### Prerequisites

- Google Chrome 114+ (the side panel API requires it; declared via
  `minimum_chrome_version` in the manifest)
- Python 3.9 – 3.14 (the backend dependencies install on any of these)
- Node.js (optional, for development)

### Backend Setup

```bash
# Navigate to backend
cd backend

# Create virtual environment
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Copy and configure environment variables
cp .env.example .env   # Windows cmd: copy .env.example .env
# Edit .env with your API keys — optional: without keys the backend
# serves built-in mock AI responses, so the demo works either way

# Start the server (leave it running — the extension calls it on every feature)
python app.py
```

Verify it is up:

```bash
curl http://localhost:5000/api/health   # → {"status": "healthy", ...}
```

> **Important:** the extension hardcodes `http://localhost:5000`
> (`service-worker.js`, `practice-engine.js`, `dashboard.js`, `practice.js`).
> Keep the backend running while using the extension, and keep `PORT=5000`
> in `.env` — changing the port breaks the extension silently.

### Extension Setup

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable "Developer mode" (top right)
3. Click "Load unpacked"
4. Select the `extension/` folder
5. The extension icon will appear in your toolbar

After changing extension code, press the reload (⟳) button on the extension
card, then reload any open pages.

### First Use

1. Start the backend (`python app.py`) and load the extension
2. Click the extension icon → **Start Tracking** (allow camera access)
3. Click **Calibrate Eyes** and keep reading the page for a few seconds —
   the extension collects gaze samples, posts them to
   `/api/calibration/calibrate` and stores your personal baseline
4. Browse any webpage — difficulty detection runs every 2 seconds once a
   baseline exists (the popup tells you if you have not calibrated yet)
5. When you struggle, AI assistance appears automatically
6. Check your progress in the dashboard

> Calibration, tracking start/stop and the dashboard all report failures in
> the UI (backend down, page without a content script, camera denied) instead
> of failing silently.

### Testing the WebXR AR path on desktop

Desktop Chrome has no `immersive-ar` device, so the AR practice page runs its
camera-passthrough overlay by default. To exercise the true WebXR renderer on
a desktop machine:

1. Open the AR practice page and DevTools (**F12**)
2. Open the **Rendering** panel (⌘/Ctrl+Shift+P → type "Rendering")
3. Enable **WebXR Immersive VR Emulation**
4. Click **🕶️ XR** — the session starts in `immersive-vr`; words are placed
   head-relative since VR has no surface hit-test

On AR-capable devices the same button starts `immersive-ar` with real surface
hit-testing and world-anchored words. Eye tracking runs from the vendored
`extension/lib/webgazer.js` (the MV3 extension CSP blocks remote scripts).

## 🧪 Tests

The backend ships a `unittest` suite covering the API routes and the
algorithm edge cases that have bitten before (invalid `NaN` JSON, stats
without a profile, the `/api/llm/practice` 500, data surviving a restart):

```bash
cd backend
python -m unittest -v          # or: python -m unittest discover -s backend -p "test_*.py" -v
```

The extension has no automated tests — after changing extension code, reload
it from `chrome://extensions/` and reload the open pages.

## 🔧 Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Backend server port | 5000 |
| `FLASK_DEBUG` | Flask debug auto-reload (dev only) | false |
| `LLM_PROVIDER` | Preferred LLM provider (`openai` or `anthropic`) | `openai` |
| `OPENAI_API_KEY` | OpenAI API key for GPT-4 | - |
| `ANTHROPIC_API_KEY` | Anthropic API key for Claude | - |
| `USE_FIRESTORE` | Enable Firebase Firestore | false |
| `FIREBASE_CREDENTIALS` | Path to Firebase credentials JSON | - |
| `DATA_STORE_PATH` | Local JSON store for baselines/sessions | `backend/data_store.json` |

Privacy toggles (local storage, anonymous analytics, export/delete) live in
the extension's **Settings → Privacy** section — they are extension settings,
not backend environment variables.

### Extension Settings

Access settings via the extension popup, or open the side panel with
**Open Side Panel** in the popup footer (Chrome 114+; the toolbar icon opens
the popup, so the panel has its own launcher):

- **Reading Mode**: Font size, family, line/word/letter spacing, colors, dyslexia-friendly preset
- **AI Practice**: AR AI practice launcher, passage practice
- **Eye Tracking**: Enable, sensitivity, camera preview, auto-calibrate
- **AI Assistance**: Auto-assist, difficulty threshold, LLM provider
- **Account**: Grade level, recalibrate eyes
- **Privacy**: Local storage, anonymous analytics, export/delete data

## 🧠 How It Works

### 1. Calibration Phase
When you first use the extension, it calibrates to your unique reading patterns:
- Click "Calibrate Eyes" in the popup, side panel, dashboard, or settings page
- The backend computes your Personal Baseline Fixation Duration (PBFD), regression rate and reading speed from your gaze data

### 2. Real-Time Detection
During reading, the algorithm runs every 2 seconds:
- Processes gaze data through Kalman filter
- Calculates deviation from your baseline
- Computes weighted difficulty score (0-100)

### 3. AI Intervention
When difficulty exceeds threshold:
- Constructs context-aware prompt with your reading profile
- LLM generates simplification, term definitions, context clues
- Assistance appears as a non-intrusive overlay

### 4. Practice & Improvement
- Generates passages targeting your weak spots
- AR mode provides distraction-free environment
- Tracks improvement over time

---

## 📊 Algorithms (Complete Documentation)

This section details every algorithm implemented in the project.

### Algorithm Overview

| # | Algorithm | Location | Purpose | Complexity |
|---|-----------|----------|---------|------------|
| 1 | Kalman Filter | `kalman_filter.py` | Smooth gaze data | O(1) per point |
| 2 | Fixation Detection | `algorithm_engine.py` | Detect stationary gaze | O(n) |
| 3 | Regression Detection | `eyetracking-content.js` | Detect backward movement | O(n) |
| 4 | Baseline Calculation | `algorithm_engine.py` | Personal calibration | O(n) |
| 5 | Difficulty Scoring | `algorithm_engine.py` | Real-time struggle detection | O(1) |
| 6 | LLM Prompting | `llm_service.py` | AI assistance generation | O(1) |
| 7 | Intervention Mapping | `eyetracking-content.js` | Action triggering | O(1) |
| 8 | Practice Generation | `llm_service.py` | Personalized training | O(1) |
| 9 | Weak Spot Analysis | `data_manager.py` | Pattern recognition | O(n) |
| 10 | Improvement Calc | `data_manager.py` | Progress tracking | O(n) |
| 11 | Word Mapping | `eyetracking-content.js` | Gaze-to-text alignment | O(1) |
| 12 | Sentence Extraction | `eyetracking-content.js` | Context gathering | O(n) |

---

### Algorithm 1: Kalman Filter (Gaze Smoothing)

**File:** `backend/kalman_filter.py` and `extension/src/content/eyetracking-content.js`

**Purpose:** Smooth noisy eye-tracking data to get accurate gaze positions.

**How it works:**

```
State Vector: [x, y, vx, vy]  (position + velocity)
Measurement: [x, y]           (raw webcam data only)
```

**Two-phase process:**

| Phase | What Happens | Formula |
|-------|--------------|---------|
| **Predict** | Estimate next position using velocity | `x̂ = F·x` |
| **Update** | Correct estimate with actual measurement | `x = x̂ + K·(z - H·x̂)` |

**Why needed:** Raw webcam gaze data is extremely noisy (jittery). Without smoothing, the system would detect false fixations and regressions constantly.

**Key parameters:**
- Process noise `Q = 0.01` (how much we expect position to change)
- Measurement noise `R = 0.5` (how noisy the webcam data is)
- Kalman gain `K` adjusts automatically based on uncertainty

**Implementation:**
```python
class KalmanFilterGaze:
    def __init__(self):
        self.x = np.zeros(4)  # [x, y, vx, vy]
        self.F = np.eye(4)    # State transition
        self.H = np.array([[1,0,0,0], [0,1,0,0]])  # Measurement
        self.Q = np.eye(4) * 0.01  # Process noise
        self.R = np.eye(2) * 0.5   # Measurement noise
        self.P = np.eye(4) * 1.0   # Error covariance
        self.I = np.eye(4)        # Identity
    
    def predict(self, dt=1/60):
        self.F = np.array([[1,0,dt,0], [0,1,0,dt], [0,0,1,0], [0,0,0,1]])
        self.x = self.F @ self.x
        self.P = self.F @ self.P @ self.F.T + self.Q
        return self.x[:2]
    
    def update(self, measurement):
        z = np.array(measurement)
        y = z - self.H @ self.x                    # Innovation
        S = self.H @ self.P @ self.H.T + self.R   # Innovation covariance
        K = self.P @ self.H.T @ np.linalg.inv(S)  # Kalman gain
        self.x = self.x + K @ y                    # Update state
        # Joseph form for numerical stability
        I_KH = self.I - K @ self.H
        self.P = I_KH @ self.P @ I_KH.T + K @ self.R @ K.T
        return self.x[:2]
```

---

### Algorithm 2: Fixation Detection

**File:** `extension/src/content/eyetracking-content.js` and `backend/algorithm_engine.py`

**Purpose:** Identify when the eye is stationary (fixating) vs. moving (saccading).

**Algorithm:**
```
1. For each gaze point, check distance from recent fixation center
2. If distance < SACCADE_THRESHOLD (30px) → same fixation
3. If distance ≥ SACCADE_THRESHOLD → new fixation started
4. If fixation duration ≥ FIXATION_THRESHOLD (100ms) → valid fixation
```

**State machine:**
```
[FIXATION] --distance > 30px--> [SACCADE] --stable for 100ms--> [NEW FIXATION]
```

**Why needed:** Fixations are where comprehension happens. Longer fixations on a word indicate difficulty or confusion.

**Implementation:**
```python
def _extract_fixations(self, gaze_data):
    fixations = []
    current_fixation = None
    
    for point in gaze_data:
        if current_fixation is None:
            current_fixation = {'points': [point], 'start_time': point['timestamp']}
            continue
        
        # Calculate distance from fixation center
        dx = point['x'] - np.mean([p['x'] for p in current_fixation['points']])
        dy = point['y'] - np.mean([p['y'] for p in current_fixation['points']])
        distance = np.sqrt(dx**2 + dy**2)
        
        if distance < self.SACCADE_THRESHOLD:
            # Same fixation - add point
            current_fixation['points'].append(point)
            current_fixation['end_time'] = point['timestamp']
        else:
            # New fixation - save previous if valid
            duration = current_fixation['end_time'] - current_fixation['start_time']
            if duration >= self.FIXATION_THRESHOLD:
                fixations.append({
                    'x': np.mean([p['x'] for p in current_fixation['points']]),
                    'y': np.mean([p['y'] for p in current_fixation['points']]),
                    'duration': duration
                })
            current_fixation = {'points': [point], 'start_time': point['timestamp']}
    
    return fixations
```

---

### Algorithm 3: Regression Detection

**File:** `extension/src/content/eyetracking-content.js`

**Purpose:** Detect when a reader goes backward to re-read text.

**Algorithm:**
```python
for i in range(1, len(gaze_data)):
    if gaze_data[i].x < gaze_data[i-1].x - SACCADE_THRESHOLD:
        regression_count += 1
```

**Logic:** In left-to-right reading, if the x-position decreases significantly, the reader moved backward = regression.

**Why needed:** High regression rates indicate confusion or poor comprehension. The baseline regression rate is personalized.

---

### Algorithm 4: Personalized Baseline Calculation

**File:** `backend/algorithm_engine.py` → `calculate_baseline()`

**Purpose:** Establish each user's unique "normal reading signature."

**What it computes:**

| Metric | Formula | Meaning |
|--------|---------|---------|
| **PBFD** | `Σ(fixation_times) / Σ(fixation_count)` | Average time per fixation |
| **PBR** | `regression_count / total_fixations` | How often you re-read |
| **PBRS** | `words_read / time_minutes` | Your normal WPM |

**Zone of Proximal Development (ZPD):**
A comfort-zone band of `baseline ± 1.5 × standard_deviation` is defined by
`ZPD_MULTIPLIER = 1.5` in `algorithm_engine.py` (declared, not yet applied
in scoring).

**Why needed:** A 5th grader and a college student have completely different "normal" reading patterns. Population averages would be wrong for most users.

**Implementation:**
```python
def calculate_baseline(self, gaze_data):
    # Extract fixation durations
    fixations = self._extract_fixations(gaze_data)
    fixation_durations = [f['duration'] for f in fixations]
    
    # Calculate regression rate
    regressions = self._count_regressions(gaze_data)
    regression_rate = regressions / max(len(fixations), 1)
    
    # Calculate reading speed (WPM)
    total_duration = (gaze_data[-1]['timestamp'] - gaze_data[0]['timestamp']) / 1000
    words_read = self._estimate_words_read(gaze_data)
    wpm = (words_read / max(total_duration, 1)) * 60
    
    # Calculate statistics with standard deviations
    return {
        'pbfd': np.mean(fixation_durations),      # Personal Baseline Fixation Duration
        'pbr': regression_rate,                     # Personal Baseline Regressions
        'pbrs': wpm,                               # Personal Baseline Reading Speed
        'pbfd_std': np.std(fixation_durations),    # For Z-score calculation
        'pbr_std': 0.1,                            # Default std for regressions
        'pbrs_std': 20                             # Default std for speed
    }
```

---

### Algorithm 5: Real-Time Difficulty Detection

**File:** `backend/algorithm_engine.py` → `calculate_difficulty_score()`

**Purpose:** Score how much the reader is struggling RIGHT NOW.

**Step-by-step:**

```
Step 1: Calculate current metrics (every 2 seconds)
  - CFD = Current Fixation Duration
  - CRR = Current Regression Rate  
  - CRS = Current Reading Speed

Step 2: Calculate deviation from baseline (Z-score method)
  Fixation_Deviation = (CFD - PBFD) / PBFD_std
  Regression_Deviation = (CRR - PBR) / PBR_std
  Speed_Deviation = (PBRS - CRS) / PBRS_std

Step 3: Weighted difficulty score
  Score = (0.5 × |Fixation_Dev|) + (0.3 × |Regression_Dev|) + (0.2 × |Speed_Dev|)

Step 4: Normalize to 0-100 scale
  Final = min(100, Score × 20)
```

**Why these weights?**
- Fixation duration (50%): Most reliable indicator of cognitive load
- Regression rate (30%): Strong signal of confusion
- Reading speed (20%): Affected by many factors, less specific

**Implementation:**
```python
FIXATION_WEIGHT = 0.5
REGRESSION_WEIGHT = 0.3
SPEED_WEIGHT = 0.2

def calculate_deviations(self, current_metrics, baseline):
    # Z-score deviations from personal baseline
    fixation_dev = (current_metrics['cfd'] - baseline['pbfd']) / baseline['pbfd_std']
    regression_dev = (current_metrics['crr'] - baseline['pbr']) / baseline['pbr_std']
    speed_dev = (baseline['pbrs'] - current_metrics['crs']) / baseline['pbrs_std']
    
    return {
        'fixation_deviation': fixation_dev,
        'regression_deviation': regression_dev,
        'speed_deviation': speed_dev
    }

def calculate_difficulty_score(self, deviations):
    # Weighted combination
    weighted_score = (
        self.FIXATION_WEIGHT * abs(deviations['fixation_deviation']) +
        self.REGRESSION_WEIGHT * abs(deviations['regression_deviation']) +
        self.SPEED_WEIGHT * abs(deviations['speed_deviation'])
    )
    
    # Normalize to 0-100
    return min(100, max(0, weighted_score * 20))
```

---

### Algorithm 6: LLM Prompt Engineering

**File:** `backend/llm_service.py` → `_build_assistance_prompt()`

**Purpose:** Construct optimal prompts for AI assistance.

**Algorithm:**
```
1. Gather context:
   - User's grade level
   - Known weaknesses from history
   - Current difficulty score
   - Fixation time on difficult text
   - Regression count
   - Speed deviation percentage

2. Structure prompt with exact output format:
   {
     "simplification": "Rewrite at grade+1 level",
     "terms": [{"word": "...", "definition": "..."}],
     "contextClue": "Hint from surrounding text",
     "visualSuggestion": "Mental image to remember"
   }

3. Apply constraints:
   - Under 100 words total
   - JSON-only response
   - Max 2 complex terms
```

**Why structured:** Ensures consistent, parseable output that can be displayed in the UI without post-processing.

**Prompt Template:**
```
You are a reading assistant analyzing a user who is struggling.

User Reading Profile:
- Grade Level: {user_grade}
- Known Weaknesses: {history_of_weak_spots}
- Current Difficulty Score: {difficulty_score}

The user paused for {fixation_time}ms on this text:
"{difficult_sentence}"

They regressed (re-read) this section {regression_count} times.
This is {deviation_percentage}% slower than their normal pace.

Task: Provide assistance in this EXACT JSON format:
{
    "simplification": "Rewrite the sentence at grade level {user_grade+1} reading level",
    "terms": [
        {"word": "complex_word_1", "definition": "simple_definition_1"},
        {"word": "complex_word_2", "definition": "simple_definition_2"}
    ],
    "contextClue": "One hint about meaning from surrounding text",
    "visualSuggestion": "Describe a mental image to help remember this concept"
}

Rules:
- Response must be under 100 words total (to avoid overwhelming reader)
- Only include terms that are genuinely complex
- Return ONLY the JSON, no other text
```

---

### Algorithm 7: Intervention Mapping

**File:** `extension/src/content/eyetracking-content.js`

**Purpose:** Decide what action to take based on difficulty level.

```
Score 0-59:   No action (normal reading)
Score 60-74:  Subtle corner indicator
Score 75-89:  Highlight difficult sentences
Score 90-100: Full AI intervention overlay
```

**Implementation:**
```javascript
if (state.difficultyScore > CONFIG.DIFFICULTY_INTERVENTION) {  // 90
    triggerIntervention();        // Full AI assistance
} else if (state.difficultyScore > CONFIG.DIFFICULTY_CONFUSION) {  // 75
    highlightDifficultText();     // Visual highlighting
} else if (state.difficultyScore > CONFIG.DIFFICULTY_HIGH) {  // 60
    showSubtleIndicator();        // Corner indicator
}
```

---

### Algorithm 8: Practice Passage Generation

**File:** `backend/llm_service.py` → `generate_practice_passages()`

**Purpose:** Create personalized practice based on weak spots.

**Algorithm:**
```
1. App.py derives weak-spot categories from the user's session history
   (analyze_weak_spots)
2. _build_practice_prompt() asks the LLM for 3 passages, each with:
   - A 3-paragraph passage (150-200 words)
   - 5 comprehension questions with answers
   - Difficulty rating (1-10) and the focus area it targets
3. _parse_practice_response() parses the JSON response
```

---

### Algorithm 9: Weak Spots Analysis

**File:** `backend/data_manager.py` → `analyze_weak_spots()`

**Purpose:** Identify what types of text cause the most difficulty.

**Algorithm:**
```
1. Collect all session difficulty scores
2. If >30% of sessions have avg difficulty > 60:
   → Flag "high_difficulty" pattern
   
3. Check for specific patterns:
   - longWordDifficulty > 0.5 → "word_length"
   - complexSentenceDifficulty > 0.5 → "sentence_complexity"  
   - domainVocabDifficulty > 0.5 → "domain_vocabulary"

4. If no patterns detected → default to common weak spots
```

**Implementation:**
```python
def analyze_weak_spots(self, user_data):
    weak_spots = []
    sessions = user_data.get('sessions', [])
    
    high_difficulty_count = 0
    for session in sessions:
        difficulty_scores = session.get('difficultyScores', [])
        avg_difficulty = np.mean(difficulty_scores) if difficulty_scores else 0
        
        if avg_difficulty > 60:
            high_difficulty_count += 1
    
    # Determine weak spots based on patterns
    if high_difficulty_count > len(sessions) * 0.3:
        weak_spots.append('high_difficulty')
    
    # Check for specific patterns
    for session in sessions:
        if session.get('longWordDifficulty', 0) > 0.5:
            weak_spots.append('word_length')
        if session.get('complexSentenceDifficulty', 0) > 0.5:
            weak_spots.append('sentence_complexity')
        if session.get('domainVocabDifficulty', 0) > 0.5:
            weak_spots.append('domain_vocabulary')
    
    # Default weak spots if none detected
    if not weak_spots:
        weak_spots = ['word_length', 'sentence_complexity', 'domain_vocabulary']
    
    return list(set(weak_spots))
```

**Note:** the practice/drill API endpoints call a simplified variant of
`analyze_weak_spots()` in `algorithm_engine.py`, which only flags
`high_difficulty` sessions and defaults to `['word_length', 'sentence_complexity']`.

---

### Algorithm 10: Improvement Calculation

**File:** `backend/data_manager.py` → `_calculate_improvement()`

**Purpose:** Measure reading improvement over time.

**Algorithm:**
```
1. Take first 5 sessions (early performance)
2. Take last 5 sessions (recent performance)
3. Calculate average WPM for each group
4. Improvement = ((late_wpm - early_wpm) / early_wpm) × 100
```

**Example:**
```
Early sessions avg: 120 WPM
Recent sessions avg: 145 WPM
Improvement = ((145 - 120) / 120) × 100 = +20.8%
```

**Implementation:**
```python
def _calculate_improvement(self, sessions):
    if len(sessions) < 2:
        return 0.0
    
    # Compare first 5 sessions with last 5 sessions
    early = sessions[:5]
    late = sessions[-5:]
    
    early_wpm = np.mean([s.get('wpm', 0) for s in early if s.get('wpm')])
    late_wpm = np.mean([s.get('wpm', 0) for s in late if s.get('wpm')])
    
    if early_wpm > 0:
        return ((late_wpm - early_wpm) / early_wpm) * 100
    return 0.0
```

---

### Algorithm 11: Word-at-Position Detection

**File:** `extension/src/content/eyetracking-content.js` → `mapGazeToText()`

**Purpose:** Map gaze coordinates to the word being read.

**Algorithm:**
```
1. Get element at gaze (x, y) coordinates
   element = document.elementFromPoint(x, y)

2. Check if element contains text
   if (element.textContent) → extract word (first-word heuristic via getWordAtPosition)

3. Track word changes
   if (newWord !== currentWord) {
       wordsRead++
       currentWord = newWord
   }
```

---

### Algorithm 12: Sentence Extraction

**File:** `extension/src/content/eyetracking-content.js` → `getCurrentSentence()`

**Purpose:** Find the full sentence containing the current word.

**Algorithm:**
```
1. Check the current word and the active selection range
2. Walk up to the containing element
3. Locate the word in the element text (indexOf)
4. Expand to the previous "." and the next "." boundaries
5. Return the sentence substring
```

**Implementation:**
```javascript
function getCurrentSentence() {
    if (!state.currentWord) return null;

    const selection = window.getSelection();
    if (selection.rangeCount === 0) return null;

    const range = selection.getRangeAt(0);
    let node = range.startContainer;

    // Find the parent element
    while (node && node.nodeType !== Node.ELEMENT_NODE) {
        node = node.parentNode;
    }

    if (node && node.textContent) {
        const text = node.textContent;
        const wordIndex = text.indexOf(state.currentWord);

        if (wordIndex !== -1) {
            const before = text.substring(0, wordIndex);
            const after = text.substring(wordIndex);

            const sentenceStart = before.lastIndexOf('.') + 1;
            const sentenceEnd = after.indexOf('.') + 1;

            if (sentenceEnd > 0) {
                return text.substring(sentenceStart, wordIndex + sentenceEnd).trim();
            }
        }
    }

    return null;
}
```

---

## 📈 Data Flow Pipeline

The core innovation is combining these algorithms into a pipeline:

```
Raw Gaze Data (60fps)
        ↓
[Kalman Filter] → Smoothed Gaze Position
        ↓
[Fixation Detection] → Fixation Events
        ↓
[Regression Detection] → Backward Movements
        ↓
[Word Mapping] → Current Word Being Read
        ↓
[Baseline Comparison] → Deviation Scores
        ↓
[Difficulty Scoring] → 0-100 Score
        ↓
[Intervention Mapping] → Action Decision
        ↓
[LLM Prompting] → AI Assistance (if needed)
        ↓
[UI Overlay] → User Sees Help
```

---

## 🔒 Privacy & Security

- All eye-tracking data processed locally
- No video storage (only gaze coordinates)
- Baselines and reading history are stored in `backend/data_store.json`
  (delete that file to reset); they survive backend restarts
- Optional cloud sync via Firebase Firestore (off by default)
- Local-storage-only and anonymous-analytics toggles in Settings
- Export or delete all stored data from the Settings page

## 🛠️ Tech Stack

| Component | Technology |
|-----------|------------|
| Eye Tracking | WebGazer.js + Custom Kalman Filter |
| Frontend | HTML, CSS, vanilla JavaScript (Manifest V3) |
| Backend | Python Flask |
| AI Integration | OpenAI GPT-4 / Anthropic Claude |
| AR Rendering | WebXR (immersive-ar + hit-test) + custom WebGL renderer |
| Database | Firebase Firestore (optional) |
| Charts | Chart.js |

## 📈 Research Contributions

1. **Gaze-to-Context Pipeline**: First system converting raw gaze to LLM-usable cognitive load data
2. **Personalized Baseline Algorithm**: Individual reading signatures vs. population averages
3. **Cross-Environment Validation**: Same algorithm in web and AR environments
4. **Implicit-Explicit Learning Loop**: Gaze → AI intervention → Practice → Improvement

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📝 License

No license file has been added to this repository yet.

## 🙏 Acknowledgments

- [WebGazer.js](https://webgazer.cs.brown.edu/) for eye tracking
- [Chart.js](https://www.chartjs.org/) for visualizations
- [OpenAI](https://openai.com/) and [Anthropic](https://www.anthropic.com/) for AI capabilities

---

Built with ❤️ for readers everywhere
