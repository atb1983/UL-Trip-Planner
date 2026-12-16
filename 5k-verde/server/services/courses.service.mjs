import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const coursesPath = path.resolve(__dirname, '../../data/courses.json');
let cached = null;

export function loadCourses() {
  if (cached) return cached;
  try {
    const raw = JSON.parse(fs.readFileSync(coursesPath, 'utf8'));
    const list = Array.isArray(raw?.courses) ? raw.courses : [];
    cached = list
      .filter((course) => course && typeof course.id === 'string' && typeof course.name === 'string')
      .map((course) => ({
        id: course.id.trim(),
        name: course.name.trim(),
        locationName: String(course.locationName || course.name).trim(),
        distanceKm: Number(course.distanceKm) > 0 ? Number(course.distanceKm) : 5,
      }))
      .filter((course) => course.id && course.name);
  } catch {
    cached = [];
  }
  return cached;
}

export function resetCoursesCache() {
  cached = null;
}
