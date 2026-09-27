// Gaze-to-Context — True WebXR AR renderer for the AI practice mode
//
// Places practice words on real-world surfaces inside an immersive-ar
// session using WebXR hit-testing, rendered with a small custom WebGL
// renderer (no external 3D library, so it works under the extension CSP).
//
//  - Words are world-anchored: they stay fixed in the room as the head moves
//  - Each new word re-anchors where the user is currently pointing
//  - The word card is billboarded to face the reader
//  - getGazeRect() projects the anchored card back to screen space so the
//    shared eye-tracking dwell logic works unchanged
//  - When WebXR (immersive-ar) is unavailable the caller falls back to the
//    camera-passthrough DOM overlay

(function () {
  'use strict';

  const METERS_PER_PX = 0.00125;  // word texture px → world meters
  const CARD_PAD_PX = 46;         // frame padding around the word texture
  const CARD_TEX_SIZE = 512;      // frame texture resolution
  const PLACE_AFTER_FRAMES = 4;   // frames to wait for a real hit before fallback
  const DEFAULT_ACCENT = '#667eea';
  const FEEDBACK_ACCENT = { ok: '#4caf50', struggle: '#f44336' };

  // =====================================================
  // Minimal column-major mat4 helpers (WebGL layout)
  // =====================================================
  function mat4Multiply(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        o[c * 4 + r] =
          a[r] * b[c * 4] +
          a[4 + r] * b[c * 4 + 1] +
          a[8 + r] * b[c * 4 + 2] +
          a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }

  function translate(x, y, z) {
    return new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      x, y, z, 1,
    ]);
  }

  function scale(x, y, z) {
    return new Float32Array([
      x, 0, 0, 0,
      0, y, 0, 0,
      0, 0, z, 0,
      0, 0, 0, 1,
    ]);
  }

  function rotationZ(rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return new Float32Array([
      c, s, 0, 0,
      -s, c, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]);
  }

  // Basis with columns [right, up, forward] — card plane spans right/up,
  // its normal (forward) points at the reader.
  function basisMatrix(right, up, fwd) {
    return new Float32Array([
      right[0], right[1], right[2], 0,
      up[0], up[1], up[2], 0,
      fwd[0], fwd[1], fwd[2], 0,
      0, 0, 0, 1,
    ]);
  }

  function cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }

  function normalizeXZ(v) {
    const len = Math.hypot(v[0], v[2]);
    if (len < 1e-5) return null;
    return [v[0] / len, 0, v[2] / len];
  }

  // Rotate a vector by quaternion [x, y, z, w]
  function quatRotate(q, v) {
    const x = q[0]; const y = q[1]; const z = q[2]; const w = q[3];
    const tx = 2 * (y * v[2] - z * v[1]);
    const ty = 2 * (z * v[0] - x * v[2]);
    const tz = 2 * (x * v[1] - y * v[0]);
    return [
      v[0] + w * tx + (y * tz - z * ty),
      v[1] + w * ty + (z * tx - x * tz),
      v[2] + w * tz + (x * ty - y * tx),
    ];
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  // =====================================================
  // Word card textures (canvas 2D → GL textures)
  // =====================================================
  function buildTextCanvas(spec) {
    const fontPx = Math.max(16, Math.round(spec.size || 56));
    const family = String(spec.fontFamily || 'Arial').replace(/["\\]/g, '');
    const spacing = Math.max(0, Math.round(spec.letterSpacing || 0));
    const font = `700 ${fontPx}px "${family}", sans-serif`;
    const text = String(spec.text || '');

    const measureCtx = buildTextCanvas._measure ||
      (buildTextCanvas._measure = document.createElement('canvas').getContext('2d'));
    measureCtx.font = font;
    if ('letterSpacing' in measureCtx) measureCtx.letterSpacing = `${spacing}px`;
    const w = Math.ceil(measureCtx.measureText(text).width) + 20;
    const h = Math.ceil(fontPx * 1.5) + 12;

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(16, w);
    canvas.height = Math.max(16, h);
    const ctx = canvas.getContext('2d');
    ctx.font = font;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = spec.color || '#ffffff';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    ctx.shadowBlur = 12;
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);
    return canvas;
  }

  function buildCardCanvas(accent) {
    const size = CARD_TEX_SIZE;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const inset = 8;
    const radius = Math.round(size * 0.09);

    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(inset, inset, size - inset * 2, size - inset * 2, radius);
    } else {
      ctx.rect(inset, inset, size - inset * 2, size - inset * 2);
    }
    ctx.fillStyle = 'rgba(8, 12, 26, 0.58)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.stroke();

    // Glowing corner brackets (matches the holographic frame style)
    const arm = Math.round(size * 0.15);
    const o = 22;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const corners = [
      [o, o, 1, 1],
      [size - o, o, -1, 1],
      [o, size - o, 1, -1],
      [size - o, size - o, -1, -1],
    ];
    corners.forEach(([x, y, sx, sy]) => {
      ctx.beginPath();
      ctx.moveTo(x + sx * arm, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + sy * arm);
      ctx.stroke();
    });
    return canvas;
  }

  // =====================================================
  // Renderer state
  // =====================================================
  const state = {
    session: null,
    mode: null,           // 'immersive-ar' | 'immersive-vr' (active session)
    preferredMode: null,  // best mode detected by isSupported()
    gl: null,
    glCanvas: null,
    layer: null,
    refSpace: null,
    hitSource: null,
    onEnd: [],

    // Current word card
    spec: null,
    cardCanvas: null,
    textCanvas: null,
    cardTex: null,
    textTex: null,
    word: null,        // { textW, textH, cardSide, mirror, rotate }

    // World placement
    anchor: null,      // { pos, right, up, fwd }
    frames: 0,

    // Latest viewer frame (for projection / gaze rect)
    lastPose: null,
    lastView: null,    // { proj, inv, pos }

    program: null,
    quadBuf: null,
    uvBuf: null,
  };

  // =====================================================
  // WebGL setup
  // =====================================================
  const VS_SRC = [
    'attribute vec3 aPos;',
    'attribute vec2 aUV;',
    'uniform mat4 uMVP;',
    'varying vec2 vUV;',
    'void main() {',
    '  vUV = aUV;',
    '  gl_Position = uMVP * vec4(aPos, 1.0);',
    '}',
  ].join('\n');

  const FS_SRC = [
    'precision mediump float;',
    'varying vec2 vUV;',
    'uniform sampler2D uTex;',
    'void main() {',
    '  vec4 c = texture2D(uTex, vUV);',
    '  if (c.a < 0.01) discard;',
    '  gl_FragColor = c;',
    '}',
  ].join('\n');

  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader compile failed: ${log}`);
    }
    return shader;
  }

  async function ensureGL() {
    if (state.gl) {
      if (state.gl.makeXRCompatible) {
        try { await state.gl.makeXRCompatible(); } catch (e) { /* already compatible */ }
      }
      return state.gl;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true, xrCompatible: true })
      || canvas.getContext('experimental-webgl', { alpha: true, xrCompatible: true });
    if (!gl) throw new Error('WebGL unavailable');
    if (gl.makeXRCompatible) {
      try { await gl.makeXRCompatible(); } catch (e) { /* ok */ }
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VS_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FS_SRC);
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Program link failed: ${gl.getProgramInfoLog(program)}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    // Unit quad (-0.5..0.5) with matching UVs; textures are Y-flipped on upload
    const quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -0.5, -0.5, 0,
      0.5, -0.5, 0,
      -0.5, 0.5, 0,
      0.5, 0.5, 0,
    ]), gl.STATIC_DRAW);

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      0, 0,
      1, 0,
      0, 1,
      1, 1,
    ]), gl.STATIC_DRAW);

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    state.gl = gl;
    state.glCanvas = canvas;
    state.program = program;
    state.quadBuf = quadBuf;
    state.uvBuf = uvBuf;
    return gl;
  }

  function makeTexture(source) {
    const gl = state.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return tex;
  }

  function uploadTextures() {
    const gl = state.gl;
    if (!gl) return;
    if (state.cardTex) { gl.deleteTexture(state.cardTex); state.cardTex = null; }
    if (state.textTex) { gl.deleteTexture(state.textTex); state.textTex = null; }
    if (state.cardCanvas) state.cardTex = makeTexture(state.cardCanvas);
    if (state.textCanvas) state.textTex = makeTexture(state.textCanvas);
  }

  function drawQuad(tex, mvp) {
    const gl = state.gl;
    gl.useProgram(state.program);
    const aPos = gl.getAttribLocation(state.program, 'aPos');
    const aUV = gl.getAttribLocation(state.program, 'aUV');
    gl.bindBuffer(gl.ARRAY_BUFFER, state.quadBuf);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, state.uvBuf);
    gl.enableVertexAttribArray(aUV);
    gl.vertexAttribPointer(aUV, 2, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(gl.getUniformLocation(state.program, 'uMVP'), false, mvp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(gl.getUniformLocation(state.program, 'uTex'), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // =====================================================
  // World placement (surface hit-test, billboarded to the reader)
  // =====================================================
  function placeAt(point) {
    const eye = state.lastView ? state.lastView.pos : null;
    let x = point[0];
    let z = point[2];
    let y = point[1];
    if (eye) {
      // Keep the word inside a comfortable reading window around eye level
      y = clamp(y, eye[1] - 0.5, eye[1] + 0.4);
      if (Math.abs(y - (eye[1] - 0.5)) < 0.001 || Math.abs(y - (eye[1] + 0.4)) < 0.001) {
        y = eye[1] - 0.05;
      }
    }

    // Face the reader (billboard around Y)
    let fwd = eye ? normalizeXZ([eye[0] - x, 0, eye[2] - z]) : null;
    if (!fwd) fwd = [0, 0, 1];
    const up0 = [0, 1, 0];
    let right = normalizeXZ(cross(up0, fwd));
    if (!right) right = [1, 0, 0];
    const up = cross(fwd, right);

    state.anchor = { pos: [x, y, z], right: right, up: up, fwd: fwd };
  }

  function headRelativePoint(pose) {
    const p = pose.transform.position;
    const q = pose.transform.orientation;
    const fwd = quatRotate([q.x, q.y, q.z, q.w], [0, 0, -1]);
    return [p.x + fwd[0] * 1.4, p.y - 0.05, p.z + fwd[2] * 1.4];
  }

  function updateAnchor(frame, pose) {
    if (!state.word) return;
    if (state.anchor) return;   // words are world-fixed once placed
    state.frames += 1;

    // In immersive-vr (or before a surface is found) place the word ahead
    // of the viewer; in AR wait a few frames for a real surface hit.
    const waitFrames = state.mode === 'immersive-ar' ? PLACE_AFTER_FRAMES : 1;

    if (state.hitSource) {
      try {
        const results = frame.getHitTestResults(state.hitSource);
        if (results && results.length) {
          const hitPose = results[0].getPose(state.refSpace);
          if (hitPose) {
            const m = hitPose.transform.matrix;
            placeAt([m[12], m[13], m[14]]);
            return;
          }
        }
      } catch (e) { /* hit-test unavailable this frame */ }
    }

    // No surface found — place the word ahead of the viewer so the drill
    // can continue; a real surface wins on later words.
    if (state.frames >= waitFrames) placeAt(headRelativePoint(pose));
  }

  function modelMatrices() {
    const a = state.anchor;
    const w = state.word;
    const basis = basisMatrix(a.right, a.up, a.fwd);
    const origin = translate(a.pos[0], a.pos[1], a.pos[2]);

    const cardM = mat4Multiply(origin, mat4Multiply(basis, scale(w.cardSide, w.cardSide, 1)));

    // w.rotate is in CSS convention (positive = clockwise on screen);
    // world-space rotationZ is CCW with y-up, so negate to match the DOM
    const rot = rotationZ(-((w.rotate || 0) * Math.PI / 180));
    const textScale = scale(w.mirror ? -w.textW : w.textW, w.textH, 1);
    const local = mat4Multiply(translate(0, 0, 0.03), mat4Multiply(rot, textScale));
    const textM = mat4Multiply(origin, mat4Multiply(basis, local));

    return { cardM: cardM, textM: textM };
  }

  function drawScene() {
    const gl = state.gl;
    const layer = state.layer;
    const pose = state.lastPose;
    if (!gl || !layer || !pose || !state.anchor) return;
    if (!state.cardTex || !state.textTex) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const models = modelMatrices();
    for (let i = 0; i < pose.views.length; i++) {
      const view = pose.views[i];
      const vp = layer.getViewport(view);
      if (!vp) continue;
      gl.viewport(vp.x, vp.y, vp.width, vp.height);
      const viewProj = mat4Multiply(view.projectionMatrix, view.transform.inverse.matrix);
      drawQuad(state.cardTex, mat4Multiply(viewProj, models.cardM));
      drawQuad(state.textTex, mat4Multiply(viewProj, models.textM));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // =====================================================
  // Screen projection (gaze target for eye tracking)
  // =====================================================
  function projectPoint(mvp, p) {
    const x = mvp[0] * p[0] + mvp[4] * p[1] + mvp[8] * p[2] + mvp[12];
    const y = mvp[1] * p[0] + mvp[5] * p[1] + mvp[9] * p[2] + mvp[13];
    const w = mvp[3] * p[0] + mvp[7] * p[1] + mvp[11] * p[2] + mvp[15];
    if (w <= 1e-4) return null;
    const ndcX = x / w;
    const ndcY = y / w;
    if (Math.abs(ndcX) > 1.6 || Math.abs(ndcY) > 1.6) return null;
    return {
      x: (ndcX * 0.5 + 0.5) * window.innerWidth,
      y: (0.5 - ndcY * 0.5) * window.innerHeight,
    };
  }

  function getGazeRect() {
    const view = state.lastView;
    const anchor = state.anchor;
    const word = state.word;
    if (!view || !anchor || !word) return null;
    const mvp = mat4Multiply(view.proj, view.inv);
    const center = projectPoint(mvp, anchor.pos);
    if (!center) return null;
    const half = word.cardSide / 2;
    const edgeR = projectPoint(mvp, [
      anchor.pos[0] + anchor.right[0] * half,
      anchor.pos[1] + anchor.right[1] * half,
      anchor.pos[2] + anchor.right[2] * half,
    ]);
    const edgeU = projectPoint(mvp, [
      anchor.pos[0] + anchor.up[0] * half,
      anchor.pos[1] + anchor.up[1] * half,
      anchor.pos[2] + anchor.up[2] * half,
    ]);
    if (!edgeR || !edgeU) return null;
    const halfW = Math.max(40, Math.abs(edgeR.x - center.x));
    const halfH = Math.max(40, Math.abs(edgeU.y - center.y));
    return {
      left: center.x - halfW,
      right: center.x + halfW,
      top: center.y - halfH,
      bottom: center.y + halfH,
    };
  }

  // =====================================================
  // Session lifecycle
  // =====================================================
  // Prefer immersive-ar (real surfaces); fall back to immersive-vr so the
  // same renderer still runs on desktop (headset or DevTools WebXR emulation,
  // where there is no hit-test — words use head-relative placement).
  async function detectMode() {
    if (!navigator.xr) return null;
    try {
      if (await navigator.xr.isSessionSupported('immersive-ar')) return 'immersive-ar';
    } catch (e) { /* ignore */ }
    try {
      if (await navigator.xr.isSessionSupported('immersive-vr')) return 'immersive-vr';
    } catch (e) { /* ignore */ }
    return null;
  }

  async function requestARSession(rootEl) {
    const base = {
      domOverlay: { root: rootEl },
      optionalFeatures: ['hit-test', 'dom-overlay', 'local-floor'],
    };
    try {
      return await navigator.xr.requestSession('immersive-ar', {
        requiredFeatures: ['hit-test'],
        optionalFeatures: base.optionalFeatures,
        domOverlay: base.domOverlay,
      });
    } catch (e) {
      try {
        // Surface hit-test not required on this device — retry without it
        return await navigator.xr.requestSession('immersive-ar', base);
      } catch (e2) {
        // No AR device (e.g. desktop Chrome, or DevTools WebXR emulation)
        return await navigator.xr.requestSession('immersive-vr', {
          domOverlay: { root: rootEl },
          optionalFeatures: ['dom-overlay', 'local-floor'],
        });
      }
    }
  }

  async function start(rootEl) {
    if (!navigator.xr) throw new Error('WebXR unavailable');
    if (state.session) return;
    if (!rootEl) throw new Error('DOM overlay root missing');

    state.mode = await detectMode();
    if (!state.mode) throw new Error('No WebXR session mode available');

    const session = await requestARSession(rootEl);
    // requestARSession may have fallen back (ar → ar-no-hit-test → vr);
    // XRSession.mode reports which one we actually got
    if (session.mode) state.mode = session.mode;

    try {
      await ensureGL();
      state.layer = new XRWebGLLayer(session, state.gl, { alpha: true, antialias: true });
    } catch (e) {
      try { await session.end(); } catch (err) { /* ignore */ }
      throw e;
    }

    session.updateRenderState({ baseLayer: state.layer });

    try {
      state.refSpace = await session.requestReferenceSpace('local-floor');
    } catch (e) {
      state.refSpace = await session.requestReferenceSpace('local');
    }

    state.hitSource = null;
    try {
      const viewerSpace = await session.requestReferenceSpace('viewer');
      if (session.requestHitTestSource) {
        state.hitSource = await session.requestHitTestSource({ space: viewerSpace });
      }
    } catch (e) { /* no hit-test — head-relative placement is used */ }

    state.session = session;
    state.anchor = null;
    state.frames = 0;
    state.lastPose = null;
    state.lastView = null;
    session.addEventListener('end', handleSessionEnd);

    if (state.cardCanvas && state.textCanvas) uploadTextures();
    session.requestAnimationFrame(onFrame);
  }

  function onFrame(time, frame) {
    const session = state.session;
    if (!session) return;
    session.requestAnimationFrame(onFrame);

    let pose = null;
    try { pose = frame.getViewerPose(state.refSpace); } catch (e) { /* ignore */ }
    if (!pose || !pose.views || !pose.views.length) return;

    state.lastPose = pose;
    const view0 = pose.views[0];
    state.lastView = {
      proj: view0.projectionMatrix,
      inv: view0.transform.inverse.matrix,
      pos: [view0.transform.position.x, view0.transform.position.y, view0.transform.position.z],
    };

    updateAnchor(frame, pose);
    drawScene();
  }

  function handleSessionEnd() {
    const session = state.session;
    if (session) {
      try { session.removeEventListener('end', handleSessionEnd); } catch (e) { /* ignore */ }
    }
    state.session = null;
    state.mode = null;
    state.layer = null;
    state.hitSource = null;
    state.lastPose = null;
    state.lastView = null;
    state.anchor = null;
    state.frames = 0;
    if (state.gl) {
      if (state.cardTex) { state.gl.deleteTexture(state.cardTex); state.cardTex = null; }
      if (state.textTex) { state.gl.deleteTexture(state.textTex); state.textTex = null; }
    }
    state.onEnd.slice().forEach((cb) => {
      try { cb(); } catch (e) { /* listener error must not break others */ }
    });
  }

  function end() {
    if (state.session) {
      try { state.session.end(); } catch (e) { /* already ending */ }
    }
  }

  async function isSupported() {
    state.preferredMode = await detectMode();
    return !!state.preferredMode;
  }

  // Mode of the running session ('immersive-ar' / 'immersive-vr'),
  // otherwise the best detected mode — null when WebXR is unavailable
  function getMode() {
    return state.session ? state.mode : state.preferredMode;
  }

  // =====================================================
  // Word API (called by ar-script.js)
  // =====================================================
  function setWord(spec) {
    state.spec = spec;
    state.cardCanvas = buildCardCanvas(spec.accent || DEFAULT_ACCENT);
    state.textCanvas = buildTextCanvas(spec);

    const textW = state.textCanvas.width * METERS_PER_PX;
    const textH = state.textCanvas.height * METERS_PER_PX;
    state.word = {
      textW: textW,
      textH: textH,
      cardSide: Math.max(textW, textH) + 2 * CARD_PAD_PX * METERS_PER_PX,
      mirror: !!spec.mirror,
      rotate: spec.rotate || 0,
    };
    state.anchor = null;  // each word re-anchors where the user is pointing
    state.frames = 0;
    if (state.gl) uploadTextures();
  }

  function setFeedback(kind) {
    const accent = FEEDBACK_ACCENT[kind];
    if (!accent || !state.spec) return;
    state.cardCanvas = buildCardCanvas(accent);
    if (state.gl) {
      if (state.cardTex) { state.gl.deleteTexture(state.cardTex); state.cardTex = null; }
      state.cardTex = makeTexture(state.cardCanvas);
    }
  }

  function isActive() {
    return !!state.session;
  }

  function onSessionEnd(cb) {
    if (typeof cb === 'function') state.onEnd.push(cb);
  }

  window.XRAR = {
    isSupported: isSupported,
    getMode: getMode,
    start: start,
    end: end,
    isActive: isActive,
    setWord: setWord,
    setFeedback: setFeedback,
    getGazeRect: getGazeRect,
    onSessionEnd: onSessionEnd,
  };
})();
