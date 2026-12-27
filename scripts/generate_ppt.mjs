import PptxGenJS from 'pptxgenjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const OUT_DIR = path.join(ROOT, 'presentation');
fs.mkdirSync(OUT_DIR, { recursive: true });
const OUT_FILE = path.join(OUT_DIR, 'Gaze-to-Context-Presentation.pptx');

const SS_DIR = path.join(ROOT, 'presentation/screenshots');
const SS_DASH = path.join(SS_DIR, '01-dashboard-overview.png');
const SS_HEAT = path.join(SS_DIR, '02-dashboard-reading-data.png');
const SS_READER = path.join(SS_DIR, '03-live-reader.png');
const SS_PRACTICE = path.join(SS_DIR, '04-practice-mode.png');
const SS_AR = path.join(SS_DIR, '05-ar-practice.png');
const SS_SETTINGS = path.join(SS_DIR, '06-settings.png');

// Design System Palette
const C = {
  navy: '0F172A',
  navyLight: '1E293B',
  indigo: '4F46E5',
  indigoDark: '3730A3',
  indigoSoft: 'EEF2FF',
  cyan: '0EA5E9',
  cyanSoft: 'E0F2FE',
  emerald: '10B981',
  emeraldSoft: 'ECFDF5',
  amber: 'F59E0B',
  amberSoft: 'FFFBEB',
  rose: 'EF4444',
  roseSoft: 'FEF2F2',
  bg: 'F8FAFC',
  white: 'FFFFFF',
  border: 'E2E8F0',
  text: '0F172A',
  body: '334155',
  muted: '64748B',
  subtle: '94A3B8',
};

const FONT = 'Calibri';
const TOTAL_SLIDES = 15;

const pptx = new PptxGenJS();
pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
pptx.author = 'Gaze-to-Context Project Team';
pptx.title = 'Gaze-to-Context: Real-Time Eye-Tracking & AI Reading Assistance';
pptx.subject = 'Academic Project Presentation';

// Helpers
function addChrome(slide, slideNum, eyebrow, title) {
  slide.background = { color: C.bg };

  // Top gradient-like accent bar (two segments)
  slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 9.2, h: 0.08, fill: { color: C.indigo }, line: { type: 'none' } });
  slide.addShape(pptx.ShapeType.rect, { x: 9.2, y: 0, w: 4.133, h: 0.08, fill: { color: C.cyan }, line: { type: 'none' } });

  // Eyebrow pill-text
  slide.addText(eyebrow.toUpperCase(), {
    x: 0.65, y: 0.28, w: 8, h: 0.28,
    fontFace: FONT, fontSize: 10, bold: true, color: C.indigo, charSpacing: 1.5,
  });

  // Slide Title
  slide.addText(title, {
    x: 0.65, y: 0.52, w: 12.0, h: 0.55,
    fontFace: FONT, fontSize: 26, bold: true, color: C.navy,
  });

  // Divider line under title
  slide.addShape(pptx.ShapeType.rect, { x: 0.65, y: 1.12, w: 12.03, h: 0.02, fill: { color: C.border }, line: { type: 'none' } });

  // Footer
  slide.addShape(pptx.ShapeType.rect, { x: 0.65, y: 7.02, w: 12.03, h: 0.015, fill: { color: C.border }, line: { type: 'none' } });
  slide.addText('Gaze-to-Context  |  Real-Time Eye-Tracking & AI Reading Assistance', {
    x: 0.65, y: 7.08, w: 9.5, h: 0.28,
    fontFace: FONT, fontSize: 9.5, color: C.muted,
  });
  slide.addText(`${String(slideNum).padStart(2, '0')} / ${TOTAL_SLIDES}`, {
    x: 11.4, y: 7.08, w: 1.28, h: 0.28,
    fontFace: FONT, fontSize: 9.5, bold: true, color: C.indigo, align: 'right',
  });
}

function addCard(slide, x, y, w, h, fill = C.white, accentColor = null, borderColor = C.border) {
  slide.addShape(pptx.ShapeType.roundRect, {
    x, y, w, h, rectRadius: 0.08,
    fill: { color: fill },
    line: { color: borderColor, width: 0.75 },
  });
  if (accentColor) {
    slide.addShape(pptx.ShapeType.rect, {
      x: x + 0.02, y: y + 0.08, w: 0.07, h: h - 0.16,
      fill: { color: accentColor },
      line: { type: 'none' },
    });
  }
}

function addBulletList(slide, items, x, y, w, h, fontSize = 13, color = C.body, spaceAfter = 7) {
  const runs = items.map((item) => {
    if (typeof item === 'string') {
      return { text: item, options: { bullet: { indent: 14 }, fontSize, color, fontFace: FONT, spaceAfter } };
    }
    return [
      { text: `${item.lead}: `, options: { bullet: { indent: 14 }, bold: true, fontSize, color: C.navy, fontFace: FONT, spaceAfter } },
      { text: item.text, options: { fontSize, color, fontFace: FONT, spaceAfter } },
    ];
  }).flat();
  slide.addText(runs, { x, y, w, h, valign: 'top', lineSpacingMultiple: 1.18 });
}

// ============================================================================
// SLIDE 1 — TITLE & TEAM MEMBERS' DETAILS
// ============================================================================
{
  const s = pptx.addSlide();
  s.background = { color: C.navy };

  // Subtle decorative geometry
  s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.16, h: 7.5, fill: { color: C.indigo }, line: { type: 'none' } });
  s.addShape(pptx.ShapeType.ellipse, { x: 9.4, y: -1.4, w: 5.8, h: 5.8, fill: { color: '172554', transparency: 35 }, line: { type: 'none' } });
  s.addShape(pptx.ShapeType.ellipse, { x: 10.6, y: 4.5, w: 4.2, h: 4.2, fill: { color: '0C4A6E', transparency: 40 }, line: { type: 'none' } });
  s.addShape(pptx.ShapeType.rect, { x: 0.85, y: 0.95, w: 2.8, h: 0.36, fill: { color: C.indigo }, line: { type: 'none' } });
  s.addText('PROJECT PRESENTATION', {
    x: 0.85, y: 0.95, w: 2.8, h: 0.36,
    fontFace: FONT, fontSize: 10.5, bold: true, color: C.white, align: 'center', valign: 'middle', charSpacing: 1.5,
  });

  // Main title
  s.addText('Gaze-to-Context', {
    x: 0.85, y: 1.55, w: 10.8, h: 0.95,
    fontFace: FONT, fontSize: 48, bold: true, color: C.white,
  });
  s.addText('Real-Time Eye-Tracking & AI-Powered Reading Assistance System\nfor Dyslexia and Reading Comprehension Support', {
    x: 0.85, y: 2.52, w: 10.5, h: 0.95,
    fontFace: FONT, fontSize: 20, color: 'CBD5E1', lineSpacingMultiple: 1.25,
  });

  // Accent underline
  s.addShape(pptx.ShapeType.rect, { x: 0.85, y: 3.68, w: 2.0, h: 0.06, fill: { color: C.cyan }, line: { type: 'none' } });

  // Team & Institution Panel
  s.addShape(pptx.ShapeType.roundRect, {
    x: 0.85, y: 4.12, w: 7.45, h: 2.55, rectRadius: 0.08,
    fill: { color: C.navyLight }, line: { color: '334155', width: 1 },
  });
  s.addText('TEAM MEMBERS', {
    x: 1.15, y: 4.30, w: 6.8, h: 0.3,
    fontFace: FONT, fontSize: 10.5, bold: true, color: C.cyan, charSpacing: 1.4,
  });

  const teamRows = [
    [
      { text: 'Member Name', options: { bold: true, color: 'CBD5E1', fill: { color: '0F172A' }, fontSize: 11 } },
      { text: 'USN / Roll No.', options: { bold: true, color: 'CBD5E1', fill: { color: '0F172A' }, fontSize: 11 } },
      { text: 'Role', options: { bold: true, color: 'CBD5E1', fill: { color: '0F172A' }, fontSize: 11 } },
    ],
    ['[Team Member 1 Name]', '[Roll No. / USN]', 'Project Lead & Eye Tracking'],
    ['[Team Member 2 Name]', '[Roll No. / USN]', 'Algorithm & Backend API'],
    ['[Team Member 3 Name]', '[Roll No. / USN]', 'AI Assistance & LLM Engine'],
    ['[Team Member 4 Name]', '[Roll No. / USN]', 'UI, Dashboard & WebXR AR'],
  ];
  s.addTable(teamRows, {
    x: 1.15, y: 4.66, w: 6.85, colW: [2.45, 1.75, 2.65],
    rowH: 0.36, border: { pt: 0.5, color: '334155' },
    fontFace: FONT, fontSize: 11, color: C.white, fill: { color: C.navyLight },
    valign: 'middle',
  });

  // Project Guide / Institution Card
  s.addShape(pptx.ShapeType.roundRect, {
    x: 8.6, y: 4.12, w: 3.9, h: 2.55, rectRadius: 0.08,
    fill: { color: C.navyLight }, line: { color: '334155', width: 1 },
  });
  s.addText('ACADEMIC DETAILS', {
    x: 8.9, y: 4.30, w: 3.3, h: 0.3,
    fontFace: FONT, fontSize: 10.5, bold: true, color: C.cyan, charSpacing: 1.4,
  });
  s.addText([
    { text: 'Project Guide\n', options: { bold: true, fontSize: 10, color: C.subtle } },
    { text: '[Guide Name & Designation]\n\n', options: { fontSize: 12, color: C.white } },
    { text: 'Department / Institution\n', options: { bold: true, fontSize: 10, color: C.subtle } },
    { text: '[Dept. of CSE / IT]\n[College / University Name]\n\n', options: { fontSize: 11.5, color: C.white } },
    { text: 'Contact\n', options: { bold: true, fontSize: 10, color: C.subtle } },
    { text: 'hwkalone02@gmail.com  |  2026', options: { fontSize: 10.5, color: C.cyan } },
  ], { x: 8.9, y: 4.68, w: 3.35, h: 1.85, fontFace: FONT, valign: 'top' });
}

