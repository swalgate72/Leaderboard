// ================================================================
// LEADERBOARD — js/course-check.js
// The check screen for a provisional course: its full card, and the
// player's answer (looks right, something's wrong, or use it for now).
// Also the badge every page shows for one.
// ================================================================
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PHOTO_MAX = 880 * 1024;   // characters; the server takes up to 900 KB

export const BADGE = 'Provisional — awaiting validation';
export const badgeHtml = `<em class="prov-tag">${BADGE}</em>`;

/** One tee's card: nine holes a table, then the totals. */
export function teeCard(t) {
  const n = t.par.length, has = v => v != null && v !== '' && Number(v) > 0, sum = a => a.reduce((x, y) => x + (Number(y) || 0), 0);
  const yards = Array.isArray(t.yards) && t.yards.some(has) ? t.yards : null;
  const nine = (from, name) => {
    const at = Array.from({ length: 9 }, (_, i) => from + i), row = (k, a, total) => `<tr><th scope="row">${k}</th>${at.map(i => `<td>${has(a[i]) ? esc(a[i]) : '–'}</td>`).join('')}<td><b>${total}</b></td></tr>`;
    return `<table class="cc-table"><thead><tr><th scope="col">Hole</th>${at.map(i => `<th scope="col">${i + 1}</th>`).join('')}<th scope="col">${name}</th></tr></thead><tbody>
      ${row('Par', t.par, sum(at.map(i => t.par[i])))}${row('SI', t.si, '')}${yards ? row('Yds', yards, sum(at.map(i => yards[i]))) : ''}</tbody></table>`;
  };
  return `${nine(0, n > 9 ? 'Out' : 'Total')}${n > 9 ? nine(9, 'In') : ''}
    <dl class="cc-facts"><div><dt>Par</dt><dd>${sum(t.par)}</dd></div><div><dt>Yards</dt><dd>${yards ? sum(yards).toLocaleString('en-GB') : 'Not known'}</dd></div>
      <div><dt>Course rating</dt><dd>${t.courseRating ?? 'Not known'}</dd></div><div><dt>Slope</dt><dd>${t.slopeRating ?? 'Not known'}</dd></div></dl>`;
}

/** A photo small enough to send, as a JPEG data URL. */
async function smaller(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That photo could not be read. Please try another.')); i.src = url; });
    for (const [side, quality] of [[1800, .75], [1400, .7], [1000, .6], [700, .5]]) {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const out = c.toDataURL('image/jpeg', quality);
      if (out.length <= PHOTO_MAX) return out;
    }
    throw new Error('That photo is too large. Please try another.');
  } finally { URL.revokeObjectURL(url); }
}

/**
 * api: { check(id, version), report(id, body) }, refresh() fetches the player's courses again,
 * toast(text), latest(id) the course as this phone holds it now. Returns open(course, { use }): use(), when given, carries on to play the course.
 */
