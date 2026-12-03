import type { LifeItem } from '../types/life';

function escapeIcsText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function formatIcsDate(isoDate: string): string {
  return isoDate.replace(/-/g, '');
}

function nextDayIso(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Generates an RFC 5545 compliant .ics calendar string for official DKU academic events.
 */
export function buildAcademicEventsIcs(events: LifeItem[]): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DKU Rule Finder//Academic Calendar//KO',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:단국대학교 주요 학사일정 (DKU Rule Finder)',
  ];

  for (const ev of events) {
    const dt = ev.event_date || ev.effective_date;
    if (!dt || !/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.id}@dku-rule-finder`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;VALUE=DATE:${formatIcsDate(dt)}`);
    lines.push(`DTEND;VALUE=DATE:${formatIcsDate(nextDayIso(dt))}`);
    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(`${ev.summary}\n출처: ${ev.source_url}`)}`);
    lines.push(`URL:${ev.source_url}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadIcsFile(events: LifeItem[], filename = 'dku-academic-calendar.ics'): void {
  const ics = buildAcademicEventsIcs(events);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
