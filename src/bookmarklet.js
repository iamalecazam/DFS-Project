// Runs on Daily Fantasy Fuel's projections page, from a bookmark the user adds. The site's own CSV button
// opens a data: link, which iPhones block, so this shows the same rows with a Copy button instead.
// It only reads the rows already on the screen. It must stay self-contained: it is turned into text below.
function grab() {
  const rows = [...document.querySelectorAll('tr.projections-listing')];
  if (!rows.length) { alert('No players found. Open a Daily Fantasy Fuel projections page first.'); return; }
  const cols = [['first_name', 'fn'], ['last_name', 'ln'], ['position', 'pos'], ['injury_status', 'inj'], ['team', 'team'], ['opp', 'opp'], ['spread', 'spread'], ['over_under', 'ou'], ['implied_team_score', 'proj_score'], ['salary', 'salary'], ['L5_fppg_avg', 'l5_avg'], ['L10_fppg_avg', 'l10_avg'], ['szn_fppg_avg', 'szn_avg'], ['ppg_projection', 'ppg_proj'], ['ownership_projection', 'own']];
  const site = location.pathname.includes('fanduel') ? 'fanduel' : 'draftkings';
  const read = (r, k) => (k === 'pos' ? [...new Set([r.getAttribute('data-pos'), r.getAttribute('data-pos_alt')].filter(Boolean))].join('/') : r.getAttribute(`data-${k}`) || '');
  const few = location.pathname.includes('/nba/') ? 26 : 60;
  const lines = rows.map((r) => cols.map(([, k]) => read(r, k).replace(/[",\s]+/g, ' ').trim()).concat(site).join(','));
  const text = [cols.map((c) => c[0]).concat('site').join(','), ...new Set(lines)].join('\n');
  const count = new Set(lines).size;
  document.getElementById('dfsx')?.remove();
  const box = document.createElement('div');
  box.id = 'dfsx';
  box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#07142b;color:#fff;padding:60px 20px 20px;font:18px/1.4 -apple-system,sans-serif;overflow:auto';
  const add = (tag, value, css) => { const e = document.createElement(tag); if (tag === 'textarea') e.value = value; else e.textContent = value; e.style.cssText = css; box.appendChild(e); return e; };
  const note = add('p', count < few ? `Only ${count} players are on this page. Log in with a free account to see the full slate, then try again.` : `${count} players ready.`, 'margin:0 0 16px;color:#fff');
  const copy = add('button', `Copy ${count} players`, 'display:block;width:100%;padding:16px;font:700 20px sans-serif;background:#00bfff;color:#00205c;border:0;border-radius:8px;margin-bottom:12px');
  const close = add('button', 'Close', 'display:block;width:100%;padding:14px;font:18px sans-serif;background:none;color:#fff;border:1px solid #fff;border-radius:8px;margin-bottom:16px');
  const area = add('textarea', text, 'width:100%;height:200px;font-size:16px;color:#000;background:#fff');
  area.readOnly = true;
  close.onclick = () => box.remove();
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(text); } catch { area.focus(); area.setSelectionRange(0, text.length); document.execCommand('copy'); }
    note.textContent = 'Copied. Now go to Over/Under Street, tap Import slate, and paste.';
  };
  document.body.appendChild(box);
}
export const bookmark = `javascript:${encodeURIComponent(`(${grab})()`)}`;
