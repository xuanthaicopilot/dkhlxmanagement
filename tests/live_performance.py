"""Local-only LIVE performance dashboard. Synthetic SQLite; no TikTok calls."""
import argparse
import math
import os
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

import windows_acceptance as qa

api = qa.api
FROM, TO = '2026-12-14', '2026-12-16'


def seed(folder):
    with closing(sqlite3.connect(folder/'data'/'dkhlx.db', timeout=15)) as conn, conn:
        conn.execute('PRAGMA foreign_keys=ON')
        for ch, label, archived in [(700, 'QA Kênh A', None), (701, 'QA Kênh B', '2026-12-16 00:00:00')]:
            conn.execute('INSERT INTO LiveChannels(Id,ChannelExternalId,Username,DisplayName,Enabled,ArchivedAt) VALUES(?,?,?,?,?,?)',
                         (ch, f'qa-{ch}', f'qa_{ch}', label, archived is None, archived))
            conn.execute('''INSERT INTO IntegrationClients(Id,LiveChannelId,Name,Scopes,KeyHash,Enabled,CreatedAt,ExpiresAt)
                            VALUES(?,?,?,?,?,0,?,?)''',
                         (f'qa{ch}', ch, label, '', 'not-a-real-hash', '2026-12-01 00:00:00', '2026-12-02 00:00:00'))
        sessions = [
            # 23:55 Sunday in VN: outside the Monday week filter.
            (710,700,'2026-12-13 16:55:00','2026-12-13 17:25:00'),
            # 00:00 Monday VN. 10 min, 3 in-range comments, 1 outside and 1 non-comment.
            (711,700,'2026-12-13 17:00:00','2026-12-13 17:10:00'),
            # 30 min, 6 comments and the same account as in #711.
            (712,701,'2026-12-14 12:00:00','2026-12-14 12:30:00'),
            (713,700,'2026-12-15 12:00:00',None),
            (714,700,'2026-12-15 14:00:00','2026-12-15 14:10:00'),
            (715,700,'2026-12-16 02:00:00','2026-12-16 02:00:20'),
        ]
        conn.executemany('INSERT INTO LiveSessions(Id,LiveChannelId,ExternalRoomId,StartedAt,EndedAt) VALUES(?,?,?,?,?)',
                         [(s,c,f'qa-room-{s}',a,b) for s,c,a,b in sessions])
        conn.execute("INSERT INTO LiveGaps(LiveSessionId,ExternalId,StartedAt,EndedAt) VALUES(714,'gap-qa','2026-12-15 14:02:00','2026-12-15 14:04:00')")
        interactions = [
            (711,700,'x','2026-12-13 17:01:00','Comment'),
            (711,700,'x','2026-12-13 17:02:00','Comment'),
            (711,700,'','2026-12-13 17:03:00','Comment'),
            (711,700,'y','2026-12-13 17:11:00','Comment'),
            (711,700,'x','2026-12-13 17:02:00','Join'),
            *[(712,701,'x','2026-12-14 12:03:00','Comment') for _ in range(6)],
            (713,700,'z','2026-12-15 12:01:00','Comment'),
            (714,700,'z','2026-12-15 14:06:00','Comment')
        ]
        conn.executemany('''INSERT INTO LiveInteractions
            (LiveSessionId,ClientId,SourceEventId,ExternalUserId,Username,DisplayName,Kind,Content,OccurredAt,ReceivedAt,State,
              Attempts,NextAttemptAt,ErrorCode,Reason,CreatedContact,CreatedLead,Answered)
             VALUES(?,?,?,?,'','',?,'QA synthetic',?,?,'Processed',0,?,'','',0,0,0)''',
            [(s,f'qa{c}',f'qa-event-{n}',u,kind,t,t,t) for n,(s,c,u,t,kind) in enumerate(interactions)])


