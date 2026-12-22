import unittest

from engine.ci.public_report import anonymous


class PublicReport(unittest.TestCase):
    def test_no_person_is_named(self):
        text = anonymous({'log': ['x'], 'per_person': {'farhan_shaikh': 3, 'sana_ansari': 1, 'old_name': 2, 'p_0123456789ab': 4}, 'note': 'farhan_shaikh: 3'}, ['old_name'])
        for name in ('farhan', 'sana', 'old_name', 'p_0123456789ab', 'log'):
            self.assertNotIn(name, text)
        self.assertIn('"person 1": 3', text)
        self.assertIn('"person 3": 2', text)


if __name__ == '__main__':
    unittest.main()
