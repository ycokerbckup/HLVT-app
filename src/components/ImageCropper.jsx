import { useEffect, useRef, useState } from 'react';

// Pick a photo, drag to reposition, slide to zoom. onChange gets a function that renders the crop to a JPEG blob (or null when cleared).
export default function ImageCropper({ existingUrl, onChange, w: W = 320, h: H = 180, outW = 1200, outH = 675, round = false }) {
  const cv = useRef(null);
  const [img, setImg] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [removed, setRemoved] = useState(false);
  const drag = useRef(null);

  const geom = (iw, ih, z, o, k = 1) => {
    const s = Math.max(W / iw, H / ih) * z;
    const maxX = Math.max(0, (iw * s - W) / 2), maxY = Math.max(0, (ih * s - H) / 2);
    const x = Math.min(maxX, Math.max(-maxX, o.x)), y = Math.min(maxY, Math.max(-maxY, o.y));
    return { dw: iw * s * k, dh: ih * s * k, dx: ((W - iw * s) / 2 + x) * k, dy: ((H - ih * s) / 2 + y) * k, x, y };
  };
  useEffect(() => {
    const c = cv.current; if (!c || !img) return;
    const g = geom(img.width, img.height, zoom, off), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(img, g.dx * 2, g.dy * 2, g.dw * 2, g.dh * 2);
  }, [img, zoom, off]);
  useEffect(() => {
    if (!img) return onChange(removed ? 'remove' : null);
    onChange(() => new Promise((res, rej) => {
      const c = document.createElement('canvas'); c.width = outW; c.height = outH;
      const k = outW / W, g = geom(img.width, img.height, zoom, off, k);
      c.getContext('2d').drawImage(img, g.dx, g.dy, g.dw, g.dh);
      c.toBlob((b) => (b ? res(b) : rej(new Error('image'))), 'image/jpeg', 0.85);
    }));
  }, [img, zoom, off, removed]);

  function pick(e) {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    const i = new Image(), url = URL.createObjectURL(f);
    i.onload = () => { setImg(i); setZoom(1); setOff({ x: 0, y: 0 }); setRemoved(false); };
    i.src = url;
  }
  const down = (e) => { drag.current = { px: e.clientX, py: e.clientY, o: off }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e) => { if (!drag.current || !img) return; const g = geom(img.width, img.height, zoom, { x: drag.current.o.x + e.clientX - drag.current.px, y: drag.current.o.y + e.clientY - drag.current.py }); setOff({ x: g.x, y: g.y }); };
  const up = () => { drag.current = null; };

  const show = img || (existingUrl && !removed);
  return (
    <div className="stack">
      {img ? (
        <>
          <canvas ref={cv} width={W * 2} height={H * 2} className={round ? 'crop round' : 'crop'} style={{ aspectRatio: `${W} / ${H}` }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label="Drag to reposition the picture" />
          <label className="range">Zoom<input type="range" min="1" max="3" step="0.05" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} /></label>
          <p className="hint">Drag the picture to choose what shows.</p>
        </>
      ) : existingUrl && !removed ? <img className={round ? 'crop round' : 'crop'} src={existingUrl} alt="" style={{ aspectRatio: `${W} / ${H}`, objectFit: 'cover' }} /> : null}
      <div className="btn-row">
        <label className="btn sm ghost" style={{ cursor: 'pointer' }}>{show ? 'Change picture' : 'Add a picture'}<input type="file" accept="image/*" hidden onChange={pick} /></label>
        {show && <button type="button" className="btn sm ghost" onClick={() => { setImg(null); setRemoved(true); }}>Remove</button>}
      </div>
    </div>
  );
}