// ============================================================================
// SLIDE 2 — ABSTRACT AND INTRODUCTION
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 2, 'Overview', 'Abstract & Introduction');

  // Abstract Card (left)
  addCard(s, 0.65, 1.42, 6.45, 3.65, C.white, C.indigo);
  s.addText('ABSTRACT', { x: 0.95, y: 1.62, w: 5.9, h: 0.3, fontFace: FONT, fontSize: 11, bold: true, color: C.indigo, charSpacing: 1.2 });
  s.addText(
    'Gaze-to-Context is an assistive reading platform combining real-time webcam iris tracking, Kalman filter smoothing, personalized cognitive-load scoring, and context-aware AI intervention. Delivered as both a web application and a Chrome Manifest V3 extension, it detects reading difficulty without requiring specialized infrared eye-tracking hardware.\n\n' +
    'During calibration, the system captures a reader’s Personal Baseline Fixation Duration (PBFD), Regression Rate (PBR), and Reading Speed (PBRS). Every two seconds while reading, it measures statistical deviations from that baseline and computes a weighted difficulty score (0–100). When confusion exceeds threshold, an LLM generates simplified explanations, definitions, and context clues, while weak-spot analytics drive adaptive passage and WebXR AR practice.',
    { x: 0.95, y: 1.98, w: 5.88, h: 2.95, fontFace: FONT, fontSize: 12.8, color: C.body, lineSpacingMultiple: 1.28, valign: 'top' }
  );

  // Introduction Card (right)
  addCard(s, 7.38, 1.42, 5.3, 3.65, C.white, C.cyan);
  s.addText('INTRODUCTION', { x: 7.68, y: 1.62, w: 4.7, h: 0.3, fontFace: FONT, fontSize: 11, bold: true, color: C.cyan, charSpacing: 1.2 });
  addBulletList(s, [
    { lead: 'Digital Reading Gap', text: 'Over 15–20% of the population experiences dyslexia or reading decoding challenges on dense web text.' },
    { lead: 'Gaze as a Signal', text: 'Prolonged fixations, backward saccades (regressions), and speed drops reveal comprehension struggle before the reader asks for help.' },
    { lead: 'Zero-Hardware Access', text: 'Browser-based MediaPipe FaceLandmarker tracks both irises using a standard laptop webcam.' },
    { lead: 'Adaptive Loop', text: 'Live assistance connects directly to personalized practice, WebXR AR drills, and longitudinal progress analytics.' },
  ], 7.65, 2.02, 4.78, 2.9, 12.3, C.body, 8);

  // Bottom 4 Highlight Stats
  const pillars = [
    { num: '60 FPS', lbl: 'Kalman-Smoothed Gaze Tracking', color: C.indigo },
    { num: '2 Sec', lbl: 'Real-Time Difficulty Detection Window', color: C.cyan },
    { num: '0–100', lbl: 'Weighted Personalized Score', color: C.emerald },
    { num: 'MV3 + Web', lbl: 'Dual Extension & Web App Delivery', color: C.amber },
  ];
  pillars.forEach((p, i) => {
    const px = 0.65 + i * 3.08;
    addCard(s, px, 5.38, 2.84, 1.32, C.white, null, C.border);
    s.addShape(pptx.ShapeType.rect, { x: px, y: 5.38, w: 2.84, h: 0.08, fill: { color: p.color }, line: { type: 'none' } });
    s.addText(p.num, { x: px + 0.15, y: 5.62, w: 2.54, h: 0.5, fontFace: FONT, fontSize: 26, bold: true, color: p.color, align: 'center' });
    s.addText(p.lbl, { x: px + 0.15, y: 6.14, w: 2.54, h: 0.42, fontFace: FONT, fontSize: 11.5, color: C.muted, align: 'center' });
  });
}

