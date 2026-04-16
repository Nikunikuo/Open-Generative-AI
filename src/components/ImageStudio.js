import { generateImage } from '../lib/muapi.js';
import { CameraControls } from './CameraControls.js';
import { buildNanoBananaPrompt } from '../lib/promptUtils.js';

const ASPECTS = [
  { value: '1:1',  label: '1:1',  icon: '▪' },
  { value: '3:4',  label: '3:4',  icon: '▬' },
  { value: '4:3',  label: '4:3',  icon: '▬' },
  { value: '9:16', label: '9:16', icon: '▪' },
  { value: '16:9', label: '16:9', icon: '▬' },
];

// ── Inject scoped styles once ───────────────────────────────────────────────
(function injectStyles() {
  if (document.getElementById('studio-styles')) return;
  const s = document.createElement('style');
  s.id = 'studio-styles';
  s.textContent = `
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap');

    .studio-root {
      font-family: 'Inter', sans-serif;
      min-height: 100vh;
      background: #050505;
      color: #fff;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 2rem 1rem 4rem;
      overflow-y: auto;
    }

    /* ── Hero ── */
    .studio-hero {
      text-align: center;
      margin-bottom: 2.5rem;
      animation: fadeUp 0.6s ease both;
    }
    .studio-hero .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      border-radius: 99px;
      border: 1px solid rgba(217,255,0,0.3);
      background: rgba(217,255,0,0.07);
      color: #d9ff00;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: .08em;
      text-transform: uppercase;
      margin-bottom: 1.2rem;
    }
    .studio-hero h1 {
      font-size: clamp(1.8rem, 5vw, 3rem);
      font-weight: 800;
      letter-spacing: -0.03em;
      line-height: 1.1;
      margin: 0 0 .75rem;
      background: linear-gradient(135deg, #fff 0%, rgba(255,255,255,.55) 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    }
    .studio-hero p {
      font-size: .95rem;
      color: rgba(255,255,255,.4);
      margin: 0;
    }

    /* ── Card ── */
    .studio-card {
      width: 100%;
      max-width: 720px;
      background: rgba(255,255,255,.04);
      border: 1px solid rgba(255,255,255,.08);
      border-radius: 24px;
      padding: 1.5rem;
      backdrop-filter: blur(20px);
      box-shadow: 0 0 0 1px rgba(255,255,255,.03), 0 40px 80px -20px rgba(0,0,0,.7);
      animation: fadeUp 0.6s .1s ease both;
    }

    /* ── Textarea ── */
    .studio-textarea {
      width: 100%;
      min-height: 110px;
      background: rgba(255,255,255,.03);
      border: 1px solid rgba(255,255,255,.07);
      border-radius: 14px;
      padding: 1rem;
      color: #fff;
      font-family: inherit;
      font-size: .9rem;
      line-height: 1.6;
      resize: none;
      outline: none;
      box-sizing: border-box;
      transition: border-color .2s, background .2s, box-shadow .2s;
    }
    .studio-textarea::placeholder { color: rgba(255,255,255,.2); }
    .studio-textarea:focus {
      border-color: rgba(217,255,0,.4);
      background: rgba(255,255,255,.05);
      box-shadow: 0 0 0 3px rgba(217,255,0,.07);
    }

    /* ── Controls row ── */
    .studio-controls {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: .75rem;
      margin-top: 1rem;
    }

    /* ── Aspect pills ── */
    .aspect-group {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .aspect-pill {
      padding: 5px 13px;
      border-radius: 99px;
      border: 1px solid rgba(255,255,255,.1);
      background: transparent;
      color: rgba(255,255,255,.5);
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: all .15s;
    }
    .aspect-pill:hover {
      border-color: rgba(255,255,255,.25);
      color: #fff;
    }
    .aspect-pill.active {
      background: rgba(217,255,0,.12);
      border-color: rgba(217,255,0,.5);
      color: #d9ff00;
    }

    /* ── Generate button ── */
    .studio-btn {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 24px;
      border-radius: 99px;
      border: none;
      background: #d9ff00;
      color: #000;
      font-family: inherit;
      font-size: .875rem;
      font-weight: 700;
      cursor: pointer;
      transition: all .2s;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .studio-btn:hover:not(:disabled) {
      background: #c8f000;
      box-shadow: 0 0 24px rgba(217,255,0,.5);
      transform: translateY(-1px);
    }
    .studio-btn:disabled {
      opacity: .5;
      cursor: not-allowed;
      transform: none;
      box-shadow: none;
    }
    .studio-btn .spinner {
      width: 14px;
      height: 14px;
      border: 2px solid rgba(0,0,0,.3);
      border-top-color: #000;
      border-radius: 50%;
      animation: spin .7s linear infinite;
      display: none;
    }
    .studio-btn.loading .spinner { display: block; }
    .studio-btn.loading .btn-icon { display: none; }

    /* ── Advanced toggle ── */
    .advanced-toggle {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 1rem;
      padding: 0;
      background: none;
      border: none;
      color: rgba(255,255,255,.3);
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: .05em;
      text-transform: uppercase;
      cursor: pointer;
      transition: color .2s;
    }
    .advanced-toggle:hover { color: rgba(255,255,255,.6); }
    .advanced-toggle .chevron {
      transition: transform .25s;
      font-size: 10px;
    }
    .advanced-toggle.open .chevron { transform: rotate(180deg); }
    .advanced-panel {
      overflow: hidden;
      max-height: 0;
      transition: max-height .35s ease;
    }
    .advanced-panel.open { max-height: 600px; }

    /* ── Error ── */
    .studio-error {
      font-size: .8rem;
      color: #ff6b6b;
      margin-top: .5rem;
      min-height: 1.2em;
    }

    /* ── Gallery ── */
    .gallery-section {
      width: 100%;
      max-width: 720px;
      margin-top: 2.5rem;
    }
    .gallery-label {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: .1em;
      text-transform: uppercase;
      color: rgba(255,255,255,.25);
      margin-bottom: 1rem;
    }
    .gallery-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
      gap: 12px;
    }

    /* ── Image card ── */
    .img-card {
      position: relative;
      border-radius: 16px;
      overflow: hidden;
      border: 1px solid rgba(255,255,255,.06);
      background: rgba(255,255,255,.03);
      animation: fadeUp .5s ease both;
      cursor: pointer;
    }
    .img-card img {
      width: 100%;
      display: block;
      transition: transform .4s ease;
    }
    .img-card:hover img { transform: scale(1.03); }
    .img-card-overlay {
      position: absolute;
      inset: 0;
      background: linear-gradient(to top, rgba(0,0,0,.8) 0%, transparent 50%);
      opacity: 0;
      transition: opacity .25s;
      display: flex;
      align-items: flex-end;
      padding: .75rem;
      gap: 6px;
    }
    .img-card:hover .img-card-overlay { opacity: 1; }
    .img-action-btn {
      padding: 6px 10px;
      border-radius: 8px;
      border: 1px solid rgba(255,255,255,.15);
      background: rgba(0,0,0,.6);
      backdrop-filter: blur(10px);
      color: #fff;
      font-family: inherit;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      transition: all .15s;
    }
    .img-action-btn:hover {
      background: #d9ff00;
      color: #000;
      border-color: #d9ff00;
    }

    /* ── Shimmer skeleton ── */
    .shimmer-card {
      border-radius: 16px;
      aspect-ratio: 16/9;
      background: linear-gradient(90deg,
        rgba(255,255,255,.03) 25%,
        rgba(255,255,255,.07) 50%,
        rgba(255,255,255,.03) 75%
      );
      background-size: 200% 100%;
      animation: shimmer 1.4s ease infinite;
    }

    /* ── Keyframes ── */
    @keyframes fadeUp {
      from { opacity: 0; transform: translateY(16px); }
      to   { opacity: 1; transform: translateY(0); }
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    @keyframes shimmer {
      from { background-position: 200% 0; }
      to   { background-position: -200% 0; }
    }
  `;
  document.head.appendChild(s);
})();

