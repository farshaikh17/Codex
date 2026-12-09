"""engine/remote_boards.py: each feed shape is parsed, filtered by the candidate's role rule, de-duplicated and merged; one
failing feed does not stop the others. No network: the fetch function is replaced."""
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from pathlib import Path
from unittest import mock

from engine import remote_boards as rb

RECENT = datetime.now(timezone.utc) - timedelta(days=2)
RECENT_ISO = RECENT.strftime('%Y-%m-%dT%H:%M:%SZ')
RECENT_OFFSET = RECENT.strftime('%Y-%m-%dT%H:%M:%S+00:00')
RECENT_RSS = format_datetime(RECENT)

RSS = f"""<rss><channel><item><title>Acme: Implementation Manager</title><link>https://weworkremotely.com/remote-jobs/acme-im</link>
<region>Anywhere in the World</region><description>&lt;p&gt;CRM work&lt;/p&gt;</description><pubDate>{RECENT_RSS}</pubDate></item>
<item><title>Beta: Senior Software Engineer</title><link>https://weworkremotely.com/remote-jobs/beta-swe</link><region>USA Only</region>
<description>x</description><pubDate>{RECENT_RSS}</pubDate></item></channel></rss>""".encode()


def fake_get(url, timeout=30):
    if 'remoteok' in url:
        return json.dumps([{'legal': 'terms'}, {'position': 'RevOps Manager', 'company': 'Gamma', 'location': '', 'url': 'https://remoteOK.com/remote-jobs/1',
                                                 'description': '<b>Ops</b>', 'date': RECENT_OFFSET, 'salary_min': 60000, 'salary_max': 0}]).encode()
    if 'weworkremotely' in url:
        return RSS
    if 'search_by_date' in url:
        month_year = RECENT.strftime('%B %Y')
        return json.dumps({'hits': [{'title': f'Ask HN: Who wants to be hired? ({month_year})', 'objectID': '1'},
                                    {'title': f'Ask HN: Who is hiring? ({month_year})', 'objectID': '2'}]}).encode()
    if '/items/2' in url:
        return json.dumps({'children': [
            {'id': 11, 'created_at': RECENT_ISO, 'text': 'Acme | Chief of Staff, RevOps Lead | REMOTE (worldwide) | Full-time<p>We build things.'},
            {'id': 12, 'created_at': RECENT_ISO, 'text': 'Beta | ONSITE | San Francisco, CA<p>Many roles.'},
            {'id': 13, 'created_at': RECENT_ISO, 'text': 'no pipes here'}]}).encode()
    if 'himalayas' in url:
        raise TimeoutError('feed down')
    return json.dumps([{'title': 'Reliability Engineer', 'company_name': 'Delta', 'url': 'https://www.workingnomads.com/jobs/2', 'location': 'Dubai',
                        'description': 'Plant', 'pub_date': RECENT_ISO}]).encode()


class RemoteBoards(unittest.TestCase):
    def test_parse_filter_merge(self):
        with tempfile.TemporaryDirectory() as d:
            prof = {'farhan_shaikh': {'role': 'implementation|revops', 'exclude': 'software'}, 'sana_ansari': {'role': 'reliability engineer', 'exclude': ''}}
            Path(d, 'profiles.json').write_text(json.dumps(prof))
            Path(d, 'jobsite_raw.json').write_text(json.dumps({'source': 'job_sites', 'jobs': [{'id': 'js:indeed:x', 'title': 'Kept'}]}))
            with mock.patch.object(rb, 'get', fake_get), mock.patch('sys.argv', ['x', '--profiles', str(Path(d, 'profiles.json')), '--out', d, '--days', '100000']):
                rb.main()
            jobs = json.loads(Path(d, 'jobsite_raw.json').read_text())['jobs']
            by = {j['ats_type']: j for j in jobs if j['id'] != 'js:indeed:x'}
            self.assertEqual(jobs[0]['id'], 'js:indeed:x', 'earlier job-site results are kept')
            self.assertEqual(by['weworkremotely']['company'], 'Acme')
            self.assertEqual(by['weworkremotely']['title'], 'Implementation Manager')
            self.assertEqual(by['weworkremotely']['location'], 'Anywhere in the World')
            self.assertEqual(by['remoteok']['candidates'], ['farhan_shaikh'])
            self.assertEqual(by['remoteok']['salary_min'], 60000)
            self.assertEqual(by['workingnomads']['candidates'], ['sana_ansari'])
            self.assertTrue(all(j.get('board') and j['is_remote'] for j in by.values()))
            hn = [j for j in jobs if j.get('ats_type') == 'hnhiring']
            self.assertEqual(sorted(j['title'] for j in hn), ['RevOps Lead'], 'one posting per role; only role-matches; a location-only post yields none')
            self.assertEqual(hn[0]['url'], 'https://news.ycombinator.com/item?id=11')
            self.assertTrue(hn[0]['is_remote']); self.assertIn('REMOTE (worldwide)', hn[0]['location'])
            by = {k: v for k, v in by.items() if k != 'hnhiring'}
            self.assertEqual(len(by), 3, 'the software role was filtered out')
            report = json.loads(Path(d, 'boards_report.json').read_text())
            self.assertIn('error', report['himalayas'])


    def test_jobspresso_rss_company_and_location_from_the_creator_field(self):
        rss = (b'<?xml version="1.0"?><rss xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>'
               b'<item><title>Implementation Manager</title><link>https://jobspresso.co/job/im/</link>'
               b'<dc:creator>Acme Co&lt;br&gt;\xe2\x9a\xb2&amp;nbsp;United Kingdom</dc:creator>'
               b'<pubDate>Tue, 10 Nov 2026 17:40:12 +0000</pubDate><description>&lt;p&gt;Run onboarding.&lt;/p&gt;</description></item></channel></rss>')
        with mock.patch.object(rb, 'get', lambda url, timeout=30: rss):
            got = list(rb.jobspresso())
        self.assertEqual(len(got), 1)
        self.assertEqual((got[0]['title'], got[0]['company'], got[0]['location']), ('Implementation Manager', 'Acme Co', 'United Kingdom'))
        self.assertEqual(got[0]['url'], 'https://jobspresso.co/job/im/'); self.assertIn('Run onboarding', got[0]['description'])
        self.assertIn('jobspresso', rb.SOURCES); self.assertIn('remote-devops-sysadmin-jobs', rb.WWR)


if __name__ == '__main__':
    unittest.main()
