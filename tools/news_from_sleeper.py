"""Turns Sleeper's NFL player feed (argument 1) into news items: who is hurt, and who is next on the depth chart.
Sleeper asks for at most one download a day: https://docs.sleeper.com/#fetch-all-players"""
import json, sys, time
P = [p for p in json.load(open(sys.argv[1])).values() if p.get('team') and p.get('position') in ('QB', 'RB', 'WR', 'TE', 'K')]
S = {'Out': 'OUT', 'Doubtful': 'DOUBTFUL', 'Questionable': 'QUESTIONABLE', 'IR': 'IR', 'PUP': 'PUP', 'Sus': 'SUSPENDED'}
items = []
for p in P:
    st, t, rank = S.get(p.get('injury_status')), (p.get('news_updated') or 0) / 1000, p.get('search_rank') or 9999
    if not st or rank > 400 or (st in ('IR', 'PUP') and time.time() - t > 7 * 86400): continue
    behind = sorted((q for q in P if q['team'] == p['team'] and q['position'] == p['position'] and q is not p and q.get('depth_chart_order')
                     and q.get('injury_status') in (None, '', 'Questionable')), key=lambda q: q['depth_chart_order'])
    n = {'RB': 2, 'QB': 1, 'TE': 1}.get(p['position'], 0)  # receivers' work is spread too widely to guess from a depth chart
    items.append({'name': p['full_name'], 'team': p['team'], 'pos': p['position'], 'status': st, 'injury': p.get('injury_body_part') or '',
                  'at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(t)), **({'next': [q['full_name'] for q in behind[:n]]} if n and st in ('OUT', 'DOUBTFUL', 'SUSPENDED', 'IR') else {}), 'rank': rank})
items.sort(key=lambda i: i.pop('rank'))
print(json.dumps(items, separators=(',', ':')))