def check_api():
    anon = api.Client()
    url = f'/live/performance?from={FROM}&to={TO}'
    anon.get(url, expected=401)
    a = api.Client(); a.login('admin')
    a.post('/admin/users', {'username':'qa_no_report','displayName':'QA Advisory','role':'Advisor','password':api.PASS})
    adv = api.Client(); adv.login('qa_no_report'); adv.get(url, expected=403)
    data = a.get(url)
    assert data['viewerCommentRate'] is None
    rows = {r['id']:r for r in data['rows']}
    assert set(rows) == {711,712,713,714,715}
    assert 'externalUserId' not in str(data) and 'lead' not in str(data).lower()
    assert rows[711]['comments'] == 4 and rows[711]['commenters'] == 2 and rows[711]['repeatCommenters'] == 1
    assert rows[711]['unidentifiedComments'] == 1 and rows[711]['rateComments'] == 3
    assert rows[713]['quality'] == 'open' and rows[714]['quality'] == 'gap' and rows[715]['quality'] == 'short'
    assert all(rows[k]['commentsPerMinute'] is None for k in (713,714,715))
    t = data['totals']
    assert t['sessions'] == 5 and t['comments'] == 12 and t['commenters'] == 5
    assert t['eligibleSessions'] == 2 and t['rateMinutes'] == 40 and math.isclose(t['commentsPerMinute'],9/40)
    assert len(data['periods']) == 3 and data['periods'][0]['start'] == FROM and data['periods'][0]['stats']['comments'] == 10
    w = a.get(url+'&group=week')
    assert len(w['periods']) == 1 and w['periods'][0]['partial']
    m = a.get(url+'&group=month')
    assert len(m['periods']) == 1 and m['periods'][0]['stats']['comments'] == 12
    assert a.get(url+'&channel=701')['totals']['comments'] == 6
    assert a.get('/live/performance?from=2026-12-17&to=2026-12-17')['totals']['commentsPerMinute'] is None
    a.get('/live/performance?from=2025-01-01&to=2026-12-17', expected=400)
    a.get(url+'&group=quarter', expected=400)
    a.get(url+'&channel=999999', expected=400)
    api.check('role, UTC+7 boundary, day/week/month, archived channel, raw comments, distinct/return, weighted rate and unavailable viewers')


def check_browser():
    from playwright.sync_api import sync_playwright, expect
    with sync_playwright() as pw:
        path = os.environ.get('DKHLX_TEST_BROWSER')
        browser = pw.chromium.launch(**({'executable_path':path} if path else {'channel':'msedge'}))
        p = browser.new_page(viewport={'width':390,'height':844})
        errors = []; p.on('pageerror', lambda error: errors.append(str(error)))
        p.goto(api.BASE+'/Login')
        p.get_by_label('Tên đăng nhập').fill('admin')
        p.get_by_label('Mật khẩu').fill(api.PASS)
        p.get_by_role('button',name='Đăng nhập',exact=True).click()
        p.goto(api.BASE+'/#/live-performance')
        expect(p.get_by_role('heading',name='Dashboard hiệu quả LIVE')).to_be_visible()
        p.get_by_label('Từ ngày',exact=True).fill(FROM);p.get_by_label('Đến ngày',exact=True).fill(TO)
        p.get_by_label('Nhóm thời gian').select_option('week')
        p.get_by_role('button',name='Áp dụng',exact=True).click()
        p.get_by_label('So sánh phiên 711').check();p.get_by_label('So sánh phiên 712').check()
        expect(p.get_by_role('heading',name='Phiên #711')).to_be_visible()
        expect(p.get_by_role('heading',name='Phiên #712')).to_be_visible()
        expect(p.get_by_text('Chưa đo được',exact=True)).to_be_visible()
        p.get_by_label('Chỉ số biểu đồ').select_option('commentsPerMinute')
        expect(p.locator('.live-metrics-bar')).to_have_count(1)
        expect(p.locator('.live-metrics-bar')).to_contain_text('2 tính được')
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
        p.set_viewport_size({'width':1440,'height':950})
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
        p.evaluate('window.scrollTo(0,0)')
        snap=os.environ.get('DKHLX_TEST_SCREENSHOT')
        if snap: p.screenshot(path=snap)
        p.get_by_label('Kênh LIVE',exact=True).select_option('701')
        p.get_by_role('button',name='Áp dụng',exact=True).click()
        expect(p.get_by_label('So sánh phiên 711')).to_have_count(0)
        p.get_by_role('button',name='#712',exact=True).click()
        expect(p.get_by_role('heading',name='Phiên qa-room-712')).to_be_visible()
        assert not errors, errors
        browser.close()
    api.check('Chromium 390 px + desktop: date, week, channel, compare, chart and existing session drilldown')


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--browser',action='store_true')
    args = p.parse_args()
    with tempfile.TemporaryDirectory(prefix='dkhlx-live-metrics-') as tmp, qa.server(Path(tmp)):
        seed(Path(tmp)); check_api()
        if args.browser: check_browser()
