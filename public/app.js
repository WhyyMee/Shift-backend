const $ = id => document.getElementById(id);
let token = '';
const say = text => { $('status').textContent = text; };

async function call(url, options = {}) {
  const res = await fetch(url, { ...options, headers: {
    'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) } });
  if (!res.ok) throw new Error((await res.json()).error);
  return res;
}
const guard = fn => async e => { e.preventDefault(); try { await fn(); } catch (err) { say(`Error: ${err.message}`); } };
const url = extra => `/api/reports/monthly?month=${encodeURIComponent($('month').value)}${extra}`;

$('login').addEventListener('submit', guard(async () => {
  const body = JSON.stringify({ email: $('email').value, password: $('password').value });
  const data = await (await call('/api/auth/login', { method: 'POST', body })).json();
  if (data.role === 'staff') return say('Error: only managers and admins can view reports');
  token = data.token;
  $('login').hidden = true;
  $('reports').hidden = false;
  $('reports-title').focus();
  say('Signed in');
}));

$('filter').addEventListener('submit', guard(async () => {
  const report = await (await call(url(''))).json();
  $('rows').replaceChildren(...report.map(p => {
    const tr = document.createElement('tr');
    [p.name, p.daysPresent, (p.workedMinutes / 60).toFixed(2), (p.overtimeMinutes / 60).toFixed(2)]
      .forEach((v, i) => {
        const c = document.createElement(i ? 'td' : 'th');
        if (!i) c.scope = 'row';
        c.textContent = v;
        tr.append(c);
      });
    return tr;
  }));
  say(report.length ? `Showing ${report.length} staff` : 'No attendance for this month');
}));

$('download').addEventListener('click', guard(async () => {
  if (!$('filter').reportValidity()) return;
  const blob = await (await call(url('&format=csv'))).blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `attendance-${$('month').value}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  say('CSV downloaded');
}));
