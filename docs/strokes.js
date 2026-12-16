// Dibujo de trazos (lápiz, rectángulo, flecha y texto) sobre un canvas.
// Las coordenadas de cada trazo van de 0 a 1 respecto al tamaño del canvas.

export function drawStrokesOn(canvas, strokes) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!strokes) return;
  strokes.forEach((s) => drawStroke(ctx, canvas, s));
}
export function drawStroke(ctx, canvas, s) {
  const W = canvas.width, H = canvas.height;
  const color = s.color || "#ef4444";
  const tool = s.tool || "pen";
  const pts = s.pts || [];
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = (s.w || 6e-3) * W;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (tool === "rect" && pts.length >= 2) {
    const x1 = pts[0].x * W, y1 = pts[0].y * H;
    const x2 = pts[pts.length - 1].x * W, y2 = pts[pts.length - 1].y * H;
    ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    return;
  }
  if (tool === "arrow" && pts.length >= 2) {
    const x1 = pts[0].x * W, y1 = pts[0].y * H;
    const x2 = pts[pts.length - 1].x * W, y2 = pts[pts.length - 1].y * H;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = Math.max(ctx.lineWidth * 3, 10);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 7), y2 - head * Math.sin(angle - Math.PI / 7));
    ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 7), y2 - head * Math.sin(angle + Math.PI / 7));
    ctx.closePath();
    ctx.fill();
    return;
  }
  if (tool === "text" && pts.length >= 1) {
    const size = (s.size || 12) * (W / 1000);
    ctx.font = `${size}px Arial, Helvetica, sans-serif`;
    ctx.textBaseline = "top";
    String(s.text || "").split("\n").forEach((line, i) => {
      ctx.fillText(line, pts[0].x * W, pts[0].y * H + i * size * 1.25);
    });
    return;
  }
  if (pts.length === 0) return;
  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = p.x * W, y = p.y * H;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  if (pts.length === 1) {
    ctx.arc(pts[0].x * W, pts[0].y * H, (s.w || 6e-3) * W / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.stroke();
  }
}
