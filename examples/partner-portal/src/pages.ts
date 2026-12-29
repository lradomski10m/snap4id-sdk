/** The portal's HTML, in Polish: a fictional driving school. Every value from outside goes through `escape`. */
import type { PortalConfig } from './config';
import type { PortalData } from './state';
import { STUDENTS, type Student } from './students';

/** The ways of integrating: HTML attributes (window or inline), the portal's own window, the JavaScript API, or React. */
export const VIEWS = ['modal', 'inline', 'overlay', 'js', 'react'] as const;
export type View = (typeof VIEWS)[number];

const VIEW_NAMES: Record<View, string> = {
  modal: 'Okno',
  inline: 'Na stronie',
  overlay: 'Własne okno',
  js: 'JavaScript',
  react: 'React',
};
const PHOTO_BUTTON = 'Zrób zdjęcie do PKK';

const escape = (value: string): string => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function layout(title: string, body: string, head = ''): string {
  return `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · OSK Zakręt</title>
<link rel="stylesheet" href="/portal.css">
${head}
</head>
<body>
<header><a href="/" class="logo">OSK <strong>Zakręt</strong></a><a href="/office">Biuro</a></header>
<main>${body}</main>
<footer>Strona przykładowa: szkoła jazdy, kursanci i dane są zmyślone.</footer>
</body>
</html>`;
}

export function loginPage({ payment }: PortalConfig): string {
  const how = payment === 'partner' ? 'Zdjęcie opłaca szkoła w ramach pakietu.' : 'Za zdjęcie płacisz sam, online.';
  return layout(
    'Strefa kursanta',
    `<h1>Strefa kursanta</h1>
<p>Teoria, jazdy i dokumenty do egzaminu w jednym miejscu. Zdjęcie do profilu kandydata na kierowcę (PKK) zrobisz
bez wychodzenia z domu. ${how}</p>
<form method="post" action="/login" class="card">
<h2>Zaloguj się jako</h2>
${STUDENTS.map((s) => `<button name="student" value="${s.id}">${s.name}</button>`).join('\n')}
<p class="hint">Wersja pokazowa: bez hasła.</p>
</form>`,
  );
}

/** What the student has and pays: how many photos the package still holds. */
function packageNote({ payment }: PortalConfig, data: PortalData, student: Student): string {
  if (payment === 'snap4id') return 'Zdjęcie płacisz w okienku zdjęcia: kartą lub BLIKIEM.';
  const left = (data.grants[student.id] ?? []).filter((g) => g.state.status !== 'used').length;
  return `${student.packageNote} Zdjęcia do wykorzystania: ${left}.`;
}

/** The part of the student's page that changes while the photo is made; the page's script reloads it. */
export function photoStatus(config: PortalConfig, data: PortalData, student: Student): string {
  return `<p>${packageNote(config, data, student)}</p>${photoList(data, student)}`;
}

function photoList(data: PortalData, student: Student): string {
  const mine = Object.entries(data.jobs).filter(([, job]) => job.userId === student.id);
  const photos = mine.filter(([, job]) => job.files.length > 0);
  const waiting = Object.values(data.approvals).some((a) => a.userId === student.id);
  if (!photos.length) {
    return waiting
      ? '<p class="status wait">Zdjęcie czeka na akceptację biura.</p>'
      : '<p class="status">Zdjęcie: brak.</p>';
  }
  const list = photos.map(([jobId, job]) => {
    const links = job.files.map((name) => {
      const href = `/files/${escape(jobId)}/${escape(name)}`;
      const image = /\.(jpg|png)$/.test(name) ? `<img src="${href}" alt="">` : '';
      return `<li><a href="${href}" download>${image}<span>${escape(name)}</span></a></li>`;
    });
    return `<p class="status ok">Zdjęcie gotowe, zamówienie ${escape(job.orderCode ?? '')}.</p>
<ul class="files">${links.join('')}</ul>`;
  });
  return list.join('');
}

