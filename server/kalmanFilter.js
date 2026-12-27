/**
 * Kalman Filter for Gaze Smoothing
 * Pure JS port of backend/kalman_filter.py (no native numpy dependency).
 *
 * State vector: [x, y, vx, vy] (position and velocity)
 * Measurement: [x, y] (position only)
 */

function matMul(A, B) {
  const rows = A.length;
  const cols = B[0].length;
  const inner = B.length;
  const out = Array.from({ length: rows }, () => new Array(cols).fill(0));
  for (let i = 0; i < rows; i++) {
    for (let k = 0; k < inner; k++) {
      const a = A[i][k];
      for (let j = 0; j < cols; j++) {
        out[i][j] += a * B[k][j];
      }
    }
  }
  return out;
}

function matVecMul(A, v) {
  return A.map((row) => row.reduce((sum, val, i) => sum + val * v[i], 0));
}

function transpose(A) {
  const rows = A.length;
  const cols = A[0].length;
  return Array.from({ length: cols }, (_, j) =>
    Array.from({ length: rows }, (_, i) => A[i][j])
  );
}

function matAdd(A, B) {
  return A.map((row, i) => row.map((val, j) => val + B[i][j]));
}

function matSub(A, B) {
  return A.map((row, i) => row.map((val, j) => val - B[i][j]));
}

function eye(n, scale = 1) {
  return Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? scale : 0))
  );
}

function inv2x2(M) {
  const a = M[0][0];
  const b = M[0][1];
  const c = M[1][0];
  const d = M[1][1];
  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) {
    return [
      [1, 0],
      [0, 1],
    ];
  }
  const invDet = 1 / det;
  return [
    [d * invDet, -b * invDet],
    [-c * invDet, a * invDet],
  ];
}

export class KalmanFilterGaze {
  constructor() {
    this.x = [0, 0, 0, 0];
    this.F = eye(4);
    this.H = [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
    ];
    this.Q = eye(4, 0.01);
    this.R = eye(2, 0.5);
    this.P = eye(4, 1.0);
    this.I = eye(4, 1.0);
    this.initialized = false;
    this.innovationHistory = [];
    this.maxHistory = 20;
    this._lastTimestamp = null;
  }

  initialize(x, y) {
    this.x = [Number(x) || 0, Number(y) || 0, 0, 0];
    this.initialized = true;
    this.innovationHistory = [];
  }

  predict(dt = 1 / 60) {
    this.F = [
      [1, 0, dt, 0],
      [0, 1, 0, dt],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ];
    this.x = matVecMul(this.F, this.x);
    this.P = matAdd(matMul(matMul(this.F, this.P), transpose(this.F)), this.Q);
    return [this.x[0], this.x[1]];
  }

  update(measurement) {
    const z = [Number(measurement[0]) || 0, Number(measurement[1]) || 0];
    if (!this.initialized) {
      this.initialize(z[0], z[1]);
      return [this.x[0], this.x[1]];
    }

    const hx = matVecMul(this.H, this.x);
    const y = [z[0] - hx[0], z[1] - hx[1]];

    this.innovationHistory.push(y);
    if (this.innovationHistory.length > this.maxHistory) {
      this.innovationHistory.shift();
    }

    const HT = transpose(this.H);
    const S = matAdd(matMul(matMul(this.H, this.P), HT), this.R);
    const K = matMul(matMul(this.P, HT), inv2x2(S));

    const ky = matVecMul(K, y);
    this.x = this.x.map((val, i) => val + ky[i]);

    // Joseph form for numerical stability
    const I_KH = matSub(this.I, matMul(K, this.H));
    this.P = matAdd(
      matMul(matMul(I_KH, this.P), transpose(I_KH)),
      matMul(matMul(K, this.R), transpose(K))
    );

    return [this.x[0], this.x[1]];
  }

  filter(point) {
    let dt = 1 / 60;
    const ts = Number(point?.timestamp);
    if (this._lastTimestamp !== null && Number.isFinite(ts)) {
      dt = (ts - this._lastTimestamp) / 1000;
      dt = Math.max(0.001, Math.min(dt, 0.1));
    }
    if (Number.isFinite(ts)) {
      this._lastTimestamp = ts;
    }

    this.predict(dt);
    const filtered = this.update([point?.x, point?.y]);

    return {
      x: Number(filtered[0]),
      y: Number(filtered[1]),
      timestamp: point?.timestamp,
      velocity_x: Number(this.x[2]),
      velocity_y: Number(this.x[3]),
    };
  }

  filterBatch(points) {
    return (points || []).map((p) => this.filter(p));
  }

  reset() {
    this.x = [0, 0, 0, 0];
    this.P = eye(4, 1.0);
    this.initialized = false;
    this.innovationHistory = [];
    this._lastTimestamp = null;
  }

  getNoiseEstimate() {
    if (this.innovationHistory.length < 5) {
      return Number(this.R[0][0]);
    }
    const n = this.innovationHistory.length;
    const meanX = this.innovationHistory.reduce((s, p) => s + p[0], 0) / n;
    const meanY = this.innovationHistory.reduce((s, p) => s + p[1], 0) / n;
    const varX =
      this.innovationHistory.reduce((s, p) => s + (p[0] - meanX) ** 2, 0) / n;
    const varY =
      this.innovationHistory.reduce((s, p) => s + (p[1] - meanY) ** 2, 0) / n;
    return (varX + varY) / 2;
  }
}
