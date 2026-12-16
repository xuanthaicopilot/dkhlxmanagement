import type { Host } from '../contract.ts'

// In-memory only: never retain a search term in browser storage or a shared URL.
export interface Filter {
  q: string
  status: string
  page: number
  service: string
  partnerId: string
  docs: string
  sort: string
}
export const empty = (): Filter => ({
  q: '',
  status: '',
  page: 1,
  service: '',
  partnerId: '',
  docs: '',
  sort: 'newest',
})
let user = ''
let course = ''
const lists: Record<string, Filter> = {}
function scope(host: Host) {
  const next = host.userId + ':' + host.role
  if (next !== user) {
    user = next
    course = ''
    for (const k in lists) delete lists[k]
  }
}
export function getFilter(host: Host, key: string) {
  scope(host)
  return lists[key] ?? empty()
}
export function remember(host: Host, key: string, filter: Filter) {
  scope(host)
  lists[key] = filter
}
export function courseName(host: Host) {
  scope(host)
  return course
}
export function clearCourse() {
  course = ''
}
export function selectCourse(host: Host, name: string) {
  scope(host)
  course = name
  host.go('courses')
}
export function selectStudents(host: Host, status: string) {
  remember(host, 'students', { ...empty(), status })
  host.go('students')
}
