import type { Host } from '../contract.ts'
import { Catalog } from './Catalog.tsx'
import { Courses } from './Courses.tsx'
import { Exams, ExamEvents } from './Exams.tsx'
import { StudentDetail } from './Detail.tsx'
import { Students, ProfileView } from './Students.tsx'
import { EnrollmentWorkspace, PersonWorkspace, UnifiedStudents } from './Workspace.tsx'

export default function Training({ host, route, id }: { host: Host; route: string; id: string }) {
  if (
    !host.menu.includes(route) ||
    (id && (!/^\d+$/.test(id) || Number(id) < 1 || !Number.isSafeInteger(Number(id))))
  )
    return <p role="alert">Không tìm thấy màn hình trong phạm vi hiện tại.</p>
  const unified = host.unified !== false && host.modules.includes('Recruitment')
  function content() {
    switch (route) {
      case 'students':
        if (unified) return id ? <EnrollmentWorkspace host={host} id={id} /> : <UnifiedStudents host={host} route={route} />
        return id ? <StudentDetail host={host} id={id} /> : <Students host={host} route={route} />
      case 'hoc-vien':
        if (unified) return id ? <PersonWorkspace host={host} id={id} /> : <UnifiedStudents host={host} route={route} />
        return id ? <ProfileView host={host} id={id} /> : <Students host={host} route={route} />
      case 'courses':
        return <Courses host={host} />
      case 'exams':
        return <Exams host={host} id={id} />
      case 'sat-hach':
        return <ExamEvents host={host} />
      case 'calendar':
      case 'partners':
      case 'instructors':
      case 'mau-ho-so':
      case 'lo-trinh':
      case 'templates':
        return <Catalog host={host} route={route} />
      default:
        return <p role="alert">Không tìm thấy màn hình.</p>
    }
  }
  return (
    <div className="dk-training" key={route + ':' + id}>
      {content()}
    </div>
  )
}