// ============================================================================
// SLIDE 3 — PROBLEM STATEMENT
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 3, 'Motivation', 'Problem Statement');

  // Core Problem Banner
  s.addShape(pptx.ShapeType.roundRect, {
    x: 0.65, y: 1.42, w: 12.03, h: 1.15, rectRadius: 0.08,
    fill: { color: C.indigoSoft }, line: { color: 'C7D2FE', width: 1 },
  });
  s.addText('CORE PROBLEM', { x: 0.95, y: 1.56, w: 3, h: 0.25, fontFace: FONT, fontSize: 10, bold: true, color: C.indigo, charSpacing: 1.4 });
  s.addText(
    'Readers with dyslexia and comprehension difficulties face dense, unadapted digital text with no real-time mechanism to detect when they are struggling, provide immediate personalized explanations, or transform those weak spots into targeted practice.',
    { x: 0.95, y: 1.84, w: 11.4, h: 0.6, fontFace: FONT, fontSize: 15, bold: true, color: C.navy, lineSpacingMultiple: 1.2 }
  );

  // 4 Pain Point Cards (2x2)
  const problems = [
    {
      num: '01',
      title: 'Static, One-Size-Fits-All Reading Tools',
      desc: 'Existing screen readers and dyslexia fonts only change visual styling; they cannot detect word-level confusion or dynamically adapt support to each reader’s pace.',
      color: C.rose, bg: C.roseSoft,
    },
    {
      num: '02',
      title: 'Prohibitive Hardware Costs',
      desc: 'Research-grade infrared eye trackers (e.g., Tobii) cost hundreds to thousands of dollars, making continuous gaze-based reading support inaccessible to everyday learners.',
      color: C.amber, bg: C.amberSoft,
    },
    {
      num: '03',
      title: 'High Friction & Broken Reading Flow',
      desc: 'Manually copying words into dictionaries or chatbots interrupts comprehension, discourages readers, and loses the surrounding sentence context.',
      color: C.indigo, bg: C.indigoSoft,
    },
    {
      num: '04',
      title: 'Disconnected Practice & No Feedback Loop',
      desc: 'Struggled vocabulary and high-regression passages are forgotten after a session—missing the chance to generate targeted drills and track long-term reading improvement.',
      color: C.cyan, bg: C.cyanSoft,
    },
  ];
  problems.forEach((p, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 0.65 + col * 6.18;
    const y = 2.92 + row * 1.98;
    addCard(s, x, y, 5.85, 1.72, C.white, p.color);
    s.addShape(pptx.ShapeType.roundRect, { x: x + 0.28, y: y + 0.25, w: 0.56, h: 0.42, rectRadius: 0.06, fill: { color: p.bg }, line: { type: 'none' } });
    s.addText(p.num, { x: x + 0.28, y: y + 0.25, w: 0.56, h: 0.42, fontFace: FONT, fontSize: 13, bold: true, color: p.color, align: 'center', valign: 'middle' });
    s.addText(p.title, { x: x + 1.0, y: y + 0.27, w: 4.55, h: 0.38, fontFace: FONT, fontSize: 15, bold: true, color: C.navy });
    s.addText(p.desc, { x: x + 0.3, y: y + 0.80, w: 5.25, h: 0.78, fontFace: FONT, fontSize: 12.2, color: C.body, lineSpacingMultiple: 1.25 });
  });
}

// ============================================================================
// SLIDE 4 — OBJECTIVES OF THE PROJECT
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 4, 'Goals', 'Objectives of the Project');

  const goals = [
    {
      idx: '1', color: C.indigo,
      title: 'Accessible Webcam Eye Tracking',
      desc: 'Implement real-time binocular iris tracking using MediaPipe FaceLandmarker and ridge-regression calibration on a standard webcam, with zero external hardware.',
    },
    {
      idx: '2', color: C.cyan,
      title: 'Signal Smoothing with Kalman Filtering',
      desc: 'Eliminate jitter and saccadic noise via a 4-state 2D Kalman filter [x, y, vx, vy] running at 60 FPS for reliable fixation and regression extraction.',
    },
    {
      idx: '3', color: C.emerald,
      title: 'Personalized Reading Baseline',
      desc: 'Establish each user’s unique reading signature (PBFD, PBR, PBRS) through a 9-point calibration phase so difficulty detection adapts to individual pace.',
    },
    {
      idx: '4', color: C.amber,
      title: 'Real-Time Difficulty Detection',
      desc: 'Evaluate reading load every 2 seconds using z-score deviations weighted across fixation duration (50%), regressions (30%), and speed drop (20%).',
    },
    {
      idx: '5', color: C.rose,
      title: 'Non-Intrusive Contextual AI Assistance',
      desc: 'Trigger tiered interventions (indicator, highlight, AI overlay) powered by OpenAI/Anthropic LLMs (with offline fallback) for simplifications and definitions.',
    },
    {
      idx: '6', color: '7C3AED',
      title: 'Targeted Practice, AR & Analytics',
      desc: 'Convert detected weak spots into AI-generated passages, WebXR AR word drills with adaptive typography, and Chart.js progress dashboards.',
    },
  ];

  goals.forEach((g, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 0.65 + col * 4.12;
    const y = 1.50 + row * 2.65;
    addCard(s, x, y, 3.82, 2.34, C.white, null, C.border);
    s.addShape(pptx.ShapeType.rect, { x, y, w: 3.82, h: 0.08, fill: { color: g.color }, line: { type: 'none' } });
    s.addShape(pptx.ShapeType.ellipse, { x: x + 0.25, y: y + 0.28, w: 0.56, h: 0.56, fill: { color: g.color }, line: { type: 'none' } });
    s.addText(g.idx, { x: x + 0.25, y: y + 0.28, w: 0.56, h: 0.56, fontFace: FONT, fontSize: 16, bold: true, color: C.white, align: 'center', valign: 'middle' });
    s.addText(g.title, { x: x + 0.25, y: y + 0.98, w: 3.32, h: 0.45, fontFace: FONT, fontSize: 14.5, bold: true, color: C.navy, valign: 'top' });
    s.addText(g.desc, { x: x + 0.25, y: y + 1.46, w: 3.32, h: 0.78, fontFace: FONT, fontSize: 11.4, color: C.body, lineSpacingMultiple: 1.22, valign: 'top' });
  });
}

// ============================================================================
// SLIDE 5 — EXISTING SYSTEM AND ITS LIMITATIONS
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 5, 'Analysis', 'Existing System & Its Limitations');

  const tableRows = [
    [
      { text: 'Existing Category / Approach', options: { bold: true, color: C.white, fill: { color: C.navy } } },
      { text: 'What It Provides', options: { bold: true, color: C.white, fill: { color: C.navy } } },
      { text: 'Key Limitations', options: { bold: true, color: C.white, fill: { color: C.navy } } },
    ],
    [
      { text: 'Dyslexia Fonts & Reading Modes\n(OpenDyslexic, Reader View)', options: { bold: true, color: C.navy } },
      'Custom fonts, background tints, spacing adjustments, simplified layouts.',
      'Passive only — cannot detect when the reader is stuck, re-reading, or losing comprehension.',
    ],
    [
      { text: 'Dedicated IR Eye Trackers\n(Tobii, EyeLink Hardware)', options: { bold: true, color: C.navy } },
      'High-frequency gaze tracking used in clinical labs and accessibility rigs.',
      'Expensive hardware ($200–$20,000+), proprietary drivers, unsuitable for casual browser use.',
    ],
    [
      { text: 'Legacy Webcam Gaze Libraries\n(WebGazer.js TFHub Models)', options: { bold: true, color: C.navy } },
      'Client-side webcam tracking attempting regression-based screen mapping.',
      'Legacy TFHub model URLs return HTTP 404; noisy jitter without Kalman smoothing and weak iris accuracy.',
    ],
    [
      { text: 'Manual Dictionary / AI Chat Tools\n(Copy-Paste Extensions)', options: { bold: true, color: C.navy } },
      'Definitions or summaries when the user explicitly selects text and clicks.',
      'High cognitive friction; breaks reading flow; lacks user reading-speed profile or baseline.',
    ],
    [
      { text: 'Standalone Practice Apps\n(Static Flashcards / Drills)', options: { bold: true, color: C.navy } },
      'Pre-built vocabulary quizzes and timed reading exercises.',
      'Disconnected from real reading struggles; no live gaze feedback or immersive AR adaptation.',
    ],
  ];

  s.addTable(tableRows, {
    x: 0.65, y: 1.48, w: 12.03,
    colW: [3.2, 3.63, 5.2],
    rowH: [0.5, 0.85, 0.85, 0.85, 0.85, 0.85],
    fontFace: FONT, fontSize: 12, color: C.body,
    border: { pt: 0.6, color: C.border },
    fill: { color: C.white },
    autoPage: false, valign: 'middle',
  });

  // Summary Callout
  addCard(s, 0.65, 6.26, 12.03, 0.56, C.roseSoft, C.rose, 'FECACA');
  s.addText('Key Gap: No unified, zero-hardware browser system links real-time webcam iris tracking, personalized difficulty scoring, automatic AI intervention, and adaptive AR practice.', {
    x: 0.92, y: 6.32, w: 11.5, h: 0.44, fontFace: FONT, fontSize: 12.5, bold: true, color: '991B1B', valign: 'middle',
  });
}