/** The photo block: how the school puts Snap4ID on its page. */
function photoWidget(config: PortalConfig, view: View, jobId: string | undefined): string {
  const unlockUrl = config.payment === 'partner' ? '/api/photo/unlock' : undefined;
  // Without a job id the script starts a new photo; with one it continues, also after a reload of this page.
  const data = (prefix: string) =>
    [
      `data-${prefix}="${escape(config.partnerId)}"`,
      unlockUrl ? `data-unlock-url="${unlockUrl}"` : '',
      jobId ? `data-job-id="${escape(jobId)}"` : '',
    ].join(' ');
  const button = `<button type="button" id="open-photo" ${data('partner')}>${PHOTO_BUTTON}</button>`;
  if (view === 'js') return button;
  if (view === 'overlay') {
    return `${button}
<dialog id="photo-dialog" aria-labelledby="photo-title">
<div class="dialog-header"><h2 id="photo-title">Zdjęcie do PKK</h2>
<button type="button" id="close-photo">Zamknij</button></div>
<div id="photo"></div>
</dialog>`;
  }
  if (view === 'react') {
    const settings = `data-origin="${escape(config.snap4idOrigin)}" data-label="${PHOTO_BUTTON}"`;
    return `<div id="react-photo" ${data('partner')} ${settings}></div>`;
  }
  const display = view === 'inline' ? 'data-display="inline"' : '';
  return `<div class="photo-widget" ${data('snap4id')} ${display} data-label="${PHOTO_BUTTON}"></div>`;
}

export function studentPage(config: PortalConfig, data: PortalData, student: Student, view: View): string {
  const unfinished = Object.entries(data.jobs)
    .filter(([, job]) => job.userId === student.id && !job.dropped && !job.files.length)
    .pop()?.[0];
  const tabs = VIEWS.map(
    (v) => `<a href="/student?view=${v}"${v === view ? ' aria-current="page"' : ''}>${VIEW_NAMES[v]}</a>`,
  );
  return layout(
    student.name,
    `<div class="title"><h1>Cześć, ${student.name.split(' ')[0]}!</h1>
<form method="post" action="/logout"><button class="link">Wyloguj</button></form></div>
<section class="card"><h2>Twój kurs</h2>
<p>${student.course}</p>
<ul class="checklist"><li class="done">Badanie lekarskie</li><li class="done">Teoria: 30 z 30 godzin</li>
<li>Jazdy: 12 z 30 godzin</li><li>Zdjęcie do PKK</li></ul></section>
<section class="card"><h2>Zdjęcie do PKK</h2>
<div id="photo-status">${photoStatus(config, data, student)}</div>
${photoWidget(config, view, unfinished)}
<nav class="views" aria-label="Sposób osadzenia (dla programistów)">${tabs.join('')}</nav>
</section>`,
    // React uses the npm package instead of the script.
    view === 'react'
      ? '<script src="/react-view.js" type="module"></script>'
      : `<script src="${config.snap4idOrigin}/web-embed/v1.js" async></script>
<script src="/${view === 'overlay' ? 'own-window' : 'student'}.js" type="module"></script>`,
  );
}

export function officePage(data: PortalData): string {
  const name = (id: string) => STUDENTS.find((s) => s.id === id)?.name ?? id;
  const states = { free: 'wolne', reserved: 'w trakcie', used: 'wykorzystane' } as const;
  const approvals = Object.values(data.approvals).map(
    (a) => `<li>${name(a.userId)} <code>${escape(a.jobId)}</code>
<form method="post" action="/office/approve"><input type="hidden" name="job" value="${escape(a.jobId)}">
<button>${a.granted ? 'Spróbuj ponownie' : 'Zatwierdź'}</button></form></li>`,
  );
  const grants = STUDENTS.map((s) => {
    const list = (data.grants[s.id] ?? []).map((g) => {
      const job = 'jobId' in g.state && g.state.jobId ? ` <code>${escape(g.state.jobId)}</code>` : '';
      return `<li><code>${escape(g.id)}</code> ${states[g.state.status]}${job}</li>`;
    });
    return `<li><strong>${s.name}</strong>
<form method="post" action="/office/grant"><button name="student" value="${s.id}">Dodaj zdjęcie</button></form>
<ul>${list.join('')}</ul></li>`;
  });
  const webhooks = Object.values(data.webhooks)
    .reverse()
    .map(
      (w) => `<tr><td>${escape(w.receivedAt)}</td><td><code>${escape(w.jobId)}</code></td>
<td>${escape(w.orderCode)}</td><td>${w.payment}</td><td>${w.deliveries}</td></tr>`,
    );
  return layout(
    'Biuro',
    `<h1>Biuro szkoły</h1>
<section class="card"><h2>Do akceptacji</h2><ul>${approvals.join('') || '<li>Brak próśb.</li>'}</ul></section>
<section class="card"><h2>Zdjęcia w pakietach</h2><ul>${grants.join('')}</ul></section>
<section class="card scroll"><h2>Powiadomienia z Snap4ID</h2>
<table><thead><tr><th>Czas</th><th>Zlecenie</th><th>Zamówienie</th><th>Płaci</th><th>Dostarczeń</th></tr></thead>
<tbody>${webhooks.join('')}</tbody></table></section>`,
  );
}
