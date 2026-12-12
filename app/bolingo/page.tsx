import { redirect } from 'next/navigation'

/**
 * Main admin route (/bolingo): opens the site traffic dashboard.
 */
export default function AdminPage() {
  redirect('/bolingo/analytics')
} 