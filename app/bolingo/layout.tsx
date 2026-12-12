import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'

/**
 * IMPORTANT: This is the admin section of the application.
 * For security, these routes are accessible via /bolingo instead of /admin
 * Example: /bolingo/embed-analytics instead of /admin/embed-analytics
 * 
 * This layout provides authentication for all admin routes.
 * In development: Authentication is bypassed
 * In production: Requires valid admin_token cookie
 */

// Simple admin check - using cookie-based auth
async function checkAdmin() {
  // For development, allow local access
  if (process.env.NODE_ENV === 'development') {
    return true
  }

  // In production, check for proper cookie
  const cookieStore = await cookies()
  const adminToken = cookieStore.get('admin_token')
  return adminToken?.value === process.env.ADMIN_SECRET
}

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // The login page lives under this layout, so let it render without the
  // admin check (middleware already sends logged-out visitors here).
  if (headers().get('x-pathname') === '/bolingo/login') {
    return <>{children}</>
  }

  const isAdmin = await checkAdmin()
  
  if (!isAdmin) {
    redirect('/')
  }

  return (
    <div className="min-h-screen bg-slate-900 text-slate-200">
      <div className="bg-slate-800 border-b border-slate-700">
        <div className="max-w-7xl mx-auto py-4 px-4 flex flex-wrap items-center gap-x-6 gap-y-2">
          <h1 className="text-xl font-semibold text-slate-100">Admin Dashboard</h1>
          <nav className="flex flex-wrap gap-4 text-sm font-medium">
            <a href="/bolingo/analytics" className="text-blue-400 hover:underline">Site traffic</a>
            <a href="/bolingo/embed-analytics" className="text-blue-400 hover:underline">Embeds</a>
            <a href="/bolingo/emails" className="text-blue-400 hover:underline">Report emails</a>
          </nav>
        </div>
      </div>
      {children}
    </div>
  )
} 