/* No libraries and no tracking. */
(() => {
  const $ = id => document.getElementById(id)
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

  /* ── Menu ─────────────────────────────────────────────── */
  const nav = $('nav'), menu = document.querySelector('.menu')
  const setMenu = open => { nav.classList.toggle('open', open); menu.setAttribute('aria-expanded', open) }
  menu.addEventListener('click', () => setMenu(!nav.classList.contains('open')))
  nav.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false) })
  addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('open')) { setMenu(false); menu.focus() } })

  /* ── The challenge ────────────────────────────────────────
     Prices are in R, the distance from entry to stop: stop -1, target +2.
     The ending is a fair coin flip, decided when the trade starts. */
  const LENGTH = 18, N = 150, STOP = -1, TARGET = 2, COOL = 10
  const game = $('game'), canvas = $('chart'), g = canvas.getContext('2d')
  const C = { teal: '#36e2c4', blue: '#3ba9f5', purple: '#8b7cf6', lime: '#b6f26b', red: '#ff5b6a', mute: '#a3b2c7', white: '#f4f8fc' }
  let W = 0, H = 0, path = [], state = 'idle', locked = false, time = 0, closedAt = null, coolUntil = 0, doors = 0, heat = 0, last = 0, frame = 0, visible = true, message = ''

  const rand = (a, b) => a + Math.random() * (b - a)
  function makePath(win) {
    const mid = win
      ? [[.55, .35], [.64, .05], [.78, 1.3], [.86, 1.05], [1, TARGET]]
      : [[.55, .3], [.65, -.25], [.75, .1], [.88, -.62], [1, STOP]]
    const pts = [[0, 0], [.11, rand(.35, .6)], [.2, rand(0, .2)], [.37, rand(-.9, -.78)], [.45, rand(-.65, -.5)], ...mid]
    const out = []
    for (let i = 0; i < N; i++) {
      const x = i / (N - 1), k = Math.max(1, pts.findIndex(p => p[0] >= x))
      const [a, b] = [pts[k - 1], pts[k]], f = (x - a[0]) / (b[0] - a[0])
      const y = a[1] + (b[1] - a[1]) * f + (i && i < N - 1 ? rand(-.075, .075) : 0)
      out.push(i === N - 1 ? pts.at(-1)[1] : Math.min(TARGET - .06, Math.max(STOP + .05, y)))
    }
    return out
  }
  const priceAt = t => {
    const i = Math.min(N - 1, Math.max(0, t / LENGTH * (N - 1))), a = Math.floor(i)
    return path[a] + ((path[a + 1] ?? path[a]) - path[a]) * (i - a)
  }
  const fmt = r => `${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(2)}R`
  const say = text => { if (text !== message) $('status').textContent = message = text }

  function show(panel) { for (const id of ['veil', 'ask', 'cool']) $(id).hidden = id !== panel }
  function start(withLock) {
    path = makePath(Math.random() < .5); state = 'running'; locked = withLock; time = 0; closedAt = null; doors = 0; heat = 0
    game.dataset.mode = withLock ? 'locked' : 'free'; game.dataset.mood = ''
    $('ask').reset(); $('confirm').disabled = true
    $('game-title').textContent = withLock ? 'Now it’s locked' : 'Can you leave it alone?'
    $('close').textContent = withLock ? 'Ask to close' : 'Close'; $('close').disabled = false
    show(null); say(withLock ? 'MT5 is closed. Your stop and target are still working.' : 'You’re in. The plan says do nothing.')
    $('close').focus({ preventScroll: true }); run()
  }
  function closeNow() {
    closedAt = time; state = 'ghost'; $('close').disabled = true; $('close').textContent = 'Closed'; game.dataset.mood = ''
    show(null); say('Closed. Here’s what the plan would have done.')
  }
  function finish() {
    const end = path.at(-1), hit = end > 0 ? 'target' : 'stop'; let text
    state = 'done'; game.dataset.mood = ''; $('close').disabled = true
    if (closedAt !== null) {
      const at = priceAt(closedAt), held = closedAt.toFixed(1)
      text = locked ? `You talked yourself out, but you had to write it down and wait ${COOL} seconds first. The plan went on to hit its ${hit}.`
        : `You lasted ${held} seconds and closed at ${fmt(at)}. The plan went on to hit its ${hit}, ${fmt(end)}.` + (end < at ? ' Closing helped this time. It won’t always.' : '')
    } else text = locked ? `It hit its ${hit}, ${fmt(end)}, and you never had to fight yourself over it.`
      : `You left it alone. It hit its ${hit}, ${fmt(end)}. Either way, it was your plan.`
    $('veil-text').textContent = text
    $('start').textContent = 'Go again'; $('start-locked').hidden = false
    $('start').className = locked ? 'btn' : 'btn btn-line'; $('start-locked').className = locked ? 'btn btn-line' : 'btn'
    $('start-locked').textContent = locked ? 'Lock it again' : 'Try it locked'
    show('veil'); say('Simulated prices. The ending is a coin flip and says nothing about real results.')
    if (game.contains(document.activeElement) || document.activeElement === document.body) (locked ? $('start') : $('start-locked')).focus({ preventScroll: true })
  }
  const keep = () => { state = 'running'; show(null); say('Good. Back to doing nothing.'); $('close').disabled = false; $('close').focus({ preventScroll: true }) }
  $('start').addEventListener('click', () => start(false))
  $('start-locked').addEventListener('click', () => start(true))
  $('close').addEventListener('click', () => {
    if (state !== 'running') return
    if (!locked) return closeNow()
    $('close').disabled = true; show('ask'); say('The market keeps moving while you explain.'); document.querySelector('.ask-kind input').focus({ preventScroll: true })
  })
  $('ask').addEventListener('input', () => { $('confirm').disabled = !new FormData($('ask')).get('kind') || $('why').value.trim().length < 20 })
  $('ask').addEventListener('submit', e => { e.preventDefault(); if ($('confirm').disabled) return; state = 'cooling'; coolUntil = time + COOL; show('cool'); say('The real app waits 60 seconds unless you change it.'); $('cool-keep').focus({ preventScroll: true }) })
  $('keep').addEventListener('click', keep); $('cool-keep').addEventListener('click', keep)

  function hexagon(x, y, r) { g.beginPath(); for (let i = 0; i < 6; i++) g.lineTo(x + r * Math.sin(i * Math.PI / 3), y - r * Math.cos(i * Math.PI / 3)); g.closePath() }
  function drawDoors(k) {
    const cx = W / 2, cy = H / 2, R = Math.hypot(W, H) * .62, cols = [C.teal, C.blue, C.purple, C.purple, C.blue, C.teal]
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3, b = a + Math.PI / 3, m = a + Math.PI / 6, d = (1 - k) * R
      g.save(); g.translate(Math.sin(m) * d, -Math.cos(m) * d); g.beginPath(); g.moveTo(cx, cy)
      g.lineTo(cx + R * Math.sin(a), cy - R * Math.cos(a)); g.lineTo(cx + R * Math.sin(b), cy - R * Math.cos(b)); g.closePath()
      g.fillStyle = '#0e1a2ee0'; g.fill(); g.strokeStyle = cols[i]; g.lineWidth = 2; g.globalAlpha = .75; g.stroke(); g.restore()
    }
    if (k < .98 || state === 'cooling') return
    hexagon(cx, cy, 58); g.fillStyle = '#070d1a'; g.fill(); g.strokeStyle = C.blue; g.lineWidth = 2.5; g.stroke()
    g.fillStyle = C.white; g.beginPath(); g.roundRect(cx - 17, cy - 5, 34, 26, 6); g.fill()
    g.strokeStyle = C.white; g.lineWidth = 5; g.beginPath(); g.arc(cx, cy - 7, 10.5, Math.PI, 0); g.stroke()
  }
  function draw() {
    g.clearRect(0, 0, W, H); const top = 34, bottom = H - 34, y = r => bottom - (r + 1.25) / (TARGET + 1.5) * (bottom - top)
    if (heat > .01) { const f = g.createRadialGradient(W / 2, H, 0, W / 2, H, W * .8); f.addColorStop(0, `rgba(255,70,90,${.32 * heat})`); f.addColorStop(1, 'rgba(255,70,90,0)'); g.fillStyle = f; g.fillRect(0, 0, W, H) }
    g.font = '500 13px Mono, monospace'; g.textBaseline = 'bottom'
    for (const [r, name, col] of [[TARGET, 'Target', C.lime], [0, 'Entry', C.blue], [STOP, 'Stop', C.red]]) {
      g.strokeStyle = col; g.globalAlpha = .6; g.lineWidth = 1.5; g.setLineDash([7, 7]); g.beginPath(); g.moveTo(0, y(r)); g.lineTo(W, y(r)); g.stroke(); g.setLineDash([])
      g.globalAlpha = 1; g.fillStyle = col; g.fillText(name, 12, y(r) - 5)
    }
    const right = W - 26, x = t => 78 + (right - 78) * t / LENGTH, step = LENGTH / (N - 1)
    const line = (from, to, col, dash) => {
      g.beginPath(); g.moveTo(x(from), y(priceAt(from))); for (let t = Math.ceil(from / step) * step; t < to; t += step) g.lineTo(x(t), y(priceAt(t))); g.lineTo(x(to), y(priceAt(to)))
      g.strokeStyle = col; g.lineJoin = 'round'; g.lineWidth = 3; g.setLineDash(dash ? [2, 7] : []); g.lineCap = 'round'
      if (!dash) { g.save(); g.globalAlpha = .22; g.lineWidth = 11; g.stroke(); g.restore() } g.stroke(); g.setLineDash([])
    }
    const cut = closedAt ?? time; line(0, Math.min(cut, time), closedAt !== null || heat > .5 ? C.red : C.teal)
    if (closedAt !== null) { line(closedAt, time, C.mute, true); const a = x(closedAt), b = y(priceAt(closedAt)); g.fillStyle = C.red; g.beginPath(); g.arc(a, b, 9, 0, 7); g.fill(); g.strokeStyle = C.white; g.lineWidth = 2.5; g.beginPath(); g.moveTo(a - 3.5, b - 3.5); g.lineTo(a + 3.5, b + 3.5); g.moveTo(a + 3.5, b - 3.5); g.lineTo(a - 3.5, b + 3.5); g.stroke() }
    const px = x(time), py = y(priceAt(time)), beat = calm ? 0 : Math.abs(Math.sin(performance.now() / (heat > .5 ? 190 : 420)))
    g.fillStyle = heat > .5 ? '#ff5b6a44' : '#36e2c444'; g.beginPath(); g.arc(px, py, 9 + 9 * beat, 0, 7); g.fill(); g.fillStyle = C.white; g.beginPath(); g.arc(px, py, 5.5, 0, 7); g.fill()
    if (doors > 0) drawDoors(1 - (1 - doors) ** 3)
  }
  function tick(now) {
    frame = 0; const dt = Math.min(.05, (now - last) / 1000 || 0); last = now
    if (state === 'running' || state === 'cooling' || state === 'ghost') time = Math.min(LENGTH, time + dt * (state === 'ghost' ? 5 : 1))
    const p = priceAt(closedAt ?? time), live = state === 'running' || state === 'cooling'
    heat += ((live && !locked && p < -.35 ? 1 : 0) - heat) * Math.min(1, dt * 3)
    doors += ((locked && live ? 1 : 0) - doors > 0 ? 1 : -1) * dt * 2.4; doors = Math.max(0, Math.min(1, doors)); if (calm) doors = locked && live ? 1 : 0
    if (live) {
      game.dataset.mood = heat > .5 ? 'bad' : ''
      if (state === 'running' && $('ask').hidden && time > .8) say(locked ? (time < LENGTH * .5 ? 'MT5 is closed. Your stop and target are still working.' : 'Still locked. Go make a coffee.')
        : p < -.7 ? 'It’s nearly at your stop. Close is right there.' : p < -.35 ? 'It’s going against you.' : p > .9 ? 'It’s in profit. Take it now? The plan says wait.' : 'The plan says do nothing.')
    }
    if (state !== 'idle') { $('clock').textContent = `${(closedAt ?? time).toFixed(1)}s`; const o = $('pl'); o.textContent = fmt(p); o.className = p > .005 ? 'up' : p < -.005 ? 'down' : '' }
    if (state === 'cooling') { const left = Math.ceil(coolUntil - time); $('cool-n').textContent = Math.max(0, left); if (left <= 0) closeNow() }
    if (time >= LENGTH && state !== 'done' && state !== 'idle') finish()
    draw()
    if ((state !== 'idle' && state !== 'done' || doors > 0 || heat > .01) && visible) run()
  }
  function run() { if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick) } }
  function size() { const d = Math.min(2, devicePixelRatio || 1), b = canvas.getBoundingClientRect(); W = b.width; H = b.height; canvas.width = W * d; canvas.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); draw() }
  path = makePath(true); time = LENGTH * .3
  new ResizeObserver(size).observe(canvas); document.fonts?.ready.then(draw)
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && state !== 'idle' && state !== 'done') run() }).observe(canvas)   // pauses off screen

  /* ── Film: nothing is downloaded until Play ───────────── */
  $('play').addEventListener('click', () => {
    const v = document.createElement('video'), tall = matchMedia('(max-width: 640px)').matches
    v.src = `./media/film-${tall ? 'portrait' : 'landscape'}.mp4`; v.controls = v.playsInline = v.autoplay = true
    v.setAttribute('aria-label', 'Trade Helper film'); $('player').replaceChildren(v); v.focus(); v.play().catch(() => {})
  })

  /* ── How it works: the hexagon closes as you scroll ───── */
  const stage = document.querySelector('.stage'), steps = [...document.querySelectorAll('.steps li')], shots = [...stage.querySelectorAll('img')], fill = stage.querySelector('.fill')
  const onScroll = () => {
    const mid = innerHeight / 2, first = steps[0].getBoundingClientRect(), end = steps.at(-1).getBoundingClientRect()
    if (first.top > innerHeight || end.bottom < 0) return
    const a = first.top + first.height / 2, b = end.top + end.height / 2
    fill.style.setProperty('--p', Math.max(.04, Math.min(1, (mid - a) / (b - a))).toFixed(3))
    let i = steps.findIndex(s => s.getBoundingClientRect().bottom > mid); if (i < 0) i = steps.length - 1
    if (stage.dataset.step !== String(i)) { stage.dataset.step = i; shots.forEach((s, n) => s.classList.toggle('on', n === i)) }
  }
  addEventListener('scroll', onScroll, { passive: true }); addEventListener('resize', onScroll); onScroll()

  /* ── Screens tabs ─────────────────────────────────────── */
  const tabs = [...document.querySelectorAll('[role=tab]')], shot = $('shot')
  const pick = t => { tabs.forEach(x => { x.setAttribute('aria-selected', x === t); x.tabIndex = x === t ? 0 : -1 }); const im = shot.querySelector('img'); im.src = t.dataset.img; im.alt = t.dataset.alt; shot.setAttribute('aria-labelledby', t.id) }
  tabs.forEach((t, i) => { t.addEventListener('click', () => pick(t)); t.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const n = tabs[(i + 1) % tabs.length]; pick(n); n.focus() } }) })

  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('cmd').textContent); $('copy').textContent = 'Copied' }
    catch { getSelection().selectAllChildren($('cmd')); $('copy').textContent = 'Press Ctrl+C' }
    setTimeout(() => { $('copy').textContent = 'Copy' }, 1800)
  })
})()
