# Gaze-to-Context 👁️

> Transform passive eye-tracking data into actionable reading assistance using AI

Gaze-to-Context is an innovative browser extension that analyzes micro-behaviors in eye movement to detect reading difficulties in real-time and provides contextually-aware AI interventions across web and augmented reality environments.

## 🌟 Features

- **Real-time Eye Tracking**: Uses WebGazer.js for 60fps gaze tracking with Kalman filter smoothing
- **Personalized Baseline**: Establishes individual reading signatures during calibration
- **AI-Powered Assistance**: GPT-4/Claude integration for contextual help when you struggle
- **True WebXR AR Practice**: Words anchored to real-world surfaces via WebXR hit-testing (camera-passthrough fallback); AI decides every word's font, size, colour and spacing as a surprise test
- **Progress Dashboard**: Beautiful visualizations with Chart.js analytics
- **Chrome Extension**: Seamless integration with any webpage

## 📁 Project Structure

```
gaze-to-context/
├── extension/                    # Chrome Extension
│   ├── manifest.json            # Extension manifest
│   ├── src/
│   │   ├── background/          # Service worker
│   │   └── content/             # Content scripts
│   ├── popup/                   # Extension popup
│   ├── sidepanel/               # Side panel UI
│   ├── dashboard/               # Progress dashboard
│   ├── settings/                # Settings page│   ├── practice/                # Practice mode
    │   └── ar/                      # AR practice mode (WebXR + overlay fallback)
├── backend/                     # Flask Backend
│   ├── app.py                   # Main Flask app
│   ├── algorithm_engine.py      # Difficulty detection
│   ├── kalman_filter.py         # Gaze smoothing
│   ├── llm_service.py           # AI integration
│   └── data_manager.py          # Data storage
└── README.md
```

## 🚀 Quick Start

### Prerequisites

- Google Chrome 96+
- Python 3.8+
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
cp .env.example .env
# Edit .env with your API keys

# Start the server
python app.py
```

### Extension Setup

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable "Developer mode" (top right)
3. Click "Load unpacked"
4. Select the `extension/` folder
5. The extension icon will appear in your toolbar

### First Use

1. Click the extension icon and complete calibration
2. Browse any webpage - the extension will start tracking
3. When you struggle, AI assistance appears automatically
4. Check your progress in the dashboard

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

## 🔧 Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Backend server port | 5000 |
| `OPENAI_API_KEY` | OpenAI API key for GPT-4 | - |
| `ANTHROPIC_API_KEY` | Anthropic API key for Claude | - |
| `USE_FIRESTORE` | Enable Firebase Firestore | false |

### Extension Settings

Access settings via the extension popup or dashboard:

- **Reading Mode**: Font size, spacing, colors
- **Eye Tracking**: Sensitivity, auto-calibrate
- **AI Assistance**: Threshold, auto-assist
- **Privacy**: Local storage, analytics

## 🧠 How It Works

### 1. Calibration Phase
When you first use the extension, it calibrates to your unique reading patterns:
- You read a standardized 500-word text
- System computes your Personal Baseline Fixation Duration (PBFD)
- Establishes your Zone of Proximal Development (ZPD)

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
        self.P = (self.I - K @ self.H) @ self.P    # Update covariance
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
```
Comfort zone = baseline ± 1.5 × standard_deviation
```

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
        'pbr_std': 0.05,                           # Default std for regressions
        'pbrs_std': 30                             # Default std for speed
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

Task: Provide assistance in this EXACT format:
1. Simplification: Rewrite the sentence at {user_grade+1} reading level
2. Key Term Definition: Define up to 2 complex terms
3. Context Clue: Offer one hint about meaning from surrounding text
4. Visual Suggestion: Describe a mental image to help remember this concept

Response must be under 100 words total (to avoid overwhelming reader).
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
if (difficultyScore > CONFIG.DIFFICULTY_INTERVENTION) {  // 90
    triggerIntervention();        // Full AI assistance
} else if (difficultyScore > CONFIG.DIFFICULTY_CONFUSION) {  // 75
    highlightDifficultText();    // Visual highlighting
} else if (difficultyScore > CONFIG.DIFFICULTY_HIGH) {  // 60
    showSubtleIndicator();       // Corner indicator
}
```

---

### Algorithm 8: Practice Passage Generation

**File:** `backend/llm_service.py` → `generate_practice_passages()`

**Purpose:** Create personalized practice based on weak spots.

**Algorithm:**
```
1. Analyze 30 days of reading data
2. Identify top 3 difficulty triggers:
   - Word length > 8 characters
   - Passive voice sentences
   - Domain-specific vocabulary
3. Generate 3 passages via LLM:
   - Passage 1: Contains 15 of user's difficult words
   - Passage 2: High sentence complexity
   - Passage 3: Mixed difficulty with comprehension questions
4. Each passage includes 5 multiple-choice questions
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
    
    return list(set(weak_spots)) if weak_spots else ['word_length', 'sentence_complexity']
```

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
   if (element.textContent) → extract word

3. Track word changes
   if (newWord !== currentWord) {
       wordsRead++
       currentWord = newWord
   }

4. Detect regressions
   if (newWordIndex < lastWordIndex) {
       regressionCount++
   }
```

---

### Algorithm 12: Sentence Extraction

**File:** `extension/src/content/eyetracking-content.js` → `getCurrentSentence()`

**Purpose:** Find the full sentence containing the current word.

**Algorithm:**
```
1. Find current word position in text
2. Search backward for sentence boundary (. ! ?)
3. Search forward for sentence boundary (. ! ?)
4. Extract complete sentence
```

**Implementation:**
```javascript
function getCurrentSentence(text, wordIndex) {
    // Search backward for sentence start
    let sentenceStart = wordIndex;
    for (let i = wordIndex; i >= 0; i--) {
        if (text[i].match(/[.!?]$/)) {
            sentenceStart = i + 1;
            break;
        }
    }
    
    // Search forward for sentence end
    let sentenceEnd = text.length - 1;
    for (let i = wordIndex; i < text.length; i++) {
        if (text[i].match(/[.!?]$/)) {
            sentenceEnd = i;
            break;
        }
    }
    
    return text.slice(sentenceStart, sentenceEnd + 1).join(' ');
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
- Optional cloud sync with encryption
- Parental consent required for users under 13
- Transparent data usage policy

## 🛠️ Tech Stack

| Component | Technology |
|-----------|------------|
| Eye Tracking | WebGazer.js + Custom Kalman Filter |
| Frontend | React + TypeScript |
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

This project is licensed under the MIT License - see the LICENSE file for details.

## 🙏 Acknowledgments

- [WebGazer.js](https://webgazer.cs.brown.edu/) for eye tracking
- [Three.js](https://threejs.org/) for 3D rendering
- [Chart.js](https://www.chartjs.org/) for visualizations
- [OpenAI](https://openai.com/) and [Anthropic](https://www.anthropic.com/) for AI capabilities

---

Built with ❤️ for readers everywhere