export function createCourseCheck({ api, refresh, toast, latest }) {
  const modal = document.getElementById('modal-course-check'), box = document.getElementById('cc-body'), title = document.getElementById('cc-title');
  const close = () => modal.classList.remove('open');
  document.getElementById('btn-cc-close').addEventListener('click', close);

  return function open(course, { use = null } = {}) {
    let tee = 0, photo = null, draft = '';
    const id = course.sharedId, $ = s => box.querySelector(s);
    const say = (text, bad = true) => { const el = $('.cb-msg'); el.textContent = text; el.classList.toggle('is-bad', bad); };
    const carryOn = () => { close(); use?.(); };
    const failed = async e => {
      say(e.code === 'offline' || e.status === 0 || !navigator.onLine ? 'No connection, so we can’t save your answer now. You can still play the course and check it later.' : e.message || 'That didn’t work. Please try again.');
      if (!['course_changed', 'course_closed', 'not_found'].includes(e.code)) return;
      await refresh();
      const now = latest(id);
      if (e.code !== 'course_changed' || !now || now.version === course.version || !box.isConnected) return;
      // Show the corrected card, so the next answer is about that one. What they were writing is kept.
      draft = $('#cc-note')?.value ?? draft;
      course = now; tee = Math.min(tee, course.tees.length - 1);
      card(); box.scrollTop = 0;
      say('The card has just been corrected. This is the new one, so please check it again.');
    };
    const send = async (btn, busy, run, done) => {
      const text = btn.textContent;
      btn.disabled = true; btn.textContent = busy; say('', false);
      try { await run(); } catch (e) { btn.disabled = false; btn.textContent = text; await failed(e); return; }
      await refresh(); done();
    };

    const card = () => {
      title.textContent = 'Check this course';
      const t = course.tees[tee];
      box.innerHTML = `<h3 class="cc-name">${esc(course.name)}</h3>${course.location ? `<p class="cc-where">${esc(course.location)}</p>` : ''}${badgeHtml}
        <p class="card-text">${course.checked ? 'You said this card looks right. We are validating it now.' : 'Please check this against the club’s scorecard. Until we have validated it, only you and players in games you set up on it can see it.'}</p>
        <div class="su-seg cc-tees">${course.tees.map((x, i) => `<button type="button" data-tee="${i}" class="${i === tee ? 'active' : ''}" aria-pressed="${i === tee}">${esc(x.name)}</button>`).join('')}</div>
        ${teeCard(t)}
        <div class="stack cc-acts">${course.checked ? '' : '<button type="button" class="btn btn-primary btn-full" data-ok>Looks right</button>'}
          <button type="button" class="btn btn-ghost btn-full" data-wrong>Something’s wrong</button>
          ${course.checked ? (use ? '<button type="button" class="btn btn-primary btn-full" data-use>Use this course</button>' : '') : '<button type="button" class="btn btn-ghost btn-full" data-use>Use now, check later</button>'}</div>
        <div class="cb-msg" role="status" aria-live="polite"></div>`;
      box.querySelectorAll('[data-tee]').forEach(b => b.addEventListener('click', () => { tee = Number(b.dataset.tee); const top = box.scrollTop; card(); box.scrollTop = top; }));
      $('[data-ok]')?.addEventListener('click', e => send(e.target, 'Saving…', () => api.check(id, course.version), () => { toast('Thanks. We’ll validate it next.'); carryOn(); }));
      $('[data-wrong]').addEventListener('click', wrong);
      $('[data-use]')?.addEventListener('click', carryOn);
    };

    const wrong = () => {
      title.textContent = 'What’s wrong?';
      photo = null;
      box.innerHTML = `<p class="card-text">Tell us what your card says and we’ll correct it. You can still play the course.</p>
        <div class="cc-pick"><label class="su-field"><span>Tee</span><select id="cc-tee"><option value="">All tees</option>${course.tees.map((t, i) => `<option${i === tee ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
          <label class="su-field"><span>Hole</span><select id="cc-hole"><option value="">Whole card</option>${course.tees[tee].par.map((_, i) => `<option value="${i + 1}">Hole ${i + 1}</option>`).join('')}</select></label></div>
        <label class="su-field"><span>What should it say?</span><textarea id="cc-note" rows="3" maxlength="500" placeholder="e.g. par 5, stroke index 7, 498 yards">${esc(draft)}</textarea></label>
        <label class="su-field"><span>Photo of the card (optional)</span><input id="cc-photo" type="file" accept="image/*"></label>
        <p class="crq-hint">The photo is deleted once the course is corrected or validated. Please leave names and scores out of it.</p>
        <div class="stack"><button type="button" class="btn btn-primary btn-full" data-send>Send</button><button type="button" class="btn btn-ghost btn-full" data-back>Back to the card</button></div>
        <div class="cb-msg" role="status" aria-live="polite"></div>`;
      box.scrollTop = 0;
      $('[data-back]').addEventListener('click', card);
      $('#cc-photo').addEventListener('change', async e => {
        photo = null; const f = e.target.files[0]; if (!f) return;
        say('Getting the photo ready…', false);
        try { photo = await smaller(f); say('Photo added.', false); } catch (err) { e.target.value = ''; say(err.message); }
      });
      $('[data-send]').addEventListener('click', e => {
        const note = $('#cc-note').value.trim();
        if (note.length < 2 && !photo) { say('Please say what is wrong, or add a photo of the card.'); $('#cc-note').focus(); return; }
        const body = { version: course.version, tee: $('#cc-tee').value || null, hole: Number($('#cc-hole').value) || null, note, ...(photo ? { photo } : {}) };
        send(e.target, 'Sending…', () => api.report(id, body), sent);
      });
    };

    const sent = () => {
      title.textContent = 'Thanks';
      box.innerHTML = `<p class="card-text">We’ll correct the card and it will update on this phone. Rounds you have already started keep the card they began with.</p>
        <div class="stack"><button type="button" class="btn btn-primary btn-full" data-use>${use ? 'Use the course as it is' : 'Done'}</button></div>`;
      $('[data-use]').addEventListener('click', carryOn);
    };

    card();
    modal.classList.add('open');
    box.scrollTop = 0;
  };
}
