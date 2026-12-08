import io
import json
import tempfile
import unittest
import urllib.error
import zipfile
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import MagicMock, patch

import update_sources as app


SOURCE = 'https://kski.ru/schedule/'
PDF = 'https://kski.ru/media/2026/12/08/schedule.pdf'


def veterans_docx():
    def cell(text, properties=''):
        return f'<w:tc><w:tcPr>{properties}</w:tcPr><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:tc>'

    first_columns = ['№', 'Объект', 'Дисциплина', 'Тренер']
    weekdays = ['Понедель-ник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье']
    first_header = ''.join(cell(title, '<w:vMerge w:val="restart"/>') for title in first_columns)
    first_header += cell('Дни недели', '<w:gridSpan w:val="7"/>')
    second_header = cell('', '<w:vMerge/>') * 4 + ''.join(cell(day) for day in weekdays)
    rows = [first_header, second_header]
    for number in range(1, 4):
        values = [str(number), 'Спортзал', 'Плавание', 'Тренер', '09:00-10:00 19:00-20:00', *([''] * 6)]
        rows.append(''.join(cell(value) for value in values))
    table = '<w:tbl>' + ''.join(f'<w:tr>{row}</w:tr>' for row in rows) + '</w:tbl>'
    sections = ''.join(f'<w:p><w:r><w:t>г. {city}</w:t></w:r></w:p>{table}' for city in ('Хабаровск', 'Амурск'))
    document = f'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{sections}</w:body></w:document>'
    body = io.BytesIO()
    with zipfile.ZipFile(body, 'w') as archive:
        archive.writestr('word/document.xml', document)
    return body.getvalue()


class SourceUpdaterTests(unittest.TestCase):
    def test_veterans_document_skips_merged_weekday_header(self):
        schedule = app.extract_veterans_schedule(veterans_docx(), SOURCE)
        rows = schedule['scheduleRows']
        self.assertEqual(len(rows), 6)
        self.assertEqual({row['city'] for row in rows}, {'Хабаровск', 'Амурск'})
        self.assertEqual(rows[0]['times'], ['09:00-10:00 19:00-20:00', *([''] * 6)])

    def test_network_failure_is_retried(self):
        response = MagicMock(url=SOURCE)
        response.__enter__.return_value = response
        response.read.return_value = b'content'
        failure = urllib.error.URLError(ConnectionRefusedError('connection refused'))
        with patch.object(app.urllib.request, 'urlopen', side_effect=[failure, failure, response]) as request:
            with patch.object(app.time, 'sleep') as sleep:
                self.assertEqual(app.get(SOURCE), b'content')
        self.assertEqual(request.call_count, 3)
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [1, 3])

    def test_missing_page_is_not_retried(self):
        failure = urllib.error.HTTPError(SOURCE, 404, 'not found', None, None)
        with patch.object(app.urllib.request, 'urlopen', side_effect=failure) as request:
            with self.assertRaises(urllib.error.HTTPError):
                app.get(SOURCE)
        request.assert_called_once()

    def test_outage_preserves_previous_feed_and_schedule(self):
        status, feed, schedule = self.refresh_with_failure(pdf_only=False)
        self.assertEqual(status['successful'], 0)
        self.assertEqual(status['failedSources'], ['sportSchedule'])
        self.assertEqual(feed['text'], 'Сохранённое расписание')
        self.assertEqual(feed['fetchedAt'], 'old date')
        self.assertEqual(feed['lastError'], 'connection refused')
        self.assertEqual(schedule['rows'], [{'sport': 'Плавание'}])
        self.assertEqual(schedule['fetchedAt'], 'old date')
        self.assertEqual(status['sportScheduleError'], schedule['lastError'])

    def test_pdf_failure_is_reported_when_page_fetch_succeeds(self):
        status, feed, schedule = self.refresh_with_failure(pdf_only=True)
        self.assertEqual(status['successful'], 1)
        self.assertEqual(status['failedSources'], [])
        self.assertIsNone(feed['lastError'])
        self.assertEqual(feed['files'][0]['url'], PDF)
        self.assertEqual(schedule['rows'], [{'sport': 'Плавание'}])
        self.assertEqual(status['sportScheduleError'], 'connection refused')

    def refresh_with_failure(self, pdf_only):
        def fetch(url):
            if not pdf_only or url == PDF:
                raise ConnectionRefusedError('connection refused')
            return (f'<meta charset="utf-8"><main class="container-fluid py-3">'
                    f'<a href="{PDF}">Расписание занятий</a></main>').encode('utf-8')

        with tempfile.TemporaryDirectory() as directory:
            data = Path(directory)
            feed = data / 'feeds/sportSchedule.json'
            schedule = data / 'sport-schedule.json'
            app.save(data / 'sources.json', {'sportSchedule': SOURCE})
            app.save(feed, {'text': 'Сохранённое расписание', 'fetchedAt': 'old date'})
            app.save(schedule, {'rows': [{'sport': 'Плавание'}], 'fetchedAt': 'old date'})
            with patch.object(app, 'DATA', data), patch.object(app, 'get', side_effect=fetch):
                with patch('sys.argv', ['update_sources.py']), redirect_stdout(io.StringIO()):
                    app.main()
            return [json.loads(path.read_text(encoding='utf-8')) for path in (data / 'status.json', feed, schedule)]


if __name__ == '__main__':
    unittest.main()
