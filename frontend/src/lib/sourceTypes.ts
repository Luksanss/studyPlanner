// Shapes returned by the /api endpoints. The server builds them from Bílá kniha
// (bilakniha.cvut.cz, the public catalogue generated nightly from KOS); the app maps
// them onto its own Course records in sources.ts.

export type SourceSeason = 'winter' | 'summer' | 'both' | 'unknown'
export type SourceRole = 'P' | 'PV' | 'V'

export interface SourceExtent {
  /** Weekly teaching hours by type. P → lectures, C and S → practices, L → labs. */
  lectures: number
  practices: number
  labs: number
  /** "D" (domácí příprava): expected home preparation per week, not contact teaching. */
  homework: number
  /** False when the extent string has parts that are not weekly hours (e.g. "4s", "14KP"). */
  known: boolean
  /** The extent exactly as KOS writes it, e.g. "2P+2C". */
  raw: string
}

export interface SourceCourse {
  /** KOS internal course id, also used in Bílá kniha URLs. */
  id: string
  code: string
  name: string
  nameEn: string
  credits: number
  /** "Z", "ZK", "KZ" or "Z,ZK"; empty when the source has none. */
  completion: string
  extent: SourceExtent
  season: SourceSeason
  /** KOS semester codes (e.g. "B261") the course is scheduled in, newest first. */
  semesters: string[]
  language: string
  /** Course website from KOS, usually Moodle or CourseWare. */
  webUrl: string
  /** Public Bílá kniha page for the course. */
  bkUrl: string
  /** Enrolment conditions and equivalences, as KOS words them (Czech). */
  requisites: string[]
  annotation: string
}

export interface SourceGroup {
  code: string
  name: string
  role: SourceRole
  minCredits: number | null
  maxCredits: number | null
  minCourses: number | null
  maxCourses: number | null
  courseCodes: string[]
}

export interface SourcePlan {
  id: string
  name: string
  programme: string
  totalCredits: number | null
  groups: SourceGroup[]
  courses: SourceCourse[]
  /** Course code → semester number in the faculty's recommended path through the plan. */
  recommendedSemester: Record<string, number>
}

export interface SourceResponse<T> {
  source: 'bilakniha'
  /** When Bílá kniha generated the data (from the XML header), or null if unknown. */
  generatedAt: string | null
  fetchedAt: string
  data: T
}