// ============================================================================
// SLIDE 6 — PROPOSED SYSTEM
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 6, 'Solution', 'Proposed System: Gaze-to-Context');

  // Top Feature Strip (4 pillars)
  const feats = [
    { icon: '01', t: 'Real-Time Webcam Iris Tracking', d: 'MediaPipe FaceLandmarker (478 landmarks, iris centers #468/#473) with Ridge Regression mapping and live mirrored preview. Pointer Gaze fallback if camera is unavailable.', col: C.indigo },
    { icon: '02', t: 'Personalized Cognitive Scoring', d: '9-point calibration establishes PBFD, PBR, and PBRS. Every 2 seconds, Kalman-filtered gaze feeds z-score deviations to yield a weighted 0–100 difficulty score.', col: C.cyan },
    { icon: '03', t: 'Tiered AI Intervention Engine', d: '60+: subtle indicator · 75+: highlight difficult words · 90+: non-intrusive LLM overlay (OpenAI / Anthropic) with simplification, terms, and context clues.', col: C.emerald },
    { icon: '04', t: 'Adaptive Practice, AR & Analytics', d: 'Weak spots auto-feed targeted passages and WebXR AR surface-anchored drills (camera passthrough fallback) plus Chart.js trend, heatmap, and baseline analytics.', col: C.amber },
  ];

  feats.forEach((f, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 0.65 + col * 6.18;
    const y = 1.45 + row * 1.82;
    addCard(s, x, y, 5.85, 1.56, C.white, f.col);
    s.addText(f.icon, { x: x + 0.25, y: y + 0.18, w: 0.5, h: 0.35, fontFace: FONT, fontSize: 12, bold: true, color: f.col });
    s.addText(f.t, { x: x + 0.72, y: y + 0.16, w: 4.88, h: 0.38, fontFace: FONT, fontSize: 15, bold: true, color: C.navy });
    s.addText(f.d, { x: x + 0.28, y: y + 0.62, w: 5.3, h: 0.80, fontFace: FONT, fontSize: 12, color: C.body, lineSpacingMultiple: 1.24 });
  });

  // Comparison mini-table at bottom
  const comp = [
    [
      { text: 'Capability', options: { bold: true, color: C.white, fill: { color: C.navy } } },
      { text: 'Existing Tools', options: { bold: true, color: C.white, fill: { color: C.navy }, align: 'center' } },
      { text: 'Gaze-to-Context (Proposed)', options: { bold: true, color: C.white, fill: { color: C.indigo }, align: 'center' } },
    ],
    ['Hardware Requirement', 'IR Eye Tracker ($200+)', 'Standard Webcam (Free) + Pointer Fallback'],
    ['Noise Reduction & Calibration', 'Manual / Broken TFHub URLs', 'MediaPipe Iris + Ridge Reg. + 2D Kalman Filter'],
    ['Assistance Trigger', 'Manual copy-paste lookup', 'Automatic 2s Tiered Scoring (60 / 75 / 90)'],
    ['Practice Loop & Delivery', 'Separate static flashcards', 'Live Reader + WebXR AR + Dashboard + MV3 Ext.'],
  ];
  s.addTable(comp, {
    x: 0.65, y: 5.18, w: 12.03,
    colW: [3.2, 3.8, 5.03],
    rowH: [0.35, 0.31, 0.31, 0.31, 0.31],
    fontFace: FONT, fontSize: 11, color: C.body,
    border: { pt: 0.5, color: C.border },
    fill: { color: C.white },
    valign: 'middle',
  });
}

// ============================================================================
// SLIDE 7 — LITERATURE SURVEY / RELATED WORK
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 7, 'Background', 'Literature Survey & Related Work');

  const lit = [
    [
      { text: 'Author / System & Year', options: { bold: true, color: C.white, fill: { color: C.navy } } },
      { text: 'Core Technique / Contribution', options: { bold: true, color: C.white, fill: { color: C.navy } } },
      { text: 'Key Finding', options: { bold: true, color: C.white, fill: { color: C.navy } } },
      { text: 'Relevance / Gap Addressed', options: { bold: true, color: C.white, fill: { color: C.navy } } },
    ],
    [
      { text: 'Rayner, K. (1998)\nPsychological Bulletin', options: { bold: true, color: C.navy } },
      'Eye-movement metrics in reading (fixations, saccades, regressions).',
      'Typical fixations last 200–250ms; difficulty elevates duration and regression rate.',
      'Basis for our PBFD, PBR, and PBRS baseline metrics & 50/30/20 weights.',
    ],
    [
      { text: 'Rello & Baeza-Yates\n(2013–2016)', options: { bold: true, color: C.navy } },
      'Empirical studies on dyslexia-friendly typography and spacing.',
      'Sans-serif, wider spacing, and muted backgrounds reduce fixation time.',
      'Guides our Settings preset and adaptive AR word typography.',
    ],
    [
      { text: 'Papoutsaki et al. (2016)\nWebGazer.js (IJCAI)', options: { bold: true, color: C.navy } },
      'In-browser webcam gaze via self-calibrating ridge regression.',
      'Proved consumer webcams can support lightweight web UX research.',
      'Legacy TFHub models broke (404); replaced by MediaPipe FaceLandmarker.',
    ],
    [
      { text: 'Lugaresi et al. (2019)\nGoogle MediaPipe', options: { bold: true, color: C.navy } },
      'Real-time 478-landmark FaceMesh & Iris detection in WebAssembly/GPU.',
      'Robust, low-latency iris center estimation under standard lighting.',
      'Core engine of our zero-hardware browser EyeTracker module.',
    ],
    [
      { text: 'Kalman, R. E. (1960)\nLinear Filtering Theory', options: { bold: true, color: C.navy } },
      'Recursive state estimator for noisy position/velocity measurements.',
      'Smooths sensor jitter while preserving true saccadic transitions.',
      'Implemented as 4-state [x, y, vx, vy] Joseph-form filter.',
    ],
    [
      { text: 'Vygotsky (1978) & LLM\nAssistive Tutoring (2023+)', options: { bold: true, color: C.navy } },
      'Zone of Proximal Development (ZPD) + contextual LLM scaffolding.',
      'Adaptive, just-in-time hints improve retention over passive reading.',
      'Drives automated simplification, definitions, and AR drill adaptation.',
    ],
  ];

  s.addTable(lit, {
    x: 0.65, y: 1.44, w: 12.03,
    colW: [2.5, 3.25, 3.15, 3.13],
    rowH: [0.46, 0.78, 0.78, 0.78, 0.78, 0.78, 0.78],
    fontFace: FONT, fontSize: 10.7, color: C.body,
    border: { pt: 0.5, color: C.border },
    fill: { color: C.white },
    valign: 'middle',
  });

  s.addText('Research Takeaway: Gaze-to-Context synthesizes classical eye-movement psychology, optimal signal filtering, modern MediaPipe computer vision, and LLM pedagogy into a single open browser architecture.', {
    x: 0.65, y: 6.66, w: 12.03, h: 0.3, fontFace: FONT, fontSize: 10.8, italic: true, color: C.indigo,
  });
}

