import type { Metadata } from 'next'
import EnrollForm from './EnrollForm'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'DR MAGfield',
  robots: { index: false, follow: false },
}

export default function EnrollPage() {
  return <EnrollForm />
}
