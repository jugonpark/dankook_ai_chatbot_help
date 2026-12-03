import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  calculateGpa,
  calculateNextSemesterGpa,
  calculateRequiredGradeForTarget,
  simulateCreditWaiver,
  simulateRetake,
  type CourseItem,
} from '../src/services/gpaCalculator';
import { buildAcademicEventsIcs } from '../src/services/icsExport';
import { LifeSearchEngine } from '../src/services/lifeSearch';
import { isLifeItemExpired, type LifeEmbeddingMetadata, type LifeItem } from '../src/types/life';

const KB_DIR = path.resolve(__dirname, '../public/knowledge');
const lifeItems: LifeItem[] = JSON.parse(
  fs.readFileSync(path.join(KB_DIR, 'life_items.json'), 'utf-8')
);
const lifeEmbMeta: LifeEmbeddingMetadata = JSON.parse(
  fs.readFileSync(path.join(KB_DIR, 'life_embedding_metadata.json'), 'utf-8')
);
const lifeBin = fs.readFileSync(path.join(KB_DIR, 'life_embeddings.bin'));
const lifeVectors = new Float32Array(
  lifeBin.buffer,
  lifeBin.byteOffset,
  lifeBin.byteLength / Float32Array.BYTES_PER_ELEMENT
);

describe('DKU GPA & Rule Simulator (gpaCalculator)', () => {
  const sampleCourses: CourseItem[] = [
    { id: '1', name: '과목A', credits: 3, grade: 'A' }, // 4.0 * 3 = 12
    { id: '2', name: '과목B', credits: 3, grade: 'C+' }, // 2.5 * 3 = 7.5
    { id: '3', name: '과목C', credits: 3, grade: 'D' }, // 1.0 * 3 = 3.0
    { id: '4', name: '채플', credits: 2, grade: 'P' }, // P: earned +2, gpa +0
    { id: '5', name: '과목F', credits: 3, grade: 'F' }, // F: earned +0, gpa +3
  ];

  it('excludes P/F from GPA denominator while counting P in earned credits', () => {
    const res = calculateGpa(sampleCourses);
    // GPA credits: 3 + 3 + 3 + 3 = 12; quality points: 12 + 7.5 + 3 + 0 = 22.5 -> 1.875 -> 1.88
    expect(res.gpaCredits).toBe(12);
    expect(res.earnedCredits).toBe(11); // 3 + 3 + 3 + 2 (excludes F)
    expect(res.passCredits).toBe(2);
    expect(res.gpa).toBe(1.88);
  });

  it('calculates next semester projection and target GPA feasibility', () => {
    const proj = calculateNextSemesterGpa(3.5, 60, [
      { id: 'n1', name: '다음학기', credits: 15, grade: 'A' },
    ]);
    expect(proj.projectedGpa).toBe(3.6);

    const impossible = calculateRequiredGradeForTarget(2.5, 90, 4.0, 15);
    expect(impossible.achievable).toBe(false);
    expect(impossible.requiredGpa).toBeGreaterThan(4.5);

    const feasible = calculateRequiredGradeForTarget(3.5, 60, 3.7, 30);
    expect(feasible.achievable).toBe(true);
    expect(feasible.requiredGpa).toBe(4.1);
  });

  it('enforces DKU retake rules (Art. 7): C+ or below, A cap, 6-credit warning, deferred exclusion', () => {
    const res = simulateRetake(sampleCourses, [
      { courseId: '1', targetGrade: 'A+' }, // A is ineligible
      { courseId: '2', targetGrade: 'A+' }, // C+ eligible, A+ capped to A
      { courseId: '3', targetGrade: 'A' }, // D eligible
      { courseId: '5', targetGrade: 'A' }, // F eligible -> total 9 credits > 6
    ]);
    expect(res.retakeCreditsUsed).toBe(9);
    expect(res.appliedCappedGrades.length).toBe(1);
    expect(res.appliedCappedGrades[0].applied).toBe('A');
    expect(res.warnings.some((w) => w.includes('6학점'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('C+ 이하'))).toBe(true);
    expect(res.after.gpa).toBe(4.0);

    const deferred = simulateRetake(sampleCourses, [{ courseId: '2', targetGrade: 'A' }], {
      isGraduationDeferred: true,
    });
    expect(deferred.deltaGpa).toBe(0);
    expect(deferred.warnings[0]).toContain('학사학위취득유예자');
  });

  it('enforces DKU credit waiver rules (Art. 7-3): 4+ semesters, max 6 credits, W excludes earned+GPA', () => {
    const blockedSem = simulateCreditWaiver(sampleCourses, ['3'], { completedSemesters: 3 });
    expect(blockedSem.eligible).toBe(false);

    const blockedMed = simulateCreditWaiver(sampleCourses, ['3'], {
      completedSemesters: 5,
      isExcludedCollege: true,
    });
    expect(blockedMed.eligible).toBe(false);

    const valid = simulateCreditWaiver(sampleCourses, ['3', '5'], { completedSemesters: 6 });
    expect(valid.eligible).toBe(true);
    expect(valid.waivedCredits).toBe(6);
    expect(valid.after.gpaCredits).toBe(6); // removed D(3) and F(3)
    expect(valid.after.earnedCredits).toBe(8); // removed D(3) from earned
    expect(valid.after.gpa).toBe(3.25); // (12 + 7.5) / 6
  });
});

describe('Unified LifeSearchEngine & ICS Export', () => {
  const engine = new LifeSearchEngine(lifeItems, lifeVectors, lifeEmbMeta);

  it('retrieves official student benefits and campus services accurately', () => {
    const msHits = engine.search('무료 오피스 MS 365 설치 방법');
    expect(msHits.length).toBeGreaterThan(0);
    expect(msHits[0].item.id).toBe('DKU-LIFE-BENEFIT-MS365');

    const certHits = engine.search('인터넷 증명발급 비용');
    expect(certHits.length).toBeGreaterThan(0);
    expect(certHits.some((h) => h.item.id === 'DKU-LIFE-SERVICE-ICERT' || h.item.id === 'DKU-LIFE-GUIDE-CERT')).toBe(true);
  });

  it('checks item expiration metadata cleanly', () => {
    const expiredItem = { ...lifeItems[0], expires_at: '2020-01-01' };
    expect(isLifeItemExpired(expiredItem)).toBe(true);
    expect(isLifeItemExpired(lifeItems[0], new Date('2026-12-03'))).toBe(false);
  });

  it('exports RFC 5545 .ics calendar for official academic events', () => {
    const events = lifeItems.filter((it) => it.type === 'academic_event');
    expect(events.length).toBeGreaterThanOrEqual(3);
    const ics = buildAcademicEventsIcs(events);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270302');
    expect(ics).toContain('END:VCALENDAR');
  });
});