// ============================================================================
// SLIDE 8 — SYSTEM ARCHITECTURE / BLOCK DIAGRAM
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 8, 'Design', 'System Architecture & Block Diagram');

  // Helper for architecture boxes
  const archBox = (x, y, w, h, title, sub, fill, stroke, titleCol = C.navy) => {
    s.addShape(pptx.ShapeType.roundRect, {
      x, y, w, h, rectRadius: 0.08,
      fill: { color: fill }, line: { color: stroke, width: 1.2 },
    });
    s.addText(title, {
      x: x + 0.1, y: y + 0.12, w: w - 0.2, h: 0.34,
      fontFace: FONT, fontSize: 11.5, bold: true, color: titleCol, align: 'center', valign: 'middle',
    });
    if (sub) {
      s.addText(sub, {
        x: x + 0.12, y: y + 0.44, w: w - 0.24, h: h - 0.52,
        fontFace: FONT, fontSize: 9.2, color: C.body, align: 'center', valign: 'top', lineSpacingMultiple: 1.18,
      });
    }
  };

  const arrow = (x, y, w, h, dir = 'right', col = C.indigo) => {
    const type = dir === 'right' ? pptx.ShapeType.rightArrow : dir === 'down' ? pptx.ShapeType.downArrow : pptx.ShapeType.upArrow;
    s.addShape(type, { x, y, w, h, fill: { color: col }, line: { type: 'none' } });
  };

  // Layer 1: Client / Browser Layer Container
  s.addShape(pptx.ShapeType.roundRect, { x: 0.55, y: 1.38, w: 12.23, h: 2.38, rectRadius: 0.1, fill: { color: C.indigoSoft }, line: { color: 'C7D2FE', width: 1, dashType: 'dash' } });
  s.addText('CLIENT LAYER  —  Chrome MV3 Extension & Web App (Port 3000)', { x: 0.78, y: 1.46, w: 9, h: 0.28, fontFace: FONT, fontSize: 9.5, bold: true, color: C.indigo, charSpacing: 1 });

  archBox(0.80, 1.88, 2.15, 1.6, 'Webcam & Iris\nTracker', 'MediaPipe FaceLandmarker\n478 pts · Iris #468/#473\nRidge Reg. Calibration\n(Pointer fallback)', C.white, C.indigo, C.indigo);
  arrow(3.02, 2.52, 0.28, 0.28, 'right', C.indigo);
  archBox(3.38, 1.88, 2.15, 1.6, 'Live Reader &\nSide Panel', '60 FPS gaze loop\n9-pt baseline capture\nInline highlight & tier\nAI overlay + HUD', C.white, C.indigo, C.indigo);
  arrow(5.60, 2.52, 0.28, 0.28, 'right', C.indigo);
  archBox(5.96, 1.88, 2.1, 1.6, 'Progress\nDashboard', 'Chart.js WPM trend\nDifficulty distribution\nReading heatmap\nBaseline & history', C.white, C.cyan, C.cyan);
  archBox(8.26, 1.88, 2.05, 1.6, 'Practice &\nWebXR AR', 'Targeted passages\nWebXR hit-testing\nCamera passthrough\nAdaptive typography', C.white, C.emerald, C.emerald);
  archBox(10.50, 1.88, 2.05, 1.6, 'Settings &\nMV3 Extension', 'Dyslexia presets\nFont / spacing / color\nPopup & side panel\nContent script inject', C.white, C.amber, C.amber);

  // Bidirectional Arrows between Client & Backend
  arrow(2.75, 3.84, 0.3, 0.34, 'down', C.indigo);
  arrow(6.50, 3.84, 0.3, 0.34, 'down', C.cyan);
  arrow(9.20, 3.84, 0.3, 0.34, 'up', C.emerald);
  s.addText('REST JSON API  (/api/*)  —  Gaze batches · Calibration · Difficulty · AI Assistance · Practice · Analytics', {
    x: 2.3, y: 3.86, w: 8.6, h: 0.28, fontFace: FONT, fontSize: 9.2, bold: true, color: C.muted, align: 'center',
  });

  // Layer 2: Backend Layer Container
  s.addShape(pptx.ShapeType.roundRect, { x: 0.55, y: 4.26, w: 12.23, h: 2.52, rectRadius: 0.1, fill: { color: 'F1F5F9' }, line: { color: 'CBD5E1', width: 1, dashType: 'dash' } });
  s.addText('BACKEND LAYER  —  Node.js + Express ESM Server (server.js)', { x: 0.78, y: 4.35, w: 9, h: 0.28, fontFace: FONT, fontSize: 9.5, bold: true, color: C.navy, charSpacing: 1 });

  archBox(0.80, 4.76, 2.25, 1.75, 'Kalman Filter\n(kalmanFilter.js)', '4-state [x, y, vx, vy]\nJoseph-form update\nNoise estimation\nSmooth 60Hz gaze', C.white, C.navy, C.navy);
  arrow(3.12, 5.48, 0.28, 0.28, 'right', C.navy);
  archBox(3.48, 4.76, 2.50, 1.75, 'Algorithm Engine\n(algorithmEngine.js)', 'Baseline: PBFD/PBR/PBRS\nZ-score deviations\nScore = 50%F+30%R+20%S\nTiers: 60 / 75 / 90', C.white, C.navy, C.navy);
  arrow(6.05, 5.48, 0.28, 0.28, 'right', C.navy);
  archBox(6.41, 4.76, 2.72, 1.75, 'LLM Service\n(llmService.js)', 'OpenAI / Anthropic API\nContext-aware prompt\nSimplification & terms\nPractice + AR word gen\nGraceful local fallback', C.white, C.indigo, C.indigo);
  arrow(9.20, 5.48, 0.28, 0.28, 'right', C.navy);
  archBox(9.56, 4.76, 2.98, 1.75, 'Data Manager\n(dataManager.js)', 'JSON store persistence\n(optional Firestore flag)\nBaselines & sessions\nWeak-spot aggregation\nHeatmap & export/reset', C.white, C.emerald, C.emerald);
}

