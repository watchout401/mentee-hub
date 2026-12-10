/* Mentee Hub sync script.
   Runs as a bookmarklet on two LPU pages (while you are logged in):
     1. ums.lpu.in  -> Student Counselling page  : reads the mentee list
     2. erp.lpu.in  -> Student Academic Details  : reads profile, attendance, result, placement
   Data is sent ONLY to your Mentee Hub tab via postMessage. Nothing is uploaded anywhere. */
(async () => {
  const SITE = '__SITE__';
  const SITE_ORIGIN = new URL(SITE).origin;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const host = location.hostname;

  // ---------- small overlay ----------
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;width:340px;background:#111827;color:#f9fafb;font:13px/1.45 system-ui,sans-serif;border-radius:12px;padding:14px 16px;box-shadow:0 10px 30px rgba(0,0,0,.35)';
  box.innerHTML = '<b>Mentee Hub sync</b><div id="mh-msg" style="margin-top:6px">Starting…</div><div style="height:6px;background:#374151;border-radius:3px;margin-top:10px"><div id="mh-bar" style="height:6px;width:0;background:#f97316;border-radius:3px;transition:width .3s"></div></div><button id="mh-stop" style="margin-top:10px;background:#374151;color:#fff;border:0;border-radius:6px;padding:4px 10px;cursor:pointer">Stop</button>';
  document.body.appendChild(box);
  let stopped = false;
  box.querySelector('#mh-stop').onclick = () => { stopped = true; say('Stopped.'); };
  const say = t => (box.querySelector('#mh-msg').textContent = t);
  const bar = p => (box.querySelector('#mh-bar').style.width = Math.round(p * 100) + '%');

  // ---------- connect to the Mentee Hub tab ----------
  // separate popup window so this UMS/ERP tab stays visible (background tabs get throttled by Chrome)
  const win = window.open(SITE + '#bridge', 'menteehub', 'popup,width=1150,height=820,left=40,top=40');
  if (!win) { say('Popup blocked. Allow popups for this site and click the bookmark again.'); return; }
  let hello = null;
  const onMsg = e => { if (e.origin === SITE_ORIGIN && e.data && e.data.mh === 'hello') hello = e.data; };
  window.addEventListener('message', onMsg);
  for (let i = 0; i < 60 && !hello; i++) { try { win.postMessage({ mh: 'ping' }, SITE_ORIGIN); } catch (e) {} await sleep(500); }
  if (!hello) { say('Could not reach Mentee Hub. Open the Mentee Hub site once, then try again.'); return; }
  const send = data => win.postMessage(Object.assign({ mh: 'data' }, data), SITE_ORIGIN);
  window.focus();

  // ---------- 1. UMS: mentee list ----------
  if (host === 'ums.lpu.in') {
    if (!/frmStudentCounselling/i.test(location.pathname)) {
      say('Opening Student Counselling page… click the bookmark again there.');
      location.href = '/lpuums/frmStudentCounselling.aspx';
      return;
    }
    const rows = [...document.querySelectorAll('tr')].filter(r => r.querySelectorAll('tr').length === 0 && r.cells.length >= 6 && /^1\d{7}$/.test((r.cells[2].innerText || '').trim()));
    const list = rows.map(r => {
      const c = [...r.cells].map(x => x.innerText.replace(/\s+/g, ' ').trim());
      return { reg: c[2], name: c[3], program: c[4], mentoringType: c[5], meetingStatus: c[6] || '' };
    });
    if (!list.length) { say('No mentees found on this page.'); return; }
    send({ kind: 'menteeList', list, at: Date.now() });
    bar(1);
    say(list.length + ' mentees sent to Mentee Hub. Next: open ERP Student Academic Details and click the bookmark again.');
    return;
  }

  // ---------- 2. ERP: per-student details ----------
  if (host === 'erp.lpu.in') {
    if (!/studentacademicdetails/i.test(location.pathname)) {
      say('Opening Student Academic Details… click the bookmark again there.');
      location.href = '/dashboard/staff/examination/masters/studentacademicdetails';
      return;
    }
    const regs = (hello.regs || []);
    if (!regs.length) { say('Mentee Hub has no mentee list yet. First run this bookmark on UMS → Student Counselling.'); return; }

    const text = () => document.body.innerText;
    const tabText = () => { const t = text(); const i = t.indexOf('COMMUNICATION HISTORY'); return i >= 0 ? t.slice(i + 21) : t; };
    const clickTab = name => { const t = [...document.querySelectorAll('[role=tab]')].find(x => x.innerText.trim() === name); if (t) t.click(); return !!t; };
    // wait until content contains marker and stops changing
    const settle = async (marker, max = 9000) => {
      let last = '', same = 0;
      for (let w = 0; w < max; w += 400) {
        await sleep(400);
        const t = tabText();
        if ((!marker || t.includes(marker)) && !/Loading/i.test(t.slice(0, 200))) {
          if (t === last) { if (++same >= 3) return t; } else { same = 0; last = t; }
        }
      }
      return tabText();
    };
    const search = async reg => {
      const inp = document.querySelector('input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, reg);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const btn = [...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Search');
      btn.click();
      for (let i = 0; i < 40; i++) { await sleep(400); if (text().includes('VID:' + reg)) return true; }
      return false;
    };
    const m = (re, s, g = 1) => { const x = s.match(re); return x ? x[g].trim() : ''; };
    const num = v => (v === '' || v == null || isNaN(+v)) ? null : +v;

    const parseHeader = () => {
      const t = text();
      const a = t.indexOf('VID:'), b = t.indexOf('PROFILE', a);
      const h = t.slice(Math.max(0, a - 120), b);
      const lines = h.split('\n').map(s => s.trim()).filter(Boolean);
      const vi = lines.findIndex(l => l.startsWith('VID:'));
      const pct = lines.find((l, i) => /^\d+%$/.test(l) && lines[i + 1] === 'Attendance');
      const cg = lines.indexOf('CGPA:');
      const st = lines.indexOf('Status');
      return {
        name: lines[vi - 1] || '',
        program: m(/P\d+\s*:\s*([^\n]+)/, h),
        batch: m(/Batch:\s*(\S+)/, h),
        section: m(/Section:\s*(\S+)/, h),
        cgpa: cg >= 0 ? num(lines[cg + 1]) : null,
        attendancePct: pct ? num(pct.replace('%', '')) : null,
        status: st > 0 ? lines[st - 1] : ''
      };
    };
    const parseProfile = t => {
      const contact = who => {
        const x = t.match(new RegExp('\\n' + who + '\\n([^\\n]*)\\n([^\\n]*)'));
        if (!x) return { email: '', phone: '' };
        const vals = [x[1], x[2]].map(s => s.trim());
        return { email: vals.find(v => v.includes('@')) || '', phone: (vals.find(v => /^\+?\d[\d\s-]{8,}$/.test(v)) || '').replace(/\D/g, '').slice(-10) };
      };
      return {
        phone: m(/Contact\s*:\s*(\d{10})/, t),
        email: m(/Email\s*:\s*(\S+@\S+)/, t),
        hostel: m(/Hostel\s*:\s*([^\t\n]+?)(?:\s{2,}|\t|\n|$)/, t),
        feeBalance: num(m(/Fee Balance\s*:\s*(-?[\d.]+)/, t)),
        father: Object.assign({ name: m(/Father Name\s*:\s*([^\t\n]+?)(?:\s+Mother Name|\t|\n|$)/, t) }, contact('FATHER')),
        mother: Object.assign({ name: m(/Mother Name\s*:\s*([^\t\n]+)/, t) }, contact('MOTHER')),
        guardian: contact('GUARDIAN'),
        tenth: num(m(/\n10th\n[\s\S]*?Percentage:\s*([\d.]+)%/, t)),
        twelfth: num(m(/\n10\+2\n[\s\S]*?Percentage:\s*([\d.]+)%/, t))
      };
    };
    const parseAttendance = t => {
      const lines = t.split('\n').map(s => s.trim()).filter(Boolean);
      const terms = []; let cur = null;
      for (let i = 0; i < lines.length; i++) {
        const tm = lines[i].match(/^Term:\s*(\S+)/);
        if (tm) { cur = { term: tm[1], pct: num((lines[i + 1] || '').replace('%', '')), courses: [] }; terms.push(cur); continue; }
        const am = lines[i].match(/^(\d+) attended \/ (\d+) delivered/);
        if (am && cur) cur.courses.push({ code: lines[i - 2], pct: num((lines[i - 1] || '').replace('%', '')), attended: +am[1], delivered: +am[2] });
      }
      // ERP lists one term in several blocks (regular courses, then PEP/placement training).
      // Use the block with the most courses as the term's attendance and keep the rest as PEP.
      const lastCode = terms.length ? terms[terms.length - 1].term : null;
      const same = terms.filter(x => x.term === lastCode);
      const main = same.slice().sort((a, b) => b.courses.length - a.courses.length)[0];
      const rest = same.filter(x => x !== main);
      const sum = (arr, k) => arr.reduce((s, c) => s + c[k], 0);
      const pepCourses = rest.flatMap(x => x.courses);
      const pep = pepCourses.length ? { pct: rest.length === 1 ? rest[0].pct : Math.round(sum(pepCourses, 'attended') * 100 / Math.max(1, sum(pepCourses, 'delivered'))), courses: pepCourses } : null;
      return { terms, currentTerm: main ? { term: main.term, pct: main.pct, attended: sum(main.courses, 'attended'), delivered: sum(main.courses, 'delivered'), courses: main.courses, pep } : null };
    };
    const parseResult = t => {
      const out = []; const re = /📚\s*\n?\s*([A-Z]{2,4}\d{2,4}[A-Z]?):([^\n]+)\n\s*ETT:\s*([^\n]+)\n\s*Total:\s*([^\n]+)/g; let x;
      while ((x = re.exec(t))) out.push({ code: x[1], name: x[2].trim(), ett: x[3].trim(), total: x[4].trim() });
      return { term: m(/Marks Distribution of Term:\s*([^\n]+)/, t), courses: out };
    };
    const parsePlacement = t => {
      const blk = m(/Placements\n([\s\S]*?)(Training & Placement Coordinators|$)/, t);
      const lines = blk.split('\n').map(s => s.trim()).filter(Boolean);
      const offers = [];
      for (let i = 0; i < lines.length; i++) {
        if (/^(PLACED|SELECTED|NOT PLACED|SHORTLISTED|APPLIED|REJECTED)/i.test(lines[i])) {
          offers.push({ company: lines.slice(Math.max(0, i - 5), i).find(l => l.length > 2 && !/^Batch|^\d{2} \w{3} \d{4}$|^Placement$|^Internship/i.test(l)) || '', date: lines.slice(Math.max(0, i - 3), i).find(l => /^\d{2} \w{3} \d{4}$/.test(l)) || '', status: lines[i] });
        }
      }
      return { placed: offers.some(o => /^PLACED|^SELECTED/i.test(o.status)), offers };
    };

    let done = 0, failed = [];
    for (const reg of regs) {
      if (stopped) break;
      say('Fetching ' + reg + '  (' + (done + 1) + '/' + regs.length + ')');
      try {
        if (!(await search(reg))) throw new Error('not found');
        clickTab('PROFILE');
        const prof = await settle('Qualification Details', 7000);
        const rec = Object.assign({ reg }, parseHeader(), parseProfile('\n' + prof));
        if (clickTab('ATTENDANCE')) rec.attendance = parseAttendance(await settle('Course wise attendance'));
        if (clickTab('RESULT')) rec.result = parseResult(await settle('Marks'));
        if (clickTab('PLACEMENT')) rec.placement = parsePlacement(await settle('Placement', 6000));
        rec.syncedAt = Date.now();
        send({ kind: 'student', student: rec });
      } catch (e) { failed.push(reg); }
      done++; bar(done / regs.length);
    }
    send({ kind: 'syncDone', at: Date.now(), done, failed });
    say((stopped ? 'Stopped. ' : 'Done! ') + (done - failed.length) + ' students updated' + (failed.length ? ', ' + failed.length + ' failed: ' + failed.join(', ') : '') + '. Switch to the Mentee Hub tab.');
    return;
  }

  say('Run this bookmark on UMS (Student Counselling) or ERP (Student Academic Details).');
})();
