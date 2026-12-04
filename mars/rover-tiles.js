// Cases du relief à préparer autour des roues et dans le sens réel du déplacement.
// Les rangs des ancêtres servent aussi aux images et aux paquets de relief partagés.
export const WHEELS = 0, AHEAD = 1, SCENERY = 2;

export class RoverTiles {
  constructor(level, radiusKm) {
    this.level = level;
    this.rows = 2 ** level;
    this.width = 2 * this.rows;
    this.radiusKm = radiusKm;
    this.ranks = Array.from({ length: level + 1 }, () => new Map());
    this.path = [];
    this.version = 0;
  }

  update(up, heading, speed) {
    // Deux secondes et demie de trajet. Des points sur la sphère gardent le bon cap
    // en marche arrière, aux pôles et lors du passage de la longitude ±180°.
    const arc = speed * 2.5 / (1000 * this.radiusKm);
    const cell = Math.PI / this.rows * Math.max(.1, Math.hypot(up.x, up.z));
    const steps = Math.min(8, Math.ceil(Math.abs(arc) / cell));
    let changed = this.path.length !== steps + 1;
    this.path.length = steps + 1;
    for (let i = 0; i <= steps; i++) {
      const a = steps ? arc * i / steps : 0, c = Math.cos(a), s = Math.sin(a);
      const x = c * up.x + s * heading.x, y = c * up.y + s * heading.y, z = c * up.z + s * heading.z;
      const col = Math.floor((Math.atan2(-z, x) / Math.PI + 1) * this.rows) % this.width;
      const row = Math.min(this.rows - 1, Math.floor((.5 - Math.atan2(y, Math.hypot(x, z)) / Math.PI) * this.rows));
      const id = row * this.width + col;
      if (this.path[i] !== id) changed = true;
      this.path[i] = id;
    }
    if (!changed) return;
    this.version++;
    for (const ranks of this.ranks) ranks.clear();
    for (let i = 0; i < this.path.length; i++) {
      const cx = this.path[i] % this.width, cy = Math.floor(this.path[i] / this.width);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        let x = cx + dx, y = cy + dy;
        if (y < 0 || y >= this.rows) { x += this.rows; y = Math.max(0, Math.min(this.rows - 1, y)); }
        x = (x + this.width) % this.width;
        const rank = i === 0 ? WHEELS : AHEAD;
        for (let l = this.level; l >= 0; l--) {
          const key = y * 2 ** (l + 1) + x;
          if (this.ranks[l].has(key)) break; // les roues passent en premier
          this.ranks[l].set(key, rank);
          x >>= 1; y >>= 1;
        }
      }
    }
  }

  rank(l, x, y) {
    return this.ranks[l].get(y * 2 ** (l + 1) + x) ?? SCENERY;
  }
}
