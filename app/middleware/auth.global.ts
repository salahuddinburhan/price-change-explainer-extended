// Page guard (the server checks every API call again; this only keeps people on their own pages).
const PREFIX_ROLE: [string, string][] = [['/supplier', 'supplier'], ['/manager', 'item_manager'], ['/procurement', 'procurement'], ['/admin', 'admin']]

export default defineNuxtRouteMiddleware(async (to) => {
  const { loggedIn, user, fetch } = useUserSession()
  if (import.meta.client && !loggedIn.value) await fetch()
  if (to.path === '/login') return loggedIn.value ? navigateTo(ROLE_HOME[(user.value as { role: string }).role] ?? '/') : undefined
  if (!loggedIn.value) return navigateTo({ path: '/login', query: to.path !== '/' ? { next: to.path } : undefined })
  const u = user.value as { role: string, mustChangePassword?: boolean }
  if (u.mustChangePassword && to.path !== '/account') return navigateTo('/account')
  const need = PREFIX_ROLE.find(([p]) => to.path.startsWith(p))?.[1]
  if (need && need !== u.role) return navigateTo(ROLE_HOME[u.role] ?? '/')
})