// ── Component ───────────────────────────────────────────────────────────────
export function ImageStudio() {
  let selectedAspect = '16:9';
  let isLoading = false;
  let cameraState = {
    camera: 'Modular 8K Digital',
    lens: 'Creative Tilt Lens',
    focal: 35,
    aperture: 'f/1.4',
  };

  // Root
  const root = document.createElement('div');
  root.className = 'studio-root';

  // ── Hero ──────────────────────────────────────────────────────────────────
  const hero = document.createElement('div');
  hero.className = 'studio-hero';
  hero.innerHTML = `
    <div class="badge">🍌 Nano Banana Studio</div>
    <h1>思いついたことを、<br>言葉にするだけ</h1>
    <p>詳しく書くほど、意図に近い画像が生まれる</p>
  `;
  root.appendChild(hero);

  // ── Card ─────────────────────────────────────────────────────────────────
  const card = document.createElement('div');
  card.className = 'studio-card';

  // Textarea
  const ta = document.createElement('textarea');
  ta.className = 'studio-textarea';
  ta.placeholder = 'テニスをしている女の子、アニメ調、夏の屋外コート…';
  ta.rows = 4;
  card.appendChild(ta);

  // Controls row
  const controls = document.createElement('div');
  controls.className = 'studio-controls';

  // Aspect pills
  const aspectGroup = document.createElement('div');
  aspectGroup.className = 'aspect-group';
  ASPECTS.forEach(({ value, label }) => {
    const pill = document.createElement('button');
    pill.className = 'aspect-pill' + (value === selectedAspect ? ' active' : '');
    pill.textContent = label;
    pill.onclick = () => {
      selectedAspect = value;
      aspectGroup.querySelectorAll('.aspect-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
    };
    aspectGroup.appendChild(pill);
  });

  // Generate button
  const btn = document.createElement('button');
  btn.className = 'studio-btn';
  btn.type = 'button';
  btn.innerHTML = `
    <div class="spinner"></div>
    <svg class="btn-icon" width="15" height="15" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="5 3 19 12 5 21 5 3"/>
    </svg>
    生成する
  `;

  controls.appendChild(aspectGroup);
  controls.appendChild(btn);
  card.appendChild(controls);

  // Error
  const errEl = document.createElement('div');
  errEl.className = 'studio-error';
  card.appendChild(errEl);

  // ── Advanced (CameraControls) ─────────────────────────────────────────────
  const advBtn = document.createElement('button');
  advBtn.className = 'advanced-toggle';
  advBtn.innerHTML = `<span>詳細設定</span><span class="chevron">▼</span>`;

  const advPanel = document.createElement('div');
  advPanel.className = 'advanced-panel';

  // Inject CameraControls into the panel
  const cameraEl = CameraControls((newState) => {
    cameraState = { ...newState };
  });
  advPanel.appendChild(cameraEl);

  advBtn.onclick = () => {
    const isOpen = advPanel.classList.toggle('open');
    advBtn.classList.toggle('open', isOpen);
  };

  card.appendChild(advBtn);
  card.appendChild(advPanel);
  root.appendChild(card);

  // ── Gallery ───────────────────────────────────────────────────────────────
  const gallerySection = document.createElement('div');
  gallerySection.className = 'gallery-section';

  const galleryLabel = document.createElement('div');
  galleryLabel.className = 'gallery-label';
  galleryLabel.textContent = 'Recent';

  const grid = document.createElement('div');
  grid.className = 'gallery-grid';

  gallerySection.appendChild(galleryLabel);
  gallerySection.appendChild(grid);
  root.appendChild(gallerySection);

  // ── Generate handler ──────────────────────────────────────────────────────
  btn.onclick = async () => {
    if (isLoading) return;
    const basePrompt = ta.value.trim();
    if (!basePrompt) {
      errEl.textContent = 'プロンプトを入力してください。';
      ta.focus();
      return;
    }
    errEl.textContent = '';
    isLoading = true;
    btn.disabled = true;
    btn.classList.add('loading');

    // Shimmer placeholder
    const shimmer = document.createElement('div');
    shimmer.className = 'shimmer-card';
    // aspect-ratio from selection
    const [w, h] = selectedAspect.split(':').map(Number);
    shimmer.style.aspectRatio = `${w}/${h}`;
    grid.prepend(shimmer);

    try {
      const focalNum = typeof cameraState.focal === 'string'
        ? parseInt(cameraState.focal, 10)
        : cameraState.focal;

      const fullPrompt = buildNanoBananaPrompt(
        basePrompt,
        cameraState.camera,
        cameraState.lens,
        focalNum,
        cameraState.aperture,
      );

      const res = await generateImage({
        prompt: fullPrompt,
        aspect_ratio: selectedAspect,
        output_mime_type: 'image/jpeg',
      });

      shimmer.remove();
      grid.prepend(createImageCard(res.url, basePrompt));

      // Ensure gallery label is visible
      galleryLabel.style.display = 'block';
    } catch (e) {
      shimmer.remove();
      errEl.textContent = e?.message || String(e);
    } finally {
      isLoading = false;
      btn.disabled = false;
      btn.classList.remove('loading');
    }
  };

  return root;
}

// ── Image card factory ───────────────────────────────────────────────────────
function createImageCard(url, prompt) {
  const card = document.createElement('div');
  card.className = 'img-card';

  const img = document.createElement('img');
  img.src = url;
  img.alt = prompt;
  img.loading = 'lazy';

  const overlay = document.createElement('div');
  overlay.className = 'img-card-overlay';

  // Download button
  const dlBtn = document.createElement('button');
  dlBtn.className = 'img-action-btn';
  dlBtn.textContent = '↓ 保存';
  dlBtn.onclick = (e) => {
    e.stopPropagation();
    const a = document.createElement('a');
    a.href = url;
    a.download = `nanobana-${Date.now()}.jpg`;
    a.click();
  };

  // Copy prompt button
  const cpBtn = document.createElement('button');
  cpBtn.className = 'img-action-btn';
  cpBtn.textContent = '📋 プロンプト';
  cpBtn.onclick = async (e) => {
    e.stopPropagation();
    await navigator.clipboard.writeText(prompt).catch(() => {});
    cpBtn.textContent = '✓ コピー済み';
    setTimeout(() => { cpBtn.textContent = '📋 プロンプト'; }, 2000);
  };

  overlay.appendChild(dlBtn);
  overlay.appendChild(cpBtn);
  card.appendChild(img);
  card.appendChild(overlay);

  return card;
}
