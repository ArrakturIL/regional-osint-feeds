"""Check locale navigation against locally built Pages assets; no live requests.

Build: node frontend/scripts/build-site.mjs
Run:   python scripts/qa/locale_navigation.py
Set RW_TEST_CHROMIUM to use an existing Chromium executable.
"""
import os
from pathlib import Path
import unittest
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

DIST = Path(__file__).resolve().parents[2] / 'frontend' / 'dist'
HOST = 'https://local.regional-watch.test'
PUBLIC = 'https://regional-watch.pages.dev'


def serve_fixture(route):
    url = urlsplit(route.request.url)
    if url.netloc != 'local.regional-watch.test':
        route.abort()
        return
    if url.path == '/api/news':
        query = parse_qs(url.query)
        route.fulfill(json={
            'requested_language': query.get('lang', ['ru'])[0], 'articles': [],
            'total_events': 0, 'offset': 0, 'feed_order_hash': '1' * 64, 'next_offset': None,
        })
        return
    if url.path == '/api/stories':
        route.fulfill(json={
            'stories': [], 'group_counts': {'all': 10, 'security': 6, 'other': 4},
            'region_counts': {'israel': 3, 'gulf': 3},
        })
        return
    if url.path.startswith('/api/'):
        route.fulfill(json={})
        return
    path = (DIST / url.path.lstrip('/')).resolve()
    if not path.is_relative_to(DIST):
        route.fulfill(status=404, body='Not found')
        return
    if path.is_dir():
        path /= 'index.html'
    if path.is_file():
        route.fulfill(path=path)
    else:
        route.fulfill(status=404, body='Not found')


class NavigationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.driver = sync_playwright().start()
        cls.browser = cls.driver.chromium.launch(executable_path=os.getenv('RW_TEST_CHROMIUM'))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.driver.stop()

    def setUp(self):
        self.context = self.browser.new_context(viewport={'width': 1363, 'height': 900})
        self.context.route('**/*', serve_fixture)
        self.page = self.context.new_page()

    def tearDown(self):
        self.context.close()

    def open(self, path):
        self.page.goto(HOST + path, wait_until='domcontentloaded')
        expect(self.page.locator('.rw-global-header')).to_be_visible()

    def test_page_intro_titles_fit_ru_and_he_at_narrow_and_desktop_widths(self):
        for width in (320, 384, 1363):
            self.page.set_viewport_size({'width': width, 'height': 820})
            for path in ('/feed', '/events', '/analysts', '/data', '/he/feed',
                         '/he/events', '/he/analysts', '/he/data'):
                with self.subTest(width=width, path=path):
                    self.open(path)
                    heading = self.page.locator('.page-intro h1')
                    expect(heading).to_be_visible()
                    overflow = heading.evaluate(r"""async heading => {
                        await document.fonts.ready;
                        const clip = heading.closest('.page-intro').getBoundingClientRect();
                        const range = document.createRange();
                        range.selectNodeContents(heading);
                        const clipped = [...range.getClientRects()].some(rect =>
                            rect.width && (rect.left < clip.left - 0.5 || rect.right > clip.right + 0.5));
                        const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
                        let split = false;
                        while (walker.nextNode()) {
                            const node = walker.currentNode;
                            for (const word of node.textContent.matchAll(/\S+/g)) {
                                range.setStart(node, word.index);
                                range.setEnd(node, word.index + word[0].length);
                                if (new Set([...range.getClientRects()].map(rect => rect.top)).size > 1) {
                                    split = true;
                                }
                            }
                        }
                        return {clipped, split};
                    }""")
                    self.assertFalse(overflow['clipped'], 'Heading text crosses the clipping boundary')
                    self.assertFalse(overflow['split'], 'Heading wraps inside a word at normal text size')

    def switch(self, locale):
        self.page.locator('.rw-site-language [lang=' + locale + ']').click()
        expect(self.page.locator('html')).to_have_attribute('lang', locale)

    def metadata(self, ru, he, locale):
        expected = {'canonical': PUBLIC + (ru if locale == 'ru' else he)}
        for attr, path in [('ru', ru), ('he', he), ('x-default', ru)]:
            expected[f'alternate:{attr}'] = PUBLIC + path
        for key, href in expected.items():
            selector = 'link[rel=canonical]' if key == 'canonical' else (
                f'link[rel=alternate][hreflang="{key.split(":")[1]}"]'
            )
            expect(self.page.locator(selector)).to_have_attribute('href', href, timeout=1800)

    def test_spa_back_forward_metadata_in_each_locale(self):
        for lang, prefix in [('ru', ''), ('he', '/he')]:
            with self.subTest(language=lang):
                self.open(prefix + '/feed')
                self.metadata('/feed', '/he/feed', lang)
                self.page.evaluate('window.qaWasHere = true')
                self.page.locator('#rw-site-links a[href="' + prefix + '/events"]').click()
                expect(self.page.locator('#events-page')).to_be_visible()
                self.metadata('/events', '/he/events', lang)
                self.page.go_back()
                self.metadata('/feed', '/he/feed', lang)
                self.page.go_forward()
                self.metadata('/events', '/he/events', lang)
                self.assertTrue(self.page.evaluate('window.qaWasHere'))

    def test_feed_filters_and_sort_follow_language_link(self):
        self.open('/feed')
        self.page.get_by_role('button', name='Важные', exact=True).click()
        self.page.get_by_role('button', name='Фильтры', exact=True).click()
        sheet = self.page.get_by_role('dialog')
        sheet.get_by_role('button', name='Прочее', exact=True).click()
        sheet.get_by_role('button', name='24 часа', exact=True).click()
        sheet.get_by_role('button', name='Готово', exact=True).click()
        href = self.page.locator('.rw-site-language [lang=he]').get_attribute('href')
        self.assertEqual(parse_qs(urlsplit(href).query), {
            'sort': ['priority'], 'category': ['other'], 'period': ['24h'],
        })
        self.switch('he')
        expect(self.page.get_by_role('button', name='החשובות', exact=True)).to_have_attribute('aria-pressed', 'true')
        expect(self.page.get_by_role('button', name='הסרת המסנן: אחר')).to_be_visible()
        self.metadata('/feed', '/he/feed', 'he')
        self.switch('ru')
        expect(self.page.get_by_role('button', name='Важные', exact=True)).to_have_attribute('aria-pressed', 'true')
        self.page.get_by_role('button', name='Официальные', exact=True).click()
        self.assertTrue(self.page.locator('.rw-site-language [lang=he]').get_attribute('href').endswith('#official'))
        self.switch('he')
        expect(self.page.get_by_role('button', name='גופים רשמיים', exact=True)).to_have_attribute('aria-pressed', 'true')

    def test_story_category_and_region_follow_language_link(self):
        self.open('/events')
        self.page.get_by_role('button', name='Безопасность', exact=False).click()
        self.page.get_by_role('button', name='Израиль и Газа', exact=False).click()
        self.switch('he')
        expect(self.page.get_by_role('button', name='ביטחון', exact=False)).to_have_attribute('aria-pressed', 'true')
        expect(self.page.get_by_role('button', name='ישראל ועזה', exact=False)).to_have_attribute('aria-pressed', 'true')

    def test_mobile_analyst_chips_do_not_expand_document(self):
        self.page.set_viewport_size({'width': 390, 'height': 844})
        for locale, path in [('ru', '/analysts'), ('he', '/he/analysts')]:
            with self.subTest(locale=locale):
                self.open(path)
                expect(self.page.locator('.rw-author-row')).to_be_visible()
                self.assertEqual(self.page.evaluate('document.documentElement.scrollWidth'), 390)

    def test_header_physical_edges_and_rtl_navigation(self):
        for width in [390, 1363]:
            with self.subTest(width=width):
                self.page.set_viewport_size({'width': width, 'height': 900})
                self.open('/')
                picks = ['.rw-global-header .brand', '.rw-global-header .rw-site-language']
                ru = [self.page.locator(x).bounding_box() for x in picks]
                self.switch('he')
                expect(self.page.locator('html')).to_have_attribute('dir', 'rtl')
                he = [self.page.locator(x).bounding_box() for x in picks]
                self.assertAlmostEqual(ru[0]['x'], he[0]['x'], delta=1)
                self.assertAlmostEqual(ru[1]['x'] + ru[1]['width'], he[1]['x'] + he[1]['width'], delta=1)
                self.assertGreater(he[1]['x'], he[0]['x'])
                nav = '#rw-tabbar' if width == 390 else '#rw-site-links'
                self.assertEqual(self.page.locator(nav).evaluate('(el) => getComputedStyle(el).direction'), 'rtl')
                self.switch('ru')


if __name__ == '__main__':
    unittest.main(verbosity=2)