// ============================================================================
// SLIDE 9 — METHODOLOGY AND IMPLEMENTATION
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 9, 'Process', 'Methodology & Implementation');

  // 4-Step Horizontal Pipeline
  const steps = [
    { n: 'PHASE 1', t: '9-Point Calibration', d: 'Captures iris features per target dot; fits Ridge Regression (λ=0.08) and computes PBFD, PBR & PBRS.', c: C.indigo },
    { n: 'PHASE 2', t: '60 FPS Filtering', d: 'Smooths raw gaze stream via 4-state Kalman filter; extracts fixations (>100ms) & regressions (>30px).', c: C.cyan },
    { n: 'PHASE 3', t: '2s Difficulty Scoring', d: 'Computes z-score deviations vs. baseline; maps weighted sum into a 0–100 cognitive difficulty score.', c: C.amber },
    { n: 'PHASE 4', t: 'Intervention & Loop', d: 'Triggers UI tier (60/75/90), serves LLM help, logs weak spots, and generates adaptive AR drills.', c: C.emerald },
  ];
  steps.forEach((st, i) => {
    const x = 0.65 + i * 3.06;
    s.addShape(pptx.ShapeType.roundRect, { x, y: 1.44, w: 2.78, h: 1.72, rectRadius: 0.08, fill: { color: C.white }, line: { color: st.c, width: 1.2 } });
    s.addShape(pptx.ShapeType.rect, { x, y: 1.44, w: 2.78, h: 0.34, fill: { color: st.c }, line: { type: 'none' } });
    s.addText(st.n, { x, y: 1.44, w: 2.78, h: 0.34, fontFace: FONT, fontSize: 10, bold: true, color: C.white, align: 'center', valign: 'middle', charSpacing: 1.2 });
    s.addText(st.t, { x: x + 0.14, y: 1.86, w: 2.5, h: 0.36, fontFace: FONT, fontSize: 13.5, bold: true, color: C.navy, align: 'center' });
    s.addText(st.d, { x: x + 0.15, y: 2.22, w: 2.48, h: 0.85, fontFace: FONT, fontSize: 10.6, color: C.body, align: 'center', lineSpacingMultiple: 1.2 });
    if (i < 3) {
      s.addShape(pptx.ShapeType.rightArrow, { x: x + 2.82, y: 2.15, w: 0.2, h: 0.24, fill: { color: C.muted }, line: { type: 'none' } });
    }
  });

  // Left: Native Donut Chart — Difficulty Score Weights
  addCard(s, 0.65, 3.48, 5.1, 3.30, C.white, null, C.border);
  s.addText('WEIGHTED DIFFICULTY SCORE MODEL', { x: 0.90, y: 3.64, w: 4.6, h: 0.28, fontFace: FONT, fontSize: 10.5, bold: true, color: C.indigo, charSpacing: 1.1 });
  s.addChart(pptx.ChartType.doughnut, [
    {
      name: 'Score Weights',
      labels: ['Fixation Duration (50%)', 'Regression Rate (30%)', 'Speed Drop (20%)'],
      values: [50, 30, 20],
    },
  ], {
    x: 0.85, y: 3.98, w: 4.7, h: 2.25,
    holeSize: 52,
    showLegend: true, legendPos: 'r', legendFontSize: 10,
    chartColors: [C.indigo, C.cyan, C.amber],
    showValue: false, showPercent: true, dataLabelColor: C.white, dataLabelFontSize: 10,
  });
  s.addText('Score = min(100, (0.5|zF| + 0.3|zR| + 0.2|zS|) × 20)', {
    x: 0.85, y: 6.32, w: 4.7, h: 0.32, fontFace: 'Courier New', fontSize: 10.2, bold: true, color: C.navy, align: 'center',
  });

  // Right: Intervention Tiers & Key Algorithms Card
  addCard(s, 6.03, 3.48, 6.65, 3.30, C.white, C.indigo);
  s.addText('TIERED INTERVENTION THRESHOLDS & ALGORITHMS', { x: 6.33, y: 3.64, w: 6.1, h: 0.28, fontFace: FONT, fontSize: 10.5, bold: true, color: C.indigo, charSpacing: 1.1 });

  const tiers = [
    [
      { text: 'Score Range', options: { bold: true, color: C.white, fill: { color: C.navy } } },
      { text: 'Level', options: { bold: true, color: C.white, fill: { color: C.navy } } },
      { text: 'System Action', options: { bold: true, color: C.white, fill: { color: C.navy } } },
    ],
    ['0 – 59', 'Normal', 'Passive monitoring; smooth reading flow preserved.'],
    ['60 – 74', 'Moderate', 'Subtle corner indicator monitors rising reading load.'],
    ['75 – 89', 'High', 'Highlights complex words (>8 chars) inline for focus.'],
    ['90 – 100', 'Critical', 'Opens AI overlay with simplification, terms & clues.'],
  ];
  s.addTable(tiers, {
    x: 6.33, y: 4.00, w: 6.05, colW: [1.3, 1.15, 3.6],
    rowH: [0.38, 0.44, 0.44, 0.44, 0.44],
    fontFace: FONT, fontSize: 10.8, color: C.body,
    border: { pt: 0.5, color: C.border },
    fill: { color: C.white },
    valign: 'middle',
  });

  s.addText('Calibration Model:  Regularized Ridge Regression (L2, λ = 0.08) maps normalized left/right iris & nose-tip features → (screenX, screenY), persisted locally with ±px error readout.', {
    x: 6.33, y: 6.24, w: 6.05, h: 0.46, fontFace: FONT, fontSize: 10.3, color: C.muted, lineSpacingMultiple: 1.18,
  });
}

// ============================================================================
// SLIDE 10 — TECHNOLOGIES, TOOLS & PROGRAMMING LANGUAGES USED
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 10, 'Tech Stack', 'Technologies, Tools & Programming Languages');

  const stack = [
    [
      { text: 'Layer / Domain', options: { bold: true, color: C.white, fill: { color: C.navy } } },
      { text: 'Technologies & Libraries', options: { bold: true, color: C.white, fill: { color: C.navy } } },
      { text: 'Purpose in Gaze-to-Context', options: { bold: true, color: C.white, fill: { color: C.navy } } },
    ],
    [
      { text: 'Languages', options: { bold: true, color: C.indigo } },
      'JavaScript (ES2022 Modules), HTML5, CSS3',
      'Full-stack frontend, MV3 extension scripts, Node.js server & math engines.',
    ],
    [
      { text: 'Eye Tracking & CV', options: { bold: true, color: C.indigo } },
      'MediaPipe FaceLandmarker (@mediapipe/tasks-vision 0.10.18), WASM / WebGL',
      '478 3D facial landmarks + binocular iris tracking directly in browser with GPU/CPU fallback.',
    ],
    [
      { text: 'Signal Processing', options: { bold: true, color: C.indigo } },
      'Custom 2D Kalman Filter & Ridge Regression (Pure JS)',
      'Real-time jitter reduction [x, y, vx, vy] and personalized screen-coordinate mapping.',
    ],
    [
      { text: 'Backend & API', options: { bold: true, color: C.indigo } },
      'Node.js 22, Express 4.21, CORS, Dotenv',
      'RESTful /api/* routes, calibration/scoring services & static web hosting on port 3000.',
    ],
    [
      { text: 'AI / LLM Layer', options: { bold: true, color: C.indigo } },
      'OpenAI GPT-4 / Anthropic Claude APIs + Local Fallback',
      'Contextual simplification, term definitions, practice passages & adaptive AR words.',
    ],
    [
      { text: 'AR & Visualization', options: { bold: true, color: C.indigo } },
      'WebXR Device API (Hit-Testing), Chart.js (UMD Local)',
      'Surface-anchored AR drills (camera passthrough fallback) & dashboard analytics charts.',
    ],
    [
      { text: 'Extension & Storage', options: { bold: true, color: C.indigo } },
      'Chrome Manifest V3, chrome.storage API (Web Shim), JSON / Optional Firestore',
      'Cross-page extension popup/side panel, settings sync & reading session persistence.',
    ],
    [
      { text: 'Dev & Build Tools', options: { bold: true, color: C.indigo } },
      'VS Code, Git / GitHub, npm, node --check',
      'Version control, syntax linting, local hosting, and Chrome unpacked extension testing.',
    ],
  ];

  s.addTable(stack, {
    x: 0.65, y: 1.44, w: 12.03,
    colW: [2.45, 4.35, 5.23],
    rowH: [0.46, 0.58, 0.64, 0.62, 0.60, 0.60, 0.60, 0.64, 0.58],
    fontFace: FONT, fontSize: 11.2, color: C.body,
    border: { pt: 0.5, color: C.border },
    fill: { color: C.white },
    valign: 'middle',
  });
}

