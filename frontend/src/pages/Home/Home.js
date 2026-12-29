import { UI_HE, h, t } from '../../app/runtime.js';
import { Editorial } from '../../components/Editorial/Editorial.js';
import { Loading } from '../../components/Loading/Loading.js';
import { GoLink } from '../../components/Navigation/GoLink.js';
import { HomeTop } from '../../components/HomeTop/HomeTop.js';
import { TopNow, corroborated, outletOf, topAge, topEvents } from '../../components/TopNow/TopNow.js';
import { Tension } from '../../components/Tension/Tension.js';
import { CivilDefense } from '../../components/CivilDefense/CivilDefense.js';
import { FeedState } from '../../components/FeedState/FeedState.js';
import { Head } from '../../components/SectionHead/Head.js';
import { StoryTeaser } from '../../components/StoryTeaser/StoryTeaser.js';
import { UiIcon } from '../../components/UiIcon/UiIcon.js';
import { sourceIssues } from '../../utils/sourceHealth.js';
export function HomeV2({ visible, overview, news, cases, go, errors, feeds }) {
  // 28.11: «Главное» is computed once; its items do not repeat in «Свежих публикациях».
  const events = topEvents(news?.stories, UI_HE ? 'he' : 'ru');
  const inTop = new Set(events.flatMap(e => e.items.map(x => x.id)));
  // Owner 23.11: a one-sided outlet needs a second one to be on the front page.
  const stories = (Array.isArray(news?.stories) ? news.stories : [])
    .filter(x => !inTop.has(x.id) && corroborated(x))
    .slice(0, 5);
  const featured = Array.isArray(cases?.stories) ? cases.stories.slice(0, 3) : [];
  const toEvents = (UI_HE ? '/he' : '') + '/events',
    toFeed = (UI_HE ? '/he' : '') + '/feed',
    toData = (UI_HE ? '/he' : '') + '/data';
  const labels = UI_HE
    ? {
        featured: 'אירועים מרכזיים',
        featuredSub: 'אירועים מתפתחים: מה ידוע ומה עדיין לא ברור',
        allEvents: 'לכל האירועים ←',
        awaitCases: 'ממתינים לתיקי אירוע מתורגמים…',
        onAir: 'עדכונים אחרונים',
        onAirSub: 'הידיעות האחרונות, בקצרה.',
        fullFeed: 'לכל העדכונים ←',
        awaitNews: 'טוענים ידיעות בעברית…',
        noNews: 'אין כרגע ידיעות מוכנות בעברית.',
        fine: 'עדכון ה-RSS מתבצע מדי 5 דקות. זמן פרסום הידיעה שונה ממועד קליטתה במערכת.',
        how: 'כיצד פועל המעקב',
        howText: 'תמונת המצב מבוססת על מקורות גלויים. אפשר לבדוק את מגבלות הנתונים ואת שיטת העבודה.',
        method: 'נתונים ומתודולוגיה ←',
        sources: (a, n) => 'מקורות: ' + a + ' מתוך ' + n + ' פועלים ללא תקלות',
      }
    : {
        featured: 'Главные события',
        featuredSub: 'Развивающиеся темы, в которых отдельно указано, что известно и что остаётся неясным',
        allEvents: 'Все события →',
        awaitCases: 'Собираем досье на основе публикаций…',
        onAir: 'Свежие публикации',
        onAirSub: 'Последние публикации — коротко.',
        fullFeed: 'Вся лента →',
        awaitNews: 'Получаем свежие публикации…',
        noNews: 'Пока нет публикаций.',
        fine: 'Проверка RSS — каждые 5 минут. Дата публикации указана отдельно от времени, когда запись получила система.',
        how: 'Как работает мониторинг',
        howText:
          'Текущая картина строится по открытым источникам. Полноту данных, методологию и технические ограничения можно проверить отдельно.',
        method: 'Данные и методология →',
        sources: (a, n) => 'Источники: без перебоев ' + a + ' из ' + n,
      };
  return h(
    'div',
    { className: 'rw-page', hidden: !visible, id: 'overview' },
    h(HomeTop, { tension: overview?.tension, go }),
    news?.stories ? h(TopNow, { events, go }) : null,
    h(Tension, { tension: overview?.tension }),
    h(CivilDefense, {}),
    h('div', { className: 'rw-editorial-lead' }, h(Editorial, { notes: news?.editorials, feed: feeds?.editorial })),
    h(
      'section',
      { className: 'section' },
      h(Head, {
        title: labels.featured,
        sub: labels.featuredSub,
        icon: 'files',
        right: h(GoLink, { to: toEvents, go, className: 'rw-more-link' }, labels.allEvents),
      }),
      featured.length
        ? h(
            'div',
            { className: 'rw-feature-grid' },
            ...featured.map(story => h(StoryTeaser, { key: story.id, story, go })),
          )
        : errors?.cases
          ? h(FeedState, { feed: feeds?.cases })
          : !cases
            ? h(Loading, { label: labels.awaitCases })
            : t('p', 'hint', UI_HE ? 'אין כרגע תיקי אירוע.' : 'Пока нет досье.'),
    ),
    h(
      'div',
      { className: 'rw-home-news-editorial' },
      h(
        'section',
        { className: 'section rw-home-feed', id: 'on-air' },
        h(Head, {
          title: labels.onAir,
          sub: labels.onAirSub,
          icon: 'pulse',
          right: h(GoLink, { to: toFeed, go, className: 'rw-more-link' }, labels.fullFeed),
        }),
        errors?.news ? h(FeedState, { feed: feeds?.news }) : null,
        stories.length
          ? // 28.11 (owner): compact rows — headline, outlet, time; the full cards
            // live in «Лента».
            h(
              'ol',
              { className: 'rw-onair' },
              ...stories.map(x =>
                h(
                  'li',
                  { key: x.id, className: 'rw-onair-row rw-onair-' + (x.tier || 'normal') },
                  h(
                    'a',
                    { href: x.url, target: '_blank', rel: 'noopener noreferrer', dir: 'auto' },
                    x.title,
                  ),
                  h(
                    'span',
                    { className: 'rw-onair-meta' },
                    outletOf(x),
                    x.time ? ' · ' + topAge(x.time, Date.now(), UI_HE) : '',
                  ),
                ),
              ),
            )
          : errors?.news
            ? null
            : !news || news.feedPending
              ? h(Loading, { label: labels.awaitNews })
              : t('p', 'hint', labels.noNews),
        t('p', 'rw-fineprint', labels.fine),
      ),
      null,
    ),
    h(
      'section',
      { className: 'section rw-service-line' },
      h(
        'div',
        null,
        h(
          'div',
          { className: 'rw-title-with-icon' },
          h(UiIcon, { name: 'database' }),
          t('strong', null, labels.how),
        ),
        t('p', null, labels.howText),
        // 28.11: moved here from the header (owner: the header distracted).
        overview?.sources?.length
          ? h(
              'p',
              { className: 'rw-home-sources' },
              h('bdi', null, labels.sources(overview.sources.length - sourceIssues(overview.sources).length, overview.sources.length)),
            )
          : null,
      ),
      h(GoLink, { to: toData, go, className: 'rw-more-link' }, labels.method),
    ),
  );
}