// ============================================================================
// SLIDE 11 — RESULTS, SCREENSHOTS AND OUTPUT (REAL LIVE SCREENS + API LOG)
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 11, 'Evaluation', 'Results, Screenshots & Output (1/2)');

  // Real Screenshot 1: Live Reader + AI Overlay
  addCard(s, 0.65, 1.38, 5.88, 3.66, C.white, null, C.border);
  s.addImage({ path: SS_READER, x: 0.77, y: 1.48, w: 5.64, h: 3.18 });
  s.addText('Actual Output — Live Reader (Difficulty 100/100 + AI Intervention Overlay)', {
    x: 0.77, y: 4.70, w: 5.64, h: 0.28, fontFace: FONT, fontSize: 9.5, bold: true, color: C.navy, align: 'center',
  });

  // Real Screenshot 2: Progress Dashboard Overview
  addCard(s, 6.80, 1.38, 5.88, 3.66, C.white, null, C.border);
  s.addImage({ path: SS_DASH, x: 6.92, y: 1.48, w: 5.64, h: 3.18 });
  s.addText('Actual Output — Reading Dashboard (KPIs, Baseline, WPM Trend & Donut)', {
    x: 6.92, y: 4.70, w: 5.64, h: 0.28, fontFace: FONT, fontSize: 9.5, bold: true, color: C.navy, align: 'center',
  });

  // Bottom: Verified End-to-End Test Outputs
  s.addText('VERIFIED SYSTEM TEST OUTPUT (LIVE EXPRESS BACKEND + WEB PAGES)', {
    x: 0.65, y: 5.18, w: 9, h: 0.26, fontFace: FONT, fontSize: 9.8, bold: true, color: C.indigo, charSpacing: 1.1,
  });

  const results = [
    [
      { text: 'Module / Endpoint', options: { bold: true, color: C.white, fill: { color: C.navy } } },
      { text: 'Status', options: { bold: true, color: C.white, fill: { color: C.navy }, align: 'center' } },
      { text: 'Sample Verified Output', options: { bold: true, color: C.white, fill: { color: C.navy } } },
      { text: 'Module / Endpoint', options: { bold: true, color: C.white, fill: { color: C.navy } } },
      { text: 'Status', options: { bold: true, color: C.white, fill: { color: C.navy }, align: 'center' } },
      { text: 'Sample Verified Output', options: { bold: true, color: C.white, fill: { color: C.navy } } },
    ],
    ['/api/health', '200 OK', 'Healthy · live-llm mode active', '/api/llm/assistance', '200 OK', 'Key term + simplification returned'],
    ['/api/calibration/calibrate', '200 OK', 'Baseline PBFD = 324 ms computed', '/api/practice/generate', '200 OK', '3 targeted passages, 16 AR words'],
    ['/api/algorithm/difficulty', '200 OK', 'Score = 100 · Critical intervention', 'All 7 Pages + EyeTracker', '200 OK', 'Syntax check & DOM ID audit clean'],
  ];
  s.addTable(results, {
    x: 0.65, y: 5.46, w: 12.03,
    colW: [2.25, 0.85, 2.91, 2.25, 0.85, 2.92],
    rowH: [0.34, 0.34, 0.34, 0.34],
    fontFace: FONT, fontSize: 9.8, color: C.body,
    border: { pt: 0.5, color: C.border },
    fill: { color: C.white },
    valign: 'middle',
  });
}

// ============================================================================
// SLIDE 12 — RESULTS, SCREENSHOTS AND OUTPUT (2/2 — 4 WORKING MODULES)
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 12, 'Evaluation', 'Results, Screenshots & Output (2/2)');

  const shots = [
    { path: SS_AR, label: 'AR AI Practice Mode — Adaptive Weak-Spot Word Drill (Overlay Fallback)', x: 0.65, y: 1.38 },
    { path: SS_HEAT, label: 'Reading Data — Reading Speed Heatmap & Session History', x: 6.80, y: 1.38 },
    { path: SS_PRACTICE, label: 'Practice Mode — Personalized Weak-Spot Reading Passages', x: 0.65, y: 4.24 },
    { path: SS_SETTINGS, label: 'Settings — Dyslexia-Friendly Preset, Fonts, Spacing & Colors', x: 6.80, y: 4.24 },
  ];

  shots.forEach((sh) => {
    addCard(s, sh.x, sh.y, 5.88, 2.66, C.white, null, C.border);
    s.addImage({ path: sh.path, x: sh.x + 0.14, y: sh.y + 0.09, w: 5.60, h: 2.22, sizing: { type: 'contain', w: 5.60, h: 2.22 } });
    s.addText(sh.label, {
      x: sh.x + 0.12, y: sh.y + 2.34, w: 5.64, h: 0.26, fontFace: FONT, fontSize: 9.2, bold: true, color: C.navy, align: 'center',
    });
  });
}

// ============================================================================
// SLIDE 13 — ADVANTAGES AND APPLICATIONS
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 13, 'Impact', 'Advantages & Applications');

  // Advantages Column
  addCard(s, 0.65, 1.46, 5.8, 5.28, C.white, C.emerald);
  s.addText('KEY ADVANTAGES', { x: 0.96, y: 1.68, w: 5.2, h: 0.3, fontFace: FONT, fontSize: 11.5, bold: true, color: C.emerald, charSpacing: 1.2 });
  addBulletList(s, [
    { lead: 'Zero Extra Hardware', text: 'Runs with any standard laptop or desktop webcam—no costly infrared trackers required.' },
    { lead: 'Truly Personalized', text: 'Calibrates to every reader’s own baseline (PBFD, PBR, PBRS) instead of static global rules.' },
    { lead: 'Non-Intrusive & Frictionless', text: 'Intervenes automatically only when struggle crosses threshold; preserves uninterrupted flow.' },
    { lead: 'Privacy-First Design', text: 'Video frames are processed locally inside the browser via WASM; raw video is never uploaded.' },
    { lead: 'Dual Deployment', text: 'Works identically as a standalone web app and a Chrome MV3 extension across webpages.' },
    { lead: 'Resilient Fallbacks', text: 'Pointer Gaze fallback when camera is blocked; offline heuristic help when LLM keys are absent.' },
    { lead: 'Modular & No Duplicates', text: 'Single canonical Dashboard, Live Reader, Settings, Practice, and AR workflow.' },
  ], 0.92, 2.12, 5.25, 4.45, 12.2, C.body, 9);

  // Applications Column
  addCard(s, 6.88, 1.46, 5.8, 5.28, C.white, C.indigo);
  s.addText('REAL-WORLD APPLICATIONS', { x: 7.18, y: 1.68, w: 5.2, h: 0.3, fontFace: FONT, fontSize: 11.5, bold: true, color: C.indigo, charSpacing: 1.2 });

  const apps = [
    { t: 'K–12 & Special Education', d: 'Helps students with dyslexia decode complex passages while giving educators real reading-speed insights.', c: C.indigo },
    { t: 'Higher Education & Research', d: 'Supports dense textbook and journal reading via inline term definitions and simplification.', c: C.cyan },
    { t: 'Language Learning (ESL/EFL)', d: 'Detects unfamiliar vocabulary fixations automatically and turns them into spaced AR practice drills.', c: C.emerald },
    { t: 'Corporate & Technical Reading', d: 'Assists professionals navigating legal, medical, or software documentation faster with less fatigue.', c: C.amber },
    { t: 'Tele-Therapy & Accessibility Labs', d: 'Low-cost home complement to reading specialists for continuous longitudinal progress tracking.', c: '7C3AED' },
  ];
  apps.forEach((a, i) => {
    const ay = 2.14 + i * 0.88;
    s.addShape(pptx.ShapeType.roundRect, { x: 7.18, y: ay, w: 5.22, h: 0.74, rectRadius: 0.06, fill: { color: C.bg }, line: { color: C.border, width: 0.6 } });
    s.addShape(pptx.ShapeType.rect, { x: 7.18, y: ay + 0.1, w: 0.06, h: 0.54, fill: { color: a.c }, line: { type: 'none' } });
    s.addText(a.t, { x: 7.38, y: ay + 0.08, w: 4.9, h: 0.28, fontFace: FONT, fontSize: 12.6, bold: true, color: C.navy });
    s.addText(a.d, { x: 7.38, y: ay + 0.35, w: 4.9, h: 0.34, fontFace: FONT, fontSize: 10.6, color: C.muted, lineSpacingMultiple: 1.15 });
  });
}

// ============================================================================
// SLIDE 14 — CONCLUSION AND FUTURE SCOPE
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 14, 'Wrap-Up', 'Conclusion & Future Scope');

  // Conclusion Panel
  addCard(s, 0.65, 1.48, 5.75, 4.95, C.white, C.indigo);
  s.addText('CONCLUSION', { x: 0.96, y: 1.72, w: 5.1, h: 0.3, fontFace: FONT, fontSize: 11.5, bold: true, color: C.indigo, charSpacing: 1.2 });
  s.addText(
    'Gaze-to-Context demonstrates that real-time, personalized reading assistance does not require expensive eye-tracking rigs or disruptive manual lookups.\n\n' +
    'By replacing broken legacy TFHub models with MediaPipe FaceLandmarker iris tracking, smoothing gaze through a 2D Kalman filter, and combining statistical baseline scoring with contextual LLM assistance, the platform delivers a cohesive end-to-end learning loop.\n\n' +
    'Every detected struggle immediately feeds analytics, targeted practice passages, and immersive WebXR AR drills—turning reading friction into measurable progress.',
    { x: 0.96, y: 2.14, w: 5.1, h: 3.3, fontFace: FONT, fontSize: 13.2, color: C.body, lineSpacingMultiple: 1.32, valign: 'top' }
  );
  s.addShape(pptx.ShapeType.roundRect, { x: 0.96, y: 5.62, w: 5.1, h: 0.56, rectRadius: 0.06, fill: { color: C.indigoSoft }, line: { color: 'C7D2FE', width: 0.8 } });
  s.addText('Outcome: Accessible, privacy-preserving, full-stack assistive reading platform.', {
    x: 1.08, y: 5.66, w: 4.86, h: 0.48, fontFace: FONT, fontSize: 11.3, bold: true, color: C.indigoDark, valign: 'middle', align: 'center',
  });

  // Future Scope Panel
  addCard(s, 6.75, 1.48, 5.93, 4.95, C.white, C.cyan);
  s.addText('FUTURE SCOPE', { x: 7.06, y: 1.72, w: 5.3, h: 0.3, fontFace: FONT, fontSize: 11.5, bold: true, color: C.cyan, charSpacing: 1.2 });

  const future = [
    { t: 'Mobile & Tablet Native Support', d: 'Extend front-camera iris tracking and AR reading drills to iOS/Android PWAs and native apps.' },
    { t: 'Multi-Language & Voice Read-Aloud', d: 'Integrate multilingual LLM explanations, syllable breakdown, and neural text-to-speech playback.' },
    { t: 'Adaptive Neural Gaze Calibration', d: 'Replace linear ridge mapping with lightweight on-device ML models resilient to head pose shifts.' },
    { t: 'Educator & Parent Dashboards', d: 'Cloud-synced multi-user roles (Firestore/Auth) with weekly progress reports and IEP tracking.' },
    { t: 'Clinical User Studies', d: 'Conduct controlled reading-comprehension trials with dyslexic cohorts to validate WPM and retention gains.' },
  ];
  future.forEach((f, i) => {
    const fy = 2.16 + i * 0.82;
    s.addShape(pptx.ShapeType.ellipse, { x: 7.06, y: fy + 0.06, w: 0.38, h: 0.38, fill: { color: C.cyanSoft }, line: { color: C.cyan, width: 0.8 } });
    s.addText(`${i + 1}`, { x: 7.06, y: fy + 0.06, w: 0.38, h: 0.38, fontFace: FONT, fontSize: 11, bold: true, color: C.cyan, align: 'center', valign: 'middle' });
    s.addText(f.t, { x: 7.58, y: fy, w: 4.82, h: 0.28, fontFace: FONT, fontSize: 12.6, bold: true, color: C.navy });
    s.addText(f.d, { x: 7.58, y: fy + 0.28, w: 4.82, h: 0.42, fontFace: FONT, fontSize: 10.7, color: C.muted, lineSpacingMultiple: 1.16 });
  });
}

// ============================================================================
// SLIDE 15 — REFERENCES
// ============================================================================
{
  const s = pptx.addSlide();
  addChrome(s, 15, 'Citations', 'References');

  const refs = [
    '[1]  K. Rayner, “Eye movements in reading and information processing: 20 years of research,” Psychological Bulletin, vol. 124, no. 3, pp. 372–422, 1998.',
    '[2]  A. Papoutsaki, P. Sangkloy, J. Laskey, N. Daskalova, J. Huang, and J. Hays, “WebGazer: Scalable webcam eye tracking using user interactions,” in Proc. IJCAI, 2016, pp. 3839–3845.',
    '[3]  C. Lugaresi et al., “MediaPipe: A framework for building perception pipelines,” arXiv:1906.08172, Google Research, 2019.',
    '[4]  Google AI Edge, “MediaPipe Face Landmarker & Iris Tracking Guide (@mediapipe/tasks-vision),” Google Developers Documentation, 2024.',
    '[5]  R. E. Kalman, “A new approach to linear filtering and prediction problems,” Journal of Basic Engineering, vol. 82, no. 1, pp. 35–45, 1960.',
    '[6]  L. Rello and R. Baeza-Yates, “Good fonts for dyslexia,” in Proc. 15th Int. ACM SIGACCESS Conf. Computers and Accessibility (ASSETS), 2013.',
    '[7]  L. Rello and R. Baeza-Yates, “How to present more readable text for people with dyslexia,” Universal Access in the Information Society, vol. 16, pp. 29–49, 2017.',
    '[8]  L. S. Vygotsky, Mind in Society: The Development of Higher Psychological Processes. Cambridge, MA: Harvard University Press, 1978.',
    '[9]  W3C Immersive Web Working Group, “WebXR Device API & Hit Test Module,” W3C Candidate Recommendation.',
    '[10]  Chrome Developers, “Manifest V3 Extension Architecture & Side Panel API,” Google Chrome Documentation.',
    '[11]  OpenAI & Anthropic API Documentation, “Large Language Models for Structured Text Simplification and Educational Scaffolding.”',
    '[12]  Gaze-to-Context Project Repository, Node.js/Express Backend & Chrome Extension Source Code, GitHub.',
  ];

  addCard(s, 0.65, 1.42, 12.03, 5.10, C.white, C.indigo);
  s.addText(
    refs.map((r) => ({ text: r + '\n', options: { fontFace: FONT, fontSize: 11.4, color: C.body, spaceAfter: 8 } })),
    { x: 0.98, y: 1.66, w: 11.4, h: 4.65, valign: 'top', lineSpacingMultiple: 1.18 }
  );

  // Thank You footer strip
  s.addShape(pptx.ShapeType.roundRect, { x: 0.65, y: 6.62, w: 12.03, h: 0.34, rectRadius: 0.05, fill: { color: C.navy }, line: { type: 'none' } });
  s.addText('THANK YOU  —  QUESTIONS & DISCUSSION', {
    x: 0.65, y: 6.62, w: 12.03, h: 0.34, fontFace: FONT, fontSize: 10.5, bold: true, color: C.cyan, align: 'center', valign: 'middle', charSpacing: 2,
  });
}

await pptx.writeFile({ fileName: OUT_FILE });
const stat = fs.statSync(OUT_FILE);
console.log(`PPTX_GENERATED ${OUT_FILE} (${Math.round(stat.size / 1024)} KB, ${TOTAL_SLIDES} slides)`);
